import { createHash } from 'node:crypto';
import { Types } from 'mongoose';
import type { IContact } from '../models/Contact';
import type { ICustomer } from '../models/Customer';

export type LegacyContactAccount = Pick<ICustomer, 'name' | 'email' | 'phone' | 'whatsapp' | 'title' | 'alternateContacts'> & {
  _id: Types.ObjectId;
  organizationId: Types.ObjectId;
  projectId: Types.ObjectId;
};

export function accountContactScope(account: Pick<LegacyContactAccount, '_id' | 'organizationId' | 'projectId'>) {
  return { accountId: account._id, organizationId: account.organizationId, projectId: account.projectId };
}

function hash(value: string) {
  return createHash('sha256').update(value).digest('hex');
}

/** The compatibility view reads legacy fields live while preserving stable provenance for linked contacts. */
export function legacyAccountContacts(account: LegacyContactAccount): (IContact & { _id: Types.ObjectId })[] {
  const scope = accountContactScope(account);
  function snapshot(source: 'legacy_primary' | 'legacy_alternate', identity: string, fields: Partial<IContact>) {
    const sourceKey = source + ':' + hash(identity);
    const id = hash(String(account._id) + ':' + sourceKey).slice(0, 24);
    return { ...fields, ...scope, source, sourceKey, _id: new Types.ObjectId(id) };
  }

  const primaryEmail = account.email?.trim().toLowerCase();
  const contacts = [snapshot('legacy_primary', primaryEmail || account.phone || account.whatsapp || account.name || '', {
    name: account.name,
    email: primaryEmail,
    phone: account.phone,
    whatsapp: account.whatsapp,
    title: account.title,
  })];
  const occurrences = new Map<string, number>();
  for (const alternate of account.alternateContacts ?? []) {
    const email = alternate.email?.trim().toLowerCase();
    if (!email) continue;
    const identity = String((alternate as { _id?: Types.ObjectId })._id ?? '') + ':' + email;
    const occurrence = occurrences.get(identity) ?? 0;
    occurrences.set(identity, occurrence + 1);
    contacts.push(snapshot('legacy_alternate', identity + ':' + occurrence, {
      name: alternate.name,
      email,
      title: alternate.title,
      role: alternate.roleCategory,
      discoverySource: alternate.source,
      discoveredAt: alternate.discoveredAt,
      confidence: alternate.confidence,
    }));
  }
  return contacts;
}
