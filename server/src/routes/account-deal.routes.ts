import { Router } from 'express';
import { z } from 'zod';
import { QUOTATION_CURRENCY } from '../constants';
import { CONTACT_ROLES } from '../models/Contact';
import { DEAL_STAGES } from '../models/Deal';
import { validate } from '../middleware/validate.middleware';
import {
  createAccountDeal, getAccountDeal, linkDealQuotation, listAccountContacts, listAccountDeals, listAccountMigrationReviews,
  listDealBoard, listDealQuotations, listUnlinkedAccountQuotations, markAccountMigrationReviewed, moveDealStage, saveAccountContact, updateAccountDeal,
} from '../services/account-deal.service';
import { listDueFollowUpCustomers } from '../services/customer.service';
import { asyncHandler } from '../utils/asyncHandler';
import { sendSuccess } from '../utils/pagination';
import { emailSchema, objectIdSchema, optionalText, paginationQuerySchema } from '../validators/common';

const account = z.object({ accountId: objectIdSchema });
const contact = account.extend({ contactId: objectIdSchema });
const deal = account.extend({ dealId: objectIdSchema });
const quotation = deal.extend({ quotationId: objectIdSchema });
const page = paginationQuerySchema.pick({ page: true, limit: true });
const boardQuery = z.object({
  stage: z.enum([...DEAL_STAGES, 'unset']).optional(),
  search: z.string().trim().min(1).max(160).optional(),
  page: z.coerce.number().int().min(1).max(100000).default(1),
  limit: z.coerce.number().int().min(1).max(25).default(15),
}).strict();
const stageMove = z.object({ stage: z.enum(DEAL_STAGES), expectedUpdatedAt: z.iso.datetime() }).strict();
const followUpQueue = z.object({ afterId: objectIdSchema.optional(), afterAt: z.iso.datetime().optional() }).strict()
  .refine(value => Boolean(value.afterId) === Boolean(value.afterAt));
const contactBody = z.object({
  name: optionalText(120), email: emailSchema.max(200).optional(), title: optionalText(120),
  phone: optionalText(60), whatsapp: optionalText(200), role: z.enum(CONTACT_ROLES).optional(),
}).refine(value => value.name || value.email || value.phone || value.whatsapp, { message: '请提供联系人姓名或联系方式' });
const termsFields = {
  title: z.string().trim().min(1).max(200), stage: z.enum(DEAL_STAGES).optional(),
  expectedAmount: z.number().finite().min(0).max(1e12).optional(), currency: z.enum(QUOTATION_CURRENCY).optional(),
  expectedOrderDate: z.iso.date().optional(), lossReason: optionalText(500),
  contactId: objectIdSchema.nullable().optional(),
};
function validTerms(row: { expectedAmount?: number; currency?: string; stage?: string; lossReason?: string }) {
  return (row.expectedAmount === undefined) === (row.currency === undefined) && (!row.lossReason || row.stage === 'lost');
}
const terms = z.object(termsFields).refine(validTerms, { message: '金额与币种须同时填写，输单原因仅用于输单阶段' });
const createDeal = z.object({
  ...termsFields, source: z.enum(['inquiry', 'repeat_order']),
  requestKey: z.uuid(),
}).refine(validTerms, { message: '金额与币种须同时填写，输单原因仅用于输单阶段' });

const router = Router();
router.get('/deal-board', validate({ query: boardQuery }), asyncHandler(async (req, res) => {
  res.setHeader('Cache-Control', 'private, no-store');
  sendSuccess(res, await listDealBoard(req.user!, boardQuery.parse(req.query)));
}));
router.get('/follow-up-queue', validate({ query: followUpQueue }), asyncHandler(async (req, res) => {
  res.setHeader('Cache-Control', 'private, no-store');
  sendSuccess(res, await listDueFollowUpCustomers(req.user!, followUpQueue.parse(req.query)));
}));
router.get('/migration-reviews', validate({ query: page }), asyncHandler(async (req, res) => {
  sendSuccess(res, await listAccountMigrationReviews(req.user!, page.parse(req.query)));
}));
router.put('/:accountId/migration-review', validate({ params: account }), asyncHandler(async (req, res) => {
  sendSuccess(res, await markAccountMigrationReviewed(req.params.accountId, req.user!));
}));
router.get('/:accountId/contacts', validate({ params: account }), asyncHandler(async (req, res) => {
  sendSuccess(res, await listAccountContacts(req.params.accountId, req.user!));
}));
router.post('/:accountId/contacts', validate({ params: account, body: contactBody }), asyncHandler(async (req, res) => {
  sendSuccess(res, await saveAccountContact(req.params.accountId, req.user!, req.body), 201);
}));
router.put('/:accountId/contacts/:contactId', validate({ params: contact, body: contactBody }), asyncHandler(async (req, res) => {
  sendSuccess(res, await saveAccountContact(req.params.accountId, req.user!, req.body, req.params.contactId));
}));
router.get('/:accountId/deals', validate({ params: account, query: page }), asyncHandler(async (req, res) => {
  sendSuccess(res, await listAccountDeals(req.params.accountId, req.user!, page.parse(req.query)));
}));
router.get('/:accountId/unlinked-quotations', validate({ params: account, query: page }), asyncHandler(async (req, res) => {
  sendSuccess(res, await listUnlinkedAccountQuotations(req.params.accountId, req.user!, page.parse(req.query)));
}));
router.post('/:accountId/deals', validate({ params: account, body: createDeal }), asyncHandler(async (req, res) => {
  sendSuccess(res, await createAccountDeal(req.params.accountId, req.user!, req.body), 201);
}));
router.get('/:accountId/deals/:dealId', validate({ params: deal }), asyncHandler(async (req, res) => {
  sendSuccess(res, await getAccountDeal(req.params.accountId, req.params.dealId, req.user!));
}));
router.put('/:accountId/deals/:dealId', validate({ params: deal, body: terms }), asyncHandler(async (req, res) => {
  sendSuccess(res, await updateAccountDeal(req.params.accountId, req.params.dealId, req.user!, req.body));
}));
router.patch('/:accountId/deals/:dealId/stage', validate({ params: deal, body: stageMove }), asyncHandler(async (req, res) => {
  sendSuccess(res, await moveDealStage(req.params.accountId, req.params.dealId, req.user!, req.body));
}));
router.get('/:accountId/deals/:dealId/quotations', validate({ params: deal, query: page }), asyncHandler(async (req, res) => {
  sendSuccess(res, await listDealQuotations(req.params.accountId, req.params.dealId, req.user!, page.parse(req.query)));
}));
router.put('/:accountId/deals/:dealId/quotations/:quotationId', validate({ params: quotation }), asyncHandler(async (req, res) => {
  sendSuccess(res, await linkDealQuotation(req.params.accountId, req.params.dealId, req.params.quotationId, req.user!));
}));

export default router;
