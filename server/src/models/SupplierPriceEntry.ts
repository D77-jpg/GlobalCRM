import './tenant-setup';
import mongoose, { Schema, type HydratedDocument, type Types } from 'mongoose';

export type SupplierCurrency = 'CNY' | 'USD' | 'EUR' | 'GBP';

export interface ISupplierPriceTier {
  moq: number;
  unitPrice: number;
  unit: string;
  note?: string;
}

export interface ISupplierPriceEntry {
  organizationId: Types.ObjectId;
  projectId: Types.ObjectId;
  productName: string;
  category: string;
  skuOrModel: string;
  size: string;
  materialAndCraft: string;
  supplierName: string;
  currency: SupplierCurrency;
  incoterm: string;
  taxIncluded: boolean;
  tiers: ISupplierPriceTier[];
  sampleFee: string;
  leadTimeDays: string;
  quotedAt: Date;
  sourceType: 'paste' | 'file' | 'manual';
  sourceFilename?: string;
  notes: string;
  /** Strictly internal factory cost; never expose directly to external buyers. */
  internalOnly: boolean;
  archived: boolean;
  createdBy: Types.ObjectId;
  updatedBy?: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

export type SupplierPriceEntryDocument = HydratedDocument<ISupplierPriceEntry>;

const tierSchema = new Schema<ISupplierPriceTier>(
  {
    moq: { type: Number, required: true, min: 1 },
    unitPrice: { type: Number, required: true, min: 0 },
    unit: { type: String, default: 'pcs', trim: true, maxlength: 30 },
    note: { type: String, default: '', trim: true, maxlength: 200 },
  },
  { _id: false },
);

const supplierPriceEntrySchema = new Schema<ISupplierPriceEntry>(
  {
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization' },
    projectId: { type: Schema.Types.ObjectId, ref: 'Project', required: true },
    productName: { type: String, required: true, trim: true, maxlength: 200 },
    category: { type: String, default: '', trim: true, maxlength: 80 },
    skuOrModel: { type: String, default: '', trim: true, maxlength: 80 },
    size: { type: String, default: '', trim: true, maxlength: 160 },
    materialAndCraft: { type: String, default: '', trim: true, maxlength: 500 },
    supplierName: { type: String, default: '', trim: true, maxlength: 140 },
    currency: { type: String, enum: ['CNY', 'USD', 'EUR', 'GBP'], default: 'CNY' },
    incoterm: { type: String, default: '出厂不含税', trim: true, maxlength: 60 },
    taxIncluded: { type: Boolean, default: false },
    tiers: { type: [tierSchema], default: [] },
    sampleFee: { type: String, default: '', trim: true, maxlength: 160 },
    leadTimeDays: { type: String, default: '', trim: true, maxlength: 120 },
    quotedAt: { type: Date, default: () => new Date() },
    sourceType: { type: String, enum: ['paste', 'file', 'manual'], default: 'manual' },
    sourceFilename: { type: String, trim: true, maxlength: 200 },
    notes: { type: String, default: '', trim: true, maxlength: 1000 },
    internalOnly: { type: Boolean, default: true },
    archived: { type: Boolean, default: false },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true },
);

supplierPriceEntrySchema.index({ projectId: 1, archived: 1, quotedAt: -1 });
supplierPriceEntrySchema.index({ projectId: 1, supplierName: 1, quotedAt: -1 });
supplierPriceEntrySchema.index({ projectId: 1, productName: 1, quotedAt: -1 });

export const SupplierPriceEntry = mongoose.model<ISupplierPriceEntry>(
  'SupplierPriceEntry',
  supplierPriceEntrySchema,
);
