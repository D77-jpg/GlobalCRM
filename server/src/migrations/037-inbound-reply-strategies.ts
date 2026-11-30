import { InboundReplyStrategySet } from '../models/InboundReplyStrategySet';
import type { Migration } from './types';

export const inboundReplyStrategiesMigration: Migration = {
  id: '20261201-037-inbound-reply-strategies', version: 1,
  name: 'Index private source-bound business reply strategy requests',
  async up(connection) { await connection.model(InboundReplyStrategySet.modelName).createIndexes(); },
};
