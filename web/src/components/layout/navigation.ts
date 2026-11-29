import * as React from 'react';
import type { TranslationKey } from '@/i18n';
import { ROUTES } from '@/constants';
import { selectDeploymentFeatures, useMetaStore } from '@/store/meta.store';
import { selectCanManageProjects, selectIsAdmin, selectIsPlatformAdmin, useAuthStore } from '@/store/auth.store';
import {
  Activity,
  BookOpen,
  Bot,
  Building2,
  CreditCard,
  FileText,
  FolderKanban,
  Globe2,
  Inbox,
  KeyRound,
  LayoutDashboard,
  Mail,
  MessageSquare,
  Package,
  ReceiptText,
  Send,
  Settings2,
  ShieldCheck,
  Sparkles,
  Target,
  UserCog,
  Users,
} from 'lucide-react';

export type SettingsGroup = 'personal' | 'team' | 'connections' | 'system';

export interface NavItem {
  to: string;
  labelKey: TranslationKey;
  group: 'workspace' | 'secondary' | SettingsGroup;
  icon: React.ComponentType<{ className?: string }>;
  end?: boolean;
  adminOnly?: boolean;
  managerOnly?: boolean;
  platformOnly?: boolean;
  featureFlag?: 'billing' | 'multiOrg';
}

export const NAV_ITEMS: NavItem[] = [
  // 工作空间 · 核心外贸销售主链路
  { to: ROUTES.dashboard, labelKey: 'nav.dashboard', group: 'workspace', icon: LayoutDashboard, end: true },
  { to: ROUTES.prospecting, labelKey: 'nav.prospecting', group: 'workspace', icon: Target, end: false },
  { to: ROUTES.customs, labelKey: 'nav.tradeIntelligence', group: 'secondary', icon: Globe2 },
  { to: ROUTES.outreachAutomation, labelKey: 'nav.outreach', group: 'secondary', icon: Bot },
  { to: ROUTES.letters, labelKey: 'nav.letters', group: 'secondary', icon: Send },
  { to: ROUTES.customers, labelKey: 'nav.customers', group: 'workspace', icon: Users, end: false },
  { to: '/inbox', labelKey: 'inbox.title', group: 'workspace', icon: Inbox },
  { to: '/mail', labelKey: 'nav.mail', group: 'secondary', icon: Mail },
  { to: ROUTES.channels, labelKey: 'nav.channels', group: 'secondary', icon: MessageSquare },
  { to: ROUTES.quotations, labelKey: 'nav.quotations', group: 'workspace', icon: ReceiptText, end: false },
  { to: '/knowledge', labelKey: 'nav.knowledge', group: 'workspace', icon: BookOpen, end: false },
  { to: ROUTES.templates, labelKey: 'nav.templates', group: 'secondary', icon: FileText },
  { to: ROUTES.products, labelKey: 'nav.products', group: 'workspace', icon: Package, end: false },
  { to: '/settings', labelKey: 'inbox.settings', group: 'workspace', icon: Settings2, end: true },

  { to: ROUTES.oauthApplications, labelKey: 'oauth.title', group: 'personal', icon: ShieldCheck },
  { to: ROUTES.projects, labelKey: 'nav.projects', group: 'team', icon: FolderKanban, end: true, managerOnly: true },
  { to: ROUTES.onboarding, labelKey: 'nav.onboarding', group: 'team', icon: Sparkles, managerOnly: true },
  { to: ROUTES.users, labelKey: 'nav.users', group: 'team', icon: UserCog, adminOnly: true },
  { to: ROUTES.organization, labelKey: 'nav.organization', group: 'team', icon: Building2, managerOnly: true },
  { to: '/projects/integrations', labelKey: 'integrations.title', group: 'connections', icon: KeyRound, end: true, managerOnly: true },
  { to: ROUTES.mailCompliance, labelKey: 'nav.compliance', group: 'connections', icon: ShieldCheck, managerOnly: true },
  { to: ROUTES.oauthClients, labelKey: 'oauth.clients', group: 'connections', icon: KeyRound, platformOnly: true, featureFlag: 'multiOrg' },
  { to: ROUTES.aiSettings, labelKey: 'nav.aiSettings', group: 'system', icon: Settings2, adminOnly: true },
  { to: ROUTES.agentDiagnostics, labelKey: 'nav.agentDiagnostics', group: 'system', icon: Activity, adminOnly: true },
  { to: ROUTES.billing, labelKey: 'nav.billing', group: 'system', icon: CreditCard, adminOnly: true, featureFlag: 'billing' },
  { to: ROUTES.platform, labelKey: 'nav.platform', group: 'system', icon: Globe2, platformOnly: true, featureFlag: 'multiOrg' },
];

export function useVisibleNavItems() {
  const isAdmin = useAuthStore(selectIsAdmin);
  const isPlatformAdmin = useAuthStore(selectIsPlatformAdmin);
  const canManageProjects = useAuthStore(selectCanManageProjects);
  const features = useMetaStore(selectDeploymentFeatures);

  return React.useMemo(
    () => NAV_ITEMS.filter(
      (item) => (!item.adminOnly || isAdmin)
        && (!item.managerOnly || canManageProjects)
        && (!item.platformOnly || isPlatformAdmin)
        && (!item.featureFlag || features[item.featureFlag]),
    ),
    [isAdmin, isPlatformAdmin, canManageProjects, features],
  );
}
