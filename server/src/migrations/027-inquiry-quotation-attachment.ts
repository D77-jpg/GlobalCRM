import { ChannelConversation } from '../models/ChannelConversation';
import { DevelopmentLetter } from '../models/DevelopmentLetter';
import { IntegrationInquiry } from '../models/IntegrationInquiry';
import { MailMessage } from '../models/MailMessage';
import type { Migration } from './types';

export const inquiryQuotationAttachmentMigration: Migration = {
  id: '20261128-027-inquiry-quotation-attachment',
  version: 1,
  name: 'Index unified inbox and require version-bound attachments in inquiry replies',
  async up(connection) {
    // Fence older mail workers that would otherwise send without this attachment.
    await connection.model(MailMessage.modelName).collection.createIndex(
      { organizationId: 1, projectId: 1, sentAt: -1, _id: -1 }, { name: 'inbox_mail_order' },
    );
    await connection.model(ChannelConversation.modelName).collection.createIndex(
      { organizationId: 1, projectId: 1, lastMessageAt: -1, _id: -1 }, { name: 'inbox_channel_order' },
    );
    await connection.model(IntegrationInquiry.modelName).collection.createIndex(
      { organizationId: 1, projectId: 1, submittedAt: -1, _id: -1 }, { name: 'inbox_inquiry_order' },
    );
    const letters = connection.model(DevelopmentLetter.modelName).collection;
    await letters.createIndex({ organizationId: 1, projectId: 1, status: 1, updatedAt: -1, _id: -1 }, { name: 'inbox_draft_order' });
    await letters.createIndex({ organizationId: 1, projectId: 1, replyToMailId: 1, status: 1 }, { name: 'inbox_reply_source' });
  },
};
