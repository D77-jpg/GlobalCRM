import { z } from 'zod';
import { CUSTOMER_STATUS, FOLLOW_UP_METHOD, FOLLOW_UP_RESULT } from '../../constants';
import { AGENT_MAIL_INTENTS, AGENT_MAIL_SAFETY } from '../../models/AgentMailThreadAnalysis';
import { AgentProviderError } from './provider';

const evidenceMessageIds = z.array(z.string()).max(20);
const reason = z.string().trim().min(1).max(1200);
const evidenceValue = z.strictObject({ value: z.string().max(1200), evidenceMessageIds });
const status = z.strictObject({ status: z.enum(CUSTOMER_STATUS), reason });
const followUp = z.strictObject({
  method: z.enum(FOLLOW_UP_METHOD), content: z.string().trim().min(1).max(5000),
  result: z.enum(FOLLOW_UP_RESULT), nextFollowUpAt: z.string(),
});
const common = {
  summary: z.string().trim().min(1).max(5000),
  intent: z.strictObject({
    category: z.enum(AGENT_MAIL_INTENTS), label: z.string().trim().min(1).max(120),
    confidence: z.number().min(0).max(1), evidenceMessageIds,
  }),
  extracted: z.strictObject({
    products: z.array(evidenceValue).max(20), quantity: evidenceValue, price: evidenceValue, delivery: evidenceValue,
    questions: z.array(z.strictObject({ text: reason, evidenceMessageIds })).max(20),
  }),
  safety: z.strictObject({ classification: z.enum(AGENT_MAIL_SAFETY), reason: z.string().max(1200), evidenceMessageIds }),
  replyDraft: z.strictObject({ subject: z.string().max(300), bodyText: z.string().max(20000) }),
};

const domain = z.strictObject({ ...common, statusSuggestion: status, followUpSuggestion: followUp });
const wire = z.strictObject({ ...common, recommendation: z.strictObject({ ...status.shape, ...followUp.shape }) });
export const mailThreadAnalysisSchema = z.toJSONSchema(wire, { target: 'draft-7' });

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// Some providers serialize a single list item as an object. Only promote a
// complete evidence item. An explicitly empty item with no citations means [].
function evidenceList(input: unknown, question: boolean): unknown {
  if (!record(input)) return input;
  const item = evidenceValue.safeParse(input);
  if (!item.success) return [input]; // The list's own item schema validates it.
  const { value, evidenceMessageIds } = item.data;
  if (value === '' && evidenceMessageIds.length === 0) return [];
  return question ? [{ text: value, evidenceMessageIds }] : [item.data];
}

export function decodeMailAnalysis(value: unknown): z.infer<typeof domain> {
  if (record(value) && record(value.extracted)) {
    const extracted = value.extracted;
    value = { ...value, extracted: {
      ...extracted, products: evidenceList(extracted.products, false), questions: evidenceList(extracted.questions, true),
    } };
  }
  if (record(value) && Object.hasOwn(value, 'recommendation')) {
    const parsed = wire.safeParse(value);
    if (!parsed.success) throw new AgentProviderError('OPENAI_INVALID_STRUCTURED_OUTPUT');
    const { recommendation, ...analysis } = parsed.data;
    const { status, reason, ...followUpSuggestion } = recommendation;
    return { ...analysis, statusSuggestion: { status, reason }, followUpSuggestion };
  }

  // Older workflow checkpoints and providers use two separate suggestions.
  if (record(value) && !Object.hasOwn(value, 'followUpSuggestion') && record(value.statusSuggestion)
    && Object.hasOwn(value.statusSuggestion, 'followUpSuggestion')) {
    const { followUpSuggestion, ...statusSuggestion } = value.statusSuggestion;
    value = { ...value, statusSuggestion, followUpSuggestion };
  }
  const parsed = domain.safeParse(value);
  if (!parsed.success) throw new AgentProviderError('OPENAI_INVALID_STRUCTURED_OUTPUT');
  return parsed.data;
}
