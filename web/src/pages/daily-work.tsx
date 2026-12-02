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
import { DailyBattleCard, missionDotClass, type BattleDraft } from '@/components/dashboard/daily-battle-card';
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
  SalesWorkCoopMission,
  SalesWorkDetail,
  SalesWorkList,
  SalesWorkTask,
} from '@/types/sales-work';
import '@/components/dashboard/dashboard.css';

const DOCK_MISSION_THEME: Record<
  SalesWorkCoopMission,
  { border: string; activeBorder: string; glow: string; halo: string }
> = {
  cross_channel: {
    border: 'hover:border-purple-500 hover:text-purple-700 dark:hover:text-purple-300',
    activeBorder: 'border-purple-400',
    glow: 'rgba(139, 92, 246, 0.34)',
    halo: 'rgba(139, 92, 246, 0.22)',
  },
  gatekeeper: {
    border: 'hover:border-amber-500 hover:text-amber-700 dark:hover:text-amber-300',
    activeBorder: 'border-amber-400',
    glow: 'rgba(245, 158, 11, 0.34)',
    halo: 'rgba(245, 158, 11, 0.22)',
  },
  closing: {
    border: 'hover:border-emerald-500 hover:text-emerald-700 dark:hover:text-emerald-300',
    activeBorder: 'border-emerald-400',
    glow: 'rgba(16, 185, 129, 0.34)',
    halo: 'rgba(16, 185, 129, 0.22)',
  },
  bespoke: {
    border: 'hover:border-sky-500 hover:text-sky-700 dark:hover:text-sky-300',
    activeBorder: 'border-sky-400',
    glow: 'rgba(14, 165, 233, 0.34)',
    halo: 'rgba(14, 165, 233, 0.22)',
  },
};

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
  const items = data?.items ?? [];
  const selectedIndex = items.findIndex((item) => item.id === selected);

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

  const magneticDock = items.length > 0 ? (
    <div className="flex flex-col items-center gap-2">
      <div
        className="deck-magnetic-dock"
        data-testid="daily-slot-rail"
        role="tablist"
        aria-label={t('daily.list')}
      >
        {items.map((row, idx) => {
          const isActive = row.id === selected;
          const isDone = row.status === 'completed';
          const isDeferredOrOverdue = row.plannedDay !== data?.day;
          const mission: SalesWorkCoopMission = row.customer.mission ?? 'bespoke';
          const theme = DOCK_MISSION_THEME[mission];
          const companyName = row.customer.company || row.customer.name;
          const cInfo = countryInfo(row.customer.country);
          const missionLabel = t(`coop.mission.${mission}`);
          const slotNum = (page - 1) * (data?.limit ?? 20) + idx + 1;
          return (
            <button
              key={row.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              title={`#${slotNum} ${companyName}${cInfo ? ` (${cInfo.name})` : ''} · ${missionLabel}`}
              onClick={() => {
                setSelected(row.id);
                setActionError('');
                setNotice('');
              }}
              style={
                {
                  '--dot-glow': theme.glow,
                  '--dot-halo': theme.halo,
                } as React.CSSProperties
              }
              className={cn(
                'deck-dock-dot focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                isActive
                  ? isDone
                    ? 'border-emerald-400 bg-emerald-600 text-white'
                    : cn('bg-[#261c17] text-[#fdf7ef] dark:bg-amber-400 dark:text-slate-950', theme.activeBorder)
                  : isDone
                    ? 'border-emerald-500/40 bg-emerald-500/12 text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-300'
                    : isDeferredOrOverdue
                      ? 'border-amber-500/40 bg-amber-500/12 text-amber-800 hover:bg-card dark:text-amber-300'
                      : cn('bg-[#f7f2ea] text-[#6d5b4b] hover:bg-white dark:bg-surface dark:text-muted-foreground', theme.border),
              )}
            >
              <span className="leading-none">{isDone && !isActive ? '✓' : String(slotNum).padStart(2, '0')}</span>
              {!isDone ? (
                <span
                  className={cn(
                    'pointer-events-none absolute -bottom-0.5 h-1.5 w-1.5 rounded-full ring-1 ring-card',
                    missionDotClass(mission),
                  )}
                  aria-hidden
                />
              ) : null}
              <span className="deck-dock-tip" aria-hidden>
                {companyName}
                {cInfo ? ` · ${cInfo.name}` : ''} · {missionLabel}
              </span>
            </button>
          );
        })}
      </div>
      <div className="flex flex-wrap items-center justify-center gap-x-3.5 gap-y-1 text-[10.5px] text-muted-foreground">
        <span className="inline-flex items-center gap-1"><span className="h-1.5 w-1.5 rounded-full bg-purple-500" aria-hidden />{t('coop.mission.cross_channel')}</span>
        <span className="inline-flex items-center gap-1"><span className="h-1.5 w-1.5 rounded-full bg-amber-500" aria-hidden />{t('coop.mission.gatekeeper')}</span>
        <span className="inline-flex items-center gap-1"><span className="h-1.5 w-1.5 rounded-full bg-emerald-500" aria-hidden />{t('coop.mission.closing')}</span>
        <span className="inline-flex items-center gap-1"><span className="h-1.5 w-1.5 rounded-full bg-sky-500" aria-hidden />{t('coop.mission.bespoke')}</span>
      </div>
    </div>
  ) : null;

  return (
    <div className="workspace-page dashboard-page" data-testid="daily-work">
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
                <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-gradient-to-br from-[#d9a66c] to-[#8c5a2b] shadow-[0_0_8px_rgba(217,166,108,0.55)]" aria-hidden />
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
                iconClass="border-[#e5d5c0] bg-[#f7efe3] text-[#8c6438] dark:border-amber-500/25 dark:bg-amber-500/10 dark:text-amber-300"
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
                iconClass="border-[#e5d5c0] bg-[#f7efe3] text-[#8c6438] dark:border-amber-500/25 dark:bg-amber-500/10 dark:text-amber-300"
                onClick={() => openLetters('draft')}
              />
              <DashboardMetricCard
                label={t('dailyRich.quotesTitle')}
                value={quotingCount ?? '—'}
                detail={t('dailyRich.quotesAction')}
                icon={ReceiptText}
                iconClass="border-[#e5d5c0] bg-[#f7efe3] text-[#8c6438] dark:border-amber-500/25 dark:bg-amber-500/10 dark:text-amber-300"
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

                  <span className="inline-flex items-center rounded-full bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-semibold tabular-nums text-emerald-700 dark:text-emerald-300">
                    {t('battleCard.sprintProgress', { completed: todayCompleted, total: todayTotal || (data?.target ?? 15) })}
                  </span>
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
              <div className="deck-stage px-4 py-8 sm:px-6">
                <div className="py-10">
                  <InlineLoader />
                </div>
                {magneticDock ? <div className="mt-4">{magneticDock}</div> : null}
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
                dock={magneticDock}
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
                  await Promise.all([list.run(), detail.run(), overview.run()]);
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
          }}
        />
      ) : null}
    </div>
  );
}
