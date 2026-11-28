import { Customer, Product } from '../models';
import type { Migration } from './types';

export const salesGovernanceMigration: Migration = {
  id: '20261128-026-sales-governance',
  version: 1,
  name: 'Index the project customer pool and require quotation approval gates',
  async up(connection) {
    await connection.model(Customer.modelName).collection.createIndex(
      { organizationId: 1, projectId: 1, publicPoolEnteredAt: -1, _id: -1 },
      { name: 'customer_public_pool', partialFilterExpression: { publicPoolEnteredAt: { $type: 'date' } } },
    );
    await connection.model(Product.modelName).collection.createIndex(
      { organizationId: 1, projectId: 1, name: 1 },
      { name: 'product_project_approval_name' },
    );
  },
};
