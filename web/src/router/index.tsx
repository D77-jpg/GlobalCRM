/**
 * 路由表
 * ------------------------------------------------------------------
 *   /login                  公开（已登录时反向重定向到仪表盘）
 *   /reset-password         公开（邮件重置密码链接）
 *   ProtectedRoute          守卫：恢复登录态 → 未登录跳 /login → 渲染 AppShell
 *     /                     仪表盘
 *     /customers            客户管理
 *     /customers/:id        客户详情（支持 #letters 锚点直达开发信区）
 *     /letters              开发信记录
 *     /templates            开发信模板中心
 *     /users                用户管理（AdminRoute：仅管理员）
 *     *                     404
 *
 * 页面组件全部 React.lazy 分包：Quill 与 xlsx 体积不小，
 * 首屏只需要登录页 + 仪表盘，其余按需加载。
 */
import * as React from 'react';
import { createBrowserRouter, Navigate, type RouteObject } from 'react-router-dom';
import { GuestRoute, ProtectedRoute, AdminRoute, PlatformRoute, ScrollToTop } from './guards';
import { PageLoader } from '@/components/common/page-loader';
import { ROUTES } from '@/constants';
import { InboxWorkspace } from '@/components/workbench/inbox-workspace';

const LoginPage = React.lazy(() => import('@/pages/login').then((m) => ({ default: m.LoginPage })));
const PricingPage = React.lazy(() => import('@/pages/pricing').then((m) => ({ default: m.PricingPage })));
const HelpPage = React.lazy(() => import('@/pages/help').then((m) => ({ default: m.HelpPage })));
const HelpArticlePage = React.lazy(() => import('@/pages/help').then((m) => ({ default: m.HelpArticlePage })));
const LegalPage = React.lazy(() => import('@/pages/legal').then((m) => ({ default: m.LegalPage })));
const ResetPasswordPage = React.lazy(() => import('@/pages/reset-password').then((m) => ({ default: m.ResetPasswordPage })));
const DashboardPage = React.lazy(() => import('@/pages/dashboard').then((m) => ({ default: m.DashboardPage })));
const CustomersPage = React.lazy(() => import('@/pages/customers').then((m) => ({ default: m.CustomersPage })));
const DealBoardPage = React.lazy(() => import('@/pages/deal-board').then((m) => ({ default: m.DealBoardPage })));
const CustomsPage = React.lazy(() => import('@/pages/customs').then((m) => ({ default: m.CustomsPage })));
const CustomerDetailPage = React.lazy(() =>
  import('@/pages/customer-detail').then((m) => ({ default: m.CustomerDetailPage })),
);
const ProspectingPage = React.lazy(() => import('@/pages/prospecting').then((m) => ({ default: m.ProspectingPage })));
const OutreachAutomationPage = React.lazy(() => import('@/pages/outreach-automation').then((m) => ({ default: m.OutreachAutomationPage })));
const MailPage = React.lazy(() => import('@/pages/mail').then(m => ({ default: m.MailPage })));
const InboxPage = React.lazy(() => import('@/pages/inbox').then(m => ({ default: m.InboxPage })));
const ChannelsPage = React.lazy(() => import('@/pages/channels').then((m) => ({ default: m.ChannelsPage })));
const SocialWorkbenchPage = React.lazy(() => import('@/pages/social-workbench').then((m) => ({ default: m.SocialWorkbenchPage })));
const LettersPage = React.lazy(() => import('@/pages/letters').then((m) => ({ default: m.LettersPage })));
const KnowledgePage = React.lazy(() => import('@/pages/knowledge').then(m=>({default:m.KnowledgePage})));
const TemplatesPage = React.lazy(() => import('@/pages/templates').then((m) => ({ default: m.TemplatesPage })));
const QuotationsPage = React.lazy(() => import('@/pages/quotations').then((m) => ({ default: m.QuotationsPage })));
const ProductsPage = React.lazy(() => import('@/pages/products').then((m) => ({ default: m.ProductsPage })));
const UsersPage = React.lazy(() => import('@/pages/users').then((m) => ({ default: m.UsersPage })));
const ProjectsPage = React.lazy(() => import('@/pages/projects').then((m) => ({ default: m.ProjectsPage })));
const IntegrationsPage = React.lazy(() => import('@/pages/integrations').then(m => ({ default: m.IntegrationsPage })));
const OnboardingPage = React.lazy(() => import('@/pages/onboarding').then((m) => ({ default: m.OnboardingPage })));
const MailCompliancePage = React.lazy(() => import('@/pages/mail-compliance').then((m) => ({ default: m.MailCompliancePage })));
const AgentDiagnosticsPage = React.lazy(() => import('@/pages/agent-diagnostics').then((m) => ({ default: m.AgentDiagnosticsPage })));
const AiSettingsPage = React.lazy(() => import('@/pages/ai-settings').then((m) => ({ default: m.AiSettingsPage })));
const OrganizationPage = React.lazy(() => import('@/pages/organization').then((m) => ({ default: m.OrganizationPage })));
const BillingPage = React.lazy(() => import('@/pages/billing').then((m) => ({ default: m.BillingPage })));
const PlatformPage = React.lazy(() => import('@/pages/platform').then((m) => ({ default: m.PlatformPage })));
const OAuthConsentPage = React.lazy(()=>import('@/pages/oauth').then(m=>({default:m.OAuthConsentPage})));
const OAuthApplicationsPage = React.lazy(()=>import('@/pages/oauth').then(m=>({default:m.OAuthApplicationsPage})));
const OAuthClientsPage = React.lazy(()=>import('@/pages/oauth').then(m=>({default:m.OAuthClientsPage})));
const NotFoundPage = React.lazy(() => import('@/pages/not-found').then((m) => ({ default: m.NotFoundPage })));

/** 懒加载页面的统一 Suspense 包装（局部工具，不对外导出） */
function withSuspense(node: React.ReactNode): React.JSX.Element {
  return <React.Suspense fallback={<PageLoader />}>{node}</React.Suspense>;
}

export const router = createBrowserRouter([
  { path: '/oauth/authorize', element: withSuspense(<OAuthConsentPage />) },
  {
    path: ROUTES.login,
    element: withSuspense(
      <GuestRoute>
        <LoginPage />
      </GuestRoute>,
    ),
  },
  {
    path: ROUTES.resetPassword,
    element: withSuspense(<ResetPasswordPage />),
  },
  {
    path: ROUTES.pricing,
    element: withSuspense(<><ScrollToTop /><PricingPage /></>),
  },
  {
    path: ROUTES.help,
    element: withSuspense(<><ScrollToTop /><HelpPage /></>),
  },
  {
    path: `${ROUTES.help}/:slug`,
    element: withSuspense(<><ScrollToTop /><HelpArticlePage /></>),
  },
  {
    path: `${ROUTES.legal}/terms`,
    element: withSuspense(<><ScrollToTop /><LegalPage doc="terms" /></>),
  },
  {
    path: `${ROUTES.legal}/privacy`,
    element: withSuspense(<><ScrollToTop /><LegalPage doc="privacy" /></>),
  },
  {
    path: `${ROUTES.legal}/dpa`,
    element: withSuspense(<><ScrollToTop /><LegalPage doc="dpa" /></>),
  },
  {
    path: `${ROUTES.legal}/sla`,
    element: withSuspense(<><ScrollToTop /><LegalPage doc="sla" /></>),
  },
  {
    path: '/',
    element: (
      <>
        <ScrollToTop />
        <ProtectedRoute />
      </>
    ),
    children: workspaceRoutes(),
  },
]);

/** Public route objects reused by each independent work-page router. */
export function workspaceRoutes(): RouteObject[] {
  return [
      { index: true, element: withSuspense(<DashboardPage />) },
      { path: 'customers', element: withSuspense(<CustomersPage />) },
      { path: 'customers/deals', element: withSuspense(<DealBoardPage />) },
      { path: 'customers/:id', element: withSuspense(<CustomerDetailPage />) },
      { path: 'customs', element: withSuspense(<CustomsPage />) },
      { path: 'prospecting', element: withSuspense(<ProspectingPage />) },
      { path: 'social-workbench', element: withSuspense(<SocialWorkbenchPage />) },
      { path: 'outreach-automation', element: withSuspense(<OutreachAutomationPage />) },
      {
        element: <InboxWorkspace />,
        children: [
          { path: 'inbox', element: withSuspense(<InboxPage />) },
          { path: 'mail', element: withSuspense(<MailPage />) },
          { path: 'channels', element: withSuspense(<ChannelsPage />) },
        ],
      },
      { path: 'settings', element: <Navigate to={ROUTES.oauthApplications} replace /> },
      { path: 'letters', element: withSuspense(<LettersPage />) },
      { path: 'knowledge', element: withSuspense(<KnowledgePage />) },
      { path: 'templates', element: withSuspense(<TemplatesPage />) },
      { path: 'quotations', element: withSuspense(<QuotationsPage />) },
      { path: 'products', element: withSuspense(<ProductsPage />) },
      {
        path: 'users',
        element: <AdminRoute>{withSuspense(<UsersPage />)}</AdminRoute>,
      },
      { path: 'onboarding', element: withSuspense(<OnboardingPage />) },
      {
        path: 'projects',
        element: <AdminRoute roles={['admin', 'project_admin']}>{withSuspense(<ProjectsPage />)}</AdminRoute>,
      },
      { path: 'projects/integrations', element: <AdminRoute roles={['admin', 'project_admin']}>{withSuspense(<IntegrationsPage />)}</AdminRoute> },
      {
        path: 'mail-compliance',
        element: <AdminRoute roles={['admin', 'project_admin']}>{withSuspense(<MailCompliancePage />)}</AdminRoute>,
      },
      {
        path: 'agent-diagnostics',
        element: <AdminRoute>{withSuspense(<AgentDiagnosticsPage />)}</AdminRoute>,
      },
      {
        path: 'ai-settings',
        element: <AdminRoute>{withSuspense(<AiSettingsPage />)}</AdminRoute>,
      },
      {
        path: 'organization',
        element: <AdminRoute roles={['admin', 'project_admin']}>{withSuspense(<OrganizationPage />)}</AdminRoute>,
      },
      {
        path: 'billing',
        element: <AdminRoute>{withSuspense(<BillingPage />)}</AdminRoute>,
      },
      {
        path: 'platform',
        element: <PlatformRoute>{withSuspense(<PlatformPage />)}</PlatformRoute>,
      },
      { path: 'security/applications', element: withSuspense(<OAuthApplicationsPage />) },
      { path: 'platform/oauth-clients', element: <PlatformRoute>{withSuspense(<OAuthClientsPage />)}</PlatformRoute> },
      { path: '*', element: withSuspense(<NotFoundPage />) },
    ];
}
