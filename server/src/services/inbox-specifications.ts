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

const fieldNames = Object.values(labels).join('|');
const assignment = '(?:\\s*[:：=]\\s*|\\s+(?:is|es)\\s+|\\s*[为是]\\s*)';
const labelExpression = new RegExp(`^\\s*(?:[-*•]\\s*)?(${fieldNames})${assignment}(.*?)\\s*$`, 'i');
const productLabel = new RegExp(`^(?:${labels.product})$`, 'i');
// A comma or semicolon inside a dimension, amount or tier is part of its value.
const fieldSeparator = new RegExp(`[;,，；。|]\\s*(?=(?:${fieldNames})${assignment})`, 'gi');
const fieldExpressions = Object.entries(labels).map(([field, expression]) => [field as InboundSpecField, new RegExp(`^(?:${expression})$`, 'i')] as const);
const limits: Record<InboundSpecField, number> = { product: 200, material: 160, size: 120, qty: 120, logo: 160, color: 160, print: 160, closure: 120, insert: 160, packaging: 160 };
const MAX_SOURCES = 48;
const MAX_PRODUCTS = 30;

const canonical = (value: string) => value.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
const unspecified = /^(?:n\/?a|unknown|tbd|待确认|未知|未定)$/i;
const pieceTier = /^(\d{1,9}|\d{1,3}(?:,\d{3}){1,2})\s*(?:pcs\.?|pieces?|piezas?|件|개)?$/i;
// 개 counts items; compounds such as 개월 (months) or 개입 (pack size) do not.
const koreanCounterEnd = /^(?:가|를|의|는|로|에)?(?=$|[^\p{L}\p{N}])/u;

function pieceCount(value: string) {
  const tiers = value.normalize('NFKC').split(/\s*(?:[/;、]|\bor\b|或)\s*/i);
  const units = tiers.map(tier => pieceTier.exec(tier.trim())?.[1]?.replace(/,/g, ''));
  return units.every(unit => unit && Number(unit) > 0) ? units.join('/') : '';
}

function sameValue(field: InboundSpecField, value: string) {
  return (field === 'qty' && pieceCount(value)) || canonical(value);
}

function* labeledClauses(text: string) {
  for (const line of text.matchAll(/[^\r\n]+/g)) {
    let from = 0;
    for (const delimiter of line[0].matchAll(fieldSeparator)) {
      yield { text: line[0].slice(from, delimiter.index), start: line.index + from };
      from = delimiter.index + delimiter[0].length;
    }
    yield { text: line[0].slice(from), start: line.index + from };
  }
}

const closingQuote: Record<string, string> = { '「': '」', '『': '』', '“': '”', '"': '"' };

// Use the same span for extraction and for assigning model evidence to a product.
// A label in a letter can be followed by another sentence on the same line.
function labeledValue(text: string) {
  const match = labelExpression.exec(text);
  if (!match) return;
  const raw = match[2];
  const start = text.lastIndexOf(raw);
  const close = closingQuote[raw.charAt(0)];
  if (close) {
    const end = raw.indexOf(close, 1);
    if (end > 1 && /^(?:\s*$|\s*[。！？.!?])/.test(raw.slice(end + 1))) {
      return { label: match[1], value: raw.slice(1, end), at: start + 1 };
    }
  }
  const value = raw.split(/[。！？]/, 1)[0].trimEnd();
  return { label: match[1], value, at: start };
}

// Extract only explicit purchase lines. An unlabeled adjective, a unit price, or a catalog
// default is not evidence for an RFQ field. More complex sentences go to the model/reviewer.
const purchaseIntent = /\b(?:order|purchase|need|require|quote|quotation|buy|pedir|comprar|solicitar|cotizar|necesitamos|requerimos|solicitamos)\b/i;
const uncertainIntent = /\b(?:not|never|instead|unless|if|either|or|previous(?:ly)?|last|cancelled|canceled|example|sample|no|sin|antes|ejemplo|anterior|cancelad[oa])\b|n['’]t\b/i;
const countedProduct = /(?<![\w.,–—/-])(?<qty>(?:\d{1,3}(?:,\d{3}){1,2}|\d{1,9})\s*(?:pcs\.?|pieces?|piezas?))\s+(?:of|de)\s+(?<product>[^,;.!?\r\n]{1,200}?)(?=\s+(?:in|with|made\s+of|en|con)\s|[,;.!?]|$)/gi;
function purchaseFields(text: string) {
  if (!purchaseIntent.test(text) || uncertainIntent.test(text)) return [];
  const matches = [...text.matchAll(countedProduct)];
  if (matches.length !== 1) return [];
  const match = matches[0]!;
  const { qty, product } = match.groups!;
  if (/^\.[\p{L}\d]/u.test(text.slice(match.index + match[0].length))) return [];
  if (!pieceCount(qty) || /\b(?:and|y|for|per|each|por|para)\b|[+/:=]/i.test(product)) return [];
  // Lowercase articles belong to the purchase phrase. Leave capitalized trade names intact.
  const article = /^(?:the|a|an|el|la|los|las|un|una|unos|unas)\s+/.exec(product)?.[0] ?? '';
  const name = product.slice(article.length).trimEnd();
  if (!name || /^(?:this|that|these|those|our|your|same|other|previous|este|esta|mism[oa])\b/i.test(name)) return [];
  const productStart = match.index + match[0].lastIndexOf(product) + article.length;
  return [
    { field: 'product' as const, value: name, at: productStart },
    { field: 'qty' as const, value: qty, at: match.index },
  ];
}

/** Locate each proposed value in the original text. Offsets use UTF-16 for the Web highlighter. */
export function extractInboundSpecs(sources: InboundSpecText[]): InboundSpecLine[] {
  type CandidateSet = Partial<Record<InboundSpecField, Map<string, InboundSpecSuggestion>>>;
  const products = new Map<string, CandidateSet>();
  const unassigned: CandidateSet = {};

  function record(target: CandidateSet, field: InboundSpecField, value: string, evidence: InboundSpecEvidence) {
    const values = target[field] ?? (target[field] = new Map());
    const key = sameValue(field, value);
    const existing = values.get(key) ?? { value, evidence: [] };
    if (existing.evidence.length < 4) existing.evidence.push(evidence);
    values.set(key, existing);
  }

  for (const source of sources.slice(0, MAX_SOURCES)) {
    let current: CandidateSet | undefined;
    let unknownProduct = false;
    for (const segment of labeledClauses(source.text)) {
      const labeled = labeledValue(segment.text);
      const label = labeled && fieldExpressions.find(([, expression]) => expression.test(labeled.label))?.[0];
      const proposals = labeled && label
        ? [{ field: label, value: labeled.value, at: labeled.at }]
        : purchaseFields(segment.text);
      for (const { field, value, at } of proposals) {
        const usable = Boolean(value) && value.length <= limits[field] && !unspecified.test(value);
        if (field === 'product') {
          const key = canonical(value);
          unknownProduct = !usable || (!products.has(key) && products.size >= MAX_PRODUCTS);
          current = unknownProduct ? undefined : products.get(key) ?? {};
          if (current) products.set(key, current);
        }
        if (!usable || unknownProduct) continue;
        const start = segment.start + at;
        record(current ?? unassigned, field, value, {
          sourceId: source.id, title: source.title, page: source.page, start, end: start + value.length,
          quote: value, reviewRequired: Boolean(source.reviewRequired),
        });
      }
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
    return [{ ...rest, product, qty: pieceCount(qty ?? ''), pricingStatus: 'pending' }];
  });
}

export const inboundSpecFields = Object.keys(labels) as InboundSpecField[];

export function attachExactSpecEvidence(sources: InboundSpecText[], rows: {
  sourceId: string; fields: { field: InboundSpecField; value: string; quote: string }[];
}[]): InboundSpecLine[] {
  const result: InboundSpecLine[] = [];
  const blocksBySource = new Map<string, { at: number; product: string }[]>();
  for (const row of rows) {
    const source = sources.find(item => item.id === row.sourceId);
    if (!source) continue;
    const productBlocks = blocksBySource.get(source.id) ?? [...labeledClauses(source.text)].flatMap(segment => {
      const labeled = labeledValue(segment.text);
      return labeled && productLabel.test(labeled.label)
        ? [{ at: segment.start, product: canonical(labeled.value) }] : [];
    }).reverse();
    blocksBySource.set(source.id, productBlocks);
    const product = row.fields.find(item => item.field === 'product')?.value;
    if (!product) continue;
    const fields: InboundSpecLine['fields'] = {};
    const conflicts = new Set<InboundSpecField>();
    for (const field of row.fields) {
      const { value, quote } = field;
      if (!value.trim() || unspecified.test(value.trim()) || value.length > limits[field.field] || !quote.includes(value)) continue;
      const start = source.text.indexOf(quote);
      if (start < 0 || source.text.indexOf(quote, start + 1) >= 0) continue;
      const offset = start + quote.indexOf(value);
      const block = productBlocks.find(item => item.at <= offset);
      if (block && block.product !== canonical(product)) continue;
      if (quote.indexOf(value, quote.indexOf(value) + 1) !== -1) continue;
      if ((/^[a-z0-9]/i.test(value) && /[a-z0-9]/i.test(source.text[offset - 1] ?? '')) ||
          (/[a-z0-9]$/i.test(value) && /[a-z0-9]/i.test(source.text[offset + value.length] ?? ''))) continue;
      if (field.field === 'qty') {
        const before = source.text.slice(0, offset);
        const after = source.text.slice(offset + value.length);
        if (/\d[.,:/–—-]\s*$/.test(before) || /^\s*[,.:/–—-]\s*\d/.test(after)) continue;
        // A quoted bare number cannot establish a piece count when followed by a different unit.
        const unit = after.trimStart();
        if (value.endsWith('개') && !koreanCounterEnd.test(after)) continue;
        if (/\d$/.test(value) && /^[\p{L}]/u.test(unit) &&
            !/^(?:pcs\b|pieces?\b|piezas?\b|件)/i.test(unit) &&
            !(unit.startsWith('개') && koreanCounterEnd.test(unit.slice(1)))) continue;
      }
      const old = fields[field.field];
      if (old && sameValue(field.field, old.value) !== sameValue(field.field, value)) conflicts.add(field.field);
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
        (existing && addon && sameValue(field, existing.value) !== sameValue(field, addon.value));
      if (conflict) {
        delete current.fields[field];
        if (!current.conflicts.includes(field)) current.conflicts.push(field);
      } else if (addon && !existing) current.fields[field] = addon;
    }
  }
  return [...rows.values()];
}
