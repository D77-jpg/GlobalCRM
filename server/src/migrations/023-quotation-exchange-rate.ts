import type { Migration } from './types';

export const quotationExchangeRateMigration: Migration = {
  id: '20261128-023-quotation-exchange-rate',
  version: 1,
  name: 'Require currency-aware quotation services',
  async up() {
    // Snapshots are additive. The migration journal fences binaries that would
    // aggregate nominal amounts or edit currency without maintaining the lock.
  },
};
