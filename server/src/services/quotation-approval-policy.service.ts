import { createHash } from 'node:crypto';
import { Types, type ClientSession, type FilterQuery } from 'mongoose';
import { Product, type IProduct, type IQuotation, type IQuotationItem } from '../models';
import type { QuotationCurrency, QuotationStatus } from '../constants';
import { currentOrganizationId } from '../models/tenant-context';
import type { QuotationExchangeRate } from '../models/quotation-exchange-rate';
import { convertQuotationAmount } from './quotation-exchange-rate.service';

type ApprovalItem = Pick<IQuotationItem, 'sku' | 'productName' | 'quantity' | 'unitPrice' | 'pricingStatus'> & {
  productId?: string | Types.ObjectId;
};
type ApprovalQuote = {
  items: ApprovalItem[];
  currency: QuotationCurrency;
  exchangeRate?: QuotationExchangeRate;
};
type StoredApproval = Pick<IQuotation, 'approvalStatus' | 'approvalFingerprint'>;

function normalizedSku(sku?: string) {
  return sku?.trim().toUpperCase() || '';
}

export function isOfficialQuotationStatus(status?: QuotationStatus): boolean {
  return status === 'sent' || status === 'negotiating' || status === 'accepted';
}

export async function quotationApprovalPolicy(
  projectId: Types.ObjectId, quote: ApprovalQuote, session?: ClientSession, organizationId = currentOrganizationId(),
) {
  const productIds = [...new Set(quote.items.flatMap(item => item.productId ? [String(item.productId)] : []))];
  const skus = [...new Set(quote.items.map(item => normalizedSku(item.sku)).filter(Boolean))];
  const names = [...new Set(quote.items.flatMap(item => !item.productId ? [item.productName.trim()] : []))];
  const filters: FilterQuery<IProduct>[] = [
    ...(productIds.length ? [{ _id: { $in: productIds } }] : []),
    ...(skus.length ? [{ sku: { $in: skus } }] : []),
    ...(names.length ? [{ name: { $in: names } }] : []),
  ];
  const products = filters.length && organizationId ? await Product.find({ projectId, organizationId, $or: filters })
    .select('sku name floorPrice floorPriceCurrency unitCost unitCostCurrency targetMarginPct').session(session ?? null).lean() : [];
  const byId = new Map(products.map(product => [String(product._id), product]));
  const bySku = new Map(products.map(product => [normalizedSku(product.sku), product]));
  const byName = new Map<string, typeof products>();
  for (const product of products) {
    const group = byName.get(product.name) ?? [];
    group.push(product);
    byName.set(product.name, group);
  }

  let required = false;
  const priceBasis = quote.items.map(item => {
    const sku = normalizedSku(item.sku);
    const explicit = item.productId ? byId.get(String(item.productId)) : undefined;
    const skuProduct = sku ? bySku.get(sku) : undefined;
    const matches = byName.get(item.productName.trim()) ?? [];
    const product = explicit ?? skuProduct ?? (!item.productId && matches.length === 1 ? matches[0] : undefined);
    if (item.pricingStatus === 'pending' || (item.productId && !explicit) || (explicit && skuProduct && explicit !== skuProduct) ||
        (!item.productId && !skuProduct && matches.length > 1)) required = true;
    const nativePrice = item.unitPrice;
    const floor = product?.floorPrice;
    const cost = product?.unitCost;
    const minimumMargin = product?.targetMarginPct ?? 20;
    if (typeof floor === 'number') {
      const proposed = product?.floorPriceCurrency
        ? convertQuotationAmount(nativePrice, quote.currency, product.floorPriceCurrency, quote.exchangeRate) : undefined;
      if (proposed === undefined || proposed + Number.EPSILON < floor) required = true;
    }
    if (typeof cost === 'number' || product?.targetMarginPct !== undefined) {
      const baseCost = typeof cost === 'number' && product?.unitCostCurrency
        ? convertQuotationAmount(cost, product.unitCostCurrency, quote.currency, quote.exchangeRate) : undefined;
      if (baseCost === undefined || nativePrice <= 0 || (nativePrice - baseCost) / nativePrice * 100 < minimumMargin) required = true;
    }
    return [item.productId ? String(item.productId) : null, sku, item.productName.trim(), item.quantity,
      nativePrice, item.pricingStatus ?? 'approved', product ? String(product._id) : null,
      floor ?? null, product?.floorPriceCurrency ?? null, cost ?? null, product?.unitCostCurrency ?? null,
      product?.targetMarginPct ?? null];
  });
  const fingerprint = createHash('sha256').update(JSON.stringify([
    quote.currency, quote.exchangeRate?.version ?? null, priceBasis,
  ])).digest('hex');
  return { required, fingerprint };
}

export function canIssueQuotation(approval: StoredApproval, policy: Awaited<ReturnType<typeof quotationApprovalPolicy>>): boolean {
  if (approval.approvalStatus === 'pending_approval' || approval.approvalStatus === 'rejected') return false;
  if (!policy.required) return true;
  return approval.approvalStatus === 'approved' && approval.approvalFingerprint === policy.fingerprint;
}

export async function canCiteOfficialQuotation(quote: Pick<IQuotation,
  'projectId' | 'organizationId' | 'status' | 'validityDate' | 'items' | 'currency' | 'exchangeRate' | 'approvalStatus' | 'approvalFingerprint'>) {
  if (!isOfficialQuotationStatus(quote.status) || !quote.validityDate || quote.validityDate <= new Date() ||
      quote.items.some(item => item.pricingStatus === 'pending')) return false;
  return canIssueQuotation(quote, await quotationApprovalPolicy(quote.projectId, quote, undefined, quote.organizationId));
}
