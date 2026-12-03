import oauthRoutes from './oauth.routes';
import dealBriefingRoutes from './deal-briefing.routes';
import inquiryRoutes from './integration-inquiry.routes';
/**
 * API 路由汇总
 *   /api/health          健康检查（无需登录）
 *   /api/meta            前端所需的枚举 / 占位符元数据（无需登录）
 *   /api/auth/*          登录
 *   /api/customers/*     客户
 *   /api/letters/*       开发信
 *   /api/quotations/*    报价单（V2）
 *   /api/stats/*         统计
 *   /api/users/*         用户管理（管理员专属）
 */
import { Router } from 'express';
import env from '../config/env';
import { sendSuccess } from '../utils/pagination';
import { asyncHandler } from '../utils/asyncHandler';
import {
  CUSTOMER_SOURCE,
  CUSTOMER_STATUS,
  CUSTOMER_STATUS_LABEL,
  LETTER_PLACEHOLDERS,
  LETTER_STATUS,
  LETTER_STATUS_LABEL,
  MAX_PAGE_SIZE,
  QUOTATION_CURRENCY,
  QUOTATION_STATUS,
  QUOTATION_STATUS_LABEL,
  TEMPLATE_CATEGORY,
  TEMPLATE_CATEGORY_LABEL,
} from '../constants';
import { getActiveChannel } from '../services/mailer.service';
import { BRAND_LOGO_ROUTE, BRAND_LOGO_PNG_BASE64 } from '../constants/brand-logo';
import { IRONHUE_LOGO_ROUTE, IRONHUE_LOGO_PNG_BASE64 } from '../constants/ironhue-logo';
import { dealRadarFeedbackHandler, dealRadarHandler, healthHandler, liveHandler, overviewHandler, readyHandler } from '../controllers/stats.controller';
import { requireAuth, requireProject } from '../middleware/auth.middleware';

import websiteResearchRoutes from './website-research.routes';
import authRoutes from './auth.routes';
import customerRoutes from './customer.routes';
import accountDealRoutes from './account-deal.routes';
import sampleOrderRoutes from './sample-order.routes';
import fulfillmentRoutes from './fulfillment.routes';
import inboxRoutes from './inbox.routes';
import letterRoutes from './letter.routes';
import quotationRoutes from './quotation.routes';
import templateRoutes from './template.routes';
import userRoutes from './user.routes';
import mailRoutes from './mail.routes';
import trackingRoutes from './tracking.routes';
import projectRoutes from './project.routes';
import scratchpadRoutes from './scratchpad.routes';
import agentRoutes from './agent.routes';
import auditRoutes from './audit.routes';
import knowledgeIndexRoutes from './knowledge-index.routes';
import knowledgeDocumentRoutes from './knowledge-documents.routes';
import supplierPricingRoutes from './supplier-pricing.routes';
import mailAccountRoutes from './mail-account.routes';
import outreachAutomationRoutes from './outreach-automation.routes';
import integrationRoutes from './integration.routes';
import prospectingRoutes from './prospecting.routes';
import productRoutes from './product.routes';
import unsubscribeRoutes from './unsubscribe.routes';
import mailComplianceRoutes from './mail-compliance.routes';
import organizationRoutes from './organization.routes';
import platformRoutes from './platform.routes';
import publicRoutes from './public.routes';
import customsRoutes from './customs.routes';
import workbenchRoutes from './workbench.routes';
import salesWorkRoutes from './sales-work.routes';
import socialWorkbenchRoutes from './social-workbench.routes';
import { channelsRoutes, channelsWebhookRoutes } from './channels.routes';

const router = Router();
// Identity management has its own Cookie-only checks; no service credential fallback.
router.use(oauthRoutes);

/* ---------- 公开接口 ---------- */
router.get('/health', healthHandler);
router.get('/health/live', liveHandler);
router.get('/health/ready', readyHandler);
router.use('/public', publicRoutes);

/**
 * 元数据接口：把枚举与占位符定义下发给前端，
 * 避免前后端各写一份、改了一处忘了另一处。
 */
router.get(
  '/meta',
  asyncHandler(async (_req, res) => {
    sendSuccess(res, {
      customerStatus: CUSTOMER_STATUS.map((value) => ({ value, label: CUSTOMER_STATUS_LABEL[value] })),
      customerSource: CUSTOMER_SOURCE,
      letterStatus: LETTER_STATUS.map((value) => ({ value, label: LETTER_STATUS_LABEL[value] })),
      quotationStatus: QUOTATION_STATUS.map((value) => ({ value, label: QUOTATION_STATUS_LABEL[value] })),
      quotationCurrency: QUOTATION_CURRENCY,
      templateCategory: TEMPLATE_CATEGORY.map((value) => ({ value, label: TEMPLATE_CATEGORY_LABEL[value] })),
      placeholders: LETTER_PLACEHOLDERS.map(({ key, label }) => ({ key, label, token: `{{${key}}}` })),
      mailChannel: getActiveChannel(),
      maxPageSize: MAX_PAGE_SIZE,
      deployment: env.deployment,
      company: {
        name: env.COMPANY_NAME,
        website: env.COMPANY_WEBSITE,
        moq: env.COMPANY_MOQ,
        senderName: env.SENDER_NAME,
        mailFrom: env.MAIL_FROM,
      },
    });
  }),
);

/* ---------- 需要对邮件客户端开放的静态资源 ---------- */
/**
 * 品牌 logo：开发信固定结尾里引用它。
 * 邮件客户端不会带 CRM 的 JWT（和追踪像素同理），所以这里不鉴权，
 * 只暴露这一张固定图片，不接受任何参数。
 */
router.get(BRAND_LOGO_ROUTE, (_req, res) => {
  res.setHeader('Content-Type', 'image/png');
  res.setHeader('Cache-Control', 'public, max-age=604800, immutable');
  res.send(Buffer.from(BRAND_LOGO_PNG_BASE64, 'base64'));
});
router.get(IRONHUE_LOGO_ROUTE, (_req, res) => {
  res.setHeader('Content-Type', 'image/png');
  res.setHeader('Cache-Control', 'public, max-age=604800, immutable');
  res.send(Buffer.from(IRONHUE_LOGO_PNG_BASE64, 'base64'));
});

/* ---------- 需要登录的接口 ---------- */
router.use('/auth', authRoutes);
// 真实邮件客户端不携带 CRM JWT；该路由只接受随机 token，且不返回 CRM 数据。
router.use('/tracking', trackingRoutes);
// Public, signed one-click unsubscribe (no CRM session or project header).
router.use('/unsubscribe', unsubscribeRoutes);
// Public Meta WhatsApp Business Cloud API webhook (authenticated via verify_token / X-Hub-Signature-256).
router.use('/channels', channelsWebhookRoutes);
// Integration API v1：服务凭证认证（与用户 JWT 完全隔离），供 AutoForceAI 等系统集成。
router.use('/integrations/v1', integrationRoutes);
router.use('/organizations', organizationRoutes);
router.use('/platform', platformRoutes);
router.use('/projects', projectRoutes);
router.use('/globalsite-inquiries',requireAuth,requireProject,inquiryRoutes);
router.use('/customers', requireAuth, requireProject, customerRoutes);
router.use('/accounts', requireAuth, requireProject, accountDealRoutes, sampleOrderRoutes);
router.use('/fulfillment', requireAuth, requireProject, fulfillmentRoutes);
router.use('/inbox', requireAuth, requireProject, inboxRoutes);
router.use('/website-research', requireAuth, requireProject, websiteResearchRoutes);
router.use('/letters', requireAuth, requireProject, letterRoutes);
router.use('/mail', requireAuth, requireProject, mailRoutes);
router.use('/quotations', requireAuth, requireProject, quotationRoutes);
router.use('/products', requireAuth, requireProject, productRoutes);
router.use('/customs', requireAuth, requireProject, customsRoutes);
router.use('/templates', requireAuth, requireProject, templateRoutes);
router.use('/scratchpad', requireAuth, requireProject, scratchpadRoutes);
router.use('/workbench', requireAuth, requireProject, workbenchRoutes);
router.use('/sales-work', requireAuth, requireProject, salesWorkRoutes);
router.use('/social-workbench', requireAuth, requireProject, socialWorkbenchRoutes);
router.use('/deal-briefings', requireAuth, requireProject, dealBriefingRoutes);
router.use('/channels', requireAuth, requireProject, channelsRoutes);
router.use('/agent', requireAuth, requireProject, agentRoutes);
router.use('/knowledge-index', requireAuth, requireProject, knowledgeIndexRoutes);
router.use('/knowledge-documents', requireAuth, requireProject, knowledgeDocumentRoutes);
router.use('/knowledge/supplier-pricing', requireAuth, requireProject, supplierPricingRoutes);
router.use('/prospecting', requireAuth, requireProject, prospectingRoutes);
router.use('/outreach-automation', requireAuth, requireProject, outreachAutomationRoutes);
router.use('/mail-accounts', requireAuth, requireProject, mailAccountRoutes);
router.use('/mail-compliance', mailComplianceRoutes);
router.use('/users', userRoutes);
router.use('/audit-logs', auditRoutes);
router.get('/stats/overview', requireAuth, requireProject, overviewHandler);
router.get('/stats/deal-radar', requireAuth, requireProject, dealRadarHandler);
router.put('/stats/deal-radar/feedback', requireAuth, requireProject, dealRadarFeedbackHandler);

export default router;
