import { Types, type ClientSession } from 'mongoose';
import { InboundSpecification } from '../models/InboundSpecification';

export async function enqueueInboundSpecification(
  organizationId: Types.ObjectId, projectId: Types.ObjectId | string, sourceKind: 'mail' | 'channel',
  sourceId: Types.ObjectId, requestedBy: Types.ObjectId | string, session?: ClientSession,
) {
  const scope = { organizationId, projectId, sourceKind, sourceId };
  try {
    await InboundSpecification.updateOne(scope, { $setOnInsert: {
      ...scope, requestedBy, status: 'pending', nextAttemptAt: new Date(), attempts: 0,
    } }, { upsert: true, runValidators: true, session });
  } catch (error) {
    if (session || (error as { code?: number }).code !== 11000) throw error;
  }
}
