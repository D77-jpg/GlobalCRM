import type { Migration } from './types';

export const runtimeSafetyMigration: Migration = {
  id: '20261128-024-runtime-safety',
  version: 1,
  name: 'Require tenant-aware background shutdown and personal mailbox egress guards',
  async up() {
    // Keep binaries without these controls out of the eligible rollback set.
  },
};
