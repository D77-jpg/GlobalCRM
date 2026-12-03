import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.middleware';
import { validate } from '../middleware/validate.middleware';
import { asyncHandler } from '../utils/asyncHandler';
import { sendSuccess } from '../utils/pagination';
import {
  computeCustomerUnitPrice,
  createSupplierPricesBulk,
  deleteSupplierPrice,
  listSupplierPrices,
  parseSupplierQuoteWithAi,
  promoteSupplierPriceToSku,
  updateSupplierPrice,
} from '../services/supplier-pricing.service';

const router = Router();
router.use(requireAuth);

const idParams = z.object({ id: z.string().regex(/^[a-fA-F0-9]{24}$/) });
const currencyEnum = z.enum(['CNY', 'USD', 'EUR', 'GBP']);

const tierSchema = z.object({
  moq: z.coerce.number().int().min(1).max(1_000_000_000),
  unitPrice: z.coerce.number().min(0).max(1_000_000_000),
  unit: z.string().trim().max(30).default('pcs'),
  note: z.string().trim().max(200).optional().default(''),
});

const entryInputSchema = z.object({
  productName: z.string().trim().min(1).max(200),
  category: z.string().trim().max(80).optional().default(''),
  skuOrModel: z.string().trim().max(80).optional().default(''),
  size: z.string().trim().max(160).optional().default(''),
  materialAndCraft: z.string().trim().max(500).optional().default(''),
  supplierName: z.string().trim().max(140).optional().default(''),
  currency: currencyEnum.default('CNY'),
  incoterm: z.string().trim().max(60).optional().default('出厂不含税'),
  taxIncluded: z.boolean().optional().default(false),
  tiers: z.array(tierSchema).min(1).max(20),
  sampleFee: z.string().trim().max(160).optional().default(''),
  leadTimeDays: z.string().trim().max(120).optional().default(''),
  quotedAt: z.string().trim().max(30).optional().default(() => new Date().toISOString().slice(0, 10)),
  sourceType: z.enum(['paste', 'file', 'manual']).optional().default('manual'),
  sourceFilename: z.string().trim().max(200).optional(),
  notes: z.string().trim().max(1000).optional().default(''),
});

router.get('/', asyncHandler(async (req, res) => {
  sendSuccess(res, await listSupplierPrices({
    search: typeof req.query.search === 'string' ? req.query.search : undefined,
    supplier: typeof req.query.supplier === 'string' ? req.query.supplier : undefined,
    category: typeof req.query.category === 'string' ? req.query.category : undefined,
    includeArchived: req.query.includeArchived === 'true',
  }, req.user!));
}));

router.post('/parse', validate({
  body: z.object({
    rawText: z.string().max(40000).optional(),
    fileBase64: z.string().max(18 * 1024 * 1024).optional(),
    fileName: z.string().max(240).optional(),
    defaultSupplierName: z.string().max(140).optional(),
  }),
}), asyncHandler(async (req, res) => {
  sendSuccess(res, await parseSupplierQuoteWithAi(req.body, req.user!));
}));

router.post('/bulk', validate({
  body: z.object({
    entries: z.array(entryInputSchema).min(1).max(60),
  }),
}), asyncHandler(async (req, res) => {
  sendSuccess(res, await createSupplierPricesBulk(req.body.entries, req.user!), 201);
}));

router.post('/calculate', validate({
  body: z.object({
    mode: z.enum(['markup', 'margin']).default('markup'),
    percent: z.number().min(0).max(500),
    sourceCurrency: currencyEnum.default('CNY'),
    targetCurrency: currencyEnum.default('USD'),
    exchangeRate: z.number().positive().default(7.2),
    rounding: z.enum(['cent', '0.05', '0.1', 'int']).default('cent'),
    costUnitPrice: z.number().min(0),
  }),
}), asyncHandler(async (req, res) => {
  sendSuccess(res, computeCustomerUnitPrice(req.body));
}));

router.put('/:id', validate({
  params: idParams,
  body: entryInputSchema.partial().extend({ archived: z.boolean().optional() }),
}), asyncHandler(async (req, res) => {
  sendSuccess(res, await updateSupplierPrice(req.params.id, req.body, req.user!));
}));

router.post('/:id/promote-sku', validate({
  params: idParams,
  body: z.object({
    sku: z.string().trim().max(60).optional(),
    mode: z.enum(['markup', 'margin']).default('markup'),
    percent: z.number().min(0).max(500).default(30),
    targetCurrency: currencyEnum.default('USD'),
    exchangeRate: z.number().positive().default(7.2),
    rounding: z.enum(['cent', '0.05', '0.1', 'int']).default('cent'),
  }),
}), asyncHandler(async (req, res) => {
  sendSuccess(res, await promoteSupplierPriceToSku(req.params.id, req.body, req.user!), 201);
}));

router.delete('/:id', validate({ params: idParams }), asyncHandler(async (req, res) => {
  await deleteSupplierPrice(req.params.id, req.user!);
  sendSuccess(res, { deleted: true });
}));

export default router;
