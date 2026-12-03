import { globalSiteOAuthMigration } from './011-globalsite-oauth';
import { customsDataMigration } from './012-customs-data';
import { customsEngagementMigration } from './013-customs-engagement';
import { productionIndexesMigration } from './014-production-indexes';
import { projectBrandPackagesMigration } from './015-project-brand-packages';
import { outreachCompleteIndexesMigration } from './016-outreach-complete-indexes';
import { workbenchUpgradeIndexesMigration } from './017-workbench-upgrade-indexes';
import { omnichannelInboxIndexesMigration } from './018-omnichannel-inbox-indexes';
import { personalSentMailMigration } from './019-personal-sent-mail';
import { groupReplyMigration } from './020-group-mail-reply';
import { customerRecycleMigration } from './021-customer-recycle-bin';
import { channelMediaMigration } from './022-channel-media';
import { quotationExchangeRateMigration } from './023-quotation-exchange-rate';
import { runtimeSafetyMigration } from './024-runtime-safety';
import { accountContactsDealsMigration } from './025-account-contacts-deals';
import { salesGovernanceMigration } from './026-sales-governance';
import { inquiryQuotationAttachmentMigration } from './027-inquiry-quotation-attachment';
import { sampleOrderMigration } from './028-sample-order';
import { proformaPaymentLedgerMigration } from './029-proforma-payment-ledger';
import { tradeShipmentMigration } from './030-trade-shipment';
import { inboundSpecificationMigration } from './031-inbound-specification';
import { controlledSalesActionsMigration } from './032-controlled-sales-actions';
import { dealRadarMigration } from './033-deal-radar';
import { salesWorkMigration } from './034-sales-work';
import { customerMemoryAutomationMigration } from './035-customer-memory-automation';
import { memoryMailScanMigration } from './036-memory-mail-scan';
import { inboundReplyStrategiesMigration } from './037-inbound-reply-strategies';
import { dealBriefingMigration } from './038-deal-briefing';
import { specDocAndSupplierPricingMigration } from './039-spec-doc-and-supplier-pricing';
import {globalSiteWebhookMigration} from './010-globalsite-webhooks';
import {globalSiteInquiryMigration} from './009-globalsite-inquiries';
import { defaultOrganizationMigration } from './001-default-organization';
import { bootstrapProjectsMigration } from './002-bootstrap-projects';
import { bootstrapAdminMigration } from './003-bootstrap-admin';
import { legacyCustomerStatusMigration } from './004-customer-status';
import { mailCustomerLastContactMigration } from './005-mail-last-contact';
import { legacyQuotationVersionMigration } from './006-quotation-version';
import { indexSynchronizationMigration } from './007-sync-indexes';
import { backfillLetterOrganizationMigration } from './008-backfill-letter-organization';
import type { Migration } from './types';

/** Ordered registry. Append only; ids sort lexicographically by date. */
export const migrations: Migration[] = [
  defaultOrganizationMigration,
  bootstrapProjectsMigration,
  bootstrapAdminMigration,
  legacyCustomerStatusMigration,
  mailCustomerLastContactMigration,
  legacyQuotationVersionMigration,
  indexSynchronizationMigration,
  backfillLetterOrganizationMigration,
  globalSiteInquiryMigration,
  globalSiteWebhookMigration,
  globalSiteOAuthMigration,
  customsDataMigration,
  customsEngagementMigration,
  productionIndexesMigration,
  projectBrandPackagesMigration,
  outreachCompleteIndexesMigration,
  workbenchUpgradeIndexesMigration,
  omnichannelInboxIndexesMigration,
  personalSentMailMigration,
  groupReplyMigration,
  customerRecycleMigration,
  channelMediaMigration,
  quotationExchangeRateMigration,
  runtimeSafetyMigration,
  accountContactsDealsMigration,
  salesGovernanceMigration,
  inquiryQuotationAttachmentMigration,
  sampleOrderMigration,
  proformaPaymentLedgerMigration,
  tradeShipmentMigration,
  inboundSpecificationMigration,
  controlledSalesActionsMigration,
  dealRadarMigration,
  salesWorkMigration,
  customerMemoryAutomationMigration,
  memoryMailScanMigration,
  inboundReplyStrategiesMigration,
  dealBriefingMigration,
  specDocAndSupplierPricingMigration,
];
