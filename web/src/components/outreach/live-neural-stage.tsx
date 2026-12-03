/**
 * GlobalCRM 「活系统」神经纤维实时自动化流水线舞台
 * ------------------------------------------------------------------
 * 100% 直连后端 GET /outreach-automation/live-telemetry 真实数据：
 * - 上半部：3 栏实时流水线（线索池自动领客流 | 4 阶段发光六边形漏斗 | 最新触达与回信成果榜）
 * - 下半部：超密彩色神经纤维矩阵（11 节点 × 16 条发光流动光纤 + 悬浮实时信号终端 + 点击节点速览与操作）
 */
import * as React from 'react';
import { Activity, Pause, Play, RefreshCw, ShieldCheck, Sparkles, Zap } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

export interface OutreachLiveTelemetry {
  config: {
    enabled: boolean;
    autoPullFromProspects: boolean;
    autoPullMinScore: number;
    dailyLimit: number;
    rolloutMode: 'shadow' | 'pilot' | 'active';
    windowStart: string;
    windowEnd: string;
    timezone: string;
    useBuyerTimezone: boolean;
    lastTickAt: string | null;
    nextPacingAt: string | null;
  };
  prospectPool: {
    availableCount: number;
    pulledTodayCount: number;
    recentPulled: {
      id: string;
      name: string;
      country: string;
      industry: string;
      score: number;
      status: string;
    }[];
  };
  pipeline: {
    poolReady: number;
    drafting: number;
    readyToSend: number;
    sentToday: number;
    dailyLimit: number;
    activeCount: number;
    pausedCount: number;
    blockedCount: number;
    completedCount: number;
    sent7d: number;
    opened7d: number;
    replied7d: number;
  };
  currentActivity: {
    activeCustomerName: string;
    activeCompany: string;
    activeStep: number;
    windowOpen: boolean;
    nextPacingAt: string | null;
    summary: string;
  };
  recentOutcomes: {
    id: string;
    kind: 'replied' | 'opened' | 'sent';
    customerName: string;
    company: string;
    detail: string;
    at: string;
  }[];
  signals: {
    id: string;
    agent: 'SCOUT' | 'DRAFTER' | 'SCHEDULER' | 'SENTINEL' | 'GUARD';
    color: 'cyan' | 'purple' | 'amber' | 'emerald' | 'rose';
    message: string;
    at: string;
  }[];
}

export interface LiveNeuralStageProps {
  telemetry: OutreachLiveTelemetry | null;
  loading?: boolean;
  pulling?: boolean;
  togglingAutoPull?: boolean;
  onPullProspects: () => void;
  onToggleAutoPull: (next: boolean) => void;
  onForceResumePaused?: () => void;
  onToggleRunning?: () => void;
  onRefresh?: () => void;
}

type NodeKey =
  | 'pool'
  | 'intel'
  | 'kb'
  | 'scout'
  | 'drafter'
  | 'scheduler'
  | 'daily'
  | 'guard'
  | 'sentinel'
  | 'smtp'
  | 'mail'
  | 'followup';

const SIG_COLOR_HEX: Record<OutreachLiveTelemetry['signals'][number]['color'], string> = {
  cyan: '#38bdf8',
  purple: '#a855f7',
  amber: '#f59e0b',
  emerald: '#10b981',
  rose: '#f43f5e',
};

export function LiveNeuralStage({
  telemetry,
  loading,
  pulling,
  togglingAutoPull,
  onPullProspects,
  onToggleAutoPull,
  onForceResumePaused,
  onToggleRunning,
  onRefresh,
}: LiveNeuralStageProps): React.JSX.Element {
  const [selectedNode, setSelectedNode] = React.useState<NodeKey>('scout');

  const running = Boolean(telemetry?.config.enabled);
  const autoPull = telemetry?.config.autoPullFromProspects !== false;
  const p = telemetry?.pipeline;
  const sentPct = p && p.dailyLimit > 0 ? Math.min(100, Math.round((p.sentToday / p.dailyLimit) * 100)) : 0;
  const poolPct = p ? Math.min(100, Math.round((Math.min(p.poolReady, 100) / 100) * 100)) : 0;
  const draftPct = p && (p.activeCount + p.readyToSend) > 0
    ? Math.min(100, Math.round((p.readyToSend / Math.max(1, p.activeCount)) * 100))
    : 0;

  const activeStageIndex = !running
    ? 0
    : p && p.sentToday > 0
      ? 3
      : p && (p.drafting > 0 || p.readyToSend > 0)
        ? 2
        : 1;

  const nodeDetailMap: Record<NodeKey, { title: string; desc: string }> = {
    pool: {
      title: '🧲 客户线索池（自动补客源）',
      desc: `当前池内达到 ${telemetry?.config.autoPullMinScore ?? 60} 分且含有效邮箱的可领线索共 ${p?.poolReady ?? 0} 位，近 24 小时已自动转客 ${telemetry?.prospectPool.pulledTodayCount ?? 0} 位。`,
    },
    intel: {
      title: '🌐 官网与社媒背调源',
      desc: '自动识别买家国家、当地工作时区与社媒渠道，为 AI 定制开发信与今日工作社媒破冰提供真实上下文。',
    },
    kb: {
      title: '📚 企业知识库 & 卖点口径',
      desc: '自动开发仅引用对外口径，供应商底价严格隔离绝不外泄；微调知识库不再卡死已放行的开发草稿。',
    },
    scout: {
      title: '⚡ Scout 自动领客引擎',
      desc: autoPull
        ? '已开启自动领客：当活跃队列不足每日配额时，后台自动从线索池挑高分客转客户并排入第 1 封，无需业务员手动去领！'
        : '当前已关闭自动领客，可点右上角「自动领客开关」一键开启全自动补客。',
    },
    drafter: {
      title: '✍️ Drafter AI 定制起草',
      desc: `正在起草 ${p?.drafting ?? 0} 封、就绪草稿 ${p?.readyToSend ?? 0} 封。业务员手动编辑或放行的草稿直接直通发送，不再反复卡死。`,
    },
    scheduler: {
      title: '⏱️ Scheduler 时区错峰发信机',
      desc: `今日已发 ${p?.sentToday ?? 0}/${p?.dailyLimit ?? 20} 封，按买家当地工作日 ${telemetry?.config.windowStart ?? '09:30'}–${telemetry?.config.windowEnd ?? '17:30'} 随机错峰发出。`,
    },
    daily: {
      title: '🎯 今日工作 · 15 位重点人工破冰',
      desc: '系统自动把高潜/高频打开客户推给业务员做 IG/FB 互动、LinkedIn 找采购与 WhatsApp 破冰，人机协同不撞车。',
    },
    guard: {
      title: '🛡️ 4 条真红线合规护栏',
      desc: `仅强拦「已回复 / 退订拒收 / 缺邮箱或占位符 / 人工标不通过」4 条真红线；单机版自动携带 RFC 2369 退订头。当前暂停 ${p?.pausedCount ?? 0} 位。`,
    },
    sentinel: {
      title: '📡 Sentinel 15 秒回信哨兵',
      desc: `近 7 天捕获回信 ${p?.replied7d ?? 0} 封、打开 ${p?.opened7d ?? 0} 封；客户一旦回信或退订毫秒级停表，不继续打扰。`,
    },
    smtp: {
      title: '📮 个人企业邮箱直发',
      desc: `近 7 天通过个人已验证邮箱发出 ${p?.sent7d ?? 0} 封开发信，自动记录送达与打开轨迹。`,
    },
    mail: {
      title: '💬 邮件中心（免 Token 双语工作台）',
      desc: '客户回信自动进入收件箱并免费实时翻译为左右中英对照，支持同步滚动双语 AI 回复直发。',
    },
    followup: {
      title: '📋 客户档案与上下文跟进抽屉',
      desc: '所有自动发信、回信与人工跟进自动写入客户时间线，打开抽屉自带完整往来上下文。',
    },
  };

  const activeNodeInfo = nodeDetailMap[selectedNode];

  return (
    <div className="overflow-hidden rounded-2xl border border-slate-800/90 bg-[#060a13] text-slate-100 shadow-2xl">
      <style>{`
        @keyframes gcrmFiberFlow {
          from { stroke-dashoffset: 64; }
          to { stroke-dashoffset: 0; }
        }
        .gcrm-fiber-glow {
          fill: none;
          stroke-width: 2.3;
          stroke-dasharray: 10 22;
          stroke-linecap: round;
          animation: gcrmFiberFlow 2.2s linear infinite;
        }
        .gcrm-fiber-glow.fast { animation-duration: 1.5s; }
        .gcrm-fiber-glow.slow { animation-duration: 3.1s; }
        .gcrm-fiber-glow.paused { animation: none; opacity: 0.22; }
      `}</style>

      {/* Top Live Command Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800/80 bg-[#080e1c]/95 px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-sky-500/40 bg-sky-500/15 text-sky-300">
              <Zap className="h-3.5 w-3.5" aria-hidden />
            </span>
            <div>
              <p className="text-xs font-bold tracking-wide text-slate-100">自动开发 · 活系统神经流水线</p>
              <p className="text-[10.5px] text-slate-400">
                {running ? '全链路实时脉冲运转中 · 后台自动补客与错峰发信' : '流水线已待机 · 开启总开关立即启动实时运转'}
              </p>
            </div>
          </div>

          <span
            className={cn(
              'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold',
              running
                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                : 'border-amber-500/40 bg-amber-500/15 text-amber-300',
            )}
          >
            <span className={cn('h-1.5 w-1.5 rounded-full', running ? 'animate-pulse bg-emerald-400 shadow-[0_0_8px_#34d399]' : 'bg-amber-400')} />
            {running ? 'LIVE · 运行中' : 'STANDBY · 已暂停'}
          </span>

          <button
            type="button"
            disabled={togglingAutoPull}
            onClick={() => onToggleAutoPull(!autoPull)}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors',
              autoPull
                ? 'border-sky-400/45 bg-sky-500/15 text-sky-200 hover:bg-sky-500/25'
                : 'border-slate-700 bg-slate-800/80 text-slate-400 hover:text-slate-200',
            )}
          >
            <Sparkles className="h-3 w-3" aria-hidden />
            自动从线索池领客：{autoPull ? '开启' : '关闭'}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={pulling}
            onClick={onPullProspects}
            className="h-7 border-sky-500/40 bg-sky-500/10 px-2.5 text-[11.5px] text-sky-200 hover:bg-sky-500/20 hover:text-white"
          >
            <Zap className="mr-1 h-3 w-3" aria-hidden />
            {pulling ? '领客中…' : '立即从线索池补客'}
          </Button>
          {p && p.pausedCount > 0 && onForceResumePaused ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={onForceResumePaused}
              className="h-7 border-emerald-500/45 bg-emerald-500/15 px-2.5 text-[11.5px] text-emerald-200 hover:bg-emerald-500/25 hover:text-white"
            >
              <ShieldCheck className="mr-1 h-3 w-3" aria-hidden />
              一键放行暂停 ({p.pausedCount})
            </Button>
          ) : null}
          {onToggleRunning ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={onToggleRunning}
              className={cn(
                'h-7 px-2.5 text-[11.5px]',
                running
                  ? 'border-rose-500/40 bg-rose-500/15 text-rose-200 hover:bg-rose-500/25 hover:text-white'
                  : 'border-emerald-500/45 bg-emerald-500/20 text-emerald-200 hover:bg-emerald-500/30 hover:text-white',
              )}
            >
              {running ? <Pause className="mr-1 h-3 w-3" aria-hidden /> : <Play className="mr-1 h-3 w-3" aria-hidden />}
              {running ? '暂停流水线' : '启动流水线'}
            </Button>
          ) : null}
          {onRefresh ? (
            <button
              type="button"
              onClick={onRefresh}
              title="刷新实时遥测"
              className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-slate-700/80 bg-slate-900/80 text-slate-400 transition-colors hover:border-sky-500/50 hover:text-sky-200"
            >
              <RefreshCw className={cn('h-3.5 w-3.5', loading && 'animate-spin')} aria-hidden />
            </button>
          ) : null}
        </div>
      </div>

      {/* UPPER 3-COLUMN LIVE PIPELINE FUNNEL */}
      <div className="grid gap-3 border-b border-slate-800/80 p-3.5 xl:grid-cols-[260px_minmax(0,1fr)_270px]">
        {/* Left: Prospect Pool Live Feed */}
        <div className="rounded-xl border border-slate-800/90 bg-slate-950/75 p-3">
          <div className="mb-2 flex items-center justify-between text-[11.5px]">
            <span className="font-semibold text-sky-200">🧲 线索池自动领客流</span>
            <span className="text-[10.5px] text-slate-400">可领 {p?.poolReady ?? 0}</span>
          </div>
          {telemetry?.prospectPool.recentPulled.length ? (
            <div className="grid grid-cols-2 gap-2">
              {telemetry.prospectPool.recentPulled.slice(0, 4).map((item) => (
                <div
                  key={item.id}
                  className={cn(
                    'rounded-lg border p-2 text-[11px]',
                    item.status === 'converted'
                      ? 'border-emerald-500/40 bg-emerald-500/[0.07]'
                      : 'border-sky-500/20 bg-slate-900/80',
                  )}
                >
                  <span
                    className={cn(
                      'inline-block rounded px-1.5 py-0.5 text-[9.5px] font-medium',
                      item.status === 'converted' ? 'bg-emerald-500/20 text-emerald-300' : 'bg-sky-500/15 text-sky-300',
                    )}
                  >
                    {item.status === 'converted' ? '已自动入队' : '待自动领'}
                  </span>
                  <p className="mt-1 truncate font-semibold text-slate-100">{item.name}</p>
                  <p className="mt-0.5 flex items-center justify-between text-[10px] text-slate-400">
                    <span className="truncate">{item.country || item.industry || '潜在买家'}</span>
                    <span className="shrink-0 font-semibold text-sky-300">{item.score}分</span>
                  </p>
                </div>
              ))}
            </div>
          ) : (
            <p className="py-5 text-center text-[11px] text-slate-500">
              线索池暂无达到 {telemetry?.config.autoPullMinScore ?? 60} 分的新线索，导入或抓取后将自动领入
            </p>
          )}
        </div>

        {/* Center: 4-Stage Glowing Hexagonal Funnel */}
        <div className="flex flex-col justify-between rounded-xl border border-slate-800/90 bg-slate-950/75 p-3">
          <div className="mb-2 flex items-center justify-between text-[11.5px]">
            <span className="font-semibold text-slate-100">🧬 全链路自动开发流水线</span>
            <span className="text-[10.5px] text-amber-300">
              {running ? (telemetry?.currentActivity.windowOpen ? '● 买家发信时段已打开' : '○ 等待买家上班时段') : '已暂停'}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {([
              {
                idx: 1,
                key: 'scout' as NodeKey,
                num: '01',
                val: p?.poolReady ?? 0,
                title: '线索池可领',
                desc: `今日已自动领 ${telemetry?.prospectPool.pulledTodayCount ?? 0}`,
                grad: 'from-sky-600 to-cyan-400',
              },
              {
                idx: 2,
                key: 'drafter' as NodeKey,
                num: '02',
                val: p?.activeCount ?? 0,
                title: '活跃队列 / 起草',
                desc: `就绪 ${p?.readyToSend ?? 0} · 起草中 ${p?.drafting ?? 0}`,
                grad: 'from-violet-600 to-fuchsia-400',
              },
              {
                idx: 3,
                key: 'scheduler' as NodeKey,
                num: '03',
                val: p?.sentToday ?? 0,
                title: '今日时区直发',
                desc: `配额 ${p?.sentToday ?? 0} / ${p?.dailyLimit ?? 20}`,
                grad: 'from-amber-600 to-yellow-400',
              },
              {
                idx: 4,
                key: 'sentinel' as NodeKey,
                num: '04',
                val: p?.replied7d ?? 0,
                title: '7 天捕获回信',
                desc: `打开 ${p?.opened7d ?? 0} · 已停表转人工`,
                grad: 'from-emerald-600 to-teal-300',
              },
            ]).map((step) => (
              <button
                key={step.num}
                type="button"
                onClick={() => setSelectedNode(step.key)}
                className={cn(
                  'rounded-xl border px-2 py-2.5 text-center transition-all hover:-translate-y-0.5',
                  activeStageIndex === step.idx
                    ? 'border-amber-400/60 bg-amber-500/[0.09] shadow-[0_0_20px_rgba(245,158,11,0.16)]'
                    : 'border-slate-800 bg-slate-900/75 hover:border-sky-500/40',
                )}
              >
                <p className="text-[9.5px] font-semibold tracking-widest text-slate-500">{step.num}</p>
                <div
                  className={cn(
                    'mx-auto my-1.5 flex h-11 w-10 items-center justify-center bg-gradient-to-br text-sm font-extrabold tabular-nums text-white shadow-lg',
                    step.grad,
                  )}
                  style={{ clipPath: 'polygon(50% 0%, 100% 25%, 100% 75%, 50% 100%, 0% 75%, 0% 25%)' }}
                >
                  {step.val}
                </div>
                <p className="text-[11.5px] font-semibold text-slate-100">{step.title}</p>
                <p className="mt-0.5 truncate text-[10px] text-slate-400">{step.desc}</p>
              </button>
            ))}
          </div>

          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-sky-500/20 bg-slate-900/90 px-3 py-1.5 text-[11px]">
            <span className="flex min-w-0 items-center gap-1.5 text-sky-200">
              <Activity className={cn('h-3.5 w-3.5 shrink-0', running && 'animate-pulse text-emerald-400')} aria-hidden />
              <span className="truncate">{telemetry?.currentActivity.summary || '正在同步活系统实时状态…'}</span>
            </span>
            <span className="shrink-0 text-[10.5px] text-slate-400">
              4 红线守卫 · 仅拦回复/退订/无邮箱/人工拒发
            </span>
          </div>
        </div>

        {/* Right: Recent Wins & Outcomes */}
        <div className="rounded-xl border border-slate-800/90 bg-slate-950/75 p-3">
          <div className="mb-2 flex items-center justify-between text-[11.5px]">
            <span className="font-semibold text-emerald-200">🏆 最新触达与回信成果</span>
            <span className="text-[10.5px] text-slate-400">近 7 天</span>
          </div>
          {telemetry?.recentOutcomes.length ? (
            <div className="space-y-1.5">
              {telemetry.recentOutcomes.slice(0, 3).map((item) => (
                <div key={item.id} className="flex items-center justify-between gap-2 rounded-lg border border-slate-800/90 bg-slate-900/80 px-2.5 py-1.5 text-[11px]">
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-slate-100">{item.company || item.customerName}</p>
                    <p className="truncate text-[10px] text-slate-400">{item.detail}</p>
                  </div>
                  <span
                    className={cn(
                      'shrink-0 rounded-full border px-2 py-0.5 text-[9.5px] font-semibold',
                      item.kind === 'replied'
                        ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                        : item.kind === 'opened'
                          ? 'border-purple-500/40 bg-purple-500/15 text-purple-300'
                          : 'border-sky-500/40 bg-sky-500/15 text-sky-300',
                    )}
                  >
                    {item.kind === 'replied' ? '已回复' : item.kind === 'opened' ? '已打开' : '已送达'}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <p className="py-5 text-center text-[11px] text-slate-500">暂无近期送达或回信事件</p>
          )}
        </div>
      </div>

      {/* LOWER MAIN STAGE: NEURAL FIBER MATRIX */}
      <div className="px-3.5 pb-3.5 pt-2.5">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[10.5px] text-slate-400">
          <span className="font-semibold tracking-wider text-emerald-400">
            ● 12 NEURAL NODES · 12 FIBER CHANNELS · {running ? 'AUTOPILOT ACTIVE' : 'STANDBY MODE'}
          </span>
          <span>点击任意神经节点查看真实运行指标</span>
        </div>

        <div
          className="relative overflow-x-auto rounded-xl border border-sky-500/20 bg-[#050810]"
          style={{
            backgroundImage:
              'radial-gradient(circle at 50% 45%, rgba(56,189,248,0.08), transparent 55%), radial-gradient(circle at 25% 75%, rgba(168,85,247,0.08), transparent 45%), linear-gradient(rgba(148,163,184,0.035) 1px, transparent 1px), linear-gradient(90deg, rgba(148,163,184,0.035) 1px, transparent 1px)',
            backgroundSize: 'auto, auto, 28px 28px, 28px 28px',
          }}
        >
          <div className="relative h-[435px] min-w-[980px]">
            {/* Legend Pills */}
            <div className="absolute left-3.5 top-2.5 z-10 flex items-center gap-1.5 text-[10px] font-semibold">
              <span className="rounded border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 text-emerald-300">L1 全自动执行</span>
              <span className="rounded border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-amber-300">L2 人工随时接管</span>
              <span className="rounded border border-rose-500/40 bg-rose-500/15 px-2 py-0.5 text-rose-300">L3 仅 4 条真红线拦截</span>
            </div>

            {/* Animated SVG Fiber Cables */}
            <svg className="pointer-events-none absolute inset-0 h-full w-full" viewBox="0 0 1200 435" preserveAspectRatio="none" aria-hidden>
              {[
                { d: 'M 190 92 C 250 92, 260 112, 315 112', c: '#38bdf8', spd: 'fast' },
                { d: 'M 190 198 C 248 198, 262 135, 315 135', c: '#a855f7', spd: '' },
                { d: 'M 190 300 C 310 300, 460 165, 525 145', c: '#10b981', spd: 'slow' },
                { d: 'M 495 122 C 510 122, 512 122, 525 122', c: '#38bdf8', spd: 'fast' },
                { d: 'M 705 122 C 720 122, 725 122, 740 122', c: '#f59e0b', spd: 'fast' },
                { d: 'M 405 188 C 405 225, 405 235, 405 258', c: '#10b981', spd: '' },
                { d: 'M 615 188 C 615 225, 615 235, 615 258', c: '#f43f5e', spd: 'slow' },
                { d: 'M 830 188 C 830 225, 830 235, 830 258', c: '#38bdf8', spd: '' },
                { d: 'M 920 112 C 965 112, 975 92, 1015 92', c: '#f59e0b', spd: 'fast' },
                { d: 'M 920 295 C 965 295, 975 198, 1015 198', c: '#10b981', spd: 'fast' },
                { d: 'M 920 320 C 965 320, 975 300, 1015 300', c: '#38bdf8', spd: '' },
                { d: 'M 740 315 C 680 315, 560 315, 495 315', c: '#10b981', spd: 'slow' },
              ].map((line, i) => (
                <React.Fragment key={i}>
                  <path d={line.d} fill="none" stroke={line.c} strokeWidth={1.5} opacity={0.26} />
                  <path
                    d={line.d}
                    stroke={line.c}
                    style={{ filter: running ? `drop-shadow(0 0 6px ${line.c})` : 'none' }}
                    className={cn('gcrm-fiber-glow', line.spd, !running && 'paused')}
                  />
                </React.Fragment>
              ))}
            </svg>

            {/* LEFT 3 INPUT NODES */}
            <NeuralNodeCard
              style={{ left: '2%', top: '48px', width: '14%' }}
              tone="cyan"
              active={selectedNode === 'pool'}
              title="🧲 线索池"
              tag="AUTO"
              bars={[
                { label: '可领', pct: poolPct, val: String(p?.poolReady ?? 0), color: '#38bdf8' },
                { label: '今日', pct: Math.min(100, (telemetry?.prospectPool.pulledTodayCount ?? 0) * 10), val: `+${telemetry?.prospectPool.pulledTodayCount ?? 0}`, color: '#10b981' },
              ]}
              onClick={() => setSelectedNode('pool')}
            />
            <NeuralNodeCard
              style={{ left: '2%', top: '154px', width: '14%' }}
              tone="purple"
              active={selectedNode === 'intel'}
              title="🌐 官网背调"
              tag="INTEL"
              bars={[
                { label: '时区', pct: 100, val: telemetry?.config.useBuyerTimezone ? '精准' : '默认', color: '#a855f7' },
                { label: '模式', pct: 100, val: telemetry?.config.rolloutMode ?? 'active', color: '#38bdf8' },
              ]}
              onClick={() => setSelectedNode('intel')}
            />
            <NeuralNodeCard
              style={{ left: '2%', top: '260px', width: '14%' }}
              tone="emerald"
              active={selectedNode === 'kb'}
              title="📚 知识卖点"
              tag="KB"
              bars={[
                { label: '口径', pct: 100, val: '就绪', color: '#10b981' },
                { label: '底价', pct: 100, val: '隔离', color: '#f59e0b' },
              ]}
              onClick={() => setSelectedNode('kb')}
            />

            {/* CENTER TOP 3 ENGINE NODES */}
            <NeuralNodeCard
              style={{ left: '26%', top: '62px', width: '15.5%' }}
              tone="cyan"
              active={selectedNode === 'scout'}
              title="⚡ Scout 领客"
              tag={autoPull ? 'AUTO' : 'OFF'}
              bars={[
                { label: '最低分', pct: telemetry?.config.autoPullMinScore ?? 60, val: `${telemetry?.config.autoPullMinScore ?? 60}分`, color: '#38bdf8' },
                { label: '活跃客', pct: Math.min(100, (p?.activeCount ?? 0) * 3), val: String(p?.activeCount ?? 0), color: '#10b981' },
              ]}
              footer={autoPull ? '● 自动从线索池补客' : '○ 手动加队列模式'}
              onClick={() => setSelectedNode('scout')}
            />
            <NeuralNodeCard
              style={{ left: '43.8%', top: '62px', width: '15.5%' }}
              tone="purple"
              active={selectedNode === 'drafter'}
              title="✍️ Drafter 起草"
              tag="AI"
              bars={[
                { label: '就绪', pct: draftPct, val: String(p?.readyToSend ?? 0), color: '#a855f7' },
                { label: '起草中', pct: Math.min(100, (p?.drafting ?? 0) * 25), val: String(p?.drafting ?? 0), color: '#38bdf8' },
              ]}
              footer="● 改后/放行即直通"
              onClick={() => setSelectedNode('drafter')}
            />
            <NeuralNodeCard
              style={{ left: '61.5%', top: '62px', width: '15.5%' }}
              tone="amber"
              active={selectedNode === 'scheduler'}
              title="⏱️ Scheduler 发信"
              tag="PACING"
              bars={[
                { label: '今日', pct: sentPct, val: `${p?.sentToday ?? 0}/${p?.dailyLimit ?? 20}`, color: '#f59e0b' },
                { label: '近7天', pct: Math.min(100, (p?.sent7d ?? 0) * 5), val: String(p?.sent7d ?? 0), color: '#38bdf8' },
              ]}
              footer={`${telemetry?.config.windowStart ?? '09:30'}–${telemetry?.config.windowEnd ?? '17:30'}`}
              onClick={() => setSelectedNode('scheduler')}
            />

            {/* CENTER BOTTOM 3 COORDINATION & SAFETY NODES */}
            <NeuralNodeCard
              style={{ left: '26%', top: '245px', width: '15.5%' }}
              tone="emerald"
              active={selectedNode === 'daily'}
              title="🎯 今日 15 客"
              tag="HUMAN"
              bars={[
                { label: '打开客', pct: Math.min(100, (p?.opened7d ?? 0) * 15), val: String(p?.opened7d ?? 0), color: '#10b981' },
                { label: '协同', pct: 100, val: '防撞车', color: '#38bdf8' },
              ]}
              footer="● 社媒破冰打卡"
              onClick={() => setSelectedNode('daily')}
            />
            <NeuralNodeCard
              style={{ left: '43.8%', top: '245px', width: '15.5%' }}
              tone="rose"
              active={selectedNode === 'guard'}
              title="🛡️ 4 红线护栏"
              tag="L3 SAFE"
              bars={[
                { label: '已暂停', pct: Math.min(100, (p?.pausedCount ?? 0) * 12), val: String(p?.pausedCount ?? 0), color: '#f59e0b' },
                { label: '已停发', pct: Math.min(100, (p?.blockedCount ?? 0) * 12), val: String(p?.blockedCount ?? 0), color: '#f43f5e' },
              ]}
              footer="● 仅拦 4 条真红线"
              onClick={() => setSelectedNode('guard')}
            />
            <NeuralNodeCard
              style={{ left: '61.5%', top: '245px', width: '15.5%' }}
              tone="cyan"
              active={selectedNode === 'sentinel'}
              title="📡 Sentinel 哨兵"
              tag="15s"
              bars={[
                { label: '7天回信', pct: Math.min(100, (p?.replied7d ?? 0) * 20), val: String(p?.replied7d ?? 0), color: '#10b981' },
                { label: '已完成', pct: Math.min(100, (p?.completedCount ?? 0) * 10), val: String(p?.completedCount ?? 0), color: '#38bdf8' },
              ]}
              footer="● 回信毫秒级停表"
              onClick={() => setSelectedNode('sentinel')}
            />

            {/* RIGHT 3 OUTPUT NODES */}
            <NeuralNodeCard
              style={{ right: '2%', top: '48px', width: '13.5%' }}
              tone="amber"
              active={selectedNode === 'smtp'}
              title="📮 邮箱直发"
              tag="SMTP"
              bars={[
                { label: '7天发', pct: Math.min(100, (p?.sent7d ?? 0) * 5), val: String(p?.sent7d ?? 0), color: '#f59e0b' },
              ]}
              onClick={() => setSelectedNode('smtp')}
            />
            <NeuralNodeCard
              style={{ right: '2%', top: '154px', width: '13.5%' }}
              tone="emerald"
              active={selectedNode === 'mail'}
              title="💬 邮件双语"
              tag="0-TOKEN"
              bars={[
                { label: '回信', pct: Math.min(100, (p?.replied7d ?? 0) * 20), val: String(p?.replied7d ?? 0), color: '#10b981' },
              ]}
              onClick={() => setSelectedNode('mail')}
            />
            <NeuralNodeCard
              style={{ right: '2%', top: '260px', width: '13.5%' }}
              tone="cyan"
              active={selectedNode === 'followup'}
              title="📋 跟进归档"
              tag="SYNC"
              bars={[
                { label: '档案', pct: 100, val: '实时', color: '#38bdf8' },
              ]}
              onClick={() => setSelectedNode('followup')}
            />

            {/* Bottom-Left Floating LIVE SIGNAL STREAM */}
            <div className="absolute bottom-2.5 left-3.5 z-10 w-[340px] rounded-lg border border-sky-500/25 bg-[#060a14]/95 px-2.5 py-2 text-[10.5px] backdrop-blur">
              <div className="mb-1 flex items-center justify-between text-[9.5px] font-bold tracking-wider text-emerald-400">
                <span>● LIVE SIGNAL STREAM</span>
                <span>{telemetry?.signals.length ?? 0} EVENTS</span>
              </div>
              {telemetry?.signals.length ? (
                <div className="space-y-1">
                  {telemetry.signals.slice(0, 3).map((sig) => (
                    <div key={sig.id} className="flex items-center gap-1.5 truncate text-slate-300">
                      <span
                        className="h-1.5 w-1.5 shrink-0 rounded-full"
                        style={{ backgroundColor: SIG_COLOR_HEX[sig.color] }}
                      />
                      <strong className="shrink-0 text-[10px] text-slate-100">{sig.agent}</strong>
                      <span className="truncate text-slate-300">· {sig.message}</span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-slate-500">等待下一轮自动化信号脉冲…</p>
              )}
            </div>

            {/* Bottom-Right Selected Node Inspector */}
            <div className="absolute bottom-2.5 right-3.5 z-10 w-[350px] rounded-lg border border-purple-500/40 bg-[#0b1222]/95 px-3 py-2 text-[11px] shadow-xl backdrop-blur">
              <p className="font-semibold text-slate-100">{activeNodeInfo.title}</p>
              <p className="mt-0.5 leading-4 text-slate-300">{activeNodeInfo.desc}</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function NeuralNodeCard({
  style,
  tone,
  active,
  title,
  tag,
  bars,
  footer,
  onClick,
}: {
  style: React.CSSProperties;
  tone: 'cyan' | 'purple' | 'amber' | 'emerald' | 'rose';
  active: boolean;
  title: string;
  tag: string;
  bars: { label: string; pct: number; val: string; color: string }[];
  footer?: string;
  onClick: () => void;
}) {
  const toneCls = {
    cyan: 'border-sky-500/45 shadow-[0_0_20px_rgba(56,189,248,0.14)]',
    purple: 'border-purple-500/50 shadow-[0_0_22px_rgba(168,85,247,0.16)]',
    amber: 'border-amber-500/50 shadow-[0_0_22px_rgba(245,158,11,0.15)]',
    emerald: 'border-emerald-500/45 shadow-[0_0_20px_rgba(16,185,129,0.14)]',
    rose: 'border-rose-500/45 shadow-[0_0_20px_rgba(244,63,94,0.14)]',
  }[tone];

  return (
    <button
      type="button"
      style={style}
      onClick={onClick}
      className={cn(
        'absolute z-10 rounded-xl border bg-[#0b1220]/95 p-2.5 text-left transition-all hover:-translate-y-0.5',
        toneCls,
        active && 'ring-2 ring-white/45',
      )}
    >
      <div className="mb-1.5 flex items-center justify-between gap-1">
        <span className="truncate text-[11px] font-bold text-slate-100">{title}</span>
        <span className="shrink-0 rounded bg-slate-800/90 px-1.5 py-0.5 text-[9px] font-semibold text-slate-300">
          {tag}
        </span>
      </div>
      <div className="space-y-1">
        {bars.map((b) => (
          <div key={b.label} className="flex items-center gap-1.5 text-[10px]">
            <span className="w-8 shrink-0 text-slate-400">{b.label}</span>
            <div className="h-1 flex-1 overflow-hidden rounded-full bg-slate-800">
              <div className="h-full rounded-full" style={{ width: `${Math.max(6, Math.min(100, b.pct))}%`, backgroundColor: b.color }} />
            </div>
            <span className="shrink-0 font-semibold tabular-nums text-slate-200">{b.val}</span>
          </div>
        ))}
      </div>
      {footer ? (
        <p className="mt-1.5 truncate border-t border-slate-800/90 pt-1 text-[9.5px] font-medium text-slate-300">
          {footer}
        </p>
      ) : null}
    </button>
  );
}
