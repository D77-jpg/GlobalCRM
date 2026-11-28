import { Router } from 'express';
import { z } from 'zod';
import { QUOTATION_CURRENCY } from '../constants';
import { SAMPLE_CARRIERS } from '../models/SampleOrder';
import { validate } from '../middleware/validate.middleware';
import { createSampleOrder, listSampleOrders, updateSampleOrder } from '../services/sample-order.service';
import { asyncHandler } from '../utils/asyncHandler';
import { sendSuccess } from '../utils/pagination';
import { objectIdSchema, paginationQuerySchema } from '../validators/common';

const deal = z.object({ accountId: objectIdSchema, dealId: objectIdSchema });
const order = deal.extend({ sampleId: objectIdSchema });
const page = paginationQuerySchema.pick({ page: true, limit: true });
const specification = {
  specifications: z.string().trim().min(1).max(2000),
  artworkVersion: z.string().trim().min(1).max(160),
};
const create = z.object({
  ...specification, title: z.string().trim().min(1).max(160), kind: z.enum(['custom', 'preproduction']),
  feeMinor: z.number().int().min(0).max(100_000_000_000), currency: z.enum(QUOTATION_CURRENCY),
  creditMinimumQuantity: z.number().int().min(1).max(1_000_000_000).optional(),
  requestKey: z.uuid(),
}).strict().refine(input => !input.creditMinimumQuantity || input.feeMinor > 0, {
  path: ['creditMinimumQuantity'], message: '免样品费的样品单无需登记抵扣',
});
const revision = { expectedVersion: z.number().int().min(0) };
const trackingNumber = z.string().trim().toUpperCase().regex(/^[A-Z0-9]{4,40}$/);
const action = z.discriminatedUnion('action', [
  z.object({ ...revision, action: z.literal('revise'), ...specification }).strict(),
  z.object({ ...revision, action: z.literal('ship'), carrier: z.enum(SAMPLE_CARRIERS), trackingNumber,
    shippedAt: z.iso.datetime() }).strict(),
  z.object({ ...revision, action: z.literal('tracking'), trackingNumber,
    status: z.enum(['in_transit', 'delivered', 'exception']), eventAt: z.iso.datetime() }).strict(),
  z.object({ ...revision, action: z.literal('confirm'), reference: z.string().trim().min(1).max(200) }).strict(),
  z.object({ ...revision, action: z.literal('fee'), reference: z.string().trim().min(1).max(160) }).strict(),
]);

const router = Router();
const base = '/:accountId/deals/:dealId/samples';
router.get(base, validate({ params: deal, query: page }), asyncHandler(async (req, res) => {
  res.setHeader('Cache-Control', 'private, no-store');
  sendSuccess(res, await listSampleOrders(req.params.accountId, req.params.dealId, req.user!, page.parse(req.query)));
}));
router.post(base, validate({ params: deal, body: create }), asyncHandler(async (req, res) => {
  sendSuccess(res, await createSampleOrder(req.params.accountId, req.params.dealId, req.user!, req.body), 201);
}));
router.patch(base + '/:sampleId', validate({ params: order, body: action }), asyncHandler(async (req, res) => {
  sendSuccess(res, await updateSampleOrder(req.params.accountId, req.params.dealId, req.params.sampleId, req.user!, req.body));
}));

export default router;
