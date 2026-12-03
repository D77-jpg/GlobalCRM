import { createHash } from 'node:crypto';
import path from 'node:path';
import { Types } from 'mongoose';
import {
  SupplierPriceEntry,
  type ISupplierPriceTier,
  type SupplierCurrency,
  type SupplierPriceEntryDocument,
} from '../models/SupplierPriceEntry';
import { Product, type ProductPriceTier, type ProductSpec } from '../models/Product';
import type { AuthUser } from '../types/express';
import { isAdmin, isReadOnly, requireProjectId } from '../utils/access';
import { ApiError } from '../utils/ApiError';
import { resolveAgentProvider } from './agent/ai-settings.service';
import { parserConfig, runParser } from './knowledge/parser-process';

export interface SupplierPriceEntryDto {
  id: string;
  productName: string;
  category: string;
  skuOrModel: string;
  size: string;
  materialAndCraft: string;
  supplierName: string;
  currency: SupplierCurrency;
  incoterm: string;
  taxIncluded: boolean;
  tiers: ISupplierPriceTier[];
  sampleFee: string;
  leadTimeDays: string;
  quotedAt: string;
  sourceType: 'paste' | 'file' | 'manual';
  sourceFilename?: string;
  notes: string;
  archived: boolean;
  updatedAt: string;
}

export interface SupplierPriceCandidate {
  productName: string;
  category: string;
  skuOrModel: string;
  size: string;
  materialAndCraft: string;
  supplierName: string;
  currency: SupplierCurrency;
  incoterm: string;
  taxIncluded: boolean;
  tiers: ISupplierPriceTier[];
  sampleFee: string;
  leadTimeDays: string;
  quotedAt: string;
  notes: string;
}

export type MarkupMode = 'markup' | 'margin';
export type RoundingRule = 'cent' | '0.05' | '0.1' | 'int';

export function computeCustomerUnitPrice(params: {
  costUnitPrice: number;
  sourceCurrency: SupplierCurrency;
  targetCurrency: SupplierCurrency;
  exchangeRate: number;
  mode: MarkupMode;
  percent: number;
  rounding?: RoundingRule;
}): {
  costInTarget: number;
  customerUnitPrice: number;
  profitPerUnit: number;
  actualMarginPct: number;
  actualMarkupPct: number;
} {
  const cost = Math.max(0, Number(params.costUnitPrice) || 0);
  const rate = Number(params.exchangeRate) > 0 ? Number(params.exchangeRate) : 1;
  const costInTarget = params.sourceCurrency === params.targetCurrency ? cost : cost / rate;

  const pct = Math.max(0, Number(params.percent) || 0);
  let rawCustomer = costInTarget;
  if (params.mode === 'margin') {
    const safePct = Math.min(95, pct);
    rawCustomer = safePct >= 100 ? costInTarget : costInTarget / (1 - safePct / 100);
  } else {
    rawCustomer = costInTarget * (1 + pct / 100);
  }

  let customerUnitPrice = Math.round(rawCustomer * 100) / 100;
  if (params.rounding === '0.05') {
    customerUnitPrice = Math.ceil(rawCustomer * 20) / 20;
  } else if (params.rounding === '0.1') {
    customerUnitPrice = Math.ceil(rawCustomer * 10) / 10;
  } else if (params.rounding === 'int') {
    customerUnitPrice = Math.ceil(rawCustomer);
  }
  customerUnitPrice = Math.round(customerUnitPrice * 100) / 100;

  const profitPerUnit = Math.round((customerUnitPrice - costInTarget) * 100) / 100;
  const actualMarginPct = customerUnitPrice > 0
    ? Math.round(((customerUnitPrice - costInTarget) / customerUnitPrice) * 1000) / 10
    : 0;
  const actualMarkupPct = costInTarget > 0
    ? Math.round(((customerUnitPrice - costInTarget) / costInTarget) * 1000) / 10
    : 0;

  return {
    costInTarget: Math.round(costInTarget * 10000) / 10000,
    customerUnitPrice,
    profitPerUnit,
    actualMarginPct,
    actualMarkupPct,
  };
}

function toDto(doc: SupplierPriceEntryDocument): SupplierPriceEntryDto {
  return {
    id: String(doc._id),
    productName: doc.productName,
    category: doc.category || '',
    skuOrModel: doc.skuOrModel || '',
    size: doc.size || '',
    materialAndCraft: doc.materialAndCraft || '',
    supplierName: doc.supplierName || '',
    currency: doc.currency,
    incoterm: doc.incoterm || '',
    taxIncluded: Boolean(doc.taxIncluded),
    tiers: (doc.tiers || []).map((t) => ({
      moq: Number(t.moq) || 1,
      unitPrice: Number(t.unitPrice) || 0,
      unit: t.unit || 'pcs',
      note: t.note || '',
    })),
    sampleFee: doc.sampleFee || '',
    leadTimeDays: doc.leadTimeDays || '',
    quotedAt: (doc.quotedAt || doc.createdAt).toISOString().slice(0, 10),
    sourceType: doc.sourceType || 'manual',
    sourceFilename: doc.sourceFilename,
    notes: doc.notes || '',
    archived: Boolean(doc.archived),
    updatedAt: doc.updatedAt.toISOString(),
  };
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export async function listSupplierPrices(
  filters: { search?: string; supplier?: string; category?: string; includeArchived?: boolean },
  actor: AuthUser,
): Promise<{
  items: SupplierPriceEntryDto[];
  suppliers: string[];
  categories: string[];
  total: number;
}> {
  const projectId = requireProjectId(actor);
  const query: Record<string, unknown> = { projectId };
  if (!filters.includeArchived) query.archived = { $ne: true };
  if (filters.supplier?.trim()) query.supplierName = filters.supplier.trim();
  if (filters.category?.trim()) query.category = filters.category.trim();
  if (filters.search?.trim()) {
    const rx = new RegExp(escapeRegex(filters.search.trim()), 'i');
    query.$or = [
      { productName: rx },
      { skuOrModel: rx },
      { size: rx },
      { materialAndCraft: rx },
      { supplierName: rx },
      { category: rx },
      { notes: rx },
    ];
  }

  const [docs, allActive] = await Promise.all([
    SupplierPriceEntry.find(query).sort({ quotedAt: -1, updatedAt: -1 }).limit(300),
    SupplierPriceEntry.find({ projectId, archived: { $ne: true } }).select('supplierName category').lean(),
  ]);

  const suppliers = [...new Set(allActive.map((d) => String(d.supplierName || '').trim()).filter(Boolean))].sort();
  const categories = [...new Set(allActive.map((d) => String(d.category || '').trim()).filter(Boolean))].sort();

  return {
    items: docs.map(toDto),
    suppliers,
    categories,
    total: docs.length,
  };
}

const SUPPLIER_PARSE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['entries', 'summaryZh'],
  properties: {
    summaryZh: { type: 'string' },
    entries: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: [
          'productName', 'category', 'skuOrModel', 'size', 'materialAndCraft',
          'supplierName', 'currency', 'incoterm', 'taxIncluded', 'tiers',
          'sampleFee', 'leadTimeDays', 'quotedAt', 'notes',
        ],
        properties: {
          productName: { type: 'string' },
          category: { type: 'string' },
          skuOrModel: { type: 'string' },
          size: { type: 'string' },
          materialAndCraft: { type: 'string' },
          supplierName: { type: 'string' },
          currency: { type: 'string', enum: ['CNY', 'USD', 'EUR', 'GBP'] },
          incoterm: { type: 'string' },
          taxIncluded: { type: 'boolean' },
          tiers: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['moq', 'unitPrice', 'unit', 'note'],
              properties: {
                moq: { type: 'number' },
                unitPrice: { type: 'number' },
                unit: { type: 'string' },
                note: { type: 'string' },
              },
            },
          },
          sampleFee: { type: 'string' },
          leadTimeDays: { type: 'string' },
          quotedAt: { type: 'string' },
          notes: { type: 'string' },
        },
      },
    },
  },
} as const;

const ALLOWED_PARSE_EXTS = new Set(['xlsx', 'csv', 'pdf', 'docx', 'txt', 'png', 'jpg', 'jpeg', 'webp']);

export async function parseSupplierQuoteWithAi(
  input: {
    rawText?: string;
    fileBase64?: string;
    fileName?: string;
    defaultSupplierName?: string;
  },
  actor: AuthUser,
): Promise<{
  candidates: SupplierPriceCandidate[];
  summaryZh: string;
  extractedChars: number;
  sourceType: 'paste' | 'file';
  sourceFilename?: string;
}> {
  if (isReadOnly(actor)) throw ApiError.forbidden('只读账号无法整理报价入库');
  requireProjectId(actor);

  let sourceText = (input.rawText || '').trim();
  let sourceType: 'paste' | 'file' = 'paste';
  let sourceFilename: string | undefined;

  if (input.fileBase64 && input.fileName) {
    const cleanName = path.basename(input.fileName).trim();
    const ext = path.extname(cleanName).slice(1).toLowerCase();
    if (!ALLOWED_PARSE_EXTS.has(ext)) {
      throw ApiError.badRequest('仅支持上传 Excel(.xlsx/.csv)、PDF、Word(.docx)、文本或报价截图（PNG/JPG/WebP）');
    }
    const base64Clean = input.fileBase64.includes(',') ? input.fileBase64.split(',').pop()! : input.fileBase64;
    const bytes = Buffer.from(base64Clean, 'base64');
    if (!bytes.length || bytes.length > parserConfig.maxBytes) {
      throw ApiError.badRequest('文件为空或超过大小限制');
    }
    const sha = createHash('sha256').update(bytes).digest('hex');
    const parsed = await runParser(bytes, ext, sha, AbortSignal.timeout(60_000), async () => undefined);
    const extracted = parsed.chunks.map((c) => c.content).join('\n\n').trim();
    if (!extracted) {
      throw ApiError.badRequest('未能从该报价文件中识别出文字，请尝试直接复制报价文字粘贴');
    }
    sourceText = sourceText ? `${sourceText}\n\n【附件 ${cleanName} 内容】\n${extracted}` : extracted;
    sourceType = 'file';
    sourceFilename = cleanName;
  }

  if (!sourceText) {
    throw ApiError.badRequest('请粘贴供应商报价原文，或上传供应商报价单文件');
  }

  const provider = await resolveAgentProvider();
  if (!provider.isAvailable() || provider.name === 'mock') {
    throw ApiError.badRequest('当前尚未配置可用 AI 模型，无法自动拆解供应商报价，请使用手动录入');
  }

  const today = new Date().toISOString().slice(0, 10);
  const instructions = [
    '你是资深外贸采购核算专家。请从供应商发来的报价原文（可能是微信聊天、邮件、Excel 表格或 PDF/截图 OCR 文本）中，提取出每一款产品的结构化【供应商底价条目】JSON。',
    '提取规则：',
    '1. 同一款产品如果有多个起订量阶梯价（如 500 个 ¥4.8、1000 个 ¥4.2、3000 个 ¥3.7），归到同一条记录的 tiers 数组里，按 moq 从小到大排。',
    '2. 严禁编造或修改任何单价数字、起订量、尺寸或币种；未提及币种且是中文工厂报价默认 currency="CNY"；出现 $/USD 则 currency="USD"。',
    '3. 如果文本提到“含税/13个点/开票”则 taxIncluded=true、incoterm="出厂含税"；否则 taxIncluded=false、incoterm="出厂不含税"（若写了 FOB/EXW/DDP 则按原文填）。',
    '4. 把材质、克重、印刷工艺（烫金/丝印/热转印/UV/压纹/覆膜/配件等）尽量完整合并到 materialAndCraft，方便后续检索比价。',
    `5. 若未写报价日期，quotedAt 填 "${today}"；若用户提供了默认供应商名且原文未出现供应商名，使用默认供应商名。`,
    '6. 严格按 JSON Schema 输出。',
  ].join('\n');

  const turn = await provider.createTurn({
    instructions,
    input: [{
      role: 'user',
      content: [
        input.defaultSupplierName?.trim() ? `默认供应商名：${input.defaultSupplierName.trim()}` : '',
        sourceFilename ? `来源文件：${sourceFilename}` : '',
        '【供应商报价原始内容】',
        sourceText.slice(0, 24000),
      ].filter(Boolean).join('\n\n'),
    }],
    tools: [],
    outputFormat: {
      type: 'json_schema',
      name: 'supplier_quote_extraction',
      strict: true,
      schema: SUPPLIER_PARSE_SCHEMA as unknown as Record<string, unknown>,
    },
    context: { type: 'global' },
    userPrompt: '请拆解供应商报价并返回结构化 JSON',
    safetyIdentifier: 'supplier-pricing-parse',
  });

  const cleaned = turn.text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
  const s = cleaned.indexOf('{');
  const e = cleaned.lastIndexOf('}');
  if (s < 0 || e <= s) {
    throw new ApiError(502, 'AI 解析供应商报价返回异常，请重试', 'INTERNAL_ERROR');
  }
  const parsed = JSON.parse(cleaned.slice(s, e + 1)) as {
    summaryZh?: string;
    entries?: SupplierPriceCandidate[];
  };

  const candidates: SupplierPriceCandidate[] = (Array.isArray(parsed.entries) ? parsed.entries : [])
    .filter((row) => row && String(row.productName || '').trim())
    .slice(0, 50)
    .map((row) => ({
      productName: String(row.productName || '').trim().slice(0, 200),
      category: String(row.category || '').trim().slice(0, 80),
      skuOrModel: String(row.skuOrModel || '').trim().slice(0, 80),
      size: String(row.size || '').trim().slice(0, 160),
      materialAndCraft: String(row.materialAndCraft || '').trim().slice(0, 500),
      supplierName: (String(row.supplierName || '').trim() || input.defaultSupplierName?.trim() || '').slice(0, 140),
      currency: (['CNY', 'USD', 'EUR', 'GBP'].includes(row.currency) ? row.currency : 'CNY') as SupplierCurrency,
      incoterm: String(row.incoterm || (row.taxIncluded ? '出厂含税' : '出厂不含税')).trim().slice(0, 60),
      taxIncluded: Boolean(row.taxIncluded),
      tiers: (Array.isArray(row.tiers) ? row.tiers : [])
        .map((t) => ({
          moq: Math.max(1, Math.round(Number(t.moq) || 1)),
          unitPrice: Math.max(0, Number(t.unitPrice) || 0),
          unit: String(t.unit || 'pcs').trim().slice(0, 30) || 'pcs',
          note: String(t.note || '').trim().slice(0, 200),
        }))
        .sort((a, b) => a.moq - b.moq),
      sampleFee: String(row.sampleFee || '').trim().slice(0, 160),
      leadTimeDays: String(row.leadTimeDays || '').trim().slice(0, 120),
      quotedAt: /^\d{4}-\d{2}-\d{2}$/.test(String(row.quotedAt || '')) ? String(row.quotedAt) : today,
      notes: String(row.notes || '').trim().slice(0, 1000),
    }));

  return {
    candidates,
    summaryZh: String(parsed.summaryZh || `共识别出 ${candidates.length} 条供应商报价记录，请核对后确认入库。`),
    extractedChars: sourceText.length,
    sourceType,
    sourceFilename,
  };
}

export async function createSupplierPricesBulk(
  entries: Array<
    SupplierPriceCandidate & { sourceType?: 'paste' | 'file' | 'manual'; sourceFilename?: string }
  >,
  actor: AuthUser,
): Promise<SupplierPriceEntryDto[]> {
  if (isReadOnly(actor)) throw ApiError.forbidden('只读账号无法写入供应商底价');
  const projectId = requireProjectId(actor);
  if (!entries.length) throw ApiError.badRequest('至少需要一条报价记录');

  const docs = await SupplierPriceEntry.insertMany(
    entries.map((entry) => ({
      projectId,
      organizationId: actor.organizationId ? new Types.ObjectId(actor.organizationId) : undefined,
      productName: entry.productName.trim(),
      category: (entry.category || '').trim(),
      skuOrModel: (entry.skuOrModel || '').trim(),
      size: (entry.size || '').trim(),
      materialAndCraft: (entry.materialAndCraft || '').trim(),
      supplierName: (entry.supplierName || '').trim(),
      currency: entry.currency || 'CNY',
      incoterm: (entry.incoterm || '').trim(),
      taxIncluded: Boolean(entry.taxIncluded),
      tiers: (entry.tiers || []).map((t) => ({
        moq: Math.max(1, Math.round(Number(t.moq) || 1)),
        unitPrice: Math.max(0, Number(t.unitPrice) || 0),
        unit: (t.unit || 'pcs').trim(),
        note: (t.note || '').trim(),
      })),
      sampleFee: (entry.sampleFee || '').trim(),
      leadTimeDays: (entry.leadTimeDays || '').trim(),
      quotedAt: entry.quotedAt ? new Date(entry.quotedAt) : new Date(),
      sourceType: entry.sourceType || 'manual',
      sourceFilename: entry.sourceFilename,
      notes: (entry.notes || '').trim(),
      internalOnly: true,
      archived: false,
      createdBy: new Types.ObjectId(actor.id),
      updatedBy: new Types.ObjectId(actor.id),
    })),
  );

  return docs.map((d) => toDto(d as SupplierPriceEntryDocument));
}

export async function updateSupplierPrice(
  id: string,
  patch: Partial<SupplierPriceCandidate> & { archived?: boolean },
  actor: AuthUser,
): Promise<SupplierPriceEntryDto> {
  if (isReadOnly(actor)) throw ApiError.forbidden('只读账号无法修改供应商底价');
  if (!Types.ObjectId.isValid(id)) throw ApiError.badRequest('记录 ID 格式不正确');
  const projectId = requireProjectId(actor);
  const doc = await SupplierPriceEntry.findOne({ _id: id, projectId });
  if (!doc) throw ApiError.notFound('供应商底价记录不存在');

  if (patch.productName !== undefined) doc.productName = patch.productName.trim();
  if (patch.category !== undefined) doc.category = patch.category.trim();
  if (patch.skuOrModel !== undefined) doc.skuOrModel = patch.skuOrModel.trim();
  if (patch.size !== undefined) doc.size = patch.size.trim();
  if (patch.materialAndCraft !== undefined) doc.materialAndCraft = patch.materialAndCraft.trim();
  if (patch.supplierName !== undefined) doc.supplierName = patch.supplierName.trim();
  if (patch.currency !== undefined) doc.currency = patch.currency;
  if (patch.incoterm !== undefined) doc.incoterm = patch.incoterm.trim();
  if (patch.taxIncluded !== undefined) doc.taxIncluded = Boolean(patch.taxIncluded);
  if (patch.tiers !== undefined) {
    doc.tiers = patch.tiers.map((t) => ({
      moq: Math.max(1, Math.round(Number(t.moq) || 1)),
      unitPrice: Math.max(0, Number(t.unitPrice) || 0),
      unit: (t.unit || 'pcs').trim(),
      note: (t.note || '').trim(),
    }));
  }
  if (patch.sampleFee !== undefined) doc.sampleFee = patch.sampleFee.trim();
  if (patch.leadTimeDays !== undefined) doc.leadTimeDays = patch.leadTimeDays.trim();
  if (patch.quotedAt !== undefined) doc.quotedAt = new Date(patch.quotedAt);
  if (patch.notes !== undefined) doc.notes = patch.notes.trim();
  if (patch.archived !== undefined) doc.archived = Boolean(patch.archived);
  doc.updatedBy = new Types.ObjectId(actor.id);

  await doc.save();
  return toDto(doc);
}

export async function deleteSupplierPrice(id: string, actor: AuthUser): Promise<void> {
  if (isReadOnly(actor)) throw ApiError.forbidden('只读账号无法删除供应商底价');
  if (!Types.ObjectId.isValid(id)) throw ApiError.badRequest('记录 ID 格式不正确');
  const projectId = requireProjectId(actor);
  const res = await SupplierPriceEntry.deleteOne({ _id: id, projectId });
  if (!res.deletedCount) throw ApiError.notFound('供应商底价记录不存在');
}

/**
 * Promotes an accumulated internal supplier cost record into the standard SKU
 * product catalog using the salesperson's chosen markup/margin rule.
 * Supplier identity is never written into customer-facing SKU fields.
 */
export async function promoteSupplierPriceToSku(
  id: string,
  options: {
    sku?: string;
    mode: MarkupMode;
    percent: number;
    targetCurrency: SupplierCurrency;
    exchangeRate: number;
    rounding?: RoundingRule;
  },
  actor: AuthUser,
): Promise<{ productId: string; sku: string; name: string; tierCount: number }> {
  if (!isAdmin(actor)) {
    throw ApiError.forbidden('仅管理员或项目管理员可将底价沉淀为标准产品 SKU');
  }
  if (!Types.ObjectId.isValid(id)) throw ApiError.badRequest('记录 ID 格式不正确');
  const projectId = requireProjectId(actor);
  const entry = await SupplierPriceEntry.findOne({ _id: id, projectId });
  if (!entry) throw ApiError.notFound('供应商底价记录不存在');
  if (!entry.tiers || entry.tiers.length === 0) {
    throw ApiError.badRequest('该底价记录缺少阶梯单价，无法转为标准 SKU');
  }

  const sortedTiers = [...entry.tiers].sort((a, b) => a.moq - b.moq);
  // Deduplicate identical MOQs keeping the lowest cost
  const uniqueTiers: ISupplierPriceTier[] = [];
  for (const t of sortedTiers) {
    const prev = uniqueTiers[uniqueTiers.length - 1];
    if (prev && prev.moq === t.moq) {
      if (t.unitPrice < prev.unitPrice) uniqueTiers[uniqueTiers.length - 1] = t;
    } else {
      uniqueTiers.push(t);
    }
  }

  const priceTiers: ProductPriceTier[] = uniqueTiers.map((tier, idx) => {
    const nextTier = uniqueTiers[idx + 1];
    const calc = computeCustomerUnitPrice({
      costUnitPrice: tier.unitPrice,
      sourceCurrency: entry.currency,
      targetCurrency: options.targetCurrency,
      exchangeRate: options.exchangeRate,
      mode: options.mode,
      percent: options.percent,
      rounding: options.rounding ?? 'cent',
    });
    return {
      minQuantity: Math.max(1, Math.round(tier.moq)),
      ...(nextTier && nextTier.moq > tier.moq ? { maxQuantity: Math.round(nextTier.moq) - 1 } : {}),
      unitPrice: Math.max(0.01, calc.customerUnitPrice),
      currency: options.targetCurrency,
      moq: `${tier.moq} ${tier.unit || 'pcs'}`,
      leadTime: entry.leadTimeDays || undefined,
    };
  });

  const specs: ProductSpec[] = [];
  if (entry.size?.trim()) {
    specs.push({ code: 'SIZE', name: '尺寸规格', value: entry.size.trim() });
  }
  if (entry.materialAndCraft?.trim()) {
    specs.push({ code: 'MATERIAL', name: '材质与工艺', value: entry.materialAndCraft.trim() });
  }

  const baseSku = (options.sku?.trim() || entry.skuOrModel?.trim() || `SP-${String(entry._id).slice(-6)}`)
    .toUpperCase()
    .replace(/[^A-Z0-9_-]+/g, '-')
    .slice(0, 60);

  let finalSku = baseSku || `SP-${String(entry._id).slice(-6).toUpperCase()}`;
  const conflict = await Product.findOne({ projectId, sku: finalSku }).select('_id').lean();
  if (conflict) {
    finalSku = `${finalSku.slice(0, 52)}-${Date.now().toString(36).slice(-4).toUpperCase()}`;
  }

  const firstCalc = computeCustomerUnitPrice({
    costUnitPrice: uniqueTiers[0].unitPrice,
    sourceCurrency: entry.currency,
    targetCurrency: options.targetCurrency,
    exchangeRate: options.exchangeRate,
    mode: options.mode,
    percent: options.percent,
    rounding: options.rounding ?? 'cent',
  });

  const created = await Product.create({
    projectId,
    sku: finalSku,
    name: entry.productName,
    category: entry.category || undefined,
    description: [entry.size, entry.materialAndCraft].filter(Boolean).join(' · ') || undefined,
    status: 'active',
    specs,
    priceTiers,
    moq: `${uniqueTiers[0].moq} ${uniqueTiers[0].unit || 'pcs'}`,
    leadTime: entry.leadTimeDays || undefined,
    unitCost: uniqueTiers[0].unitPrice,
    unitCostCurrency: entry.currency,
    targetMarginPct: Math.min(95, Math.max(0, Math.round(firstCalc.actualMarginPct))),
    notes: entry.notes || undefined,
    source: 'supplier_pricing_promotion',
    createdBy: new Types.ObjectId(actor.id),
  });

  return {
    productId: String(created._id),
    sku: created.sku,
    name: created.name,
    tierCount: created.priceTiers.length,
  };
}
