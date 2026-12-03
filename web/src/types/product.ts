import type { QuotationCurrency } from './models';

export type ProductStatus = 'active' | 'archived';
export interface ProductCarton {
  lengthCm: number;
  widthCm: number;
  heightCm: number;
  pcsPerCarton: number;
  grossKg: number;
  netKg: number;
}

export interface CartonLoadingEstimate {
  quantity: number;
  cartons: number;
  partialCartonPieces: number;
  cbm: number;
  grossKg: number;
  netKg: number;
  containers: { code: '20GP' | '40GP' | '40HQ'; usableCbm: number; remainingCartons: number; excessCartons: number }[];
}

export interface ProductSpec {
  code: string;
  name: string;
  value: string;
  unit?: string;
  notes?: string;
}

export interface ProductPriceTier {
  minQuantity: number;
  maxQuantity?: number;
  unitPrice: number;
  currency: 'USD' | 'EUR' | 'GBP' | 'CNY';
  moq?: string;
  leadTime?: string;
  notes?: string;
}

export interface Product {
  id: string;
  sku: string;
  name: string;
  category?: string;
  description?: string;
  status: ProductStatus;
  specs: ProductSpec[];
  priceTiers: ProductPriceTier[];
  moq?: string;
  leadTime?: string;
  imageUrl?: string;
  unitCost?: number;
  unitCostCurrency?: QuotationCurrency;
  targetMarginPct?: number;
  hsCode?: string;
  taxRebateRate?: number;
  carton?: ProductCarton;
  floorPrice?: number;
  floorPriceCurrency?: ProductPriceTier['currency'];
  notes?: string;
  source?: string;
  effectiveFrom?: string | Date;
  effectiveUntil?: string | Date;
  createdAt: string | Date;
  updatedAt: string | Date;
}

export interface ProductImportResult {
  created: number;
  updated: number;
  products: Product[];
}

export interface QuoteCheckItem {
  requestedName: string;
  requestedQuantity?: number;
  requestedUnitPrice?: number;
  product?: { id: string; sku: string; name: string; category?: string; unitCost?: number; targetMarginPct?: number };
  tier?: { minQuantity: number; maxQuantity?: number; unitPrice: number; currency: string; moq?: string; leadTime?: string };
  quoted?: { quotationId: string; quotationNo: string; productName: string; quantity: number; unitPrice: number; currency: string; createdAt: string | Date };
  margin?: { unitCost: number; proposedPrice: number; currency: QuotationCurrency; marginPct: number; targetMarginPct: number; belowTarget: boolean };
  status: 'matched' | 'catalog_missing' | 'product_missing' | 'quantity_missing' | 'price_mismatch' | 'below_catalog' | 'review_required';
  messages: string[];
}

export interface QuoteCheckResult {
  customerId?: string;
  analysisId?: string;
  checkedAt: string;
  items: QuoteCheckItem[];
  summary: { matched: number; warnings: number; blockers: number; message: string };
  sources: {
    products: { id: string; sku: string; name: string }[];
    quotations: { id: string; quotationNo: string; createdAt: string | Date }[];
  };
}
