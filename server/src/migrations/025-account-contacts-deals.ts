import { type Connection, type Types } from 'mongoose';
import { Contact, Customer, Deal, Project, Quotation } from '../models';
import { AccountMigrationReview, type AccountReviewReason } from '../models/AccountMigrationReview';
import { legacyAccountContacts, type LegacyContactAccount } from '../utils/account-contacts';
import { businessEmailDomain } from '../utils/business-email-domain';
import type { Migration } from './types';

type HistoricalAccount = LegacyContactAccount & {
  website?: string; status?: string; ownerId?: Types.ObjectId; archivedAt?: Date;
};
type HistoricalQuotation = {
  _id: Types.ObjectId; customerId: Types.ObjectId; organizationId?: Types.ObjectId;
  dealId?: Types.ObjectId; createdBy?: Types.ObjectId; status?: string; title?: string;
};

function accountDomains(account: HistoricalAccount): Set<string> {
  const domains = new Set<string>();
  const domain = businessEmailDomain(account.email);
  if (domain) domains.add(domain);
  if (account.website) {
    try {
      const website = new URL(account.website.includes('://') ? account.website : 'https://' + account.website);
      if (website.protocol === 'https:' || website.protocol === 'http:') {
        domains.add(website.hostname.replace(/^www\./, '').replace(/\.$/, ''));
      }
    } catch {
      // Keep malformed legacy website strings in the original account.
    }
  }
  return domains;
}

function isActiveNegotiation(account: HistoricalAccount): boolean {
  return !account.archivedAt && (account.status === 'quoting' || account.status === 'negotiating');
}

async function backfillHistoricalDeals(
  connection: Connection,
  scope: { organizationId: Types.ObjectId; projectId: Types.ObjectId },
  accounts: HistoricalAccount[],
  domainCounts: Map<string, number>,
) {
  const quotes = connection.model(Quotation.modelName).collection;
  const deals = connection.model(Deal.modelName).collection;
  const reviews = connection.model(AccountMigrationReview.modelName).collection;
  const active = accounts.filter(isActiveNegotiation);
  await connection.transaction(async session => {
    // A quote with a mismatched or missing organization is evidence for manual review.
    const candidates = active.length ? await quotes.find<HistoricalQuotation>({
      projectId: scope.projectId, customerId: { $in: active.map(account => account._id) },
    }, { session, projection: { customerId: 1, organizationId: 1, dealId: 1, createdBy: 1, status: 1, title: 1 } }).toArray() : [];
    const byAccount = new Map<string, HistoricalQuotation[]>();
    for (const quote of candidates) {
      const key = String(quote.customerId);
      const group = byAccount.get(key) ?? [];
      group.push(quote);
      byAccount.set(key, group);
    }

    for (const account of accounts) {
      if (account.archivedAt) continue;
      const reasons: AccountReviewReason[] = [];
      if ([...accountDomains(account)].some(domain => (domainCounts.get(domain) ?? 0) > 1)) reasons.push('shared_domain');
      const ongoing = isActiveNegotiation(account);
      const related = byAccount.get(String(account._id)) ?? [];
      const quote = related.length === 1 ? related[0] : undefined;
      if (ongoing) {
        if (!account.ownerId || related.some(row => !row.createdBy || String(row.createdBy) !== String(account.ownerId))) {
          reasons.push('unclear_owner');
        }
        if (!quote || String(quote.organizationId) !== String(scope.organizationId) ||
            !quote.title?.trim() || !['sent', 'negotiating'].includes(quote.status ?? '')) {
          reasons.push('unclear_quotation');
        }
      }

      const accountScope = { ...scope, accountId: account._id };
      if (reasons.length) {
        await reviews.updateOne(accountScope, { $setOnInsert: { ...accountScope, reasons, createdAt: new Date() } },
          { upsert: true, session });
        continue;
      }
      if (!ongoing || !quote) continue;
      const key = { ...accountScope, source: 'legacy', sourceKey: String(quote._id) };
      const existing = await deals.findOne(key, { session, projection: { _id: 1 } });
      if (quote.dealId && String(quote.dealId) !== String(existing?._id)) {
        await reviews.updateOne(accountScope, { $setOnInsert: { ...accountScope, reasons: ['unclear_quotation'], createdAt: new Date() } },
          { upsert: true, session });
        continue;
      }
      const now = new Date();
      const dealId = existing?._id ?? (await deals.insertOne({
        ...key, title: quote.title!.trim(), stage: quote.status === 'negotiating' ? 'negotiating' : 'quoting',
        createdAt: now, updatedAt: now,
      }, { session })).insertedId;
      const update = await quotes.updateOne({ ...scope, _id: quote._id, customerId: account._id, dealId: { $in: [null, dealId] } },
        { $set: { dealId } }, { session });
      if (!update.matchedCount) throw new Error('Historical quotation changed during Account migration');
    }
  });
}

export const accountContactsDealsMigration: Migration = {
  id: '20261128-025-account-contacts-deals',
  version: 1,
  name: 'Add compatible Account contacts and independent Deals',
  async up(connection) {
    const contacts = connection.model(Contact.modelName);
    await contacts.createIndexes();
    await connection.model(Deal.modelName).createIndexes();
    await connection.model(AccountMigrationReview.modelName).createIndexes();
    await connection.model(Quotation.modelName).collection.createIndex(
      { organizationId: 1, projectId: 1, customerId: 1, dealId: 1, _id: -1 },
      { name: 'quotation_account_deal', partialFilterExpression: { dealId: { $type: 'objectId' } } },
    );

    const collection = contacts.collection;
    const projects = await connection.model(Project.modelName).collection.find({}, {
      projection: { _id: 1, organizationId: 1 },
    }).toArray();
    for (const project of projects) {
      if (!project.organizationId) continue;
      // Raw read includes recycled accounts and avoids schema defaults on legacy fields.
      const scope = { projectId: project._id, organizationId: project.organizationId };
      const accounts = connection.model(Customer.modelName).collection;
      const domainCounts = new Map<string, number>();
      for await (const account of accounts.find<HistoricalAccount>(scope, { projection: { email: 1, website: 1 } })) {
        for (const domain of accountDomains(account)) domainCounts.set(domain, (domainCounts.get(domain) ?? 0) + 1);
      }
      const customers = accounts.find<HistoricalAccount>(scope, { projection: {
        projectId: 1, organizationId: 1, name: 1, email: 1, phone: 1, whatsapp: 1, title: 1, alternateContacts: 1,
        website: 1, archivedAt: 1, status: 1, ownerId: 1,
      } }).batchSize(200);
      let batch: ReturnType<typeof legacyAccountContacts> = [];
      let accountBatch: HistoricalAccount[] = [];
      const flush = async () => {
        if (!batch.length) return;
        await collection.bulkWrite(batch.map(({ _id, ...fields }) => ({
          updateOne: {
            filter: { _id, projectId: fields.projectId, organizationId: fields.organizationId, accountId: fields.accountId },
            update: { $setOnInsert: fields },
            upsert: true,
          },
        })), { ordered: false, ignoreUndefined: true });
        batch = [];
      };
      for await (const customer of customers) {
        batch.push(...legacyAccountContacts(customer));
        if (batch.length >= 200) await flush();
        accountBatch.push(customer);
        if (accountBatch.length >= 200) {
          await backfillHistoricalDeals(connection, scope, accountBatch, domainCounts);
          accountBatch = [];
        }
      }
      await flush();
      if (accountBatch.length) await backfillHistoricalDeals(connection, scope, accountBatch, domainCounts);
    }
  },
};
