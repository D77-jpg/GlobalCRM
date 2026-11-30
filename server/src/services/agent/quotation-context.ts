import type { AuthUser } from '../../types/express';
import { getCustomerByIdOrThrow } from '../customer.service';
import { getQuotation } from '../quotation.service';
import { Types } from 'mongoose';
import { renderApprovedQuotationPdf } from '../quotation-pdf.service';
import { ApiError } from '../../utils/ApiError';
import type { KnowledgeSource, KnowledgeTerm } from './knowledge-types';
import type { QuotationLetterAttachment } from '../../models/DevelopmentLetter';

/** Exact saved record, never editor content or an approved instruction to send.
 * Both services enforce the current organization/project/customer access. */
export async function readAgentQuotation(quotationId: string, actor: AuthUser) {
  const quotation = await getQuotation(quotationId, actor);
  const customer = await getCustomerByIdOrThrow(quotation.customerId, actor);
  return {
    id: quotation.id, quotationNo: quotation.quotationNo, customerId: customer.id,
    customer: { id: customer.id, name: customer.name, company: customer.company ?? null },
    title: quotation.title, version: quotation.version, currency: quotation.currency, exchangeRate: quotation.exchangeRate ?? null,
    items: quotation.items, totalAmount: quotation.totalAmount, grandTotal: quotation.grandTotal ?? null,
    incoterm: quotation.incoterm ?? null, shippingMethod: quotation.shippingMethod ?? null,
    destinationPort: quotation.destinationPort ?? null, estimatedFreight: quotation.estimatedFreight ?? null,
    validityDate: quotation.validityDate ?? null, paymentTerms: quotation.paymentTerms ?? null,
    leadTime: quotation.leadTime ?? null, moq: quotation.moq ?? null, notes: quotation.notes ?? null,
    status: quotation.status, approvalStatus: quotation.approvalStatus ?? null, approvalNote: quotation.approvalNote ?? null,
    approvedBy: quotation.approvedBy ?? null, approvedAt: quotation.approvedAt ?? null,
    createdBy: quotation.createdBy ?? null, createdAt: quotation.createdAt, updatedAt: quotation.updatedAt,
    sourceScope: { kind: 'saved_quotation', excludesUnsavedEditorChanges: true, grantsWriteOrSendPermission: false, orderRecordsQueried: false },
  };
}

/** Preparing an external explanation uses the existing official PDF gate,
 * not the more permissive saved-record access used by internal questions. */
export async function readApprovedAgentQuotation(quotationId: string, actor: AuthUser) {
  const quotation = await readAgentQuotation(quotationId, actor);
  if (!quotation.validityDate || new Date(quotation.validityDate).getTime() <= Date.now()) {
    throw new ApiError(409,'当前报价缺少有效期或已过期，请先更新并核准报价','CONFLICT',[{field:'agent',message:'QUOTATION_APPROVAL_REQUIRED'}]);
  }
  const pdf = await renderApprovedQuotationPdf({ projectId: actor.projectId!, organizationId: actor.organizationId!,
    customerId: quotation.customerId, quotationId, expectedVersion: quotation.version }).catch(error=>{
      if(error instanceof ApiError&&error.statusCode===409)throw new ApiError(409,'请先核准当前报价','CONFLICT',[{field:'agent',message:'QUOTATION_APPROVAL_REQUIRED'}]);
      throw error;
    });
  if (pdf.buffer.length > 10 * 1024 * 1024) throw ApiError.conflict('核准报价附件超过 10 MB');
  const attachment: QuotationLetterAttachment = { quotationId: new Types.ObjectId(quotationId),
    quotationNo: pdf.quotationNo, version: pdf.version, etag: pdf.etag };
  const products = [...new Set(quotation.items.map(item => item.productName))];
  const applicability = `Only saved quotation ${quotation.quotationNo} for ${quotation.customer.company || quotation.customer.name}; not a new price for another customer, product or quantity.`;
  const terms: KnowledgeTerm[] = quotation.items.map((item, index) => ({ topic: 'price', value: String(item.unitPrice),
    publicationIndex: index, unit: 'per piece', currency: quotation.currency, mode: 'confirmed',
    conditions: `${item.productName}; quotation line ${index + 1}; quoted quantity ${item.quantity}; quotation ${quotation.quotationNo}`,
    scope: { reviewed: true, measure: 'amount', products: [item.productName], processes: [], exclusions: [], polarity: 'affirmed',
      quantity: { min: item.quantity, max: item.quantity, minInclusive: true, maxInclusive: true, unit: 'pcs' } } }));
  for (const [topic, value] of [['payment', quotation.paymentTerms], ['lead_time', quotation.leadTime], ['trade_terms', quotation.incoterm]] as const) {
    if (value) terms.push({ topic, value, publicationIndex: terms.length, mode: 'confirmed', conditions: applicability,
      scope: { reviewed: true, products, processes: [], exclusions: [], polarity: 'affirmed' } });
  }
  const source: KnowledgeSource = { sourceId: `quotation:${quotation.id}:v${quotation.version}`, kind: 'quotation', category: 'trade',
    quotationId: quotation.id, customerId: quotation.customerId, version: quotation.version, title: quotation.quotationNo,
    source: '当前已核准报价', content: JSON.stringify(quotation), applicability, products, terms,
    validFrom: new Date(quotation.updatedAt).toISOString(), validUntil: new Date(quotation.validityDate).toISOString(),
    quotationBinding: { etag: pdf.etag } };
  // PDF rendering is asynchronous: re-read exact saved values before exposing
  // their binding, so a concurrent edit cannot mix old values with a new PDF.
  if (JSON.stringify(await readAgentQuotation(quotationId, actor)) !== JSON.stringify(quotation)) {
    throw ApiError.conflict('核对期间报价已变化，请重新准备');
  }
  return { quotation, attachment, source };
}
