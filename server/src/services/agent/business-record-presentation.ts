import type { RfqStatus } from '../../models/CustomerRfq';

type Label = { zh: string; en: string };
const rfqStatuses: Record<RfqStatus, Label> = {
  draft: { zh: '草稿', en: 'Draft' },
  missing_info: { zh: '待补规格', en: 'Missing specifications' },
  ready_for_costing: { zh: '待核价', en: 'Ready for costing' },
  costing_done: { zh: '已核价', en: 'Costed' },
  quoted: { zh: '已转报价', en: 'Quotation created' },
};
const meanings = {
  purchase_request: { identifier: 'rfqNo', label: { zh: '采购需求编号', en: 'RFQ number' },
    description: 'Customer requirements for costing; not a supplier quotation or an order.' },
  quotation: { identifier: 'quotationNo', label: { zh: '报价单号', en: 'Quotation number' },
    description: 'A saved supplier quotation; its approval and validity still govern external use.' },
} as const;

/** Assigned by the registered read tool, never inferred from business text or
 * an identifier prefix. Both answer generation and checking see this meaning. */
export function businessRecordMeaning(tool: string) {
  const kind = tool === 'get_customer_rfq' || tool === 'get_customer_rfqs' ? 'purchase_request'
    : tool === 'get_current_quotation' || tool === 'get_customer_quotations' ? 'quotation' : undefined;
  return kind ? { businessObject: kind, fieldMeanings: { ...meanings[kind],
    ...(kind === 'purchase_request' ? { savedStatuses: rfqStatuses } : {}) } } : {};
}

/** The model chooses which field to show, not a different business identity
 * for a known field. No rewriting of prose or source values takes place. */
export function presentBusinessRecordField(source: unknown, path: string, label: string, value: string) {
  if (!source || typeof source !== 'object' || !('businessObject' in source)) return { label, value };
  const kind = source.businessObject;
  if (kind !== 'purchase_request' && kind !== 'quotation') return { label, value };
  const language = /[\u3400-\u9fff]/u.test(label) ? 'zh' : 'en';
  const meaning = meanings[kind];
  if (path === '/record/' + meaning.identifier) return { label: meaning.label[language], value };
  if (kind === 'purchase_request' && ['/record/status', '/record/rfqStatus'].includes(path)
    && 'record' in source && source.record && typeof source.record === 'object') {
    const key = path.endsWith('/rfqStatus') ? 'rfqStatus' : 'status';
    const status = (source.record as Record<string, unknown>)[key];
    return { label: language === 'zh' ? '采购需求状态' : 'RFQ status',
      value: typeof status === 'string' && Object.hasOwn(rfqStatuses, status) ? rfqStatuses[status as RfqStatus][language] : value };
  }
  return { label, value };
}
