import { Types } from 'mongoose';
import { OutreachAutomationEnrollment } from '../models/OutreachAutomation';
import type { AuthUser } from '../types/express';
import { requireProjectId } from '../utils/access';
import { ApiError } from '../utils/ApiError';

export async function ensureEnrollment(
  campaignId: Types.ObjectId,
  actor: AuthUser,
  customer: { _id: Types.ObjectId; outreachStep?: number; nextFollowUpAt?: Date },
  now: Date,
  ownerId: Types.ObjectId,
) {
  const existing = await OutreachAutomationEnrollment.findOne({ campaignId, customerId: customer._id });
  if (existing) {
    if (['paused', 'failed'].includes(existing.status)) {
      await OutreachAutomationEnrollment.updateOne(
        { _id: existing._id },
        {
          $set: {
            status: 'active',
            nextRunAt: now,
            lastError: null,
            attempts: 0,
          },
          $unset: { pauseOrigin: 1, pausedAt: 1, pausedReason: 1 },
        },
      );
    }
    return existing;
  }
  try {
    return await OutreachAutomationEnrollment.create({
      projectId: new Types.ObjectId(requireProjectId(actor)),
      campaignId,
      userId: ownerId,
      customerId: customer._id,
      status: 'active',
      currentStep: Number(customer.outreachStep ?? 0),
      nextRunAt: customer.nextFollowUpAt && new Date(customer.nextFollowUpAt) > now ? customer.nextFollowUpAt : now,
      taskIds: [],
    });
  } catch (error) {
    if ((error as { code?: number }).code !== 11000) throw error;
    const raced = await OutreachAutomationEnrollment.findOne({ campaignId, customerId: customer._id });
    if (!raced) throw ApiError.internal('自动开发队列创建失败');
    return raced;
  }
}
