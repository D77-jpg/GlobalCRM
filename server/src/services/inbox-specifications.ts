import type { IRfqLine } from '../models/CustomerRfq';

const labels = {
  product: 'product(?: name)?|item|producto|产品(?:名称)?|品名',
  material: 'material|fabric|材质|材料|面料',
  size: 'size|dimensions?|medidas?|dimensiones|尺寸|规格',
  qty: 'qty|quantity|cantidad|数量(?:档)?',
  logo: 'logo(?: finish| method)?|logotipo|标识|烫印|商标',
  color: 'colou?r|pantone|颜色|色号',
  print: 'print(?:ing)?|impresi[oó]n|印刷',
  closure: 'closure|cierre|开合|封口',
  insert: 'insert|inserto|内托',
  packaging: 'packag(?:e|ing)|embalaje|外包装|包装',
} as const;

export type InboundSpecField = keyof typeof labels;
export interface InboundSpecText {
  id: string;
  title: string;
  text: string;
  page?: number;
  reviewRequired?: boolean;
}

export interface InboundSpecEvidence {
  sourceId: string;
  title: string;
  page?: number;
  start: number;
  end: number;
  quote: string;
  reviewRequired: boolean;
}

export interface InboundSpecSuggestion {
  value: string;
  evidence: InboundSpecEvidence[];
}

export interface InboundSpecLine {
  fields: Partial<Record<InboundSpecField, InboundSpecSuggestion>>;
  conflicts: InboundSpecField[];
}

const labelExpression = new RegExp(`^\\s*(?:[-*•]\\s*)?(${Object.values(labels).join('|')})\\s*[:：=]\\s*(\\S.*?)\\s*$`, 'i');
const fieldExpressions = Object.entries(labels).map(([field, expression]) => [field as InboundSpecField, new RegExp(`^(?:${expression})$`, 'i')] as const);
const limits: Record<InboundSpecField, number> = { product: 200, material: 160, size: 120, qty: 120, logo: 160, color: 160, print: 160, closure: 120, insert: 160, packaging: 160 };
const MAX_SOURCES = 48;
const MAX_PRODUCTS = 30;

const canonical = (value: string) => value.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();

/** Locate each proposed value in the original text. Offsets use UTF-16 for the Web highlighter. */
export function extractInboundSpecs(sources: InboundSpecText[]): InboundSpecLine[] {
  type CandidateSet = Partial<Record<InboundSpecField, Map<string, InboundSpecSuggestion>>>;
  const products = new Map<string, CandidateSet>();
  const unassigned: CandidateSet = {};

  function record(target: CandidateSet, field: InboundSpecField, value: string, evidence: InboundSpecEvidence) {
    const values = target[field] ?? (target[field] = new Map());
    const key = canonical(value);
    const existing = values.get(key) ?? { value, evidence: [] };
    if (existing.evidence.length < 4) existing.evidence.push(evidence);
    values.set(key, existing);
  }

  for (const source of sources.slice(0, MAX_SOURCES)) {
    let current: CandidateSet | undefined;
    for (const segment of source.text.matchAll(/[^\r\n]+/g)) {
      const match = labelExpression.exec(segment[0]);
      if (!match) continue;
      const field = fieldExpressions.find(([, expression]) => expression.test(match[1]))?.[0];
      if (!field || match[2].length > limits[field]) continue;
      const value = match[2].trim();
      if (!value || /^(?:n\/?a|unknown|tbd|待确认|未知|未定)$/i.test(value)) continue;
      if (field === 'product') {
        const key = canonical(value);
        if (!products.has(key) && products.size >= MAX_PRODUCTS) {
          current = undefined;
          break;
        }
        current = products.get(key) ?? {};
        products.set(key, current);
      }
      const offset = segment[0].lastIndexOf(match[2]);
      const start = segment.index + offset;
      record(current ?? unassigned, field, value, {
        sourceId: source.id, title: source.title, page: source.page, start, end: start + value.length,
        quote: value, reviewRequired: Boolean(source.reviewRequired),
      });
    }
  }

  if (products.size === 1) {
    const only = products.values().next().value!;
    for (const field of Object.keys(unassigned) as InboundSpecField[]) {
      for (const suggestion of unassigned[field]!.values()) {
        for (const evidence of suggestion.evidence) record(only, field, suggestion.value, evidence);
      }
    }
  }

  const candidates = products.size ? [...products.values()] : [unassigned];
  return candidates.flatMap(candidate => {
    const fields: InboundSpecLine['fields'] = {};
    const conflicts: InboundSpecField[] = [];
    for (const field of Object.keys(candidate) as InboundSpecField[]) {
      const values = candidate[field]!;
      if (values.size > 1) conflicts.push(field);
      else fields[field] = values.values().next().value;
    }
    return Object.keys(fields).length || conflicts.length ? [{ fields, conflicts }] : [];
  });
}

export function inboundSpecsToRfq(lines: InboundSpecLine[]): IRfqLine[] {
  return lines.flatMap(line => {
    const product = line.fields.product?.value;
    if (!product) return [];
    const { qty, ...rest } = Object.fromEntries(Object.entries(line.fields).map(([field, suggestion]) => [field, suggestion.value]));
    // The RFQ evaluator counts pieces. Do not convert cartons, sets or ranges into piece quantities.
    const tiers = qty?.normalize('NFKC').split(/\s*(?:[/;、]|\bor\b|或)\s*/i) ?? [];
    const units = tiers.map(value => /^(\d{1,9}|\d{1,3}(?:,\d{3}){1,2})\s*(?:pcs\.?|pieces?|piezas?|件)?$/i.exec(value.trim())?.[1]?.replace(/,/g, ''));
    const pieces = units.length > 0 && units.every(value => value && Number(value) > 0) ? units.join('/') : '';
    return [{ ...rest, product, qty: pieces, pricingStatus: 'pending' }];
  });
}

export const inboundSpecFields = Object.keys(labels) as InboundSpecField[];

export function attachExactSpecEvidence(sources: InboundSpecText[], rows: {
  sourceId: string; fields: { field: InboundSpecField; value: string; quote: string }[];
}[]): InboundSpecLine[] {
  const result: InboundSpecLine[] = [];
  for (const row of rows) {
    const source = sources.find(item => item.id === row.sourceId);
    if (!source) continue;
    const fields: InboundSpecLine['fields'] = {};
    const conflicts = new Set<InboundSpecField>();
    for (const field of row.fields) {
      const { value, quote } = field;
      if (!value.trim() || value.length > limits[field.field] || !quote.includes(value)) continue;
      const start = source.text.indexOf(quote);
      if (start < 0 || source.text.indexOf(quote, start + 1) >= 0) continue;
      const offset = start + quote.indexOf(value);
      if ((/^[a-z0-9]/i.test(value) && /[a-z0-9]/i.test(source.text[offset - 1] ?? '')) ||
          (/[a-z0-9]$/i.test(value) && /[a-z0-9]/i.test(source.text[offset + value.length] ?? ''))) continue;
      const old = fields[field.field];
      if (old && canonical(old.value) !== canonical(value)) conflicts.add(field.field);
      else if (!old) fields[field.field] = { value, evidence: [{ sourceId: source.id, title: source.title, page: source.page,
        start: offset, end: offset + value.length, quote: value, reviewRequired: Boolean(source.reviewRequired) }] };
    }
    for (const field of conflicts) delete fields[field];
    if (fields.product) result.push({ fields, conflicts: [...conflicts] });
  }
  return result;
}

export function mergeInboundSpecs(base: InboundSpecLine[], supplemental: InboundSpecLine[]): InboundSpecLine[] {
  const rows = new Map<string, InboundSpecLine>();
  for (const line of [...base, ...supplemental]) {
    const product = line.fields.product?.value;
    const key = product ? canonical(product) : '';
    const current = rows.get(key);
    if (!current) {
      rows.set(key, { fields: { ...line.fields }, conflicts: [...line.conflicts] });
      continue;
    }
    for (const field of inboundSpecFields) {
      const addon = line.fields[field];
      const existing = current.fields[field];
      const conflict = current.conflicts.includes(field) || line.conflicts.includes(field) ||
        (existing && addon && canonical(existing.value) !== canonical(addon.value));
      if (conflict) {
        delete current.fields[field];
        if (!current.conflicts.includes(field)) current.conflicts.push(field);
      } else if (addon && !existing) current.fields[field] = addon;
    }
  }
  return [...rows.values()];
}
