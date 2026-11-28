import './tenant-setup';
import { Schema, model } from 'mongoose';

export const ACCOUNT_REVIEW_REASONS = ['shared_domain', 'unclear_owner', 'unclear_quotation'] as const;
export type AccountReviewReason = typeof ACCOUNT_REVIEW_REASONS[number];

const AccountMigrationReviewSchema = new Schema({
  organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true },
  projectId: { type: Schema.Types.ObjectId, ref: 'Project', required: true },
  accountId: { type: Schema.Types.ObjectId, ref: 'Customer', required: true },
  reasons: { type: [String], enum: ACCOUNT_REVIEW_REASONS, required: true },
  reviewedAt: Date,
  reviewedBy: { type: Schema.Types.ObjectId, ref: 'User' },
}, { timestamps: true, versionKey: false });

AccountMigrationReviewSchema.index({ organizationId: 1, projectId: 1, accountId: 1 }, { unique: true });
AccountMigrationReviewSchema.index({ organizationId: 1, projectId: 1, reviewedAt: 1, _id: 1 });

export const AccountMigrationReview = model('AccountMigrationReview', AccountMigrationReviewSchema);
