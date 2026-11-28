import { TradeShipment } from '../models/TradeShipment';
import type { Migration } from './types';

export const tradeShipmentMigration: Migration = {
  id: '20261129-030-trade-shipment',
  version: 1,
  name: 'Create shipment, complaint and restock link indexes',
  async up(connection) {
    await connection.model(TradeShipment.modelName).createIndexes();
  },
};
