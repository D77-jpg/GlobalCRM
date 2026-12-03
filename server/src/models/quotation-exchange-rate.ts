import { Schema } from 'mongoose';
import { QUOTATION_CURRENCY, type QuotationCurrency } from '../constants';

export interface QuotationExchangeRate {
  version: string;
  recordedAt: Date;
  validUntil: Date;
  /** US dollars per unit of the indicated currency. USD is always exactly one. */
  rates: Partial<Record<QuotationCurrency, number>>;
}

export const quotationExchangeRateDefinition = new Schema<QuotationExchangeRate>({
  version: { type: String, required: true },
  recordedAt: { type: Date, required: true },
  validUntil: { type: Date, required: true },
  rates: Object.fromEntries(QUOTATION_CURRENCY.filter(currency => currency !== 'USD')
    .map(currency => [currency, { type: Number, min: 0.00000001, max: 1_000_000 }])),
}, { _id: false, minimize: true });
