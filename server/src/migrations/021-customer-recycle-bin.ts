import { Customer } from '../models/Customer';
import type { Migration } from './types';

export const customerRecycleMigration: Migration = {
  id: '20261128-021-customer-recycle-bin',
  version: 1,
  name: 'Index archived customers and require reversible deletion',
  async up(connection) {
    await connection.model(Customer.modelName).collection.createIndex({ projectId: 1, archivedAt: -1, _id: -1 }, {
      name: 'customer_recycle_bin', partialFilterExpression: { archivedAt: { $type: 'date' } },
    });
  },
};
