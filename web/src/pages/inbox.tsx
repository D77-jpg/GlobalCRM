import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { GlobalSiteInquiries } from '@/components/customers/globalsite-inquiries';
import { PageHeader } from '@/components/common/page-header';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { useAsync } from '@/hooks/use-async';
import { useDebouncedValue } from '@/hooks/use-debounce';
import { usePageTitle } from '@/hooks/use-ui';
import { useI18n } from '@/i18n';
import { apiGet } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { useProjectStore } from '@/store/project.store';

const filters = ['all', 'reply', 'unlinked', 'mail', 'channels', 'inquiries', 'drafts'] as const;
type Filter = typeof filters[number];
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
  const [search, setSearch] = useState('');
  const query = useDebouncedValue(search.trim(), 300);
  const [pages, setPages] = useState<string[]>([]);
  const cursor = pages.at(-1);
  const { data, error, loading, run } = useAsync(() => apiGet<Response>('/inbox', {
    params: { filter, search: query || undefined, cursor, limit: 30 },
  }), [filter, query, cursor]);
  function switchFilter(value: Filter) {
    const next = new URLSearchParams(params);
    next.set('filter', value);
    setParams(next);
    setPages([]);
  }
  function link(entry: Entry) {
    if (entry.source !== 'inquiries') return entry.href;
    const next = new URLSearchParams(params);
    next.set('inquiry', entry.id);
    next.set('customer', entry.customerId!);
    return '/inbox?' + next;
  }
  return <Card className="min-w-0">
    <CardContent className="space-y-4 p-4">
      <div className="flex flex-wrap gap-2">
        {filters.map(value => <Button key={value} type="button" variant={filter === value ? 'secondary' : 'outline'}
          aria-pressed={filter === value} className="min-h-11" onClick={() => switchFilter(value)}>{t(`inbox.${value}`)}</Button>)}
      </div>
      <Input type="search" className="min-h-11" value={search} maxLength={160}
        aria-label={t('inbox.search')} placeholder={t('inbox.search')}
        onChange={event => { setSearch(event.target.value); setPages([]); }} />
      {error && <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-destructive">{error}
        <Button type="button" variant="outline" onClick={() => void run()}>{t('common.retry')}</Button></div>}
      {loading ? <p role="status" className="text-sm text-muted-foreground">{t('common.loading')}</p>
        : data?.items.length === 0 && !error && <p className="text-sm text-muted-foreground">{t('inbox.empty')}</p>}
      {!loading && <ul className="divide-y border-y">
        {data?.items.map(entry => <li key={entry.source + ':' + entry.id}>
          <Link to={link(entry)} className="grid min-h-14 gap-x-3 gap-y-1 rounded-sm px-2 py-3 transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring sm:grid-cols-[minmax(0,1fr)_auto]">
            <div className="min-w-0 space-y-1 break-words">
              <p className={entry.unread ? 'font-semibold' : 'font-medium'}>{entry.title || t(`inbox.${entry.source}`)}</p>
              {entry.summary && <p className="text-sm text-muted-foreground">{entry.summary}</p>}
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground sm:justify-end">
              {entry.status ? <Badge variant="outline">{t(`inbox.${entry.status}`)}</Badge>
                : entry.title && <Badge variant="outline">{t(`inbox.${entry.source}`)}</Badge>}
              <time dateTime={entry.at}>{formatDateTime(entry.at)}</time>
            </div>
          </Link>
        </li>)}
      </ul>}
      <div className="flex flex-wrap gap-2">
        {pages.length > 0 && <Button type="button" className="min-h-11" variant="outline" disabled={loading}
          onClick={() => setPages(current => current.slice(0, -1))}>{t('account.previous')}</Button>}
        {data?.nextCursor && <Button type="button" className="min-h-11" variant="outline" disabled={loading}
          onClick={() => setPages(current => [...current, data.nextCursor!])}>{t('inbox.more')}</Button>}
      </div>
    </CardContent>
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
    <PageHeader title={t('inbox.title')} actions={<div className="flex flex-wrap gap-2">
      <Button asChild variant="outline" className="min-h-11"><Link to="/mail">{t('nav.mail')}</Link></Button>
      <Button asChild variant="outline" className="min-h-11"><Link to="/channels">{t('nav.channels')}</Link></Button>
      <Button asChild variant="outline" className="min-h-11"><Link to="/letters">{t('nav.letters')}</Link></Button>
    </div>} />
    {detail ? <>
      <Button asChild variant="outline" className="min-h-11 self-start"><Link to={'/inbox?filter=' + (params.get('filter') ?? 'inquiries')}>{t('inbox.back')}</Link></Button>
      <GlobalSiteInquiries key={projectId + ':' + inquiry} customerId={customer} inquiryId={inquiry} />
    </> : <InboxList key={projectId} />}
  </div>;
}
