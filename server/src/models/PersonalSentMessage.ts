import './tenant-setup';
import { Schema, model } from 'mongoose';

const sentMessageSchema = new Schema({
  projectId: { type: Schema.Types.ObjectId, ref: 'Project', required: true },
  mailAccountId: { type: Schema.Types.ObjectId, ref: 'UserMailAccount', required: true },
  mailboxUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  customerId: { type: Schema.Types.ObjectId, ref: 'Customer', default: null },
  dedupKey: { type: String, required: true },
  threadId: { type: String, required: true },
  messageId: String,
  inReplyTo: String,
  subject: { type: String, default: '' },
  from: { type: String, required: true },
  to: { type: [String], default: [] },
  cc: { type: [String], default: [] },
  bcc: { type: [String], select: false, default: [] },
  html: { type: String, default: '' },
  text: { type: String, default: '' },
  attachments: [{ name: String, mimeType: String, size: Number }],
  sentAt: { type: Date, required: true },
}, { timestamps: true, versionKey: false });

sentMessageSchema.index({ projectId: 1, mailAccountId: 1, dedupKey: 1 }, { unique: true });
sentMessageSchema.index({ projectId: 1, mailboxUserId: 1, sentAt: -1, _id: -1 });
sentMessageSchema.index({ projectId: 1, mailboxUserId: 1, threadId: 1, sentAt: 1 });

export const PersonalSentMessage = model('PersonalSentMessage', sentMessageSchema);
