import { InboundSpecification } from '../models/InboundSpecification';
import type { Migration } from './types';

export const inboundSpecificationMigration: Migration = {
  id: '20261129-031-inbound-specification',
  version: 1,
  name: 'Create inbound specification source identity and worker scheduling indexes',
  async up(connection) {
    await connection.model(InboundSpecification.modelName).createIndexes();
  },
};
