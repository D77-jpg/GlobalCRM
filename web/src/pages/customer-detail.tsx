import {GlobalSiteInquiries} from '@/components/customers/globalsite-inquiries';
import {PendingDrafts} from '@/components/letters/pending-drafts';
import { OutreachSequenceDialog } from '@/components/customers/outreach-sequence-dialog';
import { DraftCleanupDialog } from '@/components/customers/draft-cleanup-dialog';
import {usePendingDrafts} from '@/hooks/use-pending-drafts';
import {CustomerAgreements} from '@/components/agent/customer-agreements';
import {CustomerWorkbenchSidebar} from '@/components/workbench/customer-workbench-sidebar';
import { CustomerMemoryReview } from '@/components/customers/customer-memory-review';
import { customerTextPatch } from '@/lib/customer-payload';
/**
 * 客户详情页
 * ------------------------------------------------------------------
 * 上半部分是客户完整档案，下半部分是该客户的开发信历史（产品主流程入口）。
 * URL 带 #letters 时自动滚动到历史区（从列表页「开发信数」徽章点进来）。
 */
import * as React from 'react';
import { useWorkspaceDirty } from '@/components/workspace/workspace-context';
import { useLocation, useParams, useSearchParams } from 'react-router-dom';
import { useWorkspaceNavigate as useNavigate } from '@/hooks/use-workspace-navigate';
import { useI18n } from '@/i18n';
import { toast } from 'sonner';
import { apiGet, apiPost, toErrorMessage } from '@/lib/api';
import { outreachComposerDraft } from '@/lib/outreach-composer';
import type { AgentCustomerAnalysis } from '@/types';
import type { AgentTask } from '@/components/agent/agent-tasks';
import {
  Activity,
  ArrowRightLeft,
  BadgeDollarSign,
  Boxes,
  Building2,
  CalendarClock,
  ChevronDown,
  ChevronUp,
  Clock,
  Contact,
  Eraser,
  Facebook,
  Flag,
  FolderTree,
  Globe,
  Hash,
  Instagram,
  Layers,
  Linkedin,
  Loader2,
  Mail,
  MapPin,
  MessageCircle,
  MessageSquare,
  MessageSquareText,
  NotebookText,
  Package,
  Pencil,
  Phone,
  Search,
  Send,
  Sparkles,
  Star,
  Tag,
  Tags,
  Trash2,
  TriangleAlert,
  User,
  UserX,
} from 'lucide-react';
import { PageHeader } from '@/components/common/page-header';
import { ConfirmDialog } from '@/components/common/confirm-dialog';
import { ErrorState, InlineLoader } from '@/components/common/empty-state';
import { CustomerStatusBadge } from '@/components/common/status-badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/separator';
import { EditableInfoRow } from '@/components/customers/editable-info-row';
import { CustomerActivity } from '@/components/customers/customer-activity';
import { FollowUpDialog, type FollowUpActionTab } from '@/components/customers/follow-up-dialog';
import { CustomerHandoffDialog } from '@/components/customers/customer-handoff-dialog';
import { CustomerAttachments } from '@/components/customers/customer-attachments';
import { CustomerQuotations } from '@/components/customers/customer-quotations';
import { CustomerActionHint } from '@/components/customers/customer-action-hint';
import { AccountDeals } from '@/components/customers/account-deals';
import { CustomerTradePanel } from '@/components/customers/customer-trade-panel';
import { SendLetterDialog } from '@/components/letters/send-letter-dialog';
import { LetterViewDialog } from '@/components/letters/letter-view-dialog';
import { LetterHistoryTable } from '@/components/letters/letter-history-table';
import { useCustomer, useCustomerLetters, useIndustries, useOwners } from '@/hooks/use-queries';
import { usePageTitle } from '@/hooks/use-ui';
import { useSalesAccess } from '@/hooks/use-sales-access';
import { useFollowUpStore } from '@/store/followup.store';
import { useCustomerStore } from '@/store/customer.store';
import { selectIsAdmin, useAuthStore } from '@/store/auth.store';
import { useLetterStore } from '@/store/letter.store';
import { useUiStore } from '@/store/ui.store';
import { countryInfo } from '@/lib/country';
import { CountryFlag } from '@/components/common/country-flag';
import { isCompanyOnlyCustomer, secondaryCompanyLabel } from '@/lib/customer-display';
import { formatDate, formatDateTime, formatRelative, getFollowUpState, initials, toInputDate } from '@/lib/format';
import { parseTagsText } from '@/lib/validators';
import { createClientId, readStorage, writeStorage } from '@/lib/utils';
import {
  CUSTOMER_LEAD_SOURCE_OPTIONS,
  CUSTOMER_PRIORITY_BADGE_CLASS,
  CUSTOMER_PRIORITY_OPTIONS,
  CUSTOMER_STATUS_LABEL,
  CUSTOMER_STATUS_VALUES,
  DEFAULT_PAGE_SIZE,
  EMAIL_PATTERN,
  ROUTES,
  STORAGE_KEYS,
} from '@/constants';
import type { Customer, CustomerInput, CustomerPriority, CustomerStatus, DevelopmentLetter } from '@/types';

/** 负责人 Select 里表示「未分配」的哨兵值（Radix 不允许 value=""） */
const OWNER_NONE = '__none__';
/** 来源 Select 里表示「未设置」的哨兵值（Radix 不允许 value=""） */
const SOURCE_NONE = '__none__';

/** 档案里的一行：图标 + 标签 + 值，值为空时显示占位符 */
function InfoRow({
  icon,
  label,
  value,
  href,
  className,
}: {
  icon: React.ReactNode;
  label: string;
  value?: string | null;
  href?: string;
  className?: string;
}): React.JSX.Element {
  const empty = !value;
  return (
    <div className={className}>
      <dt className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <span className="shrink-0" aria-hidden>
          {icon}
        </span>
        {label}
      </dt>
      <dd className="mt-1 break-words text-sm font-medium">
        {empty ? (
          <span className="font-normal text-muted-foreground">未填写</span>
        ) : href ? (
          <a
            href={href}
            target={href.startsWith('http') ? '_blank' : undefined}
            rel={href.startsWith('http') ? 'noreferrer noopener' : undefined}
            className="text-primary underline-offset-2 hover:underline"
          >
            {value}
          </a>
        ) : (
          value
        )}
      </dd>
    </div>
  );
}

/**
 * 联系字段的点击链接：
 * - 完整 URL（http/https）直接用；
 * - WhatsApp 号码（≥ 6 位数字）拼成 https://wa.me/<digits>；
 * - 其余只有用户名 / ID 的情况不强行拼接，避免生成错误链接（返回 undefined → 纯文本）。
 */
function contactHref(kind: 'whatsapp' | 'social', value?: string | null): string | undefined {
  const raw = value?.trim();
  if (!raw) return undefined;
  if (/^https?:\/\//i.test(raw)) return raw;
  if (kind === 'whatsapp') {
    const digits = raw.replace(/\D/g, '');
    if (digits.length >= 6) return `https://wa.me/${digits}`;
  }
  return undefined;
}

/** 页头的客户姓名：点击原地编辑，失焦 / 回车保存，Esc 放弃 */
function EditableCustomerName({
  name,
  onSave,
}: {
  name: string;
  onSave: (raw: string) => Promise<void>;
}): React.JSX.Element {
  const [editing, setEditing] = React.useState(false);
  const [draft, setDraft] = React.useState(name);
  const [saving, setSaving] = React.useState(false);
  useWorkspaceDirty(saving || editing && draft !== name);

  // 外部刷新（保存成功 / 重拉档案）后同步回展示值
  React.useEffect(() => {
    if (!editing) setDraft(name);
  }, [name, editing]);

  const commit = React.useCallback(async () => {
    if (saving) return;
    const trimmed = draft.trim();
    // 空姓名视为放弃修改（姓名为必填项）
    if (!trimmed) {
      setEditing(false);
      return;
    }
    if (trimmed === name) {
      setEditing(false);
      return;
    }
    setSaving(true);
    try {
      await onSave(trimmed);
      setEditing(false);
    } catch {
      // 错误提示已由 saveField 统一弹出；保持编辑态便于改后重试
    } finally {
      setSaving(false);
    }
  }, [draft, name, onSave, saving]);

  if (editing) {
    return (
      <span className="flex min-w-0 items-center gap-2">
        <Input
          autoFocus
          value={draft}
          maxLength={120}
          aria-label="客户姓名"
          disabled={saving}
          onChange={(event) => setDraft(event.target.value)}
          onFocus={(event) => event.currentTarget.select()}
          onBlur={() => void commit()}
          onKeyDown={(event) => {
            if (event.key === 'Escape') setEditing(false);
            if (event.key === 'Enter') {
              event.preventDefault();
              void commit();
            }
          }}
          className="h-9 w-44 text-base font-semibold sm:w-64"
        />
        {saving ? <Loader2 className="h-4 w-4 shrink-0 animate-spin text-muted-foreground" aria-hidden /> : null}
      </span>
    );
  }

  return (
    <button
      type="button"
      onClick={() => setEditing(true)}
      title="点击修改客户姓名"
      className="group/name -mx-1 flex min-w-0 items-center gap-1 rounded px-1 transition-colors hover:bg-muted/60"
    >
      <span className="min-w-0 truncate">{name}</span>
      <Pencil
        className="h-3 w-3 shrink-0 text-muted-foreground opacity-0 transition group-hover/name:opacity-100"
        aria-hidden
      />
    </button>
  );
}

export function CustomerDetailPage(): React.JSX.Element {
  const { t } = useI18n();
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const fetchFollowUps = useFollowUpStore(state => state.fetchFollowUps);
  const fetchTimeline = useFollowUpStore(state => state.fetchTimeline);
  const location = useLocation();
  const lettersAnchor = React.useRef<HTMLDivElement | null>(null);

  const { data: customer, loading, error, run: reloadCustomer } = useCustomer(id);
  usePageTitle(customer?.name ?? '客户详情');

  // 严格分配制：负责人字段仅管理员可见
  const isAdmin = useAuthStore(selectIsAdmin);

  // 编辑弹窗的行业 / 负责人候选，与列表页共用同一份 store 数据
  useIndustries();
  const canHandoff = useSalesAccess();
  useOwners(canHandoff);
  const industries = useCustomerStore((state) => state.industries);
  const owners = useCustomerStore((state) => state.owners);
  const patchLocal = useCustomerStore((state) => state.patchLocal);
  const updateCustomer = useCustomerStore((state) => state.updateCustomer);
  const deleteCustomer = useCustomerStore((state) => state.deleteCustomer);
  const customerMutating = useCustomerStore((state) => state.mutating);

  const deleteLetter = useLetterStore((state) => state.deleteLetter);
  const letterBusy = useLetterStore((state) => state.sending);

  /* ---------------------------- 开发信分页（页面私有状态） ---------------------------- */

  const [letterPage, setLetterPage] = React.useState(1);
  const [letterLimit, setLetterLimit] = React.useState(DEFAULT_PAGE_SIZE);

  const lettersQuery = useCustomerLetters(id, { page: letterPage, limit: letterLimit });
  // run 引用稳定，单独取出来放进依赖，避免每次渲染都重建回调
  const reloadLetters = lettersQuery.run;
  const pendingDrafts = usePendingDrafts(id);
  const refreshDrafts = pendingDrafts.refresh;

  /* ---------------------------- 弹窗状态 ---------------------------- */

  const [sendOpen, setSendOpen] = React.useState(false);
  const [actionDrawerOpen, setActionDrawerOpen] = React.useState(false);
  const [actionDrawerTab, setActionDrawerTab] = React.useState<FollowUpActionTab>('email');
  const [sequenceOpen, setSequenceOpen] = React.useState(false);
  const [cleanupOpen, setCleanupOpen] = React.useState(false);
  const [handoffOpen, setHandoffOpen] = React.useState(false);
  const [quickGenerating, setQuickGenerating] = React.useState(false);
  const [enrichingContact, setEnrichingContact] = React.useState(false);
  const [composeDraft, setComposeDraft] = React.useState<{ analysisId: string; subject: string; content: string; outreachStep?: number } | null>(null);
  const [searchParams, setSearchParams] = useSearchParams();
  const composeAnalysisId = searchParams.get('composeAnalysis');
  React.useEffect(() => { setComposeDraft(null); setSendOpen(false); }, [id]);
  React.useEffect(() => {
    if (!customer?.id || !composeAnalysisId || !/^[a-f\d]{24}$/i.test(composeAnalysisId)) return;
    let active = true;
    void apiGet<AgentCustomerAnalysis>(`/agent/customer-analyses/${composeAnalysisId}`).then(analysis => {
      if (!active) return;
      setComposeDraft(outreachComposerDraft(analysis, customer.id));
      setResendTarget(null); setSendOpen(true);
      setSearchParams(current => { const next = new URLSearchParams(current); next.delete('composeAnalysis'); return next; }, { replace: true });
    }).catch(error => { if (active) toast.error('草稿无法打开', { description: toErrorMessage(error, '请重新生成或检查客户权限') }); });
    return () => { active = false; };
  }, [customer?.id, composeAnalysisId, setSearchParams]);
  const [resendTarget, setResendTarget] = React.useState<DevelopmentLetter | null>(null);
  const outreachTaskId=searchParams.get('outreachTask');
  React.useEffect(()=>{
    if(!customer?.id || !outreachTaskId || !/^[a-f\d]{24}$/i.test(outreachTaskId)) return;
    let active=true;
    void apiGet<{customerId?:string;draftId?:string;staleDraftId?:string;status:string}>(`/agent/tasks/${outreachTaskId}`).then(async task=>{
      const draftId=task.draftId??task.staleDraftId;
      if(task.customerId!==customer.id || !draftId || task.status!=='awaiting_review') throw new Error('任务草稿与当前客户不匹配或状态已变化');
      const letter=await apiGet<DevelopmentLetter>(`/letters/${draftId}`);
      if(!active)return;
      if(letter.customerId!==customer.id || letter.status!=='draft') throw new Error('草稿状态已变化，请刷新任务');
      if(!task.draftId&&task.staleDraftId)toast.warning('这份草稿写于资料变更之前',{description:'发送前请重新核对依据，或回到任务里重新准备。'});
      setComposeDraft(null);setResendTarget(letter);setSendOpen(true);
      setSearchParams(current=>{const next=new URLSearchParams(current);next.delete('outreachTask');return next;},{replace:true});
    }).catch(error=>{if(active)toast.error('任务草稿无法打开',{description:toErrorMessage(error,'请检查权限与草稿状态')});});
    return()=>{active=false;};
  },[customer?.id,outreachTaskId,setSearchParams]);
  const knowledgeDraftId=searchParams.get('knowledgeDraft');
  React.useEffect(()=>{
    if(!customer?.id||!knowledgeDraftId||!/^[a-f\d]{24}$/i.test(knowledgeDraftId))return;
    let active=true;
    void apiGet<DevelopmentLetter>('/letters/'+knowledgeDraftId).then(letter=>{
      if(!active)return;
      if(letter.customerId!==customer.id||letter.status!=='draft')throw new Error('草稿与当前客户不匹配或状态已变化');
      setComposeDraft(null);setResendTarget(letter);setSendOpen(true);
      setSearchParams(current=>{const next=new URLSearchParams(current);next.delete('knowledgeDraft');return next;},{replace:true});
    }).catch(error=>{if(active)toast.error('草稿无法打开',{description:toErrorMessage(error)});});
    return()=>{active=false;};
  },[customer?.id,knowledgeDraftId,setSearchParams]);
  const [viewTarget, setViewTarget] = React.useState<DevelopmentLetter | null>(null);
  const [viewOpen, setViewOpen] = React.useState(false);
  const openLetterById = React.useCallback(async (letterId: string) => {
    const cached = lettersQuery.data?.items.find((letter) => letter.id === letterId);
    if (cached) {
      setViewTarget(cached);
      setViewOpen(true);
      return;
    }
    try {
      const letter = await apiGet<DevelopmentLetter>(`/letters/${letterId}`);
      setViewTarget(letter);
      setViewOpen(true);
    } catch (caught) {
      toast.error('开发信无法打开', { description: toErrorMessage(caught, '请检查权限或稍后重试') });
    }
  }, [lettersQuery.data?.items]);
  const [deleteLetterTarget, setDeleteLetterTarget] = React.useState<DevelopmentLetter | null>(null);
  const [deleteCustomerOpen, setDeleteCustomerOpen] = React.useState(false);
  const [detailTab, setDetailTab] = React.useState<'overview' | 'profile' | 'letters' | 'quotes' | 'files'>('overview');
  const openDeals = searchParams.get('deals') === '1';
  React.useEffect(() => {
    if (openDeals) setDetailTab('quotes');
  }, [openDeals, id]);
  const [copilotTab, setCopilotTab] = React.useState<'advisor' | 'workbench'>('advisor');
  const [notesExpanded, setNotesExpanded] = React.useState(true);
  const openAgentWithPrompt = useUiStore((s) => s.openAgentWithPrompt);
  const setAgentOpen = useUiStore((s) => s.setAgentOpen);
  // 常用联系资料和跟进安排保持可见，补充档案的展开状态按浏览器记住
  const [infoExpanded, setInfoExpanded] = React.useState(() =>
    readStorage<boolean>(STORAGE_KEYS.customerInfoExpanded, false),
  );

  const toggleInfoExpanded = React.useCallback(() => {
    setInfoExpanded((prev) => {
      writeStorage(STORAGE_KEYS.customerInfoExpanded, !prev);
      return !prev;
    });
  }, []);

  /** 发信 / 重发成功后：刷新客户档案与开发信历史 */
  const refreshAll = React.useCallback(async () => {
    refreshDrafts();
    await Promise.all([reloadCustomer(), reloadLetters()]);
  }, [reloadCustomer, reloadLetters, refreshDrafts]);

  /** 客户详情页的一键首封：后台准备草稿，完成后直接打开审核 */
  const quickGeneration = React.useRef<AbortController | null>(null);
  React.useEffect(() => {
    setQuickGenerating(false);
    return () => quickGeneration.current?.abort();
  }, [id]);
  const quickGenerate = React.useCallback(async () => {
    if (!customer || quickGenerating) return;
    const controller = new AbortController();
    quickGeneration.current = controller;
    setQuickGenerating(true);
    const requestKey = createClientId();
    try {
      const task = await apiPost<AgentTask>(`/agent/customers/${customer.id}/outreach-task`, { requestKey }, { signal: controller.signal });
      toast.info('已开始生成首封开发信', { description: '完成后会自动打开草稿供你审核' });
      let current = task;
      for (let attempt = 0; attempt < 90; attempt += 1) {
        if (attempt > 0) await new Promise((resolve) => setTimeout(resolve, 2000));
        if (controller.signal.aborted) return;
        current = await apiGet<AgentTask>(`/agent/tasks/${task.id}`, { signal: controller.signal });
        const draftId = current.draftId ?? current.staleDraftId;
        if (current.status === 'awaiting_review' && draftId) {
          if (!current.draftId && current.staleDraftId) {
            toast.warning('草稿基于较早资料生成', { description: '发送前请重新核对依据' });
          }
          const letter = await apiGet<DevelopmentLetter>(`/letters/${draftId}`, { signal: controller.signal });
          if (controller.signal.aborted) return;
          if (letter.customerId !== customer.id || letter.status !== 'draft') throw new Error('草稿与当前客户不匹配或状态已变化');
          setComposeDraft(null);
          setResendTarget(letter);
          setSendOpen(true);
          refreshDrafts();
          await reloadLetters();
          toast.success('首封开发信草稿已生成', { description: '已保存为草稿，尚未发送' });
          return;
        }
        if (current.status === 'failed' || current.status === 'cancelled') {
          throw new Error(current.error?.message || '任务没有完成，请稍后重试');
        }
        if (current.status === 'waiting_input') {
          throw new Error(current.error?.message || '任务需要补充资料，请到销售助手中查看');
        }
      }
      throw new Error('生成时间较长，请到销售助手的任务中查看');
    } catch (cause) {
      if (!controller.signal.aborted) toast.error('首封开发信生成失败', { description: toErrorMessage(cause, '请稍后重试') });
    } finally {
      if (quickGeneration.current === controller && !controller.signal.aborted) setQuickGenerating(false);
    }
  }, [customer, quickGenerating, refreshDrafts, reloadLetters]);

  // 发信结果里带了最新的 customer，可先局部更新列表缓存，返回时不闪烁
  const handleSent = React.useCallback(
    (result: { customer: Customer }) => {
      if (id && result.customer) patchLocal(id, result.customer);
      void Promise.all([refreshAll(),
        ...(id ? [fetchFollowUps(id), fetchTimeline(id)] : [])]);
    },
    [id, patchLocal, refreshAll, fetchFollowUps, fetchTimeline],
  );

  /* ---------------------------- 行内编辑保存 ---------------------------- */

  // 文本字段显式传空串表示清空，未传字段保持原值；
  // 日期 / 负责人 / 标签的清除传 null / []。保存后重拉档案，
  // 以同步负责人摘要、更新时间、状态徽章与页头姓名。
  const saveField = React.useCallback(
    async (patch: Partial<CustomerInput>) => {
      if (!id) return;
      if (Object.keys(patch).length === 0) return;
      try {
        await updateCustomer(id, patch);
        await reloadCustomer();
      } catch (cause) {
        const message = cause instanceof Error ? cause.message : '保存失败，请稍后重试';
        toast.error('保存失败', { description: message });
        throw cause instanceof Error ? cause : new Error(message);
      }
    },
    [id, updateCustomer, reloadCustomer],
  );

  /** 普通文本字段：清空后保存空串，避免旧内容恢复 */
  const textSaver = React.useCallback(
    (field: keyof CustomerInput) => async (raw: string) => {
      await saveField(customerTextPatch(field, raw));
    },
    [saveField],
  );

  const saveEmail = React.useCallback(
    async (raw: string) => {
      const trimmed = raw.trim().toLowerCase();
      await saveField({ email: trimmed });
    },
    [saveField],
  );

  const saveName = React.useCallback(async (raw: string) => saveField({ name: raw.trim() }), [saveField]);

  const savePriority = React.useCallback(
    async (raw: string) => saveField({ priority: raw as CustomerPriority }),
    [saveField],
  );

  const saveOwner = React.useCallback(
    async (raw: string) => saveField({ ownerId: raw === OWNER_NONE ? null : raw }),
    [saveField],
  );

  const saveLeadSource = React.useCallback(
    async (raw: string) => saveField({ leadSource: raw === SOURCE_NONE ? '' : raw }),
    [saveField],
  );

  const saveFollowUpDate = React.useCallback(
    async (raw: string) => saveField({ nextFollowUpAt: raw.trim() ? raw.trim() : null }),
    [saveField],
  );

  const saveTags = React.useCallback(async (raw: string) => saveField({ tags: parseTagsText(raw) }), [saveField]);

  const validateEmail = React.useCallback((raw: string) => {
    const trimmed = raw.trim();
    return trimmed && !EMAIL_PATTERN.test(trimmed) ? '邮箱格式不正确' : null;
  }, []);

  // 来源选项：预置规范来源；当前值是自定义（如 Excel 导入的「Dubai Exhibition」）时追加，避免编辑时丢失
  const leadSourceOptions = React.useMemo(() => {
    const current = customer?.leadSource?.trim();
    if (current && !CUSTOMER_LEAD_SOURCE_OPTIONS.some((option) => option.value === current)) {
      return [...CUSTOMER_LEAD_SOURCE_OPTIONS, { value: current, label: `${current}（自定义）` }];
    }
    return CUSTOMER_LEAD_SOURCE_OPTIONS;
  }, [customer?.leadSource]);

  // 负责人选项（仅管理员可见该行）：未分配哨兵 + 用户集合
  const ownerOptions = React.useMemo(
    () => [
      { value: OWNER_NONE, label: '未分配' },
      ...owners.map((owner) => ({ value: owner.id, label: owner.name })),
    ],
    [owners],
  );

  /* ---------------------------- #letters 锚点 ---------------------------- */

  const { hash, key: navigationKey } = location;
  const loadedCustomerId = customer?.id;
  React.useEffect(() => {
    if (hash === '#letters') {
      setDetailTab('letters');
    } else if (hash === '#globalsite-inquiries') {
      setDetailTab('overview');
    } else if (hash === '#account-deals') {
      setDetailTab('quotes');
    }
  }, [hash]);

  React.useEffect(() => {
    if (hash !== '#letters' || detailTab !== 'letters' || loading || !id || loadedCustomerId !== id) return;
    const frame = window.requestAnimationFrame(() => {
      const target = lettersAnchor.current;
      const main = target?.closest<HTMLElement>('#workspace-main');
      if (!target || !main) return;
      const top = target.getBoundingClientRect().top - main.getBoundingClientRect().top
        + main.scrollTop - main.clientTop - 16;
      main.scrollTo({ top, behavior: 'instant' });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [hash, detailTab, id, loadedCustomerId, loading, navigationKey]);

  /* ---------------------------- 动作 ---------------------------- */

  const openResend = React.useCallback((letter: DevelopmentLetter) => {
    setViewOpen(false);
    if(letter.status==='draft'){navigate('/customers/'+letter.customerId+'?knowledgeDraft='+letter.id);return;}
    setResendTarget(letter);
    setSendOpen(true);
  }, [navigate]);

  const confirmDeleteLetter = React.useCallback(async () => {
    if (!deleteLetterTarget) return;
    try {
      await deleteLetter(deleteLetterTarget.id);
      refreshDrafts();
      toast.success('开发信记录已删除');
      setDeleteLetterTarget(null);
      setViewOpen(false);
      await Promise.all([reloadCustomer(), reloadLetters()]);
    } catch (caught) {
      toast.error('删除失败', { description: caught instanceof Error ? caught.message : String(caught) });
    }
  }, [deleteLetterTarget, deleteLetter, reloadCustomer, reloadLetters, refreshDrafts]);

  const confirmDeleteCustomer = React.useCallback(async () => {
    if (!id) return;
    try {
      await deleteCustomer(id);
      toast.success(t('customers.archived'));
      setDeleteCustomerOpen(false);
      navigate(ROUTES.customers, { replace: true });
    } catch (caught) {
      toast.error('删除失败', { description: caught instanceof Error ? caught.message : String(caught) });
    }
  }, [id, deleteCustomer, navigate, t]);

  /* ---------------------------- 渲染分支 ---------------------------- */

  if (loading && !customer) {
    return (
      <div className="workspace-page">
        <Skeleton className="h-9 w-56" />
        <Card>
          <CardContent className="p-5">
            <InlineLoader label="正在加载客户信息…" />
          </CardContent>
        </Card>
      </div>
    );
  }

  if (error || !customer) {
    return (
      <div className="workspace-page">
        <PageHeader title="客户详情" backTo={ROUTES.customers} backLabel="返回客户列表" />
        <Card>
          <ErrorState
            title="客户不存在或已被删除"
            description={error ?? '请返回列表重新选择一位客户'}
            onRetry={() => {
              if (id) void reloadCustomer();
              else navigate(ROUTES.customers);
            }}
            retrying={loading}
          />
        </Card>
      </div>
    );
  }

  // 客户名与公司名相同时（潜客转客户、无联系人）不重复展示公司，并提示未填联系人
  const companyOnly = isCompanyOnlyCustomer(customer);
  const companyText = secondaryCompanyLabel(customer) || (companyOnly ? '' : '未填写公司');

  const letters = lettersQuery.data?.items ?? [];
  const letterTotal = lettersQuery.data?.total ?? 0;
  const letterTotalPages = lettersQuery.data?.totalPages ?? 0;

  // Deterministic 4-dimension relationship health calculation from real customer data
  const profileCompleteness = Math.min(
    100,
    [customer.email, customer.company, customer.country, customer.industry, customer.website || customer.phone]
      .filter(Boolean).length * 20,
  );
  const communicationScore = customer.letterCount > 0 ? Math.min(100, 45 + customer.letterCount * 15) : customer.lastContactAt ? 40 : 15;
  const requirementClarity = Math.min(
    100,
    20 + [customer.interestedProducts, customer.expectedQuantity, customer.targetPrice, customer.moq].filter(Boolean).length * 20,
  );
  const stageScoreMap: Record<string, number> = {
    pending: 25, contacted: 42, replied: 65, interested: 76, quoting: 84, negotiating: 92, won: 100, lost: 10,
  };
  const stageMomentum = typeof customer.intentScore === 'number' ? customer.intentScore : (stageScoreMap[customer.status] ?? 30);
  const healthOverall = Math.round((profileCompleteness + communicationScore + requirementClarity + stageMomentum) / 4);

  return (
    <div className="workspace-page">
      {/* Executive Customer 360° Identity Header + View Tabs */}
      <section className="panel p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3.5">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="-ml-2 h-7 px-2 text-xs text-muted-foreground hover:text-foreground"
            onClick={() => navigate(ROUTES.customers)}
          >
            ← 返回客户列表
          </Button>
          <div className="flex flex-wrap items-center gap-2">
            {canHandoff ? (
              <Button type="button" variant="outline" size="sm" onClick={() => setHandoffOpen(true)}>
                <ArrowRightLeft className="h-3.5 w-3.5" aria-hidden />
                转交跟进
              </Button>
            ) : null}
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => navigate(`${ROUTES.quotations}?customerId=${customer.id}`)}
            >
              <BadgeDollarSign className="h-3.5 w-3.5" aria-hidden />
              创建报价
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button type="button" variant="outline" size="sm" disabled={quickGenerating}>
                  {quickGenerating ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <Sparkles className="h-3.5 w-3.5" aria-hidden />}
                  {quickGenerating ? '生成中…' : '生成草稿'}
                  <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" aria-hidden />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-52">
                <DropdownMenuItem onSelect={() => void quickGenerate()} disabled={quickGenerating}>
                  <Sparkles className="h-4 w-4" aria-hidden />
                  快捷生成首封
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => { setResendTarget(null); setSendOpen(true); }}>
                  <Send className="h-4 w-4" aria-hidden />
                  高级模板发信（占位符 / 定时 / 附件）
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => setSequenceOpen(true)} disabled={quickGenerating}>
                  <Layers className="h-4 w-4" aria-hidden />
                  补齐三封草稿
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => setCleanupOpen(true)} disabled={quickGenerating}>
                  <Eraser className="h-4 w-4" aria-hidden />
                  整理当前草稿
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => setDeleteCustomerOpen(true)} className="text-destructive focus:text-destructive">
                  <Trash2 className="h-4 w-4" aria-hidden />
                  {t('customers.archive')}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <Button
              type="button"
              size="sm"
              onClick={() => {
                setActionDrawerTab('email');
                setActionDrawerOpen(true);
              }}
            >
              <Send className="h-3.5 w-3.5" aria-hidden />
              跟进 / 发邮件
            </Button>
          </div>
        </div>

        <div className="flex flex-col gap-4 border-t border-border/75 pt-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex min-w-0 items-start gap-3.5">
            <span
              className="avatar-bubble flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-border text-sm font-bold"
              aria-hidden
            >
              {initials(customer.name)}
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="min-w-0 text-xl font-semibold leading-tight tracking-[-0.025em] text-foreground sm:text-2xl">
                  <EditableCustomerName name={customer.name} onSave={saveName} />
                </h1>
                <CustomerStatusBadge status={customer.status} />
                {customer.grade ? <Badge variant="secondary">{customer.grade} 级客户</Badge> : null}
                {customer.priority ? (
                  <Badge variant="outline" className={CUSTOMER_PRIORITY_BADGE_CLASS[customer.priority]}>
                    优先级 · {customer.priority === 'high' ? '高' : customer.priority === 'medium' ? '中' : '低'}
                  </Badge>
                ) : null}
              </div>
              <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-muted-foreground">
                {companyText ? <span className="font-medium text-foreground/85">{companyText}{customer.title ? ` · ${customer.title}` : ''}</span> : null}
                {companyOnly ? <span className="chip chip-muted"><UserX className="h-3 w-3" aria-hidden />未填联系人</span> : null}
                {customer.country ? (
                  <span className="inline-flex items-center gap-1">
                    <CountryFlag value={customer.country} />
                    {countryInfo(customer.country)?.name ?? customer.country}
                  </span>
                ) : null}
                {customer.industry ? (
                  <span className="inline-flex items-center gap-1">
                    <Building2 className="h-3 w-3" aria-hidden />
                    {customer.industry}
                  </span>
                ) : null}
                {customer.email ? (
                  <a href={`mailto:${customer.email}`} className="inline-flex items-center gap-1 text-foreground hover:underline">
                    <Mail className="h-3 w-3" aria-hidden />
                    {customer.email}
                  </a>
                ) : null}
              </div>
            </div>
          </div>

          <dl className="grid shrink-0 grid-cols-2 gap-x-6 gap-y-2 border-t border-border/75 pt-3 text-xs sm:grid-cols-4 lg:border-l lg:border-t-0 lg:pl-6 lg:pt-0">
            <div>
              <dt className="text-[11px] text-muted-foreground">跟进负责人</dt>
              <dd className="mt-0.5 font-semibold text-foreground">{customer.owner?.name || '未分配'}</dd>
            </div>
            <div>
              <dt className="text-[11px] text-muted-foreground">开发信</dt>
              <dd className="mt-0.5 font-semibold tabular-nums text-foreground">{customer.letterCount} 封</dd>
            </div>
            <div>
              <dt className="text-[11px] text-muted-foreground">最近联系</dt>
              <dd className="mt-0.5 font-semibold text-foreground">{customer.lastContactAt ? formatRelative(customer.lastContactAt) : '尚未联系'}</dd>
            </div>
            <div>
              <dt className="text-[11px] text-muted-foreground">下次跟进</dt>
              <dd className={`mt-0.5 font-semibold ${getFollowUpState(customer.nextFollowUpAt) === 'overdue' ? 'text-rose' : 'text-foreground'}`}>
                {customer.nextFollowUpAt ? formatDate(customer.nextFollowUpAt) : '未设置'}
              </dd>
            </div>
          </dl>
        </div>

        {/* Interactive Trade OS 8-Stage Deal Pipeline Stepper + Live Health Bar */}
        <div className="mt-4 flex flex-col gap-3 rounded-xl border border-border/80 bg-surface/55 px-3.5 py-2.5 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-center gap-1 overflow-x-auto pb-0.5 lg:pb-0" role="group" aria-label="商机推进阶段">
            {CUSTOMER_STATUS_VALUES.map((st: CustomerStatus, idx: number) => {
              const currentIdx = CUSTOMER_STATUS_VALUES.indexOf(customer.status);
              const isCurrent = customer.status === st;
              const isPassed = customer.status !== 'lost' && st !== 'lost' && idx < currentIdx;
              const activeStageClass: Record<CustomerStatus, string> = {
                pending: 'bg-slate-100 text-slate-800 ring-1 ring-slate-300/80 dark:bg-slate-800/70 dark:text-slate-200 dark:ring-slate-600/50',
                contacted: 'bg-sky-50 text-sky-800 ring-1 ring-sky-200 dark:bg-sky-500/15 dark:text-sky-200 dark:ring-sky-400/30',
                replied: 'bg-teal-50 text-teal-800 ring-1 ring-teal-200 dark:bg-teal-500/15 dark:text-teal-200 dark:ring-teal-400/30',
                interested: 'bg-amber-50 text-amber-800 ring-1 ring-amber-200 dark:bg-amber-500/15 dark:text-amber-200 dark:ring-amber-400/30',
                quoting: 'bg-orange-50 text-orange-800 ring-1 ring-orange-200 dark:bg-orange-500/15 dark:text-orange-200 dark:ring-orange-400/30',
                negotiating: 'bg-violet-50 text-violet-800 ring-1 ring-violet-200 dark:bg-violet-500/15 dark:text-violet-200 dark:ring-violet-400/30',
                won: 'bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-200 dark:ring-emerald-400/30',
                lost: 'bg-rose-50 text-rose-800 ring-1 ring-rose-200 dark:bg-rose-500/15 dark:text-rose-200 dark:ring-rose-400/30',
              };
              const stageDotClass: Record<CustomerStatus, string> = {
                pending: 'bg-slate-500',
                contacted: 'bg-sky-500',
                replied: 'bg-teal-500',
                interested: 'bg-amber-500',
                quoting: 'bg-orange-500',
                negotiating: 'bg-violet-500',
                won: 'bg-emerald-500',
                lost: 'bg-rose-500',
              };
              return (
                <React.Fragment key={st}>
                  {idx > 0 ? <span className="text-[10px] text-muted-foreground/45 select-none">›</span> : null}
                  <button
                    type="button"
                    onClick={() => {
                      if (!isCurrent) void saveField({ status: st });
                    }}
                    className={`inline-flex shrink-0 items-center gap-1.5 rounded-md px-2.5 py-1 text-[11.5px] transition-all ${
                      isCurrent
                        ? `font-semibold shadow-xs ${activeStageClass[st]}`
                        : isPassed
                          ? 'font-medium text-foreground/80 hover:bg-card/80'
                          : 'text-muted-foreground hover:bg-card/70 hover:text-foreground'
                    }`}
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        isCurrent
                          ? stageDotClass[st]
                          : isPassed
                            ? 'bg-emerald-500/75'
                            : 'bg-muted-foreground/30'
                      }`}
                      aria-hidden
                    />
                    {CUSTOMER_STATUS_LABEL[st]}
                  </button>
                </React.Fragment>
              );
            })}
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-1 border-t border-border/70 pt-2 text-[11px] lg:border-l lg:border-t-0 lg:pl-4 lg:pt-0">
            <span className="inline-flex items-center gap-1.5">
              <span className="text-muted-foreground">关系健康度</span>
              <strong className={`font-mono text-xs font-bold tabular-nums ${healthOverall >= 70 ? 'text-emerald-600 dark:text-emerald-400' : healthOverall >= 40 ? 'text-amber-600 dark:text-amber-400' : 'text-rose-600 dark:text-rose-400'}`}>
                {healthOverall}
              </strong>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="text-muted-foreground">资料完整度</span>
              <strong className="font-mono font-semibold tabular-nums text-foreground">{profileCompleteness}%</strong>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="text-muted-foreground">待审草稿</span>
              <strong className="font-mono font-semibold tabular-nums text-foreground">{pendingDrafts.total}</strong>
            </span>
          </div>
        </div>

        {/* Page-Level 360° Workspace View Tabs */}
        <nav aria-label="客户 360 视图切换" className="-mb-5 mt-3 flex items-center gap-5 overflow-x-auto border-t border-border/75 pt-0.5 text-xs">
          {([
            ['overview', '商机驾驶舱'],
            ['profile', '档案与采购需求'],
            ['letters', `开发信与草稿 (${letterTotal})`],
            ['quotes', '报价与交易'],
            ['files', '跟进记录与附件'],
          ] as const).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setDetailTab(key)}
              className={`inline-flex h-10 shrink-0 items-center border-b-2 px-1 font-medium transition-colors ${
                detailTab === key
                  ? 'border-foreground font-semibold text-foreground'
                  : 'border-transparent text-muted-foreground hover:text-foreground'
              }`}
            >
              {label}
            </button>
          ))}
        </nav>
      </section>

      {pendingDrafts.total > 0 || detailTab === 'letters' ? (
        <PendingDrafts feed={pendingDrafts} onOpenDraft={letter => navigate('/customers/' + customer.id + '?knowledgeDraft=' + letter.id)} busy={letterBusy} />
      ) : null}

      {/* ====================================================================
         TAB 1: 商机驾驶舱 — Unified Equal-Height 3-Pane Trade OS Cockpit
         ==================================================================== */}
      {detailTab === 'overview' ? (
        <div className="grid min-w-0 gap-4 xl:grid-cols-[296px_minmax(0,1fr)_336px] xl:items-stretch">
          {/* Column 1: Unified Continuous Customer Dossier Sheet (Zero Clipped Notes, Zero Bottom Blank Gap) */}
          <Card className="flex min-w-0 flex-col justify-between overflow-hidden">
            <div>
              <div className="flex items-center justify-between border-b border-border/75 px-4 py-3">
                <h2 className="text-sm font-semibold text-foreground">客户全息档案</h2>
                <button
                  type="button"
                  onClick={() => setDetailTab('profile')}
                  className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground"
                >
                  <Pencil className="h-3 w-3" aria-hidden />完整编辑
                </button>
              </div>

              <div className="space-y-4 p-4 text-xs">
                <dl className="divide-y divide-border/60">
                  {[
                    ['公司名称', customer.company || '未填写'],
                    ['联系邮箱', customer.email || '未填写'],
                    ['联系电话', customer.phone || '未填写'],
                    ['企业官网', customer.website || '未填写'],
                    ['所属行业', customer.industry || '未填写'],
                    ['国家/地区', customer.country ? countryInfo(customer.country)?.name ?? customer.country : '未填写'],
                    ['客户等级', customer.grade ? `${customer.grade} 级` : '未分级'],
                    ['客户来源', customer.leadSource || '未设置'],
                  ].map(([lbl, val]) => (
                    <div key={lbl} className="flex items-baseline justify-between gap-3 py-1.5 first:pt-0 last:pb-0">
                      <dt className="shrink-0 text-muted-foreground">{lbl}</dt>
                      <dd className="min-w-0 truncate text-right font-medium text-foreground" title={val}>{val}</dd>
                    </div>
                  ))}
                </dl>

                {customer.tags.length > 0 ? (
                  <div className="border-t border-border/65 pt-3">
                    <p className="mb-1.5 text-[11px] font-medium text-muted-foreground">客户标签</p>
                    <div className="flex flex-wrap gap-1">
                      {customer.tags.map((tag) => (
                        <Badge key={tag} variant="secondary" className="font-normal">{tag}</Badge>
                      ))}
                    </div>
                  </div>
                ) : null}

                {/* Full Unclipped Notes Section with Expand/Collapse Toggle */}
                <div className="border-t border-border/65 pt-3">
                  <div className="mb-1.5 flex items-center justify-between">
                    <span className="text-[11px] font-medium text-muted-foreground">背景备注</span>
                    {customer.notes && customer.notes.length > 180 ? (
                      <button
                        type="button"
                        onClick={() => setNotesExpanded((v) => !v)}
                        className="text-[11px] font-medium text-foreground underline-offset-2 hover:underline"
                      >
                        {notesExpanded ? '收起' : '展开全部'}
                      </button>
                    ) : null}
                  </div>
                  {customer.notes ? (
                    <div
                      className={`whitespace-pre-line break-words rounded-lg border border-border/75 bg-surface/65 p-3 text-xs leading-relaxed text-foreground/90 ${
                        notesExpanded ? '' : 'line-clamp-4'
                      }`}
                    >
                      {customer.notes}
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setDetailTab('profile')}
                      className="w-full rounded-lg border border-dashed border-border px-3 py-2 text-left text-[11px] text-muted-foreground hover:border-foreground/30 hover:text-foreground"
                    >
                      + 点击补充客户背景与发现备注
                    </button>
                  )}
                </div>

                {/* Integrated Procurement Matrix inside the Same Sheet */}
                <div className="border-t border-border/65 pt-3">
                  <div className="mb-2 flex items-center justify-between">
                    <span className="text-[11px] font-medium text-muted-foreground">采购需求要素</span>
                    <button
                      type="button"
                      onClick={() => setDetailTab('profile')}
                      className="text-[11px] font-medium text-muted-foreground hover:text-foreground"
                    >
                      补充 →
                    </button>
                  </div>
                  <dl className="grid grid-cols-2 gap-2">
                    <div className="rounded-lg border border-border/60 bg-surface/60 p-2">
                      <dt className="text-[10.5px] text-muted-foreground">意向品类</dt>
                      <dd className="mt-0.5 truncate font-semibold text-foreground">{customer.interestedProducts || '待确认'}</dd>
                    </div>
                    <div className="rounded-lg border border-border/60 bg-surface/60 p-2">
                      <dt className="text-[10.5px] text-muted-foreground">预计数量</dt>
                      <dd className="mt-0.5 truncate font-semibold text-foreground">{customer.expectedQuantity || '待确认'}</dd>
                    </div>
                    <div className="rounded-lg border border-border/60 bg-surface/60 p-2">
                      <dt className="text-[10.5px] text-muted-foreground">目标单价</dt>
                      <dd className="mt-0.5 truncate font-semibold text-foreground">{customer.targetPrice || '待确认'}</dd>
                    </div>
                    <div className="rounded-lg border border-border/60 bg-surface/60 p-2">
                      <dt className="text-[10.5px] text-muted-foreground">关注 MOQ</dt>
                      <dd className="mt-0.5 truncate font-semibold text-foreground">{customer.moq || '待确认'}</dd>
                    </div>
                  </dl>
                  {customer.requirementNotes ? (
                    <p className="mt-2 whitespace-pre-line break-words rounded-lg bg-surface/50 p-2.5 text-xs leading-relaxed text-muted-foreground">
                      {customer.requirementNotes}
                    </p>
                  ) : null}
                </div>
              </div>
            </div>

            <div className="border-t border-border/75 bg-surface/45 px-4 py-2.5">
              <button
                type="button"
                onClick={() => setDetailTab('profile')}
                className="flex w-full items-center justify-between text-xs font-medium text-foreground hover:underline"
              >
                <span>管理社媒、时区与全部自定义字段</span>
                <span>→</span>
              </button>
            </div>
          </Card>

          {/* Column 2: Clean Stream — GlobalSite Inquiries + Follow-up Timeline + Recent Letters */}
          <div className="flex min-w-0 flex-col gap-4">
            {/* Always keep GlobalSiteInquiries mounted & visible on default load for real workflow + C3 UI test */}
            <GlobalSiteInquiries customerId={customer.id} onDraft={() => { void reloadLetters(); void refreshDrafts(); }} />

            {/* Customer Activity & Follow-up Timeline */}
            <div className="flex flex-1 flex-col">
              <CustomerActivity
                className="flex-1"
                customerId={customer.id}
                customer={customer}
                onCustomerChanged={() => { void reloadCustomer(); void reloadLetters(); }}
                onViewLetter={openLetterById}
                onOpenAdvancedLetter={() => { setResendTarget(null); setSendOpen(true); }}
              />
            </div>

            {/* Compact Recent Letters Preview */}
            {letters.length > 0 ? (
              <Card>
                <CardHeader className="flex-row items-center justify-between space-y-0 pb-3">
                  <div>
                    <CardTitle className="text-sm">最近开发信往来</CardTitle>
                    <CardDescription>共 {letterTotal} 封记录</CardDescription>
                  </div>
                  <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => setDetailTab('letters')}>
                    查看全部 →
                  </Button>
                </CardHeader>
                <CardContent className="divide-y divide-border/70 pt-0 text-xs">
                  {letters.slice(0, 3).map((lt) => (
                    <button
                      key={lt.id}
                      type="button"
                      onClick={() => { setViewTarget(lt); setViewOpen(true); }}
                      className="flex w-full items-center justify-between gap-3 py-2.5 text-left transition-colors hover:bg-surface/60"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-medium text-foreground">{lt.subject || '（无主题）'}</p>
                        <p className="mt-0.5 truncate text-[11px] text-muted-foreground">{lt.recipientEmail}</p>
                      </div>
                      <span className="shrink-0 text-[11px] text-muted-foreground">
                        {lt.sentAt ? formatRelative(lt.sentAt) : '草稿'}
                      </span>
                    </button>
                  ))}
                </CardContent>
              </Card>
            ) : null}
          </div>

          {/* Column 3: Unified Tabbed AI Deal OS Copilot (Eliminates 4-Card Right Stack!) */}
          <div className="panel flex min-w-0 flex-col justify-between overflow-hidden">
            <div>
              <div className="border-b border-border/80 bg-surface/55 p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="inline-flex h-7 w-7 items-center justify-center rounded-md bg-primary text-primary-foreground">
                      <Sparkles className="h-3.5 w-3.5" aria-hidden />
                    </span>
                    <div>
                      <h2 className="text-sm font-semibold text-foreground">AI 商机驾驶舱</h2>
                      <p className="text-[10.5px] text-muted-foreground">策略顾问 · 打样进度 · 未决承诺</p>
                    </div>
                  </div>
                </div>

                <div className="mt-3 grid grid-cols-2 gap-1 rounded-lg border border-border/80 bg-surface p-0.5 text-xs">
                  <button
                    type="button"
                    onClick={() => setCopilotTab('advisor')}
                    className={`rounded-md py-1 font-medium transition-all ${
                      copilotTab === 'advisor'
                        ? 'bg-card font-semibold text-foreground shadow-xs ring-1 ring-border/80'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    AI 推进顾问
                  </button>
                  <button
                    type="button"
                    onClick={() => setCopilotTab('workbench')}
                    className={`rounded-md py-1 font-medium transition-all ${
                      copilotTab === 'workbench'
                        ? 'bg-card font-semibold text-foreground shadow-xs ring-1 ring-border/80'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    打样与未决台账
                  </button>
                </div>
              </div>

              {copilotTab === 'advisor' ? (
                <div className="space-y-4 p-4 text-xs">
                  <CustomerActionHint
                    customer={customer}
                    onOpenRfq={(rfqId) =>
                      navigate(
                        rfqId
                          ? `${ROUTES.quotations}?view=rfq&rfqId=${encodeURIComponent(rfqId)}&customerId=${encodeURIComponent(customer.id)}`
                          : `${ROUTES.quotations}?view=rfq&customerId=${encodeURIComponent(customer.id)}`,
                      )
                    }
                  />

                  <div>
                    <p className="mb-2 text-[11px] font-semibold text-muted-foreground">一键指令调度</p>
                    <div className="grid grid-cols-2 gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-9 justify-start text-xs"
                        disabled={quickGenerating}
                        onClick={() => void quickGenerate()}
                      >
                        <Sparkles className="h-3.5 w-3.5" aria-hidden />生成首封草稿
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-9 justify-start text-xs"
                        onClick={() => navigate(`${ROUTES.quotations}?customerId=${customer.id}`)}
                      >
                        <BadgeDollarSign className="h-3.5 w-3.5" aria-hidden />创建报价单
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-9 justify-start text-xs"
                        onClick={() => { setActionDrawerTab('email'); setActionDrawerOpen(true); }}
                      >
                        <Mail className="h-3.5 w-3.5" aria-hidden />AI 发邮件 / 跟进
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-9 justify-start text-xs"
                        onClick={() => {
                          setAgentOpen(true);
                          openAgentWithPrompt('请结合当前客户的档案、官网与往来记录，给出下一步跟进策略并准备邮件草稿（不要直接发送）。');
                        }}
                      >
                        <MessageSquareText className="h-3.5 w-3.5" aria-hidden />深度策略分析
                      </Button>
                    </div>
                  </div>

                  {/* Embedded 4-Dimension Health Matrix (Compact & Contextual) */}
                  <div className="rounded-xl border border-border/75 bg-surface/50 p-3.5">
                    <div className="mb-2.5 flex items-center justify-between">
                      <span className="font-semibold text-foreground">商机成熟度四维评估</span>
                      <span className="font-mono text-xs font-bold tabular-nums text-foreground">{healthOverall} / 100</span>
                    </div>
                    <div className="space-y-2">
                      {([
                        ['资料完整度', profileCompleteness, 'bg-indigo-500'],
                        ['沟通活跃度', communicationScore, 'bg-sky-500'],
                        ['需求明确度', requirementClarity, 'bg-amber-500'],
                        ['阶段推进度', stageMomentum, 'bg-emerald-500'],
                      ] as const).map(([lbl, val, barColor]) => (
                        <div key={lbl}>
                          <div className="mb-1 flex justify-between text-[11px]">
                            <span className="text-muted-foreground">{lbl}</span>
                            <span className="font-mono font-semibold tabular-nums text-foreground">{val}%</span>
                          </div>
                          <div className="h-1.5 overflow-hidden rounded-full bg-border/70">
                            <div className={`h-full rounded-full transition-all ${barColor}`} style={{ width: `${val}%` }} />
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  <CustomerMemoryReview customerId={customer.id} />
                </div>
              ) : (
                <div className="p-3.5 [&_.space-y-4]:space-y-3">
                  <CustomerWorkbenchSidebar
                    customer={customer}
                    onPatchCustomer={async (patch) => {
                      await updateCustomer(customer.id, patch as Partial<CustomerInput>);
                      await reloadCustomer();
                      toast.success('客户商机信息已更新');
                    }}
                  />
                </div>
              )}
            </div>

            <div className="border-t border-border/75 bg-surface/45 px-4 py-2.5 text-[11px] text-muted-foreground">
              切换上方「打样与未决台账」可实时登记寄样进度与买方待确认问题。
            </div>
          </div>
        </div>
      ) : null}

      {/* ====================================================================
         TAB 2 / 3 / 4 / 5: Dedicated Deep Workspaces (100% Editable & Intact)
         ==================================================================== */}
      {detailTab !== 'overview' ? (
      <div className="grid min-w-0 gap-4 xl:grid-cols-[minmax(0,1fr)_19.5rem] xl:items-start 2xl:grid-cols-[minmax(0,1fr)_21.5rem]">
      <div className="min-w-0 space-y-4">
      {detailTab === 'profile' ? (
      <>
      {/* ---------------------------- 客户档案 ---------------------------- */}

      <Card>
        <CardHeader className="flex-row flex-wrap items-center justify-between gap-2 space-y-0">
          <div>
            <CardTitle className="flex items-center gap-2">
              <User className="h-4 w-4 text-muted-foreground" aria-hidden />
              客户信息
            </CardTitle>
            <CardDescription>点击内容即可编辑，选择状态或负责人后自动保存</CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="secondary" className="gap-1.5">
              <MessageSquareText className="h-3 w-3" aria-hidden />
              开发信 {customer.letterCount} 封
            </Badge>
            <Badge variant="muted" className="gap-1.5">
              <CalendarClock className="h-3 w-3" aria-hidden />
              {customer.lastContactAt ? `最近联系 ${formatRelative(customer.lastContactAt)}` : '尚未联系'}
            </Badge>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              aria-expanded={infoExpanded}
              aria-controls="customer-info-details"
              onClick={toggleInfoExpanded}
            >
              {infoExpanded ? <ChevronUp className="h-4 w-4" aria-hidden /> : <ChevronDown className="h-4 w-4" aria-hidden />}
              {infoExpanded ? '收起详情' : '更多信息'}
            </Button>
          </div>
        </CardHeader>

        <CardContent>
          {getFollowUpState(customer.nextFollowUpAt) === 'overdue' ? (
            <div className="mb-4 flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
              <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
              <span>该客户的下一次跟进时间（{formatDate(customer.nextFollowUpAt)}）已逾期，请尽快联系。</span>
            </div>
          ) : null}
          <div className="grid gap-6 2xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
            <section aria-labelledby="customer-contact-title" className="min-w-0">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <h3 id="customer-contact-title" className="text-sm font-semibold">联系资料</h3>
                {(() => {
                  const isGeneric = Boolean(customer.email && /^(?:info|hello|hi|sales|contact|support|admin|office|team|enquiries|inquiries)@/i.test(customer.email.trim()));
                  return (
                    <Button
                      type="button"
                      size="sm"
                      variant={!customer.email || isGeneric ? 'secondary' : 'outline'}
                      className="h-7 px-2.5 text-xs"
                      disabled={enrichingContact || (!customer.website && !customer.email)}
                      onClick={() => {
                        if (!customer.id) return;
                        setEnrichingContact(true);
                        void apiPost<{ added: number; promoted?: boolean; message?: string }>(`/customers/${customer.id}/enrich-contact`, {})
                          .then(async (res) => {
                            await reloadCustomer();
                            toast.success(res.message || (res.added > 0 ? `已补充 ${res.added} 位候选联系人` : '暂未发现更多决策人邮箱'));
                          })
                          .catch((caught) => {
                            toast.error('补查联系人失败', { description: toErrorMessage(caught, '请检查官网地址或稍后重试') });
                          })
                          .finally(() => setEnrichingContact(false));
                      }}
                      title="针对缺失邮箱或通用邮箱，尝试从官网与公开企业资料查找品牌/采购决策人"
                    >
                      {enrichingContact ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <Search className="h-3.5 w-3.5" aria-hidden />}
                      {isGeneric ? '通用邮箱 · 补查决策人' : '补查联系人'}
                    </Button>
                  );
                })()}
              </div>
              <dl className="grid min-w-0 gap-x-8 gap-y-5 sm:grid-cols-2 2xl:grid-cols-3">
                  <EditableInfoRow
                    icon={<Building2 className="h-3.5 w-3.5" />}
                    label="公司"
                    value={customer.company}
                    placeholder="例如 Monarc Jewellery"
                    maxLength={200}
                    onSave={textSaver('company')}
                  />
                  <EditableInfoRow
                    icon={<Mail className="h-3.5 w-3.5" />}
                    label="邮箱"
                    kind="email"
                    value={customer.email}
                    href={customer.email ? `mailto:${customer.email}` : undefined}
                    placeholder="name@company.com"
                    maxLength={200}
                    hint="发送开发信的收件地址"
                    validate={validateEmail}
                    onSave={saveEmail}
                  />
                  <EditableInfoRow
                    icon={<Phone className="h-3.5 w-3.5" />}
                    label="手机号"
                    value={customer.phone}
                    href={customer.phone ? `tel:${customer.phone}` : undefined}
                    placeholder="例如 +64 21 000 0000"
                    maxLength={60}
                    onSave={textSaver('phone')}
                  />
                  <EditableInfoRow
                    icon={<Globe className="h-3.5 w-3.5" />}
                    label="官网"
                    value={customer.website}
                    href={
                      customer.website
                        ? customer.website.startsWith('http')
                          ? customer.website
                          : `https://${customer.website}`
                        : undefined
                    }
                    placeholder="https://example.com"
                    maxLength={300}
                    onSave={textSaver('website')}
                  />
                  <EditableInfoRow
                    icon={<Globe className="h-3.5 w-3.5" />}
                    label="国家 / 地区"
                    value={customer.country}
                    placeholder="例如 New Zealand"
                    maxLength={120}
                    onSave={textSaver('country')}
                  />
                  <EditableInfoRow
                    icon={<Clock className="h-3.5 w-3.5" />}
                    label="买家时区"
                    value={customer.timezone}
                    placeholder="留空按国家自动识别，如 America/New_York"
                    datalistId="detail-timezone-options"
                    datalist={[
                      'America/New_York',
                      'America/Chicago',
                      'America/Los_Angeles',
                      'America/Toronto',
                      'Europe/London',
                      'Europe/Paris',
                      'Europe/Berlin',
                      'Asia/Dubai',
                      'Asia/Riyadh',
                      'Asia/Singapore',
                      'Asia/Tokyo',
                      'Australia/Sydney',
                      'Pacific/Auckland',
                    ]}
                    maxLength={80}
                    hint="用于按买家当地工作日排程发送"
                    onSave={textSaver('timezone')}
                  />
                  <EditableInfoRow
                    icon={<Building2 className="h-3.5 w-3.5" />}
                    label="行业"
                    value={customer.industry}
                    placeholder="例如 Fine Jewellery"
                    datalistId="detail-industry-options"
                    datalist={industries}
                    maxLength={120}
                    onSave={textSaver('industry')}
                  />
              </dl>
              {customer.alternateContacts?.length ? (
                <div className="mt-4 rounded-lg border border-border/70 bg-muted/20 p-3">
                  <p className="text-xs font-medium text-foreground">发现的候选联系人（{customer.alternateContacts.length}）</p>
                  <ul className="mt-2 space-y-1.5">
                    {customer.alternateContacts.map((alt, idx) => (
                      <li key={`${alt.email || alt.name || idx}`} className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="min-w-0">
                          <span className="font-medium text-foreground">{alt.name || '未命名联系人'}</span>
                          {alt.title ? <span className="text-muted-foreground"> · {alt.title}</span> : null}
                          {alt.email ? <span className="block truncate text-[11px] text-muted-foreground">{alt.email}{alt.source ? ` · ${alt.source}` : ''}</span> : null}
                        </div>
                        {alt.email && alt.email.toLowerCase() !== (customer.email ?? '').toLowerCase() ? (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="h-6 px-2 text-[11px]"
                            onClick={() => void saveEmail(alt.email!)}
                          >
                            设为主邮箱
                          </Button>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </section>
            <section aria-labelledby="customer-development-title" className="min-w-0 border-t pt-5 xl:border-l xl:border-t-0 xl:pl-6 xl:pt-0">
              <h3 id="customer-development-title" className="mb-4 text-sm font-semibold">开发与跟进</h3>
              <dl className="grid min-w-0 grid-cols-2 gap-x-6 gap-y-5 sm:grid-cols-3 xl:grid-cols-2 2xl:grid-cols-3">
                  <div>
                    <dt className="flex items-center gap-1.5 text-xs text-muted-foreground">
                      <Activity className="h-3.5 w-3.5" aria-hidden />
                      开发状态
                    </dt>
                    <dd className="mt-1 flex flex-wrap items-center gap-2">
                      <CustomerStatusBadge status={customer.status} />
                      <span className="text-[11px] text-muted-foreground" title="根据开发信发送、客户回复和报价进度自动更新">
                        系统自动
                      </span>
                    </dd>
                  </div>
                  <EditableInfoRow
                    icon={<Flag className="h-3.5 w-3.5" />}
                    label="优先级"
                    kind="select"
                    value={customer.priority ?? ''}
                    options={CUSTOMER_PRIORITY_OPTIONS}
                    selectClassName={customer.priority ? CUSTOMER_PRIORITY_BADGE_CLASS[customer.priority] : undefined}
                    onSave={savePriority}
                  />
                {isAdmin ? (
                  <EditableInfoRow
                    icon={<User className="h-3.5 w-3.5" />}
                    label="负责人"
                    kind="select"
                    value={customer.ownerId ?? ''}
                    options={ownerOptions}
                    currentSelectValue={customer.ownerId ? customer.ownerId : OWNER_NONE}
                    onSave={saveOwner}
                  />
                ) : null}
                  <EditableInfoRow
                    icon={<CalendarClock className="h-3.5 w-3.5" />}
                    label="下一次跟进"
                    kind="date"
                    value={toInputDate(customer.nextFollowUpAt)}
                    displayValue={customer.nextFollowUpAt ? formatDate(customer.nextFollowUpAt) : undefined}
                    onSave={saveFollowUpDate}
                  />
                  <EditableInfoRow
                    icon={<Star className="h-3.5 w-3.5" />}
                    label="客户等级"
                    value={customer.grade}
                    placeholder="例如 A"
                    maxLength={20}
                    hint="例如 A / B / C，便于分层跟进"
                    onSave={textSaver('grade')}
                  />
                  <EditableInfoRow
                    icon={<Tag className="h-3.5 w-3.5" />}
                    label="来源"
                    kind="select"
                    value={customer.leadSource}
                    options={[{ value: SOURCE_NONE, label: '未设置' }, ...leadSourceOptions]}
                    currentSelectValue={customer.leadSource?.trim() ? customer.leadSource.trim() : SOURCE_NONE}
                    onSave={saveLeadSource}
                  />
              </dl>
            </section>
          </div>
          {infoExpanded ? (
            <section id="customer-info-details" aria-labelledby="customer-details-title" className="mt-6 border-t pt-5">
              <h3 id="customer-details-title" className="mb-4 text-sm font-semibold">补充资料</h3>
              <dl className="grid min-w-0 gap-x-8 gap-y-5 sm:grid-cols-2">
                  <EditableInfoRow
                    icon={<User className="h-3.5 w-3.5" />}
                    label="职位"
                    value={customer.title}
                    placeholder="例如 Founder / Buyer"
                    maxLength={120}
                    onSave={textSaver('title')}
                  />
                  <EditableInfoRow
                    icon={<MapPin className="h-3.5 w-3.5" />}
                    label="地址"
                    value={customer.address}
                    placeholder="街道 / 城市 / 邮编"
                    maxLength={500}
                    className="min-w-0"
                    onSave={textSaver('address')}
                  />
                  <EditableInfoRow
                    icon={<NotebookText className="h-3.5 w-3.5" />}
                    label="备注"
                    kind="textarea"
                    value={customer.notes}
                    placeholder="客户背景、跟进要点、包装需求等"
                    maxLength={5000}
                    className="col-span-full"
                    renderValue={(raw) => (
                      <span className="block whitespace-pre-wrap rounded-md bg-muted/40 p-3 text-sm font-normal leading-relaxed">
                        {raw}
                      </span>
                    )}
                    onSave={textSaver('notes')}
                  />
                  <EditableInfoRow
                    icon={<Tags className="h-3.5 w-3.5" />}
                    label="标签"
                    value={customer.tags.join(', ')}
                    placeholder="多个标签用逗号分隔，例如：珠宝, 高优先级"
                    maxLength={600}
                    className="col-span-full"
                    renderValue={(raw) => (
                      <span className="flex flex-wrap gap-1.5">
                        {parseTagsText(raw).map((tag) => (
                          <Badge key={tag} variant="outline" className="font-normal">
                            {tag}
                          </Badge>
                        ))}
                      </span>
                    )}
                    onSave={saveTags}
                  />
              </dl>
              <dl className="mt-4 flex flex-wrap gap-x-6 gap-y-2 border-t pt-4">
                <InfoRow className="flex items-center gap-2 [&>dd]:mt-0 [&>dd]:text-xs [&>dd]:font-normal [&>dd]:text-muted-foreground" icon={<CalendarClock className="h-3.5 w-3.5" />} label="创建时间" value={formatDateTime(customer.createdAt)} />
                <InfoRow className="flex items-center gap-2 [&>dd]:mt-0 [&>dd]:text-xs [&>dd]:font-normal [&>dd]:text-muted-foreground" icon={<CalendarClock className="h-3.5 w-3.5" />} label="更新时间" value={formatDateTime(customer.updatedAt)} />
              </dl>
            </section>
          ) : null}

          {!customer.email ? (
            <p className="mt-4 rounded-md border border-status-pending/30 bg-status-pending/5 px-3 py-2 text-xs text-status-pending">
              该客户还没有邮箱，发送开发信时需要在弹窗里手动填写收件人地址。
            </p>
          ) : null}
        </CardContent>
      </Card>

      {/* ---------------------------- 联系方式 ---------------------------- */}

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Contact className="h-4 w-4 text-muted-foreground" aria-hidden />
            联系方式
          </CardTitle>
          <CardDescription>WhatsApp、Skype 与社交主页；邮箱和手机号见上方「客户信息」，完整链接可直接点击发起联系</CardDescription>
        </CardHeader>
        <CardContent>
          <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
            <EditableInfoRow
              icon={<MessageCircle className="h-3.5 w-3.5" />}
              label="WhatsApp"
              value={customer.whatsapp}
              href={contactHref('whatsapp', customer.whatsapp)}
              placeholder="例如 +64 21 000 0000"
              maxLength={200}
              onSave={textSaver('whatsapp')}
            />
            <EditableInfoRow
              icon={<MessageSquare className="h-3.5 w-3.5" />}
              label="Skype"
              value={customer.skype}
              placeholder="Skype 账号"
              maxLength={200}
              onSave={textSaver('skype')}
            />
            <EditableInfoRow
              icon={<Linkedin className="h-3.5 w-3.5" />}
              label="LinkedIn"
              value={customer.linkedin}
              href={contactHref('social', customer.linkedin)}
              placeholder="https://linkedin.com/in/..."
              maxLength={300}
              onSave={textSaver('linkedin')}
            />
            <EditableInfoRow
              icon={<Facebook className="h-3.5 w-3.5" />}
              label="Facebook"
              value={customer.facebook}
              href={contactHref('social', customer.facebook)}
              placeholder="https://facebook.com/..."
              maxLength={300}
              onSave={textSaver('facebook')}
            />
            <EditableInfoRow
              icon={<Instagram className="h-3.5 w-3.5" />}
              label="Instagram"
              value={customer.instagram}
              href={contactHref('social', customer.instagram)}
              placeholder="https://instagram.com/..."
              maxLength={300}
              onSave={textSaver('instagram')}
            />
          </dl>
        </CardContent>
      </Card>

      {/* ---------------------------- 客户需求 ---------------------------- */}

      <Card id="customer-needs-section">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Package className="h-4 w-4 text-primary" aria-hidden />
            客户需求
          </CardTitle>
          <CardDescription>客户到底想买什么：产品、型号、分类、数量、目标价与 MOQ</CardDescription>
        </CardHeader>
        <CardContent>
          <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
            <EditableInfoRow
              icon={<Boxes className="h-3.5 w-3.5" />}
              label="感兴趣产品"
              value={customer.interestedProducts}
              placeholder="例如 Solar Panel, Inverter"
              maxLength={500}
              onSave={textSaver('interestedProducts')}
            />
            <EditableInfoRow
              icon={<Tag className="h-3.5 w-3.5" />}
              label="产品型号"
              value={customer.productModel}
              placeholder="例如 SP-400W"
              maxLength={200}
              onSave={textSaver('productModel')}
            />
            <EditableInfoRow
              icon={<FolderTree className="h-3.5 w-3.5" />}
              label="产品分类"
              value={customer.productCategory}
              placeholder="例如 光伏组件"
              maxLength={200}
              onSave={textSaver('productCategory')}
            />
            <EditableInfoRow
              icon={<Hash className="h-3.5 w-3.5" />}
              label="预计采购数量"
              value={customer.expectedQuantity}
              placeholder="例如 5000 pcs"
              maxLength={120}
              onSave={textSaver('expectedQuantity')}
            />
            <EditableInfoRow
              icon={<BadgeDollarSign className="h-3.5 w-3.5" />}
              label="目标价格"
              value={customer.targetPrice}
              placeholder="例如 USD 0.20/pc"
              maxLength={120}
              onSave={textSaver('targetPrice')}
            />
            <EditableInfoRow
              icon={<Layers className="h-3.5 w-3.5" />}
              label="MOQ"
              value={customer.moq}
              placeholder="例如 1000 pcs"
              maxLength={120}
              hint="客户可接受 / 关注的最低起订量"
              onSave={textSaver('moq')}
            />
            <EditableInfoRow
              icon={<NotebookText className="h-3.5 w-3.5" />}
              label="需求备注"
              kind="textarea"
              value={customer.requirementNotes}
              placeholder="客户的具体需求、认证要求、交期、包装等"
              maxLength={5000}
              className="sm:col-span-2 lg:col-span-3"
              renderValue={(raw) => (
                <span className="block whitespace-pre-wrap rounded-md bg-muted/40 p-3 text-sm font-normal leading-relaxed">
                  {raw}
                </span>
              )}
              onSave={textSaver('requirementNotes')}
            />
          </dl>
        </CardContent>
      </Card>
      </>
      ) : null}

      {/* ---------------------------- 跟进记录 / 客户动态 ---------------------------- */}
      {detailTab === 'files' ? (
        <>
          <CustomerActivity
            customerId={customer.id}
            customer={customer}
            onCustomerChanged={() => { void reloadCustomer(); void reloadLetters(); }}
            onViewLetter={openLetterById}
            onOpenAdvancedLetter={() => { setResendTarget(null); setSendOpen(true); }}
          />
          <CustomerAttachments customerId={customer.id} />
        </>
      ) : null}

      {/* ---------------------------- 报价单 ---------------------------- */}
      {detailTab === 'quotes' ? (
        <>
          <AccountDeals key={customer.id + ':' + (searchParams.get('deal') ?? '')} accountId={customer.id}
            dealId={searchParams.get('deal') ?? undefined} editDeal={searchParams.get('editDeal') === '1'} />
          <CustomerQuotations customerId={customer.id} onCustomerChanged={() => void reloadCustomer()} />
          <CustomerAgreements customerId={customer.id} admin={isAdmin} />
          <CustomerTradePanel customerId={customer.id} />
        </>
      ) : null}

      {/* ---------------------------- 开发信历史 ---------------------------- */}
      {detailTab === 'letters' ? (
        <div ref={lettersAnchor} id="customer-letter-history">
          <Card>
            <CardHeader className="flex-row flex-wrap items-center justify-between gap-2 space-y-0">
              <div>
                <CardTitle className="flex items-center gap-2">
                  <MessageSquareText className="h-4 w-4 text-muted-foreground" aria-hidden />
                  开发信记录
                </CardTitle>
                <CardDescription>
                  {letterTotal > 0
                    ? `共 ${letterTotal.toLocaleString('zh-CN')} 条，每次发送都会自动留档`
                    : '发送后的开发信会同步记录在这里'}
                </CardDescription>
              </div>
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  setResendTarget(null);
                  setSendOpen(true);
                }}
              >
                <Send className="h-4 w-4" aria-hidden />
                发送开发信
              </Button>
            </CardHeader>

            <LetterHistoryTable
              letters={letters}
              sequenceOrder
              loading={lettersQuery.loading}
              error={lettersQuery.error}
              page={letterPage}
              limit={letterLimit}
              total={letterTotal}
              totalPages={letterTotalPages}
              onPageChange={setLetterPage}
              onLimitChange={(next) => {
                setLetterLimit(next);
                setLetterPage(1);
              }}
              onView={(letter) => {
                setViewTarget(letter);
                setViewOpen(true);
              }}
              onResend={openResend}
              onDelete={setDeleteLetterTarget}
              onRetry={() => void reloadLetters()}
              onSendFirst={() => {
                setResendTarget(null);
                setSendOpen(true);
              }}
              busy={letterBusy}
            />
          </Card>
        </div>
      ) : null}
      </div>
      <div className="min-w-0 xl:sticky xl:top-4">
        <CustomerWorkbenchSidebar
          customer={customer}
          onPatchCustomer={async (patch) => {
            await updateCustomer(customer.id, patch as Partial<CustomerInput>);
            await reloadCustomer();
            toast.success('客户商机信息已更新');
          }}
        />
      </div>
      </div>
      ) : null}

      {/* ---------------------------- 弹窗 ---------------------------- */}

      <CustomerHandoffDialog
        open={handoffOpen}
        customer={customer}
        owners={owners}
        onOpenChange={setHandoffOpen}
        onCompleted={() => {
          void reloadCustomer();
          void fetchTimeline(customer.id);
        }}
      />

      <DraftCleanupDialog
        open={cleanupOpen}
        customerIds={[customer.id]}
        onOpenChange={setCleanupOpen}
        onCompleted={() => {
          pendingDrafts.refresh();
          void reloadLetters();
        }}
      />

      <OutreachSequenceDialog
        open={sequenceOpen}
        customerIds={[customer.id]}
        onOpenChange={setSequenceOpen}
        onCompleted={refreshAll}
      />

      <FollowUpDialog
        open={actionDrawerOpen}
        onOpenChange={setActionDrawerOpen}
        customerId={customer.id}
        customer={customer}
        initialTab={actionDrawerTab}
        onSaved={() => { void reloadCustomer(); void reloadLetters(); }}
        onOpenAdvancedLetter={() => { setResendTarget(null); setSendOpen(true); }}
      />
      <SendLetterDialog
        open={sendOpen}
        onOpenChange={(open) => {
          setSendOpen(open);
          if (!open) { setResendTarget(null); setComposeDraft(null); }
        }}
        customer={customer}
        letter={resendTarget}
        initialDraft={composeDraft}
        onSent={handleSent}
        onReviewed={(reviewed) => {
          // 审核结论即时体现在草稿列表与当前弹窗上
          setResendTarget(reviewed);
          pendingDrafts.refresh();
        }}
        queueProgress={(() => {
          if (!resendTarget || resendTarget.status !== 'draft') return undefined;
          const idx = pendingDrafts.items.findIndex((item) => item.id === resendTarget.id);
          if (idx < 0) return undefined;
          return {
            index: idx,
            total: pendingDrafts.items.length,
            hasPrev: idx > 0,
            hasNext: idx < pendingDrafts.items.length - 1,
          };
        })()}
        onAdvanceNext={() => {
          if (!resendTarget) return;
          const remaining = pendingDrafts.items.filter((item) => item.id !== resendTarget.id);
          const nextItem = remaining[0];
          if (!nextItem) { setSendOpen(false); setResendTarget(null); return; }
          void apiGet<DevelopmentLetter>(`/letters/${nextItem.id}`)
            .then((full) => setResendTarget(full))
            .catch(() => setResendTarget(nextItem));
        }}
        onNavigateQueue={(delta) => {
          if (!resendTarget) return;
          const idx = pendingDrafts.items.findIndex((item) => item.id === resendTarget.id);
          const nextItem = pendingDrafts.items[idx + delta];
          if (!nextItem) return;
          void apiGet<DevelopmentLetter>(`/letters/${nextItem.id}`)
            .then((full) => setResendTarget(full))
            .catch(() => setResendTarget(nextItem));
        }}
      />

      <LetterViewDialog
        open={viewOpen}
        onOpenChange={(open) => {
          setViewOpen(open);
          if (!open) setViewTarget(null);
        }}
        letter={viewTarget}
        onResend={openResend}
        onDelete={setDeleteLetterTarget}
      />

      <ConfirmDialog
        open={Boolean(deleteLetterTarget)}
        onOpenChange={(open) => !open && setDeleteLetterTarget(null)}
        title="删除开发信记录"
        description={
          deleteLetterTarget
            ? `确定要删除「${deleteLetterTarget.subject || '（无主题）'}」这条记录吗？删除后无法恢复，客户的开发信数量会同步减少。`
            : undefined
        }
        confirmText="删除"
        variant="destructive"
        loading={letterBusy}
        onConfirm={confirmDeleteLetter}
      />

      <ConfirmDialog
        open={deleteCustomerOpen}
        onOpenChange={setDeleteCustomerOpen}
        title={t('customers.archive')}
        description={t('customers.archiveConfirm', { name: customer.name })}
        confirmText={t('customers.archive')}
        variant="destructive"
        loading={customerMutating}
        onConfirm={confirmDeleteCustomer}
      />
    </div>
  );
}
