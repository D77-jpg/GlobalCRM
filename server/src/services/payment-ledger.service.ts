import { createHash } from 'node:crypto';
import { Types } from 'mongoose';
import { createLogger } from '../config/logger';
import type { QuotationCurrency } from '../constants';
import { PaymentLedger, type PaymentLedgerDocument } from '../models/PaymentLedger';
import { ProformaInvoice } from '../models/ProformaInvoice';
import type { AuthUser } from '../types/express';
import { isReadOnly } from '../utils/access';
import { ApiError } from '../utils/ApiError';
import { buildPaginated } from '../utils/pagination';
import { MAX_FULFILLMENT_MINOR, settlePayment } from './fulfillment-money';
import { billingScope, requirePaymentReviewer } from './project-payment-profile.service';
import { findInvoiceForActor, invoiceDto } from './proforma-invoice.service';
import { deleteObject, getObject, putObject } from './storage.service';

export const MAX_PAYMENT_SLIP_BYTES = 8 * 1024 * 1024;
const logger = createLogger('payment-ledger');
type Page = { page: number; limit: number };
type Decision = ({ decision: 'rejected'; note: string }) | {
  decision: 'confirmed'; currency: QuotationCurrency; grossMinor: number; feeMinor: number;
  rateToInvoice: string; note?: string; actualCost?: { amountMinor: number; reference: string };
};

function receiptDto(row: PaymentLedgerDocument) {
  const { _id, invoiceId, reference, status, submittedBy, reviewedBy, reviewedAt, reviewNote,
    currency, grossMinor, feeMinor, rateToInvoice, netInvoiceMinor, feeInvoiceMinor, createdAt } = row;
  return { id: String(_id), invoiceId, reference, status, submittedBy, reviewedBy, reviewedAt, reviewNote,
    currency, grossMinor, feeMinor, rateToInvoice, netInvoiceMinor, feeInvoiceMinor, createdAt };
}

function decodeSlip(value: string) {
  const bytes = Buffer.from(value, 'base64');
  if (!bytes.length || bytes.length > MAX_PAYMENT_SLIP_BYTES || bytes.toString('base64') !== value) {
    throw ApiError.badRequest('凭据文件大于 8 MiB 或编码无效');
  }
  const signature = bytes.subarray(0, 8);
  const mime = signature.subarray(0, 5).toString() === '%PDF-'
    ? 'application/pdf'
    : signature.toString('hex') === '89504e470d0a1a0a'
      ? 'image/png'
      : signature.subarray(0, 3).toString('hex') === 'ffd8ff' ? 'image/jpeg' : null;
  if (!mime) throw ApiError.badRequest('仅支持 PDF、PNG 或 JPEG 水单');
  return { bytes, mime, sha: createHash('sha256').update(bytes).digest('hex') };
}

export async function submitPaymentSlip(invoiceId: string, actor: AuthUser, input: { reference: string; base64: string }) {
  if (isReadOnly(actor)) throw ApiError.forbidden();
  const { row: invoice } = await findInvoiceForActor(invoiceId, actor, 'sales');
  const scope = billingScope(actor);
  const submittedBy = new Types.ObjectId(actor.id);
  const { bytes, mime, sha } = decodeSlip(input.base64);
  const reference = input.reference.normalize('NFKC').replace(/\s+/gu, '').toUpperCase();
  if (!reference || reference.length > 100) throw ApiError.badRequest('凭据流水号无效');
  const matching = { ...scope, invoiceId: invoice._id, submittedBy, slipSha256: sha, reference };
  const existing = await PaymentLedger.findOne(matching);
  if (existing) return receiptDto(existing);

  const id = new Types.ObjectId();
  const slipKey = `payment-slips/${scope.organizationId}/${scope.projectId}/${id}`;
  await putObject(slipKey, bytes, mime);
  try {
    const row = await PaymentLedger.create({ _id: id, ...matching, slipKey, slipMime: mime, slipSize: bytes.length });
    return receiptDto(row);
  } catch (error) {
    if ((error as { code?: number }).code === 11000) {
      // This insertion did not win either unique index. Its object key is request-owned.
      await deleteObject(slipKey).catch(() => logger.warn('重复水单的临时文件未能清理'));
      const replay = await PaymentLedger.findOne(matching);
      if (replay) return receiptDto(replay);
      throw ApiError.conflict('该水单或流水号已认领');
    }
    // An uncertain database acknowledgement must not delete a potentially committed slip.
    logger.warn('水单登记结果待核对');
    throw error;
  }
}

export async function listInvoicePayments(invoiceId: string, actor: AuthUser, { page, limit }: Page) {
  const { row } = await findInvoiceForActor(invoiceId, actor, 'read');
  const where = { ...billingScope(actor), invoiceId: row._id };
  const [rows, total] = await Promise.all([
    PaymentLedger.find(where).sort({ createdAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit),
    PaymentLedger.countDocuments(where),
  ]);
  return buildPaginated(rows.map(receiptDto), total, page, limit);
}

export async function listProjectPayments(actor: AuthUser, input: Page & { status: 'pending' | 'confirmed' | 'rejected' }) {
  const scope = await requirePaymentReviewer(actor);
  const where = { ...scope, status: input.status };
  const [rows, total] = await Promise.all([
    PaymentLedger.find(where).sort({ createdAt: 1, _id: 1 }).skip((input.page - 1) * input.limit).limit(input.limit),
    PaymentLedger.countDocuments(where),
  ]);
  const invoices = await ProformaInvoice.find({ ...scope, _id: { $in: rows.map(row => row.invoiceId) } })
    .select('invoiceNo buyer currency payableMinor paidMinor').lean();
  const byId = new Map(invoices.map(invoice => [String(invoice._id), invoice]));
  return buildPaginated(rows.map(row => {
    const invoice = byId.get(String(row.invoiceId));
    return { ...receiptDto(row), invoice: invoice ? { number: invoice.invoiceNo, buyer: invoice.buyer,
      currency: invoice.currency, payableMinor: invoice.payableMinor, paidMinor: invoice.paidMinor } : null };
  }), total, input.page, input.limit);
}

async function readVerifiedSlip(row: PaymentLedgerDocument) {
  const bytes = await getObject(row.slipKey, MAX_PAYMENT_SLIP_BYTES);
  if (bytes.length !== row.slipSize || createHash('sha256').update(bytes).digest('hex') !== row.slipSha256) {
    throw ApiError.conflict('水单文件校验失败，须由管理员复核');
  }
  return bytes;
}

export async function downloadPaymentSlip(id: string, actor: AuthUser) {
  const row = await PaymentLedger.findOne({ ...billingScope(actor), _id: id }).select('+slipKey +slipSha256');
  if (!row) throw ApiError.notFound('水单不存在或无权访问');
  await findInvoiceForActor(String(row.invoiceId), actor, 'read');
  const bytes = await readVerifiedSlip(row);
  const extensions: Record<string, string> = { 'application/pdf': 'pdf', 'image/png': 'png', 'image/jpeg': 'jpg' };
  return { bytes, type: row.slipMime, filename: 'payment-slip.' + extensions[row.slipMime] };
}

export async function reviewPayment(id: string, actor: AuthUser, input: Decision) {
  if (isReadOnly(actor)) throw ApiError.forbidden();
  if (input.decision === 'confirmed') {
    const scope = await requirePaymentReviewer(actor);
    const slip = await PaymentLedger.findOne({ ...scope, _id: id }).select('+slipKey +slipSha256');
    if (!slip) throw ApiError.notFound('水单不存在或无权访问');
    if (String(slip.submittedBy) === actor.id) throw ApiError.forbidden('提交人与核款人须分离');
    if (slip.status !== 'pending') throw ApiError.conflict('水单已复核，请刷新记录');
    await readVerifiedSlip(slip);
  }
  return PaymentLedger.db.transaction(async session => {
    const scope = await requirePaymentReviewer(actor, session);
    const row = await PaymentLedger.findOne({ ...scope, _id: id }).session(session);
    if (!row) throw ApiError.notFound('水单不存在或无权访问');
    if (String(row.submittedBy) === actor.id) throw ApiError.forbidden('提交人与核款人须分离');
    if (row.status !== 'pending') throw ApiError.conflict('水单已复核，请刷新记录');
    const invoice = await ProformaInvoice.findOne({ ...scope, _id: row.invoiceId }).session(session);
    if (!invoice) throw ApiError.conflict('水单关联的 PI 不存在');
    if (input.decision === 'confirmed') {
      const fx = settlePayment(input.grossMinor, input.feeMinor, input.rateToInvoice, input.currency === invoice.currency);
      row.set({ currency: input.currency, grossMinor: input.grossMinor, feeMinor: input.feeMinor,
        rateToInvoice: input.rateToInvoice, ...fx });
      const paid = invoice.paidMinor + fx.netInvoiceMinor;
      if (!Number.isSafeInteger(paid) || paid > MAX_FULFILLMENT_MINOR) throw ApiError.conflict('累计实收超出上限');
      invoice.paidMinor = paid;
      if (input.actualCost) {
        invoice.actualCostMinor = input.actualCost.amountMinor;
        invoice.costReference = input.actualCost.reference;
        row.actualCostMinor = input.actualCost.amountMinor;
        row.costReference = input.actualCost.reference;
      }
      await invoice.save({ session });
    }
    row.set({ status: input.decision, reviewedBy: new Types.ObjectId(actor.id), reviewedAt: new Date(), reviewNote: input.note });
    await row.save({ session });
    return { receipt: receiptDto(row), invoice: invoiceDto(invoice, true) };
  });
}
