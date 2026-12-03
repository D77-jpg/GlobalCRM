import { resolveMailEndpoint } from './mail-egress';
import { isDraining } from './runtime-state';
import { createHash, randomUUID } from 'node:crypto';
import { Types } from 'mongoose';
import path from 'node:path';
import { ImapFlow } from 'imapflow';
import { Pop3Client, type Pop3Connection, type Pop3Options } from './pop3-client';
import { simpleParser, type AddressObject } from 'mailparser';
import env from '../config/env';
import { MailMessage, MailSyncState } from '../models/MailMessage';
import { PersonalSentMessage } from '../models/PersonalSentMessage';
import { businessEmailDomain } from '../utils/business-email-domain';
import { Contact, Customer, DevelopmentLetter, Project, User } from '../models';
import { currentOrganizationId } from '../models/tenant-context';
import { Prospect } from '../models/Prospect';
import { attachmentAllowed, mailError, normalizeSubject, safeMailHtml } from './mail-security';
import { deleteObject, putObject } from './storage.service';
import { createLogger } from '../config/logger';
import { freshReplyText, htmlToPlainText } from '../utils/text';
import { getProjectMailConfig } from './project-mail-config.service';
import { getPersonalImapConfig, listPersonalImapConfigs, type PersonalImapConfig } from './mail-account.service';
import { suppressEmail } from './mail-compliance.service';
import { ingestAlibabaMailToChannel } from './alibaba-mail-ingest.service';
import { enqueueInboundSpecification } from './inbox-specification-queue';

const logger = createLogger('imap-sync');
const addresses = (value?: AddressObject | AddressObject[]) => (value ? (Array.isArray(value) ? value : [value]).flatMap(a => a.value.map(v => (v.address || '').trim().toLowerCase()).filter(Boolean)) : []);
async function resolveProjectId(projectId?: string): Promise<string> {
  if (projectId && /^[a-f\d]{24}$/i.test(projectId)) return projectId;
  const project = await Project.findOne({ status: 'active' }).sort({ isDefault: -1, createdAt: 1 }).select('_id');
  if (!project) throw new Error('NO_ACTIVE_PROJECT');
  return String(project._id);
}

/** 保留 V2.1 的同步状态 key 计算方式，避免升级后默认邮箱重复全量拉取。 */
export const mailboxKey = (projectId?: string) => createHash('sha256')
  .update(`${projectId || 'legacy'}|${env.IMAP_HOST}|${env.IMAP_USER}|${env.IMAP_MAILBOX}`)
  .digest('hex');

async function mailboxKeyForProject(projectId: string): Promise<string> {
  const config = await getProjectMailConfig(projectId);
  if (config.profileKey === 'genesis-bags') return mailboxKey();
  return createHash('sha256')
    .update(`${projectId}|${config.imap.host}|${config.imap.user}|${config.imap.mailbox}`)
    .digest('hex');
}

export async function findThread(customerId: unknown, subject: string, references: string[], sender: string, projectId?: string, mailAccountId?: string): Promise<string> {
  const scopedProjectId = await resolveProjectId(projectId);
  // Header references are only trusted WITHIN a matched customer. A forged
  // reference must never join two owners' mail or expose unknown messages.
  if (customerId) {
    const outgoing = await DevelopmentLetter.findOne({ projectId: scopedProjectId, customerId,
      ...(mailAccountId ? { mailAccountId } : {}), messageId: { $in: references } }).sort({ createdAt: -1 });
    if (outgoing) {
      const threadId = outgoing.threadId || String(outgoing._id);
      await DevelopmentLetter.updateOne({ _id: outgoing._id, projectId: scopedProjectId, threadId: { $exists: false } }, { $set: { threadId } });
      return threadId;
    }
  }
  const incoming = await MailMessage.findOne({ projectId: scopedProjectId, customerId: customerId || null, from: sender,
    ...(mailAccountId ? { mailAccountId } : {}), messageId: { $in: references } }).sort({ sentAt: -1 });
  if (incoming) return incoming.threadId;
  // Subject fallback is bounded to the same customer/sender and a 30-day window.
  if (normalizeSubject(subject) && /^(re|fw|fwd|回复|答复|转发)\s*[:：]/i.test(subject.trim())) {
    const recent = await MailMessage.findOne({ projectId: scopedProjectId, customerId: customerId || null, from: sender,
      ...(mailAccountId ? { mailAccountId } : {}),
      normalizedSubject: normalizeSubject(subject), sentAt: { $gte: new Date(Date.now() - 30 * 86400000) } }).sort({ sentAt: -1 });
    if (recent) return recent.threadId;
    if (customerId) {
      const outgoing = await DevelopmentLetter.find({ projectId: scopedProjectId, customerId, recipientEmail: sender,
        ...(mailAccountId ? { mailAccountId } : {}), status: { $in: ['sent', 'opened'] }, sentAt: { $gte: new Date(Date.now() - 30 * 86400000) } }).sort({ sentAt: -1 }).limit(100);
      const match = outgoing.find(m => normalizeSubject(m.subject) === normalizeSubject(subject));
      if (match) {
        const threadId = match.threadId || String(match._id);
        await DevelopmentLetter.updateOne({ _id: match._id, projectId: scopedProjectId }, { $set: { threadId } });
        return threadId;
      }
    }
  }
  return randomUUID();
}

/** Shared by real IMAP and MIME fixture tests. No credentials in this interface. */

/**
 * 给一封来信找归属：客户的邮箱精确匹配优先，其次线索池（邮箱精确 / 公司域名）。
 * 业务员只按自己名下的客户匹配，否则信关联到别人的客户后本人反而看不见。
 */
async function matchMailOwner(projectId: string, from: string, mailboxUserId?: string): Promise<{
  customerId: Types.ObjectId | null; prospectId: Types.ObjectId | null;
}> {
  const sender = from.trim().toLowerCase();
  if (!sender) return { customerId: null, prospectId: null };
  const admin = mailboxUserId ? await isMailboxOwnerAdmin(mailboxUserId) : false;
  const ownerScope = mailboxUserId && !admin ? { ownerId: new Types.ObjectId(mailboxUserId) } : {};
  const contactScope = await mailContactScope(projectId);
  const accountIds = contactScope ? await Contact.distinct('accountId', { ...contactScope, source: 'manual', email: sender }) : [];
  const customerHits = await Customer.find({
    projectId, ...contactScope, ...ownerScope,
    $or: [{ email: sender }, { 'alternateContacts.email': sender }, { _id: { $in: accountIds } }],
  }).limit(2).select('_id').lean();
  if (customerHits.length === 1) return { customerId: customerHits[0]._id as Types.ObjectId, prospectId: null };
  if (customerHits.length > 1) return { customerId: null, prospectId: null };
  const domain = businessEmailDomain(sender);
  const or: Record<string, unknown>[] = [{ emails: sender }];
  if (domain) or.push({ domain });
  const prospectHits = await Prospect.find({ projectId, ...ownerScope, $or: or }).limit(2)
    .select('_id customerId').lean();
  if (prospectHits.length !== 1) return { customerId: null, prospectId: null };
  const prospect = prospectHits[0] as { _id: Types.ObjectId; customerId?: Types.ObjectId };
  if (!prospect.customerId) return { customerId: null, prospectId: prospect._id };
  // 线索已经转成客户：挂到客户上，但业务员只能挂到自己名下的客户
  const owned = await Customer.findOne({
    _id: prospect.customerId, projectId, ...ownerScope,
  }).select('_id').lean();
  return { customerId: owned ? prospect.customerId : null, prospectId: prospect._id };
}

async function isMailboxOwnerAdmin(userId: string): Promise<boolean> {
  if (!Types.ObjectId.isValid(userId)) return false;
  const owner = await User.findById(userId).select('role').lean();
  return (owner as { role?: string } | null)?.role === 'admin';
}

async function mailContactScope(projectId: string) {
  const organizationId = currentOrganizationId();
  if (organizationId) return { projectId, organizationId };
  const project = await Project.findById(projectId).select('organizationId').lean();
  return project?.organizationId ? { projectId, organizationId: project.organizationId } : null;
}

/**
 * 把「未关联客户」的历史邮件按发件人邮箱批量补上客户关联（消除逐条 N+1 查写）。
 * 主邮箱和备用联系人均参与精确匹配，多个可见客户命中时留给人工。
 */
export async function relinkMailCustomers(input: { projectId: string; limit?: number }): Promise<{
  scanned: number; linked: number; prospects: number; unmatched: number;
}> {
  const limit = Math.min(Math.max(input.limit ?? 5000, 1), 20000);
  const rows = await MailMessage.find({ projectId: input.projectId, deleted: { $ne: true }, customerId: null })
    .select('_id from mailboxUserId').limit(limit).lean() as { _id: Types.ObjectId; from?: string; mailboxUserId?: Types.ObjectId }[];
  if (!rows.length) return { scanned: 0, linked: 0, prospects: 0, unmatched: 0 };

  const ownerIds = [...new Set(rows.map((r) => (r.mailboxUserId ? String(r.mailboxUserId) : '')).filter(Boolean))];
  const owners = ownerIds.length ? await User.find({ _id: { $in: ownerIds } }).select('_id role').lean() : [];
  const adminSet = new Set(owners.filter((u) => u.role === 'admin').map((u) => String(u._id)));

  const uniqueEmails = [...new Set(rows.map((r) => String(r.from || '').trim().toLowerCase()).filter(Boolean))];
  const contactScope = await mailContactScope(input.projectId);
  const contacts = uniqueEmails.length && contactScope
    ? await Contact.find({ ...contactScope, source: 'manual', email: { $in: uniqueEmails } }).select('accountId email').lean()
    : [];
  const emailsByAccount = new Map<string, string[]>();
  for (const contact of contacts) {
    if (!contact.email) continue;
    const key = String(contact.accountId);
    const emails = emailsByAccount.get(key) ?? [];
    emails.push(contact.email);
    emailsByAccount.set(key, emails);
  }
  const [customers, prospectsList] = await Promise.all([
    uniqueEmails.length
      ? Customer.find({ projectId: input.projectId, ...contactScope, $or: [
        { email: { $in: uniqueEmails } }, { 'alternateContacts.email': { $in: uniqueEmails } },
        { _id: { $in: [...emailsByAccount.keys()] } },
      ] }).select('_id email ownerId alternateContacts.email').lean()
      : [],
    uniqueEmails.length
      ? Prospect.find({ projectId: input.projectId, emails: { $in: uniqueEmails } }).select('_id emails customerId ownerId').lean()
      : [],
  ]);

  const customersByEmail = new Map<string, { _id: Types.ObjectId; ownerId?: Types.ObjectId }[]>();
  for (const c of customers) {
    const emails = new Set([c.email, ...(c.alternateContacts ?? []).map(contact => contact.email), ...(emailsByAccount.get(String(c._id)) ?? [])]
      .map(email => String(email ?? '').trim().toLowerCase()).filter(Boolean));
    for (const email of emails) {
      const list = customersByEmail.get(email) ?? [];
      list.push({ _id: c._id, ownerId: c.ownerId });
      customersByEmail.set(email, list);
    }
  }
  const prospectsByEmail = new Map<string, { _id: Types.ObjectId; customerId?: Types.ObjectId; ownerId?: Types.ObjectId }[]>();
  for (const p of prospectsList) {
    for (const rawEmail of p.emails ?? []) {
      const email = String(rawEmail).toLowerCase();
      const list = prospectsByEmail.get(email) ?? [];
      list.push({ _id: p._id, customerId: p.customerId, ownerId: p.ownerId });
      prospectsByEmail.set(email, list);
    }
  }

  let linked = 0;
  let prospects = 0;
  let unmatched = 0;
  const bulkOps: Array<{ updateOne: { filter: Record<string, unknown>; update: Record<string, unknown> } }> = [];
  const prospectCustomerIds = prospectsList.flatMap(prospect => prospect.customerId ? [prospect.customerId] : []);
  const prospectCustomers = await Customer.find({ projectId: input.projectId, _id: { $in: prospectCustomerIds } })
    .select('_id ownerId').lean();
  const prospectOwners = new Map(prospectCustomers.map(customer => [String(customer._id), String(customer.ownerId ?? '')]));

  for (const row of rows) {
    const email = String(row.from || '').trim().toLowerCase();
    if (!email) { unmatched += 1; continue; }
    const mUserId = row.mailboxUserId ? String(row.mailboxUserId) : undefined;
    const restricted = Boolean(mUserId && !adminSet.has(mUserId));

    const matchedCustomers = (customersByEmail.get(email) ?? []).filter((c) => !restricted || String(c.ownerId ?? '') === mUserId);
    let customerId: Types.ObjectId | null = null;
    let prospectId: Types.ObjectId | null = null;

    if (matchedCustomers.length === 1) {
      customerId = matchedCustomers[0]._id;
    } else if (matchedCustomers.length === 0) {
      const matchedProspects = (prospectsByEmail.get(email) ?? []).filter((p) => !restricted || String(p.ownerId ?? '') === mUserId);
      if (matchedProspects.length === 1) {
        prospectId = matchedProspects[0]._id;
        const converted = matchedProspects[0].customerId;
        const owner = converted ? prospectOwners.get(String(converted)) : undefined;
        if (converted && owner !== undefined && (!restricted || owner === mUserId)) customerId = converted;
      }
    }

    if (!customerId && !prospectId) { unmatched += 1; continue; }
    bulkOps.push({
      updateOne: {
        filter: { _id: row._id, projectId: input.projectId, customerId: null, deleted: { $ne: true }, mailboxUserId: row.mailboxUserId ?? null },
        update: { $set: { customerId, prospectId } },
      },
    });
    if (customerId) linked += 1;
    else prospects += 1;
  }

  for (let i = 0; i < bulkOps.length; i += 500) {
    await MailMessage.bulkWrite(bulkOps.slice(i, i + 500) as never, { ordered: false });
  }
  return { scanned: rows.length, linked, prospects, unmatched };
}

function headerText(value: unknown): string {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value.map((item) => String(item)).join(', ');
  if (value && typeof value === 'object' && 'value' in value) return String((value as { value?: unknown }).value ?? '');
  return '';
}

/** Extract recipients from a DSN/ARF report, if the provider supplied one. */
function failedRecipients(headers: Map<string, unknown>, text: string): string[] {
  const header = headerText(headers.get('x-failed-recipients') || headers.get('original-rcpt-to'));
  let source = header;
  if (!source) {
    // DSN bodies put the failed address on Final-Recipient / Original-Recipient.
    // Scanning the entire body would wrongly catch the sender's own signature.
    source = text.split(/\r?\n/)
      .filter((line) => /^(?:final|original)-recipient\s*:/i.test(line))
      .join('\n');
  }
  return [...new Set((source.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi) ?? []).map((email) => email.toLowerCase()))].slice(0, 20);
}

function inboundCompliance(input: {
  from: string;
  subject: string;
  text: string;
  headers: Map<string, unknown>;
}): { reason: 'hard_bounce' | 'unsubscribe' | 'complaint'; recipients: string[] } | undefined {
  const subject = input.subject.toLowerCase();
  const body = input.text.toLowerCase();
  const bounce = /mailer-daemon|postmaster|mail delivery (?:failed|subsystem)/i.test(input.from)
    || /undeliverable|delivery status notification|mail delivery failed|returned mail|退信|无法投递|投递失败/i.test(`${subject}\n${body}`);
  if (bounce) {
    const recipients = failedRecipients(input.headers, input.text);
    return recipients.length ? { reason: 'hard_bounce', recipients } : undefined;
  }
  if (/unsubscribe|remove me|stop emailing|do not contact|opt[ -]?out|退订|取消订阅|不要再发|停止联系/i.test(`${subject}\n${body}`) && input.from) {
    return { reason: 'unsubscribe', recipients: [input.from] };
  }
  if (/feedback-report|abuse report|complaint/i.test(`${subject}\n${body}`)) {
    // ARF complaints are sent by the provider, not by the customer. Prefer the
    // reported recipient headers; only fall back to From for direct complaints.
    const reported = failedRecipients(input.headers, input.text);
    const recipients = reported.length ? reported : (input.from ? [input.from] : []);
    return recipients.length ? { reason: 'complaint', recipients } : undefined;
  }
}

async function finishInboundCompliance(doc: InstanceType<typeof MailMessage>): Promise<InstanceType<typeof MailMessage>> {
  const work = doc.pendingCompliance;
  if (!work) return doc;
  const reason = work.reason as 'hard_bounce' | 'unsubscribe' | 'complaint';
  for (const email of work.recipients) {
    await suppressEmail({ projectId: String(doc.projectId), email, reason, source: 'inbound', global: true });
    if (reason === 'hard_bounce') {
      // Backfill hardBouncedAt on the most recent sent letter to this recipient so analytics stay consistent.
      await DevelopmentLetter.findOneAndUpdate(
        {
          projectId: doc.projectId,
          recipientEmail: email.toLowerCase(),
          status: { $in: ['sent', 'opened'] },
          hardBouncedAt: { $exists: false },
          sentAt: { $gte: new Date((doc.sentAt?.getTime() ?? Date.now()) - 14 * 86_400_000) },
        },
        { $set: { hardBouncedAt: doc.sentAt ?? new Date() } },
        { sort: { sentAt: -1 } },
      ).catch(() => undefined);
    }
  }
  await MailMessage.updateOne({ _id: doc._id, projectId: doc.projectId }, { $unset: { pendingCompliance: 1 } });
  doc.pendingCompliance = undefined;
  return doc;
}

export async function importMail(source: Buffer, account?: string, projectId?: string, mailbox?: {
  mailAccountId: string; userId: string; address: string;
}) {
  const scopedProjectId = await resolveProjectId(projectId);
  const accountKey = account ?? await mailboxKeyForProject(scopedProjectId);
  if (source.length > env.IMAP_MAX_MESSAGE_SIZE) throw new Error('MAIL_TOO_LARGE');
  const parsed = await simpleParser(source, { skipImageLinks: true, skipTextToHtml: true, maxHtmlLengthToParse: env.IMAP_MAX_MESSAGE_SIZE });
  const from = addresses(parsed.from)[0] || '';
  if (!from) throw new Error('MAIL_MISSING_SENDER');
  const messageId = parsed.messageId?.trim().slice(0, 998);
  const dedupKey = createHash('sha256').update(`${accountKey}|${messageId || createHash('sha256').update(source).digest('hex')}`).digest('hex');
  const findExisting = () => MailMessage.findOne({ projectId: scopedProjectId, dedupKey }).select('+pendingCompliance');
  const exists = await findExisting();
  if (exists) return finishInboundCompliance(exists);
  const pendingCompliance = inboundCompliance({
    from, subject: parsed.subject || '', text: freshReplyText(parsed.text, parsed.html || ''),
    headers: parsed.headers as unknown as Map<string, unknown>,
  });
  const { customerId, prospectId } = await matchMailOwner(scopedProjectId, from, mailbox?.userId);
  const references = (Array.isArray(parsed.references) ? parsed.references : parsed.references ? [parsed.references] : []).slice(-50);
  const threadId = await findThread(customerId, parsed.subject || '', [...references, parsed.inReplyTo || ''], from, scopedProjectId, mailbox?.mailAccountId);
  const savedKeys: string[] = [];
  const attachments: { name: string; mimeType: string; size: number; filename?: string; blocked?: string }[] = [];
  let doc: InstanceType<typeof MailMessage>;
  try {
    for (const att of parsed.attachments) {
      const name = path.basename((att.filename || 'attachment').replace(/\\/g, '/')).replace(/[\x00-\x1f]/g, '').slice(0, 200) || 'attachment';
      const meta = { name, mimeType: att.contentType, size: att.size };
      if (attachments.length >= 20 || !attachmentAllowed(name, att.contentType, att.content, env.MAX_ATTACHMENT_SIZE)) {
        attachments.push({ ...meta, blocked: '附件类型、大小或数量超限，未保存文件' });
        continue;
      }
      const filename = `${randomUUID()}${path.extname(name).toLowerCase()}`;
      const storageKey = `mail/${scopedProjectId}/${filename}`;
      await putObject(storageKey, att.content, att.contentType);
      savedKeys.push(storageKey);
      attachments.push({ ...meta, filename });
    }
    const sentAt = parsed.date && Number.isFinite(parsed.date.getTime()) ? parsed.date : new Date();
    doc = await MailMessage.create({
    prospectId, visibility: mailbox ? 'private' : 'project_shared', projectId: scopedProjectId, dedupKey, customerId, threadId, messageId, inReplyTo: parsed.inReplyTo,
      ...(mailbox ? { mailAccountId: mailbox.mailAccountId, mailboxUserId: mailbox.userId, mailboxAddress: mailbox.address } : {}),
      references, subject: (parsed.subject || '').slice(0, 998), normalizedSubject: normalizeSubject(parsed.subject || ''),
      from, fromName: parsed.from?.value[0]?.name, to: addresses(parsed.to), cc: addresses(parsed.cc),
      html: safeMailHtml(parsed.html || ''), text: parsed.text || htmlToPlainText(safeMailHtml(parsed.html || '')), sentAt, attachments, pendingCompliance });
  } catch (error) {
    await Promise.all(savedKeys.map(k => deleteObject(k).catch(() => undefined)));
    const existing = (error as { code?: number }).code === 11000 ? await findExisting() : null;
    if (!existing) throw error;
    doc = existing;
  }
  const completed = await finishInboundCompliance(doc);
  await ingestAlibabaMailToChannel(completed).catch(() => undefined);
  if (completed.customerId && !pendingCompliance) {
    try {
      const scope = await mailContactScope(scopedProjectId);
      if (scope) {
        const owner = mailbox?.userId ?? (await Customer.findOne({ _id: completed.customerId, ...scope }).select('ownerId'))?.ownerId;
        if (owner) await enqueueInboundSpecification(scope.organizationId, scopedProjectId, 'mail', completed._id, owner);
      }
    } catch { logger.warn('来信规格任务登记失败，可在邮件详情重试'); }
  }
  return completed;
}

async function importSentMail(source: Buffer, projectId: string, mailbox: NonNullable<MailboxSyncConfig['personal']>) {
  if (source.length > env.IMAP_MAX_MESSAGE_SIZE) throw new Error('MAIL_TOO_LARGE');
  const mail = await simpleParser(source, { skipImageLinks: true, skipTextToHtml: true, maxHtmlLengthToParse: env.IMAP_MAX_MESSAGE_SIZE });
  const messageId = mail.messageId?.trim().slice(0, 998);
  const scope = { projectId, mailAccountId: mailbox.mailAccountId };
  if (messageId && await DevelopmentLetter.exists({ ...scope, messageId })) return;
  const key = messageId || createHash('sha256').update(source).digest('hex');
  const filter = { ...scope, dedupKey: createHash('sha256').update(key).digest('hex') };
  if (await PersonalSentMessage.exists(filter)) return;
  const to = [...new Set(addresses(mail.to))];
  const customerId = (to.length === 1 ? await matchMailOwner(projectId, to[0], mailbox.userId) : null)?.customerId ?? null;
  const references = (Array.isArray(mail.references) ? mail.references : mail.references ? [mail.references] : []).slice(-50);
  const subject = (mail.subject || '').slice(0, 998);
  const threadId = customerId
    ? await findThread(customerId, subject, [...references, mail.inReplyTo || ''], to[0], projectId, mailbox.mailAccountId)
    : randomUUID();
  const html = safeMailHtml(mail.html || '');
  try {
    await PersonalSentMessage.updateOne(filter, { $setOnInsert: {
      ...filter, mailboxUserId: mailbox.userId, customerId, threadId, messageId, inReplyTo: mail.inReplyTo,
      subject, from: addresses(mail.from)[0] || mailbox.address, to, cc: [...new Set(addresses(mail.cc))],
      bcc: [...new Set(addresses(mail.bcc))], html, text: mail.text || htmlToPlainText(html),
      sentAt: mail.date && Number.isFinite(mail.date.getTime()) ? mail.date : new Date(),
      attachments: mail.attachments.slice(0, 20).map(part => ({
        name: path.basename((part.filename || 'attachment').replace(/\\/g, '/')).slice(0, 180),
        mimeType: part.contentType, size: part.size,
      })),
    } }, { upsert: true, runValidators: true });
  } catch (error) {
    if ((error as { code?: number }).code !== 11000 || !await PersonalSentMessage.exists(filter)) throw error;
  }
}

const syncing = new Set<string>();
const defaultImapClient: ClientFactory = options => new ImapFlow(options);

type ClientFactory = (options: ConstructorParameters<typeof ImapFlow>[0]) => ImapFlow;

interface MailboxSyncConfig {
  syncId: string;
  key: string;
  projectId: string;
  host?: string;
  port: number;
  secure: boolean;
  username?: string;
  password?: string;
  mailbox: string;
  personal?: { mailAccountId: string; userId: string; address: string };
  sent?: boolean;
}

export const personalMailboxKey = (config: Pick<PersonalImapConfig, 'projectId' | 'accountId' | 'username' | 'mailbox'> & { protocol?: 'imap' | 'pop3'; host?: string; port?: number }) => createHash('sha256')
  .update(config.protocol === 'pop3'
    ? `${config.projectId}|${config.accountId}|${config.username}|pop3|${config.host}|${config.port}`
    : `${config.projectId}|${config.accountId}|${config.username}|${config.mailbox}`)
  .digest('hex');

async function syncMailbox(config: MailboxSyncConfig, makeClient: ClientFactory): Promise<void> {
  if (syncing.has(config.syncId)) return;
  syncing.add(config.syncId);
  const { projectId } = config;
  let key = config.key;
  let folder = config.mailbox;
  const token = randomUUID();
  let client: ImapFlow | undefined;
  let renew: NodeJS.Timeout | undefined;
  let leaseLost = false;
  try {
    const openClient = async (host: string, user: string, pass: string) => {
      const endpoint = config.personal && makeClient === defaultImapClient
        ? await resolveMailEndpoint('imap', host, config.port) : { host };
      return makeClient({ ...endpoint, port: config.port, secure: config.secure,
      doSTARTTLS: config.secure ? undefined : true, auth: { user, pass },
      logger: false, connectionTimeout: 15000, greetingTimeout: 15000, socketTimeout: 45000, disableAutoIdle: true });
    };
    if (config.sent) {
      if (!config.personal || !config.host || !config.username || !config.password) return;
      client = await openClient(config.host, config.username, config.password);
      client.on('error', () => { logger.warn('IMAP 已发送文件夹连接错误，下轮继续同步'); });
      await client.connect();
      const candidates = (await client.list()).filter(box => box.specialUse === '\\Sent');
      if (candidates.length !== 1 || candidates[0].path === config.mailbox) return;
      folder = candidates[0].path;
      key = createHash('sha256').update(JSON.stringify(['sent', config.key, folder])).digest('hex');
    }
    await MailSyncState.updateOne({ _id: key }, { $setOnInsert: { projectId, lastUid: 0 } }, { upsert: true });
    const state = await MailSyncState.findOneAndUpdate({ _id: key, $or: [{ leaseUntil: { $lt: new Date() } }, { leaseUntil: null }] },
      { $set: { leaseOwner: token, leaseUntil: new Date(Date.now() + 120000) } }, { new: true });
    if (!state) return;
    if (!config.host || !config.username || !config.password) {
      await MailSyncState.updateOne({ _id: key, leaseOwner: token }, { $set: { lastError: 'IMAP 配置不完整，请填写服务器、账号和密码' } });
      return;
    }
    if (!client) {
      client = await openClient(config.host, config.username, config.password);
      client.on('error', () => { logger.warn('IMAP 连接错误，下轮继续同步'); });
    }
    renew = setInterval(() => {
      void MailSyncState.updateOne({ _id: key, leaseOwner: token }, { $set: { leaseUntil: new Date(Date.now() + 120000) } })
        .then(r => { if (!r.matchedCount) { leaseLost = true; client?.close(); } })
        .catch(() => { leaseLost = true; client?.close(); });
    }, 30000);
    if (!config.sent) await client.connect();
    const lock = await client.getMailboxLock(folder, { readOnly: true });
    try {
      if (!client.mailbox) throw new Error('NO_MAILBOX');
      const validity = String(client.mailbox.uidValidity);
      const lastUid = state.uidValidity === validity ? state.lastUid : 0;
      const oldFailed = state.uidValidity === validity ? state.failedUids : [];
      const high = client.mailbox.uidNext - 1;
      const newUids = high > lastUid ? await client.search({ uid: `${lastUid + 1}:${high}` }, { uid: true }) : [];
      // Reserve space for new mail: poison messages cannot starve the inbox.
      const uids = [...new Set([...oldFailed.slice(0, 20), ...(newUids || []).slice(0, 80)])].sort((a, b) => a - b);
      const failed = new Set(oldFailed);
      let cursor = lastUid;
      for (const uid of uids) {
        if (leaseLost || isDraining()) break;
        try {
          const meta = await client.fetchOne(uid, { size: true }, { uid: true });
          if (meta && (meta.size ?? Infinity) <= env.IMAP_MAX_MESSAGE_SIZE) {
            const data = await client.fetchOne(uid, { source: { start: 0, maxLength: env.IMAP_MAX_MESSAGE_SIZE + 1 } }, { uid: true });
            if (leaseLost) break;
            if (data && data.source) {
              if (config.sent && config.personal) await importSentMail(data.source, projectId, config.personal);
              else await importMail(data.source, key, projectId, config.personal);
            }
          } else if (meta) {
            await MailSyncState.updateOne({ _id: key, leaseOwner: token }, { $inc: { skipped: 1 } });
          }
          failed.delete(uid);
        } catch {
          failed.delete(uid);
          failed.add(uid);
          logger.warn(`IMAP 单封邮件同步失败 UID=${uid}，其余邮件继续`);
        }
        cursor = Math.max(cursor, uid);
        await MailSyncState.updateOne({ _id: key, leaseOwner: token }, { $set: { uidValidity: validity, lastUid: cursor, failedUids: [...failed].slice(-500) } });
      }
      await MailSyncState.updateOne({ _id: key, leaseOwner: token }, { $set: { lastSyncAt: new Date(), lastError: failed.size ? `${failed.size} 封邮件待重试` : '' } });
    } finally { lock.release(); }
  } catch (error) {
    logger.warn(mailError(error, 'IMAP'));
    await MailSyncState.updateOne({ _id: key, leaseOwner: token }, { $set: { lastError: mailError(error, 'IMAP') } }).catch(() => undefined);
  } finally {
    if (renew) clearInterval(renew);
    client?.close();
    await MailSyncState.updateOne({ _id: key, leaseOwner: token }, { $unset: { leaseOwner: 1, leaseUntil: 1 } }).catch(() => undefined);
    syncing.delete(config.syncId);
  }
}

async function syncProject(projectId: string, makeClient: ClientFactory): Promise<void> {
  const project = await getProjectMailConfig(projectId);
  if (!project.imap.enabled) return;
  await syncMailbox({
    syncId: `project:${projectId}`,
    key: await mailboxKeyForProject(projectId),
    projectId,
    host: project.imap.host,
    port: project.imap.port,
    secure: project.imap.secure,
    username: project.imap.user,
    password: project.imap.password,
    mailbox: project.imap.mailbox,
  }, makeClient);
}

export type Pop3ClientFactory = (options: Pop3Options) => Pop3Connection;

const defaultPop3Client: Pop3ClientFactory = options => new Pop3Client(options);

export async function syncPopMailbox(config: PersonalImapConfig, makeClient = defaultPop3Client): Promise<void> {
  const syncId = `account:${config.accountId}`;
  if (syncing.has(syncId)) return;
  syncing.add(syncId);
  const key = personalMailboxKey(config);
  const token = randomUUID();
  let client: Pop3Connection | undefined;
  let renew: NodeJS.Timeout | undefined;
  let leaseLost = false;
  try {
    await MailSyncState.updateOne({ _id: key }, { $setOnInsert: { projectId: config.projectId } }, { upsert: true });
    const state = await MailSyncState.findOneAndUpdate({ _id: key, $or: [{ leaseUntil: { $lt: new Date() } }, { leaseUntil: null }] },
      { $set: { leaseOwner: token, leaseUntil: new Date(Date.now() + 120000) } }, { new: true });
    if (!state) return;
    const endpoint = makeClient === defaultPop3Client
      ? await resolveMailEndpoint('pop3', config.host, config.port) : { host: config.host };
    client = makeClient({ ...endpoint, port: config.port, secure: config.secure,
      username: config.username, password: config.password, maxMessageSize: env.IMAP_MAX_MESSAGE_SIZE });
    renew = setInterval(() => {
      void MailSyncState.updateOne({ _id: key, leaseOwner: token }, { $set: { leaseUntil: new Date(Date.now() + 120000) } })
        .then(r => { if (!r.matchedCount) { leaseLost = true; client?.close(); } })
        .catch(() => { leaseLost = true; client?.close(); });
    }, 30000);
    await client.connect();
    const messages = await client.list();
    const uidHash = (uid: string) => createHash('sha256').update(uid).digest('hex');
    const current = new Set(messages.map(message => uidHash(message.uid)));
    // Retain receipts only for UIDLs still on this server; credentials and content are never stored here.
    const seen = new Set((state.popSeenUids || []).filter(uid => current.has(uid)));
    const pending = messages.filter(message => !seen.has(uidHash(message.uid)));
    const failed = new Set((state.popFailedUids || []).filter(uid => current.has(uid)));
    const candidates = [...pending.filter(message => !failed.has(uidHash(message.uid))).reverse().slice(0, 80),
      ...pending.filter(message => failed.has(uidHash(message.uid))).slice(0, 20)];
    for (const message of candidates) {
      if (leaseLost || isDraining()) break;
      try {
        if (message.size > env.IMAP_MAX_MESSAGE_SIZE) {
          await MailSyncState.updateOne({ _id: key, leaseOwner: token }, { $inc: { skipped: 1 } });
        } else {
          const source = await client.retrieve(message.number);
          if (leaseLost) break;
          await importMail(source, key, config.projectId,
            { mailAccountId: config.accountId, userId: config.userId, address: config.mailboxAddress });
        }
        seen.add(uidHash(message.uid));
        failed.delete(uidHash(message.uid));
        await MailSyncState.updateOne({ _id: key, leaseOwner: token }, { $addToSet: { popSeenUids: uidHash(message.uid) } });
      } catch {
        failed.add(uidHash(message.uid));
        logger.warn('POP3 单封邮件同步失败，保留服务器邮件并在下轮重试');
      }
    }
    if (!leaseLost) await MailSyncState.updateOne({ _id: key, leaseOwner: token }, { $set: {
      popSeenUids: [...seen].slice(-10000), popFailedUids: [...failed].slice(-500), popFailedCount: failed.size, lastSyncAt: new Date(),
      lastError: failed.size ? `${failed.size} 封邮件待重试` : '',
    } });
  } catch (error) {
    logger.warn(mailError(error, 'POP3'));
    await MailSyncState.updateOne({ _id: key, leaseOwner: token }, { $set: { lastError: mailError(error, 'POP3') } }).catch(() => undefined);
  } finally {
    if (renew) clearInterval(renew);
    await client?.quit().catch(() => undefined);
    client?.close();
    await MailSyncState.updateOne({ _id: key, leaseOwner: token }, { $unset: { leaseOwner: 1, leaseUntil: 1 } }).catch(() => undefined);
    syncing.delete(syncId);
  }
}

async function syncPersonal(config: PersonalImapConfig, makeClient: ClientFactory): Promise<void> {
  if (config.protocol === 'pop3') { await syncPopMailbox(config); return; }
  const settings = {
    syncId: `account:${config.accountId}`,
    key: personalMailboxKey(config),
    projectId: config.projectId,
    host: config.host,
    port: config.port,
    secure: config.secure,
    username: config.username,
    password: config.password,
    mailbox: config.mailbox,
    personal: { mailAccountId: config.accountId, userId: config.userId, address: config.mailboxAddress },
  };
  await syncMailbox(settings, makeClient);
  if (!isDraining()) await syncMailbox({ ...settings, syncId: `${settings.syncId}:sent`, sent: true }, makeClient);
}

export async function syncPersonalInbox(projectId: string, userId: string, clientFactory?: ClientFactory, popFactory?: Pop3ClientFactory): Promise<boolean> {
  const config = await getPersonalImapConfig(projectId, userId);
  if (!config) return false;
  if (config.protocol === 'pop3') await syncPopMailbox(config, popFactory);
  else await syncPersonal(config, clientFactory ?? defaultImapClient);
  return true;
}

/** 无 projectId 时同步所有启用项目；传入 projectId 时只同步当前空间。 */
export async function syncInbox(projectIdOrClient?: string | ClientFactory, clientFactory?: ClientFactory): Promise<void> {
  const makeClient = typeof projectIdOrClient === 'function' ? projectIdOrClient : clientFactory ?? defaultImapClient;
  const requestedId = typeof projectIdOrClient === 'string' ? projectIdOrClient : undefined;
  const pending = await MailMessage.find({ pendingCompliance: { $exists: true }, ...(requestedId ? { projectId: requestedId } : {}) })
    .sort({ _id: 1 }).limit(50).select('projectId +pendingCompliance');
  for (const message of pending) {
    if (isDraining()) return;
    try { await finishInboundCompliance(message); }
    catch { logger.warn('来信合规处理尚未完成，下轮重试'); }
  }
  if (requestedId) {
    const projectId = await resolveProjectId(requestedId);
    await syncProject(projectId, makeClient);
    for (const account of await listPersonalImapConfigs(projectId)) await syncPersonal(account, makeClient);
    return;
  }
  const projects = await Project.find({ status: 'active' }).select('_id');
  for (const project of projects) {
    if (isDraining()) return;
    await syncProject(String(project._id), makeClient);
  }
  for (const account of await listPersonalImapConfigs()) {
    if (isDraining()) return;
    await syncPersonal(account, makeClient);
  }
}
