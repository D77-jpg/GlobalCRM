import { CustomerMemoryAutomation, CustomerMemoryJob } from '../models/CustomerMemoryAutomation';
import type { Migration } from './types';

export const customerMemoryAutomationMigration: Migration = {
  id: '20261201-035-customer-memory-automation', version: 1,
  name: 'Add private buyer preference automation and source revision job indexes',
  async up(connection) {
    await connection.model(CustomerMemoryAutomation.modelName).createIndexes();
    await connection.model(CustomerMemoryJob.modelName).createIndexes();
  },
};
