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
  KeyRound,
  LayoutDashboard,
  Mail,
  MessageCircle,
  MessageSquare,
  MessagesSquare,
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

export type NavGroup = 'workspace' | 'resources' | 'manage' | 'account' | 'messages';

export interface NavItem {
  to: string;
  labelKey: TranslationKey;
  group: NavGroup;
  icon: React.ComponentType<{ className?: string }>;
  end?: boolean;
  relatedPaths?: readonly string[];
  adminOnly?: boolean;
  managerOnly?: boolean;
  platformOnly?: boolean;
  featureFlag?: 'billing' | 'multiOrg';
}

export const NAV_ITEMS: NavItem[] = [
  // 工作空间 · 核心外贸销售主链路
  { to: ROUTES.dashboard, labelKey: 'nav.dashboard', group: 'workspace', icon: LayoutDashboard, end: true },
  { to: ROUTES.socialWorkbench, labelKey: 'nav.socialWorkbench', group: 'workspace', icon: MessageCircle },
  { to: ROUTES.prospecting, labelKey: 'nav.prospecting', group: 'workspace', icon: Target },
  { to: ROUTES.customers, labelKey: 'nav.customers', group: 'workspace', icon: Users },
  { to: ROUTES.customs, labelKey: 'nav.tradeIntelligence', group: 'workspace', icon: Globe2 },
  { to: '/inbox', labelKey: 'inbox.title', group: 'workspace', icon: MessagesSquare, relatedPaths: ['/mail', ROUTES.channels] },
  { to: '/mail', labelKey: 'nav.mail', group: 'messages', icon: Mail },
  { to: ROUTES.channels, labelKey: 'nav.channels', group: 'messages', icon: MessageSquare },
  { to: ROUTES.quotations, labelKey: 'nav.quotations', group: 'workspace', icon: ReceiptText },
  { to: ROUTES.outreachAutomation, labelKey: 'nav.outreach', group: 'workspace', icon: Bot },
  { to: ROUTES.letters, labelKey: 'nav.letters', group: 'workspace', icon: Send },

  { to: '/knowledge', labelKey: 'nav.knowledge', group: 'resources', icon: BookOpen },
  { to: ROUTES.products, labelKey: 'nav.products', group: 'resources', icon: Package },
  { to: ROUTES.templates, labelKey: 'nav.templates', group: 'resources', icon: FileText },
  { to: ROUTES.projects, labelKey: 'nav.projects', group: 'resources', icon: FolderKanban, end: true, managerOnly: true },

  { to: ROUTES.onboarding, labelKey: 'nav.onboarding', group: 'manage', icon: Sparkles, managerOnly: true },
  { to: ROUTES.users, labelKey: 'nav.users', group: 'manage', icon: UserCog, adminOnly: true },
  { to: '/projects/integrations', labelKey: 'integrations.title', group: 'manage', icon: KeyRound, end: true, managerOnly: true },
  { to: ROUTES.mailCompliance, labelKey: 'nav.compliance', group: 'manage', icon: ShieldCheck, managerOnly: true },
  { to: ROUTES.agentDiagnostics, labelKey: 'nav.agentDiagnostics', group: 'manage', icon: Activity, adminOnly: true },
  { to: ROUTES.aiSettings, labelKey: 'nav.aiSettings', group: 'manage', icon: Settings2, adminOnly: true },
  { to: ROUTES.organization, labelKey: 'nav.organization', group: 'manage', icon: Building2, managerOnly: true },
  { to: ROUTES.billing, labelKey: 'nav.billing', group: 'manage', icon: CreditCard, adminOnly: true, featureFlag: 'billing' },
  { to: ROUTES.oauthClients, labelKey: 'oauth.clients', group: 'manage', icon: KeyRound, platformOnly: true, featureFlag: 'multiOrg' },
  { to: ROUTES.platform, labelKey: 'nav.platform', group: 'manage', icon: Globe2, end: true, platformOnly: true, featureFlag: 'multiOrg' },

  { to: ROUTES.oauthApplications, labelKey: 'oauth.title', group: 'account', icon: ShieldCheck },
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
