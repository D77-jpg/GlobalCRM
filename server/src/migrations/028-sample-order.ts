import { SampleOrder } from '../models/SampleOrder';
import type { Migration } from './types';

export const sampleOrderMigration: Migration = {
  id: '20261129-028-sample-order',
  version: 1,
  name: 'Create sample order, carrier tracking and signature reminder indexes',
  async up(connection) {
    await connection.model(SampleOrder.modelName).createIndexes();
  },
};
