import './tenant-setup';
import { Schema, model, type HydratedDocument, type Types } from 'mongoose';
import { QUOTATION_CURRENCY, type QuotationCurrency } from '../constants';
import { paymentTemplateSchema, type PaymentTemplate } from './ProjectPaymentProfile';
import type { IQuotationItem } from './Quotation';

export type InvoiceLine = Pick<IQuotationItem, 'productId' | 'sku' | 'productName' | 'model' | 'colorSpec' | 'quantity' | 'unitPrice'> & {
  amountMinor: number;
};

export interface IProformaInvoice {
  organizationId: Types.ObjectId;
  projectId: Types.ObjectId;
  accountId: Types.ObjectId;
  dealId: Types.ObjectId;
  quotationId: Types.ObjectId;
  quotationNo: string;
  quotationVersion: number;
  invoiceNo: string;
  title: string;
  seller: string;
  buyer: string;
  contactName: string;
  items: InvoiceLine[];
  currency: QuotationCurrency;
  incoterm?: string;
  destination?: string;
  shippingMethod?: string;
  leadTime?: string;
  paymentTerms?: string;
  template: PaymentTemplate;
  templateVersion: number;
  itemsMinor: number;
  freightMinor: number;
  sampleId?: Types.ObjectId;
  sampleCreditMinor: number;
  payableMinor: number;
  depositDueMinor: number;
  balanceDueMinor: number;
  paidMinor: number;
  actualCostMinor?: number;
  costReference?: string;
  issuedBy: Types.ObjectId;
  issuedAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const currency = { type: String, enum: QUOTATION_CURRENCY, required: true } as const;
const minor = { type: Number, min: 0, validate: Number.isSafeInteger, required: true };
const line = new Schema<InvoiceLine>({
  productId: { type: Schema.Types.ObjectId, ref: 'Product' },
  sku: String,
  productName: { type: String, required: true },
  model: String,
  colorSpec: String,
  quantity: { type: Number, required: true, min: 0 },
  unitPrice: { type: Number, required: true, min: 0 },
  amountMinor: minor,
}, { _id: false, skipTenant: true } as never);

const schema = new Schema<IProformaInvoice>({
  organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true },
  projectId: { type: Schema.Types.ObjectId, ref: 'Project', required: true },
  accountId: { type: Schema.Types.ObjectId, ref: 'Customer', required: true },
  dealId: { type: Schema.Types.ObjectId, ref: 'Deal', required: true },
  quotationId: { type: Schema.Types.ObjectId, ref: 'Quotation', required: true },
  quotationNo: { type: String, required: true },
  quotationVersion: { type: Number, required: true, min: 1 },
  invoiceNo: { type: String, required: true },
  title: { type: String, required: true },
  seller: { type: String, required: true },
  buyer: { type: String, required: true },
  contactName: String,
  items: { type: [line], required: true },
  currency,
  incoterm: String,
  destination: String,
  shippingMethod: String,
  leadTime: String,
  paymentTerms: String,
  template: { type: paymentTemplateSchema, required: true },
  templateVersion: { type: Number, required: true, min: 1 },
  itemsMinor: minor,
  freightMinor: minor,
  sampleId: { type: Schema.Types.ObjectId, ref: 'SampleOrder' },
  sampleCreditMinor: minor,
  payableMinor: minor,
  depositDueMinor: minor,
  balanceDueMinor: minor,
  paidMinor: { ...minor, default: 0 },
  actualCostMinor: { ...minor, required: false },
  costReference: { type: String, maxlength: 160 },
  issuedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  issuedAt: { type: Date, required: true },
}, { timestamps: true, optimisticConcurrency: true });

schema.index({ organizationId: 1, projectId: 1, quotationId: 1 }, { unique: true });
schema.index({ organizationId: 1, projectId: 1, accountId: 1, dealId: 1, issuedAt: -1, _id: -1 });
schema.index({ organizationId: 1, projectId: 1, invoiceNo: 1 }, { unique: true });
export type ProformaInvoiceDocument = HydratedDocument<IProformaInvoice>;
export const ProformaInvoice = model('ProformaInvoice', schema);
