import { DealBriefing, DealBriefingSchedule } from '../models/DealBriefing';
import type { Migration } from './types';
export const dealBriefingMigration: Migration = {
  id: '20261201-038-deal-briefing', version: 1, name: 'Index personal opt-in daily deal briefing schedules and references',
  async up(connection) {
    await connection.model(DealBriefingSchedule.modelName).createIndexes();
    await connection.model(DealBriefing.modelName).createIndexes();
  },
};
