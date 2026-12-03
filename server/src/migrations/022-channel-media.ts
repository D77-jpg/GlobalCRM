import { ChannelMessage } from '../models/ChannelMessage';
import type { Migration } from './types';

export const channelMediaMigration: Migration = {
  id: '20261128-022-channel-media',
  version: 1,
  name: 'Index durable WhatsApp media downloads',
  async up(connection) {
    await connection.model(ChannelMessage.modelName).collection.createIndex({ 'media.nextAttemptAt': 1, 'media.status': 1 }, {
      name: 'channel_media_due', partialFilterExpression: { 'media.nextAttemptAt': { $type: 'date' } },
    });
  },
};
