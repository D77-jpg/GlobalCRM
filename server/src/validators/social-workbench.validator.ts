import { z } from 'zod';
import { FOLLOW_UP_RESULT } from '../constants';

export const SOCIAL_PLATFORMS = ['whatsapp', 'instagram', 'linkedin'] as const;
export type SocialPlatform = (typeof SOCIAL_PLATFORMS)[number];

export const TRANSLATE_TARGET_LANGS = ['zh', 'en', 'de', 'fr', 'es', 'ja', 'it', 'pt', 'nl', 'sv', 'ar'] as const;
export type TranslateTargetLang = (typeof TRANSLATE_TARGET_LANGS)[number];

export const socialTranslateSchema = z
  .object({
    text: z.string().trim().min(1, '待翻译内容不能为空').max(1500, '单条翻译内容不能超过 1500 字'),
    targetLang: z.enum(TRANSLATE_TARGET_LANGS).default('zh'),
  })
  .strict();

export const socialMatchQuerySchema = z
  .object({
    phone: z.string().trim().max(80).optional(),
    name: z.string().trim().max(160).optional(),
    handle: z.string().trim().max(160).optional(),
    platform: z.enum(SOCIAL_PLATFORMS).optional(),
    q: z.string().trim().max(120).optional(),
  })
  .strict();

export const socialBindContactSchema = z
  .object({
    customerId: z.string().regex(/^[a-f\d]{24}$/i, '客户编号格式不正确'),
    platform: z.enum(SOCIAL_PLATFORMS),
    value: z.string().trim().min(2, '联系方式不能为空').max(200),
  })
  .strict();

export const socialSyncFollowUpSchema = z
  .object({
    customerId: z.string().regex(/^[a-f\d]{24}$/i, '客户编号格式不正确'),
    platform: z.enum(SOCIAL_PLATFORMS),
    result: z.enum(FOLLOW_UP_RESULT).default('interested'),
    content: z.string().trim().min(1, '请填写跟进内容').max(3000),
    pauseAutoOutreach: z.boolean().default(false),
    focusTags: z.array(z.string().trim().min(1).max(40)).max(12).optional(),
    nextFollowUpAt: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .optional(),
  })
  .strict();

export type SocialTranslateInput = z.infer<typeof socialTranslateSchema>;
export type SocialMatchQuery = z.infer<typeof socialMatchQuerySchema>;
export type SocialBindContactInput = z.infer<typeof socialBindContactSchema>;
export type SocialSyncFollowUpInput = z.infer<typeof socialSyncFollowUpSchema>;
