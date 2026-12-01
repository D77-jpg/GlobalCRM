import { drainBackgroundRuns, trackBackgroundRun } from './in-flight';
import { stopParserProcesses } from '../services/knowledge/parser-process';
import {startWebhookWorker,stopWebhookWorker} from '../services/integration-webhook.service';
import {startInquiryAttachmentWorker,stopInquiryAttachmentWorker} from '../services/integration-inquiry-worker.service';
/**
 * Background job runtime shared by the standalone worker and (for
 * single-process development) the API.
 */
import env from '../config/env';
import { createLogger } from '../config/logger';
import { runWithTenant } from '../models/tenant-context';
import { semanticPool } from '../services/knowledge/embedding';
import { startKnowledgeDocumentWorker, stopKnowledgeDocumentWorker } from '../services/knowledge/document.service';
import { startKnowledgeIndexWorker, stopKnowledgeIndexWorker } from '../services/knowledge/index.service';
import { startAgentTaskWorker, stopAgentTaskWorker } from '../services/agent/task.service';
import { startCustomerMemoryAutomationWorker, stopCustomerMemoryAutomationWorker } from '../services/agent/customer-memory-automation-worker';
import { startDealBriefingWorker, stopDealBriefingWorker } from '../services/deal-briefing-worker';
import { startProspectingScheduler, stopProspectingScheduler } from '../services/prospecting/scheduler';
import { startOutreachAutomationWorker, stopOutreachAutomationWorker } from '../services/outreach-automation.service';
import { startOutreachFollowUpWorker, stopOutreachFollowUpWorker } from '../services/outreach-followup.service';
import { startWebsiteResearchWorker, stopWebsiteResearchWorker } from '../services/website/research.service';
import { runMailQueue } from '../services/mail-queue.service';
import { syncInbox } from '../services/mail-sync.service';
import { runWhatsAppMedia } from '../services/whatsapp-media.service';
import { runSampleOrderJobs } from '../services/sample-order-worker.service';
import { runTradeShipmentJobs } from '../services/trade-shipment-worker.service';
import { runInboundSpecificationJob } from '../services/inbox-specification-job.service';

const logger = createLogger('worker');
const timers: NodeJS.Timeout[] = [];
let started = false;

/**
 * Workers must see every organization. They still derive organizationId for
 * new project-scoped documents from the project (tenant plugin save hook).
 */
export function startBackgroundJobs(): void {
  if (started) return;
  started = true;
  runWithTenant({ bypass: true, source: 'worker' }, () => {
    const mail = () => void trackBackgroundRun(runMailQueue).catch(() => logger.warn('邮件队列本轮失败'));
    let inbox: Promise<void> | undefined;
    const sync = () => {
      if (inbox) return;
      inbox = trackBackgroundRun(() => syncInbox())
        .catch(() => logger.warn('收件箱同步本轮失败'))
        .finally(() => { inbox = undefined; });
    };
    mail();
    sync();
    timers.push(setInterval(mail, env.MAIL_WORKER_INTERVAL_MS));
    timers.push(setInterval(sync, env.IMAP_SYNC_INTERVAL_MS));
    let samples: Promise<void> | undefined;
    const sampleTick = () => {
      samples ??= trackBackgroundRun(() => runSampleOrderJobs())
        .catch(() => logger.warn('样品任务本轮失败'))
        .finally(() => { samples = undefined; });
    };
    sampleTick();
    timers.push(setInterval(sampleTick, 15_000));
    let restocks: Promise<void> | undefined;
    const restockTick = () => {
      restocks ??= trackBackgroundRun(() => runTradeShipmentJobs())
        .catch(() => logger.warn('补货任务本轮失败'))
        .finally(() => { restocks = undefined; });
    };
    restockTick();
    timers.push(setInterval(restockTick, 30_000));
    let specifications: Promise<void> | undefined;
    const specificationTick = () => {
      specifications ??= trackBackgroundRun(async () => { await runInboundSpecificationJob(); })
        .catch(() => logger.warn('来信规格提取本轮失败'))
        .finally(() => { specifications = undefined; });
    };
    specificationTick();
    timers.push(setInterval(specificationTick, 5_000));
    timers.push(setInterval(() => {
      void trackBackgroundRun(runWhatsAppMedia).catch(() => logger.warn('WhatsApp 媒体队列本轮失败'));
    }, 2500));
    startProspectingScheduler();
    startOutreachFollowUpWorker();
    startOutreachAutomationWorker();
    startAgentTaskWorker();
    startCustomerMemoryAutomationWorker();
    startDealBriefingWorker();
    startWebsiteResearchWorker();
    startInquiryAttachmentWorker();
    startWebhookWorker();
    startKnowledgeDocumentWorker();
    startKnowledgeIndexWorker();
    logger.info('后台任务已启动（邮件队列 / 收件箱 / 获客 / 自动跟进 / Agent / 知识库）');
  });
}

export function stopBackgroundJobs(): void {
  if (!started) return;
  started = false;
  timers.forEach(clearInterval);
  timers.length = 0;
  stopProspectingScheduler();
  stopOutreachFollowUpWorker();
  stopOutreachAutomationWorker();
  stopAgentTaskWorker();
  stopCustomerMemoryAutomationWorker();
  stopDealBriefingWorker();
  stopWebsiteResearchWorker();
  stopInquiryAttachmentWorker();
  stopWebhookWorker();
  stopKnowledgeDocumentWorker();
  stopKnowledgeIndexWorker();
}

export async function finishBackgroundJobs(): Promise<void> {
  await drainBackgroundRuns();
  stopParserProcesses();
  semanticPool.close();
  logger.info('后台任务已排空');
}
