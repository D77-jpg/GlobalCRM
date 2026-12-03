import * as React from 'react';
import { Link } from 'react-router-dom';
import { BarChart3, ClipboardList } from 'lucide-react';
import { useI18n } from '@/i18n';
import { cn } from '@/lib/utils';

export interface HomeViewSwitcherProps {
  active: 'daily' | 'overview';
  todayCount?: number;
  overdueCount?: number;
}

export function HomeViewSwitcher({
  active,
  todayCount,
  overdueCount,
}: HomeViewSwitcherProps): React.JSX.Element {
  const { t } = useI18n();

  return (
    <nav
      data-testid="home-view-switcher"
      aria-label={t('homeSwitch.aria')}
      className="inline-flex items-center rounded-lg border border-border bg-muted/70 p-0.5 text-xs"
    >
      <Link
        to="/"
        aria-current={active === 'daily' ? 'page' : undefined}
        className={cn(
          'inline-flex min-h-8 items-center gap-1.5 rounded-md px-3 py-1 font-medium transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
          active === 'daily'
            ? 'bg-background text-foreground shadow-xs'
            : 'text-muted-foreground hover:text-foreground',
        )}
      >
        <ClipboardList className="h-3.5 w-3.5 shrink-0" aria-hidden />
        <span>{t('daily.title')}</span>
        {typeof todayCount === 'number' ? (
          <span
            className={cn(
              'rounded-full px-1.5 py-0.5 text-[10px] font-semibold tabular-nums leading-none',
              active === 'daily' ? 'bg-foreground text-background' : 'border border-border bg-background text-foreground',
            )}
          >
            {todayCount}
          </span>
        ) : null}
        {typeof overdueCount === 'number' && overdueCount > 0 ? (
          <span className="rounded-full bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums leading-none text-amber-800 dark:text-amber-300">
            {t('homeSwitch.overdueTag', { count: overdueCount })}
          </span>
        ) : null}
      </Link>

      <Link
        to="/?view=overview"
        aria-current={active === 'overview' ? 'page' : undefined}
        className={cn(
          'inline-flex min-h-8 items-center gap-1.5 rounded-md px-3 py-1 font-medium transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
          active === 'overview'
            ? 'bg-background text-foreground shadow-xs'
            : 'text-muted-foreground hover:text-foreground',
        )}
      >
        <BarChart3 className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden />
        <span>{t('daily.overview')}</span>
        <span className="rounded-full bg-primary/10 px-1.5 py-0.5 text-[10px] font-medium leading-none text-primary">
          {t('homeSwitch.overviewBadge')}
        </span>
      </Link>
    </nav>
  );
}
