import { Error as MongooseError, Types } from 'mongoose';
import { z } from 'zod';
import env from '../config/env';
import { createLogger } from '../config/logger';
import { Contact, Customer, CustomerWorkbenchItem, Deal, DevelopmentLetter, Project, User } from '../models';
import { SampleOrder, type SampleOrderDocument } from '../models/SampleOrder';
import { runWithTenant } from '../models/tenant-context';
import type { AuthUser } from '../types/express';
import { resolveAgentProvider } from './agent/ai-settings.service';
import { sendLetter } from './letter.service';
import { isEmailSuppressed } from './mail-compliance.service';
import { createSampleCarrierLookup } from './sample-carrier.service';
import { applySampleTracking, currentSampleVersion } from './sample-order.service';

const logger = createLogger('sample-orders');
const MINUTE = 60_000;
type CarrierLookup = ReturnType<typeof createSampleCarrierLookup>;
const projectIds = env.SAMPLE_TRACKING_PROJECT_IDS.split(',').map(id => id.trim())
  .filter(id => /^[a-f0-9]{24}$/i.test(id)).map(id => new Types.ObjectId(id));
const lookup = env.SAMPLE_TRACKING_17TRACK_TOKEN && projectIds.length
  ? createSampleCarrierLookup(env.SAMPLE_TRACKING_17TRACK_TOKEN)
  : undefined;

function tenant(order: SampleOrderDocument) {
  return { organizationId: order.organizationId, projectId: order.projectId };
}

async function liveSample(order: SampleOrderDocument) {
  const scope = tenant(order);
  const [account, deal, project] = await Promise.all([
    Customer.findOne({ _id: order.accountId, ...scope }).select('ownerId email').lean(),
    Deal.findOne({ _id: order.dealId, ...scope, accountId: order.accountId }).select('contactId').lean(),
    Project.exists({ _id: scope.projectId, organizationId: scope.organizationId, status: 'active' }),
  ]);
  return account && deal && project ? { account, deal } : null;
}

async function pollCarrier(now: Date, provider: CarrierLookup, permittedProjects: Types.ObjectId[]) {
  const order = await SampleOrder.findOneAndUpdate({
    projectId: { $in: permittedProjects }, trackingCheckAt: { $lte: now },
  }, {
    $set: { trackingCheckAt: new Date(+now + 30 * MINUTE) }, $inc: { __v: 1 },
  }, { sort: { trackingCheckAt: 1, _id: 1 }, new: true, timestamps: false });
  if (!order) return;
  await runWithTenant({ organizationId: String(order.organizationId), source: 'sample-carrier' }, async () => {
    const shipment = currentSampleVersion(order).shipment;
    if (!shipment || shipment.status === 'delivered') {
      order.trackingCheckAt = undefined;
      await order.save();
      return;
    }
    if (!await liveSample(order)) return;
    const receipt = await provider(shipment);
    if (receipt && applySampleTracking(order, receipt, now)) await order.save();
  });
}

const defaultBody = 'Could you confirm whether the sample is approved, or let us know what needs to be adjusted before production?';
async function reminderBody() {
  try {
    const provider = await resolveAgentProvider();
    if (!provider.isAvailable() || provider.name === 'mock') return defaultBody;
    const instructions = 'Write one short English sentence asking the buyer to approve a delivered sample or share adjustments. Return plain text only. Include no name, greeting, product details, numbers, links, dates, price, or production promise.';
    const result = await provider.createTurn({
      instructions, input: [{ role: 'user', content: 'Ask for sample feedback.' }],
      tools: [], context: { type: 'customer' }, userPrompt: 'Ask for sample feedback.',
      safetyIdentifier: 'sample-signoff-draft', outputFormat: { type: 'text' },
    });
    const text = result.text.trim();
    return text.length <= 240 && /^[a-z ,.'?]+\?$/i.test(text) && /sample/i.test(text) ? text : defaultBody;
  } catch {
    return defaultBody;
  }
}

async function saveReminderItem(order: SampleOrderDocument, now: Date) {
  const scope = tenant(order);
  return SampleOrder.db.transaction(async session => {
    const fresh = await SampleOrder.findOne({ _id: order._id, ...scope, __v: order.get('__v') }).session(session);
    if (!fresh) return null;
    const version = currentSampleVersion(fresh);
    if (version.confirmedAt || !version.shipment?.deliveredAt) return null;
    if (!version.reminderItemId) {
      const [item] = await CustomerWorkbenchItem.create([{
        ...scope, customerId: order.accountId, kind: 'internal_task', ownerRole: 'Sales', status: 'open',
        title: `催签样 · ${order.title} · v${version.number}`, dueAt: order.reminderDueAt,
        sourceAnalysisId: `sample:${order.id}:${version.number}`,
      }], { session });
      version.reminderItemId = item._id;
      version.reminderAt = now;
      await fresh.save({ session });
    }
    // Do not carry the committed transaction session into the draft save.
    fresh.$session(null);
    return fresh;
  });
}

async function prepareDraft(order: SampleOrderDocument, live: NonNullable<Awaited<ReturnType<typeof liveSample>>>) {
  const scope = tenant(order);
  const projectId = String(order.projectId);
  const version = currentSampleVersion(order);
  const requestKey = `sample_signoff_${order.id}_${version.number}`;
  const existing = await DevelopmentLetter.findOne({ ...scope, customerId: order.accountId, requestKey }).select('_id');
  if (existing) return existing._id;
  const owner = live.account.ownerId && await User.findOne({
    _id: live.account.ownerId, organizationId: scope.organizationId,
    status: { $ne: 'disabled' }, $or: [{ role: 'admin' }, { role: { $ne: 'viewer' }, projectIds: scope.projectId }],
  }).select('username displayName role').lean();
  if (!owner) return;
  const contact = live.deal.contactId && await Contact.findOne({
    ...scope, _id: live.deal.contactId, accountId: order.accountId,
  }).select('email').lean();
  const email = live.deal.contactId ? contact && contact.email : live.account.email;
  if (!email || !z.email().safeParse(email).success || await isEmailSuppressed(projectId, email)) return;

  const text = await reminderBody();
  if (!await SampleOrder.exists({ _id: order._id, ...scope, __v: order.get('__v') })) return;
  // Verify current ownership again in sendLetter before it creates the draft.
  const actor: AuthUser = {
    id: String(owner._id), organizationId: String(order.organizationId), projectId, role: 'user',
    username: owner.username, displayName: owner.displayName,
  };
  const { letter } = await sendLetter({
    customerId: String(order.accountId), recipientEmail: email, subject: 'Your sample approval',
    content: '<p>Hello,</p><p>' + text + '</p>', requestKey,
    saveAsDraft: true, markAsDeveloped: false, mailKind: 'inbound_reply',
  }, actor);
  return new Types.ObjectId(letter.id);
}

async function processReminder(now: Date) {
  const order = await SampleOrder.findOneAndUpdate({
    reminderDueAt: { $lte: now },
    $or: [{ reminderRetryAt: { $exists: false } }, { reminderRetryAt: { $lte: now } }],
  }, { $set: { reminderRetryAt: new Date(+now + 5 * MINUTE) }, $inc: { __v: 1 } },
  { sort: { reminderDueAt: 1, _id: 1 }, new: true, timestamps: false });
  if (!order) return;
  await runWithTenant({ organizationId: String(order.organizationId), source: 'sample-reminder' }, async () => {
    const live = await liveSample(order);
    if (!live) return;
    const active = await saveReminderItem(order, now);
    if (!active) return;
    currentSampleVersion(active).draftId = await prepareDraft(active, live);
    active.reminderDueAt = undefined;
    active.reminderRetryAt = undefined;
    await active.save();
  });
}

export async function runSampleOrderJobs(
  now = new Date(), carrier = lookup, permittedProjects = projectIds,
) {
  const operations = [processReminder(now)];
  if (carrier && permittedProjects.length) operations.push(pollCarrier(now, carrier, permittedProjects));
  const results = await Promise.allSettled(operations);
  if (results.some(result => result.status === 'rejected' && !(result.reason instanceof MongooseError.VersionError))) {
    logger.warn('样品跟踪或签样任务失败，待下轮重试');
  }
}
