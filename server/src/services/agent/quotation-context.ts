import type { AuthUser } from '../../types/express';
import { getCustomerByIdOrThrow } from '../customer.service';
import { getQuotation } from '../quotation.service';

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
