import { PersonalSentMessage } from '../models/PersonalSentMessage';
import type { Migration } from './types';

export const personalSentMailMigration: Migration = {
  id: '20261128-019-personal-sent-mail',
  version: 1,
  name: 'Create private personal Sent archive indexes',
  async up(connection) {
    await connection.model(PersonalSentMessage.modelName).createIndexes();
  },
};
