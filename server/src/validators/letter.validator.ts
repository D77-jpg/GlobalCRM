/**
 * DevelopmentLetter 相关请求校验
 */
import { z } from 'zod';
import { LETTER_STATUS } from '../constants';
import { idParamsSchema, isoDateSchema, objectIdSchema, optionalObjectIdSchema, paginationQuerySchema } from './common';

const letterStatusSchema = z.enum(LETTER_STATUS);
const copyRecipients = z.array(z.string().trim().toLowerCase().max(200).email()).max(20).optional();

/**
 * 富文本正文：允许 HTML，但剔除标签后不能是空白。
 * 判空统一交给 refine：它同时盖住「空字符串」与 React Quill 的「<p><br></p>」空壳，
 * 再加一个 min(1) 只会对空串重复报同一条错误。
 */
const htmlContentSchema = z
  .string()
  .max(100000, '开发信正文过长')
  .refine((v) => v.replace(/<[^>]*>/g, '').replace(/&nbsp;/gi, ' ').trim().length > 0, {
    message: '开发信正文不能为空',
  });

export const sendLetterSchema = z.object({
  scheduledAt: z.string().datetime().transform((v) => new Date(v)).optional(),
  requestKey: z.string().min(8).max(100).regex(/^[a-zA-Z0-9_-]+$/).optional(),
  agentTaskId: optionalObjectIdSchema,
  agentAnalysisId: optionalObjectIdSchema,
  replyToId: optionalObjectIdSchema,
  cc: copyRecipients,
  bcc: copyRecipients,
  /** 同一客户三封开发信序列中的位置；任务保存时由服务端写入。 */
  outreachStep: z.number().int().min(1).max(3).optional(),
  /** 目标客户；也可通过 URL /customers/:id/letters 传入 */
  customerId: optionalObjectIdSchema,
  /** 仅在 subject/content 均与同项目模板原文完全一致时接受归因。 */
  templateId: optionalObjectIdSchema,
  // 不在校验器中 trim 原始主题：templateId 的原文一致性校验必须能看到请求原值。
  subject: z.string().min(1, '邮件主题为必填项').max(300, '邮件主题不能超过 300 个字符')
    .refine((v) => v.trim().length > 0, '邮件主题为必填项'),
  /** 含 {{placeholder}} 的原始 HTML，占位符由后端渲染 */
  content: htmlContentSchema,
  /** 收件人邮箱：不传则使用客户档案里的邮箱 */
  recipientEmail: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/, { message: '收件人邮箱格式不正确' })
    .optional(),
  /** 发送成功后是否把客户状态改为「已开发」 */
  markAsDeveloped: z.boolean().default(true),
  /** true 时只存草稿，不触发发送 */
  saveAsDraft: z.boolean().default(false),
  /** 可选产品/客户资料附件 ID（最多 5 个，仅允许当前客户同项目附件） */
  attachmentIds: z.array(objectIdSchema).max(5, '单封开发信最多附加 5 个文件').optional(),
  /** 邮件业务类型：开发信 / 客户主动来信回复 / 事务通知（默认按 replyToId 判定） */
  mailKind: z.enum(['outreach', 'inbound_reply', 'transactional']).optional(),
});

const quotationVersion = z.object({ quotationId: objectIdSchema, version: z.number().int().positive() }).strict().optional();

export const resendLetterSchema = z.object({
  cc: copyRecipients,
  bcc: copyRecipients,
  saveAsDraft: z.boolean().optional(),
  scheduledAt: z.string().datetime().transform((v) => new Date(v)).optional(),
  requestKey: z.string().min(8).max(100).regex(/^[a-zA-Z0-9_-]+$/).optional(),
  subject: z.string().trim().min(1).max(300).optional(),
  content: htmlContentSchema.optional(),
  recipientEmail: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/, { message: '收件人邮箱格式不正确' })
    .optional(),
  markAsDeveloped: z.boolean().default(true),
  attachmentIds: z.array(objectIdSchema).max(5, '单封开发信最多附加 5 个文件').optional(),
  quotation: quotationVersion,
});

/** 草稿审核结论：approve 通过（可一并提交当前编辑内容）、reject 不通过、clear 撤销结论回到待审核。 */
export const reviewLetterSchema = z
  .object({
    cc: copyRecipients,
    bcc: copyRecipients,
    decision: z.enum(['approve', 'reject', 'clear']),
    quotation: quotationVersion,
    subject: z.string().trim().min(1).max(300).optional(),
    content: htmlContentSchema.optional(),
    recipientEmail: z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/, { message: '收件人邮箱格式不正确' })
      .optional(),
    /** 可选标签只用于训练样本统计，不参与发送条件。 */
    issues: z.array(z.enum(['missing_source', 'wrong_fact', 'outdated', 'wrong_product', 'unsafe_claim', 'tone', 'other'])).max(7).optional(),
    note: z.string().trim().max(500).optional(),
  })
  .strict();

export const listLettersQuerySchema = paginationQuerySchema.extend({
  /** 按客户过滤 */
  customerId: optionalObjectIdSchema,
  /** 关键字：主题 / 收件人 / 收件邮箱 */
  search: z.string().trim().max(200).optional(),
  status: z.enum(['all', 'draft', 'sent', 'failed']).optional(),
  channel: z.enum(['all', 'mock', 'smtp']).optional(),
  /** 按审核结论过滤：todo = 还需要处理的（不含已标记不通过的草稿；草稿只显示当前到期步骤） */
  review: z.enum(['all', 'todo', 'pending', 'approved', 'rejected']).optional(),
  sentFrom: isoDateSchema.optional(),
  sentTo: isoDateSchema.optional(),
});

export const bulkDeleteLettersSchema = z.object({
  ids: z.array(objectIdSchema).min(1, '请至少选择一封开发信').max(1000, '单次最多删除 1000 封开发信'),
});

export { idParamsSchema, letterStatusSchema };

export type SendLetterInput = z.infer<typeof sendLetterSchema>;
export type ResendLetterInput = z.infer<typeof resendLetterSchema>;
export type ReviewLetterInput = z.infer<typeof reviewLetterSchema>;
export type ListLettersQuery = z.infer<typeof listLettersQuerySchema>;
