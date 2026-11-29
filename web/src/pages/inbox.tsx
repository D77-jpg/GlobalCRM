import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ChevronRight, FileClock, Globe2, Mail, MessageSquare, Search } from 'lucide-react';
import { GlobalSiteInquiries } from '@/components/customers/globalsite-inquiries';
import { PageHeader } from '@/components/common/page-header';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { useAsync } from '@/hooks/use-async';
import { useDebouncedValue } from '@/hooks/use-debounce';
import { usePageTitle } from '@/hooks/use-ui';
import { useI18n } from '@/i18n';
import { apiGet } from '@/lib/api';
import { formatDateTime, formatShortDateTime } from '@/lib/format';
import { cn } from '@/lib/utils';
import { useProjectStore } from '@/store/project.store';

const filters = ['all', 'reply', 'unlinked', 'mail', 'channels', 'inquiries', 'drafts'] as const;
type Filter = typeof filters[number];
const queueFilters = ['all', 'reply', 'unlinked', 'drafts'] as const;
const icons = { drafts: FileClock, mail: Mail, channels: MessageSquare, inquiries: Globe2 };
type Entry = {
  id: string; source: 'mail' | 'channels' | 'inquiries' | 'drafts'; at: string; title: string;
  summary: string; customerId?: string; status?: 'draft' | 'scheduled' | 'queued' | 'retrying'; unread?: boolean; href: string;
};
type Response = { items: Entry[]; nextCursor: string | null };

function InboxList() {
  const { t } = useI18n();
  const [params, setParams] = useSearchParams();
  const candidate = params.get('filter') as Filter;
  const filter = filters.includes(candidate) ? candidate : 'all';
  const isQueue = queueFilters.some(value => value === filter);
  const [search, setSearch] = useState('');
  const query = useDebouncedValue(search.trim(), 300);
  const [pagination, setPagination] = useState({ filter, query, cursors: [] as string[] });
  const pages = pagination.filter === filter && pagination.query === query ? pagination.cursors : [];
  const cursor = pages.at(-1);
  const { data, error, loading, run } = useAsync(() => apiGet<Response>('/inbox', {
    params: { filter, search: query || undefined, cursor, limit: 30 },
  }), [filter, query, cursor]);
  function switchFilter(value: Filter) {
    const next = new URLSearchParams(params);
    next.set('filter', value);
    setParams(next);
    setPagination({ filter: value, query, cursors: [] });
  }
  function link(entry: Entry) {
    if (entry.source !== 'inquiries') return entry.href;
    const next = new URLSearchParams(params);
    next.set('inquiry', entry.id);
    next.set('customer', entry.customerId!);
    return '/inbox?' + next;
  }
  return <Card>
    <section className="min-w-0 space-y-4 p-4 sm:p-6" aria-label={t(`inbox.${filter}`)}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        {isQueue ? <>
          <div role="group" aria-label={t('inbox.queues')} className="hidden flex-wrap gap-1 sm:flex">
            {queueFilters.map(value => <button type="button" key={value} aria-pressed={filter === value}
              onClick={() => switchFilter(value)}
              className={cn('min-h-11 rounded-md px-3 text-sm hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring',
                filter === value ? 'bg-secondary font-semibold' : 'text-muted-foreground')}>
              {t(`inbox.${value}`)}
            </button>)}
          </div>
          <select aria-label={t('inbox.view')} value={filter} onChange={event => switchFilter(event.target.value as Filter)} className="w-full sm:hidden">
            {queueFilters.map(value => <option key={value} value={value}>{t(`inbox.${value}`)}</option>)}
          </select>
        </> : <h2 className="text-lg font-semibold">{t(`inbox.${filter}`)}</h2>}
        <div className="relative w-full md:max-w-64">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input type="search" className="pl-9" value={search} maxLength={160}
            aria-label={t('inbox.search')} placeholder={t('inbox.search')}
            onChange={event => { setSearch(event.target.value); setPagination({ filter, query, cursors: [] }); }} />
        </div>
      </div>
      {error && <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-destructive">{error}
        <Button type="button" variant="outline" onClick={() => void run()}>{t('common.retry')}</Button></div>}
      {loading ? <p role="status" className="text-sm text-muted-foreground">{t('common.loading')}</p>
        : data?.items.length === 0 && !error && <p className="text-sm text-muted-foreground">{t('inbox.empty')}</p>}
      {!loading && !error && !!data?.items.length && <ul className="divide-y border-y">
        {data.items.map(entry => {
          const Icon = icons[entry.source];
          return <li key={entry.source + ':' + entry.id}>
            <Link to={link(entry)} className="group flex min-h-16 items-center gap-3 rounded-sm px-1 py-3 hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring sm:px-2">
              <span className="relative hidden size-8 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground sm:flex">
                <Icon aria-hidden className="size-4" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline justify-between gap-2">
                  <p className={cn('min-w-0 break-words text-sm', entry.unread ? 'font-semibold' : 'font-medium')}>
                    {entry.unread && <><span aria-hidden className="mr-2 inline-block size-1.5 rounded-full bg-primary align-middle" /><span className="sr-only">{t('inbox.unread')} </span></>}
                    {entry.title || t(`inbox.${entry.source}`)}
                  </p>
                  <time className="shrink-0 text-xs tabular-nums text-muted-foreground" dateTime={entry.at} title={formatDateTime(entry.at)}>{formatShortDateTime(entry.at)}</time>
                </div>
                <div className="mt-1 flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
                  {entry.status ? <Badge variant="outline">{t(`inbox.${entry.status}`)}</Badge> : <span>{t(`inbox.${entry.source}`)}</span>}
                  {entry.summary && <span className="min-w-0 truncate border-l pl-2">{entry.summary}</span>}
                </div>
              </div>
              <ChevronRight aria-hidden className="hidden size-4 shrink-0 text-muted-foreground sm:block" />
            </Link>
          </li>;
        })}
      </ul>}
      <div className="flex flex-wrap gap-2">
        {pages.length > 0 && <Button type="button" className="min-h-11" variant="outline" disabled={loading}
          onClick={() => setPagination({ filter, query, cursors: pages.slice(0, -1) })}>{t('account.previous')}</Button>}
        {!error && data?.nextCursor && <Button type="button" className="min-h-11" variant="outline" disabled={loading}
          onClick={() => setPagination({ filter, query, cursors: [...pages, data.nextCursor!] })}>{t('inbox.more')}</Button>}
      </div>
    </section>
  </Card>;
}

export function InboxPage() {
  const { t } = useI18n();
  usePageTitle(t('inbox.title'));
  const projectId = useProjectStore(state => state.activeProject?.id);
  const [params] = useSearchParams();
  const inquiry = params.get('inquiry');
  const customer = params.get('customer');
  const detail = inquiry && customer && /^[a-f0-9]{24}$/.test(inquiry) && /^[a-f0-9]{24}$/.test(customer);
  return <div className="workspace-page min-w-0">
    <PageHeader title={t('inbox.title')} description={detail ? undefined : t('inbox.purpose')} />
    {detail ? <>
      <Button asChild variant="outline" className="min-h-11 self-start"><Link to={'/inbox?filter=' + (params.get('filter') ?? 'inquiries')}>{t('inbox.back')}</Link></Button>
      <GlobalSiteInquiries key={projectId + ':' + inquiry} customerId={customer} inquiryId={inquiry} />
    </> : <InboxList key={projectId} />}
  </div>;
}
