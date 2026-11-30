/**
 * 报价单路由（顶层）
 * ------------------------------------------------------------------
 * 客户详情页的报价单走嵌套路由 /customers/:id/quotations（见 customer.routes）；
 * 这里提供跨客户的列表 / 详情 / 新建，用于「按状态查询、按客户筛选」等场景。
 */
import { Router } from 'express';
import { validate } from '../middleware/validate.middleware';
import { requireAuth } from '../middleware/auth.middleware';
import { z } from 'zod';
import { objectIdSchema } from '../validators/common';
import { asyncHandler } from '../utils/asyncHandler';
import { sendSuccess } from '../utils/pagination';
import { bulkUpdateQuotationStatus } from '../services/quotation.service';
import {
  configureExchangeRateSchema,
  createQuotationSchema,
  idParamsSchema,
  listQuotationsQuerySchema,
  reviewQuotationApprovalSchema,
  updateQuotationStatusSchema,
} from '../validators/quotation.validator';
import {
  configureQuotationExchangeRateHandler,
  createQuotationHandler,
  getQuotationExchangeRateHandler,
  downloadQuotationPdfHandler,
  getQuotationHandler,
  getQuotationSummaryHandler,
  listProductHistoricalQuotesHandler,
  listQuotationsHandler,
  reviewQuotationApprovalHandler,
  submitQuotationApprovalHandler,
} from '../controllers/quotation.controller';

const router = Router();

router.use(requireAuth);

/* ---------- 集合级操作 ---------- */
router.get('/', validate({ query: listQuotationsQuerySchema }), listQuotationsHandler);
router.get('/exchange-rates', getQuotationExchangeRateHandler);
router.put('/exchange-rates', validate({ body: configureExchangeRateSchema }), configureQuotationExchangeRateHandler);
router.get('/summary', getQuotationSummaryHandler);
router.get('/history-by-product', listProductHistoricalQuotesHandler);
router.post('/', validate({ body: createQuotationSchema }), createQuotationHandler);
const bulkStatusBody = updateQuotationStatusSchema.extend({
  entries: z.array(z.object({ customerId: objectIdSchema, quotationId: objectIdSchema, expectedVersion: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER).optional() })).min(1).max(20),
}).refine(row => new Set(row.entries.map(entry => entry.quotationId.toLowerCase())).size === row.entries.length, {
  message: '批量报价单不能重复',
});
router.post('/bulk/status', validate({ body: bulkStatusBody }), asyncHandler(async (req, res) => {
  const { entries, status, markCustomerAsQuoting } = req.body;
  sendSuccess(res, await bulkUpdateQuotationStatus(entries, { status, markCustomerAsQuoting }, req.user!));
}));

/* ---------- 单条操作 ---------- */
router.get('/:id', validate({ params: idParamsSchema }), getQuotationHandler);
router.get('/:id/pdf', validate({ params: idParamsSchema }), downloadQuotationPdfHandler);
router.post('/:id/submit-approval', validate({ params: idParamsSchema, body: z.object({ note: z.string().trim().max(500).optional() }).default({}) }), submitQuotationApprovalHandler);
router.post('/:id/review-approval', validate({ params: idParamsSchema, body: reviewQuotationApprovalSchema }), reviewQuotationApprovalHandler);

export default router;
