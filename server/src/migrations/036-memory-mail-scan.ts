import { MailMessage } from '../models/MailMessage';
import type { Migration } from './types';

export const memoryMailScanMigration: Migration = {
  id: '20261201-036-memory-mail-scan', version: 1,
  name: 'Index authorized recent mail scans for buyer preference tasks',
  async up(connection) {
    await connection.collection(MailMessage.collection.collectionName).createIndex(
      { organizationId: 1, projectId: 1, updatedAt: -1, _id: -1 }, { name: 'memory_mail_recent' },
    );
  },
};
