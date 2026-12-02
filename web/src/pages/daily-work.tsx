import * as React from 'react';
import { useBeforeUnload, useBlocker } from 'react-router-dom';
import { toast } from 'sonner';
import {
  AlertTriangle,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  FilePenLine,
  History,
  ReceiptText,
  RefreshCw,
  Search,
  TrendingUp,
} from 'lucide-react';
import { useWorkspaceDirty, useWorkspacePage } from '@/components/workspace/workspace-context';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ErrorState, InlineLoader } from '@/components/common/empty-state';
import { HomeViewSwitcher } from '@/components/dashboard/home-view-switcher';
import {
  DashboardMetricCard,
  EmbeddedAiDock,
  publishSalesWorkBadges,
} from '@/components/dashboard/dashboard-shared';
import { DailyBattleCard, type BattleDraft } from '@/components/dashboard/daily-battle-card';
import { useDashboardNavigation } from '@/components/dashboard/dashboard-navigation';
import { SendLetterDialog } from '@/components/letters/send-letter-dialog';
import { FollowUpDialog } from '@/components/customers/follow-up-dialog';
import { useWorkspaceNavigate } from '@/hooks/use-workspace-navigate';
import { useI18n } from '@/i18n';
import { apiGet, apiPatch, apiPost, toErrorMessage } from '@/lib/api';
import { countryInfo } from '@/lib/country';
import { cn } from '@/lib/utils';
import { ROUTES } from '@/constants';
import { useAsync } from '@/hooks/use-async';
import { useOverviewStats } from '@/hooks/use-queries';
import { usePageTitle } from '@/hooks/use-ui';
import { useAuthStore } from '@/store/auth.store';
import { useProjectStore } from '@/store/project.store';
import { useUiStore } from '@/store/ui.store';
import type { Customer } from '@/types';
import type {
  SalesWorkAnalysisSnapshot,
  SalesWorkDetail,
  SalesWorkList,
  SalesWorkSynergySummary,
  SalesWorkTask,
  SalesWorkVisualTheme,
} from '@/types/sales-work';
import '@/components/dashboard/dashboard.css';

function resolveWorkspaceTheme(project?: {
  name?: string;
  industry?: string;
  brandProfile?: { brandKey?: string };
} | null): SalesWorkVisualTheme {
  const bk = (project?.brandProfile?.brandKey ?? '').toLowerCase();
  if (bk === 'genesis') return 'packaging';
  if (bk === 'ironhue') return 'industrial';
  if (bk === 'velaturo') return 'lifestyle';
  const text = `${project?.industry ?? ''} ${project?.name ?? ''}`.toLowerCase();
  if (/(pack|bag|box|pouch|gift|tote|retail|carton|包装|礼盒|礼袋|帆布|纸袋|购物袋)/.test(text)) return 'packaging';
  if (/(metal|hardware|cnc|steel|tool|machin|bolt|industrial|iron|cast|mold|五金|机械|工业|金属|零件|模具)/.test(text)) return 'industrial';
  if (/(textile|fabric|apparel|fashion|home|ceramic|cosmetic|beauty|furniture|linen|服装|家居|织物|面料|美妆|饰品|日用)/.test(text)) return 'lifestyle';
  return 'general';
}

const draftOf = (task: SalesWorkTask): BattleDraft => ({
  expectedVersion: task.version,
  note: task.note,
  checks: task.checks,
  nextAction: task.nextAction,
  nextDay: task.nextDay ?? '',
  ...(task.analysisId ? { analysisId: task.analysisId } : {}),
});

export function DailyWorkPage(): React.JSX.Element {
  const { t, language } = useI18n();
  usePageTitle(t('daily.title'));
  const workspace = useWorkspacePage();
  const navigate = useWorkspaceNavigate();
  const project = useProjectStore((s) => s.activeProject);
  const projectId = project?.id;
  const user = useAuthStore((s) => s.user);
  const openAnalysis = useUiStore((s) => s.openAgentCustomerAnalysis);
  const { openCustomers, openLetters } = useDashboardNavigation();
  const overview = useOverviewStats('30d');
  const userName = user?.displayName || user?.username || (language === 'zh' ? '伙伴' : 'Team');
  const dateLabel = new Intl.DateTimeFormat(language === 'zh' ? 'zh-CN' : 'en-US', {
    month: 'long',
    day: 'numeric',
    weekday: 'long',
  }).format(new Date());

  const [view, setView] = React.useState<'today' | 'overdue' | 'completed' | 'history'>('today');
  const [workingOnly, setWorkingOnly] = React.useState(false);
  const [search, setSearch] = React.useState('');
  const [page, setPage] = React.useState(1);
  const [day, setDay] = React.useState('');
  const [selected, setSelected] = React.useState('');
  const pendingSelectRef = React.useRef('');
  const [drafts, setDrafts] = React.useState<Record<string, BattleDraft>>({});
  const [notice, setNotice] = React.useState('');
  const [actionError, setActionError] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [ai, setAi] = React.useState<Record<string, { loading: boolean; result?: SalesWorkAnalysisSnapshot; error?: string }>>({});

  // Direct outreach dialogs right inside the 15-card deck
  const [letterDialogOpen, setLetterDialogOpen] = React.useState(false);
  const [letterCustomer, setLetterCustomer] = React.useState<Customer | null>(null);
  const [letterInitialDraft, setLetterInitialDraft] = React.useState<{
    analysisId: string;
    subject: string;
    content: string;
    outreachStep?: number;
  } | null>(null);
  const [followUpOpen, setFollowUpOpen] = React.useState(false);

  const scope = React.useRef(projectId);
  scope.current = projectId;
  const pendingRequests = React.useRef(new Map<string, { signature: string; requestKey: string }>());
  const preparations = React.useRef(new Map<string, Promise<unknown>>());
  const [query, setQuery] = React.useState('');

  React.useEffect(() => {
    const timer = setTimeout(() => {
      setQuery(search);
      setPage(1);
    }, 250);
    return () => clearTimeout(timer);
  }, [search]);

  React.useEffect(() => {
    pendingSelectRef.current = '';
    setSelected('');
    setNotice('');
    setActionError('');
    setWorkingOnly(false);
    setPage(1);
    setDay('');
  }, [projectId]);

  const headers = { 'x-project-id': projectId ?? '' };
  const synergySummary = useAsync(
    async () => {
      if (!projectId) return null;
      try {
        return {
          ...(await apiGet<SalesWorkSynergySummary>('/sales-work/synergy-summary', { headers })),
          projectId,
        };
      } catch {
        return null;
      }
    },
    [projectId],
    { fallbackMessage: '' },
  );
  const summaryData = synergySummary.data?.projectId === projectId ? synergySummary.data : null;

  const list = useAsync(
    async () => {
      const requestedProject = projectId;
      if (!requestedProject) throw Error(t('daily.error'));
      if (!day) {
        let preparation = preparations.current.get(requestedProject);
        if (!preparation) {
          preparation = apiPost('/sales-work/prepare', {}, { headers }).catch((error) => {
            preparations.current.delete(requestedProject);
            throw error;
          });
          preparations.current.set(requestedProject, preparation);
        }
        await preparation;
      }
      const params = new URLSearchParams({ view, page: String(page), search: query, ...(day ? { day } : {}) });
      return { ...(await apiGet<SalesWorkList>('/sales-work?' + params, { headers })), projectId: requestedProject, view };
    },
    [projectId, view, page, query, day],
    { fallbackMessage: t('daily.error') },
  );

  const data = list.data?.projectId === projectId ? list.data : null;
  const overdueCount = data?.stats.overdue ?? 0;

  React.useEffect(() => {
    if (projectId && data?.stats) {
      publishSalesWorkBadges(projectId, data.stats.total, data.stats.overdue);
    }
  }, [projectId, data?.stats]);

  const reloadList = list.run;
  React.useEffect(() => {
    const timer = setInterval(() => {
      if (projectId && !day && !document.hidden && !busy && (!workspace || workspace.visible)) {
        preparations.current.delete(projectId);
        void reloadList();
      }
    }, 45000);
    return () => clearInterval(timer);
  }, [projectId, day, busy, reloadList, workspace]);

  React.useEffect(() => {
    if (!data) return;
    const desired = pendingSelectRef.current;
    if (desired && data.view === view) {
      pendingSelectRef.current = '';
      if (data.items.some((row) => row.id === desired)) {
        setSelected(desired);
        setNotice('');
        setActionError('');
        return;
      }
    }
    if (!data.items.some((row) => row.id === selected)) {
      const firstOpen = data.items.find((row) => row.status !== 'completed') ?? data.items[0];
      const next = firstOpen?.id ?? '';
      setSelected(next);
      if (next) {
        setNotice('');
        setActionError('');
      }
    }
  }, [data, selected, view]);

  const detail = useAsync(
    async () => {
      if (!selected || !projectId) return null;
      return { ...(await apiGet<SalesWorkDetail>('/sales-work/' + selected, { headers })), projectId };
    },
    [projectId, selected],
    { fallbackMessage: t('daily.error') },
  );

  const info = detail.data?.projectId === projectId && detail.data?.task.id === selected ? detail.data : null;
  const selectedRow = data?.items.find((row) => row.id === selected);
  const reloadDetail = detail.run;

  React.useEffect(() => {
    if (info && selectedRow && (info.task.version !== selectedRow.version || info.task.reviewRequired !== selectedRow.reviewRequired)) {
      void reloadDetail();
    }
  }, [info, selectedRow, reloadDetail]);

  const key = projectId + ':' + selected;
  const draft = info ? (drafts[key] ?? draftOf(info.task)) : null;
  const dirty = Object.keys(drafts).length > 0;
  useWorkspaceDirty(dirty || busy);

  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      dirty && (currentLocation.pathname !== nextLocation.pathname || currentLocation.search !== nextLocation.search),
  );
  React.useEffect(() => {
    if (blocker.state === 'blocked') {
      if (window.confirm(t('daily.leave'))) blocker.proceed();
      else blocker.reset();
    }
  }, [blocker, t]);

  useBeforeUnload(
    React.useCallback(
      (event) => {
        if (dirty) {
          event.preventDefault();
          event.returnValue = '';
        }
      },
      [dirty],
    ),
  );

  const edit = (patch: Partial<BattleDraft>) => {
    if (!info || !draft) return;
    setNotice('');
    setActionError('');
    setDrafts((values) => ({ ...values, [key]: { ...(values[key] ?? draft), ...patch } }));
  };

  const today = data?.day ?? '';
  const allItems = React.useMemo(() => data?.items ?? [], [data?.items]);
  const workingNowCount = React.useMemo(
    () => allItems.filter((item) => Boolean(item.customer.isWorkingNow)).length,
    [allItems],
  );
  const items = React.useMemo(
    () => (workingOnly ? allItems.filter((item) => Boolean(item.customer.isWorkingNow)) : allItems),
    [allItems, workingOnly],
  );
  const selectedIndex = items.findIndex((item) => item.id === selected);

  React.useEffect(() => {
    if (workingOnly && items.length > 0 && !items.some((row) => row.id === selected)) {
      const firstOpen = items.find((row) => row.status !== 'completed') ?? items[0];
      if (firstOpen) setSelected(firstOpen.id);
    }
  }, [workingOnly, items, selected]);

  const selectCardAt = (idx: number) => {
    if (!items.length) return;
    const bounded = (idx + items.length) % items.length;
    const next = items[bounded];
    if (!next) return;
    setSelected(next.id);
    setActionError('');
    setNotice('');
  };

  async function save(
    action: 'save' | 'complete' | 'defer',
    override?: { nextDay?: string; note?: string; advanceNext?: boolean },
  ) {
    if (!info || !draft || busy) return;
    const effectiveNote = override?.note ?? draft.note;
    const effectiveNextDay = override?.nextDay !== undefined ? override.nextDay : draft.nextDay;
    if (action === 'complete' && !effectiveNote.trim()) {
      setActionError(t('daily.completeHint'));
      return;
    }
    const originalProject = projectId;
    const taskId = info.task.id;
    const nextCandidate = override?.advanceNext
      ? (items.slice(selectedIndex + 1).find((row) => row.status !== 'completed')
        ?? items.find((row) => row.id !== taskId && row.status !== 'completed'))
      : undefined;

    setBusy(true);
    setActionError('');
    setNotice('');
    try {
      const payload = {
        ...draft,
        note: effectiveNote,
        nextDay: effectiveNextDay || null,
        action,
      };
      const signature = JSON.stringify(payload);
      let request = pendingRequests.current.get(key);
      if (!request || request.signature !== signature) {
        request = { signature, requestKey: crypto.randomUUID() };
        pendingRequests.current.set(key, request);
      }
      await apiPatch('/sales-work/' + taskId, { ...payload, requestKey: request.requestKey }, { headers });
      if (scope.current !== originalProject) return;
      setDrafts((values) => {
        const next = { ...values };
        delete next[key];
        return next;
      });
      pendingRequests.current.delete(key);
      const okMessage = t(action === 'complete' ? 'daily.done' : action === 'defer' ? 'daily.deferred' : 'daily.saved');
      setNotice(okMessage);
      toast.success(okMessage);
      if (nextCandidate) {
        pendingSelectRef.current = nextCandidate.id;
      }
      await Promise.all([list.run(), detail.run(), synergySummary.run()]);
    } catch (error) {
      if (scope.current === originalProject) setActionError(toErrorMessage(error, t('daily.error')));
    } finally {
      setBusy(false);
    }
  }

  async function research() {
    if (!info || ai[key]?.loading) return;
    const originalProject = projectId;
    const customerId = info.task.customerId;
    setAi((values) => ({ ...values, [key]: { loading: true } }));
    try {
      const result = await apiPost<SalesWorkAnalysisSnapshot & { customerId: string }>(
        '/agent/customer-analyses',
        { customerId, idempotencyKey: crypto.randomUUID() },
        { headers, timeout: 180000 },
      );
      if (result.customerId !== customerId) throw Error(t('daily.error'));
      if (scope.current === originalProject) {
        setAi((values) => ({ ...values, [key]: { loading: false, result } }));
      }
    } catch (error) {
      if (scope.current === originalProject) {
        setAi((values) => ({ ...values, [key]: { loading: false, error: toErrorMessage(error, t('daily.error')) } }));
      }
    }
  }

  async function openDirectLetterDialog(useAiDraft: boolean) {
    if (!info) return;
    try {
      const fullCustomer = await apiGet<Customer>('/customers/' + info.task.customerId, { headers });
      const activeAnalysis = ai[key]?.result ?? info.customer.latestAnalysis ?? null;
      if (useAiDraft && activeAnalysis?.emailDraft) {
        setLetterInitialDraft({
          analysisId: activeAnalysis.id,
          subject: activeAnalysis.emailDraft.subject,
          content: activeAnalysis.emailDraft.bodyText,
          ...(activeAnalysis.outreachStep ? { outreachStep: activeAnalysis.outreachStep } : {}),
        });
      } else {
        setLetterInitialDraft(null);
      }
      setLetterCustomer(fullCustomer);
      setLetterDialogOpen(true);
    } catch (error) {
      toast.error(toErrorMessage(error, t('daily.error')));
    }
  }

  const todayTotal = data?.stats.total ?? 0;
  const todayCompleted = data?.stats.completed ?? 0;
  const todayInProgress = data?.stats.inProgress ?? 0;
  const completionPct = todayTotal > 0 ? Math.round((todayCompleted / todayTotal) * 100) : 0;
  const overviewStats = overview.data;
  const draftCount = overviewStats?.letter.draft;
  const quotingCount = overviewStats
    ? (overviewStats.customer.byStatus.quoting ?? 0) + (overviewStats.customer.byStatus.negotiating ?? 0)
    : undefined;
  const devRate = overviewStats?.developmentRate;

  const jumpToOverdue = () => {
    setView('overdue');
    setPage(1);
    setActionError('');
    setNotice('');
  };

  const nextRow = items.length > 1 ? items[(Math.max(selectedIndex, 0) + 1) % items.length] : undefined;
  const nextCompanyName = nextRow ? nextRow.customer.company || nextRow.customer.name : undefined;
  const upcomingCount = Math.max(items.length - 1, 0);
  const workspaceTheme: SalesWorkVisualTheme =
    info?.customer.visualBackdrop?.theme ?? resolveWorkspaceTheme(project);

  return (
    <div
      className="workspace-page dashboard-page"
      data-testid="daily-work"
      data-deck-theme={workspaceTheme}
    >
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_316px] xl:items-start 2xl:grid-cols-[minmax(0,1fr)_344px]">
        {/* Left Main Workspace Column — Pixel-aligned with OverviewDashboard */}
        <div className="flex min-w-0 flex-col gap-4">
          {/* Unified Warm Champagne Luxury Header + Integrated Hairline KPI Ribbon */}
          <section className="panel daily-luxury-panel overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#e8dfd4]/80 bg-white/55 px-5 py-2.5 dark:border-border/70 dark:bg-surface/40">
              <HomeViewSwitcher active="daily" todayCount={data?.stats.total} overdueCount={data?.stats.overdue} />
              <div className="flex flex-wrap items-center gap-1.5">
                <label className="sr-only" htmlFor="work-day">{t('daily.nextDay')}</label>
                <Input
                  id="work-day"
                  type="date"
                  className="h-8 w-36 bg-card/85 text-xs"
                  value={day || today}
                  onChange={(event) => {
                    setDay(event.target.value);
                    setPage(1);
                  }}
                />
                {day ? (
                  <Button variant="outline" size="sm" onClick={() => setDay('')}>
                    {t('daily.resetDate')}
                  </Button>
                ) : null}
                <Button
                  variant="outline"
                  size="sm"
                  className="bg-card/85"
                  loading={list.loading}
                  onClick={() => {
                    if (projectId) preparations.current.delete(projectId);
                    void list.run();
                    void overview.run();
                  }}
                >
                  {!list.loading ? <RefreshCw className="h-3.5 w-3.5" aria-hidden /> : null}
                  {t('daily.sync')}
                </Button>
              </div>
            </div>

            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1.5 px-5 py-3" data-testid="dashboard-greeting-bar">
              <div className="flex min-w-0 flex-wrap items-center gap-2.5">
                <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: 'var(--dk-dot-bg)' }} aria-hidden />
                <h1 className="text-[1.0625rem] font-semibold leading-snug tracking-[-0.02em] text-foreground">
                  {language === 'zh' ? `你好，${userName}` : `Hello, ${userName}`}
                </h1>
              </div>
              <p className="text-xs text-muted-foreground">
                <span>{dateLabel} · {project?.name || (language === 'zh' ? '当前项目' : 'Workspace')}</span>
                {data ? (
                  <>
                    {' · '}
                    {language === 'zh'
                      ? overdueCount > 0
                        ? `今日 ${todayTotal} 张精准开发卡（已完成 ${todayCompleted}），另有 ${overdueCount} 条逾期可补清`
                        : `今日 ${todayTotal} 张精准开发卡，已完成 ${todayCompleted} 张`
                      : overdueCount > 0
                        ? `${todayTotal} precision cards today (${todayCompleted} done), ${overdueCount} overdue`
                        : `${todayCompleted}/${todayTotal} precision cards completed today`}
                  </>
                ) : null}
              </p>
            </div>

            <div aria-label={t('daily.title')} className="dashboard-telemetry" data-testid="daily-telemetry-strip">
              <DashboardMetricCard
                label={t('daily.total')}
                value={data ? `${todayCompleted}/${todayTotal}` : '—'}
                detail={t('dailyRich.progressSub', { completed: todayCompleted, inProgress: todayInProgress })}
                chip={`${completionPct}%`}
                chipTone="chip-muted"
                icon={CalendarDays}
                iconClass="daily-medallion"
                onClick={() => {
                  setView('today');
                  setPage(1);
                }}
              />
              <DashboardMetricCard
                label={t('dailyRich.overdueTitle')}
                value={data ? overdueCount : '—'}
                detail={overdueCount > 0 ? t('dailyRich.overdueAction') : `${overdueCount} ${t('dailyRich.overdueUnit')}`}
                chip={overdueCount > 0 ? `${overdueCount}` : undefined}
                chipTone="chip-rose"
                icon={AlertTriangle}
                iconClass={
                  overdueCount > 0
                    ? 'border-amber-300/80 bg-amber-50/85 text-amber-700 dark:border-amber-500/30 dark:bg-amber-500/15 dark:text-amber-300'
                    : 'border-border/80 bg-surface text-muted-foreground'
                }
                highlightClass={overdueCount > 0 ? 'bg-amber-500/[0.04]' : undefined}
                valueClass={overdueCount > 0 ? 'text-amber-800 dark:text-amber-300' : undefined}
                onClick={() => jumpToOverdue()}
              />
              <DashboardMetricCard
                label={t('dailyRich.draftsTitle')}
                value={draftCount ?? '—'}
                detail={t('dailyRich.draftsAction')}
                icon={FilePenLine}
                iconClass="daily-medallion"
                onClick={() => openLetters('draft')}
              />
              <DashboardMetricCard
                label={t('dailyRich.quotesTitle')}
                value={quotingCount ?? '—'}
                detail={t('dailyRich.quotesAction')}
                icon={ReceiptText}
                iconClass="daily-medallion"
                onClick={() => navigate(ROUTES.quotations)}
              />
              <DashboardMetricCard
                label={t('dailyRich.devRateTitle')}
                value={typeof devRate === 'number' ? `${devRate}%` : '—'}
                detail={
                  overviewStats
                    ? `${t('dailyRich.overviewCustomers')} ${overviewStats.customer.total} · ${t('dailyRich.overviewSent30d')} ${overviewStats.letter.sent30d}`
                    : t('dailyRich.devRateAction')
                }
                chip={typeof devRate === 'number' ? `${devRate}%` : undefined}
                chipTone="chip-mint"
                icon={TrendingUp}
                iconClass="border-emerald-200/75 bg-emerald-50/75 text-emerald-700 dark:border-emerald-500/25 dark:bg-emerald-500/10 dark:text-emerald-300"
                onClick={() => navigate('/?view=overview')}
              />
            </div>

            {summaryData ? (
              <div
                className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-[#e8dfd4]/80 bg-white/45 px-5 py-1.5 text-[11.5px] text-muted-foreground dark:border-border/70 dark:bg-surface/35"
                data-testid="daily-weekly-synergy-bar"
              >
                <span className="font-medium text-foreground/85">{t('coop.weeklyBarTitle')}</span>
                <div className="flex flex-wrap items-center gap-x-3.5 gap-y-0.5 tabular-nums">
                  <span>已完成 <strong className="font-semibold text-foreground">{summaryData.completedThisWeek}</strong> 张</span>
                  <span>社媒/电话跟进 <strong className="font-semibold text-foreground">{summaryData.crossChannelDone}</strong> 次</span>
                  <span>核实联系人 <strong className="font-semibold text-foreground">{summaryData.contactsEnriched}</strong> 位</span>
                  <span>推进报价 <strong className="font-semibold text-foreground">{summaryData.quotesAdvanced}</strong> 单</span>
                  {summaryData.disqualifiedSaved > 0 ? (
                    <span>停止不对口 <strong className="font-semibold text-emerald-700 dark:text-emerald-300">{summaryData.disqualifiedSaved}</strong> 位</span>
                  ) : null}
                </div>
              </div>
            ) : null}
          </section>

          {list.error ? <ErrorState description={list.error} onRetry={() => void list.run()} /> : null}

          {/* C1: 15-Card Precision Battle Deck — Scheme B 3D Stacked Deck + Magnetic Dock */}
          <section className="panel min-w-0 overflow-hidden" data-testid="daily-battle-deck" aria-label={t('daily.list')}>
            {/* Compact Deck Filter & Search Bar */}
            <div className="space-y-2 border-b border-border/80 bg-surface/40 px-4 py-2.5 sm:px-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  {(['today', 'overdue', 'completed', 'history'] as const).map((item) => (
                    <button
                      key={item}
                      type="button"
                      aria-pressed={view === item}
                      onClick={() => {
                        setView(item);
                        setWorkingOnly(false);
                        setPage(1);
                      }}
                      className={cn(
                        'inline-flex min-h-7 items-center gap-1 rounded-md border px-2.5 py-0.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                        view === item
                          ? 'border-foreground bg-foreground text-background'
                          : 'border-border bg-card text-muted-foreground hover:text-foreground',
                      )}
                    >
                      {item === 'history' ? <History className="h-3 w-3" aria-hidden /> : null}
                      <span>{t(`daily.${item}`)}</span>
                      {item === 'today' && data ? <span className="tabular-nums opacity-85">({data.stats.total})</span> : null}
                      {item === 'overdue' && data ? <span className="tabular-nums opacity-85">({data.stats.overdue})</span> : null}
                    </button>
                  ))}

                  <button
                    type="button"
                    aria-pressed={workingOnly}
                    disabled={workingNowCount === 0 && !workingOnly}
                    data-testid="daily-working-now-filter"
                    onClick={() => setWorkingOnly((v) => !v)}
                    className={cn(
                      'inline-flex min-h-7 items-center gap-1.5 rounded-md border px-2.5 py-0.5 text-xs font-medium transition-colors disabled:opacity-45',
                      workingOnly
                        ? 'border-emerald-600 bg-emerald-600 text-white'
                        : 'border-emerald-500/35 bg-emerald-500/10 text-emerald-800 hover:bg-emerald-500/15 dark:text-emerald-300',
                    )}
                  >
                    <span
                      className={cn(
                        'h-1.5 w-1.5 rounded-full',
                        workingOnly ? 'bg-white' : workingNowCount > 0 ? 'bg-emerald-500' : 'bg-muted-foreground/50',
                      )}
                      aria-hidden
                    />
                    <span>{t('coop.workingNowFilter')}</span>
                    <span className="tabular-nums opacity-90">({workingNowCount})</span>
                  </button>

                  <span className="inline-flex items-center rounded-full bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-semibold tabular-nums text-emerald-700 dark:text-emerald-300">
                    {t('battleCard.sprintProgress', { completed: todayCompleted, total: todayTotal || (data?.target ?? 15) })}
                  </span>

                  {/* Sleek Minimalist Top 15-Segment Progress Rail */}
                  {items.length > 0 ? (
                    <div
                      className="hidden items-center gap-0.5 sm:flex"
                      data-testid="daily-slot-rail"
                      role="tablist"
                      aria-label={t('daily.list')}
                    >
                      {items.map((row, idx) => {
                        const isActive = row.id === selected;
                        const isDone = row.status === 'completed';
                        const companyName = row.customer.company || row.customer.name;
                        const cInfo = countryInfo(row.customer.country);
                        const missionLabel = t(`coop.mission.${row.customer.mission ?? 'bespoke'}`);
                        const slotNum = (page - 1) * (data?.limit ?? 20) + idx + 1;
                        return (
                          <button
                            key={row.id}
                            type="button"
                            role="tab"
                            aria-selected={isActive}
                            aria-label={`#${slotNum} ${companyName}`}
                            title={`#${slotNum} ${companyName}${cInfo ? ` (${cInfo.name})` : ''} · ${missionLabel}`}
                            onClick={() => {
                              setSelected(row.id);
                              setActionError('');
                              setNotice('');
                            }}
                            className={cn(
                              'h-1.5 rounded-full transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                              isActive
                                ? 'w-5 bg-foreground'
                                : isDone
                                  ? 'w-2.5 bg-emerald-500 hover:bg-emerald-600'
                                  : 'w-2 bg-border hover:bg-foreground/45',
                            )}
                          />
                        );
                      })}
                    </div>
                  ) : null}
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-muted-foreground" aria-hidden />
                    <label htmlFor="work-search" className="sr-only">{t('daily.search')}</label>
                    <Input
                      id="work-search"
                      className="h-7 w-40 bg-card pl-7 text-xs sm:w-44"
                      value={search}
                      placeholder={t('daily.search')}
                      onChange={(event) => setSearch(event.target.value)}
                    />
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-7 px-2 text-xs sm:hidden"
                    disabled={items.length <= 1}
                    onClick={() => selectCardAt(selectedIndex - 1)}
                  >
                    <ChevronLeft className="h-3.5 w-3.5" aria-hidden />
                    {t('battleCard.prevCard')}
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-7 px-2 text-xs sm:hidden"
                    disabled={items.length <= 1}
                    onClick={() => selectCardAt(selectedIndex + 1)}
                  >
                    {t('battleCard.nextCard')}
                    <ChevronRight className="h-3.5 w-3.5" aria-hidden />
                  </Button>
                </div>
              </div>

              {data && data.total > data.limit ? (
                <div className="flex items-center justify-between gap-2 pt-0.5 text-[11.5px] text-muted-foreground">
                  <span>{t('daily.page', { page, total: data.total })}</span>
                  <div className="flex gap-1.5">
                    <Button variant="outline" size="sm" className="h-7 px-2 text-xs" disabled={page === 1} onClick={() => setPage((p) => p - 1)}>
                      {t('daily.previous')}
                    </Button>
                    <Button variant="outline" size="sm" className="h-7 px-2 text-xs" disabled={page * data.limit >= data.total} onClick={() => setPage((p) => p + 1)}>
                      {t('daily.nextPage')}
                    </Button>
                  </div>
                </div>
              ) : null}
            </div>

            {/* Active 3D Stacked Battle Card + Magnetic Dock */}
            {list.loading && !data ? (
              <div className="py-12">
                <InlineLoader />
              </div>
            ) : data && !data.total ? (
              <p className="px-6 py-16 text-center text-sm leading-6 text-muted-foreground">
                {!query && view === 'today' ? t('daily.waiting') : t('daily.noMatches')}
              </p>
            ) : detail.error ? (
              <div className="p-6">
                <ErrorState description={detail.error} onRetry={() => void detail.run()} />
              </div>
            ) : detail.loading && !info ? (
              <div className="deck-stage px-4 py-12 sm:px-6">
                <InlineLoader />
              </div>
            ) : info && draft ? (
              <DailyBattleCard
                info={info}
                draft={draft}
                projectId={projectId}
                projectName={project?.name}
                cardNumber={selectedIndex >= 0 ? (page - 1) * (data?.limit ?? 20) + selectedIndex + 1 : 1}
                totalCards={data?.total ?? 1}
                canStep={items.length > 1}
                upcomingCount={upcomingCount}
                nextCompanyName={nextCompanyName}
                onPrevCard={() => selectCardAt(selectedIndex - 1)}
                onNextCard={() => selectCardAt(selectedIndex + 1)}
                today={today}
                hasUnsavedDraft={Boolean(drafts[key])}
                busy={busy}
                actionError={actionError}
                notice={notice}
                aiState={ai[key]}
                onEdit={edit}
                onSave={save}
                onRunAi={research}
                onOpenEvidence={openAnalysis}
                onOpenLetterDialog={(useAiDraft) => void openDirectLetterDialog(useAiDraft)}
                onOpenFollowUpDialog={() => setFollowUpOpen(true)}
                onCustomerUpdated={async () => {
                  await Promise.all([list.run(), detail.run(), overview.run(), synergySummary.run()]);
                }}
                onDisqualifyDone={async () => {
                  const nextOpen =
                    items.slice(selectedIndex + 1).find((row) => row.status !== 'completed') ??
                    items.find((row) => row.id !== info.task.id && row.status !== 'completed');
                  if (nextOpen) pendingSelectRef.current = nextOpen.id;
                  await Promise.all([list.run(), detail.run(), overview.run(), synergySummary.run()]);
                }}
              />
            ) : (
              <p className="py-16 text-center text-sm text-muted-foreground">{t('daily.noSelection')}</p>
            )}
          </section>
        </div>

        {/* Shared Right Sticky Embedded AI Assistant Dock — Anchored identically to OverviewDashboard */}
        {overviewStats ? (
          <EmbeddedAiDock
            stats={overviewStats}
            projectName={project?.name || '当前项目'}
            onOpenCustomers={openCustomers}
            onOpenLetters={openLetters}
          />
        ) : null}
      </div>

      {/* In-Place Precision Outreach Dialogs (Human-Reviewed Only, Zero Navigation Away) */}
      <SendLetterDialog
        open={letterDialogOpen}
        onOpenChange={setLetterDialogOpen}
        customer={letterCustomer}
        initialDraft={letterInitialDraft}
        onSent={() => {
          void detail.run();
          void overview.run();
          void synergySummary.run();
        }}
      />

      {info ? (
        <FollowUpDialog
          open={followUpOpen}
          onOpenChange={setFollowUpOpen}
          customerId={info.task.customerId}
          customerName={info.customer.company || info.customer.name}
          refreshDetail={false}
          onSaved={() => {
            void detail.run();
            void overview.run();
            void synergySummary.run();
          }}
        />
      ) : null}
    </div>
  );
}
