import type { CustomerPriority, CustomerStatus, QuotationStatus } from '../../constants';
import type { RfqStatus } from '../../models/CustomerRfq';

type Label = { zh: string; en: string };
const rfqStatuses: Record<RfqStatus, Label> = {
  draft: { zh: '草稿', en: 'Draft' },
  missing_info: { zh: '待补规格', en: 'Missing specifications' },
  ready_for_costing: { zh: '待核价', en: 'Ready for costing' },
  costing_done: { zh: '已核价', en: 'Costed' },
  quoted: { zh: '已转报价', en: 'Quotation created' },
};
const quotationStatuses: Record<QuotationStatus, Label> = {
  draft: { zh: '草稿', en: 'Draft' },
  sent: { zh: '已发送', en: 'Sent' },
  negotiating: { zh: '谈判中', en: 'Negotiating' },
  accepted: { zh: '已接受', en: 'Accepted' },
  rejected: { zh: '已拒绝', en: 'Rejected' },
  expired: { zh: '已过期', en: 'Expired' },
};
const quotationApprovalStatuses: Record<'none' | 'pending_approval' | 'approved' | 'rejected', Label> = {
  none: { zh: '无需审批', en: 'No approval required' },
  pending_approval: { zh: '待主管审批', en: 'Pending approval' },
  approved: { zh: '已核准', en: 'Approved' },
  rejected: { zh: '审批驳回', en: 'Rejected' },
};
const shippingMethods: Record<'sea' | 'air' | 'express' | 'rail' | 'other', Label> = {
  sea: { zh: '海运', en: 'Sea' },
  air: { zh: '空运', en: 'Air' },
  express: { zh: '快递', en: 'Express' },
  rail: { zh: '铁路', en: 'Rail' },
  other: { zh: '其他', en: 'Other' },
};
const pricingStatuses: Record<'approved' | 'pending', Label> = {
  approved: { zh: '已核价', en: 'Approved' },
  pending: { zh: '待核价', en: 'Pending pricing' },
};
const customerStatuses: Record<CustomerStatus, Label> = {
  pending: { zh: '待开发', en: 'Pending' },
  contacted: { zh: '已联系', en: 'Contacted' },
  replied: { zh: '已回复', en: 'Replied' },
  interested: { zh: '有意向', en: 'Interested' },
  quoting: { zh: '报价中', en: 'Quoting' },
  negotiating: { zh: '谈判中', en: 'Negotiating' },
  won: { zh: '已成交', en: 'Won' },
  lost: { zh: '已流失', en: 'Lost' },
};
const customerPriorities: Record<CustomerPriority, Label> = {
  high: { zh: '高', en: 'High' },
  medium: { zh: '中', en: 'Medium' },
  low: { zh: '低', en: 'Low' },
};
const meanings = {
  purchase_request: {
    identifier: 'rfqNo',
    label: { zh: '采购需求编号', en: 'RFQ number' },
    description: 'Customer requirements for costing; not a supplier quotation or an order.',
  },
  quotation: {
    identifier: 'quotationNo',
    label: { zh: '报价单号', en: 'Quotation number' },
    description: 'A saved supplier quotation; its approval and validity still govern external use.',
  },
  customer: {
    identifier: 'company',
    label: { zh: '客户公司', en: 'Customer company' },
    description: 'Authorized customer profile snapshot; missing or omitted fields do not prove absence of related RFQs, quotations, or messages.',
  },
} as const;

type BusinessObjectKind = keyof typeof meanings;

function lookupEnumLabel(
  record: Record<string, unknown>,
  key: string,
  table: Record<string, Label>,
  language: 'zh' | 'en',
  fallback: string,
): string {
  const raw = record[key];
  return typeof raw === 'string' && Object.hasOwn(table, raw) ? table[raw]![language] : fallback;
}

/** Assigned by the registered read tool, never inferred from business text or
 * an identifier prefix. Both answer generation and checking see this meaning. */
export function businessRecordMeaning(tool: string) {
  const kind: BusinessObjectKind | undefined =
    tool === 'get_customer_rfq' || tool === 'get_customer_rfqs' ? 'purchase_request'
      : tool === 'get_current_quotation' || tool === 'get_customer_quotations' ? 'quotation'
        : tool === 'get_current_customer' ? 'customer'
          : undefined;
  return kind ? {
    businessObject: kind,
    fieldMeanings: {
      ...meanings[kind],
      ...(kind === 'purchase_request' ? { savedStatuses: rfqStatuses } : {}),
    },
  } : {};
}

/** The model chooses which field to show, not a different business identity
 * for a known field. No rewriting of prose or source values takes place. */
export function presentBusinessRecordField(source: unknown, path: string, label: string, value: string) {
  if (!source || typeof source !== 'object' || !('businessObject' in source)) return { label, value };
  const kind = source.businessObject;
  if (kind !== 'purchase_request' && kind !== 'quotation' && kind !== 'customer') return { label, value };
  const language = /[\u3400-\u9fff]/u.test(label) ? 'zh' : 'en';
  const record = 'record' in source && source.record && typeof source.record === 'object'
    ? source.record as Record<string, unknown>
    : undefined;

  if (kind === 'purchase_request') {
    if (path === '/record/rfqNo') return { label: meanings.purchase_request.label[language], value };
    if (record && ['/record/status', '/record/rfqStatus'].includes(path)) {
      const key = path.endsWith('/rfqStatus') ? 'rfqStatus' : 'status';
      return {
        label: language === 'zh' ? '采购需求状态' : 'RFQ status',
        value: lookupEnumLabel(record, key, rfqStatuses, language, value),
      };
    }
    if (record && path === '/record/pricingStatus') {
      return {
        label: language === 'zh' ? '核价状态' : 'Pricing status',
        value: lookupEnumLabel(record, 'pricingStatus', pricingStatuses, language, value),
      };
    }
    return { label, value };
  }

  if (kind === 'quotation') {
    if (path === '/record/quotationNo') return { label: meanings.quotation.label[language], value };
    if (record && path === '/record/status') {
      return {
        label: language === 'zh' ? '报价状态' : 'Quotation status',
        value: lookupEnumLabel(record, 'status', quotationStatuses, language, value),
      };
    }
    if (record && path === '/record/approvalStatus') {
      return {
        label: language === 'zh' ? '审批状态' : 'Approval status',
        value: lookupEnumLabel(record, 'approvalStatus', quotationApprovalStatuses, language, value),
      };
    }
    if (record && path === '/record/shippingMethod') {
      return {
        label: language === 'zh' ? '运输方式' : 'Shipping method',
        value: lookupEnumLabel(record, 'shippingMethod', shippingMethods, language, value),
      };
    }
    if (record && path === '/record/pricingStatus') {
      return {
        label: language === 'zh' ? '核价状态' : 'Pricing status',
        value: lookupEnumLabel(record, 'pricingStatus', pricingStatuses, language, value),
      };
    }
    return { label, value };
  }

  // kind === 'customer'
  if (record && path === '/record/status') {
    return {
      label: language === 'zh' ? '客户阶段' : 'Customer stage',
      value: lookupEnumLabel(record, 'status', customerStatuses, language, value),
    };
  }
  if (record && path === '/record/priority') {
    return {
      label: language === 'zh' ? '优先级' : 'Priority',
      value: lookupEnumLabel(record, 'priority', customerPriorities, language, value),
    };
  }
  return { label, value };
}
