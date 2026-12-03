import * as React from 'react';
import { useWorkspacePage } from '@/components/workspace/workspace-context';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ArrowDownLeft,
  ArrowLeft,
  ArrowUpRight,
  BellRing,
  Clock,
  Languages,
  Loader2,
  Mail,
  MailSearch,
  Paperclip,
  RefreshCw,
  Send,
  Sparkles,
  UserPlus,
} from 'lucide-react';
import { Dialog, DialogBody, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { MailCopilotPane } from '@/components/workbench/mail-copilot-pane';
import { MailAttachmentSpecAction } from '@/components/workbench/attachment-spec-book-dialog';
import {
  BilingualMailBody,
  isMostlyChinese,
  stripMailHtmlToParagraphs,
  type MailTranslationResult,
} from '@/components/workbench/bilingual-mail-body';
import { InboundSpecifications } from '@/components/workbench/inbound-specifications';
import { toast } from 'sonner';
import { apiGet, apiPost, toErrorMessage } from '@/lib/api';
import { downloadFile } from '@/lib/download';
import { formatDateTime } from '@/lib/format';
import { draftTextToHtml } from '@/lib/outreach-composer';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { MailFolders } from '@/components/workbench/mail-folders';
import { EmptyState, ErrorState } from '@/components/common/empty-state';
import { SendLetterDialog } from '@/components/letters/send-letter-dialog';
import { useAuthStore, selectIsAdmin, selectIsReadOnly } from '@/store/auth.store';
import { useI18n } from '@/i18n';
import { LETTER_STATUS_LABEL } from '@/constants';
import type { Customer, DevelopmentLetter, LetterStatus, Paginated } from '@/types';
import { usePageTitle } from '@/hooks/use-ui';
import { ConfirmDialog } from '@/components/common/confirm-dialog';
import { MailInteractionSummary } from '@/components/letters/mail-interaction-summary';
import type { MailTrackingSummary } from '@/types';

/** 开发信跟进不伪装成客户回复：标题去掉 Re:/Fwd: 前缀。 */
function stripReplySubjectPrefix(subject: string): string {
  return subject.replace(/^\s*(?:(?:re|fw|fwd|回复|答复|转发)\s*[:：]\s*)+/i, '').trim();
}
import { useUiStore } from '@/store/ui.store';

interface MailItem {
  id: string; direction: 'inbound' | 'outbound'; customerId?: string;
  mailboxUserId?: string; mailboxAddress?: string;
  customerName?: string; prospectId?: string; prospectName?: string;
  subject: string; from: string; fromName?: string; to: string[]; cc: string[]; bcc?: string[];
  html: string; text: string; sentAt: string; read: boolean;
  status?: LetterStatus; scheduledAt?: string; nextAttemptAt?: string; error?: string; needsReview?: boolean;
  partialDelivery?: { accepted: number; rejected: number };
  messageId?: string; inReplyTo?: string; channel?: string; attempts?: number;
  history?: { at: string; status: LetterStatus; error?: string }[];
  tracking?: MailTrackingSummary;
  attachments: { id: string; name: string; size: number; blocked?: string }[];
}
interface Detail { mail: MailItem; thread: MailItem[]; customer: Customer | null }

function groupReplyRecipients(mail: MailItem, personalAddress?: string): string[] {
  const excluded = new Set([mail.from, mail.mailboxAddress, personalAddress].filter(Boolean).map(address => address!.toLowerCase()));
  return [...new Set([...mail.to, ...mail.cc].map(address => address.toLowerCase()))].filter(address => !excluded.has(address));
}
interface MailCustomerPlanItem {
  key: string; name: string; company?: string; email: string; website?: string;
  mailCount: number; lastAt: string; firstSubject: string;
  action: 'create' | 'link' | 'skip-supplier' | 'skip-system' | 'skip-prospect' | 'skip-blocked' | 'skip-auto';
  customerId?: string; reason?: string;
}
interface MailCustomerPlan {
  items: MailCustomerPlanItem[];
  totals: { create: number; link: number; skipSupplier: number; skipSystem: number; skipProspect: number; skipBlocked: number; skipAuto: number; mails: number };
  created?: { id: string; name: string; email: string; mails: number }[];
  linkedMails?: number;
}
interface OutreachFollowUpItem {
  customerId: string; name: string; company?: string; email?: string; ownerId?: string; status: string;
  step: number; nextStep: number; lastSubject?: string; lastSentAt?: string;
  abandonAfter: number; dueAt: string; overdueDays: number;
}
interface OutreachFollowUpList {
  items: OutreachFollowUpItem[];
  totals: { due: number; overdue: number; today: number; second: number; third: number; lastChance: number };
  config: { days: number[]; maxSteps: number; abandonTag: string };
}
interface SyncStatus { enabled: boolean; configured: boolean; source: 'personal' | 'project'; verificationStatus: 'unverified' | 'verified' | 'failed'; mailboxAddress?: string; channel: string; lastSyncAt?: string; lastError?: string; skipped: number }
const folderLabels = { inbox: '收件箱', sent: '发件记录', tasks: '定时任务', followup: '跟进提醒', unknown: '未关联邮件' };
type Folder = keyof typeof folderLabels;

function stripMailHtml(html?: string): string {
  if (!html) return '';
  return html
    .replace(/<head[\s\S]*?<\/head>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** 头像缩写：优先取姓名首字母，邮箱取 @ 前两段 */
function initialsOf(value: string): string {
  const source = (value || '').trim();
  if (!source) return '?';
  const bare = source.split('<')[0].replace(/"/g, '').trim() || source;
  const parts = bare.split(/[\s._-]+/).filter(Boolean);
  const letters = parts.length > 1 ? `${parts[0][0]}${parts[1][0]}` : bare.slice(0, 2);
  return letters.toUpperCase();
}

function StatusChip({ status, needsReview }: { status?: LetterStatus; needsReview?: boolean }): React.JSX.Element | null {
  if (!status) return null;
  if (status === 'failed' && needsReview) {
    return (
      <span className="chip chip-amber" title="请确认这封邮件是否已发出 · 确认前不会重发">
        投递结果未知
      </span>
    );
  }
  const tone = status === 'failed' || status === 'retrying'
    ? 'chip-rose'
    : status === 'opened'
      ? 'chip-violet'
      : 'chip-muted';
  return <span className={cn('chip', tone)}>{LETTER_STATUS_LABEL[status]}</span>;
}

export function MailPage(): React.JSX.Element {
  const admin = useAuthStore(selectIsAdmin);
  const readOnly = useAuthStore(selectIsReadOnly);
  const { t } = useI18n();
  const currentUserId = useAuthStore((state) => state.user?.id);
  const setAgentOpen = useUiStore((state) => state.setAgentOpen);
  const [params, setParams] = useSearchParams();
  const workspace = useWorkspacePage();
  const requestedFolder = params.get('folder');
  const folder: Folder = requestedFolder === 'inbox' || requestedFolder === 'sent' || requestedFolder === 'tasks' || requestedFolder === 'followup' || (admin && requestedFolder === 'unknown')
    ? requestedFolder
    : params.get('direction') === 'outbound' ? 'sent' : 'inbox';
  const [page, setPage] = React.useState(1);
  const [items, setItems] = React.useState<MailItem[]>([]);
  const [total, setTotal] = React.useState(0);
  const [detail, setDetail] = React.useState<Detail | null>(null);
  usePageTitle(detail?.mail.subject || '邮件中心');
  const [detailError, setDetailError] = React.useState('');
  const [detailLoading, setDetailLoading] = React.useState(false);
  const [status, setStatus] = React.useState<SyncStatus | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState('');
  const [reply, setReply] = React.useState(false);
  const [replyAll, setReplyAll] = React.useState(false);
  const replyCopies = detail?.mail.direction === 'inbound' ? groupReplyRecipients(detail.mail, status?.mailboxAddress) : [];
  const openReply = (all = false) => { setReplyAll(all); setReply(true); };
  const [resend, setResend] = React.useState<DevelopmentLetter | null>(null);
  const [resolve, setResolve] = React.useState<'sent' | 'not_sent' | null>(null);
  const [cancelConfirmOpen, setCancelConfirmOpen] = React.useState(false);
  const [claim, setClaim] = React.useState<{ id: string; sender: string } | null>(null);
  const [compose, setCompose] = React.useState(false);
  const [search, setSearch] = React.useState('');
  const [followups, setFollowups] = React.useState<OutreachFollowUpList | null>(null);
  const [followupBusy, setFollowupBusy] = React.useState(false);
  const [followupCustomer, setFollowupCustomer] = React.useState<Customer | null>(null);
  const [followupSeed, setFollowupSeed] = React.useState<{ analysisId: string; subject: string; content: string } | null>(null);
  const [followupOpen, setFollowupOpen] = React.useState(false);
  const [mailPlan, setMailPlan] = React.useState<MailCustomerPlan | null>(null);
  const [mailPlanBusy, setMailPlanBusy] = React.useState(false);
  const [customers, setCustomers] = React.useState<Customer[]>([]);
  const [selectedCustomer, setSelectedCustomer] = React.useState<Customer | null>(null);
  const [copilotOpen, setCopilotOpen] = React.useState(false);
  const [refViewLang, setRefViewLang] = React.useState<'zh' | 'orig'>('zh');
  const [quickPasteOpen, setQuickPasteOpen] = React.useState(false);
  const [replySeed, setReplySeed] = React.useState<{ subject: string; content: string } | null>(null);
  const [translations, setTranslations] = React.useState<Record<string, MailTranslationResult>>({});
  const [translationErrors, setTranslationErrors] = React.useState<Record<string, string>>({});
  const [translatingIds, setTranslatingIds] = React.useState<Record<string, boolean>>({});
  const [bilingualHidden, setBilingualHidden] = React.useState<Record<string, boolean>>({});
  const translationsRef = React.useRef(translations);
  translationsRef.current = translations;
  const translatingRef = React.useRef(translatingIds);
  translatingRef.current = translatingIds;
  const selectedId = params.get('id');
  const direction = params.get('direction') === 'outbound' ? 'outbound' : 'inbound';
  const ownsMailbox = Boolean(currentUserId && detail?.mail.mailboxUserId === currentUserId);
  const unlinkedInbound = detail?.mail.direction === 'inbound' && !detail.customer;
  const canLink = unlinkedInbound && !readOnly && (admin || ownsMailbox);
  const detailRequest = React.useRef(0);
  const listRequest = React.useRef(0);

  const refresh = React.useCallback(async (silent = false) => {
    const version = ++listRequest.current;
    if (!silent) setLoading(true);
    try {
      if (folder === 'followup') {
        const plan = await apiGet<OutreachFollowUpList>('/mail/outreach-followups');
        if (version !== listRequest.current) return;
        setFollowups(plan); setItems([]); setTotal(plan.totals.due); setError('');
        setStatus(await apiGet<SyncStatus>('/mail/status'));
        return;
      }
      const data = await apiGet<Paginated<MailItem>>('/mail', { params: { folder, page } });
      if (version !== listRequest.current) return;
      setItems(data.items); setTotal(data.total); setError('');
      setStatus(await apiGet<SyncStatus>('/mail/status'));
    } catch (e) { if (!silent) setError(toErrorMessage(e)); }
    finally { if (!silent) setLoading(false); }
  }, [folder, page]);
  const pageVisible = !workspace || workspace.visible;
  React.useEffect(() => { if(!pageVisible)return;void refresh(); const timer = setInterval(() => { if (document.visibilityState === 'visible') void refresh(true); }, 15000); return () => clearInterval(timer); }, [refresh,pageVisible]);

  const loadDetail = React.useCallback(async () => {
    const version = ++detailRequest.current;
    setDetailError('');
    setDetailLoading(Boolean(selectedId));
    if (!selectedId) { setDetail(null); return; }
    try { const data = await apiGet<Detail>(`/mail/${selectedId}`, { params: { direction } }); if (version === detailRequest.current) setDetail(data); }
    catch (e) { if (version === detailRequest.current) { setDetail(null); setDetailError(toErrorMessage(e)); } }
    finally { if (version === detailRequest.current) setDetailLoading(false); }
  }, [selectedId, direction]);
  React.useEffect(() => { setDetail(null); void loadDetail(); }, [loadDetail]);
  React.useEffect(() => {
    if (!compose && !canLink) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      void apiGet<Paginated<Customer>>('/customers', { params: { search, limit: 20 } })
        .then(data => { if (!cancelled) setCustomers(data.items); })
        .catch(e => { if (!cancelled) setError(toErrorMessage(e)); });
    }, 250);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [search, compose, canLink]);

  async function action(fn: () => Promise<unknown>, successMessage?: string) {
    setBusy(true);
    try {
      await fn();
      await Promise.all([refresh(true), loadDetail()]);
      if (successMessage) toast.success(successMessage);
    }
    catch (e) { toast.error(toErrorMessage(e)); }
    finally { setBusy(false); }
  }
  function open(item: MailItem) {
    if (workspace && selectedId !== item.id) {
      workspace.open('/mail?' + new URLSearchParams({ folder, id: item.id, direction: item.direction }));
    } else setParams({ folder, id: item.id, direction: item.direction });
    if (item.direction === 'inbound' && !item.read) void apiPost(`/mail/${item.id}/read`, { read: true }).then(() => {
      setDetail(current => current?.mail.id === item.id ? { ...current, mail: { ...current.mail, read: true } } : current);
      void refresh();
    }).catch(e => toast.error(toErrorMessage(e)));
  }
  const customerPicker = <details className="rounded-2xl border border-border/70 bg-surface/60 px-3.5 py-3" {...(compose ? { open: true } : {})}>
    <summary className="cursor-pointer select-none text-xs font-medium">把邮件关联到一个客户</summary>
    <div className="mt-2.5 space-y-2">
    <Label htmlFor="mail-customer-search" className="sr-only">选择已有客户</Label>
    <Input id="mail-customer-search" placeholder="搜索姓名、公司或邮箱" value={search} onChange={e => setSearch(e.target.value)} />
    <div className="max-h-44 space-y-1 overflow-auto">
      {customers.map(c => <Button key={c.id} variant="ghost" className="h-auto min-h-11 w-full justify-start whitespace-normal text-left" disabled={busy}
        onClick={() => { if (compose) { setSelectedCustomer(c); } else if (detail) { void action(() => apiPost(`/mail/${detail.mail.id}/link`, { customerId: c.id })); } }}>
        {c.name} · {c.company || c.email}
      </Button>)}
      {!customers.length && <p className="px-1 text-sm text-muted-foreground">没有匹配客户，请调整搜索。</p>}
    </div>
    </div>
  </details>;

  const startFollowUp = React.useCallback(async (row: OutreachFollowUpItem) => {
    if (followupBusy) return;
    setFollowupBusy(true);
    try {
      const raw = await apiGet<Customer | { customer: Customer }>(`/customers/${row.customerId}`);
      const customer = (raw as { customer?: Customer }).customer ?? (raw as Customer);
      let seed = {
        analysisId: '',
        subject: stripReplySubjectPrefix(row.lastSubject || ''),
        content: '',
      };
      try {
        const draft = await apiPost<{ subject: string; content: string; note: string }>('/letters/follow-up-draft', { customerId: row.customerId });
        seed = { analysisId: '', subject: draft.subject, content: draft.content };
        toast.success(`已生成第 ${row.nextStep} 封跟进草稿`, { description: draft.note });
      } catch (e) {
        toast.warning('未能自动生成跟进草稿，已打开空白编辑框', { description: toErrorMessage(e) });
      }
      setFollowupCustomer(customer);
      setFollowupSeed(seed);
      setFollowupOpen(true);
    } catch (e) { toast.error('无法加载客户资料', { description: toErrorMessage(e) }); }
    finally { setFollowupBusy(false); }
  }, [followupBusy]);

  const openMailPlan = React.useCallback(async () => {
    if (mailPlanBusy) return;
    setMailPlanBusy(true);
    try {
      const plan = await apiGet<MailCustomerPlan>('/mail/mail-customers/plan');
      setMailPlan(plan);
    } catch (e) { toast.error('无法生成邮件建客方案', { description: toErrorMessage(e) }); }
    finally { setMailPlanBusy(false); }
  }, [mailPlanBusy]);

  const runMailImport = React.useCallback(async () => {
    setMailPlanBusy(true);
    try {
      const result = await apiPost<MailCustomerPlan>('/mail/mail-customers/import');
      toast.success(`已新建 ${result.created?.length ?? 0} 位客户并关联 ${result.linkedMails ?? 0} 封邮件`, {
        description: result.totals.skipSupplier ? `已自动跳过供应商/账务邮件 ${result.totals.skipSupplier} 封` : undefined,
      });
      setMailPlan(null);
      await refresh();
    } catch (e) { toast.error('从邮件建客失败', { description: toErrorMessage(e) }); }
    finally { setMailPlanBusy(false); }
  }, [refresh]);

  const requestTranslateMail = React.useCallback(async (mail: MailItem, force = false) => {
    if (!force && (translationsRef.current[mail.id] || translatingRef.current[mail.id])) return;
    setTranslatingIds((prev) => ({ ...prev, [mail.id]: true }));
    setTranslationErrors((prev) => {
      if (!prev[mail.id]) return prev;
      const next = { ...prev };
      delete next[mail.id];
      return next;
    });
    try {
      const tr = await apiPost<MailTranslationResult>(`/mail/${mail.id}/translate`, { direction: mail.direction });
      setTranslations((prev) => ({ ...prev, [mail.id]: tr }));
    } catch (e) {
      setTranslationErrors((prev) => ({ ...prev, [mail.id]: toErrorMessage(e, '翻译暂不可用') }));
    } finally {
      setTranslatingIds((prev) => {
        const next = { ...prev };
        delete next[mail.id];
        return next;
      });
    }
  }, []);

  const toggleTranslateMail = React.useCallback((mail: MailItem) => {
    setBilingualHidden((prev) => {
      const nextHidden = !prev[mail.id];
      if (!nextHidden && !translationsRef.current[mail.id]) {
        void requestTranslateMail(mail, true);
      }
      return { ...prev, [mail.id]: nextHidden };
    });
  }, [requestTranslateMail]);

  // 自动左右双语对照展开：打开非中文邮件会话时，自动用零 Token 翻译并缓存每封来信/去信
  React.useEffect(() => {
    if (!detail?.thread.length) return;
    // Prioritize the opened mail and latest 5 messages in thread
    const ordered = [
      detail.mail,
      ...detail.thread.filter((m) => m.id !== detail.mail.id).slice(-5).reverse(),
    ];
    for (const m of ordered) {
      const plain = (m.text && m.text.trim()) || stripMailHtmlToParagraphs(m.html);
      if (!plain || isMostlyChinese(plain)) continue;
      if (bilingualHidden[m.id] || translationsRef.current[m.id] || translatingRef.current[m.id]) continue;
      void requestTranslateMail(m);
    }
  }, [detail, bilingualHidden, requestTranslateMail]);

  const syncOk = status?.enabled && status.verificationStatus === 'verified';
  const totalPages = Math.max(1, Math.ceil(total / 25));
  const canReplyCurrent = Boolean(
    detail?.customer && !readOnly && detail.mail.direction === 'inbound' && (!detail.mail.mailboxUserId || detail.mail.mailboxUserId === currentUserId),
  );
  const activeMailTranslation = detail ? translations[detail.mail.id] : undefined;
  const activeMailTranslating = detail ? Boolean(translatingIds[detail.mail.id]) : false;

  const handleDirectCopilotSend = React.useCallback(async (draft: { subject: string; content: string; saveAsDraft?: boolean }) => {
    if (!detail?.customer) return;
    await apiPost(`/customers/${detail.customer.id}/letters`, {
      subject: draft.subject.trim() || `Re: ${stripReplySubjectPrefix(detail.mail.subject || '')}`,
      content: draftTextToHtml(draft.content),
      recipientEmail: detail.mail.from,
      replyToId: detail.mail.id,
      mailKind: 'inbound_reply',
      saveAsDraft: Boolean(draft.saveAsDraft),
    });
    toast.success(draft.saveAsDraft ? '回复草稿已保存到「草稿」' : '回复邮件已提交发送');
    setCopilotOpen(false);
    void refresh();
    void loadDetail();
  }, [detail, refresh, loadDetail]);

  return <div className="workspace-page space-y-2.5">
    {/* Ultra-Compact 46px Single-Row Mail Toolbar (replaces 3 stacked headers to maximize reading area) */}
    <div className="panel flex min-h-[46px] flex-wrap items-center justify-between gap-2 px-3 py-1.5" aria-label="邮件中心工具栏">
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <h1 className="shrink-0 pr-1 text-sm font-semibold tracking-tight text-foreground">邮件中心</h1>
        <MailFolders active={folder} total={total} onNavigate={() => { setPage(1); setCopilotOpen(false); }} />
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        {status ? (
          <span
            title={syncOk
              ? `${status.source === 'personal' ? '个人' : '项目统一'}收件同步${status.mailboxAddress ? `：${status.mailboxAddress}` : ''}${status.lastSyncAt ? ` · 最近收信 ${formatDateTime(status.lastSyncAt)}` : ''}`
              : status.enabled ? '收件邮箱还没验证通过' : '收件邮箱未开通'}
            className="hidden items-center gap-1.5 rounded-full border border-border/80 bg-surface/70 px-2.5 py-1 text-[11px] text-muted-foreground xl:inline-flex"
          >
            <span className={cn('h-1.5 w-1.5 rounded-full', syncOk ? 'bg-status-developed' : 'bg-amberx')} aria-hidden />
            <span>{status.channel === 'mock' ? '模拟发件' : '邮箱直发'}</span>
            {status.mailboxAddress ? <span className="max-w-[140px] truncate text-foreground/80">· {status.mailboxAddress}</span> : null}
          </span>
        ) : null}
        {status && syncOk && status.configured ? (
          <Button variant="ghost" size="sm" className="h-7 px-2 text-xs" disabled={busy} onClick={() => void action(() => apiPost('/mail/sync'))}>
            <RefreshCw className={cn('mr-1 h-3.5 w-3.5', (loading || busy) && 'animate-spin')} aria-hidden />同步
          </Button>
        ) : (
          <Button variant="ghost" size="sm" className="h-7 px-2 text-xs" disabled={loading} onClick={() => void refresh()}>
            <RefreshCw className={cn('mr-1 h-3.5 w-3.5', loading && 'animate-spin')} aria-hidden />刷新
          </Button>
        )}
        <Button variant="outline" size="sm" className="h-7 px-2.5 text-xs" onClick={() => setQuickPasteOpen(true)}>
          <Sparkles className="mr-1 h-3.5 w-3.5" aria-hidden />多渠道快贴
        </Button>
        {admin ? (
          <Button variant="outline" size="sm" className="h-7 px-2.5 text-xs" disabled={mailPlanBusy} onClick={() => void openMailPlan()}>
            <UserPlus className="mr-1 h-3.5 w-3.5" aria-hidden />建客户
          </Button>
        ) : null}
        <Button size="sm" className="h-7 px-2.5 text-xs" aria-pressed={compose} onClick={() => { setCompose(!compose); setSelectedCustomer(null); }}>
          <Mail className="mr-1 h-3.5 w-3.5" aria-hidden />写邮件
        </Button>
      </div>
    </div>

    {status?.lastError ? (
      <div role="alert" className="flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-1.5 text-xs text-destructive">
        <BellRing className="h-3.5 w-3.5 shrink-0" aria-hidden />
        <span className="truncate">{admin ? status.lastError : '收件同步出错了，请联系管理员看一下'}</span>
      </div>
    ) : null}

    {error && <p role="alert" className="rounded-xl border border-destructive/40 bg-destructive/5 px-4 py-2.5 text-sm text-destructive">{error}</p>}
    {compose && !selectedCustomer && customerPicker}

    <div data-mail-selected={Boolean(selectedId)} className={cn(
      'mail-workspace panel grid min-h-[600px] overflow-hidden lg:h-[calc(100dvh-7.5rem)]',
      copilotOpen && detail
        ? 'lg:grid-cols-[minmax(300px,36%)_minmax(0,1fr)]'
        : 'lg:grid-cols-[16.5rem_minmax(0,1fr)] xl:grid-cols-[18rem_minmax(0,1fr)]',
    )}>
      {!(copilotOpen && detail) ? (
      <section className="flex min-w-0 flex-col overflow-hidden border-b border-border lg:border-b-0 lg:border-r" aria-label={folderLabels[folder]} aria-busy={loading}>
        <header className="flex shrink-0 items-center justify-between gap-2 border-b border-border px-3 py-2.5">
          <p className="flex items-center gap-2 text-[0.8125rem] font-semibold">{folderLabels[folder]}<span className="text-[11px] font-normal tabular-nums text-muted-foreground">{total}</span></p>
          {loading ? <span className="text-[11px] text-muted-foreground">加载中…</span> : null}
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto">
        {folder === 'followup' ? (
          <div>
            <p className="border-b border-border px-3 py-2 text-[11px] leading-5 text-muted-foreground">
              节奏：第 1 封 → 3 天 → 第 2 封 → 7 天 → 第 3 封 → 14 天仍无回复自动弃用（客户状态改「已流失」并打标签「三次无回复」）
            </p>
            {followups?.items.length ? followups.items.map(row => (
              <div key={row.customerId} className="border-b border-border px-3 py-2.5">
                <div className="flex items-baseline justify-between gap-2">
                  <Link className="min-w-0 truncate text-[0.8125rem] font-medium hover:text-primary" to={`/customers/${row.customerId}`}>
                    {row.company || row.name}
                  </Link>
                  <span className={cn('chip shrink-0', row.overdueDays > 0 ? 'chip-rose' : 'chip-muted')}>
                    {row.overdueDays > 0 ? `逾期 ${row.overdueDays} 天` : '今天到期'}
                  </span>
                </div>
                <p className="mt-0.5 truncate text-[11px] text-muted-foreground">{row.name}{row.email ? ` · ${row.email}` : ''}</p>
                <p className="mt-1 truncate text-[11px] text-muted-foreground">
                  已发第 {row.step} 封：{row.lastSubject || '（无主题）'}{row.lastSentAt ? ` · ${formatDateTime(row.lastSentAt)}` : ''}
                </p>
                <div className="mt-2 flex items-center gap-2">
                  <span className="text-[11px] text-muted-foreground">该发第 {row.nextStep} 封</span>
                  <Button size="sm" className="ml-auto" disabled={followupBusy} onClick={() => void startFollowUp(row)}>
                    {followupBusy
                      ? <><Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" aria-hidden />生成草稿中…</>
                      : <><Mail className="mr-1.5 h-3.5 w-3.5" aria-hidden /></>}写第 {row.nextStep} 封
                  </Button>
                </div>
              </div>
            )) : (
              <p className="px-4 py-10 text-center text-sm text-muted-foreground">
                {loading ? '正在算跟进计划…' : '目前没有到期的开发信跟进'}
              </p>
            )}
          </div>
        ) : (<>
        {!items.length && <p className="px-4 py-10 text-center text-sm text-muted-foreground">{loading ? '正在加载邮件…' : '此文件夹暂无邮件'}</p>}
        {items.map(item => {
          const unread = item.direction === 'inbound' && !item.read;
          const selected = selectedId === item.id;
          const who = item.direction === 'inbound' ? (item.fromName || item.from) : item.to.join(', ');
          return (
            <button
              key={item.id}
              onClick={() => open(item)}
              className={cn(
                'block w-full border-b border-border/75 border-l-2 border-l-transparent px-3.5 py-3 text-left transition-colors',
                'hover:bg-surface/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:ring-inset',
                selected && 'border-l-foreground bg-surface',
              )}
            >
              <span className="flex items-start gap-2.5">
                <span className="avatar-bubble mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border/80 text-[11px] font-semibold" aria-hidden>
                  {initialsOf(who)}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline justify-between gap-2">
                    <span className={cn('min-w-0 truncate text-[0.8125rem]', unread ? 'font-semibold text-foreground' : 'text-foreground/85')}>
                      {unread ? <span className="mr-1.5 inline-block h-1.5 w-1.5 shrink-0 rounded-full bg-primary align-middle" aria-label="未读" /> : null}
                      {who || '（未知发件人）'}
                    </span>
                    <span className="shrink-0 text-[10px] text-muted-foreground">{formatDateTime(item.scheduledAt || item.sentAt)}</span>
                  </span>
                  <span className={cn('mt-0.5 block truncate text-[0.8125rem]', unread ? 'font-medium text-foreground' : 'text-muted-foreground')}>{item.subject || '（无主题）'}</span>
                  <span className="mt-1 flex flex-wrap items-center gap-1">
                    <StatusChip status={item.status} />
                    <span className={cn('text-[10px] text-muted-foreground', !item.customerId && !item.prospectId && 'opacity-65')}>{item.customerId ? (item.customerName || '已关联客户') : item.prospectId ? `线索 · ${item.prospectName || '已匹配线索'}` : '未关联客户'}</span>
                    {item.attachments.length > 0 && <span className="inline-flex items-center gap-0.5 text-[10px] text-muted-foreground"><Paperclip className="h-3 w-3" aria-hidden />{item.attachments.length}</span>}
                  </span>
                </span>
              </span>
              {item.direction === 'outbound' && ['sent', 'opened'].includes(item.status || '') && <span className="mt-2 block pl-[2.125rem]"><MailInteractionSummary sentAt={item.sentAt} tracking={item.tracking} /></span>}
            </button>
          );
        })}
        <div className="flex items-center justify-between gap-2 px-3 py-2">
          <Button variant="ghost" size="sm" disabled={page === 1 || loading} onClick={() => setPage(p => p - 1)}>上一页</Button>
          <span className="text-[11px] tabular-nums text-muted-foreground">{page} / {totalPages}</span>
          <Button variant="ghost" size="sm" disabled={page * 25 >= total || loading} onClick={() => setPage(p => p + 1)}>下一页</Button>
        </div>
        </>)}
        </div>
      </section>
      ) : null}

      {/* VIEW ②: Left 36% Original Mail Reference (EN/ZH 1-click toggle) + Right 64% Full-Height Bilingual AI Reply Studio */}
      {copilotOpen && detail ? (
        <>
          <section className="flex min-h-0 min-w-0 flex-col overflow-hidden border-b border-border bg-surface/35 lg:border-b-0 lg:border-r" aria-label="客户来信参考">
            <header className="flex shrink-0 items-center justify-between gap-2 border-b border-border bg-card px-3 py-2">
              <div className="flex min-w-0 items-center gap-2">
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-7 shrink-0 gap-1 px-2 text-xs text-muted-foreground hover:text-foreground"
                  onClick={() => setCopilotOpen(false)}
                >
                  <ArrowLeft className="h-3.5 w-3.5" aria-hidden />返回列表
                </Button>
                <span className="truncate text-xs font-semibold text-foreground">来信参考</span>
              </div>
              <div className="inline-flex shrink-0 items-center rounded-lg border border-border bg-surface p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => {
                    setRefViewLang('zh');
                    if (!activeMailTranslation && !activeMailTranslating) {
                      void requestTranslateMail(detail.mail, true);
                    }
                  }}
                  className={cn(
                    'inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-medium transition-colors',
                    refViewLang === 'zh' ? 'bg-foreground text-background' : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  <Languages className="h-3 w-3" aria-hidden />看中文
                </button>
                <button
                  type="button"
                  onClick={() => setRefViewLang('orig')}
                  className={cn(
                    'rounded-md px-2 py-0.5 font-medium transition-colors',
                    refViewLang === 'orig' ? 'bg-foreground text-background' : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  看原文
                </button>
              </div>
            </header>

            <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3.5 text-xs">
              <div className="rounded-lg border border-border/80 bg-card px-3 py-2.5">
                <p className="font-semibold leading-snug text-foreground">
                  {refViewLang === 'zh' && activeMailTranslation?.subject
                    ? activeMailTranslation.subject
                    : (detail.mail.subject || '（无主题）')}
                </p>
                {refViewLang === 'zh' && activeMailTranslation?.subject && detail.mail.subject ? (
                  <p className="mt-0.5 text-[11px] text-muted-foreground">{detail.mail.subject}</p>
                ) : null}
                <p className="mt-1.5 text-[11px] text-muted-foreground">
                  {detail.mail.fromName || detail.mail.from} · {formatDateTime(detail.mail.sentAt)}
                </p>
                {detail.customer ? (
                  <Link
                    to={`/customers/${detail.customer.id}`}
                    className="mt-1 inline-block text-[11px] font-medium text-primary hover:underline"
                  >
                    客户：{detail.customer.name}{detail.customer.company ? ` · ${detail.customer.company}` : ''} ›
                  </Link>
                ) : null}
              </div>

              <div className="rounded-xl border border-border/80 bg-card p-3.5 text-[13px] leading-6 text-foreground/95">
                {refViewLang === 'zh' ? (
                  activeMailTranslating && !activeMailTranslation ? (
                    <div className="flex items-center gap-2 py-6 text-xs text-muted-foreground">
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                      正在生成免 Token 中文参考译文…
                    </div>
                  ) : activeMailTranslation?.body ? (
                    <div className="space-y-3">
                      {(activeMailTranslation.paragraphs && activeMailTranslation.paragraphs.length > 0
                        ? activeMailTranslation.paragraphs.map((p) => p.zh)
                        : activeMailTranslation.body.split(/\n{2,}/)
                      ).map((para, idx) => (
                        <p key={idx} className="whitespace-pre-wrap break-words">{para}</p>
                      ))}
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <p className="whitespace-pre-wrap break-words">
                        {(detail.mail.text?.trim() || stripMailHtmlToParagraphs(detail.mail.html)) || '（无正文内容）'}
                      </p>
                    </div>
                  )
                ) : (
                  <div className="space-y-3">
                    <p className="whitespace-pre-wrap break-words">
                      {(detail.mail.text?.trim() || stripMailHtmlToParagraphs(detail.mail.html)) || '（无正文内容）'}
                    </p>
                  </div>
                )}
              </div>

              {detail.mail.attachments.length > 0 ? (
                <div className="space-y-2">
                  {detail.mail.direction === 'inbound' ? (
                    <MailAttachmentSpecAction mailId={detail.mail.id} attachments={detail.mail.attachments} />
                  ) : null}
                  {detail.mail.attachments.map((a) => (
                    <div key={a.id} className="flex items-center justify-between gap-2 rounded-lg border border-border/80 bg-card px-2.5 py-2 text-[11.5px]">
                      <span className="flex min-w-0 items-center gap-1.5 truncate">
                        <Paperclip className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden />
                        <span className="truncate">{a.name}</span>
                      </span>
                      {!a.blocked ? (
                        <Button variant="outline" size="sm" className="h-6 shrink-0 px-2 text-[11px]" disabled={busy} onClick={() => void action(() => downloadFile(`/mail/${detail.mail.id}/attachments/${a.id}`, a.name))}>
                          下载
                        </Button>
                      ) : null}
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          </section>

          <section className="flex min-h-0 min-w-0 flex-col overflow-hidden bg-card" aria-label="AI 回复工作区">
            <MailCopilotPane
              mode="mail"
              customerId={detail.customer?.id}
              contactName={detail.customer?.name || detail.mail.fromName}
              recipientEmail={detail.mail.from}
              subject={detail.mail.subject ? (/^(?:re|fw|fwd|回复|答复)\s*[:：]/i.test(detail.mail.subject) ? `Re: ${stripReplySubjectPrefix(detail.mail.subject)}` : detail.mail.subject).slice(0, 450) : ''}
              inboundText={(detail.mail.text?.trim() || stripMailHtml(detail.mail.html)).slice(0, 30000)}
              threadText={(detail.thread.slice(-12).map((m) => `${m.direction === 'inbound' ? 'Buyer' : 'Us'}: ${(m.text?.trim() || stripMailHtml(m.html)).slice(0, 2200)}`).join('\n\n') || '').slice(-25000)}
              sourceMailId={detail.mail.direction === 'inbound' ? detail.mail.id : undefined}
              onClose={() => setCopilotOpen(false)}
              onDirectSend={canReplyCurrent ? handleDirectCopilotSend : undefined}
              onApplyReply={detail.customer ? (draft) => {
                setReplySeed({ subject: draft.subject, content: draftTextToHtml(draft.content) });
                openReply();
              } : undefined}
            />
          </section>
        </>
      ) : (
      /* VIEW ①: Full-Height Borderless Bilingual Mail Reader */
      <section
        className={cn(
          'flex min-h-0 min-w-0 flex-col overflow-y-auto p-4 sm:px-6 sm:py-4',
          !detail && 'justify-center',
        )}
        aria-label="邮件会话详情"
      >
        {!detail
          ? folder === 'followup' ? (
            <div className="mx-auto max-w-lg space-y-3 py-8 text-sm">
              <h3 className="text-[0.9375rem] font-semibold">开发信三段式跟进</h3>
              <p className="text-xs leading-6 text-muted-foreground">
                第 1 封发出 → <b>3 天</b> → 第 2 封 → <b>7 天</b> → 第 3 封 → <b>14 天</b> → 仍无回复即弃用。
                客户一有回信就立刻停表，不再出现在左边。
              </p>
              <ul className="space-y-2 text-xs leading-6 text-muted-foreground">
                <li>· 左边只列<b>到期（含今天到期）且还没回复</b>的客户，标题是上一封的主题，方便接着上文写。</li>
                <li>· 点「写第 N 封」直接打开写信面板，发给同一个人，系统会自动记成第 N 封并排下一次跟进。</li>
                <li>· 第三封后 14 天仍无回复：客户状态自动改「已流失」并打标签<b>三次无回复</b>，不再提醒。</li>
                <li>· 逾期客户同时会出现在「客户线索池」的逾期跟进里，两处数据一致。</li>
                <li>· 弃用客户如果重新发信，按新一轮从第 1 封重新算。</li>
              </ul>
            </div>
          ) : detailError
            ? <ErrorState title="无法读取这封邮件" description={detailError} onRetry={() => void loadDetail()} retrying={detailLoading} />
            : <EmptyState icon={<MailSearch className="h-6 w-6" aria-hidden />} title={detailLoading ? '正在加载邮件详情…' : '选择一封邮件'} description="在左侧点开任意一封邮件，这里会显示完整正文、附件和往来会话。" />
          : <div className="space-y-3">
            {/* Compact Single-Block Mail Header with Top-Right Direct Actions (No Stacked Strips) */}
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border/60 pb-3">
              <div className="min-w-0 flex-1 space-y-1.5">
                <h2 className="break-words text-base font-semibold leading-snug tracking-[-0.01em]">{detail.mail.subject || '（无主题）'}</h2>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className={cn('chip', detail.mail.direction === 'inbound' ? 'chip-mint' : 'chip-violet')}>
                    {detail.mail.direction === 'inbound' ? <><ArrowDownLeft className="h-3 w-3" aria-hidden />收到</> : <><ArrowUpRight className="h-3 w-3" aria-hidden />发出</>}
                  </span>
                  <StatusChip status={detail.mail.status} needsReview={detail.mail.needsReview} />
                  <span className="chip chip-muted"><Clock className="h-3 w-3" aria-hidden />{formatDateTime(detail.mail.sentAt)}</span>
                  {detail.customer
                    ? <Link className="chip chip-muted hover:text-primary" to={`/customers/${detail.customer.id}`}>客户：{detail.customer.name}{detail.customer.company ? ` · ${detail.customer.company}` : ''}</Link>
                    : <span className="chip chip-amber">未关联客户</span>}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {detail.mail.direction === 'inbound' && !readOnly ? (
                  <Button
                    size="sm"
                    className="h-8 gap-1.5 px-3 text-xs"
                    onClick={() => {
                      setRefViewLang('zh');
                      setCopilotOpen(true);
                    }}
                  >
                    <Sparkles className="h-3.5 w-3.5" aria-hidden />AI 起草回复
                  </Button>
                ) : null}
                {canReplyCurrent ? (
                  <>
                    <Button variant="outline" size="sm" className="h-8 gap-1.5 px-2.5 text-xs" onClick={() => openReply()}>
                      <Send className="h-3.5 w-3.5" aria-hidden />写回复
                    </Button>
                    {replyCopies.length > 0 && <Button variant="outline" size="sm" className="h-8 px-2.5 text-xs" onClick={() => openReply(true)}>{t('mail.replyAll')}</Button>}
                  </>
                ) : detail.mail.direction === 'inbound' && detail.mail.mailboxUserId && !ownsMailbox ? (
                  <Badge variant="warning">请由邮箱所属业务员回复</Badge>
                ) : null}
                {detail.mail.direction === 'inbound' && (
                  <Button variant="ghost" size="sm" className="h-8 px-2 text-xs" disabled={busy} onClick={() => void action(() => apiPost(`/mail/${detail.mail.id}/read`, { read: !detail.mail.read }), detail.mail.read ? '已标记为未读' : '已标记为已读')}>
                    {detail.mail.read ? '标未读' : '标已读'}
                  </Button>
                )}
                {!readOnly && detail.mail.direction === 'inbound' && <InboundSpecifications key={detail.mail.id} kind="mail" id={detail.mail.id} />}
                {unlinkedInbound && ownsMailbox && !readOnly && (
                  <Button size="sm" className="h-8 text-xs" disabled={busy} onClick={() => setClaim({ id: detail.mail.id, sender: detail.mail.from })}>
                    <UserPlus className="mr-1 h-3.5 w-3.5" aria-hidden />{t('mail.claimCustomer')}
                  </Button>
                )}
                <Button variant="ghost" size="sm" className="h-8 px-2 text-xs text-muted-foreground" onClick={() => setAgentOpen(true)}>
                  <MailSearch className="mr-1 h-3.5 w-3.5" aria-hidden />会话助理
                </Button>
                {detail.mail.status && ['scheduled', 'queued', 'retrying'].includes(detail.mail.status) && <Button variant="outline" size="sm" className="h-8 text-xs" disabled={busy} onClick={() => setCancelConfirmOpen(true)}>取消发送</Button>}
                {detail.customer && ((detail.mail.status === 'failed' && !detail.mail.needsReview) || detail.mail.status === 'cancelled') && <Button size="sm" className="h-8 text-xs" disabled={busy} onClick={() => void action(async () => { setResend(await apiGet<DevelopmentLetter>(`/letters/${detail.mail.id}`)); })}>{detail.mail.status === 'cancelled' ? '重新编辑发送' : '编辑并重新发送'}</Button>}
                {admin && detail.mail.needsReview && <><Button variant="outline" size="sm" className="h-8 text-xs" onClick={() => setResolve('sent')}>确认已发出</Button><Button variant="outline" size="sm" className="h-8 text-xs" onClick={() => setResolve('not_sent')}>确认未发出</Button></>}
              </div>
            </div>

            {detail.mail.needsReview ? (
              <div role="status" className="rounded-md border border-amber-300/80 bg-amber-50/70 px-3 py-2 text-xs text-amber-900 dark:border-amber-400/30 dark:bg-amber-400/10 dark:text-amber-200">
                <p className="font-semibold">请确认这封邮件是否已发出 · 确认前不会重发</p>
                <p className="mt-0.5 text-muted-foreground">
                  {admin
                    ? '请先在发件邮箱的「已发送」中核对，再点上方「确认已发出」或「确认未发出」。'
                    : '请先检查你的发件邮箱是否已发出，并联系管理员确认结果（确认前系统不会自动重发）。'}
                </p>
              </div>
            ) : null}

            {canLink && customerPicker}

            {detail.thread.map(mail => (
              <article key={mail.id} className="space-y-3 border-b border-border py-3.5 first:pt-0 last:border-0">
                <header className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-muted text-[10px] font-semibold text-muted-foreground" aria-hidden>
                      {initialsOf(mail.direction === 'inbound' ? (mail.fromName || mail.from) : mail.to.join(', '))}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-[0.8125rem] font-medium">{mail.direction === 'inbound' ? (mail.fromName || mail.from) : `发件人：${mail.from}`}</p>
                      <p className="truncate text-[11px] text-muted-foreground">{formatDateTime(mail.sentAt)} · 收件人 {mail.to.join(', ') || '—'}{mail.cc.length > 0 ? ` · 抄送 ${mail.cc.join(', ')}` : ''}</p>
                      {Boolean(mail.bcc?.length) && <p className="break-all text-xs text-muted-foreground">{t('mail.blindCopy')} · {mail.bcc?.join(', ')}</p>}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <StatusChip status={mail.status} needsReview={mail.needsReview} />
                  </div>
                </header>

                {mail.partialDelivery ? (
                  <p role="status" className="rounded-md bg-amber-50/70 px-3 py-2 text-xs text-amber-900 dark:bg-amber-400/10 dark:text-amber-200">
                    {t('mail.partialDelivery', mail.partialDelivery)}
                  </p>
                ) : mail.needsReview ? (
                  <p role="status" className="rounded-md bg-amber-50/70 px-3 py-2 text-xs text-amber-900 dark:bg-amber-400/10 dark:text-amber-200">
                    请确认这封邮件是否已发出 · 确认前不会重发{mail.error ? `（${mail.error}）` : ''}
                  </p>
                ) : mail.error ? (
                  <p role="status" className="rounded-md bg-destructive/5 px-3 py-2 text-xs text-destructive">{mail.error}</p>
                ) : null}
                {mail.scheduledAt && <p className="text-[11px] text-muted-foreground">定时时间：{formatDateTime(mail.scheduledAt)}</p>}
                {mail.status === 'retrying' && <p className="text-[11px] text-muted-foreground">下次重试：{formatDateTime(mail.nextAttemptAt)} · 已尝试 {mail.attempts} 次</p>}

                {mail.direction === 'outbound' && ['sent', 'opened'].includes(mail.status || '') && <MailInteractionSummary sentAt={mail.sentAt} tracking={mail.tracking} detailed />}

                <BilingualMailBody
                  subject={mail.subject || ''}
                  html={mail.html}
                  text={mail.text}
                  translation={translations[mail.id]}
                  translating={Boolean(translatingIds[mail.id])}
                  bilingualActive={!bilingualHidden[mail.id]}
                  onToggleBilingual={() => toggleTranslateMail(mail)}
                  onRetryTranslate={() => void requestTranslateMail(mail, true)}
                  translationError={translationErrors[mail.id]}
                />

                {mail.attachments.length > 0 && mail.direction === 'inbound' ? (
                  <MailAttachmentSpecAction mailId={mail.id} attachments={mail.attachments} />
                ) : null}

                {mail.attachments.map(a => <div key={a.id} className="flex flex-wrap items-center gap-2 rounded-md border border-border bg-surface/70 px-3 py-2 text-xs">
                  <Paperclip className="h-3.5 w-3.5 text-muted-foreground" aria-hidden />
                  <span className="min-w-0 break-all">{a.name} · {Math.ceil(a.size / 1024)} KB</span>
                  {a.blocked ? <span className="text-destructive">{a.blocked}</span> : <Button variant="outline" size="sm" className="ml-auto" disabled={busy} onClick={() => void action(() => downloadFile(`/mail/${mail.id}/attachments/${a.id}`, a.name))}>下载</Button>}
                </div>)}

                <details className="text-[11px] text-muted-foreground">
                  <summary className="cursor-pointer py-1">邮件标识与发送记录</summary>
                  <div className="space-y-1 pt-1">
                    <p className="break-all">邮件编号：{mail.messageId || '未提供'}</p>
                    {mail.inReplyTo && <p className="break-all">回复引用：{mail.inReplyTo}</p>}
                    {mail.history?.map((h, i) => <p key={i}>{formatDateTime(h.at)} · {LETTER_STATUS_LABEL[h.status]} {h.error}</p>)}
                  </div>
                </details>
              </article>
            ))}
          </div>}
      </section>
      )}
    </div>
    <SendLetterDialog
      open={reply}
      onOpenChange={(v) => { setReply(v); if (!v) setReplySeed(null); }}
      customer={detail?.customer || null}
      reply={detail ? { id: detail.mail.id, subject: detail.mail.subject, from: detail.mail.from, cc: replyAll ? replyCopies : undefined } : undefined}
      initialDraft={replySeed ? { analysisId: '', subject: replySeed.subject, content: replySeed.content } : null}
      onSent={() => { void refresh(); void loadDetail(); }}
    />
    <ConfirmDialog
      open={Boolean(claim)}
      onOpenChange={open => { if (!open) setClaim(null); }}
      title={t('mail.claimCustomer')}
      description={claim ? t('mail.claimConfirm', { sender: claim.sender }) : undefined}
      confirmText={t('mail.claimCustomer')}
      loading={busy}
      onConfirm={async () => {
        if (!claim) return;
        await action(async () => {
          await apiPost(`/mail/${claim.id}/claim-customer`);
          setClaim(null);
        }, t('mail.claimDone'));
      }}
    />
    <Dialog open={quickPasteOpen} onOpenChange={setQuickPasteOpen}>
      <DialogContent className="flex h-[86vh] max-w-[1160px] w-[94vw] flex-col overflow-hidden p-0">
        <DialogHeader className="sr-only">
          <DialogTitle>多渠道询盘快贴工作台（WhatsApp / 阿里 / IG / 邮件）</DialogTitle>
        </DialogHeader>
        <DialogBody className="flex min-h-0 flex-1 flex-col overflow-hidden p-0">
          <MailCopilotPane mode="multichannel" />
        </DialogBody>
      </DialogContent>
    </Dialog>
    <SendLetterDialog open={!!resend} onOpenChange={v => { if (!v) setResend(null); }} customer={detail?.customer || null} letter={resend} onSent={() => { void refresh(); void loadDetail(); }} />
    <SendLetterDialog open={compose && !!selectedCustomer} onOpenChange={v => { if (!v) { setCompose(false); setSelectedCustomer(null); } }} customer={selectedCustomer} onSent={() => { void refresh(); }} />
    <SendLetterDialog
      open={followupOpen}
      onOpenChange={(v) => { setFollowupOpen(v); if (!v) { setFollowupCustomer(null); setFollowupSeed(null); } }}
      customer={followupCustomer}
      initialDraft={followupSeed}
      onSent={() => { void refresh(); }}
    />
    <ConfirmDialog
      open={!!mailPlan}
      onOpenChange={(next) => { if (!next) setMailPlan(null); }}
      title="从邮件建客户"
      description={mailPlan
        ? mailPlan.totals.create > 0
          ? `将新建 ${mailPlan.items.filter(i => i.action === 'create').length} 个客户，关联 ${mailPlan.totals.mails} 封邮件；供应商、平台通知、已在线索池的会跳过。客户状态记为「已联系」，来源标为「邮件来访」。`
          : '暂时没有可建的客户：剩下的未关联来信都是供应商/账务往来、平台通知，或者已经在线索池里了。'
        : ''}
      confirmText={mailPlan && mailPlan.totals.create > 0 ? '建这些客户' : '关闭'}
      loading={mailPlanBusy}
      onConfirm={mailPlan && mailPlan.totals.create > 0 ? runMailImport : () => setMailPlan(null)}
    >
      {mailPlan && mailPlan.totals.create > 0 ? (
        <div className="max-h-72 overflow-auto rounded-xl border border-border/70">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 bg-surface text-muted-foreground">
              <tr><th className="p-2">公司 / 联系人</th><th className="p-2">邮箱</th><th className="p-2 text-right">来信</th><th className="p-2">处理</th></tr>
            </thead>
            <tbody>
              {mailPlan.items.filter(i => i.action === 'create' || i.action === 'link').map(item => (
                <tr key={item.key} className="border-t border-border/50">
                  <td className="p-2">{item.company || item.name}</td>
                  <td className="p-2 text-muted-foreground">{item.email}</td>
                  <td className="p-2 text-right tabular-nums">{item.mailCount}</td>
                  <td className="p-2">{item.action === 'create' ? '新建客户' : `挂到已有客户${item.reason ? `（${item.reason}）` : ''}`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      {mailPlan && (mailPlan.totals.skipSupplier || mailPlan.totals.skipSystem || mailPlan.totals.skipProspect) ? (
        <p className="text-xs text-muted-foreground">
          跳过：供应商/账务 {mailPlan.totals.skipSupplier} 封、平台通知 {mailPlan.totals.skipSystem} 封、已在线索池 {mailPlan.totals.skipProspect} 封
        </p>
      ) : null}
    </ConfirmDialog>
    <ConfirmDialog
      open={cancelConfirmOpen}
      onOpenChange={(v) => { if (!busy) setCancelConfirmOpen(v); }}
      title="确认取消这封待发邮件？"
      description="取消后不会发送给客户，状态会变为「已取消，未发送」。如需后续再发，随时可以重新编辑发送。"
      confirmText="确认取消"
      loading={busy}
      onConfirm={() => action(async () => { await apiPost(`/mail/${detail?.mail.id}/cancel`); setCancelConfirmOpen(false); }, '已取消发送，邮件未发出')}
    />
    <ConfirmDialog
      open={!!resolve}
      onOpenChange={v => { if (!v) setResolve(null); }}
      title="确认这封邮件是否已发出"
      description={resolve === 'sent'
        ? '请先在发件邮箱确认客户已收到或已发出。确认后会标记为「已发送」。'
        : '请先在发件邮箱确认这封邮件确实未发出。确认后，属于自动开发的邮件会自动重新检查并安排发送；其他邮件可以重新编辑发送。'}
      confirmText={resolve === 'sent' ? '确认已发出' : '确认未发出'}
      loading={busy}
      onConfirm={() => action(async () => {
        const res = await apiPost<{ autoFollowUp?: { recovered: boolean; mode?: 'resend' | 'regenerate' } }>(
          `/mail/${detail?.mail.id}/resolve`, { outcome: resolve },
        );
        setResolve(null);
        if (resolve === 'sent') {
          toast.success('已标记为已发送');
        } else if (res.autoFollowUp?.recovered) {
          toast.success('已确认未发出', {
            description: res.autoFollowUp.mode === 'resend'
              ? '系统会自动重新检查并安排发送，无需再操作。'
              : '系统正在重新准备这封邮件，稍后可在「自动开发」查看进度。',
          });
        } else {
          toast.success('已确认未发出', { description: '可以重新编辑发送，或稍后在「自动开发」中处理。' });
        }
      })}
    />
  </div>;
}
