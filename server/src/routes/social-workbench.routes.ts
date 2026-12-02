import { Router } from 'express';
import { z } from 'zod';
import { validate } from '../middleware/validate.middleware';
import { asyncHandler } from '../utils/asyncHandler';
import { sendSuccess } from '../utils/pagination';
import {
  bindSocialContact,
  getSocialCustomerDossier,
  matchSocialCustomer,
  syncSocialFollowUp,
  translateSocialMessage,
} from '../services/social-workbench.service';
import {
  socialBindContactSchema,
  socialMatchQuerySchema,
  socialSyncFollowUpSchema,
  socialTranslateSchema,
} from '../validators/social-workbench.validator';

const router = Router();
const customerIdParamSchema = z.object({ id: z.string().regex(/^[a-f\d]{24}$/i) });

router.post(
  '/translate',
  validate({ body: socialTranslateSchema }),
  asyncHandler(async (req, res) => {
    sendSuccess(res, await translateSocialMessage(req.body));
  }),
);

router.get(
  '/match',
  validate({ query: socialMatchQuerySchema }),
  asyncHandler(async (req, res) => {
    sendSuccess(res, await matchSocialCustomer(req.user!, socialMatchQuerySchema.parse(req.query)));
  }),
);

router.get(
  '/customers/:id',
  validate({ params: customerIdParamSchema }),
  asyncHandler(async (req, res) => {
    sendSuccess(res, await getSocialCustomerDossier(req.user!, req.params.id));
  }),
);

router.post(
  '/bind-contact',
  validate({ body: socialBindContactSchema }),
  asyncHandler(async (req, res) => {
    sendSuccess(res, await bindSocialContact(req.user!, req.body));
  }),
);

router.post(
  '/sync-followup',
  validate({ body: socialSyncFollowUpSchema }),
  asyncHandler(async (req, res) => {
    sendSuccess(res, await syncSocialFollowUp(req.user!, req.body));
  }),
);

export default router;
