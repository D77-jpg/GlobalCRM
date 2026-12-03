import { z } from 'zod';
import type { SemanticCheck } from './fact-verifier';
import { CONTROLLED_CATALOG_TOOL } from './controlled-chat-types';
import { businessRecordMeaning } from './business-record-presentation';

const verdict = z.object({ checks: z.array(z.object({
  id: z.string(), status: z.enum(['supported', 'unsupported', 'contradicted', 'unverifiable', 'non_claim']),
  sourceIds: z.array(z.string().max(200)).max(8), reason: z.string().max(600),
}).strict()).max(64) }).strict();

export const businessAnswerVerdictFormat = { type: 'json_schema' as const, name: 'business_answer_entailment', strict: true as const,
  schema: { type: 'object', additionalProperties: false, required: ['checks'], properties: { checks: { type: 'array', items: {
    type: 'object', additionalProperties: false, required: ['id', 'status', 'sourceIds', 'reason'], properties: {
      id: { type: 'string' }, status: { type: 'string', enum: ['supported', 'unsupported', 'contradicted', 'unverifiable', 'non_claim'] },
      sourceIds: { type: 'array', items: { type: 'string' } }, reason: { type: 'string' },
    },
  } } } },
};

export function businessAnswerVerdictFor(evidence: { sourceId: string }[], blocks: { id: string }[]) {
  const format = structuredClone(businessAnswerVerdictFormat);
  Object.assign(format.schema.properties.checks.items.properties.sourceIds.items, { enum: evidence.map(source => source.sourceId) });
  Object.assign(format.schema.properties.checks.items.properties.id, { enum: blocks.map(block => block.id) });
  return format;
}

/** Select existing evidence, never let the model rewrite it or count offsets.
 * Entailment still covers the whole answer block; every selected reference
 * must exist in this exact authorized snapshot. */
export function businessAnswerChecks(parsed: unknown, evidence: { sourceId: string; text: string }[]): SemanticCheck[] {
  const result = verdict.parse(parsed);
  const sources = new Map(evidence.map(source => [source.sourceId, source.text]));
  if (sources.size !== evidence.length) throw Error('DUPLICATE_BUSINESS_EVIDENCE');
  return result.checks.map(check => {
    if (new Set(check.sourceIds).size !== check.sourceIds.length) throw Error('DUPLICATE_BUSINESS_REFERENCE');
    const quotes = check.sourceIds.map(sourceId => {
      const text = sources.get(sourceId);
      if (!text) throw Error('UNKNOWN_BUSINESS_REFERENCE');
      return { sourceId, quote: text, start: 0, end: Array.from(text).length };
    });
    return { id: check.id, status: check.status, reason: check.reason, quotes };
  });
}

export function businessQueryEvidence(queries: { name: string; arguments: unknown; sourceId: string; snapshot: string }[]) {
  const evidence: { sourceId: string; text: string }[] = [];
  for (const query of queries) {
    const data: unknown = JSON.parse(query.snapshot);
    const meaning = businessRecordMeaning(query.name);
    const recordMeaning = 'businessObject' in meaning ? { businessObject: meaning.businessObject } : {};
    // One quotation's line items are not a collection of quotation records.
    const records = query.name !== 'get_current_quotation' && data && typeof data === 'object' && 'items' in data && Array.isArray(data.items) ? data.items : undefined;
    const references = query.name === CONTROLLED_CATALOG_TOOL && data && typeof data === 'object' && 'references' in data && Array.isArray(data.references) ? data.references : undefined;
    const queryId = query.sourceId.replace('crm-record:', 'crm-query:');
    evidence.push({ sourceId: queryId, text: JSON.stringify({ tool: query.name, arguments: query.arguments, ...meaning,
      coverage: { records: 'returned_snapshot_only', omittedFields: 'not_returned', nullFields: 'explicit_null_in_snapshot',
        relatedRecords: 'require_separate_query', completeCustomerHistory: false },
      ...(query.name === 'get_customer_rfqs' && data && typeof data === 'object' && 'hasMore' in data && 'sourceScope' in data
        ? { hasMore: data.hasMore, sourceScope: data.sourceScope } : {}),
      ...(records || references ? { returnedRecords: (records ?? references)!.length } : {}) }) });
    const customer = query.name === 'get_current_customer' ? data : data && typeof data === 'object' && 'customer' in data ? data.customer : undefined;
    if (customer && typeof customer === 'object' && 'id' in customer && 'name' in customer) {
      evidence.push({ sourceId: query.sourceId.replace('crm-record:', 'crm-context:'), text: JSON.stringify({ queryId,
        customer: { id: customer.id, name: customer.name, company: 'company' in customer ? customer.company : null } }) });
    }
    if (references) {
      // The read-only catalogue has several candidate records, not one record
      // with an object-valued table cell. Retain scope/hasMore separately and
      // give every candidate its own exact reference, without selecting it.
      const { references: _references, ...metadata } = data as Record<string, unknown>;
      evidence.push({ sourceId: query.sourceId, text: JSON.stringify({ queryId, record: metadata }) });
      references.forEach((record, index) => evidence.push({ sourceId: `${query.sourceId}:reference:${index + 1}`, text: JSON.stringify({ queryId, record }) }));
    }
    else if (records) {
      // Splitting event rows must not discard envelope facts such as the
      // timeline service's lastContactAt. Preserve returned metadata without
      // treating it as another quotation/RFQ or duplicating whole item lists.
      const { items: _items, customer: _customer, ...metadata } = data as Record<string, unknown>;
      if (Object.keys(metadata).length) evidence.push({ sourceId: query.sourceId,
        text: JSON.stringify({ queryId, recordScope: 'returned_query_metadata', record: metadata }) });
      records.forEach((record, index) => evidence.push({ sourceId: `${query.sourceId}:${index + 1}`, text: JSON.stringify({ queryId, ...recordMeaning, record }) }));
    }
    else evidence.push({ sourceId: query.sourceId, text: JSON.stringify({ queryId, ...recordMeaning, record: data }) });
    if (query.name === 'get_current_quotation' && data && typeof data === 'object' && 'items' in data && Array.isArray(data.items)) {
      const quotation = data as Record<string, unknown>;
      data.items.forEach((item: unknown, index: number) => {
        if (!item || typeof item !== 'object') return;
        evidence.push({ sourceId: `${query.sourceId}:line:${index + 1}`, text: JSON.stringify({ queryId, ...recordMeaning, record: {
          ...item, recordKind: 'quotation_line', quotationId: quotation.id, quotationNo: quotation.quotationNo,
          quotationVersion: quotation.version, customerId: quotation.customerId, currency: quotation.currency, lineNumber: index + 1,
        } }) });
      });
    }
    if (query.name === 'get_customer_rfq' && data && typeof data === 'object' && 'lines' in data && Array.isArray(data.lines)) {
      const rfq = data as Record<string, unknown>;
      data.lines.forEach((line: unknown, index: number) => {
        if (!line || typeof line !== 'object') return;
        evidence.push({ sourceId: `${query.sourceId}:line:${index + 1}`, text: JSON.stringify({ queryId, ...recordMeaning, record: {
          ...line, recordKind: 'rfq_line', rfqId: rfq.id, rfqNo: rfq.rfqNo, customerId: rfq.customerId,
          rfqUpdatedAt: rfq.updatedAt, rfqStatus: rfq.status, lineNumber: index + 1,
        } }) });
      });
    }
  }
  // This branch executes registered read tools only; this describes its own
  // business side effects, never another actor, historical event or future task.
  evidence.push({ sourceId: 'crm-operation:read-only', text: JSON.stringify({ scope: 'this answer request only',
    executedReadTools: queries.map(query => query.name), changedCustomerQuotationOrOrderRecords: false, sentOutboundMessages: false, createdAgentTasks: false }) });
  return evidence;
}
