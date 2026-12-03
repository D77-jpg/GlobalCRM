// On-demand Chinese / multilingual translation for emails, drafts, and social messages.
// Default uses a zero-token fast machine-translation layer with paragraph-level caching,
// falling back to Index-Translate or the project Agent AI provider only when needed.
import { createHash } from 'node:crypto';
import env from '../../config/env';
import { ApiError } from '../../utils/ApiError';
import { resolveAgentProvider, validateAiBaseUrl } from './ai-settings.service';
import { guardedModelFetch } from './model-transport';

export interface BilingualParagraph {
  src: string;
  zh: string;
}

export interface LetterTranslation {
  subject?: string;
  body: string;
  paragraphs?: BilingualParagraph[];
  provider?: 'cache' | 'free' | 'index' | 'ai';
}

const OUTPUT_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['subject', 'body'],
  properties: { subject: { type: 'string' }, body: { type: 'string' } },
};

const INSTRUCTIONS = [
  '你是外贸业务翻译。把英文邮件或开发信翻译成自然、专业的简体中文。',
  '保留人名、公司名、产品名、邮箱、网址、数字、货币和 {{占位符}} 原样，不要增删事实、承诺或称呼。',
  '正文按原文段落翻译（段落数量与顺序尽量与原文一致），不要添加解释。',
].join('\n');

const USER_PROMPT = '只返回 JSON：{"subject":"中文主题","body":"中文正文"}';
const CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const CACHE_MAX = 800;
const PARAGRAPH_CACHE_MAX = 4000;

type CacheEntry<T> = { value: T; expiresAt: number };
const cache = new Map<string, CacheEntry<LetterTranslation>>();
const paragraphCache = new Map<string, CacheEntry<string>>();

let googleGtxBackoffUntil = 0;

interface IndexTranslateResponse {
  choices?: { message?: { content?: string }; finish_reason?: string }[];
  error?: { message?: string };
}

export function isPredominantlyChinese(text: string): boolean {
  const cleaned = text.replace(/[\s\d.,!?;:'"()\-_/@#%&*+=$€£¥[\]{}<>|\\~`]/g, '');
  if (!cleaned) return true;
  const cjk = (cleaned.match(/[\u4e00-\u9fff]/g) ?? []).length;
  return cjk / cleaned.length >= 0.45;
}

function lruGet<T>(map: Map<string, CacheEntry<T>>, key: string): T | null {
  const entry = map.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    map.delete(key);
    return null;
  }
  map.delete(key);
  map.set(key, entry);
  return entry.value;
}

function lruSet<T>(map: Map<string, CacheEntry<T>>, maxSize: number, key: string, value: T): void {
  if (map.has(key)) map.delete(key);
  if (map.size >= maxSize) {
    const oldest = map.keys().next().value;
    if (oldest) map.delete(oldest);
  }
  map.set(key, { value, expiresAt: Date.now() + CACHE_TTL_MS });
}

const BULLET_LINE_RE = /^(?:[-•*–—]\s+|\d+[.)]\s+)/;

/** Splits an email or draft into natural logical paragraphs, keeping bullet lists intact. */
export function splitTextIntoParagraphs(raw: string): string[] {
  const normalized = String(raw || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  if (!normalized) return [];

  // First split by blank lines into natural blocks
  const rawBlocks = normalized
    .split(/\n{2,}/)
    .map((b) => b.trim())
    .filter(Boolean);

  const result: string[] = [];
  for (const block of rawBlocks) {
    const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
    if (lines.length <= 1) {
      result.push(block);
      continue;
    }

    // Separate bullet groups from prose lines cleanly without breaking a bullet list in half
    let proseBuf: string[] = [];
    let bulletBuf: string[] = [];
    const flushProse = () => {
      if (proseBuf.length > 0) {
        result.push(proseBuf.join('\n'));
        proseBuf = [];
      }
    };
    const flushBullets = () => {
      if (bulletBuf.length > 0) {
        result.push(bulletBuf.join('\n'));
        bulletBuf = [];
      }
    };

    for (const line of lines) {
      if (BULLET_LINE_RE.test(line)) {
        flushProse();
        bulletBuf.push(line);
      } else {
        flushBullets();
        proseBuf.push(line);
      }
    }
    flushProse();
    flushBullets();
  }
  return result;
}

const MT_LANG_MAP: Record<string, { google: string; mymemory: string }> = {
  zh: { google: 'zh-CN', mymemory: 'zh-CN' },
  'zh-CN': { google: 'zh-CN', mymemory: 'zh-CN' },
  en: { google: 'en', mymemory: 'en' },
  es: { google: 'es', mymemory: 'es' },
  fr: { google: 'fr', mymemory: 'fr' },
  de: { google: 'de', mymemory: 'de' },
  ar: { google: 'ar', mymemory: 'ar' },
  pt: { google: 'pt', mymemory: 'pt' },
  ja: { google: 'ja', mymemory: 'ja' },
  ko: { google: 'ko', mymemory: 'ko' },
  ru: { google: 'ru', mymemory: 'ru' },
};

function decodeHtmlEntities(str: string): string {
  return str
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

async function translateSegmentGoogleGtx(text: string, targetLang: string, sourceLang?: string): Promise<string | null> {
  if (Date.now() < googleGtxBackoffUntil) return null;
  const tl = MT_LANG_MAP[targetLang]?.google ?? 'zh-CN';
  const sl = sourceLang && MT_LANG_MAP[sourceLang]?.google ? MT_LANG_MAP[sourceLang].google : 'auto';
  try {
    const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${encodeURIComponent(sl)}&tl=${encodeURIComponent(tl)}&dt=t&q=${encodeURIComponent(text)}`;
    const res = await fetch(url, {
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' },
      signal: AbortSignal.timeout(2200),
    });
    if (!res.ok) {
      googleGtxBackoffUntil = Date.now() + 10 * 60 * 1000;
      return null;
    }
    const data = (await res.json()) as unknown[];
    if (!Array.isArray(data) || !Array.isArray(data[0])) return null;
    const translated = (data[0] as unknown[])
      .map((item) => (Array.isArray(item) && typeof item[0] === 'string' ? item[0] : ''))
      .join('')
      .trim();
    return translated || null;
  } catch {
    googleGtxBackoffUntil = Date.now() + 15 * 60 * 1000;
    return null;
  }
}

function chunkForMyMemory(text: string, maxLen = 420): string[] {
  if (text.length <= maxLen) return [text];
  const lines = text.split('\n');
  const out: string[] = [];
  let buf = '';
  for (const line of lines) {
    if (line.length > maxLen) {
      if (buf) { out.push(buf); buf = ''; }
      const sentences = line.match(/[^.!?。！？\n]+[.!?。！？]*\s*/g) ?? [line];
      let sBuf = '';
      for (const s of sentences) {
        if (sBuf && sBuf.length + s.length > maxLen) {
          out.push(sBuf.trim());
          sBuf = s;
        } else {
          sBuf += s;
        }
      }
      if (sBuf.trim()) out.push(sBuf.trim());
    } else if (buf && buf.length + 1 + line.length > maxLen) {
      out.push(buf);
      buf = line;
    } else {
      buf = buf ? `${buf}\n${line}` : line;
    }
  }
  if (buf) out.push(buf);
  return out;
}

async function translateSegmentMyMemory(text: string, targetLang: string, sourceLang?: string): Promise<string | null> {
  const tl = MT_LANG_MAP[targetLang]?.mymemory ?? 'zh-CN';
  let sl = sourceLang && MT_LANG_MAP[sourceLang]?.mymemory ? MT_LANG_MAP[sourceLang].mymemory : '';
  if (!sl) {
    sl = isPredominantlyChinese(text) ? 'zh-CN' : 'en';
  }
  if (sl === tl) return text;
  // MyMemory GET supports up to 500 bytes/chars safely; sub-chunk internally while preserving line structure
  const chunks = chunkForMyMemory(text, 420);
  const out: string[] = [];
  for (const chunk of chunks) {
    try {
      const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(chunk.slice(0, 480))}&langpair=${encodeURIComponent(`${sl}|${tl}`)}`;
      const res = await fetch(url, {
        headers: { 'User-Agent': 'GlobalCRM-Translator/3.1' },
        signal: AbortSignal.timeout(6000),
      });
      if (!res.ok) return null;
      const data = (await res.json()) as {
        responseStatus?: number;
        responseData?: { translatedText?: string };
      };
      if (data.responseStatus === 429) return null;
      const tr = typeof data.responseData?.translatedText === 'string'
        ? decodeHtmlEntities(data.responseData.translatedText).trim()
        : '';
      if (!tr || /^MYMEMORY WARNING:/i.test(tr) || /^PLEASE SELECT TWO DISTINCT LANGUAGES/i.test(tr)) {
        return null;
      }
      out.push(tr);
    } catch {
      return null;
    }
  }
  return out.join('\n').trim() || null;
}

/** Zero-token single-segment machine translation with LRU caching. */
export async function translateTextFree(
  text: string,
  targetLang = 'zh',
  sourceLang?: string,
): Promise<string | null> {
  const clean = String(text || '').trim();
  if (!clean) return '';
  if ((targetLang === 'zh' || targetLang === 'zh-CN') && isPredominantlyChinese(clean)) {
    return clean;
  }
  if (sourceLang && sourceLang === targetLang) {
    return clean;
  }

  const pKey = createHash('sha256')
    .update(`mt:v1:${sourceLang ?? 'auto'}:${targetLang}:${clean}`)
    .digest('hex');
  const hit = lruGet(paragraphCache, pKey);
  if (hit !== null) return hit;

  let translated = await translateSegmentGoogleGtx(clean, targetLang, sourceLang);
  if (!translated) {
    translated = await translateSegmentMyMemory(clean, targetLang, sourceLang);
  }
  if (!translated) return null;

  lruSet(paragraphCache, PARAGRAPH_CACHE_MAX, pKey, translated);
  return translated;
}

async function mapWithConcurrency<T, R>(items: T[], limit: number, fn: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;
  const workers = Array.from({ length: Math.min(limit, Math.max(1, items.length)) }, async () => {
    while (cursor < items.length) {
      const idx = cursor++;
      results[idx] = await fn(items[idx], idx);
    }
  });
  await Promise.all(workers);
  return results;
}

async function translateLetterFree(input: { subject?: string; body: string }): Promise<LetterTranslation | null> {
  const rawParagraphs = splitTextIntoParagraphs(input.body);
  if (rawParagraphs.length === 0) return null;

  // Cap at 40 paragraphs for extremely long email threads to stay responsive
  const limited = rawParagraphs.slice(0, 40);
  const [translatedSubject, translatedList] = await Promise.all([
    input.subject?.trim() ? translateTextFree(input.subject.trim(), 'zh') : Promise.resolve(undefined),
    mapWithConcurrency(limited, 4, async (para) => {
      if (isPredominantlyChinese(para)) return para;
      return translateTextFree(para, 'zh');
    }),
  ]);

  if (translatedList.some((item) => item === null)) {
    return null;
  }
  const paragraphs: BilingualParagraph[] = limited.map((src, idx) => ({
    src,
    zh: translatedList[idx] ?? src,
  }));
  return {
    subject: input.subject?.trim() ? (translatedSubject || input.subject.trim()) : undefined,
    body: paragraphs.map((p) => p.zh).join('\n\n'),
    paragraphs,
    provider: 'free',
  };
}

function alignAiParagraphs(sourceBody: string, translatedBody: string): BilingualParagraph[] {
  const srcList = splitTextIntoParagraphs(sourceBody);
  const zhList = translatedBody
    .replace(/\r\n/g, '\n')
    .split(/\n{2,}/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (srcList.length === 0) return [];
  if (srcList.length === zhList.length) {
    return srcList.map((src, i) => ({ src, zh: zhList[i] }));
  }
  if (zhList.length === 1 && srcList.length > 1) {
    const zhLines = translatedBody.split('\n').map((s) => s.trim()).filter(Boolean);
    if (zhLines.length === srcList.length) {
      return srcList.map((src, i) => ({ src, zh: zhLines[i] }));
    }
  }
  return [{ src: sourceBody.trim(), zh: translatedBody.trim() }];
}

function cacheKey(input: { subject?: string; body: string }): string {
  return createHash('sha256')
    .update(JSON.stringify({
      v: 2,
      provider: env.TRANSLATE_PROVIDER,
      baseUrl: env.TRANSLATE_BASE_URL,
      model: env.TRANSLATE_MODEL,
      subject: input.subject ?? '',
      body: input.body,
    }))
    .digest('hex');
}

function parseTranslation(raw: string, hasSubject: boolean): LetterTranslation {
  const text = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('翻译结果不是 JSON');
  const parsed = JSON.parse(text.slice(start, end + 1)) as { subject?: unknown; body?: unknown };
  const body = String(parsed.body ?? '').trim();
  if (!body) throw new Error('翻译结果正文为空');
  const subject = hasSubject ? String(parsed.subject ?? '').trim() : '';
  if (hasSubject && !subject) throw new Error('翻译结果主题为空');
  return { subject: hasSubject ? subject : undefined, body };
}

/** Index-Translate 使用 OpenAI-compatible chat/completions，不占用主 Agent 模型。 */
async function translateWithIndex(input: { subject?: string; body: string }): Promise<LetterTranslation> {
  const baseUrl = await validateAiBaseUrl(env.TRANSLATE_BASE_URL);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), env.TRANSLATE_TIMEOUT_MS);
  try {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (env.TRANSLATE_API_KEY) headers.Authorization = `Bearer ${env.TRANSLATE_API_KEY}`;
    const response = await guardedModelFetch(`${baseUrl.replace(/\/+$/, '')}/chat/completions`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: env.TRANSLATE_MODEL,
        temperature: 0.1,
        max_tokens: 1600,
        messages: [
          { role: 'system', content: `${INSTRUCTIONS}\n${USER_PROMPT}` },
          {
            role: 'user',
            content: JSON.stringify({ subject: input.subject ?? '', body: input.body }),
          },
        ],
      }),
      signal: controller.signal,
    });
    const data = await response.json() as IndexTranslateResponse;
    if (!response.ok) {
      throw new Error(data.error?.message || `翻译服务返回 ${response.status}`);
    }
    const choice = data.choices?.[0];
    if (!choice?.message?.content) throw new Error('翻译服务没有返回内容');
    if (choice.finish_reason === 'length') throw new Error('翻译结果被截断');
    const parsed = parseTranslation(choice.message.content, Boolean(input.subject));
    return { ...parsed, paragraphs: alignAiParagraphs(input.body, parsed.body), provider: 'index' };
  } finally {
    clearTimeout(timer);
  }
}

/** 翻译服务不可用时，回退到现有 Agent Provider，保证功能不会中断。 */
async function translateWithAgent(input: { subject?: string; body: string }): Promise<LetterTranslation> {
  const provider = await resolveAgentProvider();
  if (!provider.isAvailable()) throw new ApiError(503, 'AI 未配置，暂时无法翻译', 'INTERNAL_ERROR');
  for (let attempt = 0; attempt < 2; attempt++) {
    const turn = await provider.createTurn({
      instructions: INSTRUCTIONS,
      input: [{ role: 'user', content: JSON.stringify({ subject: input.subject ?? '', body: input.body }) }],
      tools: [],
      context: { type: 'global' },
      userPrompt: USER_PROMPT,
      safetyIdentifier: 'letter-translation',
      outputFormat: { type: 'json_schema', name: 'letter_translation', strict: true, schema: OUTPUT_SCHEMA },
    });
    try {
      const parsed = JSON.parse(turn.text) as { subject?: string; body?: string };
      const body = String(parsed.body ?? '').trim();
      if (body) {
        return {
          subject: input.subject ? String(parsed.subject ?? '').trim() : undefined,
          body,
          paragraphs: alignAiParagraphs(input.body, body),
          provider: 'ai',
        };
      }
    } catch { /* retry once */ }
  }
  throw new ApiError(502, '翻译结果无法解析，请重试', 'INTERNAL_ERROR');
}

export async function translateLetter(input: { subject?: string; body: string }): Promise<LetterTranslation> {
  const key = cacheKey(input);
  const hit = lruGet(cache, key);
  if (hit) return { ...hit, provider: 'cache' };

  let result: LetterTranslation | null = null;

  if (env.TRANSLATE_PROVIDER === 'free') {
    result = await translateLetterFree(input);
    if (!result) {
      result = await translateWithAgent(input);
    }
  } else if (env.TRANSLATE_PROVIDER === 'index') {
    try {
      result = await translateWithIndex(input);
    } catch {
      result = (await translateLetterFree(input)) ?? (await translateWithAgent(input));
    }
  } else {
    result = await translateWithAgent(input);
  }

  lruSet(cache, CACHE_MAX, key, result);
  return result;
}
