import { useRef, useState, type KeyboardEvent } from 'react';
import { Link } from 'react-router-dom';
import { useWorkspaceNavigate as useNavigate } from '@/hooks/use-workspace-navigate';
import { toast } from 'sonner';
import { PageHeader } from '@/components/common/page-header';
import { FollowUpDialog } from '@/components/customers/follow-up-dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useAsync } from '@/hooks/use-async';
import { useDebouncedValue } from '@/hooks/use-debounce';
import { useMediaQuery, usePageTitle } from '@/hooks/use-ui';
import { useI18n } from '@/i18n';
import { apiGet, apiPatch, toErrorMessage } from '@/lib/api';
import { formatMoney } from '@/lib/format';
import { readStorage, writeStorage } from '@/lib/utils';
import { useAuthStore } from '@/store/auth.store';
import { useProjectStore } from '@/store/project.store';
import type { Paginated, QuotationCurrency } from '@/types';

const stages = ['inquiry', 'quoting', 'negotiating', 'won', 'lost', 'unset'] as const;
const moveStages = stages.filter(stage => stage !== 'unset');
type Stage = typeof stages[number];
type Deal = {
  id: string; accountId: string; title: string; company: string; updatedAt: string;
  expectedAmount: number | null; currency: QuotationCurrency | null;
};
type Lane = Paginated<Deal> & { stage: Stage };
type View = { name: string; search: string; stage: Stage | 'all'; width: number };
type QueueCursor = { afterId: string; afterAt: string };
type QueuePage = { items: { id: string; name: string }[]; next: QueueCursor | null };
const selectClass = 'min-h-11 min-w-0 rounded-md border bg-background px-2 text-sm focus-visible:ring-2 focus-visible:ring-ring';

function FollowUpQueue({ onClose }: { onClose: () => void }) {
  const { t } = useI18n();
  const [handled, setHandled] = useState<string[]>([]);
  const [cursor, setCursor] = useState<QueueCursor | null>(null);
  const result = useAsync(() => apiGet<QueuePage>('/accounts/follow-up-queue', { params: cursor }), [cursor]);
  const remaining = result.data?.items.filter(customer => !handled.includes(customer.id)) ?? [];
  const current = remaining[0];

  return <section className="rounded-md border bg-card p-3">
    <p className="text-sm" role="status">{result.loading ? t('common.loading') : current
      ? t('account.boardFollowUpRemaining', { count: remaining.length })
      : result.data?.next ? t('account.boardFollowUpMore') : t('account.boardFollowUpDone')}</p>
    {result.error && <p role="alert" className="text-sm text-destructive">{result.error}</p>}
    <div className="mt-2 flex flex-wrap gap-2">
      <Button type="button" variant="outline" onClick={onClose}>{t('common.cancel')}</Button>
      {result.error && <Button type="button" variant="outline" onClick={() => void result.run()}>{t('common.retry')}</Button>}
      {!result.loading && !current && result.data?.next && <Button type="button"
        onClick={() => setCursor(result.data!.next)}>{t('account.next')}</Button>}
    </div>
    {!result.loading && current && <FollowUpDialog key={current.id} open customerId={current.id} customerName={current.name}
      refreshDetail={false}
      onOpenChange={open => { if (!open) onClose(); }}
      onSavedAndNext={() => {
        setHandled(items => [...items, current.id]);
        if (remaining.length === 1 && result.data?.next) setCursor(result.data.next);
      }} />}
  </section>;
}

function Board({ storageKey, readOnly }: { storageKey: string; readOnly: boolean }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const mobile = useMediaQuery('(max-width: 767px)');
  const [views, setViews] = useState(() => {
    const stored = readStorage<unknown>(storageKey, []);
    if (!Array.isArray(stored)) return [];
    return stored.filter((value): value is View => value && typeof value.name === 'string'
      && typeof value.search === 'string' && (value.stage === 'all' || stages.includes(value.stage)))
      .slice(0, 12).map(value => ({ ...value, width: [224, 264, 304].includes(value.width) ? value.width : 224 }));
  });
  const [choice, setChoice] = useState('');
  const [name, setName] = useState('');
  const [search, setSearch] = useState('');
  const [stage, setStage] = useState<Stage | 'all'>('all');
  const [width, setWidth] = useState(224);
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState(false);
  const mutation = useRef(false);
  const dragging = useRef<Deal | null>(null);
  const [mutationError, setMutationError] = useState('');
  const [followUpOpen, setFollowUpOpen] = useState(false);
  const [followUpDeal, setFollowUpDeal] = useState<Deal>();
  const needle = useDebouncedValue(search.trim(), 250);
  const visibleStage = mobile && stage === 'all' ? 'inquiry' : stage;
  const queryKey = JSON.stringify([visibleStage, needle, page]);
  const { data: result, error, loading, run } = useAsync(async () => ({
    queryKey,
    lanes: await apiGet<Lane[]>('/accounts/deal-board', {
      params: { stage: visibleStage === 'all' ? undefined : visibleStage, search: needle || undefined, page },
    }),
  }), [queryKey]);
  const data = result?.queryKey === queryKey && search.trim() === needle ? result.lanes : null;
  const waiting = loading || (!data && !error);

  function updateViews(next: View[]) {
    setViews(next);
    writeStorage(storageKey, next);
  }

  async function move(deal: Deal, target: typeof moveStages[number]) {
    if (mutation.current || readOnly || waiting) return;
    mutation.current = true;
    setBusy(true);
    setMutationError('');
    try {
      await apiPatch('/accounts/' + deal.accountId + '/deals/' + deal.id + '/stage', {
        stage: target, expectedUpdatedAt: deal.updatedAt,
      });
      toast.success(t('account.boardStageChanged'));
    } catch (failure) {
      setMutationError(toErrorMessage(failure));
    } finally {
      await run();
      mutation.current = false;
      setBusy(false);
    }
  }

  function moveFocus(event: KeyboardEvent<HTMLDivElement>) {
    const focus = event.target;
    if (!(focus instanceof HTMLAnchorElement) || !focus.matches('[data-deal-link]') ||
      event.altKey || event.ctrlKey || event.metaKey || event.repeat || !['j', 'k', 'r', 'e'].includes(event.key)) return;
    if (event.key === 'e' || event.key === 'r') {
      if (readOnly) return;
      const deal = data?.flatMap(lane => lane.items).find(row => row.id === focus.dataset.dealLink);
      if (!deal) return;
      event.preventDefault();
      if (event.key === 'r') setFollowUpDeal(deal);
      else navigate('/customers/' + deal.accountId + '?deal=' + deal.id + '&editDeal=1#account-deals');
      return;
    }
    const links = [...event.currentTarget.querySelectorAll<HTMLAnchorElement>('[data-deal-link]')];
    const next = links[links.indexOf(focus) + (event.key === 'j' ? 1 : -1)];
    if (!next) return;
    event.preventDefault();
    next.focus();
  }

  return <div className="space-y-4">
    {!readOnly && <Button type="button" variant="outline" className="min-h-11" onClick={() => setFollowUpOpen(true)}>
      {t('account.boardFollowUp')}
    </Button>}
    {followUpOpen && <FollowUpQueue onClose={() => setFollowUpOpen(false)} />}
    {followUpDeal && <FollowUpDialog key={followUpDeal.id} open customerId={followUpDeal.accountId} customerName={followUpDeal.company}
      refreshDetail={false}
      onOpenChange={open => { if (!open) setFollowUpDeal(undefined); }} />}
    <div className="flex flex-wrap items-end gap-2">
      <label className="grid min-w-0 flex-1 gap-1 text-sm">
        {t('account.boardSearch')}
        <Input value={search} type="search" className="min-h-11" maxLength={160}
          onChange={event => { setSearch(event.target.value); setPage(1); }} />
      </label>
      {!mobile && <label className="grid gap-1 text-sm">
        {t('account.boardColumnWidth')}
        <select className={selectClass} value={width} onChange={event => setWidth(Number(event.target.value))}>
          <option value={224}>{t('account.boardCompact')}</option>
          <option value={264}>{t('account.boardDefaultWidth')}</option>
          <option value={304}>{t('account.boardWide')}</option>
        </select>
      </label>}
      <label className="grid gap-1 text-sm">
        {t('account.stage')}
        <select className={selectClass} value={visibleStage} onChange={event => {
          setStage(event.target.value as Stage | 'all'); setPage(1);
        }}>
          {!mobile && <option value="all">{t('account.boardAllStages')}</option>}
          {stages.map(value => <option key={value} value={value}>{t(`account.${value}`)}</option>)}
        </select>
      </label>
    </div>
    <div className="flex flex-wrap items-end gap-2 rounded-md border bg-card p-3">
      <label className="grid min-w-0 gap-1 text-sm">{t('account.boardViews')}
        <select className={selectClass} value={choice} onChange={event => {
          const view = views.find(item => item.name === event.target.value);
          setChoice(view?.name ?? '');
          if (view) { setSearch(view.search); setStage(view.stage); setWidth(view.width); setPage(1); }
        }}>
          <option value="">{t('account.unset')}</option>
          {views.map(view => <option key={view.name}>{view.name}</option>)}
        </select>
      </label>
      <form className="flex flex-wrap items-end gap-2" onSubmit={event => {
        event.preventDefault();
        const nextName = name.trim();
        if (!nextName) return;
        const other = views.filter(view => view.name !== nextName);
        updateViews([...other.slice(-11), { name: nextName, search, stage, width }]);
        setChoice(nextName);
        setName('');
      }}>
        <label className="grid min-w-0 gap-1 text-sm">{t('account.boardViewName')}
          <Input className="min-h-11" value={name} maxLength={48} onChange={event => setName(event.target.value)} />
        </label>
        <Button type="submit" className="min-h-11" variant="outline" disabled={!name.trim()}>{t('account.boardSaveView')}</Button>
      </form>
      {choice && <Button type="button" className="min-h-11" variant="ghost" onClick={() => {
        updateViews(views.filter(view => view.name !== choice)); setChoice('');
      }}>{t('account.boardRemoveView')}</Button>}
    </div>
    {waiting && <p role="status" className="text-sm text-muted-foreground">{t('common.loading')}</p>}
    {(error || mutationError) && <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-destructive">
      {error ?? mutationError}
      <Button type="button" variant="outline" onClick={() => { setMutationError(''); void run(); }}>{t('common.retry')}</Button>
    </div>}
    {!waiting && data && <div onKeyDown={moveFocus} className={visibleStage === 'all'
      ? 'grid grid-flow-col gap-3 overflow-x-auto pb-3' : 'grid gap-3'}
      style={visibleStage === 'all' ? { gridAutoColumns: `minmax(${width}px,1fr)` } : undefined}>
      {data.map(lane => <section key={lane.stage} className="min-w-0 space-y-3 rounded-lg border bg-muted/25 p-3"
        onDragOver={event => {
          if (dragging.current && lane.stage !== 'unset' && !busy) event.preventDefault();
        }}
        onDrop={event => {
          const deal = dragging.current;
          dragging.current = null;
          if (!deal || lane.stage === 'unset' || lane.items.some(item => item.id === deal.id)) return;
          event.preventDefault();
          void move(deal, lane.stage);
        }}>
        <h2 className="flex justify-between gap-2 font-semibold">
          {t(`account.${lane.stage}`)} <span className="tabular-nums text-muted-foreground">{lane.total}</span>
        </h2>
        {lane.items.length === 0 && <p className="text-sm text-muted-foreground">{t('account.boardNoDeals')}</p>}
        {lane.items.map(deal => <article key={deal.id} draggable={!mobile && !readOnly && !busy}
          className="space-y-2 rounded-md border bg-card p-3 text-sm [overflow-wrap:anywhere]"
          onDragStart={event => {
            dragging.current = deal;
            event.dataTransfer.effectAllowed = 'move';
            event.dataTransfer.setData('text/plain', deal.id);
          }}
          onDragEnd={() => { dragging.current = null; }}>
          <Link data-deal-link={deal.id} to={'/customers/' + deal.accountId + '?deal=' + deal.id + '#account-deals'}
            className="block rounded-sm font-medium underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring">
            {deal.title}
          </Link>
          <p className="text-muted-foreground">{deal.company}</p>
          {deal.expectedAmount !== null && deal.currency && <p className="tabular-nums">{formatMoney(deal.expectedAmount, deal.currency)}</p>}
          {!readOnly && <select aria-label={t('account.boardMove')} className={selectClass + ' w-full'}
            value="" disabled={busy} onChange={event => void move(deal, event.target.value as typeof moveStages[number])}>
            <option value="" disabled>{t('account.boardMove')}</option>
            {moveStages.filter(value => value !== lane.stage).map(value => <option key={value} value={value}>{t(`account.${value}`)}</option>)}
          </select>}
        </article>)}
        <div className="flex flex-wrap gap-2">
          {lane.hasPrev && <Button type="button" variant="outline" onClick={() => {
            setStage(lane.stage); setPage(lane.page - 1);
          }}>{t('account.previous')}</Button>}
          {lane.hasNext && <Button type="button" variant="outline" onClick={() => {
            setStage(lane.stage); setPage(lane.page + 1);
          }}>{t('account.next')}</Button>}
        </div>
      </section>)}
    </div>}
  </div>;
}

export function DealBoardPage() {
  const { t } = useI18n();
  const project = useProjectStore(state => state.activeProject?.id);
  const user = useAuthStore(state => state.user);
  usePageTitle(t('account.board'));
  const key = 'globalcrm.deal-views.' + user?.id + '.' + project;
  return <div className="workspace-page min-w-0" data-no-translate>
    <PageHeader title={t('account.board')} actions={<Button asChild variant="outline" className="min-h-11">
      <Link to="/customers">{t('account.boardCustomers')}</Link>
    </Button>} />
    {project && user && <Board key={key} storageKey={key} readOnly={user.role === 'viewer'} />}
  </div>;
}
