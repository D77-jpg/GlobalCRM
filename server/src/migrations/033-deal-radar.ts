import { DealRadarFeedback } from '../models/DealRadarFeedback';
import type { Migration } from './types';

export const dealRadarMigration: Migration = {
  id: '20261129-033-deal-radar',
  version: 1,
  name: 'Build the opportunity radar feedback index',
  async up(connection) {
    await connection.model(DealRadarFeedback.modelName).createIndexes();
  },
};
