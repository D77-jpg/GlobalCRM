import { ChevronRight, Languages, SunMoon } from 'lucide-react';
import { Link } from 'react-router-dom';
import { PageHeader } from '@/components/common/page-header';
import { useVisibleNavItems, type SettingsGroup } from '@/components/layout/navigation';
import { Card } from '@/components/ui/card';
import { usePageTitle } from '@/hooks/use-ui';
import { useI18n } from '@/i18n';
import { useUiStore } from '@/store/ui.store';

const sections: SettingsGroup[] = ['personal', 'team', 'connections', 'system'];
const row = 'flex min-h-14 items-center gap-3 py-3 text-sm';

export function SettingsPage() {
  const { t, language, setLanguage } = useI18n();
  usePageTitle(t('inbox.settings'));
  const theme = useUiStore(state => state.theme);
  const setTheme = useUiStore(state => state.setTheme);
  const items = useVisibleNavItems();
  return <div className="workspace-page max-w-3xl">
    <PageHeader title={t('inbox.settings')} />
    {sections.map(section => {
      const links = items.filter(item => item.group === section);
      if (section !== 'personal' && !links.length) return null;
      return <Card key={section} className="p-4 sm:p-6">
        <section aria-labelledby={'settings-' + section}>
          <h2 id={'settings-' + section} className="mb-3 text-base font-semibold">{t(`settings.${section}`)}</h2>
          <div className="divide-y border-t">
            {section === 'personal' && <>
              <label className={row}>
                <Languages aria-hidden className="size-4 text-muted-foreground" />
                <span className="flex-1">{t('settings.language')}</span>
                <select value={language} onChange={event => setLanguage(event.target.value === 'en' ? 'en' : 'zh')} className="min-w-28">
                  <option value="zh">简体中文</option><option value="en">English</option>
                </select>
              </label>
              <label className={row}>
                <SunMoon aria-hidden className="size-4 text-muted-foreground" />
                <span className="flex-1">{t('settings.theme')}</span>
                <select value={theme} onChange={event => setTheme(event.target.value === 'dark' ? 'dark' : 'light')} className="min-w-28">
                  <option value="light">{t('settings.light')}</option><option value="dark">{t('settings.dark')}</option>
                </select>
              </label>
            </>}
            {links.map(item => <Link key={item.to} to={item.to}
              className={row + ' rounded-sm hover:text-primary hover:underline focus-visible:outline-ring'}>
              <item.icon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
              <span className="flex-1">{t(item.labelKey)}</span><ChevronRight aria-hidden className="size-4 text-muted-foreground" />
            </Link>)}
          </div>
        </section>
      </Card>;
    })}
  </div>;
}
