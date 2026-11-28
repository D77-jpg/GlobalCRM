import { PaymentLedger } from '../models/PaymentLedger';
import { ProjectPaymentProfile } from '../models/ProjectPaymentProfile';
import { ProformaInvoice } from '../models/ProformaInvoice';
import type { Migration } from './types';

export const proformaPaymentLedgerMigration: Migration = {
  id: '20261129-029-proforma-payment-ledger',
  version: 1,
  name: 'Create project payment profiles, pro forma invoices and deduplicated receipt indexes',
  async up(connection) {
    for (const entry of [ProjectPaymentProfile, ProformaInvoice, PaymentLedger]) {
      await connection.model(entry.modelName).createIndexes();
    }
  },
};
