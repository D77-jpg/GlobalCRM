import { Link } from 'react-router-dom';
import { PageHeader } from '@/components/common/page-header';
import { NAV_ITEMS } from '@/components/layout/sidebar';
import { Card, CardContent } from '@/components/ui/card';
import { usePageTitle } from '@/hooks/use-ui';
import { useI18n } from '@/i18n';
import { selectCanManageProjects, selectIsAdmin, selectIsPlatformAdmin, useAuthStore } from '@/store/auth.store';
import { selectDeploymentFeatures, useMetaStore } from '@/store/meta.store';

export function SettingsPage() {
  const { t } = useI18n();
  usePageTitle(t('inbox.settings'));
  const admin = useAuthStore(selectIsAdmin);
  const platform = useAuthStore(selectIsPlatformAdmin);
  const manager = useAuthStore(selectCanManageProjects);
  const features = useMetaStore(selectDeploymentFeatures);
  const links = NAV_ITEMS.filter(item => item.group !== 'workspace' &&
    (!item.adminOnly || admin) && (!item.managerOnly || manager) && (!item.platformOnly || platform) &&
    (!item.featureFlag || features[item.featureFlag]));
  return <div className="workspace-page">
    <PageHeader title={t('inbox.settings')} />
    <Card>
      <CardContent className="grid gap-2 p-4 sm:grid-cols-2 xl:grid-cols-3">
        {links.map(item => <Link key={item.to} to={item.to}
          className="flex min-h-12 items-center gap-3 rounded-md border px-3 py-2 text-sm font-medium hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring">
          <item.icon className="size-4 shrink-0 text-muted-foreground" />{t(item.labelKey)}
        </Link>)}
      </CardContent>
    </Card>
  </div>;
}
