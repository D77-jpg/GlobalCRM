import { Link, Outlet, useLocation, useSearchParams } from 'react-router-dom';
import { useI18n } from '@/i18n';
import { cn } from '@/lib/utils';

const destinations = [
  { to: '/inbox', label: 'inbox.queues' },
  { to: '/mail', label: 'inbox.mail' },
  { to: '/channels', label: 'inbox.channels' },
  { to: '/inbox?filter=inquiries', label: 'inbox.inquiries' },
] as const;

export function InboxWorkspace() {
  const { t } = useI18n();
  const { pathname } = useLocation();
  const [params] = useSearchParams();
  const current = pathname === '/inbox' && (params.get('filter') === 'inquiries' || params.has('inquiry'))
    ? '/inbox?filter=inquiries' : pathname;

  return <div className="min-w-0 space-y-4">
    <nav aria-label={t('inbox.sources')} className="flex flex-wrap gap-x-5 gap-y-1 border-b">
      {destinations.map(item => <Link key={item.to} to={item.to}
        aria-current={current === item.to ? 'page' : undefined}
        className={cn('flex min-h-11 items-center border-b-2 px-1 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
          current === item.to ? 'border-primary font-semibold text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground')}>
        {t(item.label)}
      </Link>)}
    </nav>
    <Outlet />
  </div>;
}
