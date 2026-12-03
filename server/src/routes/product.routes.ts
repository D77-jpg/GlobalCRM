import {Router} from 'express';
import {z} from 'zod';
import {validate} from '../middleware/validate.middleware';
import {requireAuth,requireRole} from '../middleware/auth.middleware';
import {
  archiveProductHandler,createProductHandler,getProductHandler,importProductsHandler,listProductsHandler,updateProductHandler,
} from '../controllers/product.controller';
import {
  createProductSchema,idParamsSchema,importProductsSchema,listProductsQuerySchema,updateProductSchema,
} from '../validators/product.validator';
import {getProductLoadingEstimate} from '../services/product.service';
import {asyncHandler} from '../utils/asyncHandler';
import {sendSuccess} from '../utils/pagination';

const router=Router();
router.use(requireAuth);

router.get('/',validate({query:listProductsQuerySchema}),listProductsHandler);
const loadingQuery = z.object({ quantity: z.coerce.number().int().min(1).max(1_000_000_000) }).strict();
router.get('/:id/loading-estimate', validate({ params: idParamsSchema, query: loadingQuery }), asyncHandler(async (req, res) => {
  const { quantity } = loadingQuery.parse(req.query);
  res.setHeader('Cache-Control', 'private, no-store');
  sendSuccess(res, await getProductLoadingEstimate(req.params.id, quantity, req.user!));
}));
router.get('/:id',validate({params:idParamsSchema}),getProductHandler);
router.post('/',requireRole('admin'),validate({body:createProductSchema}),createProductHandler);
router.post('/import',requireRole('admin'),validate({body:importProductsSchema}),importProductsHandler);
router.put('/:id',requireRole('admin'),validate({params:idParamsSchema,body:updateProductSchema}),updateProductHandler);
router.delete('/:id',requireRole('admin'),validate({params:idParamsSchema}),archiveProductHandler);

export default router;
