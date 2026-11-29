import { BellRing, Clock, FileText, Globe2, Inbox, MailSearch, Send } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useI18n } from '@/i18n';
import { cn } from '@/lib/utils';
import { selectIsAdmin, useAuthStore } from '@/store/auth.store';

const folders = [
  { key: 'inbox', label: 'inbox.mailInbox', icon: Inbox },
  { key: 'inquiries', label: 'inbox.inquiries', icon: Globe2 },
  { key: 'drafts', label: 'inbox.draft', icon: FileText },
  { key: 'sent', label: 'inbox.sent', icon: Send },
  { key: 'tasks', label: 'inbox.tasks', icon: Clock },
  { key: 'followup', label: 'inbox.followup', icon: BellRing },
  { key: 'unknown', label: 'inbox.unknown', icon: MailSearch },
] as const;

export type MailFolder = typeof folders[number]['key'];

export function MailFolders({ active, total, onNavigate }: {
  active?: MailFolder;
  total?: number;
  onNavigate?: () => void;
}) {
  const { t } = useI18n();
  const admin = useAuthStore(selectIsAdmin);
  return <nav aria-label={t('inbox.mailFolders')} className="flex min-w-0 flex-wrap items-center gap-1.5">
    {folders.filter(item => admin || item.key !== 'unknown').map(item => {
      const selected = active === item.key;
      const to = item.key === 'inquiries' || item.key === 'drafts'
        ? '/inbox?filter=' + item.key : '/mail?folder=' + item.key;
      return <Link key={item.key} to={to} onClick={onNavigate} aria-current={selected ? 'page' : undefined}
        className={cn('inline-flex min-h-11 items-center gap-2 rounded-lg px-3.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40',
          selected ? 'bg-primary text-primary-foreground shadow-sm' : 'border border-border/80 bg-card text-muted-foreground hover:border-primary/35 hover:text-foreground')}>
        <item.icon className="size-3.5" aria-hidden />{t(item.label)}
        {selected && total !== undefined && <span className="rounded-full bg-white/20 px-1.5 py-0.5 text-[10.5px] font-semibold tabular-nums">{total}</span>}
      </Link>;
    })}
  </nav>;
}
