import './tenant-setup';
import { Schema, model } from 'mongoose';

// Only inbound mail is stored here. Outbound mail keeps the V1 DevelopmentLetter model.
const schema = new Schema({
  projectId: { type: Schema.Types.ObjectId, ref: 'Project', required: true, index: true },
  mailAccountId: { type: Schema.Types.ObjectId, ref: 'UserMailAccount', index: true },
  mailboxUserId: { type: Schema.Types.ObjectId, ref: 'User', index: true },
  visibility: { type: String, enum: ['private','project_shared'], default: 'private' },
  mailboxAddress: { type: String, trim: true, lowercase: true, maxlength: 200 },
  dedupKey: { type: String, required: true },
  deleted: { type: Boolean, default: false },
  customerId: { type: Schema.Types.ObjectId, ref: 'Customer', index: true, default: null },
  // 还没转客户的来信挂在线索上，业务员能看到「线索 · 公司名」而不是一片未关联
  prospectId: { type: Schema.Types.ObjectId, ref: 'Prospect', index: true, default: null },
  threadId: { type: String, required: true, index: true },
  messageId: { type: String, index: true },
  inReplyTo: String,
  references: { type: [String], default: [] },
  subject: { type: String, default: '' },
  normalizedSubject: { type: String, index: true },
  from: { type: String, required: true },
  fromName: String,
  to: { type: [String], default: [] },
  cc: { type: [String], default: [] },
  html: { type: String, default: '' },
  text: { type: String, default: '' },
  pendingCompliance: {
    type: new Schema({
      reason: { type: String, enum: ['hard_bounce', 'unsubscribe', 'complaint'], required: true },
      recipients: { type: [String], required: true },
    }, { _id: false }),
    select: false,
  },
  sentAt: { type: Date, required: true },
  readBy: { type: [String], default: [] },
  attachments: [{
    name: String, mimeType: String, size: Number,
    filename: { type: String, select: false }, blocked: String,
  }],
}, { timestamps: true, versionKey: false });
schema.index({ projectId: 1, dedupKey: 1 }, { unique: true });
schema.index({ projectId: 1, customerId: 1, sentAt: -1 });
schema.index({ projectId: 1, mailboxUserId: 1, sentAt: -1 });
schema.index({ projectId: 1, threadId: 1, sentAt: 1 });
schema.index({ organizationId: 1, projectId: 1, sentAt: -1, _id: -1 }, { name: 'inbox_mail_order' });
schema.index({ organizationId: 1, projectId: 1, updatedAt: -1, _id: -1 }, { name: 'memory_mail_recent' });
schema.index({ pendingCompliance: 1 }, { sparse: true });
export const MailMessage = model('MailMessage', schema);

// Durable mailbox cursor and renewable lease; never stores authentication data.
export const MailSyncState = model('MailSyncState', new Schema({
  _id: String,
  projectId: { type: Schema.Types.ObjectId, ref: 'Project', required: true, index: true },
  uidValidity: String,
  lastUid: { type: Number, default: 0 },
  failedUids: { type: [Number], default: [] },
  popSeenUids: { type: [String], default: [] },
  popFailedUids: { type: [String], default: [] },
  popFailedCount: { type: Number, default: 0 },
  leaseOwner: String,
  leaseUntil: Date,
  lastSyncAt: Date,
  lastError: String,
  skipped: { type: Number, default: 0 },
}, { versionKey: false }));
