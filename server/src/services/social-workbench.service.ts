import { createHash } from 'node:crypto';
import { Types } from 'mongoose';
import env from '../config/env';
import { Customer, DevelopmentLetter, FollowUp, Quotation } from '../models';
import { OutreachAutomationEnrollment } from '../models/OutreachAutomation';
import type { AuthUser } from '../types/express';
import { customerScope, requireProjectId } from '../utils/access';
import { ApiError } from '../utils/ApiError';
import { escapeRegExp } from '../utils/text';
import { resolveAgentProvider, validateAiBaseUrl } from './agent/ai-settings.service';
import { guardedModelFetch } from './agent/model-transport';
import { translateTextFree } from './agent/translation.service';
import type {
  SocialBindContactInput,
  SocialMatchQuery,
  SocialSyncFollowUpInput,
  SocialTranslateInput,
  TranslateTargetLang,
} from '../validators/social-workbench.validator';

const TARGET_LANG_LABEL: Record<TranslateTargetLang, string> = {
  zh: '自然流畅的简体中文',
  'zh-Hant': '自然流畅的繁体中文',
  en: '自然地道的外贸商务英语',
  es: '自然礼貌的商务西班牙语',
  pt: '自然礼貌的商务葡萄牙语',
  fr: '自然礼貌的商务法语',
  de: '自然礼貌的商务德语',
  it: '自然礼貌的商务意大利语',
  nl: '自然礼貌的商务荷兰语',
  ru: '自然礼貌的商务俄语',
  ar: '自然礼貌的商务阿拉伯语',
  ja: '自然礼貌的商务日语',
  ko: '自然礼貌的商务韩语',
  vi: '自然礼貌的商务越南语',
  th: '自然礼貌的商务泰语',
  id: '自然礼貌的商务印尼语',
  tr: '自然礼貌的商务土耳其语',
  pl: '自然礼貌的商务波兰语',
  uk: '自然礼貌的商务乌克兰语',
  cs: '自然礼貌的商务捷克语',
  ro: '自然礼貌的商务罗马尼亚语',
  hu: '自然礼貌的商务匈牙利语',
  el: '自然礼貌的商务希腊语',
  sv: '自然礼貌的商务瑞典语',
  da: '自然礼貌的商务丹麦语',
  fi: '自然礼貌的商务芬兰语',
  no: '自然礼貌的商务挪威语',
  bg: '自然礼貌的商务保加利亚语',
  hr: '自然礼貌的商务克罗地亚语',
  sk: '自然礼貌的商务斯洛伐克语',
  sl: '自然礼貌的商务斯洛文尼亚语',
  lt: '自然礼貌的商务立陶宛语',
  he: '自然礼貌的商务希伯来语',
  hi: '自然礼貌的商务印地语',
  bn: '自然礼貌的商务孟加拉语',
  ta: '自然礼貌的商务泰米尔语',
  te: '自然礼貌的商务泰卢固语',
  mr: '自然礼貌的商务马拉地语',
  kn: '自然礼貌的商务卡纳达语',
};

const CURATED_FOCUS_TAGS = new Set([
  '支持小单试销',
  '环保与品质认证',
  '快速打样',
  '定制印字与工艺',
  '稳定交期',
  '价格敏感/阶梯价',
]);

const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const CACHE_MAX = 1500;
const translationCache = new Map<string, { translated: string; expiresAt: number }>();

function digitsOnly(raw?: string): string {
  return (raw ?? '').replace(/\D/g, '');
}

function isPredominantlyChinese(text: string): boolean {
  const cleaned = text.replace(/[\s\d\p{P}\p{S}]/gu, '');
  if (!cleaned) return true;
  const zhCount = (cleaned.match(/[\u4e00-\u9fff]/g) ?? []).length;
  return zhCount / cleaned.length >= 0.7;
}

function getCachedTranslation(key: string): string | null {
  const hit = translationCache.get(key);
  if (!hit) return null;
  if (hit.expiresAt <= Date.now()) {
    translationCache.delete(key);
    return null;
  }
  return hit.translated;
}

function setCachedTranslation(key: string, translated: string): void {
  if (translationCache.size >= CACHE_MAX) {
    const oldest = translationCache.keys().next().value;
    if (oldest) translationCache.delete(oldest);
  }
  translationCache.set(key, { translated, expiresAt: Date.now() + CACHE_TTL_MS });
}

function extractTranslatedText(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/^```(?:json|text)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start >= 0 && end > start) {
    try {
      const parsed = JSON.parse(cleaned.slice(start, end + 1)) as { translated?: unknown; text?: unknown };
      const val = String(parsed.translated ?? parsed.text ?? '').trim();
      if (val) return val;
    } catch {
      // Fall through to plain text cleanup
    }
  }
  return cleaned.replace(/^["“]|["”]$/g, '').trim();
}

function isBadTranslation(source: string, output: string): boolean {
  if (!output.trim()) return true;
  const compact = output.replace(/\s+/g, '');
  if (/(.)\1{11,}/u.test(compact)) return true;
  if (/([^\s]{2,24})\1{5,}/u.test(compact)) return true;
  return output.length > Math.max(600, source.length * 8);
}

export async function translateSocialMessage(input: SocialTranslateInput): Promise<{
  translated: string;
  targetLang: TranslateTargetLang;
  cached: boolean;
  skipped?: boolean;
}> {
  const text = input.text.trim();
  const targetLang = input.targetLang;
  const sourceLang = input.sourceLang;

  // Skip redundant API calls for numbers/emojis or already-Chinese bubbles when translating to zh
  if (targetLang === 'zh' && isPredominantlyChinese(text)) {
    return { translated: text, targetLang, cached: true, skipped: true };
  }
  if (sourceLang && sourceLang === targetLang) {
    return { translated: text, targetLang, cached: true, skipped: true };
  }

  const key = createHash('sha256')
    .update(JSON.stringify({ provider: env.TRANSLATE_PROVIDER, model: env.TRANSLATE_MODEL, sourceLang: sourceLang ?? '', targetLang, text }))
    .digest('hex');

  const hit = getCachedTranslation(key);
  if (hit) return { translated: hit, targetLang, cached: true };

  const srcHint = sourceLang ? `原文语言为${TARGET_LANG_LABEL[sourceLang]}，` : '';
  const instructions = [
    `你是外贸即时聊天（WhatsApp / Instagram / LinkedIn）翻译助手。${srcHint}把用户输入翻译成${TARGET_LANG_LABEL[targetLang]}。`,
    '口吻自然简短，像真人外贸业务聊天，保留人名、公司名、型号、数字、货币、FOB/DDP/MOQ 等外贸条款与网址。',
    '只返回 JSON：{"translated":"译文"}，不要添加解释或多余前缀。',
  ].join('\n');

  let translated = '';

  if (env.TRANSLATE_PROVIDER === 'free') {
    const freeResult = await translateTextFree(text, targetLang, sourceLang);
    if (freeResult) {
      translated = freeResult;
    }
  }

  if (!translated && env.TRANSLATE_PROVIDER === 'index' && env.TRANSLATE_BASE_URL) {
    try {
      const baseUrl = await validateAiBaseUrl(env.TRANSLATE_BASE_URL);
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), Math.min(env.TRANSLATE_TIMEOUT_MS, 15000));
      try {
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (env.TRANSLATE_API_KEY) headers.Authorization = `Bearer ${env.TRANSLATE_API_KEY}`;
        const response = await guardedModelFetch(`${baseUrl.replace(/\/+$/, '')}/chat/completions`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            model: env.TRANSLATE_MODEL,
            temperature: 0.1,
            max_tokens: 700,
            messages: [
              { role: 'system', content: instructions },
              { role: 'user', content: text },
            ],
          }),
          signal: controller.signal,
        });
        const data = (await response.json()) as { choices?: { message?: { content?: string } }[] };
        if (response.ok && data.choices?.[0]?.message?.content) {
          translated = extractTranslatedText(data.choices[0].message.content);
        }
      } finally {
        clearTimeout(timer);
      }
    } catch {
      // Fallback to project Agent provider below
    }
  }

  if (!translated) {
    const provider = await resolveAgentProvider();
    if (!provider.isAvailable()) {
      throw new ApiError(503, 'AI 翻译服务未配置，请先在系统 AI 设置中配置模型', 'INTERNAL_ERROR');
    }
    const turn = await provider.createTurn({
      instructions,
      input: [{ role: 'user', content: text }],
      tools: [],
      context: { type: 'global' },
      userPrompt: '只返回 JSON：{"translated":"译文"}',
      safetyIdentifier: 'social-chat-translation',
      outputFormat: {
        type: 'json_schema',
        name: 'social_translation',
        strict: true,
        schema: {
          type: 'object',
          additionalProperties: false,
          required: ['translated'],
          properties: { translated: { type: 'string' } },
        },
      },
    });
    translated = extractTranslatedText(turn.text);
  }

  if (!translated || isBadTranslation(text, translated)) {
    throw new ApiError(502, '翻译结果异常，请稍后重试', 'INTERNAL_ERROR');
  }

  setCachedTranslation(key, translated);
  return { translated, targetLang, cached: false };
}

async function buildMatchedDossier(projectId: Types.ObjectId, customer: Record<string, unknown>) {
  const customerId = customer._id as Types.ObjectId;
  const [quotations, letters, followUps, enrollment] = await Promise.all([
    Quotation.find({ projectId, customerId })
      .sort({ createdAt: -1 })
      .limit(3)
      .select('_id quotationNo status totalAmount currency createdAt')
      .lean(),
    DevelopmentLetter.find({ projectId, customerId })
      .sort({ createdAt: -1 })
      .limit(4)
      .select('_id subject status sentAt createdAt outreachStep automationCampaignId')
      .lean(),
    FollowUp.find({ projectId, customerId })
      .sort({ followUpAt: -1, createdAt: -1 })
      .limit(6)
      .select('_id method result content followUpAt nextFollowUpAt')
      .lean(),
    OutreachAutomationEnrollment.findOne({ projectId, customerId })
      .sort({ updatedAt: -1 })
      .select('status currentStep nextRunAt pausedReason')
      .lean(),
  ]);

  const maxStep = Math.min(
    3,
    Math.max(
      Number(customer.outreachStep ?? 0),
      Number(enrollment?.currentStep ?? 0),
      ...letters.map((l) => Number(l.outreachStep ?? 0)),
    ),
  );

  return {
    id: String(customerId),
    name: String(customer.name ?? ''),
    company: String(customer.company ?? ''),
    email: String(customer.email ?? ''),
    phone: String(customer.phone ?? ''),
    whatsapp: String(customer.whatsapp ?? ''),
    instagram: String(customer.instagram ?? ''),
    linkedin: String(customer.linkedin ?? ''),
    country: String(customer.country ?? ''),
    industry: String(customer.industry ?? ''),
    grade: String(customer.grade ?? ''),
    status: String(customer.status ?? 'pending'),
    interestedProducts: String(customer.interestedProducts ?? ''),
    moq: String(customer.moq ?? ''),
    targetPrice: String(customer.targetPrice ?? ''),
    focusTags: Array.isArray(customer.tags) ? (customer.tags as string[]) : [],
    autoProgress: {
      currentStep: maxStep,
      totalSteps: 3,
      paused: enrollment?.status === 'paused',
      pausedReason: enrollment?.pausedReason ?? '',
      enrollmentStatus: enrollment?.status ?? 'none',
    },
    quotations: quotations.map((q) => ({
      id: String(q._id),
      quotationNo: q.quotationNo,
      status: q.status,
      totalAmount: q.totalAmount,
      currency: q.currency,
      createdAt: q.createdAt,
    })),
    recentLetters: letters.map((l) => ({
      id: String(l._id),
      subject: l.subject ?? '',
      status: l.status,
      at: l.sentAt ?? l.createdAt,
      step: l.outreachStep ?? null,
      isAutomation: Boolean(l.automationCampaignId),
    })),
    recentFollowUps: followUps.map((f) => ({
      id: String(f._id),
      method: f.method,
      result: f.result,
      content: f.content,
      followUpAt: f.followUpAt,
      nextFollowUpAt: f.nextFollowUpAt ?? null,
    })),
  };
}

export async function matchSocialCustomer(actor: AuthUser, query: SocialMatchQuery) {
  const projectId = requireProjectId(actor);
  const baseFilter = { ...customerScope(actor), archivedAt: { $exists: false } };
  const projection =
    '_id name company email phone whatsapp instagram linkedin country industry grade status interestedProducts moq targetPrice tags outreachStep updatedAt';

  // Manual search mode (user typing in the right-hand sales assistant search box)
  if (query.q?.trim()) {
    const pattern = new RegExp(escapeRegExp(query.q.trim()), 'i');
    const digits = digitsOnly(query.q);
    const orClauses: Record<string, unknown>[] = [
      { name: pattern },
      { company: pattern },
      { email: pattern },
      { instagram: pattern },
      { linkedin: pattern },
    ];
    if (digits.length >= 4) {
      const digitPattern = new RegExp(digits.split('').join('[^\\d]*'));
      orClauses.push({ phone: digitPattern }, { whatsapp: digitPattern });
    }
    const found = await Customer.find({ ...baseFilter, $or: orClauses })
      .sort({ updatedAt: -1 })
      .limit(12)
      .select(projection)
      .lean();
    return {
      matched: found[0] ? await buildMatchedDossier(projectId, found[0] as unknown as Record<string, unknown>) : null,
      candidates: found.map((c) => ({
        id: String(c._id),
        name: c.name,
        company: c.company ?? '',
        phone: c.phone ?? '',
        whatsapp: c.whatsapp ?? '',
        country: c.country ?? '',
        grade: c.grade ?? '',
        status: c.status,
      })),
    };
  }

  let matchedDoc: Record<string, unknown> | null = null;
  const candidates: Record<string, unknown>[] = [];

  // 1. Phone / WhatsApp digit matching (most reliable for WhatsApp Web)
  const phoneDigits = digitsOnly(query.phone);
  if (phoneDigits.length >= 6) {
    const tail = phoneDigits.slice(-Math.min(phoneDigits.length, 9));
    const looseRegex = new RegExp(tail.split('').join('[^\\d]*'));
    const byPhone = await Customer.find({
      ...baseFilter,
      $or: [{ whatsapp: looseRegex }, { phone: looseRegex }],
    })
      .sort({ updatedAt: -1 })
      .limit(6)
      .select(projection)
      .lean();
    if (byPhone.length > 0) {
      matchedDoc = byPhone[0] as unknown as Record<string, unknown>;
      candidates.push(...(byPhone as unknown as Record<string, unknown>[]));
    }
  }

  // 2. Social handle matching (Instagram / LinkedIn)
  const rawHandle = (query.handle ?? '').trim().replace(/^@+/, '');
  if (!matchedDoc && rawHandle.length >= 2) {
    const handleRegex = new RegExp(escapeRegExp(rawHandle), 'i');
    const byHandle = await Customer.find({
      ...baseFilter,
      $or: [{ instagram: handleRegex }, { linkedin: handleRegex }, { name: handleRegex }, { company: handleRegex }],
    })
      .sort({ updatedAt: -1 })
      .limit(6)
      .select(projection)
      .lean();
    if (byHandle.length > 0) {
      matchedDoc = byHandle[0] as unknown as Record<string, unknown>;
      candidates.push(...(byHandle as unknown as Record<string, unknown>[]));
    }
  }

  // 3. Name / Company fallback matching
  const cleanName = (query.name ?? '').trim();
  if (!matchedDoc && cleanName.length >= 2 && !/^\+?\d[\d\s-]{5,}$/.test(cleanName)) {
    const nameRegex = new RegExp(escapeRegExp(cleanName), 'i');
    const byName = await Customer.find({
      ...baseFilter,
      $or: [{ name: nameRegex }, { company: nameRegex }],
    })
      .sort({ updatedAt: -1 })
      .limit(6)
      .select(projection)
      .lean();
    if (byName.length > 0) {
      matchedDoc = byName[0] as unknown as Record<string, unknown>;
      candidates.push(...(byName as unknown as Record<string, unknown>[]));
    }
  }

  // Always return recent accessible customers as quick-pick candidates if none matched yet
  if (candidates.length === 0) {
    const recent = await Customer.find(baseFilter).sort({ updatedAt: -1 }).limit(10).select(projection).lean();
    candidates.push(...(recent as unknown as Record<string, unknown>[]));
  }

  return {
    matched: matchedDoc ? await buildMatchedDossier(projectId, matchedDoc) : null,
    candidates: candidates.map((c) => ({
      id: String(c._id),
      name: String(c.name ?? ''),
      company: String(c.company ?? ''),
      phone: String(c.phone ?? ''),
      whatsapp: String(c.whatsapp ?? ''),
      country: String(c.country ?? ''),
      grade: String(c.grade ?? ''),
      status: String(c.status ?? 'pending'),
    })),
  };
}

export async function getSocialCustomerDossier(actor: AuthUser, customerId: string) {
  const projectId = requireProjectId(actor);
  const customer = await Customer.findOne({
    _id: customerId,
    ...customerScope(actor),
    archivedAt: { $exists: false },
  }).lean();
  if (!customer) throw ApiError.notFound('客户不存在或无权访问');
  return buildMatchedDossier(projectId, customer as unknown as Record<string, unknown>);
}

export async function bindSocialContact(actor: AuthUser, input: SocialBindContactInput) {
  const projectId = requireProjectId(actor);
  const customer = await Customer.findOne({
    _id: input.customerId,
    ...customerScope(actor),
    archivedAt: { $exists: false },
  });
  if (!customer) throw ApiError.notFound('客户不存在或无权访问');

  if (input.platform === 'whatsapp') {
    customer.whatsapp = input.value;
    if (!customer.phone?.trim()) customer.phone = input.value;
  } else if (input.platform === 'instagram') {
    customer.instagram = input.value;
  } else {
    customer.linkedin = input.value;
  }
  await customer.save();
  return buildMatchedDossier(projectId, customer.toObject() as unknown as Record<string, unknown>);
}

export async function syncSocialFollowUp(actor: AuthUser, input: SocialSyncFollowUpInput) {
  const projectId = requireProjectId(actor);
  const customer = await Customer.findOne({
    _id: input.customerId,
    ...customerScope(actor),
    archivedAt: { $exists: false },
  });
  if (!customer) throw ApiError.notFound('客户不存在或无权访问');

  const now = new Date();
  const nextFollowUpDate = input.nextFollowUpAt ? new Date(`${input.nextFollowUpAt}T09:00:00.000Z`) : undefined;
  const method = input.platform === 'whatsapp' ? 'whatsapp' : 'chat';
  const prefix =
    input.platform === 'whatsapp'
      ? '【WhatsApp】'
      : input.platform === 'instagram'
        ? '【Instagram】'
        : '【LinkedIn】';
  const content = input.content.startsWith('【') ? input.content : `${prefix}${input.content}`;

  const followUp = await FollowUp.create({
    projectId,
    customerId: customer._id,
    method,
    result: input.result,
    content,
    followUpAt: now,
    ...(nextFollowUpDate ? { nextFollowUpAt: nextFollowUpDate } : {}),
    createdBy: new Types.ObjectId(actor.id),
  });

  customer.lastContactAt = now;
  if (nextFollowUpDate) customer.nextFollowUpAt = nextFollowUpDate;
  if (customer.status === 'pending') customer.status = 'contacted';
  if (input.result === 'replied' && ['pending', 'contacted'].includes(customer.status)) {
    customer.status = 'replied';
  } else if (input.result === 'interested' && ['pending', 'contacted', 'replied'].includes(customer.status)) {
    customer.status = 'interested';
  }
  if (input.focusTags) {
    const others = (customer.tags ?? []).filter((t) => !CURATED_FOCUS_TAGS.has(t));
    customer.tags = [...new Set([...others, ...input.focusTags])].slice(0, 30);
  }
  await customer.save();

  let pausedEnrollments = 0;
  if (input.pauseAutoOutreach) {
    const res = await OutreachAutomationEnrollment.updateMany(
      {
        projectId,
        customerId: customer._id,
        status: { $in: ['active', 'blocked'] },
      },
      {
        $set: {
          status: 'paused',
          pauseOrigin: 'manual',
          pausedAt: now,
          pausedReason: `${prefix}人工已直接沟通，已暂停自动开发`,
        },
      },
    );
    pausedEnrollments = res.modifiedCount ?? 0;
  }

  return {
    followUpId: String(followUp._id),
    pausedEnrollments,
    customer: await buildMatchedDossier(projectId, customer.toObject() as unknown as Record<string, unknown>),
  };
}
