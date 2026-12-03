import type { QuotationCurrency } from '@/types';

export const paymentMethods = ['bank_transfer', 'paypal', 'trade_assurance'] as const;
export const creditModes = ['before_split', 'balance_only'] as const;
export const paymentStates = ['pending', 'confirmed', 'rejected'] as const;
export const billingSelectClass = 'min-h-11 min-w-0 w-full rounded-md border bg-background px-2 text-sm focus-visible:ring-2 focus-visible:ring-ring';
export type Template = {
  key: string; label: string; currency: QuotationCurrency; method: typeof paymentMethods[number];
  paymentInstructions?: string; depositBps: number; sampleCreditMode: typeof creditModes[number];
};
export type Profile = {
  version: number; canReview: boolean; canManage: boolean; templates: Template[];
  reviewerIds?: string[]; users?: { id: string; name: string }[];
};
export type Payment = {
  id: string; invoiceId: string; reference: string; submittedBy: string; status: typeof paymentStates[number];
  currency?: QuotationCurrency; grossMinor?: number; feeMinor?: number; netInvoiceMinor?: number;
  rateToInvoice?: string; reviewNote?: string;
  invoice?: { number: string; buyer: string; currency: QuotationCurrency; payableMinor: number; paidMinor: number } | null;
};
export type Invoice = {
  id: string; invoiceNo: string; title: string; quotationNo: string; quotationVersion: number;
  currency: QuotationCurrency; template: Template; templateVersion: number;
  sampleCreditMinor: number; payableMinor: number; paidMinor: number; outstandingMinor: number; excessMinor: number;
  depositDueMinor: number; depositPaidMinor: number; balanceDueMinor: number; balancePaidMinor: number;
  realizedMarginMinor?: number | null;
};

export function billingMoney(value: number, currency: QuotationCurrency, language: string) {
  return new Intl.NumberFormat(language, { style: 'currency', currency, minimumFractionDigits: 2,
    maximumFractionDigits: 2 }).format(value / 100);
}

export function formValue(fields: FormData, key: string) {
  return String(fields.get(key) ?? '').trim();
}

export function formMinor(fields: FormData, key: string) {
  return Math.round(Number(formValue(fields, key)) * 100);
}
