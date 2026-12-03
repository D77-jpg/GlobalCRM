import { AgentAction } from '../models/Agent';
import { CustomerSalesMemory } from '../models/CustomerSalesMemory';
import { Quotation } from '../models/Quotation';
import type { Migration } from './types';

export const controlledSalesActionsMigration: Migration = {
  id: '20261129-032-controlled-sales-actions',
  version: 1,
  name: 'Build controlled Agent request and customer memory indexes',
  async up(connection) {
    await connection.model(AgentAction.modelName).createIndexes();
    await connection.model(CustomerSalesMemory.modelName).createIndexes();
    await connection.model(Quotation.modelName).createIndexes();
  },
};
