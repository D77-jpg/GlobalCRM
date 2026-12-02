import { Router } from 'express';
import { asyncHandler } from '../utils/asyncHandler';
import { validate } from '../middleware/validate.middleware';
import { sendSuccess } from '../utils/pagination';
import {
  getSalesWork,
  getSalesWorkSynergySummary,
  listSalesWork,
  prepareSalesWork,
  runSalesWorkSynergyAction,
  updateSalesWork,
} from '../services/sales-work.service';
import {
  salesWorkListSchema,
  prepareSalesWorkSchema,
  salesWorkIdSchema,
  updateSalesWorkSchema,
  salesWorkSynergyActionSchema,
} from '../validators/sales-work.validator';
const router=Router();
router.get('/',validate({query:salesWorkListSchema}),asyncHandler(async(req,res)=>sendSuccess(res,await listSalesWork(req.user!,salesWorkListSchema.parse(req.query)))));
router.get('/synergy-summary',asyncHandler(async(req,res)=>sendSuccess(res,await getSalesWorkSynergySummary(req.user!))));
router.post('/prepare',validate({body:prepareSalesWorkSchema}),asyncHandler(async(req,res)=>sendSuccess(res,await prepareSalesWork(req.user!,req.body.day))));
router.get('/:id',validate({params:salesWorkIdSchema}),asyncHandler(async(req,res)=>sendSuccess(res,await getSalesWork(req.params.id,req.user!))));
router.patch('/:id',validate({params:salesWorkIdSchema,body:updateSalesWorkSchema}),asyncHandler(async(req,res)=>sendSuccess(res,await updateSalesWork(req.params.id,req.body,req.user!))));
router.post('/:id/synergy',validate({params:salesWorkIdSchema,body:salesWorkSynergyActionSchema}),asyncHandler(async(req,res)=>sendSuccess(res,await runSalesWorkSynergyAction(req.params.id,req.body,req.user!))));
export default router;
