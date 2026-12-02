import { z } from 'zod';
import { SALES_WORK_CHECKS } from '../models/SalesWorkTask';
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(s=>!Number.isNaN(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s,'日期不正确');
const id = z.string().regex(/^[a-f\d]{24}$/i);
export const salesWorkListSchema = z.object({day:day.optional(),view:z.enum(['today','overdue','completed','history']).default('today'),
  search:z.string().trim().max(120).default(''),page:z.coerce.number().int().min(1).max(100000).default(1)}).strict();
export const prepareSalesWorkSchema = z.object({day:day.optional()}).strict();
export const updateSalesWorkSchema = z.object({expectedVersion:z.number().int().min(0),requestKey:z.string().uuid(),action:z.enum(['start','save','complete','defer']),
  note:z.string().trim().max(5000).optional(),checks:z.array(z.enum(SALES_WORK_CHECKS)).max(4).refine(v=>new Set(v).size===v.length).optional(),
  nextAction:z.string().trim().max(1000).optional(),nextDay:day.nullable().optional(),analysisId:id.optional()}).strict();
export const salesWorkIdSchema = z.object({id});
export const salesWorkSynergyActionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('disqualify'),
    reason: z.string().trim().max(300).optional(),
  }).strict(),
  z.object({
    action: z.literal('save_focus'),
    tags: z.array(z.string().trim().min(1).max(40)).max(12),
    note: z.string().trim().max(500).optional(),
  }).strict(),
  z.object({
    action: z.literal('add_contact'),
    mode: z.enum(['primary', 'secondary']).default('secondary'),
    name: z.string().trim().max(120).optional(),
    email: z.string().trim().email('邮箱格式不正确').max(200),
    title: z.string().trim().max(120).optional(),
    roleCategory: z.enum(['brand', 'procurement', 'other']).default('procurement'),
    whatsapp: z.string().trim().max(200).optional(),
    linkedin: z.string().trim().max(300).optional(),
  }).strict(),
]);
export type SalesWorkList = z.infer<typeof salesWorkListSchema>;
export type UpdateSalesWork = z.infer<typeof updateSalesWorkSchema>;
export type SalesWorkSynergyAction = z.infer<typeof salesWorkSynergyActionSchema>;
