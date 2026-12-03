import './tenant-setup';
import mongoose, { Schema, type HydratedDocument, type Types } from 'mongoose';

export interface IAttachmentSpecDoc {
  organizationId: Types.ObjectId;
  projectId: Types.ObjectId;
  mailId: Types.ObjectId;
  customerId?: Types.ObjectId;
  fingerprint: string;
  attachmentIds: string[];
  attachmentNames: string[];
  eyebrow: string;
  titleZh: string;
  titleEn: string;
  subtitle: string;
  pageCount: number;
  html: string;
  createdBy: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

export type AttachmentSpecDocDocument = HydratedDocument<IAttachmentSpecDoc>;

const attachmentSpecDocSchema = new Schema<IAttachmentSpecDoc>(
  {
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization' },
    projectId: { type: Schema.Types.ObjectId, ref: 'Project', required: true },
    mailId: { type: Schema.Types.ObjectId, ref: 'MailMessage', required: true },
    customerId: { type: Schema.Types.ObjectId, ref: 'Customer' },
    fingerprint: { type: String, required: true, trim: true, maxlength: 128 },
    attachmentIds: { type: [String], default: [] },
    attachmentNames: { type: [String], default: [] },
    eyebrow: { type: String, default: '', maxlength: 200 },
    titleZh: { type: String, required: true, trim: true, maxlength: 240 },
    titleEn: { type: String, default: '', maxlength: 240 },
    subtitle: { type: String, default: '', maxlength: 400 },
    pageCount: { type: Number, default: 1, min: 0 },
    html: { type: String, required: true },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true },
);

attachmentSpecDocSchema.index({ projectId: 1, mailId: 1, fingerprint: 1 }, { unique: true });
attachmentSpecDocSchema.index({ projectId: 1, mailId: 1, updatedAt: -1 });
attachmentSpecDocSchema.index({ projectId: 1, customerId: 1, updatedAt: -1 });

export const AttachmentSpecDoc = mongoose.model<IAttachmentSpecDoc>(
  'AttachmentSpecDoc',
  attachmentSpecDocSchema,
);
