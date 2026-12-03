import { AttachmentSpecDoc } from '../models/AttachmentSpecDoc';
import { SupplierPriceEntry } from '../models/SupplierPriceEntry';
import type { Migration } from './types';

export const specDocAndSupplierPricingMigration: Migration = {
  id: '20261203-039-spec-doc-and-supplier-pricing',
  version: 1,
  name: 'Index bilingual attachment spec docs and supplier pricing knowledge entries',
  async up(connection) {
    await connection.model(AttachmentSpecDoc.modelName).createIndexes();
    await connection.model(SupplierPriceEntry.modelName).createIndexes();
  },
};
