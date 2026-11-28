import { randomUUID } from 'node:crypto';
import type { Types } from 'mongoose';
import { Project } from '../models/Project';
import type { QuotationExchangeRate } from '../models/quotation-exchange-rate';
import { roundMoney } from '../models/Quotation';
import type { QuotationCurrency } from '../constants';
import type { AuthUser } from '../types/express';
import { currentOrganizationId } from '../models/tenant-context';
import { isProjectManager, requireProjectId } from '../utils/access';
import { ApiError } from '../utils/ApiError';

export async function getProjectExchangeRate(projectId: Types.ObjectId): Promise<QuotationExchangeRate | undefined> {
  const organizationId = currentOrganizationId();
  if (!organizationId) return undefined;
  const project = await Project.findOne({ _id: projectId, organizationId, status: 'active' })
    .select('quotationExchangeRate').lean();
  return project?.quotationExchangeRate;
}

export async function configureProjectExchangeRate(
  actor: AuthUser,
  input: Pick<QuotationExchangeRate, 'rates' | 'validUntil'> & { expectedVersion: string | null },
): Promise<QuotationExchangeRate> {
  if (!isProjectManager(actor)) throw ApiError.forbidden('项目管理员才能维护报价汇率');
  const organizationId = currentOrganizationId();
  if (!organizationId) throw ApiError.notFound('项目不存在或无权访问');
  const recordedAt = new Date();
  if (input.validUntil <= recordedAt) throw ApiError.badRequest('汇率有效期必须晚于当前时间');
  const rate = { version: randomUUID(), recordedAt, validUntil: input.validUntil, rates: input.rates };
  const updated = await Project.updateOne({
    _id: requireProjectId(actor), organizationId, status: 'active',
    'quotationExchangeRate.version': input.expectedVersion,
  }, { $set: { quotationExchangeRate: rate } });
  if (!updated.matchedCount) throw ApiError.conflict('项目汇率已变更，请刷新后重新提交');
  return rate;
}

export function activeExchangeRate(rate?: QuotationExchangeRate): QuotationExchangeRate | undefined {
  return rate && rate.validUntil.getTime() > Date.now() ? rate : undefined;
}

export function convertQuotationAmount(
  amount: number,
  from: QuotationCurrency,
  to: QuotationCurrency,
  rate?: QuotationExchangeRate,
): number | undefined {
  if (from === to) return amount;
  const fromRate = from === 'USD' ? 1 : rate?.rates?.[from];
  const toRate = to === 'USD' ? 1 : rate?.rates?.[to];
  if (!fromRate || !toRate) return undefined;
  return amount * fromRate / toRate;
}

export function reportQuotationAmount(
  quote: { totalAmount?: number; grandTotal?: number; estimatedFreight?: number; currency?: QuotationCurrency; exchangeRate?: QuotationExchangeRate },
  includeFreight = true,
): number | undefined {
  const subtotal = quote.totalAmount ?? 0;
  const amt = includeFreight ? quote.grandTotal ?? roundMoney(subtotal + (quote.estimatedFreight ?? 0)) : subtotal;
  // A legacy document with no currency used the original model's USD default.
  const converted = convertQuotationAmount(amt, quote.currency ?? 'USD', 'USD', quote.exchangeRate);
  return converted === undefined ? undefined : roundMoney(converted);
}
