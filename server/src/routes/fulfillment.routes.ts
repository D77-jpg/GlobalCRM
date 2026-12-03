import { Router } from 'express';
import { z } from 'zod';
import { QUOTATION_CURRENCY } from '../constants';
import { validate } from '../middleware/validate.middleware';
import { PAYMENT_METHODS, SAMPLE_CREDIT_MODES } from '../models/ProjectPaymentProfile';
import { MAX_FULFILLMENT_MINOR, settlementRatePattern } from '../services/fulfillment-money';
import {
  MAX_PAYMENT_SLIP_BYTES, downloadPaymentSlip, listInvoicePayments, listProjectPayments, reviewPayment, submitPaymentSlip,
} from '../services/payment-ledger.service';
import { findInvoiceForActor, invoiceDto, issueProformaInvoice, listDealInvoices, listInvoiceQuotes } from '../services/proforma-invoice.service';
import { renderProformaDocument } from '../services/proforma-pdf.service';
import { paymentProfile, savePaymentProfile } from '../services/project-payment-profile.service';
import { exportTradeShipment } from '../services/trade-shipment-documents';
import { createTradeShipment, getTradeShipment, sourceShipmentDocument, updateTradeShipment } from '../services/trade-shipment.service';
import { asyncHandler } from '../utils/asyncHandler';
import { sendSuccess } from '../utils/pagination';
import { objectIdSchema, paginationQuerySchema } from '../validators/common';
import { cartonSchema } from '../validators/product.validator';

const page = paginationQuerySchema.pick({ page: true, limit: true });
const entry = z.object({ id: objectIdSchema });
const deal = z.object({ accountId: objectIdSchema, dealId: objectIdSchema });
const amount = z.number().int().min(0).max(MAX_FULFILLMENT_MINOR);
const profileVersion = z.number().int().min(1).max(1_000_000_000);
const key = z.string().trim().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/);
const template = z.object({
  key, label: z.string().trim().min(1).max(120), currency: z.enum(QUOTATION_CURRENCY),
  method: z.enum(PAYMENT_METHODS), paymentInstructions: z.string().trim().min(1).max(1200),
  depositBps: z.number().int().min(0).max(10_000), sampleCreditMode: z.enum(SAMPLE_CREDIT_MODES),
}).strict();
const profile = z.object({
  expectedVersion: z.number().int().min(0).max(1_000_000_000),
  reviewerIds: z.array(objectIdSchema).max(50).refine(values => new Set(values.map(id => id.toLowerCase())).size === values.length),
  templates: z.array(template).max(30).refine(values => new Set(values.map(value => value.key)).size === values.length),
}).strict();
const newInvoice = z.object({
  quotationId: objectIdSchema, quotationVersion: profileVersion, templateKey: key, templateVersion: profileVersion,
  sampleId: objectIdSchema.nullable().optional(),
}).strict();
const receipt = z.object({
  reference: z.string().trim().min(1).max(100),
  base64: z.string().min(4).max(Math.ceil(MAX_PAYMENT_SLIP_BYTES / 3) * 4),
}).strict();
const review = z.discriminatedUnion('decision', [
  z.object({ decision: z.literal('rejected'), note: z.string().trim().min(1).max(500) }).strict(),
  z.object({ decision: z.literal('confirmed'), currency: z.enum(QUOTATION_CURRENCY), grossMinor: amount.min(1),
    feeMinor: amount, rateToInvoice: z.string().regex(settlementRatePattern), note: z.string().trim().max(500).optional(),
    actualCost: z.object({ amountMinor: amount, reference: z.string().trim().min(1).max(160) }).strict().optional(),
  }).strict(),
]);
const queue = page.extend({ status: z.enum(['pending', 'confirmed', 'rejected']).default('pending') });
const doc = z.object({ kind: z.enum(['proforma', 'contract']).default('proforma') });
const schedule = {
  origin: z.string().trim().min(1).max(160), destination: z.string().trim().min(1).max(160),
  vessel: z.string().trim().min(1).max(120).optional(), voyage: z.string().trim().min(1).max(120).optional(),
  etd: z.iso.date(), eta: z.iso.date(), inspectionReference: z.string().trim().min(1).max(160).optional(),
};
const shipmentPlan = z.object({
  ...schedule, sellerAddress: z.string().trim().min(1).max(300), buyerAddress: z.string().trim().min(1).max(300),
  packages: z.array(z.object({ line: z.number().int().min(1).max(250), carton: cartonSchema,
    hsCode: z.string().trim().regex(/^\d{6,10}$/).optional() }).strict()).max(250).default([]),
}).strict();
const version = { expectedVersion: z.number().int().min(0) };
const shipmentAction = z.discriminatedUnion('action', [
  z.object({ action: z.literal('schedule'), ...version, ...schedule }).strict(),
  z.object({ action: z.literal('dispatch'), ...version, departedOn: z.iso.date(), reference: z.string().trim().min(1).max(160),
    consumptionDays: z.number().int().min(1).max(1095).optional() }).strict(),
  z.object({ action: z.literal('request_bill'), ...version }).strict(),
  z.object({ action: z.literal('record_bill'), ...version, reference: z.string().trim().min(1).max(160) }).strict(),
  z.object({ action: z.literal('complaint'), ...version, requestKey: z.uuid(),
    category: z.enum(['quality', 'damage', 'shortage', 'delay', 'other']),
    description: z.string().trim().min(1).max(2000), evidence: z.string().trim().min(1).max(200).optional() }).strict(),
  z.object({ action: z.literal('resolve_complaint'), ...version, complaintId: objectIdSchema, disposition: z.string().trim().min(1).max(2000),
    compensation: z.object({ amountMinor: amount.min(1), reference: z.string().trim().min(1).max(160) }).strict().optional() }).strict(),
  z.object({ action: z.literal('repeat_deal'), ...version }).strict(),
]);
const shippingDoc = z.object({ kind: z.enum(['ci', 'pl']), format: z.enum(['pdf', 'xlsx']).default('pdf') });

const router = Router();
router.use((_req, res, next) => { res.setHeader('Cache-Control', 'private, no-store'); next(); });
router.get('/payment-profile', asyncHandler(async (req, res) => {
  sendSuccess(res, await paymentProfile(req.user!));
}));
router.put('/payment-profile', validate({ body: profile }), asyncHandler(async (req, res) => {
  sendSuccess(res, await savePaymentProfile(req.user!, req.body));
}));
router.get('/accounts/:accountId/deals/:dealId/invoices', validate({ params: deal, query: page }), asyncHandler(async (req, res) => {
  sendSuccess(res, await listDealInvoices(req.params.accountId, req.params.dealId, req.user!, page.parse(req.query)));
}));
router.get('/accounts/:accountId/deals/:dealId/invoice-quotes', validate({ params: deal, query: page }), asyncHandler(async (req, res) => {
  sendSuccess(res, await listInvoiceQuotes(req.params.accountId, req.params.dealId, req.user!, page.parse(req.query)));
}));
router.post('/accounts/:accountId/deals/:dealId/invoices', validate({ params: deal, body: newInvoice }), asyncHandler(async (req, res) => {
  sendSuccess(res, await issueProformaInvoice(req.params.accountId, req.params.dealId, req.user!, req.body), 201);
}));
router.get('/invoices/:id', validate({ params: entry }), asyncHandler(async (req, res) => {
  const { row, showCost } = await findInvoiceForActor(req.params.id, req.user!, 'read');
  sendSuccess(res, invoiceDto(row, showCost));
}));
router.get('/invoices/:id/pdf', validate({ params: entry, query: doc }), asyncHandler(async (req, res) => {
  const { row } = await findInvoiceForActor(req.params.id, req.user!, 'read');
  const { kind } = doc.parse(req.query);
  const name = row.invoiceNo.replace(/[^A-Za-z0-9_-]/g, '_');
  res.attachment(name + (kind === 'contract' ? '-contract' : '') + '.pdf').send(await renderProformaDocument(row, kind));
}));
router.get('/invoices/:id/payments', validate({ params: entry, query: page }), asyncHandler(async (req, res) => {
  sendSuccess(res, await listInvoicePayments(req.params.id, req.user!, page.parse(req.query)));
}));
router.post('/invoices/:id/payments', validate({ params: entry, body: receipt }), asyncHandler(async (req, res) => {
  sendSuccess(res, await submitPaymentSlip(req.params.id, req.user!, req.body), 201);
}));
router.get('/payments', validate({ query: queue }), asyncHandler(async (req, res) => {
  sendSuccess(res, await listProjectPayments(req.user!, queue.parse(req.query)));
}));
router.get('/payments/:id/slip', validate({ params: entry }), asyncHandler(async (req, res) => {
  const result = await downloadPaymentSlip(req.params.id, req.user!);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.attachment(result.filename).type(result.type).send(result.bytes);
}));
router.post('/payments/:id/review', validate({ params: entry, body: review }), asyncHandler(async (req, res) => {
  sendSuccess(res, await reviewPayment(req.params.id, req.user!, req.body));
}));
router.get('/invoices/:id/shipment', validate({ params: entry }), asyncHandler(async (req, res) => {
  sendSuccess(res, await getTradeShipment(req.params.id, req.user!));
}));
router.post('/invoices/:id/shipment', validate({ params: entry, body: shipmentPlan }), asyncHandler(async (req, res) => {
  sendSuccess(res, await createTradeShipment(req.params.id, req.user!, req.body), 201);
}));
router.patch('/invoices/:id/shipment', validate({ params: entry, body: shipmentAction }), asyncHandler(async (req, res) => {
  sendSuccess(res, await updateTradeShipment(req.params.id, req.user!, req.body));
}));
router.get('/invoices/:id/shipment/document', validate({ params: entry, query: shippingDoc }), asyncHandler(async (req, res) => {
  const { kind, format } = shippingDoc.parse(req.query);
  const { invoice, shipping, totals } = await sourceShipmentDocument(req.params.id, req.user!);
  const result = await exportTradeShipment(invoice, shipping, totals, kind, format);
  res.attachment(result.name).type(result.type).send(result.bytes);
}));

export default router;
