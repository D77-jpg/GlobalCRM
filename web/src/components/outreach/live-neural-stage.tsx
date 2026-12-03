import * as React from 'react';
import {
  Activity,
  Bot,
  Building2,
  CheckCircle2,
  Globe2,
  Loader2,
  MailCheck,
  Moon,
  Pause,
  Play,
  Radar,
  RefreshCw,
  Send,
  Settings2,
  ShieldCheck,
  Sparkles,
  Sun,
  UserPlus,
  Zap,
} from 'lucide-react';
import type { OutreachLiveTelemetry } from '@/types/models';

const RealisticCampusGlbStage = React.lazy(() => import('./realistic-campus-glb-stage'));
const TradeCampus3DStage = React.lazy(() => import('./trade-campus-3d-stage'));

export interface LiveNeuralStageProps {
  telemetry: OutreachLiveTelemetry | null;
  loading?: boolean;
  pulling?: boolean;
  togglingAutoPull?: boolean;
  mailboxEmail?: string;
  mailboxReady?: boolean;
  mailboxWarmupText?: string;
  actionNeededCount?: number;
  eligibleCount?: number;
  onPullProspects: () => void;
  onToggleAutoPull: (next: boolean) => void;
  onForceResumePaused: () => void;
  onToggleRunning: () => void;
  onOpenSettings: () => void;
  onSelectQueueFilter?: (filter: 'all' | 'action_needed' | 'paused') => void;
  onRefresh: () => void;
}

type NodeId =
  | 'pool'
  | 'intel'
  | 'kb'
  | 'scout'
  | 'drafter'
  | 'scheduler'
  | 'daily15'
  | 'guard'
  | 'sentinel'
  | 'smtp'
  | 'bilingual'
  | 'crm';

type AccentKey = 'cyan' | 'indigo' | 'violet' | 'amber' | 'emerald' | 'rose';
type StageTheme = 'light' | 'dark' | 'campus3d' | 'earth3d';

interface FiberRoute {
  id: string;
  from: NodeId;
  to: NodeId;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  colorLight: string;
  colorDark: string;
  glow: string;
  dur: number;
  packets: number;
  curvature?: number;
}

const FIBER_ROUTES: FiberRoute[] = [
  // Col 1 (Inputs) -> Col 2 (Scout & Daily 15)
  { id: 'pool-scout', from: 'pool', to: 'scout', x1: 184, y1: 72, x2: 292, y2: 72, colorLight: '#0284c7', colorDark: '#38bdf8', glow: 'rgba(56,189,248,0.65)', dur: 2.2, packets: 2, curvature: 0.42 },
  { id: 'intel-scout', from: 'intel', to: 'scout', x1: 184, y1: 170, x2: 292, y2: 88, colorLight: '#4f46e5', colorDark: '#818cf8', glow: 'rgba(129,140,248,0.6)', dur: 2.8, packets: 2, curvature: 0.5 },
  { id: 'intel-daily', from: 'intel', to: 'daily15', x1: 184, y1: 186, x2: 292, y2: 236, colorLight: '#2563eb', colorDark: '#60a5fa', glow: 'rgba(96,165,250,0.6)', dur: 3.1, packets: 1, curvature: 0.46 },
  { id: 'kb-guard', from: 'kb', to: 'guard', x1: 184, y1: 274, x2: 496, y2: 264, colorLight: '#059669', colorDark: '#34d399', glow: 'rgba(52,211,153,0.6)', dur: 3.4, packets: 2, curvature: 0.44 },
  { id: 'kb-drafter', from: 'kb', to: 'drafter', x1: 184, y1: 256, x2: 496, y2: 100, colorLight: '#7c3aed', colorDark: '#a78bfa', glow: 'rgba(167,139,250,0.6)', dur: 2.9, packets: 2, curvature: 0.48 },

  // Col 2 (Scout / Daily15) -> Col 3 (Drafter / Guard)
  { id: 'scout-drafter', from: 'scout', to: 'drafter', x1: 444, y1: 72, x2: 496, y2: 72, colorLight: '#7c3aed', colorDark: '#c084fc', glow: 'rgba(192,132,252,0.7)', dur: 1.9, packets: 2, curvature: 0.45 },
  { id: 'scout-daily', from: 'scout', to: 'daily15', x1: 368, y1: 126, x2: 368, y2: 196, colorLight: '#0284c7', colorDark: '#38bdf8', glow: 'rgba(56,189,248,0.55)', dur: 2.6, packets: 1, curvature: 0.25 },
  { id: 'daily-sentinel', from: 'daily15', to: 'sentinel', x1: 444, y1: 250, x2: 700, y2: 250, colorLight: '#059669', colorDark: '#34d399', glow: 'rgba(52,211,153,0.65)', dur: 3.0, packets: 2, curvature: 0.45 },

  // Col 3 (Drafter / Guard) -> Col 4 (Scheduler / Sentinel)
  { id: 'drafter-sched', from: 'drafter', to: 'scheduler', x1: 648, y1: 72, x2: 700, y2: 72, colorLight: '#d97706', colorDark: '#fbbf24', glow: 'rgba(251,191,36,0.7)', dur: 2.0, packets: 2, curvature: 0.45 },
  { id: 'drafter-guard', from: 'drafter', to: 'guard', x1: 572, y1: 126, x2: 572, y2: 196, colorLight: '#e11d48', colorDark: '#fb7185', glow: 'rgba(251,113,133,0.65)', dur: 2.4, packets: 1, curvature: 0.25 },
  { id: 'guard-sched', from: 'guard', to: 'scheduler', x1: 648, y1: 222, x2: 700, y2: 96, colorLight: '#e11d48', colorDark: '#fb7185', glow: 'rgba(251,113,133,0.6)', dur: 2.5, packets: 2, curvature: 0.46 },

  // Col 4 (Scheduler / Sentinel) -> Col 5 (Outputs)
  { id: 'sched-smtp', from: 'scheduler', to: 'smtp', x1: 852, y1: 70, x2: 924, y2: 68, colorLight: '#ea580c', colorDark: '#fb923c', glow: 'rgba(251,146,60,0.7)', dur: 1.8, packets: 2, curvature: 0.45 },
  { id: 'sched-sentinel', from: 'scheduler', to: 'sentinel', x1: 776, y1: 126, x2: 776, y2: 196, colorLight: '#d97706', colorDark: '#fbbf24', glow: 'rgba(251,191,36,0.55)', dur: 2.7, packets: 1, curvature: 0.25 },
  { id: 'sentinel-bi', from: 'sentinel', to: 'bilingual', x1: 852, y1: 226, x2: 924, y2: 170, colorLight: '#059669', colorDark: '#34d399', glow: 'rgba(52,211,153,0.7)', dur: 2.2, packets: 2, curvature: 0.45 },
  { id: 'sentinel-crm', from: 'sentinel', to: 'crm', x1: 852, y1: 256, x2: 924, y2: 268, colorLight: '#0284c7', colorDark: '#38bdf8', glow: 'rgba(56,189,248,0.65)', dur: 2.4, packets: 2, curvature: 0.45 },
];

function buildBezierPath(x1: number, y1: number, x2: number, y2: number, offsetY = 0, curvature = 0.45): string {
  const dx = x2 - x1;
  const dy = y2 - y1;
  if (Math.abs(dx) < 8) {
    // Vertical curved braided filament
    const bend = offsetY * 1.9;
    return `M ${x1} ${y1} C ${x1 + bend} ${y1 + dy * 0.35}, ${x2 + bend} ${y1 + dy * 0.65}, ${x2} ${y2}`;
  }
  const c1x = x1 + dx * curvature;
  const c2x = x2 - dx * curvature;
  return `M ${x1} ${y1 + offsetY * 0.35} C ${c1x} ${y1 + offsetY}, ${c2x} ${y2 + offsetY}, ${x2} ${y2 + offsetY * 0.35}`;
}

function relativeTimeLabel(iso: string): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 1000));
  if (diffSec < 60) return `${diffSec}s`;
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h`;
  return `${Math.floor(diffSec / 86400)}d`;
}

const ACCENT_STYLES: Record<
  AccentKey,
  {
    lightBorder: string;
    lightTop: string;
    lightBadge: string;
    lightBar: string;
    lightGlow: string;
    darkBorder: string;
    darkTop: string;
    darkBadge: string;
    darkBar: string;
    darkGlow: string;
    hexFrom: string;
    hexTo: string;
    dot: string;
  }
> = {
  cyan: {
    lightBorder: 'border-sky-200/90 hover:border-sky-400',
    lightTop: 'from-sky-400 via-cyan-400 to-blue-500',
    lightBadge: 'bg-sky-50 text-sky-700 border-sky-200/80',
    lightBar: 'from-sky-400 to-cyan-500',
    lightGlow: 'shadow-[0_10px_28px_-14px_rgba(2,132,199,0.45)]',
    darkBorder: 'border-cyan-400/35 hover:border-cyan-300/75',
    darkTop: 'from-cyan-400 via-sky-400 to-blue-500',
    darkBadge: 'bg-cyan-500/15 text-cyan-200 border-cyan-400/30',
    darkBar: 'from-cyan-400 to-sky-400',
    darkGlow: 'shadow-[0_0_24px_rgba(34,211,238,0.22)]',
    hexFrom: '#06b6d4',
    hexTo: '#2563eb',
    dot: '#06b6d4',
  },
  indigo: {
    lightBorder: 'border-indigo-200/90 hover:border-indigo-400',
    lightTop: 'from-indigo-400 via-blue-500 to-violet-500',
    lightBadge: 'bg-indigo-50 text-indigo-700 border-indigo-200/80',
    lightBar: 'from-indigo-400 to-blue-500',
    lightGlow: 'shadow-[0_10px_28px_-14px_rgba(79,70,229,0.42)]',
    darkBorder: 'border-indigo-400/35 hover:border-indigo-300/75',
    darkTop: 'from-indigo-400 via-blue-400 to-violet-400',
    darkBadge: 'bg-indigo-500/15 text-indigo-200 border-indigo-400/30',
    darkBar: 'from-indigo-400 to-blue-400',
    darkGlow: 'shadow-[0_0_24px_rgba(129,140,248,0.22)]',
    hexFrom: '#6366f1',
    hexTo: '#3b82f6',
    dot: '#6366f1',
  },
  violet: {
    lightBorder: 'border-violet-200/90 hover:border-violet-400',
    lightTop: 'from-violet-500 via-purple-500 to-fuchsia-500',
    lightBadge: 'bg-violet-50 text-violet-700 border-violet-200/80',
    lightBar: 'from-violet-500 to-fuchsia-500',
    lightGlow: 'shadow-[0_10px_28px_-14px_rgba(124,58,237,0.45)]',
    darkBorder: 'border-violet-400/35 hover:border-violet-300/75',
    darkTop: 'from-violet-400 via-purple-400 to-fuchsia-400',
    darkBadge: 'bg-violet-500/15 text-violet-200 border-violet-400/30',
    darkBar: 'from-violet-400 to-fuchsia-400',
    darkGlow: 'shadow-[0_0_24px_rgba(167,139,250,0.24)]',
    hexFrom: '#8b5cf6',
    hexTo: '#d946ef',
    dot: '#8b5cf6',
  },
  amber: {
    lightBorder: 'border-amber-200/90 hover:border-amber-400',
    lightTop: 'from-amber-400 via-orange-400 to-amber-500',
    lightBadge: 'bg-amber-50 text-amber-800 border-amber-200/80',
    lightBar: 'from-amber-400 to-orange-500',
    lightGlow: 'shadow-[0_10px_28px_-14px_rgba(217,119,6,0.42)]',
    darkBorder: 'border-amber-400/35 hover:border-amber-300/75',
    darkTop: 'from-amber-400 via-orange-400 to-yellow-400',
    darkBadge: 'bg-amber-500/15 text-amber-200 border-amber-400/30',
    darkBar: 'from-amber-400 to-orange-400',
    darkGlow: 'shadow-[0_0_24px_rgba(251,191,36,0.22)]',
    hexFrom: '#f59e0b',
    hexTo: '#ea580c',
    dot: '#f59e0b',
  },
  emerald: {
    lightBorder: 'border-emerald-200/90 hover:border-emerald-400',
    lightTop: 'from-emerald-400 via-teal-400 to-emerald-500',
    lightBadge: 'bg-emerald-50 text-emerald-700 border-emerald-200/80',
    lightBar: 'from-emerald-400 to-teal-500',
    lightGlow: 'shadow-[0_10px_28px_-14px_rgba(5,150,105,0.42)]',
    darkBorder: 'border-emerald-400/35 hover:border-emerald-300/75',
    darkTop: 'from-emerald-400 via-teal-400 to-green-400',
    darkBadge: 'bg-emerald-500/15 text-emerald-200 border-emerald-400/30',
    darkBar: 'from-emerald-400 to-teal-400',
    darkGlow: 'shadow-[0_0_24px_rgba(52,211,153,0.22)]',
    hexFrom: '#10b981',
    hexTo: '#0d9488',
    dot: '#10b981',
  },
  rose: {
    lightBorder: 'border-rose-200/90 hover:border-rose-400',
    lightTop: 'from-rose-400 via-pink-500 to-rose-500',
    lightBadge: 'bg-rose-50 text-rose-700 border-rose-200/80',
    lightBar: 'from-rose-400 to-pink-500',
    lightGlow: 'shadow-[0_10px_28px_-14px_rgba(225,29,72,0.42)]',
    darkBorder: 'border-rose-400/35 hover:border-rose-300/75',
    darkTop: 'from-rose-400 via-pink-400 to-red-400',
    darkBadge: 'bg-rose-500/15 text-rose-200 border-rose-400/30',
    darkBar: 'from-rose-400 to-pink-400',
    darkGlow: 'shadow-[0_0_24px_rgba(251,113,133,0.24)]',
    hexFrom: '#f43f5e',
    hexTo: '#ec4899',
    dot: '#f43f5e',
  },
};

const STORAGE_SKIN_KEY = 'globalcrm.outreach.stageSkin';

export function LiveNeuralStage({
  telemetry,
  loading,
  pulling,
  togglingAutoPull,
  mailboxEmail,
  mailboxReady,
  mailboxWarmupText,
  actionNeededCount = 0,
  eligibleCount = 0,
  onPullProspects,
  onToggleAutoPull,
  onForceResumePaused,
  onToggleRunning,
  onOpenSettings,
  onSelectQueueFilter,
  onRefresh,
}: LiveNeuralStageProps) {
  const [skin, setSkin] = React.useState<StageTheme>(() => {
    try {
      const saved = window.localStorage.getItem(STORAGE_SKIN_KEY);
      if (saved === 'dark' || saved === 'campus3d' || saved === 'earth3d') return saved;
      if (saved === 'gta') return 'campus3d';
      return 'light';
    } catch {
      return 'light';
    }
  });
  const [selectedNode, setSelectedNode] = React.useState<NodeId>('scout');
  const [hoveredNode, setHoveredNode] = React.useState<NodeId | null>(null);

  const selectSkin = (next: StageTheme) => {
    setSkin(next);
    try {
      window.localStorage.setItem(STORAGE_SKIN_KEY, next);
    } catch {
      // ignore storage errors
    }
  };

  const isDark = skin === 'dark';
  const isDarkChrome = skin === 'dark' || skin === 'campus3d' || skin === 'earth3d';

  const viewSwitcher = (
    <div
      className={`inline-flex items-center rounded-lg border p-0.5 text-[11px] font-medium ${
        isDarkChrome
          ? 'border-white/15 bg-white/5 text-slate-300'
          : 'border-stone-200 bg-stone-100/85 text-zinc-600'
      }`}
      role="group"
      aria-label="切换运行视图模式"
    >
      <button
        type="button"
        onClick={() => selectSkin('light')}
        title="暖白拓扑视图"
        className={`inline-flex items-center gap-1 rounded-md px-2 py-1 transition-all ${
          skin === 'light'
            ? 'bg-white text-zinc-900 shadow-xs'
            : isDarkChrome
              ? 'hover:text-white'
              : 'hover:text-zinc-900'
        }`}
      >
        <Sun className="h-3 w-3" />
        <span className="hidden xl:inline">暖白</span>
      </button>
      <button
        type="button"
        onClick={() => selectSkin('dark')}
        title="暗夜拓扑视图"
        className={`inline-flex items-center gap-1 rounded-md px-2 py-1 transition-all ${
          skin === 'dark'
            ? 'bg-slate-800 text-sky-200 shadow-xs'
            : isDarkChrome
              ? 'hover:text-white'
              : 'hover:text-zinc-900'
        }`}
      >
        <Moon className="h-3 w-3" />
        <span className="hidden xl:inline">暗夜</span>
      </button>
      <button
        type="button"
        onClick={() => selectSkin('campus3d')}
        title="3D 外贸办公大厅 · 4 岗位真实人物协作与工作流交接"
        className={`inline-flex items-center gap-1 rounded-md px-2 py-1 font-semibold transition-all ${
          skin === 'campus3d'
            ? 'bg-sky-600 text-white shadow-xs'
            : isDarkChrome
              ? 'text-sky-200 hover:bg-white/10'
              : 'text-zinc-800 hover:bg-white/80'
        }`}
      >
        <Building2 className="h-3 w-3" />
        <span>3D 办公厅</span>
      </button>
      <button
        type="button"
        onClick={() => selectSkin('earth3d')}
        title="全球 3D 卫星地球 · 买方昼夜与外贸航线沙盘"
        className={`inline-flex items-center gap-1 rounded-md px-2 py-1 font-semibold transition-all ${
          skin === 'earth3d'
            ? 'bg-sky-600 text-white shadow-xs'
            : isDarkChrome
              ? 'text-sky-200 hover:bg-white/10'
              : 'text-zinc-800 hover:bg-white/80'
        }`}
      >
        <Globe2 className="h-3 w-3" />
        <span>3D 地球</span>
      </button>
    </div>
  );

  if (skin === 'campus3d') {
    return (
      <React.Suspense
        fallback={
          <div className="flex h-[540px] items-center justify-center gap-2 rounded-2xl border border-slate-800 bg-[#040814] text-sm text-slate-300">
            <Loader2 className="h-4 w-4 animate-spin" />
            正在初始化 3D 外贸办公大厅与团队人物…
          </div>
        }
      >
        <RealisticCampusGlbStage
          telemetry={telemetry}
          loading={loading}
          pulling={pulling}
          togglingAutoPull={togglingAutoPull}
          mailboxEmail={mailboxEmail}
          mailboxReady={mailboxReady}
          mailboxWarmupText={mailboxWarmupText}
          actionNeededCount={actionNeededCount}
          eligibleCount={eligibleCount}
          viewSwitcher={viewSwitcher}
          onPullProspects={onPullProspects}
          onToggleAutoPull={onToggleAutoPull}
          onForceResumePaused={onForceResumePaused}
          onToggleRunning={onToggleRunning}
          onOpenSettings={onOpenSettings}
          onSelectQueueFilter={onSelectQueueFilter}
          onRefresh={onRefresh}
        />
      </React.Suspense>
    );
  }

  if (skin === 'earth3d') {
    return (
      <React.Suspense
        fallback={
          <div className="flex h-[540px] items-center justify-center gap-2 rounded-2xl border border-slate-800 bg-[#040814] text-sm text-slate-300">
            <Loader2 className="h-4 w-4 animate-spin" />
            正在初始化全球 3D 卫星地球…
          </div>
        }
      >
        <TradeCampus3DStage
          telemetry={telemetry}
          loading={loading}
          pulling={pulling}
          togglingAutoPull={togglingAutoPull}
          mailboxEmail={mailboxEmail}
          mailboxReady={mailboxReady}
          mailboxWarmupText={mailboxWarmupText}
          actionNeededCount={actionNeededCount}
          eligibleCount={eligibleCount}
          viewSwitcher={viewSwitcher}
          onPullProspects={onPullProspects}
          onToggleAutoPull={onToggleAutoPull}
          onForceResumePaused={onForceResumePaused}
          onToggleRunning={onToggleRunning}
          onOpenSettings={onOpenSettings}
          onSelectQueueFilter={onSelectQueueFilter}
          onRefresh={onRefresh}
        />
      </React.Suspense>
    );
  }
  const enabled = telemetry?.config.enabled ?? false;
  const autoPull = telemetry?.config.autoPullFromProspects ?? true;
  const minScore = telemetry?.config.autoPullMinScore ?? 60;
  const pipe = telemetry?.pipeline;
  const pool = telemetry?.prospectPool;
  const activity = telemetry?.currentActivity;
  const outcomes = telemetry?.recentOutcomes ?? [];
  const signals = telemetry?.signals ?? [];

  const pausedCount = pipe?.pausedCount ?? 0;
  const totalNeedsAttention = Math.max(pausedCount, actionNeededCount);
  const poolReadyCount = (pool?.availableCount ?? 0) + eligibleCount;

  const speedFactor = enabled ? 0.72 : 1.15; // Always visibly alive; overdrive when running!

  const nodeDescriptions: Record<
    NodeId,
    { title: string; subtitle: string; detail: string; queueFilter?: 'all' | 'action_needed' | 'paused'; filterLabel?: string }
  > = {
    pool: {
      title: '客户线索池（数据源）',
      subtitle: `池内达标线索 ${pool?.availableCount ?? 0} 位 · CRM可入列 ${eligibleCount} 位`,
      detail: '自动监测全项目高分有效邮箱线索与待开发客户，无需业务员手工领客。',
    },
    intel: {
      title: '官网与买家情报抓取',
      subtitle: '自动识别公司业务、国家时区与采购线索',
      detail: '按收件人国家与 IANA 时区自动计算当地工作日发信窗口（含夏令时）。',
    },
    kb: {
      title: '知识库与报价体系',
      subtitle: '权威资料直供 · 严禁胡编承诺',
      detail: '起草开发信时自动调用已审批工艺、交期与产品卖点，确保专业可信。',
    },
    scout: {
      title: 'Scout 自动领客引擎',
      subtitle: autoPull ? `自动领客运行中（≥${minScore}分）` : '自动领客已关闭（点击上方可开启）',
      detail: `当在跑队列低于每日配额时，Scout 自动从线索池抓取 ≥${minScore} 分高潜线索并排入第 1 封。`,
      queueFilter: 'all',
      filterLabel: '查看全部队列',
    },
    drafter: {
      title: 'Drafter 个性化起草引擎',
      subtitle: `就绪草稿 ${pipe?.readyToSend ?? 0} 封 · 正在起草 ${pipe?.drafting ?? 0} 封`,
      detail: '基于买家官网信号与知识库定制 3 轮递进开发信（首封破冰 / 3天跟进 / 7天收尾）。',
      queueFilter: 'all',
      filterLabel: '定位到在跑队列',
    },
    scheduler: {
      title: 'Scheduler 时区错峰发信',
      subtitle: `今日已发 ${pipe?.sentToday ?? 0}/${pipe?.dailyLimit ?? 15} 封 · 窗口 ${telemetry?.config.windowStart ?? '09:30'}–${telemetry?.config.windowEnd ?? '17:30'}`,
      detail: '按买方当地时间工作日随机错峰投递，自动执行单域名限流与邮箱预热保护。',
      queueFilter: 'all',
      filterLabel: '查看排程队列',
    },
    daily15: {
      title: '今日工作 15 客协同',
      subtitle: `在跑序列 ${pipe?.activeCount ?? 0} 位 · 社媒 + 邮件双线推进`,
      detail: '邮件自动开发跑在前，业务员在「今日工作」补社媒破冰、推进报价与收单。',
    },
    guard: {
      title: '4 红线护栏（极简放行）',
      subtitle: `待人工确认 ${totalNeedsAttention} 位（其中暂停 ${pausedCount} 位）`,
      detail: '已解除知识更新/字数过严卡死：仅守 4 条真红线（已回复 / 退订黑名单 / 缺邮箱或占位符 / 人工拒绝）。',
      queueFilter: totalNeedsAttention > 0 ? 'action_needed' : 'paused',
      filterLabel: `筛选待处理 (${totalNeedsAttention})`,
    },
    sentinel: {
      title: 'Sentinel 回信熔断哨兵',
      subtitle: `7天已发 ${pipe?.sent7d ?? 0} · 打开 ${pipe?.opened7d ?? 0} · 回信 ${pipe?.replied7d ?? 0}`,
      detail: '每 15 秒扫描收件箱；一旦捕捉客户回信或退订，毫秒级熔断自动发信并推送至邮件中心。',
    },
    smtp: {
      title: '自有邮箱 SMTP 直发',
      subtitle: mailboxEmail ? `${mailboxEmail}（${mailboxReady ? '已就绪' : '未就绪'}）` : '尚未配置个人发件邮箱',
      detail: '使用业务员本人已验证邮箱投递，自带 RFC 2369 退订头，高送达率且回复直达本人收件箱。',
    },
    bilingual: {
      title: '邮件中心 0-Token 中英双语',
      subtitle: '来信实时左右双语对照 + 同步滚动 AI 副驾驶',
      detail: '客户回信后自动进入邮件中心，免 Token 实时中英对照，业务员划词批注 10 秒成稿。',
    },
    crm: {
      title: '客户全息台账同步',
      subtitle: '阶段推进 · 跟进记录 · 报价单自动归档',
      detail: '每一封发送、打开、回复和跟进自动沉淀为客户动态，团队协同无缝衔接。',
    },
  };

  const detailInfo = nodeDescriptions[selectedNode];

  const handleNodeClick = (id: NodeId) => {
    setSelectedNode(id);
    const meta = nodeDescriptions[id];
    if (meta.queueFilter && onSelectQueueFilter && (id === 'guard' || id === 'drafter' || id === 'scheduler')) {
      onSelectQueueFilter(meta.queueFilter);
    }
  };

  const renderNodeCard = ({
    id,
    title,
    tag,
    accent,
    m1Label,
    m1Val,
    m1Pct,
    m2Label,
    m2Val,
    m2Pct,
    foot,
    engine,
    pulse,
  }: {
    id: NodeId;
    title: string;
    tag: string;
    accent: AccentKey;
    m1Label: string;
    m1Val: string;
    m1Pct: number;
    m2Label: string;
    m2Val: string;
    m2Pct: number;
    foot: string;
    engine?: boolean;
    pulse?: boolean;
  }) => {
    const sty = ACCENT_STYLES[accent];
    const isSelected = selectedNode === id;
    const isHovered = hoveredNode === id;
    const isConnectedToHover =
      !hoveredNode ||
      hoveredNode === id ||
      FIBER_ROUTES.some((r) => (r.from === hoveredNode && r.to === id) || (r.to === hoveredNode && r.from === id));

    return (
      <button
        type="button"
        onClick={() => handleNodeClick(id)}
        onMouseEnter={() => setHoveredNode(id)}
        onMouseLeave={() => setHoveredNode(null)}
        className={`group relative w-full overflow-hidden rounded-xl border text-left transition-all duration-300 ${
          isDark
            ? `bg-[#111626]/90 backdrop-blur-md ${sty.darkBorder} ${isSelected || isHovered ? `${sty.darkGlow} -translate-y-0.5 scale-[1.015]` : ''}`
            : `bg-white/92 backdrop-blur-md ${sty.lightBorder} ${isSelected || isHovered ? `${sty.lightGlow} -translate-y-0.5 scale-[1.015]` : 'shadow-[0_2px_10px_-6px_rgba(24,24,27,0.14)]'}`
        } ${!isConnectedToHover ? 'opacity-45' : 'opacity-100'}`}
      >
        {/* Top Luminous Gradient Edge */}
        <div className={`h-[2.5px] w-full bg-gradient-to-r ${isDark ? sty.darkTop : sty.lightTop} ${engine ? 'nstage-shimmer-bar' : ''}`} />

        {/* Sweeping Orbital Shimmer for Core Engine Nodes */}
        {engine ? (
          <span
            aria-hidden
            className="pointer-events-none absolute inset-0 opacity-0 transition-opacity duration-500 group-hover:opacity-100"
            style={{
              background: isDark
                ? `radial-gradient(circle at 80% 0%, ${sty.dot}22, transparent 58%)`
                : `radial-gradient(circle at 80% 0%, ${sty.dot}16, transparent 58%)`,
            }}
          />
        ) : null}

        <div className="relative px-2.5 py-2">
          <div className="flex items-center justify-between gap-1.5">
            <span className="flex min-w-0 items-center gap-1.5">
              <span className="relative flex h-2 w-2 shrink-0 items-center justify-center">
                {pulse || enabled ? (
                  <span
                    className="absolute inline-flex h-full w-full animate-ping rounded-full opacity-65"
                    style={{ backgroundColor: sty.dot, animationDuration: enabled ? '1.8s' : '3s' }}
                  />
                ) : null}
                <span className="relative inline-flex h-1.5 w-1.5 rounded-full" style={{ backgroundColor: sty.dot }} />
              </span>
              <span className={`truncate text-[11px] font-semibold tracking-tight ${isDark ? 'text-slate-100' : 'text-zinc-900'}`}>
                {title}
              </span>
            </span>
            <span
              className={`shrink-0 rounded-md border px-1.5 py-0.5 font-mono text-[8.5px] font-semibold tracking-wider ${
                isDark ? sty.darkBadge : sty.lightBadge
              }`}
            >
              {tag}
            </span>
          </div>

          <div className="mt-2 space-y-1.5">
            <div className="flex items-center gap-1.5">
              <span className={`w-10 shrink-0 truncate text-[9.5px] ${isDark ? 'text-slate-400' : 'text-zinc-500'}`}>{m1Label}</span>
              <div className={`h-1.5 flex-1 overflow-hidden rounded-full ${isDark ? 'bg-slate-800/90' : 'bg-stone-200/80'}`}>
                <div
                  className={`h-full rounded-full bg-gradient-to-r transition-all duration-700 ${isDark ? sty.darkBar : sty.lightBar}`}
                  style={{ width: `${Math.max(10, Math.min(100, m1Pct))}%` }}
                />
              </div>
              <span className={`shrink-0 font-mono text-[9.5px] font-semibold tabular-nums ${isDark ? 'text-slate-200' : 'text-zinc-800'}`}>
                {m1Val}
              </span>
            </div>

            <div className="flex items-center gap-1.5">
              <span className={`w-10 shrink-0 truncate text-[9.5px] ${isDark ? 'text-slate-400' : 'text-zinc-500'}`}>{m2Label}</span>
              <div className={`h-1.5 flex-1 overflow-hidden rounded-full ${isDark ? 'bg-slate-800/90' : 'bg-stone-200/80'}`}>
                <div
                  className={`h-full rounded-full bg-gradient-to-r opacity-75 transition-all duration-700 ${isDark ? sty.darkBar : sty.lightBar}`}
                  style={{ width: `${Math.max(10, Math.min(100, m2Pct))}%` }}
                />
              </div>
              <span className={`shrink-0 font-mono text-[9.5px] font-semibold tabular-nums ${isDark ? 'text-slate-300' : 'text-zinc-700'}`}>
                {m2Val}
              </span>
            </div>
          </div>

          <p className={`mt-1.5 truncate text-[9.5px] ${isDark ? 'text-slate-400' : 'text-zinc-500'}`}>
            {foot}
          </p>
        </div>
      </button>
    );
  };

  const funnelHexes: Array<{
    step: string;
    label: string;
    value: number;
    sub: string;
    accent: AccentKey;
    nodeId: NodeId;
    filter: 'all' | 'action_needed' | 'paused';
  }> = [
    {
      step: '01',
      label: '可领高潜池',
      value: poolReadyCount,
      sub: `线索 ${pool?.availableCount ?? 0} · CRM ${eligibleCount}`,
      accent: 'cyan',
      nodeId: 'scout',
      filter: 'all',
    },
    {
      step: '02',
      label: '在跑与备稿',
      value: (pipe?.activeCount ?? 0) + (pipe?.drafting ?? 0),
      sub: `就绪 ${pipe?.readyToSend ?? 0} · 起草中 ${pipe?.drafting ?? 0}`,
      accent: 'violet',
      nodeId: 'drafter',
      filter: 'all',
    },
    {
      step: '03',
      label: '今日时区直发',
      value: pipe?.sentToday ?? 0,
      sub: `配额 ${pipe?.sentToday ?? 0}/${pipe?.dailyLimit ?? 15} · 待确认 ${totalNeedsAttention}`,
      accent: 'amber',
      nodeId: totalNeedsAttention > 0 ? 'guard' : 'scheduler',
      filter: totalNeedsAttention > 0 ? 'action_needed' : 'all',
    },
    {
      step: '04',
      label: '7 天捕获回信',
      value: pipe?.replied7d ?? 0,
      sub: `已打开 ${pipe?.opened7d ?? 0} · 秒停发转人工`,
      accent: 'emerald',
      nodeId: 'sentinel',
      filter: 'all',
    },
  ];

  return (
    <section
      aria-label="自动开发实时运行视图"
      className={`relative flex min-h-[calc(100dvh-134px)] flex-col justify-between overflow-hidden border-b transition-colors duration-500 ${
        isDark
          ? 'border-slate-800/90 bg-[#090d18] text-slate-100'
          : 'border-[#e6ddd0] bg-gradient-to-b from-[#fffdf9] via-[#fbf7f0] to-[#f7f2e8] text-zinc-900'
      }`}
    >
      {/* Inline Keyframes for GPU-Accelerated Living Animations */}
      <style>{`
        @keyframes nstageFloat {
          0%, 100% { transform: translateY(0px); }
          50% { transform: translateY(-4px); }
        }
        @keyframes nstageAurora {
          0%, 100% { transform: translate(0px, 0px) scale(1); opacity: 0.72; }
          33% { transform: translate(26px, -14px) scale(1.08); opacity: 0.95; }
          66% { transform: translate(-18px, 12px) scale(0.96); opacity: 0.78; }
        }
        @keyframes nstageDashFlow {
          from { stroke-dashoffset: 48; }
          to { stroke-dashoffset: 0; }
        }
        @keyframes nstageSpinSlow {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }
        @keyframes nstageScanline {
          0% { transform: translateX(-100%); }
          100% { transform: translateX(220%); }
        }
        @keyframes nstageHeartbeat {
          0% { stroke-dashoffset: 160; }
          100% { stroke-dashoffset: 0; }
        }
        .nstage-float { animation: nstageFloat 4.2s ease-in-out infinite; }
        .nstage-aurora-a { animation: nstageAurora 14s ease-in-out infinite; }
        .nstage-aurora-b { animation: nstageAurora 18s ease-in-out infinite reverse; }
        .nstage-spin-slow { animation: nstageSpinSlow 14s linear infinite; }
        .nstage-dash { animation: nstageDashFlow 2.1s linear infinite; }
        .nstage-dash-fast { animation: nstageDashFlow 1.15s linear infinite; }
        .nstage-scanline { animation: nstageScanline 5.5s ease-in-out infinite; }
        .nstage-heartbeat { animation: nstageHeartbeat 2.4s linear infinite; }
      `}</style>

      {/* Ambient Living Aurora Glow Orbs + Precision Dot Grid */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden>
        <div
          className="nstage-aurora-a absolute -left-24 -top-24 h-72 w-72 rounded-full blur-3xl"
          style={{
            background: isDark
              ? 'radial-gradient(circle, rgba(56,189,248,0.22) 0%, transparent 70%)'
              : 'radial-gradient(circle, rgba(14,165,233,0.14) 0%, transparent 70%)',
          }}
        />
        <div
          className="nstage-aurora-b absolute right-10 top-6 h-80 w-80 rounded-full blur-3xl"
          style={{
            background: isDark
              ? 'radial-gradient(circle, rgba(167,139,250,0.22) 0%, transparent 70%)'
              : 'radial-gradient(circle, rgba(139,92,246,0.13) 0%, transparent 70%)',
          }}
        />
        <div
          className="nstage-aurora-a absolute bottom-0 left-1/3 h-64 w-96 rounded-full blur-3xl"
          style={{
            background: isDark
              ? 'radial-gradient(circle, rgba(16,185,129,0.16) 0%, transparent 70%)'
              : 'radial-gradient(circle, rgba(245,158,11,0.12) 0%, transparent 70%)',
          }}
        />
        <div
          className="absolute inset-0"
          style={{
            backgroundImage: isDark
              ? 'radial-gradient(rgba(148,163,184,0.14) 1px, transparent 1px)'
              : 'radial-gradient(rgba(146,127,102,0.16) 1px, transparent 1px)',
            backgroundSize: '20px 20px',
          }}
        />
      </div>

      {/* ==================== 1. UNIFIED TOP COMMAND BAR (ZERO DUPLICATE HEADERS) ==================== */}
      <div
        className={`relative z-10 flex flex-wrap items-center justify-between gap-2.5 border-b px-4 py-2.5 backdrop-blur-md ${
          isDark
            ? 'border-white/10 bg-[#0d1323]/80'
            : 'border-[#e6ddd0]/90 bg-white/75'
        }`}
      >
        <div className="flex min-w-0 flex-wrap items-center gap-2.5">
          {/* Glowing Engine Emblem */}
          <div className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-sky-500 via-violet-500 to-amber-500 p-[1.5px] shadow-sm">
            <div className={`flex h-full w-full items-center justify-center rounded-[10px] ${isDark ? 'bg-[#0b1020]' : 'bg-white'}`}>
              <Activity className={`h-4 w-4 ${enabled ? 'text-emerald-500' : 'text-violet-600'}`} />
            </div>
            {enabled ? (
              <span className="absolute -right-0.5 -top-0.5 flex h-2.5 w-2.5">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-emerald-500" />
              </span>
            ) : null}
          </div>

          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className={`text-sm font-bold tracking-tight ${isDark ? 'text-white' : 'text-zinc-900'}`}>
                自动开发 · 实时运行视图
              </h1>
              {/* Live Heartbeat Pill + Animated ECG Wave */}
              <span
                className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10.5px] font-semibold ${
                  enabled
                    ? isDark
                      ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-300'
                      : 'border-emerald-300 bg-emerald-50 text-emerald-700'
                    : isDark
                      ? 'border-amber-400/35 bg-amber-500/15 text-amber-200'
                      : 'border-amber-300/90 bg-amber-50 text-amber-800'
                }`}
              >
                <svg width="26" height="10" viewBox="0 0 26 10" className="overflow-visible" aria-hidden>
                  <path
                    d="M0 5 L5 5 L8 2 L11 8.5 L14 1.5 L17 5 L26 5"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeDasharray="40"
                    className="nstage-heartbeat"
                  />
                </svg>
                {enabled ? '自动运行中' : '已暂停'}
              </span>

              {/* Mailbox Status Pill */}
              <span
                className={`hidden items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] sm:inline-flex ${
                  mailboxReady
                    ? isDark
                      ? 'border-sky-400/30 bg-sky-500/10 text-sky-200'
                      : 'border-sky-200 bg-sky-50/80 text-sky-700'
                    : isDark
                      ? 'border-rose-400/35 bg-rose-500/15 text-rose-200'
                      : 'border-rose-200 bg-rose-50 text-rose-700'
                }`}
              >
                <MailCheck className="h-3 w-3" />
                <span className="max-w-[160px] truncate">{mailboxEmail || '未配置发件邮箱'}</span>
              </span>
              {mailboxWarmupText ? (
                <span className={`hidden rounded-full border px-2 py-0.5 text-[10px] xl:inline-flex ${isDark ? 'border-slate-700 bg-slate-800/70 text-slate-300' : 'border-stone-200 bg-stone-100 text-stone-600'}`}>
                  {mailboxWarmupText}
                </span>
              ) : null}
            </div>
            <p className={`mt-0.5 text-[11px] ${isDark ? 'text-slate-400' : 'text-zinc-500'}`}>
              {activity?.summary || '按 3 / 7 / 14 天买方工作日节奏自动三封触达；客户回信、退订或退信毫秒级熔断停发。'}
            </p>
          </div>
        </div>

        {/* Right Unified Action Controls */}
        <div className="flex flex-wrap items-center gap-1.5">
          {/* Auto-Pull Toggle Pill */}
          <button
            type="button"
            disabled={togglingAutoPull}
            onClick={() => onToggleAutoPull(!autoPull)}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11.5px] font-medium transition-all ${
              autoPull
                ? isDark
                  ? 'border-cyan-400/40 bg-cyan-500/15 text-cyan-200 hover:bg-cyan-500/25'
                  : 'border-sky-200 bg-sky-50/90 text-sky-800 hover:bg-sky-100'
                : isDark
                  ? 'border-slate-700 bg-slate-800/60 text-slate-400 hover:text-slate-200'
                  : 'border-stone-200 bg-white text-zinc-500 hover:text-zinc-800'
            }`}
            title="开启后系统自动从客户线索池领客补位，无需业务员手动去领"
          >
            <Zap className={`h-3.5 w-3.5 ${autoPull ? 'text-sky-500' : ''}`} />
            自动领客：{autoPull ? '开' : '关'}
          </button>

          {/* Pull Prospects Now */}
          <button
            type="button"
            disabled={pulling}
            onClick={onPullProspects}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11.5px] font-medium transition-all disabled:opacity-50 ${
              isDark
                ? 'border-violet-400/35 bg-violet-500/15 text-violet-200 hover:bg-violet-500/25'
                : 'border-violet-200 bg-violet-50/90 text-violet-800 hover:bg-violet-100'
            }`}
          >
            <UserPlus className={`h-3.5 w-3.5 ${pulling ? 'animate-pulse' : ''}`} />
            {pulling ? '领客中…' : '立即领客'}
          </button>

          {/* One-Click Unblock Paused */}
          {pausedCount > 0 ? (
            <button
              type="button"
              onClick={onForceResumePaused}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11.5px] font-semibold transition-all ${
                isDark
                  ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
                  : 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
              }`}
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              一键放行 ({pausedCount})
            </button>
          ) : null}

          {/* Settings Slide-over Drawer Trigger */}
          <button
            type="button"
            onClick={onOpenSettings}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11.5px] font-medium transition-all ${
              isDark
                ? 'border-slate-700 bg-slate-800/75 text-slate-200 hover:border-slate-500'
                : 'border-stone-200 bg-white text-zinc-700 hover:border-stone-400 hover:bg-stone-50'
            }`}
          >
            <Settings2 className="h-3.5 w-3.5" />
            发送设置
          </button>

          {/* 3-View Segmented Switcher: Light Topology | Dark Topology | 3D Campus Sandbox */}
          {viewSwitcher}

          {/* Refresh */}
          <button
            type="button"
            onClick={onRefresh}
            title="刷新实时数据"
            className={`inline-flex h-8 w-8 items-center justify-center rounded-lg border transition-all ${
              isDark
                ? 'border-slate-700 bg-slate-800/70 text-slate-300 hover:text-white'
                : 'border-stone-200 bg-white text-zinc-500 hover:border-stone-400 hover:text-zinc-900'
            }`}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>

          {/* Primary Start / Pause Switch */}
          <button
            type="button"
            onClick={onToggleRunning}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm transition-all ${
              enabled
                ? 'bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-600 hover:to-orange-600'
                : 'bg-zinc-900 hover:bg-zinc-800 dark:bg-emerald-600 dark:hover:bg-emerald-500'
            }`}
          >
            {enabled ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
            {enabled ? '暂停自动开发' : '启动自动开发'}
          </button>
        </div>
      </div>

      {/* ==================== 2. COMPACT 3-COLUMN LIVE FUNNEL RIBBON ==================== */}
      <div
        className={`relative z-10 grid gap-3 border-b px-4 py-3 lg:grid-cols-[240px_minmax(0,1fr)_250px] ${
          isDark ? 'border-white/10' : 'border-[#e6ddd0]/80'
        }`}
      >
        {/* Left: Auto-Pull Prospect Live Stream */}
        <div
          className={`flex flex-col justify-between rounded-xl border p-2.5 backdrop-blur-md ${
            isDark ? 'border-white/10 bg-[#101627]/85' : 'border-[#e8e0d5] bg-white/85'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className={`inline-flex items-center gap-1.5 text-[11px] font-semibold ${isDark ? 'text-cyan-200' : 'text-sky-800'}`}>
              <Radar className={`h-3.5 w-3.5 ${autoPull ? 'animate-spin text-sky-500' : ''}`} style={{ animationDuration: '7s' }} />
              线索池自动领客流
            </span>
            <span className={`font-mono text-[10px] font-semibold ${isDark ? 'text-cyan-300' : 'text-sky-700'}`}>
              可领 {pool?.availableCount ?? 0}
            </span>
          </div>
          <div className="mt-2 space-y-1">
            {(pool?.recentPulled ?? []).length > 0 ? (
              (pool?.recentPulled ?? []).slice(0, 3).map((item) => (
                <div
                  key={item.id}
                  className={`flex items-center justify-between gap-2 rounded-lg border px-2 py-1 text-[10.5px] ${
                    isDark ? 'border-white/5 bg-slate-900/70' : 'border-stone-200/80 bg-stone-50/75'
                  }`}
                >
                  <div className="min-w-0">
                    <p className={`truncate font-medium ${isDark ? 'text-slate-100' : 'text-zinc-800'}`}>{item.name}</p>
                    <p className={`truncate text-[9.5px] ${isDark ? 'text-slate-400' : 'text-zinc-500'}`}>
                      {[item.country, item.industry].filter(Boolean).join(' · ') || '高潜外贸线索'}
                    </p>
                  </div>
                  <span
                    className={`shrink-0 rounded-md px-1.5 py-0.5 font-mono text-[9.5px] font-semibold ${
                      item.status === 'converted'
                        ? isDark
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : 'bg-emerald-50 text-emerald-700'
                        : isDark
                          ? 'bg-cyan-500/20 text-cyan-200'
                          : 'bg-sky-50 text-sky-700'
                    }`}
                  >
                    {item.status === 'converted' ? '已入队' : `${item.score}分`}
                  </span>
                </div>
              ))
            ) : (
              <p className={`py-4 text-center text-[10.5px] leading-4 ${isDark ? 'text-slate-400' : 'text-zinc-500'}`}>
                达标线索（≥{minScore}分）进入线索池后将自动领入第 1 封开发队列
              </p>
            )}
          </div>
        </div>

        {/* Center: 4 Animated Glowing Hexagonal Stage Nodes (Click to Filter Queue!) */}
        <div
          className={`relative flex flex-col justify-between overflow-hidden rounded-xl border p-3 backdrop-blur-md ${
            isDark ? 'border-white/10 bg-[#101627]/85' : 'border-[#e8e0d5] bg-white/85'
          }`}
        >
          {/* Sweeping Subtle Scanner Glint */}
          <div
            aria-hidden
            className="nstage-scanline pointer-events-none absolute inset-y-0 w-1/3"
            style={{
              background: isDark
                ? 'linear-gradient(90deg, transparent, rgba(56,189,248,0.08), transparent)'
                : 'linear-gradient(90deg, transparent, rgba(14,165,233,0.09), transparent)',
            }}
          />

          <div className="relative z-10 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            {funnelHexes.map((item, idx) => {
              const sty = ACCENT_STYLES[item.accent];
              return (
                <button
                  key={item.step}
                  type="button"
                  onClick={() => {
                    setSelectedNode(item.nodeId);
                    onSelectQueueFilter?.(item.filter);
                  }}
                  onMouseEnter={() => setHoveredNode(item.nodeId)}
                  onMouseLeave={() => setHoveredNode(null)}
                  className={`group relative flex flex-col items-center rounded-xl border px-2 py-2.5 text-center transition-all duration-300 hover:-translate-y-0.5 ${
                    isDark
                      ? `border-white/10 bg-slate-900/65 hover:border-white/25`
                      : `border-stone-200/80 bg-[#fffdf9] hover:border-stone-300 hover:shadow-md`
                  }`}
                >
                  <span className={`font-mono text-[9.5px] font-semibold tracking-wider ${isDark ? 'text-slate-500' : 'text-zinc-400'}`}>
                    STAGE {item.step}
                  </span>

                  {/* Levitating Hex Core with Rotating Aura */}
                  <div
                    className="nstage-float relative my-1.5 flex h-12 w-12 items-center justify-center"
                    style={{ animationDelay: `${idx * 0.45}s` }}
                  >
                    <span
                      aria-hidden
                      className="nstage-spin-slow absolute -inset-1 rounded-full opacity-55 blur-[4px] transition-opacity group-hover:opacity-95"
                      style={{
                        background: `conic-gradient(from 0deg, ${sty.hexFrom}, ${sty.hexTo}, transparent 68%, ${sty.hexFrom})`,
                      }}
                    />
                    <div
                      className="relative flex h-11 w-11 items-center justify-center text-base font-extrabold tabular-nums text-white shadow-md transition-transform duration-300 group-hover:scale-110"
                      style={{
                        clipPath: 'polygon(50% 0%, 95% 25%, 95% 75%, 50% 100%, 5% 75%, 5% 25%)',
                        background: `linear-gradient(135deg, ${sty.hexFrom}, ${sty.hexTo})`,
                      }}
                    >
                      {item.value}
                    </div>
                  </div>

                  <p className={`text-[11.5px] font-bold ${isDark ? 'text-slate-100' : 'text-zinc-900'}`}>{item.label}</p>
                  <p className={`mt-0.5 line-clamp-1 text-[9.5px] ${isDark ? 'text-slate-400' : 'text-zinc-500'}`}>{item.sub}</p>
                </button>
              );
            })}
          </div>
        </div>

        {/* Right: Recent Touchpoints & Replies */}
        <div
          className={`flex flex-col justify-between rounded-xl border p-2.5 backdrop-blur-md ${
            isDark ? 'border-white/10 bg-[#101627]/85' : 'border-[#e8e0d5] bg-white/85'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className={`inline-flex items-center gap-1.5 text-[11px] font-semibold ${isDark ? 'text-emerald-200' : 'text-emerald-800'}`}>
              <Sparkles className="h-3.5 w-3.5 text-emerald-500" />
              最新触达与回信成果
            </span>
            <span className={`font-mono text-[10px] ${isDark ? 'text-slate-400' : 'text-zinc-500'}`}>近 7 天</span>
          </div>
          <div className="mt-2 space-y-1">
            {outcomes.length > 0 ? (
              outcomes.slice(0, 3).map((item) => (
                <div
                  key={item.id}
                  className={`flex items-start justify-between gap-1.5 rounded-lg border px-2 py-1 text-[10px] ${
                    item.kind === 'replied'
                      ? isDark
                        ? 'border-emerald-400/30 bg-emerald-500/10'
                        : 'border-emerald-200 bg-emerald-50/75'
                      : isDark
                        ? 'border-white/5 bg-slate-900/70'
                        : 'border-stone-200/80 bg-stone-50/75'
                  }`}
                >
                  <div className="min-w-0">
                    <p className={`truncate font-semibold ${isDark ? 'text-slate-100' : 'text-zinc-800'}`}>
                      {item.kind === 'replied' ? '💬 ' : item.kind === 'opened' ? '👀 ' : '✉️ '}
                      {item.company || item.customerName}
                    </p>
                    <p className={`truncate text-[9.5px] ${isDark ? 'text-slate-400' : 'text-zinc-500'}`}>{item.detail}</p>
                  </div>
                  <span className={`shrink-0 font-mono text-[9px] ${isDark ? 'text-slate-500' : 'text-zinc-400'}`}>
                    {relativeTimeLabel(item.at)}
                  </span>
                </div>
              ))
            ) : (
              <p className={`py-4 text-center text-[10.5px] leading-4 ${isDark ? 'text-slate-400' : 'text-zinc-500'}`}>
                启动自动开发后，每封送达、客户打开与捕获回信将实时跳动呈现
              </p>
            )}
          </div>
        </div>
      </div>

      {/* ==================== 3. ULTRA-DENSE 36-STRAND BRAIDED NEURAL FIBER MATRIX ==================== */}
      <div className="relative z-10 flex flex-1 flex-col justify-center px-5 py-4">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[10.5px]">
          <div className="flex flex-wrap items-center gap-2">
            <span className={`inline-flex items-center gap-1.5 font-mono text-[10px] font-bold tracking-widest ${isDark ? 'text-cyan-300' : 'text-sky-700'}`}>
              <span className="h-2 w-2 animate-pulse rounded-full bg-gradient-to-r from-cyan-400 to-violet-500" />
              12 NEURAL NODES · 45 BRAIDED OPTICAL FIBERS
            </span>
            <span className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${isDark ? 'border-emerald-400/30 bg-emerald-500/10 text-emerald-300' : 'border-emerald-200 bg-emerald-50 text-emerald-700'}`}>
              L1 全自动运转
            </span>
            <span className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${isDark ? 'border-amber-400/30 bg-amber-500/10 text-amber-200' : 'border-amber-200 bg-amber-50 text-amber-800'}`}>
              L2 回复瞬停交人工
            </span>
            <span className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${isDark ? 'border-rose-400/30 bg-rose-500/10 text-rose-200' : 'border-rose-200 bg-rose-50 text-rose-700'}`}>
              L3 仅 4 红线硬拦截
            </span>
          </div>
          <span className={`text-[10px] ${isDark ? 'text-slate-400' : 'text-zinc-500'}`}>
            悬停节点可激增关联光缆亮度 · 点击节点联动筛选下方队列
          </span>
        </div>

        {/* Responsive Full-Width Centered Matrix Stage (Exact 1120fr Lockstep with viewBox 0 0 1120 344!) */}
        <div className="relative overflow-x-auto py-4">
          <div className="relative mx-auto w-full min-w-[960px] max-w-[1380px]" style={{ height: 364 }}>
            {/* Ultra-Dense Braided Multi-Color SVG Fiber Canvas (15 routes × 3 braided strands = 45 glowing fibers!) */}
            <svg
              viewBox="0 0 1120 344"
              preserveAspectRatio="none"
              className="pointer-events-none absolute inset-0 h-full w-full"
              aria-hidden
            >
              <defs>
                <filter id="nstageFiberBloom" x="-25%" y="-25%" width="150%" height="150%">
                  <feGaussianBlur stdDeviation="3.2" result="blur" />
                  <feMerge>
                    <feMergeNode in="blur" />
                    <feMergeNode in="SourceGraphic" />
                  </feMerge>
                </filter>
                <filter id="nstagePacketGlow" x="-80%" y="-80%" width="260%" height="260%">
                  <feGaussianBlur stdDeviation="4" result="blur" />
                  <feMerge>
                    <feMergeNode in="blur" />
                    <feMergeNode in="SourceGraphic" />
                  </feMerge>
                </filter>
              </defs>

              {FIBER_ROUTES.map((route) => {
                const strokeColor = isDark ? route.colorDark : route.colorLight;
                const isFocused = !hoveredNode || hoveredNode === route.from || hoveredNode === route.to;
                const isDirectSelected = selectedNode === route.from || selectedNode === route.to;

                const basePath = buildBezierPath(route.x1, route.y1, route.x2, route.y2, 0, route.curvature);
                const upperStrand = buildBezierPath(route.x1, route.y1, route.x2, route.y2, -10, route.curvature);
                const lowerStrand = buildBezierPath(route.x1, route.y1, route.x2, route.y2, 10, route.curvature);

                const primaryOpacity = !isFocused ? 0.14 : isDirectSelected || hoveredNode ? 0.92 : isDark ? 0.68 : 0.62;
                const strandOpacity = !isFocused ? 0.08 : isDirectSelected || hoveredNode ? 0.58 : isDark ? 0.34 : 0.34;
                const dur = Math.max(1.2, route.dur * speedFactor * (hoveredNode && isFocused ? 0.68 : 1));

                return (
                  <g key={route.id} style={{ transition: 'opacity 250ms ease' }}>
                    {/* Braided Outer Sub-Strands (Animated Flowing Dashes) */}
                    <path
                      d={upperStrand}
                      fill="none"
                      stroke={strokeColor}
                      strokeWidth={hoveredNode && isFocused ? 1.6 : 1.15}
                      strokeDasharray="6 10"
                      strokeOpacity={strandOpacity}
                      className={enabled || (hoveredNode && isFocused) ? 'nstage-dash-fast' : 'nstage-dash'}
                    />
                    <path
                      d={lowerStrand}
                      fill="none"
                      stroke={strokeColor}
                      strokeWidth={hoveredNode && isFocused ? 1.6 : 1.15}
                      strokeDasharray="4 12"
                      strokeOpacity={strandOpacity}
                      className={enabled || (hoveredNode && isFocused) ? 'nstage-dash-fast' : 'nstage-dash'}
                    />

                    {/* Ambient Soft Halo Underneath Primary Spine */}
                    <path
                      d={basePath}
                      fill="none"
                      stroke={strokeColor}
                      strokeWidth={hoveredNode && isFocused ? 6 : 4}
                      strokeOpacity={isFocused ? (isDark ? 0.22 : 0.14) : 0.03}
                      filter="url(#nstageFiberBloom)"
                    />

                    {/* Primary Crisp Luminous Spine */}
                    <path
                      id={`fiber-${route.id}`}
                      d={basePath}
                      fill="none"
                      stroke={strokeColor}
                      strokeWidth={hoveredNode && isFocused ? 2.5 : 1.85}
                      strokeOpacity={primaryOpacity}
                    />

                    {/* Animated Shimmering Dash Overlay on Primary Spine */}
                    <path
                      d={basePath}
                      fill="none"
                      stroke={isDark ? '#ffffff' : strokeColor}
                      strokeWidth={1.3}
                      strokeDasharray="10 38"
                      strokeOpacity={isFocused ? (isDark ? 0.55 : 0.45) : 0.06}
                      className={enabled || (hoveredNode && isFocused) ? 'nstage-dash-fast' : 'nstage-dash'}
                    />

                    {/* Luminous Port Anchor Nodes */}
                    <circle cx={route.x1} cy={route.y1} r={isFocused ? 3.2 : 2} fill={strokeColor} fillOpacity={primaryOpacity} />
                    <circle cx={route.x2} cy={route.y2} r={isFocused ? 3.2 : 2} fill={strokeColor} fillOpacity={primaryOpacity} />

                    {/* Staggered Comet-Tail Energy Packets Racing Along the Fiber */}
                    {isFocused
                      ? Array.from({ length: route.packets }).map((_, pIdx) => {
                          const beginDelay = `${(pIdx * (dur / route.packets)).toFixed(2)}s`;
                          return (
                            <g key={`${route.id}-pkt-${pIdx}`} filter="url(#nstagePacketGlow)">
                              <ellipse rx="7" ry="2.6" fill={strokeColor} opacity="0.9">
                                <animateMotion
                                  dur={`${dur.toFixed(2)}s`}
                                  begin={beginDelay}
                                  repeatCount="indefinite"
                                  rotate="auto"
                                  path={basePath}
                                />
                              </ellipse>
                              <circle r="2.2" fill="#ffffff" opacity="0.98">
                                <animateMotion
                                  dur={`${dur.toFixed(2)}s`}
                                  begin={beginDelay}
                                  repeatCount="indefinite"
                                  path={basePath}
                                />
                              </circle>
                            </g>
                          );
                        })
                      : null}
                  </g>
                );
              })}
            </svg>

            {/* ==================== 5-COLUMN NEURAL NODE GRID (Exact 1120fr Proportional Lockstep) ==================== */}
            <div className="relative z-10 grid h-full grid-cols-[182fr_108fr_156fr_50fr_156fr_50fr_156fr_66fr_196fr] items-start pt-2">
              {/* Column 1: Data & Intelligence Sources */}
              <div className="space-y-3">
                {renderNodeCard({
                  id: 'pool',
                  title: '线索池',
                  tag: 'AUTO',
                  accent: 'cyan',
                  m1Label: '可领',
                  m1Val: String(pool?.availableCount ?? 0),
                  m1Pct: Math.min(100, (pool?.availableCount ?? 0) * 8 + 12),
                  m2Label: 'CRM可入',
                  m2Val: String(eligibleCount),
                  m2Pct: Math.min(100, eligibleCount * 4 + 12),
                  foot: `今日自动领入 +${pool?.pulledTodayCount ?? 0}`,
                  pulse: autoPull,
                })}
                {renderNodeCard({
                  id: 'intel',
                  title: '官网洞察',
                  tag: 'INTEL',
                  accent: 'indigo',
                  m1Label: '时区',
                  m1Val: telemetry?.config.useBuyerTimezone ? '买方' : '默认',
                  m1Pct: telemetry?.config.useBuyerTimezone ? 92 : 55,
                  m2Label: '模式',
                  m2Val: telemetry?.config.rolloutMode ?? 'active',
                  m2Pct: 80,
                  foot: '自动提取业务线索与工作日',
                })}
                {renderNodeCard({
                  id: 'kb',
                  title: '知识库点',
                  tag: 'KB',
                  accent: 'emerald',
                  m1Label: '口径',
                  m1Val: '就绪',
                  m1Pct: 90,
                  m2Label: '报价',
                  m2Val: '隔离',
                  m2Pct: 100,
                  foot: '只引已审批工艺与卖点',
                })}
              </div>

              <div />

              {/* Column 2: Scout + Daily 15 Synergy */}
              <div className="space-y-12 pt-1">
                {renderNodeCard({
                  id: 'scout',
                  title: 'Scout 领客',
                  tag: autoPull ? 'LIVE' : 'MANUAL',
                  accent: 'cyan',
                  m1Label: '最低分',
                  m1Val: `${minScore}分`,
                  m1Pct: minScore,
                  m2Label: '总可领',
                  m2Val: String(poolReadyCount),
                  m2Pct: Math.min(100, poolReadyCount * 5 + 10),
                  foot: autoPull ? '自动从线索池领客补位' : '手动补位模式',
                  engine: true,
                  pulse: autoPull,
                })}
                {renderNodeCard({
                  id: 'daily15',
                  title: '今日 15 客',
                  tag: 'HUMAN',
                  accent: 'indigo',
                  m1Label: '在跑',
                  m1Val: String(pipe?.activeCount ?? 0),
                  m1Pct: Math.min(100, (pipe?.activeCount ?? 0) * 6 + 15),
                  m2Label: '协同',
                  m2Val: '双线',
                  m2Pct: 88,
                  foot: '邮件打前阵 · 社媒补破冰',
                })}
              </div>

              <div />

              {/* Column 3: Drafter + 4-Redline Guard */}
              <div className="space-y-12 pt-1">
                {renderNodeCard({
                  id: 'drafter',
                  title: 'Drafter 起草',
                  tag: 'AI',
                  accent: 'violet',
                  m1Label: '就绪',
                  m1Val: String(pipe?.readyToSend ?? 0),
                  m1Pct: Math.min(100, (pipe?.readyToSend ?? 0) * 7 + 14),
                  m2Label: '起草中',
                  m2Val: String(pipe?.drafting ?? 0),
                  m2Pct: Math.min(100, (pipe?.drafting ?? 0) * 20 + 10),
                  foot: '3 / 7 / 14 天递进个性化草稿',
                  engine: true,
                  pulse: (pipe?.drafting ?? 0) > 0 || enabled,
                })}
                {renderNodeCard({
                  id: 'guard',
                  title: '4 红线护栏',
                  tag: totalNeedsAttention > 0 ? `${totalNeedsAttention} 待看` : 'L3 SAFE',
                  accent: 'rose',
                  m1Label: '待确认',
                  m1Val: String(totalNeedsAttention),
                  m1Pct: totalNeedsAttention > 0 ? Math.min(100, totalNeedsAttention * 7 + 20) : 12,
                  m2Label: '已暂停',
                  m2Val: String(pausedCount),
                  m2Pct: pausedCount > 0 ? Math.min(100, pausedCount * 7 + 15) : 10,
                  foot: '点击筛选下方待处理队列',
                  engine: true,
                  pulse: totalNeedsAttention > 0,
                })}
              </div>

              <div />

              {/* Column 4: Scheduler + Sentinel */}
              <div className="space-y-12 pt-1">
                {renderNodeCard({
                  id: 'scheduler',
                  title: 'Scheduler 发信',
                  tag: 'PACING',
                  accent: 'amber',
                  m1Label: '今日',
                  m1Val: `${pipe?.sentToday ?? 0}/${pipe?.dailyLimit ?? 15}`,
                  m1Pct: Math.round(((pipe?.sentToday ?? 0) / Math.max(1, pipe?.dailyLimit ?? 15)) * 100),
                  m2Label: '近7天',
                  m2Val: String(pipe?.sent7d ?? 0),
                  m2Pct: Math.min(100, (pipe?.sent7d ?? 0) * 6 + 10),
                  foot: `${telemetry?.config.windowStart ?? '09:30'}–${telemetry?.config.windowEnd ?? '17:30'} 错峰`,
                  engine: true,
                  pulse: enabled,
                })}
                {renderNodeCard({
                  id: 'sentinel',
                  title: 'Sentinel 哨兵',
                  tag: '15s',
                  accent: 'emerald',
                  m1Label: '7天回信',
                  m1Val: String(pipe?.replied7d ?? 0),
                  m1Pct: Math.min(100, (pipe?.replied7d ?? 0) * 18 + 14),
                  m2Label: '已完结',
                  m2Val: String(pipe?.completedCount ?? 0),
                  m2Pct: Math.min(100, (pipe?.completedCount ?? 0) * 8 + 12),
                  foot: '回信退订毫秒级熔断停发',
                  engine: true,
                  pulse: true,
                })}
              </div>

              <div />

              {/* Column 5: Real Outputs */}
              <div className="space-y-3">
                {renderNodeCard({
                  id: 'smtp',
                  title: '邮箱直发',
                  tag: mailboxReady ? 'SMTP' : '待配',
                  accent: 'amber',
                  m1Label: '状态',
                  m1Val: mailboxReady ? '就绪' : '未配',
                  m1Pct: mailboxReady ? 100 : 18,
                  m2Label: '7天发',
                  m2Val: String(pipe?.sent7d ?? 0),
                  m2Pct: Math.min(100, (pipe?.sent7d ?? 0) * 5 + 12),
                  foot: '带 RFC 2369 退订保护',
                })}
                {renderNodeCard({
                  id: 'bilingual',
                  title: '邮件双语',
                  tag: '0-TOKEN',
                  accent: 'emerald',
                  m1Label: '回信',
                  m1Val: String(pipe?.replied7d ?? 0),
                  m1Pct: Math.min(100, (pipe?.replied7d ?? 0) * 18 + 14),
                  m2Label: '对照',
                  m2Val: '同步滚',
                  m2Pct: 100,
                  foot: '来信免Token对照 + AI副驾驶',
                })}
                {renderNodeCard({
                  id: 'crm',
                  title: '跟进台账',
                  tag: 'SYNC',
                  accent: 'cyan',
                  m1Label: '同步',
                  m1Val: '实时',
                  m1Pct: 100,
                  m2Label: '触达',
                  m2Val: String(pipe?.sent7d ?? 0),
                  m2Pct: Math.min(100, (pipe?.sent7d ?? 0) * 6 + 15),
                  foot: '动态与报价单自动归档',
                })}
              </div>
            </div>
          </div>
        </div>

        {/* ==================== 4. COMPACT BOTTOM SIGNAL BAR & INSPECTOR ==================== */}
        <div
          className={`mt-2 grid gap-2.5 border-t pt-2.5 lg:grid-cols-[minmax(0,1fr)_360px] ${
            isDark ? 'border-white/10' : 'border-[#e6ddd0]/80'
          }`}
        >
          {/* Live Signal Stream Strip */}
          <div
            className={`flex items-center gap-2.5 overflow-hidden rounded-xl border px-3 py-2 ${
              isDark ? 'border-white/10 bg-[#0d1424]/85' : 'border-[#e8e0d5] bg-white/85'
            }`}
          >
            <span className={`inline-flex shrink-0 items-center gap-1.5 font-mono text-[10px] font-bold tracking-wider ${isDark ? 'text-emerald-300' : 'text-emerald-700'}`}>
              <span className="relative flex h-2 w-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
              </span>
              LIVE STREAM
            </span>
            <div className="flex min-w-0 flex-1 items-center gap-2 overflow-x-auto">
              {signals.length > 0 ? (
                signals.slice(0, 4).map((sig) => (
                  <span
                    key={sig.id}
                    className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-2 py-1 text-[10.5px] ${
                      isDark ? 'border-white/10 bg-slate-900/70 text-slate-200' : 'border-stone-200/80 bg-stone-50 text-zinc-700'
                    }`}
                  >
                    <strong
                      className={`font-mono text-[9.5px] ${
                        sig.color === 'cyan'
                          ? 'text-sky-500'
                          : sig.color === 'purple'
                            ? 'text-violet-500'
                            : sig.color === 'amber'
                              ? 'text-amber-500'
                              : sig.color === 'emerald'
                                ? 'text-emerald-500'
                                : 'text-rose-500'
                      }`}
                    >
                      {sig.agent}
                    </strong>
                    <span className="max-w-[200px] truncate">{sig.message}</span>
                    <span className={`font-mono text-[9px] ${isDark ? 'text-slate-500' : 'text-zinc-400'}`}>
                      {relativeTimeLabel(sig.at)}
                    </span>
                  </span>
                ))
              ) : (
                <span className={`text-[11px] ${isDark ? 'text-slate-400' : 'text-zinc-500'}`}>
                  流水线已就绪，点击右上角「启动自动开发」或「立即领客」即可实时追踪每一步运行动态
                </span>
              )}
            </div>
          </div>

          {/* Selected Node Detail Inspector */}
          <div
            className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 ${
              isDark ? 'border-violet-400/25 bg-[#12182d]/90' : 'border-violet-200/70 bg-violet-50/45'
            }`}
          >
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <Bot className={`h-3.5 w-3.5 shrink-0 ${isDark ? 'text-violet-300' : 'text-violet-600'}`} />
                <p className={`truncate text-[11px] font-bold ${isDark ? 'text-white' : 'text-zinc-900'}`}>
                  {detailInfo.title}
                </p>
                <span className={`hidden truncate text-[10px] xl:inline ${isDark ? 'text-slate-400' : 'text-zinc-500'}`}>
                  · {detailInfo.subtitle}
                </span>
              </div>
              <p className={`mt-0.5 line-clamp-1 text-[10px] ${isDark ? 'text-slate-300' : 'text-zinc-600'}`}>
                {detailInfo.detail}
              </p>
            </div>
            {detailInfo.queueFilter && onSelectQueueFilter ? (
              <button
                type="button"
                onClick={() => onSelectQueueFilter(detailInfo.queueFilter!)}
                className={`shrink-0 inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[10.5px] font-semibold transition-colors ${
                  isDark
                    ? 'border-violet-400/40 bg-violet-500/20 text-violet-200 hover:bg-violet-500/30'
                    : 'border-violet-300 bg-white text-violet-700 hover:bg-violet-100'
                }`}
              >
                <Send className="h-3 w-3" />
                {detailInfo.filterLabel || '查看队列'}
              </button>
            ) : (
              <CheckCircle2 className={`h-4 w-4 shrink-0 ${isDark ? 'text-emerald-400' : 'text-emerald-600'}`} />
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
