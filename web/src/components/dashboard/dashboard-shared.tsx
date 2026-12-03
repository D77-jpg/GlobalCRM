import * as React from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  ArrowRight,
  BookOpen,
  CalendarCheck2,
  ChevronRight,
  FilePenLine,
  Globe2,
  Mail,
  Maximize2,
  ReceiptText,
  Send,
  Sparkles,
  Target,
  TrendingUp,
  Users,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ROUTES } from '@/constants';
import { apiGet } from '@/lib/api';
import { cn } from '@/lib/utils';
import { useUiStore } from '@/store/ui.store';
import type { LetterStatus, OverviewStats } from '@/types';
import type { SalesWorkList } from '@/types/sales-work';

/* ------------------- Shared Sales-Work Badge Sync ------------------- */

type BadgeSnapshot = { projectId: string; total: number; overdue: number };
let cachedBadges: BadgeSnapshot | null = null;
const badgeListeners = new Set<() => void>();

export function publishSalesWorkBadges(projectId: string, total: number, overdue: number): void {
  if (
    cachedBadges &&
    cachedBadges.projectId === projectId &&
    cachedBadges.total === total &&
    cachedBadges.overdue === overdue
  ) {
    return;
  }
  cachedBadges = { projectId, total, overdue };
  for (const listener of badgeListeners) listener();
}

export function useSalesWorkBadges(projectId?: string, enabled = true): { todayCount?: number; overdueCount?: number } {
  const snapshot = React.useSyncExternalStore(
    (onStoreChange) => {
      badgeListeners.add(onStoreChange);
      return () => {
        badgeListeners.delete(onStoreChange);
      };
    },
    () => cachedBadges,
  );

  React.useEffect(() => {
    if (!enabled || !projectId) return;
    if (cachedBadges && cachedBadges.projectId === projectId) return;
    let active = true;
    void apiGet<SalesWorkList>('/sales-work?view=today&page=1', {
      headers: { 'x-project-id': projectId },
    })
      .then((res) => {
        if (active && res?.stats) {
          publishSalesWorkBadges(projectId, res.stats.total, res.stats.overdue);
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [enabled, projectId]);

  if (!projectId || !snapshot || snapshot.projectId !== projectId) return {};
  return { todayCount: snapshot.total, overdueCount: snapshot.overdue };
}

/* ------------------- Unified Trade OS Metric Cell ------------------- */

export interface DashboardMetricCardProps {
  label: string;
  value: React.ReactNode;
  detail: React.ReactNode;
  chip?: React.ReactNode;
  chipTone?: string;
  icon: React.ComponentType<{ className?: string }>;
  iconClass?: string;
  highlightClass?: string;
  valueClass?: string;
  onClick?: () => void;
}

export function DashboardMetricCard({
  label,
  value,
  detail,
  chip,
  chipTone = 'chip-muted',
  icon: Icon,
  iconClass = 'border-border/80 bg-surface text-foreground',
  highlightClass,
  valueClass,
  onClick,
}: DashboardMetricCardProps): React.JSX.Element {
  return (
    <button type="button" onClick={onClick} className={cn('dashboard-metric group', highlightClass)}>
      <span className="flex w-full items-center justify-between gap-2">
        <span className="inline-flex min-w-0 items-center gap-2">
          <span
            className={cn('flex h-7 w-7 shrink-0 items-center justify-center rounded-md border transition-colors', iconClass)}
            aria-hidden
          >
            <Icon className="h-3.5 w-3.5" />
          </span>
          <span className="whitespace-nowrap text-xs font-medium text-muted-foreground">{label}</span>
        </span>
        {chip ? <span className={cn('chip hidden shrink-0 2xl:inline-flex', chipTone)}>{chip}</span> : null}
      </span>
      <strong className={cn('dashboard-metric-value', valueClass)}>{value}</strong>
      <span className="block truncate text-[11.5px] text-muted-foreground">{detail}</span>
    </button>
  );
}

/* ------------------- Shared Embedded AI Assistant Rail ------------------- */

type DockTab = 'suggest' | 'write' | 'knowledge' | 'analyze';

export function EmbeddedAiDock({
  stats,
  projectName,
  onOpenCustomers,
  onOpenLetters,
}: {
  stats: OverviewStats;
  projectName: string;
  onOpenCustomers: (filter?: Record<string, string>) => void;
  onOpenLetters: (status?: LetterStatus | 'all') => void;
}): React.JSX.Element {
  const [tab, setTab] = React.useState<DockTab>('suggest');
  const [promptInput, setPromptInput] = React.useState('');
  const setAgentOpen = useUiStore((s) => s.setAgentOpen);
  const openAgentWithPrompt = useUiStore((s) => s.openAgentWithPrompt);

  const dueCount = stats.workspace.followUpToday + stats.workspace.followUpOverdue;

  const cardsByTab: Record<
    DockTab,
    Array<{
      icon: React.ComponentType<{ className?: string }>;
      accent: string;
      title: string;
      subtitle: string;
      prompt: string;
    }>
  > = {
    suggest: [
      {
        icon: Target,
        accent: 'text-rose-600 dark:text-rose-400',
        title: dueCount > 0 ? `优先跟进 ${dueCount} 位到期客户` : `梳理 ${stats.customer.pending} 位待开发客户`,
        subtitle: dueCount > 0 ? `含逾期 ${stats.workspace.followUpOverdue} 位 · 按意向排序` : '筛选今日可触达的高潜客户',
        prompt: '请梳理当前需要优先跟进的逾期与待开发客户，按优先级列出今日跟进建议。',
      },
      {
        icon: Mail,
        accent: 'text-indigo-600 dark:text-indigo-400',
        title: stats.letter.draft > 0 ? `审核 ${stats.letter.draft} 封待发草稿` : '起草首轮个性化开发信',
        subtitle: stats.letter.draft > 0 ? '核对语气、MOQ 与交期表述' : '挑选有邮箱的客户准备草稿',
        prompt: stats.letter.draft > 0
          ? '请帮我检查当前待发送的开发信草稿，核对语气与对外口径并给出优化建议。'
          : '请从当前待开发且有邮箱的客户中挑选重点对象，分析背景并准备开发信草稿（不要直接发送）。',
      },
      {
        icon: TrendingUp,
        accent: 'text-emerald-600 dark:text-emerald-400',
        title: '近期开发与回复诊断',
        subtitle: `近 7 天已发 ${stats.letter.sent7d} 封 · 开发率 ${stats.developmentRate}%`,
        prompt: `请分析 ${projectName} 当前的客户开发率、发信表现与漏斗转化情况，并给出 3 条可执行优化建议。`,
      },
    ],
    write: [
      {
        icon: Send,
        accent: 'text-indigo-600 dark:text-indigo-400',
        title: '撰写首封个性化开发信',
        subtitle: '结合客户官网与项目卖点',
        prompt: '请帮我挑选一位待开发重点客户，结合项目资料起草首封英文开发信草稿，不要直接发送。',
      },
      {
        icon: ReceiptText,
        accent: 'text-amber-600 dark:text-amber-400',
        title: '起草报价说明与跟进信',
        subtitle: '按目录阶梯价与贸易条款撰写',
        prompt: '请根据当前项目的对外口径，起草一封标准报价跟进邮件模板，突出交期与定制配合度。',
      },
      {
        icon: CalendarCheck2,
        accent: 'text-sky-600 dark:text-sky-400',
        title: '准备温和二轮/三轮跟进信',
        subtitle: '简短专业，提高买家回复意愿',
        prompt: '请为已发首封信但尚未回复的客户，准备一封简短得体的英文二次跟进草稿。',
      },
    ],
    knowledge: [
      {
        icon: BookOpen,
        accent: 'text-teal-600 dark:text-teal-400',
        title: '查产品规格与 MOQ 口径',
        subtitle: '基于已审核知识库与价格目录',
        prompt: '请列出当前项目已发布的重点产品规格、起订量（MOQ）与标准打样交期口径。',
      },
      {
        icon: Globe2,
        accent: 'text-violet-600 dark:text-violet-400',
        title: '查贸易条款与对外红线',
        subtitle: '核对付款方式、认证与禁用词',
        prompt: '请汇总当前项目的对外沟通红线、付款条款与不可随意承诺的事项。',
      },
      {
        icon: Users,
        accent: 'text-sky-600 dark:text-sky-400',
        title: '按市场/行业筛选重点客户',
        subtitle: '快速定位高潜与活跃档案',
        prompt: '请帮我查找当前项目下等级较高或近期活跃的重点海外客户，并简述各自状态。',
      },
    ],
    analyze: [
      {
        icon: Activity,
        accent: 'text-indigo-600 dark:text-indigo-400',
        title: '漏斗瓶颈与流失风险排查',
        subtitle: `当前共 ${stats.customer.total} 位客户档案`,
        prompt: '请诊断当前客户阶段分布，指出哪个环节积压最多，以及如何提升回复向报价转化。',
      },
      {
        icon: Globe2,
        accent: 'text-teal-600 dark:text-teal-400',
        title: '海外市场结构对比',
        subtitle: '结合国家与行业分布调整重心',
        prompt: '请根据当前客户国家分布与行业结构，分析我们最核心的目标市场并给出拓展建议。',
      },
      {
        icon: FilePenLine,
        accent: 'text-amber-600 dark:text-amber-400',
        title: '待补邮箱与资料完整度',
        subtitle: `${stats.customer.withoutEmail} 位客户缺少邮箱`,
        prompt: '请盘点当前缺少邮箱或关键资料不完整的客户情况，给出补全与清洗建议。',
      },
    ],
  };

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const q = promptInput.trim();
    if (!q) {
      setAgentOpen(true);
      return;
    }
    openAgentWithPrompt(q);
    setPromptInput('');
  };

  return (
    <aside aria-label="AI 助手与待处理事项" className="flex flex-col xl:sticky xl:top-0" data-testid="embedded-ai-dock">
      <div className="panel flex flex-col divide-y divide-border/75 overflow-hidden">
        <div className="flex flex-col">
          <div className="flex items-center justify-between gap-2 px-4 pb-2 pt-4">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-indigo-600 dark:text-indigo-400" aria-hidden />
              <h2 className="text-[0.9375rem] font-semibold tracking-[-0.015em] text-foreground">AI 助手</h2>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              onClick={() => setAgentOpen(true)}
              title="展开完整对话"
              aria-label="展开完整对话"
            >
              <Maximize2 className="h-3.5 w-3.5 text-muted-foreground" />
            </Button>
          </div>

          <div className="flex items-center gap-4 border-b border-border/75 px-4 text-xs">
            {([
              ['suggest', '建议'],
              ['write', '写信'],
              ['knowledge', '查资料'],
              ['analyze', '分析'],
            ] as const).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setTab(key)}
                className={cn(
                  '-mb-px border-b-2 pb-2 pt-1 font-medium transition-colors',
                  tab === key
                    ? 'border-indigo-600 font-semibold text-foreground dark:border-indigo-400'
                    : 'border-transparent text-muted-foreground hover:text-foreground',
                )}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="divide-y divide-border/55 px-4">
            {cardsByTab[tab].map((item) => (
              <button
                key={item.title}
                type="button"
                onClick={() => openAgentWithPrompt(item.prompt)}
                className="group -mx-2 flex w-[calc(100%+1rem)] items-center gap-2.5 rounded-lg px-2 py-2.5 text-left transition-colors hover:bg-surface/80"
              >
                <item.icon className={cn('h-4 w-4 shrink-0', item.accent)} aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[0.8125rem] font-medium text-foreground">
                    {item.title}
                  </span>
                  <span className="mt-0.5 block truncate text-[11px] text-muted-foreground">
                    {item.subtitle}
                  </span>
                </span>
                <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground/50 transition-transform group-hover:translate-x-0.5 group-hover:text-foreground" aria-hidden />
              </button>
            ))}
          </div>

          <form onSubmit={handleSubmit} className="px-4 pb-4 pt-2">
            <div className="flex items-end gap-2 rounded-xl border border-border/85 bg-surface/55 px-3 py-2 transition-colors focus-within:border-indigo-500/45 focus-within:bg-card">
              <textarea
                rows={1}
                value={promptInput}
                onChange={(e) => setPromptInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    handleSubmit(e);
                  }
                }}
                placeholder="问 AI 助手，例如：梳理逾期客户…"
                aria-label="向 AI 助手输入问题"
                className="max-h-20 min-h-[1.5rem] w-full resize-none bg-transparent text-xs leading-6 text-foreground outline-none placeholder:text-muted-foreground"
              />
              <Button type="submit" size="icon-xs" className="h-7 w-7 shrink-0 rounded-lg" aria-label="发送到 AI 助手">
                <Send className="h-3.5 w-3.5" />
              </Button>
            </div>
          </form>
        </div>

        <div className="p-4">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold text-foreground">待处理事项</h3>
            <span className="text-[11px] text-muted-foreground">{projectName}</span>
          </div>

          <div className="mt-2.5 grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
            {[
              {
                label: '逾期跟进',
                value: stats.workspace.followUpOverdue,
                dot: 'bg-rose-500',
                valClass: stats.workspace.followUpOverdue > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-foreground',
                onClick: () => onOpenCustomers({ followUp: 'overdue' }),
              },
              {
                label: '待审草稿',
                value: stats.letter.draft,
                dot: 'bg-amber-500',
                valClass: stats.letter.draft > 0 ? 'text-amber-700 dark:text-amber-300' : 'text-foreground',
                onClick: () => onOpenLetters('draft'),
              },
              {
                label: '待补邮箱',
                value: stats.customer.withoutEmail,
                dot: 'bg-sky-500',
                valClass: 'text-foreground',
                onClick: () => onOpenCustomers({ hasEmail: 'false' }),
              },
              {
                label: '发送异常',
                value: stats.letter.failed,
                dot: 'bg-red-500',
                valClass: stats.letter.failed > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-foreground',
                onClick: () => onOpenLetters('failed'),
              },
            ].map((item) => (
              <button
                key={item.label}
                type="button"
                onClick={item.onClick}
                className="group -mx-1.5 flex items-center justify-between rounded-md px-1.5 py-1.5 text-left transition-colors hover:bg-surface"
              >
                <span className="inline-flex items-center gap-2 text-muted-foreground group-hover:text-foreground">
                  <span className={cn('h-1.5 w-1.5 rounded-full', item.dot)} aria-hidden />
                  {item.label}
                </span>
                <strong className={cn('font-mono text-sm font-bold tabular-nums', item.valClass)}>
                  {item.value}
                </strong>
              </button>
            ))}
          </div>
        </div>

        <div className="p-4">
          <h3 className="text-xs font-semibold text-foreground">快捷入口</h3>
          <div className="mt-1.5 divide-y divide-border/50 text-xs">
            {[
              { label: '客户线索池', sub: '官网抓取与邮箱补全', to: ROUTES.prospecting, icon: Target, accent: 'text-indigo-600 dark:text-indigo-400' },
              { label: '全渠道会话', sub: 'WhatsApp · 阿里 · 微信', to: ROUTES.channels, icon: Globe2, accent: 'text-emerald-600 dark:text-emerald-400' },
              { label: '报价与 RFQ', sub: '阶梯价核对与 PDF 导出', to: ROUTES.quotations, icon: ReceiptText, accent: 'text-amber-600 dark:text-amber-400' },
              { label: '自动开发', sub: '多轮邮件跟进排程', to: ROUTES.outreachAutomation, icon: Send, accent: 'text-violet-600 dark:text-violet-400' },
              { label: '知识库', sub: '产品资料与对外口径', to: '/knowledge', icon: BookOpen, accent: 'text-teal-600 dark:text-teal-400' },
            ].map((nav) => (
              <Link
                key={nav.to}
                to={nav.to}
                className="group -mx-2 flex items-center justify-between gap-2.5 rounded-lg px-2 py-2 transition-colors hover:bg-surface/80"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <nav.icon className={cn('h-4 w-4 shrink-0', nav.accent)} aria-hidden />
                  <div className="min-w-0">
                    <p className="truncate font-medium text-foreground">{nav.label}</p>
                    <p className="truncate text-[10.5px] text-muted-foreground">{nav.sub}</p>
                  </div>
                </div>
                <ArrowRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground/50 transition-all group-hover:translate-x-0.5 group-hover:text-foreground" aria-hidden />
              </Link>
            ))}
          </div>
        </div>
      </div>
    </aside>
  );
}
