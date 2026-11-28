import { DevelopmentLetter } from '../models/DevelopmentLetter';
import type { Migration } from './types';

// This version also fences legacy workers whose SMTP envelope ignores CC/BCC.
export const groupReplyMigration: Migration = {
  id: '20261128-020-group-mail-reply',
  version: 1,
  name: 'Require group reply envelopes and index Sent reconciliation',
  async up(connection) {
    await connection.model(DevelopmentLetter.modelName).collection.createIndex(
      { projectId: 1, mailAccountId: 1, messageId: 1 }, { name: 'letter_mailbox_message' },
    );
  },
};
