import { Router } from 'express';
import { z } from 'zod';
import { validate } from '../middleware/validate.middleware';
import { INBOX_FILTERS, listInbox } from '../services/inbox.service';
import { asyncHandler } from '../utils/asyncHandler';
import { sendSuccess } from '../utils/pagination';
import { draftInquiryReply, listGlobalSiteInquiries, listInquiryReplyQuotations } from '../services/integration-inquiry.service';
import { adoptInboundSpecification, getInboundSpecification } from '../services/inbox-specification-job.service';
import { findInboundSimilarDeals } from '../services/inbound-similar-deals.service';
import { rateLimit } from 'express-rate-limit';
import { ApiError } from '../utils/ApiError';
import { generateInboundReplyStrategies, getInboundReplyStrategies, selectInboundReplyStrategy } from '../services/inbound-reply-strategies.service';
import { replyStrategyRequest, replyStrategySelection } from '../services/agent/reply-strategy-types';

const query = z.object({
  filter: z.enum(INBOX_FILTERS).default('all'), search: z.string().trim().min(1).max(160).optional(),
  cursor: z.string().regex(/^[A-Za-z0-9_-]+$/).max(512).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(30),
}).strict();
const inquiryId = z.string().regex(/^[a-f0-9]{24}$/);
const inquiryParams = z.object({ inquiryId });
const inquiryQuery = z.object({ customerId: inquiryId }).strict();
const quotationQuery = z.object({ offset: z.coerce.number().int().min(0).max(10000).default(0) }).strict();
const quotationBody = z.object({
  quotation: z.object({ quotationId: inquiryId, version: z.number().int().positive() }).strict(),
}).strict();

const router = Router();
router.use((_req, res, next) => { res.setHeader('Cache-Control', 'private, no-store'); next(); });
router.get('/', validate({ query }), asyncHandler(async (req, res) => {
  sendSuccess(res, await listInbox(req.user!, query.parse(req.query)));
}));
const specificationParams = z.object({ kind: z.enum(['mail', 'channel']), id: inquiryId });
const replyStrategyLimiter = rateLimit({ windowMs: 60_000, max: 10, standardHeaders: true, legacyHeaders: false,
  handler: (_req, _res, next) => next(ApiError.tooManyRequests('回复方案请求过于频繁，请稍后再试')) });
router.post('/reply-strategies/:kind/:id', replyStrategyLimiter, validate({ params: specificationParams, body: replyStrategyRequest }),
  asyncHandler(async (req, res) => {
    const { kind, id } = specificationParams.parse(req.params);
    sendSuccess(res, await generateInboundReplyStrategies(kind, id, req.body, req.user!));
  }));
router.get('/reply-strategies/:kind/:id', validate({ params: specificationParams,
  query: z.object({ requestKey: z.string().trim().min(8).max(128) }).strict() }), asyncHandler(async (req, res) => {
    const { kind, id } = specificationParams.parse(req.params);
    sendSuccess(res, await getInboundReplyStrategies(kind, id, String(req.query.requestKey), req.user!));
  }));
router.post('/reply-strategies/:kind/:id/:setId/select', replyStrategyLimiter,
  validate({ params: specificationParams.extend({ setId: inquiryId }), body: replyStrategySelection }), asyncHandler(async (req, res) => {
    const { kind, id } = specificationParams.parse({ kind: req.params.kind, id: req.params.id });
    sendSuccess(res, await selectInboundReplyStrategy(kind, id, req.params.setId, req.body, req.user!));
  }));
router.post('/specifications/:kind/:id/similar-deals', validate({ params: specificationParams,
  body: z.object({ fingerprint: z.string().regex(/^[a-f0-9]{64}$/) }).strict(),
}), asyncHandler(async (req, res) => {
  const { kind, id } = specificationParams.parse(req.params);
  sendSuccess(res, await findInboundSimilarDeals(kind, id, req.body.fingerprint, req.user!));
}));
router.get('/specifications/:kind/:id', validate({ params: specificationParams }), asyncHandler(async (req, res) => {
  const { kind, id } = specificationParams.parse(req.params);
  sendSuccess(res, await getInboundSpecification(kind, id, req.user!));
}));
router.post('/specifications/:kind/:id', validate({ params: specificationParams, body: z.object({
  retryFingerprint: z.string().regex(/^[a-f0-9]{64}$/).optional(),
}).strict() }), asyncHandler(async (req, res) => {
  const { kind, id } = specificationParams.parse(req.params);
  sendSuccess(res, await getInboundSpecification(kind, id, req.user!, true, req.body.retryFingerprint), 202);
}));
router.post('/specifications/:kind/:id/adopt', validate({ params: specificationParams,
  body: z.object({ fingerprint: z.string().regex(/^[a-f0-9]{64}$/), dealId: inquiryId.optional() }).strict(),
}), asyncHandler(async (req, res) => {
  const { kind, id } = specificationParams.parse(req.params);
  const result = await adoptInboundSpecification(kind, id, req.body.fingerprint, req.user!, req.body.dealId);
  sendSuccess(res, result, result?.replayed ? 200 : 201);
}));
router.get('/inquiries/:inquiryId', validate({ params: inquiryParams, query: inquiryQuery }), asyncHandler(async (req, res) => {
  const { customerId } = inquiryQuery.parse(req.query);
  sendSuccess(res, await listGlobalSiteInquiries(req.user!, { customerId, inquiryId: req.params.inquiryId, limit: 1 }));
}));
router.get('/inquiries/:inquiryId/quotations', validate({ params: inquiryParams, query: quotationQuery }), asyncHandler(async (req, res) => {
  sendSuccess(res, await listInquiryReplyQuotations(req.params.inquiryId, req.user!, quotationQuery.parse(req.query).offset));
}));
router.post('/inquiries/:inquiryId/reply-draft', validate({ params: inquiryParams, body: quotationBody }), asyncHandler(async (req, res) => {
  sendSuccess(res, await draftInquiryReply(req.params.inquiryId, req.user!, req.body.quotation));
}));
export default router;
