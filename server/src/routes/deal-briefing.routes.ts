import { Router } from 'express';
import { z } from 'zod';
import { validate } from '../middleware/validate.middleware';
import { asyncHandler } from '../utils/asyncHandler';
import { sendSuccess } from '../utils/pagination';
import { dealBriefingScheduleInput, getDealBriefingSchedule, saveDealBriefingSchedule, listDealBriefings, readDealBriefing } from '../services/deal-briefing.service';

const router = Router();
router.get('/schedule', asyncHandler(async (req, res) => sendSuccess(res, await getDealBriefingSchedule(req.user!))));
router.put('/schedule', validate({ body: dealBriefingScheduleInput }), asyncHandler(async (req, res) => sendSuccess(res, await saveDealBriefingSchedule(req.body, req.user!))));
router.get('/', asyncHandler(async (req, res) => sendSuccess(res, await listDealBriefings(req.user!))));
router.post('/:id/read', validate({ params: z.object({ id: z.string().regex(/^[a-f\d]{24}$/i) }), body: z.object({}).strict().default({}) }),
  asyncHandler(async (req, res) => sendSuccess(res, await readDealBriefing(req.params.id, req.user!))));
export default router;
