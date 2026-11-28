/**
 * 客户路由
 * ------------------------------------------------------------------
 * 注意：所有「静态路径」必须注册在 /:id 之前，否则会被 :id 吞掉。
 */
import { Router } from 'express';
import { validate } from '../middleware/validate.middleware';
import { optionalObjectIdSchema, paginationQuerySchema } from '../validators/common';
import { requireAuth, requireRole } from '../middleware/auth.middleware';
import {
  bulkDeleteSchema,
  bulkUpdateStatusSchema,
  bulkAddTagsSchema,
  bulkRemoveTagsSchema,
  bulkAssignOwnerSchema,
  bulkSetFollowUpSchema,
  bulkOutreachSequenceSchema,
  bulkDraftCleanupSchema,
  createCustomerSchema,
  handoffCustomerSchema,
  idParamsSchema,
  duplicateCheckQuerySchema,
  importCustomersSchema,
  listCustomersQuerySchema,
  updateCustomerSchema,
} from '../validators/customer.validator';
import { sendLetterSchema, listLettersQuerySchema } from '../validators/letter.validator';
import {
  createFollowUpSchema,
  followUpIdParamsSchema,
  listFollowUpsQuerySchema,
  replyMailAttachmentParamsSchema,
  updateFollowUpSchema,
} from '../validators/followup.validator';
import {
  bulkDeleteHandler,
  bulkStatusHandler,
  bulkAddTagsHandler,
  bulkRemoveTagsHandler,
  bulkAssignOwnerHandler,
  bulkSetFollowUpHandler,
  previewOutreachSequenceHandler,
  bulkOutreachSequenceHandler,
  previewDraftCleanupHandler,
  bulkDraftCleanupHandler,
  createCustomerHandler,
  deleteCustomerHandler,
  downloadTemplateHandler,
  handoffCustomerHandler,
  exportCustomersHandler,
  getCustomerHandler,
  checkDuplicatesHandler,
  importCustomersHandler,
  listCustomersHandler,
  listArchivedCustomersHandler,
  restoreCustomerHandler,
  listCountriesHandler,
  listIndustriesHandler,
  listOwnersHandler,
  listTagsHandler,
  updateCustomerHandler,
} from '../controllers/customer.controller';
import {
  listCustomerLettersHandler,
  sendLetterForCustomerHandler,
} from '../controllers/letter.controller';
import {
  createFollowUpHandler,
  deleteFollowUpHandler,
  downloadCustomerReplyMailAttachmentHandler,
  getCustomerReplyMailsHandler,
  getCustomerTimelineHandler,
  listFollowUpsHandler,
  updateFollowUpHandler,
} from '../controllers/followup.controller';
import {
  attachmentIdParamsSchema,
  createAttachmentSchema,
} from '../validators/attachment.validator';
import { asyncHandler } from '../utils/asyncHandler';
import { sendSuccess } from '../utils/pagination';
import { enrichCustomerContact } from '../services/prospecting/customer-contact.service';
import { auditRequestContext } from '../services/audit.service';
import { claimCustomerFromPool, hasCustomerPoolReminder, listCustomerPoolReminders, listCustomerPublicPool, releaseCustomerToPool } from '../services/customer-public-pool.service';
import {
  deleteAttachmentHandler,
  downloadAttachmentHandler,
  listAttachmentsHandler,
  uploadAttachmentHandler,
} from '../controllers/attachment.controller';
import {
  createQuotationSchema,
  listQuotationsQuerySchema,
  quotationIdParamsSchema,
  updateQuotationSchema,
  updateQuotationStatusSchema,
} from '../validators/quotation.validator';
import {
  createQuotationForCustomerHandler,
  deleteQuotationHandler,
  getCustomerQuotationHandler,
  listCustomerQuotationsHandler,
  updateQuotationHandler,
  updateQuotationStatusHandler,
} from '../controllers/quotation.controller';

const router = Router();

// 所有客户接口都需要登录
router.use(requireAuth);

/* ---------- 静态路径（必须在 /:id 之前） ---------- */
router.get('/export', requireRole('admin', 'project_admin'), validate({ query: listCustomersQuerySchema }), exportCustomersHandler);
router.get('/template', downloadTemplateHandler);
router.get('/countries', listCountriesHandler);
router.get('/industries', listIndustriesHandler);
router.get('/tags', listTagsHandler);
// 负责人名单本质是「用户花名册」，仅管理员分配客户时需要，对业务员隐藏
router.get('/owners', listOwnersHandler);
// 查重预检：新建客户前先问一句「库里是不是已经有了」
router.get('/duplicates', validate({ query: duplicateCheckQuerySchema }), checkDuplicatesHandler);
router.get('/recycle-bin', requireRole('admin', 'project_admin'), validate({ query: paginationQuerySchema.extend({ id: optionalObjectIdSchema }) }), listArchivedCustomersHandler);
router.post('/recycle-bin/:id/restore', requireRole('admin', 'project_admin'), validate({ params: idParamsSchema }), restoreCustomerHandler);
const poolPage = paginationQuerySchema.pick({ page: true, limit: true });
router.get('/public-pool', validate({ query: poolPage }), asyncHandler(async (req, res) => {
  sendSuccess(res, await listCustomerPublicPool(req.user!, poolPage.parse(req.query)));
}));
router.get('/public-pool/reminders', validate({ query: poolPage }), asyncHandler(async (req, res) => {
  sendSuccess(res, await listCustomerPoolReminders(req.user!, poolPage.parse(req.query)));
}));
router.get('/public-pool/reminder-status', asyncHandler(async (req, res) => {
  sendSuccess(res, { projectId: req.user!.projectId, available: await hasCustomerPoolReminder(req.user!) });
}));
router.post('/public-pool/:id/release', validate({ params: idParamsSchema }), asyncHandler(async (req, res) => {
  sendSuccess(res, await releaseCustomerToPool(req.user!, req.params.id, auditRequestContext(req).requestId));
}));
router.post('/public-pool/:id/claim', validate({ params: idParamsSchema }), asyncHandler(async (req, res) => {
  sendSuccess(res, await claimCustomerFromPool(req.user!, req.params.id, auditRequestContext(req).requestId));
}));

/* ---------- 集合级操作 ---------- */
router.get('/', validate({ query: listCustomersQuerySchema }), listCustomersHandler);
router.post('/', validate({ body: createCustomerSchema }), createCustomerHandler);
router.post('/import', validate({ body: importCustomersSchema }), importCustomersHandler);
router.post('/bulk/status', validate({ body: bulkUpdateStatusSchema }), bulkStatusHandler);
router.post('/bulk/delete', requireRole('admin', 'project_admin'), validate({ body: bulkDeleteSchema }), bulkDeleteHandler);
router.post('/bulk/tags/add', validate({ body: bulkAddTagsSchema }), bulkAddTagsHandler);
router.post('/bulk/tags/remove', validate({ body: bulkRemoveTagsSchema }), bulkRemoveTagsHandler);
// 分配负责人是管理员专属：严格分配制下业务员不能转移客户归属
router.post('/bulk/owner', requireRole('admin'), validate({ body: bulkAssignOwnerSchema }), bulkAssignOwnerHandler);
router.post('/bulk/follow-up', validate({ body: bulkSetFollowUpSchema }), bulkSetFollowUpHandler);
router.post('/bulk/outreach-sequence/preview', validate({ body: bulkOutreachSequenceSchema }), previewOutreachSequenceHandler);
router.post('/bulk/outreach-sequence', validate({ body: bulkOutreachSequenceSchema }), bulkOutreachSequenceHandler);
router.post('/bulk/draft-cleanup/preview', validate({ body: bulkDraftCleanupSchema }), previewDraftCleanupHandler);
router.post('/bulk/draft-cleanup', validate({ body: bulkDraftCleanupSchema }), bulkDraftCleanupHandler);

/* ---------- 单条操作 ---------- */
// 转交跟进：管理员把客户和后续跟进交给另一位业务员，并停止原自动开发。
router.post('/:id/handoff', validate({ params: idParamsSchema, body: handoffCustomerSchema }), handoffCustomerHandler);
router.post('/:id/enrich-contact', validate({ params: idParamsSchema }), asyncHandler(async (req, res) => {
  const { useHunter, promoteIfGeneric } = (req.body ?? {}) as { useHunter?: boolean; promoteIfGeneric?: boolean };
  sendSuccess(res, await enrichCustomerContact(req.params.id, req.user!, { useHunter, promoteIfGeneric }));
}));
router.get('/:id', validate({ params: idParamsSchema }), getCustomerHandler);
router.put('/:id', validate({ params: idParamsSchema, body: updateCustomerSchema }), updateCustomerHandler);
router.delete('/:id', validate({ params: idParamsSchema }), deleteCustomerHandler);

/* ---------- 嵌套的开发信资源 ---------- */
router.get('/:id/letters', validate({ params: idParamsSchema, query: listLettersQuerySchema }), listCustomerLettersHandler);
router.post('/:id/letters', validate({ params: idParamsSchema, body: sendLetterSchema }), sendLetterForCustomerHandler);

/* ---------- 嵌套的跟进记录 / 活动时间线 ---------- */
router.get('/:id/timeline', validate({ params: idParamsSchema }), getCustomerTimelineHandler);
router.get('/:id/reply-mails', validate({ params: idParamsSchema }), getCustomerReplyMailsHandler);
router.get(
  '/:id/reply-mails/:mailId/attachments/:attachmentId',
  validate({ params: replyMailAttachmentParamsSchema }),
  downloadCustomerReplyMailAttachmentHandler,
);
router.get('/:id/follow-ups', validate({ params: idParamsSchema, query: listFollowUpsQuerySchema }), listFollowUpsHandler);
router.post('/:id/follow-ups', validate({ params: idParamsSchema, body: createFollowUpSchema }), createFollowUpHandler);
router.put('/:id/follow-ups/:followUpId', validate({ params: followUpIdParamsSchema, body: updateFollowUpSchema }), updateFollowUpHandler);
router.delete('/:id/follow-ups/:followUpId', validate({ params: followUpIdParamsSchema }), deleteFollowUpHandler);

/* ---------- 嵌套的客户附件 ---------- */
router.get('/:id/attachments', validate({ params: idParamsSchema }), listAttachmentsHandler);
router.post('/:id/attachments', validate({ params: idParamsSchema, body: createAttachmentSchema }), uploadAttachmentHandler);
router.get('/:id/attachments/:attachmentId/download', validate({ params: attachmentIdParamsSchema }), downloadAttachmentHandler);
router.delete('/:id/attachments/:attachmentId', validate({ params: attachmentIdParamsSchema }), deleteAttachmentHandler);

/* ---------- 嵌套的报价单（V2 报价管理） ---------- */
router.get('/:id/quotations', validate({ params: idParamsSchema, query: listQuotationsQuerySchema }), listCustomerQuotationsHandler);
router.post('/:id/quotations', validate({ params: idParamsSchema, body: createQuotationSchema }), createQuotationForCustomerHandler);
router.get('/:id/quotations/:quotationId', validate({ params: quotationIdParamsSchema }), getCustomerQuotationHandler);
router.put('/:id/quotations/:quotationId', validate({ params: quotationIdParamsSchema, body: updateQuotationSchema }), updateQuotationHandler);
router.put('/:id/quotations/:quotationId/status', validate({ params: quotationIdParamsSchema, body: updateQuotationStatusSchema }), updateQuotationStatusHandler);
router.delete('/:id/quotations/:quotationId', validate({ params: quotationIdParamsSchema }), deleteQuotationHandler);

export default router;
