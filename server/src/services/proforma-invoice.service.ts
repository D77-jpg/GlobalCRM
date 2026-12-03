import { Types, type ClientSession } from 'mongoose';
import { Contact, Customer, Deal, Project, Quotation } from '../models';
import { ProformaInvoice, type ProformaInvoiceDocument } from '../models/ProformaInvoice';
import { ProjectPaymentProfile } from '../models/ProjectPaymentProfile';
import { SampleOrder } from '../models/SampleOrder';
import type { AuthUser } from '../types/express';
import { isProjectManager, isReadOnly, salesCustomerScope } from '../utils/access';
import { ApiError } from '../utils/ApiError';
import { buildPaginated } from '../utils/pagination';
import { splitInvoiceAmount, toFulfillmentMinor } from './fulfillment-money';
import { billingScope } from './project-payment-profile.service';
import { canIssueQuotation, quotationApprovalPolicy } from './quotation-approval-policy.service';
import { claimSampleFeeCredit } from './sample-order.service';

type InvoiceInput = { quotationId: string; quotationVersion: number; templateKey: string;
  templateVersion: number; sampleId?: string | null };
type BillingScope = ReturnType<typeof billingScope>;
type InvoiceScope = BillingScope & { accountId: Types.ObjectId; dealId: Types.ObjectId };
type Page = { page: number; limit: number };

export function invoiceDto(row: ProformaInvoiceDocument, showCost = false) {
  const { _id, accountId, dealId, invoiceNo, quotationId, quotationNo, quotationVersion, title, seller, buyer, contactName,
    items, currency, incoterm, destination, shippingMethod, leadTime, paymentTerms, template, templateVersion, itemsMinor,
    freightMinor, sampleId, sampleCreditMinor, payableMinor, depositDueMinor, balanceDueMinor, paidMinor,
    actualCostMinor, costReference, issuedAt } = row;
  const depositPaidMinor = Math.min(depositDueMinor, paidMinor);
  const balancePaidMinor = Math.min(balanceDueMinor, paidMinor - depositPaidMinor);
  return {
    id: String(_id), accountId, dealId, invoiceNo, quotationId, quotationNo, quotationVersion, title, seller, buyer,
    contactName, items, currency, incoterm, destination, shippingMethod, leadTime, paymentTerms, template, templateVersion,
    itemsMinor, freightMinor, sampleId, sampleCreditMinor, payableMinor, depositDueMinor, balanceDueMinor, paidMinor,
    depositPaidMinor, balancePaidMinor, outstandingMinor: Math.max(0, payableMinor - paidMinor),
    excessMinor: Math.max(0, paidMinor - payableMinor), issuedAt,
    ...(showCost ? { actualCostMinor, costReference,
      realizedMarginMinor: actualCostMinor !== undefined && paidMinor >= payableMinor ? payableMinor - actualCostMinor : null } : {}),
  };
}

async function invoiceAccount(scope: BillingScope, accountId: Types.ObjectId, actor: AuthUser, session?: ClientSession) {
  const account = await Customer.findOne({ _id: accountId, ...salesCustomerScope(actor), ...scope })
    .select('name company ownerId').session(session ?? null).lean();
  if (!account) throw ApiError.notFound('客户不存在或无权访问');
  return account;
}

async function replayInvoice(scope: InvoiceScope, input: InvoiceInput, session?: ClientSession) {
  const existing = await ProformaInvoice.findOne({ ...scope, quotationId: input.quotationId }).session(session ?? null);
  if (!existing) return null;
  if (existing.quotationVersion !== input.quotationVersion || existing.templateVersion !== input.templateVersion ||
    existing.template.key !== input.templateKey || (input.sampleId !== undefined && (input.sampleId ?? '') !== String(existing.sampleId ?? ''))) {
    throw ApiError.conflict('此报价已生成 PI，请使用原单据');
  }
  return existing;
}

async function creditCandidate(scope: InvoiceScope, input: InvoiceInput, quantity: number, currency: ProformaInvoiceDocument['currency'], session: ClientSession) {
  if (input.sampleId !== undefined) return input.sampleId ? new Types.ObjectId(input.sampleId) : undefined;
  if (!Number.isSafeInteger(quantity)) return undefined;
  const options = await SampleOrder.find({
    ...scope, currency, creditMinimumQuantity: { $gte: 1, $lte: quantity }, feeMinor: { $gt: 0 },
    feeConfirmedAt: { $type: 'date' }, creditedPiId: { $exists: false },
    $expr: { $ne: [{ $ifNull: [
      { $getField: { field: 'confirmedAt', input: { $arrayElemAt: ['$versions', -1] } } }, null,
    ] }, null] },
  }).select('_id').session(session).limit(2).lean();
  if (options.length > 1) throw ApiError.conflict('存在多份可抵扣样品单，请明确选择');
  return options[0]?._id;
}

export async function issueProformaInvoice(accountId: string, dealId: string, actor: AuthUser, input: InvoiceInput) {
  if (isReadOnly(actor)) throw ApiError.forbidden();
  const project = billingScope(actor);
  const scope: InvoiceScope = { ...project, accountId: new Types.ObjectId(accountId), dealId: new Types.ObjectId(dealId) };
  const showCost = isProjectManager(actor);
  try {
    const invoice = await ProformaInvoice.db.transaction(async session => {
      const account = await invoiceAccount(project, scope.accountId, actor, session);
      const existing = await replayInvoice(scope, input, session);
      if (existing) return existing;

      const deal = await Deal.findOne({ ...project, _id: scope.dealId, accountId: scope.accountId }).session(session).lean();
      if (!deal) throw ApiError.notFound('商机不存在或无权访问');
      const quote = await Quotation.findOne({ ...project, _id: input.quotationId, customerId: scope.accountId,
        dealId: scope.dealId }).select('+approvalFingerprint').session(session).lean();
      if (!quote) throw ApiError.notFound('报价单不存在或不属于当前商机');
      if (quote.version !== input.quotationVersion || quote.status !== 'accepted' || quote.approvalStatus !== 'approved' ||
          quote.items.some(item => item.pricingStatus === 'pending')) {
        throw ApiError.conflict('PI 仅能来自已接受且核准的当前报价版本');
      }
      const policy = await quotationApprovalPolicy(project.projectId, quote, session, project.organizationId);
      if (!canIssueQuotation(quote, policy) || quote.approvalFingerprint !== policy.fingerprint) {
        throw ApiError.conflict('报价依据已变化，请重新提交核准');
      }
      const profile = await ProjectPaymentProfile.findOne(project).session(session).lean();
      const template = profile?.templates.find(value => value.key === input.templateKey);
      if (!template || profile?.version !== input.templateVersion || template.currency !== quote.currency) {
        throw ApiError.conflict('收款模板已变更、缺失或与报价币种不一致');
      }
      const brand = await Project.findOne({ _id: project.projectId, organizationId: project.organizationId, status: 'active' })
        .select('companyName').session(session).lean();
      if (!brand) throw ApiError.notFound('项目不存在或无权访问');
      const contact = deal.contactId ? await Contact.findOne({ ...project, _id: deal.contactId, accountId: scope.accountId })
        .select('name').session(session).lean() : null;

      const items = quote.items.map(({ productId, sku, productName, model, colorSpec, quantity, unitPrice, amount }) => ({
        productId, sku, productName, model, colorSpec, quantity, unitPrice, amountMinor: toFulfillmentMinor(amount),
      }));
      const itemsMinor = toFulfillmentMinor(quote.totalAmount);
      const freightMinor = toFulfillmentMinor(quote.estimatedFreight ?? 0);
      const grossMinor = itemsMinor + freightMinor;
      if (items.reduce((sum, line) => sum + line.amountMinor, 0) !== itemsMinor ||
          grossMinor !== toFulfillmentMinor(quote.grandTotal ?? grossMinor / 100)) {
        throw ApiError.conflict('报价历史金额需要复核后才能开 PI');
      }
      const quantity = items.reduce((total, line) => total + line.quantity, 0);
      const piId = new Types.ObjectId();
      const sampleId = await creditCandidate(scope, input, quantity, quote.currency, session);
      const credit = sampleId ? await claimSampleFeeCredit(scope, { sampleId, piId, currency: quote.currency, quantity, grossMinor }, session) : undefined;
      const sampleCreditMinor = credit?.amountMinor ?? 0;
      const [created] = await ProformaInvoice.create([{
        _id: piId, ...scope, quotationId: quote._id, quotationNo: quote.quotationNo, quotationVersion: quote.version,
        invoiceNo: 'PI-' + quote.quotationNo, title: quote.title, seller: brand.companyName,
        buyer: account.company || account.name, contactName: contact?.name || account.name, items, currency: quote.currency,
        incoterm: quote.incoterm, destination: quote.destinationPort, shippingMethod: quote.shippingMethod,
        leadTime: quote.leadTime, paymentTerms: quote.paymentTerms, template, templateVersion: profile.version,
        itemsMinor, freightMinor, sampleId, sampleCreditMinor, ...splitInvoiceAmount(grossMinor, sampleCreditMinor, template),
        issuedBy: new Types.ObjectId(actor.id), issuedAt: new Date(),
      }], { session });
      return created;
    });
    return invoiceDto(invoice, showCost);
  } catch (error) {
    if ((error as { code?: number }).code !== 11000) throw error;
    await invoiceAccount(project, scope.accountId, actor);
    const existing = await replayInvoice(scope, input);
    if (!existing) throw ApiError.conflict('报价已由其他业务操作生成 PI');
    return invoiceDto(existing, showCost);
  }
}

export async function listDealInvoices(accountId: string, dealId: string, actor: AuthUser, { page, limit }: Page) {
  const project = billingScope(actor);
  const scope = { ...project, accountId: new Types.ObjectId(accountId), dealId: new Types.ObjectId(dealId) };
  await invoiceAccount(project, scope.accountId, actor);
  if (!await Deal.exists({ ...project, _id: scope.dealId, accountId: scope.accountId })) throw ApiError.notFound('商机不存在');
  const [rows, total] = await Promise.all([
    ProformaInvoice.find(scope).sort({ issuedAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit),
    ProformaInvoice.countDocuments(scope),
  ]);
  return buildPaginated(rows.map(row => invoiceDto(row, isProjectManager(actor))), total, page, limit);
}

export async function listInvoiceQuotes(accountId: string, dealId: string, actor: AuthUser, { page, limit }: Page) {
  const project = billingScope(actor);
  await invoiceAccount(project, new Types.ObjectId(accountId), actor);
  const filter = { ...project, customerId: accountId, dealId, status: 'accepted', approvalStatus: 'approved' } as const;
  const [rows, total] = await Promise.all([
    Quotation.find(filter).select('quotationNo version title currency').sort({ updatedAt: -1, _id: -1 })
      .skip((page - 1) * limit).limit(limit).lean(),
    Quotation.countDocuments(filter),
  ]);
  return buildPaginated(rows.map(row => ({ id: String(row._id), quotationNo: row.quotationNo,
    version: row.version, title: row.title, currency: row.currency })), total, page, limit);
}

export async function findInvoiceForActor(id: string, actor: AuthUser, mode: 'sales' | 'read') {
  const scope = billingScope(actor);
  const row = await ProformaInvoice.findOne({ _id: id, ...scope });
  if (!row) throw ApiError.notFound('PI 不存在或无权访问');
  const isReviewer = mode === 'read' && Boolean(await ProjectPaymentProfile.exists({ ...scope, reviewers: actor.id }));
  if (!isReviewer) await invoiceAccount(scope, row.accountId, actor);
  return { row, showCost: isReviewer || isProjectManager(actor) };
}
