import * as React from 'react';
import { Link, useBeforeUnload, useBlocker } from 'react-router-dom';
import { useWorkspaceDirty, useWorkspacePage } from '@/components/workspace/workspace-context';
import {
  AlertTriangle,
  CalendarDays,
  Check,
  CheckCircle2,
  Clock3,
  ClipboardList,
  ExternalLink,
  FilePenLine,
  History,
  Loader2,
  Mail,
  PlayCircle,
  ReceiptText,
  RefreshCw,
  Search,
  Sparkles,
  TrendingUp,
  Users,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { ErrorState, InlineLoader } from '@/components/common/empty-state';
import { HomeViewSwitcher } from '@/components/dashboard/home-view-switcher';
import {
  DashboardMetricCard,
  EmbeddedAiDock,
  publishSalesWorkBadges,
} from '@/components/dashboard/dashboard-shared';
import { useDashboardNavigation } from '@/components/dashboard/dashboard-navigation';
import { useWorkspaceNavigate } from '@/hooks/use-workspace-navigate';
import { useI18n } from '@/i18n';
import { apiGet, apiPatch, apiPost, toErrorMessage } from '@/lib/api';
import { cn } from '@/lib/utils';
import { formatShortDateTime } from '@/lib/format';
import { customerDetailPath, LETTER_STATUS_LABEL, ROUTES } from '@/constants';
import { useAsync } from '@/hooks/use-async';
import { useOverviewStats } from '@/hooks/use-queries';
import { usePageTitle } from '@/hooks/use-ui';
import { useAuthStore } from '@/store/auth.store';
import { useMetaStore } from '@/store/meta.store';
import { useProjectStore } from '@/store/project.store';
import { useUiStore } from '@/store/ui.store';
import type { SalesWorkTask, SalesWorkList, SalesWorkDetail, SalesWorkCheck, SalesWorkStatus } from '@/types/sales-work';
import '@/components/dashboard/dashboard.css';

type Draft = { expectedVersion: number; note: string; checks: SalesWorkCheck[]; nextAction: string; nextDay: string; analysisId?: string };
type Analysis = { id: string; customerId: string; facts: { text: string }[]; gaps: { text: string }[]; recommendations: { text: string }[] };
const checks: SalesWorkCheck[] = ['profile', 'signals', 'fit', 'approach'];
const draftOf = (task: SalesWorkTask): Draft => ({
  expectedVersion: task.version,
  note: task.note,
  checks: task.checks,
  nextAction: task.nextAction,
  nextDay: task.nextDay ?? '',
  ...(task.analysisId ? { analysisId: task.analysisId } : {}),
});

function WorkStatus({ status }: { status: SalesWorkStatus }) {
  const { t } = useI18n();
  const Icon = status === 'completed' ? CheckCircle2 : status === 'in_progress' ? PlayCircle : Clock3;
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium',
        status === 'completed'
          ? 'border-status-developed/20 bg-status-developed/10 text-status-developed'
          : status === 'in_progress'
            ? 'border-amber-500/20 bg-amber-500/10 text-amber-800 dark:text-amber-300'
            : 'border-border bg-surface text-muted-foreground',
      )}
    >
      <Icon className="h-3 w-3" aria-hidden />
      {t(status === 'completed' ? 'daily.completed' : status === 'in_progress' ? 'daily.inProgress' : 'daily.pending')}
    </span>
  );
}

export function DailyWorkPage(): React.JSX.Element {
  const { t, language } = useI18n();
  usePageTitle(t('daily.title'));
  const workspace = useWorkspacePage();
  const navigate = useWorkspaceNavigate();
  const project = useProjectStore((s) => s.activeProject);
  const projectId = project?.id;
  const user = useAuthStore((s) => s.user);
  const mailChannel = useMetaStore((s) => s.mailChannel);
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
  const [search, setSearch] = React.useState('');
  const [page, setPage] = React.useState(1);
  const [day, setDay] = React.useState('');
  const [selected, setSelected] = React.useState('');
  const pendingSelectRef = React.useRef('');
  const [drafts, setDrafts] = React.useState<Record<string, Draft>>({});
  const [notice, setNotice] = React.useState('');
  const [actionError, setActionError] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [deferring, setDeferring] = React.useState(false);
  const [ai, setAi] = React.useState<Record<string, { loading: boolean; result?: Analysis; error?: string }>>({});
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
    setPage(1);
    setDay('');
  }, [projectId]);

  const headers = { 'x-project-id': projectId ?? '' };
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

  const overduePeek = useAsync(
    async () => {
      if (!projectId || view !== 'today' || day || overdueCount <= 0) return null;
      return { ...(await apiGet<SalesWorkList>('/sales-work?view=overdue&page=1', { headers })), projectId };
    },
    [projectId, view, day, overdueCount],
    { fallbackMessage: t('daily.error') },
  );
  const overduePeekItems =
    overduePeek.data && overduePeek.data.projectId === projectId ? overduePeek.data.items.slice(0, 3) : [];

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
        setDeferring(false);
        return;
      }
    }
    if (!data.items.some((row) => row.id === selected)) {
      const next = data.items[0]?.id ?? '';
      setSelected(next);
      if (next) {
        setNotice('');
        setActionError('');
        setDeferring(false);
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

  const edit = (patch: Partial<Draft>) => {
    if (!info || !draft) return;
    setNotice('');
    setActionError('');
    setDrafts((values) => ({ ...values, [key]: { ...(values[key] ?? draft), ...patch } }));
  };

  const today = data?.day ?? '';

  async function save(action: 'start' | 'save' | 'complete' | 'defer') {
    if (!info || !draft || busy) return;
    if (action === 'complete' && !draft.note.trim()) {
      setActionError(t('daily.completeHint'));
      return;
    }
    const originalProject = projectId;
    const taskId = info.task.id;
    setBusy(true);
    setActionError('');
    setNotice('');
    try {
      const payload = { ...draft, nextDay: draft.nextDay || null, action };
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
      setNotice(t(action === 'complete' ? 'daily.done' : action === 'defer' ? 'daily.deferred' : 'daily.saved'));
      setDeferring(false);
      await Promise.all([list.run(), detail.run()]);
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
      const result = await apiPost<Analysis>(
        '/agent/customer-analyses',
        { customerId, idempotencyKey: crypto.randomUUID() },
        { headers, timeout: 180000 },
      );
      if (result.customerId !== customerId) throw Error(t('daily.error'));
      if (scope.current === originalProject) setAi((values) => ({ ...values, [key]: { loading: false, result } }));
    } catch (error) {
      if (scope.current === originalProject) {
        setAi((values) => ({ ...values, [key]: { loading: false, error: toErrorMessage(error, t('daily.error')) } }));
      }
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
  const currentAi = ai[key];

  const jumpToOverdue = (taskId?: string) => {
    if (taskId) pendingSelectRef.current = taskId;
    setView('overdue');
    setPage(1);
    setActionError('');
    setNotice('');
    setDeferring(false);
  };

  return (
    <div className="workspace-page dashboard-page" data-testid="daily-work">
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_316px] xl:items-start 2xl:grid-cols-[minmax(0,1fr)_344px]">
        {/* Left Main Workspace Column — Pixel-aligned with OverviewDashboard */}
        <div className="flex min-w-0 flex-col gap-4">
          {/* Unified Trade OS Command Header + Integrated Hairline KPI Ribbon */}
          <section className="panel overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 bg-surface/40 px-5 py-2.5">
              <HomeViewSwitcher active="daily" todayCount={data?.stats.total} overdueCount={data?.stats.overdue} />
              <div className="flex flex-wrap items-center gap-1.5">
                <label className="sr-only" htmlFor="work-day">{t('daily.nextDay')}</label>
                <Input
                  id="work-day"
                  type="date"
                  className="h-8 w-36 text-xs"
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
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                <h1 className="text-[1.0625rem] font-semibold leading-snug tracking-[-0.02em] text-foreground">
                  {language === 'zh' ? `你好，${userName}` : `Hello, ${userName}`}
                </h1>
                {mailChannel === 'mock' ? (
                  <span className="inline-flex items-center rounded-full border border-amber-300/60 bg-amber-50/80 px-2 py-0.5 text-[10.5px] font-medium text-amber-800 dark:border-amber-400/25 dark:bg-amber-400/10 dark:text-amber-200">
                    {language === 'zh' ? '模拟发送' : 'Mock mail'}
                  </span>
                ) : null}
              </div>
              <p className="text-xs text-muted-foreground">
                <span>{dateLabel} · {project?.name || (language === 'zh' ? '当前项目' : 'Workspace')}</span>
                {data ? (
                  <>
                    {' · '}
                    {language === 'zh'
                      ? overdueCount > 0
                        ? `今日 ${todayTotal} 项安排，另有 ${overdueCount} 条逾期可顺手清理`
                        : `今日 ${todayTotal} 项客户安排，已完成 ${todayCompleted} 项`
                      : overdueCount > 0
                        ? `${todayTotal} scheduled today, ${overdueCount} overdue to clear`
                        : `${todayCompleted}/${todayTotal} tasks completed today`}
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
                iconClass="border-indigo-200/75 bg-indigo-50/75 text-indigo-600 dark:border-indigo-500/25 dark:bg-indigo-500/10 dark:text-indigo-300"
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
                iconClass="border-sky-200/75 bg-sky-50/75 text-sky-600 dark:border-sky-500/25 dark:bg-sky-500/10 dark:text-sky-300"
                onClick={() => openLetters('draft')}
              />
              <DashboardMetricCard
                label={t('dailyRich.quotesTitle')}
                value={quotingCount ?? '—'}
                detail={t('dailyRich.quotesAction')}
                icon={ReceiptText}
                iconClass="border-violet-200/75 bg-violet-50/75 text-violet-600 dark:border-violet-500/25 dark:bg-violet-500/10 dark:text-violet-300"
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
                iconClass="border-emerald-200/75 bg-emerald-50/75 text-emerald-600 dark:border-emerald-500/25 dark:bg-emerald-500/10 dark:text-emerald-300"
                onClick={() => navigate('/?view=overview')}
              />
            </div>
          </section>

          {list.error ? <ErrorState description={list.error} onRetry={() => void list.run()} /> : null}

          {/* Unified Master-Detail Workbench (Single panel, zero nested card-in-card clutter) */}
          <section
            className="panel grid min-w-0 overflow-hidden lg:grid-cols-[296px_minmax(0,1fr)]"
            data-testid="daily-split-workbench"
            aria-label={t('daily.list')}
          >
            {/* Compact Master Queue */}
            <div className="flex min-w-0 flex-col border-b border-border/80 bg-surface/35 lg:border-b-0 lg:border-r">
              <div className="space-y-2.5 border-b border-border/75 p-3">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" aria-hidden />
                  <label htmlFor="work-search" className="sr-only">{t('daily.search')}</label>
                  <Input
                    id="work-search"
                    className="h-8 bg-card pl-8 text-xs"
                    value={search}
                    placeholder={t('daily.search')}
                    onChange={(event) => setSearch(event.target.value)}
                  />
                </div>
                <div className="flex flex-wrap gap-1" aria-label={t('daily.list')}>
                  {(['today', 'overdue', 'completed', 'history'] as const).map((item) => (
                    <button
                      key={item}
                      type="button"
                      aria-pressed={view === item}
                      onClick={() => {
                        setView(item);
                        setPage(1);
                      }}
                      className={cn(
                        'inline-flex min-h-7 items-center gap-1 rounded-md border px-2 py-0.5 text-[11.5px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                        view === item
                          ? 'border-foreground bg-foreground text-background'
                          : 'border-border bg-card text-muted-foreground hover:text-foreground',
                      )}
                    >
                      {item === 'history' ? <History className="h-3 w-3" aria-hidden /> : null}
                      <span>{t(`daily.${item}`)}</span>
                      {item === 'overdue' && data ? <span className="tabular-nums opacity-85">({data.stats.overdue})</span> : null}
                    </button>
                  ))}
                </div>
              </div>

              {list.loading && !data ? (
                <div className="py-8">
                  <InlineLoader />
                </div>
              ) : null}

              <ul className="max-h-[26rem] divide-y divide-border/55 overflow-y-auto" aria-label={t('daily.list')}>
                {data?.items.map((row) => {
                  const isActive = selected === row.id;
                  return (
                    <li key={row.id}>
                      <button
                        type="button"
                        aria-pressed={isActive}
                        onClick={() => {
                          setSelected(row.id);
                          setActionError('');
                          setNotice('');
                          setDeferring(false);
                        }}
                        className={cn(
                          'block w-full px-3.5 py-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
                          isActive
                            ? 'bg-card shadow-[inset_3px_0_0_hsl(var(--foreground))]'
                            : 'hover:bg-card/70',
                        )}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <strong className="truncate text-[13px] font-semibold text-foreground">
                            {row.customer.company || row.customer.name}
                          </strong>
                          <WorkStatus status={row.status} />
                        </div>
                        <p className="mt-1 flex items-center gap-1 truncate text-xs text-muted-foreground">
                          <ClipboardList className="h-3 w-3 shrink-0" aria-hidden />
                          <span className="truncate">{row.sourceKind === 'automation' ? t('daily.researchTitle') : row.title}</span>
                        </p>
                        {row.plannedDay !== data.day ? (
                          <p className="mt-0.5 text-[11px] font-medium text-amber-800 dark:text-amber-300">
                            {t('daily.scheduledFor', { day: row.plannedDay })}
                          </p>
                        ) : null}
                        {row.reviewRequired ? (
                          <p className="mt-0.5 text-[11px] font-medium text-amber-800 dark:text-amber-300">{t('daily.review')}</p>
                        ) : null}
                      </button>
                    </li>
                  );
                })}
              </ul>

              {data && !data.total ? (
                <p className="px-4 py-8 text-center text-xs leading-5 text-muted-foreground">
                  {!query && view === 'today' ? t('daily.waiting') : t('daily.noMatches')}
                </p>
              ) : null}

              {data && data.total > data.limit ? (
                <div className="flex items-center justify-between gap-2 border-t border-border/75 px-3 py-2 text-[11.5px] text-muted-foreground">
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

              {/* Seamless Inline Overdue Quick-Peek inside the same queue rail */}
              {view === 'today' && !day && overdueCount > 0 && overduePeekItems.length > 0 ? (
                <div
                  className="mt-auto border-t border-border/80 bg-amber-500/[0.03]"
                  data-testid="daily-overdue-peek"
                >
                  <div className="flex items-center justify-between gap-2 border-b border-amber-500/15 px-3.5 py-2">
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-amber-800 dark:text-amber-300">
                      <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden />
                      {t('dailyRich.overduePeekTitle')}
                    </span>
                    <button
                      type="button"
                      onClick={() => jumpToOverdue()}
                      className="text-[11px] font-medium text-amber-800 hover:underline dark:text-amber-300"
                    >
                      {t('dailyRich.overduePeekMore', { count: overdueCount })}
                    </button>
                  </div>
                  <ul className="divide-y divide-amber-500/10">
                    {overduePeekItems.map((item) => (
                      <li key={item.id}>
                        <button
                          type="button"
                          onClick={() => jumpToOverdue(item.id)}
                          className="group flex w-full items-center justify-between gap-2 px-3.5 py-2 text-left transition-colors hover:bg-amber-500/[0.06]"
                        >
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-xs font-medium text-foreground">
                              {item.customer.company || item.customer.name}
                            </p>
                            <p className="truncate text-[11px] text-muted-foreground">
                              {item.plannedDay} · {item.sourceKind === 'automation' ? t('daily.researchTitle') : item.title}
                            </p>
                          </div>
                          <span className="shrink-0 text-[11px] font-medium text-amber-800 transition-transform group-hover:translate-x-0.5 dark:text-amber-300">
                            {t('dailyRich.overduePeekGo')}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </div>

            {/* Flat Focused Detail Canvas (Zero Nested Box Clutter) */}
            <div className="min-w-0 bg-card p-5 sm:p-6" aria-label={t('daily.notes')} aria-busy={detail.loading || busy}>
              {detail.error ? <ErrorState description={detail.error} onRetry={() => void detail.run()} /> : null}
              {actionError ? <p role="alert" className="mb-3 text-sm text-destructive">{actionError}</p> : null}
              {notice ? (
                <p role="status" className="mb-3 flex items-center gap-2 text-sm text-status-developed">
                  <Check className="h-4 w-4" aria-hidden />
                  {notice}
                </p>
              ) : null}
              {detail.loading && !info ? <InlineLoader /> : null}
              {!selected && !list.loading ? (
                <p className="py-16 text-center text-sm text-muted-foreground">{t('daily.noSelection')}</p>
              ) : null}

              {info && draft ? (
                <div>
                  {/* Flat Header */}
                  <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border/75 pb-4">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="break-words text-lg font-semibold tracking-tight text-foreground">
                          {info.customer.company || info.customer.name}
                        </h2>
                        <WorkStatus status={info.task.status} />
                      </div>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {[info.customer.name, info.customer.industry, info.customer.interestedProducts].filter(Boolean).join(' · ')}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Button asChild variant="outline" size="sm">
                        <Link to={customerDetailPath(info.task.customerId)}>
                          <ExternalLink className="h-3.5 w-3.5" aria-hidden />
                          {t('daily.customer')}
                        </Link>
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        loading={currentAi?.loading}
                        disabled={info.task.status === 'completed'}
                        onClick={() => void research()}
                      >
                        <Sparkles className="h-3.5 w-3.5" aria-hidden />
                        {t('daily.ai')}
                      </Button>
                    </div>
                  </div>

                  {/* Flat Hairline-Divided Workbench Body */}
                  <div className="divide-y divide-border/60" data-testid="daily-detail-body">
                    {info.task.reviewRequired || currentAi?.loading || currentAi?.error ? (
                      <div className="space-y-2 py-3.5">
                        {info.task.reviewRequired ? (
                          <p role="status" className="rounded-lg border border-amber-500/20 bg-amber-500/5 p-3 text-xs leading-5 text-amber-900 dark:text-amber-200">
                            <strong>{t('daily.review')}</strong> · {t('daily.reviewHint')}
                          </p>
                        ) : null}
                        {currentAi?.loading ? (
                          <p role="status" className="flex items-center gap-2 text-xs text-muted-foreground">
                            <Loader2 className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" aria-hidden />
                            {t('daily.aiRunning')}
                          </p>
                        ) : null}
                        {currentAi?.error ? <p role="alert" className="text-xs text-destructive">{currentAi.error}</p> : null}
                      </div>
                    ) : null}

                    {/* Section 1: Checklist in compact 2-column grid */}
                    <div className="py-4">
                      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                        <h2 className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                          <Users className="h-3.5 w-3.5 text-muted-foreground" aria-hidden />
                          <span>
                            {t('daily.doToday')} · {info.task.sourceKind === 'automation' ? t('daily.researchTitle') : info.task.title}
                          </span>
                        </h2>
                        <span className="text-[11px] tabular-nums text-muted-foreground">
                          {draft.checks.length}/{checks.length}
                        </span>
                      </div>
                      <fieldset disabled={busy || info.task.status === 'completed'}>
                        <legend className="sr-only">{t('daily.doToday')}</legend>
                        <div className="grid grid-cols-1 gap-x-4 gap-y-0.5 sm:grid-cols-2">
                          {checks.map((check) => (
                            <label
                              key={check}
                              className="flex min-h-9 cursor-pointer items-center gap-2 rounded-md px-1 text-xs leading-5 text-foreground/90 transition-colors hover:bg-surface/70"
                            >
                              <input
                                type="checkbox"
                                className="h-3.5 w-3.5 shrink-0 accent-foreground"
                                checked={draft.checks.includes(check)}
                                onChange={(event) =>
                                  edit({
                                    checks: event.target.checked
                                      ? [...draft.checks, check]
                                      : draft.checks.filter((c) => c !== check),
                                  })
                                }
                              />
                              <span>{t(`daily.${check}`)}</span>
                            </label>
                          ))}
                        </div>
                      </fieldset>
                    </div>

                    {/* Section 2: Automation status */}
                    <div className="py-3.5">
                      <h2 className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-foreground">
                        <Mail className="h-3.5 w-3.5 text-muted-foreground" aria-hidden />
                        <span>{t('daily.automation')}</span>
                      </h2>
                      {info.automation.length ? (
                        <ul className="space-y-1 text-xs leading-5 text-muted-foreground">
                          {info.automation.map((letter) => (
                            <li key={letter.id} className="flex flex-wrap items-center gap-x-2">
                              <span className="tabular-nums">{formatShortDateTime(letter.at)}</span>
                              <span>{letter.step ? t('daily.step', { step: letter.step }) : '—'}</span>
                              <span>{LETTER_STATUS_LABEL[letter.status as keyof typeof LETTER_STATUS_LABEL] ?? letter.status}</span>
                              {letter.channel === 'mock' ? (
                                <span className="rounded border border-amber-500/25 bg-amber-500/5 px-1.5 text-[10.5px] text-amber-800 dark:text-amber-300">
                                  {t('daily.mock')}
                                </span>
                              ) : null}
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="text-xs leading-5 text-muted-foreground">{t('daily.autoWaiting')}</p>
                      )}
                    </div>

                    {/* Section 3: Notes, AI Preview, Next Action & Controls */}
                    <div className="space-y-3 pt-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label htmlFor="work-notes" className="text-xs font-semibold text-foreground">
                          {t('daily.notes')}
                        </label>
                        {info.task.analysisId ? (
                          <Button
                            variant="ghost"
                            size="sm" className="h-7 px-2 text-xs"
                            onClick={() => openAnalysis(info.task.analysisId!, info.task.customerId)}
                          >
                            {t('daily.evidence')}
                          </Button>
                        ) : null}
                      </div>

                      {currentAi?.result && info.task.status !== 'completed' ? (
                        <div className="rounded-lg border border-border bg-surface/65 p-3 text-xs">
                          <p className="mb-1.5 text-muted-foreground">{t('daily.aiReady')}</p>
                          {currentAi.result.facts.slice(0, 4).map((fact, index) => (
                            <p key={index} className="mb-1 leading-5">• {fact.text}</p>
                          ))}
                          <div className="mt-2 flex flex-wrap gap-2">
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => {
                                const result = currentAi.result!;
                                const text = [
                                  t('daily.facts'),
                                  ...result.facts.map((f) => '• ' + f.text),
                                  t('daily.gaps'),
                                  ...result.gaps.map((f) => '• ' + f.text),
                                  t('daily.recommendations'),
                                  ...result.recommendations.map((f) => '• ' + f.text),
                                ].join('\n');
                                const note = (draft.note ? draft.note + '\n\n' : '') + text;
                                if (note.length > 5000) {
                                  setActionError(t('daily.notesTooLong'));
                                  return;
                                }
                                edit({ note, analysisId: result.id });
                              }}
                            >
                              {t('daily.useAi')}
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => openAnalysis(currentAi.result!.id, info.task.customerId)}
                            >
                              {t('daily.evidence')}
                            </Button>
                          </div>
                        </div>
                      ) : null}

                      <Textarea
                        id="work-notes"
                        className="min-h-24 bg-surface/40 text-sm leading-6 focus:bg-card"
                        maxLength={5000}
                        disabled={busy || info.task.status === 'completed'}
                        value={draft.note}
                        placeholder={t('daily.notesHint')}
                        onChange={(event) => edit({ note: event.target.value })}
                      />

                      <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_168px]">
                        <div>
                          <label className="sr-only" htmlFor="work-next-action">{t('daily.nextAction')}</label>
                          <Input
                            id="work-next-action"
                            className="h-9 text-xs"
                            maxLength={1000}
                            disabled={busy || info.task.status === 'completed'}
                            value={draft.nextAction}
                            placeholder={t('daily.nextAction')}
                            onChange={(event) => edit({ nextAction: event.target.value })}
                          />
                        </div>
                        <div>
                          <label htmlFor="work-next-day" className="sr-only">{t('daily.nextDay')}</label>
                          <Input
                            id="work-next-day"
                            type="date"
                            className="h-9 w-full text-xs"
                            disabled={busy || info.task.status === 'completed'}
                            value={draft.nextDay}
                            onChange={(event) => edit({ nextDay: event.target.value })}
                          />
                        </div>
                      </div>

                      {info.task.status !== 'completed' ? (
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <Button size="sm" loading={busy} onClick={() => void save('complete')}>
                              <Check className="h-3.5 w-3.5" aria-hidden />
                              {t('daily.complete')}
                            </Button>
                            <Button variant="outline" size="sm" disabled={busy} onClick={() => void save('save')}>
                              {t('daily.save')}
                            </Button>
                            <Button variant="ghost" size="sm" disabled={busy} onClick={() => setDeferring(!deferring)}>
                              {t('daily.defer')}
                            </Button>
                          </div>
                          <span className="text-[11px] text-muted-foreground">
                            {drafts[key] ? t('daily.unsaved') : t('daily.savedAt', { time: formatShortDateTime(info.task.updatedAt) })}
                          </span>
                        </div>
                      ) : (
                        <p className="text-[11px] text-muted-foreground">
                          {t('daily.savedAt', { time: formatShortDateTime(info.task.updatedAt) })}
                        </p>
                      )}

                      {deferring ? (
                        <div className="rounded-lg border border-border bg-surface p-3">
                          <p className="mb-2.5 text-xs leading-5">{t('daily.deferHint')}</p>
                          <Button variant="outline" size="sm" disabled={busy} onClick={() => void save('defer')}>
                            {t('daily.deferConfirm')}
                          </Button>
                        </div>
                      ) : null}

                      <details className="max-h-40 overflow-y-auto border-t border-border/70 pt-2">
                        <summary className="flex min-h-8 cursor-pointer items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground">
                          <History className="h-3.5 w-3.5" aria-hidden />
                          {t('daily.taskHistory')}
                        </summary>
                        <ol className="mt-2 space-y-2 pb-1 text-xs leading-5 text-muted-foreground">
                          {info.task.history?.map((entry, index) => (
                            <li key={index}>
                              <p>
                                {formatShortDateTime(entry.at)} ·{' '}
                                {t(
                                  (
                                    {
                                      arranged: 'daily.arranged',
                                      start: 'daily.start',
                                      save: 'daily.saveEvent',
                                      complete: 'daily.completeEvent',
                                      defer: 'daily.deferEvent',
                                    } as const
                                  )[entry.action],
                                )}{' '}
                                · {entry.day}
                              </p>
                              {entry.note ? <p className="mt-0.5 whitespace-pre-wrap break-words">{entry.note}</p> : null}
                            </li>
                          ))}
                        </ol>
                      </details>
                    </div>
                  </div>
                </div>
              ) : null}
            </div>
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
    </div>
  );
}
