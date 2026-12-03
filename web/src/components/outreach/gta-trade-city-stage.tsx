import * as React from 'react';
import {
  Activity,
  Crosshair,
  HeartPulse,
  MailCheck,
  Pause,
  Play,
  RefreshCw,
  Settings2,
  ShieldAlert,
  Sparkles,
  Star,
  UserPlus,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import type { OutreachLiveTelemetry } from '@/types/models';

export type GtaSceneId = 'scout' | 'drafter' | 'guard' | 'sentinel';

export interface GtaTradeCityStageProps {
  telemetry: OutreachLiveTelemetry | null;
  loading?: boolean;
  pulling?: boolean;
  togglingAutoPull?: boolean;
  mailboxEmail?: string;
  mailboxReady?: boolean;
  mailboxWarmupText?: string;
  actionNeededCount?: number;
  eligibleCount?: number;
  skinSwitcher: React.ReactNode;
  onPullProspects: () => void;
  onToggleAutoPull: (next: boolean) => void;
  onForceResumePaused: () => void;
  onToggleRunning: () => void;
  onOpenSettings: () => void;
  onSelectQueueFilter?: (filter: 'all' | 'action_needed' | 'paused') => void;
  onRefresh: () => void;
}

interface SceneSpec {
  id: GtaSceneId;
  roleName: string;
  shortTag: string;
  location: string;
  missionCode: string;
  imageUrl: string;
  accent: string;
  badgeColor: string;
  filter?: 'all' | 'action_needed' | 'paused';
}

const SCENES: SceneSpec[] = [
  {
    id: 'scout',
    roleName: '扫客哥',
    shortTag: 'SCOUT',
    location: '海港外贸城 · 满桌电话领客室',
    missionCode: 'MISSION 01 · 自动扫楼领客',
    imageUrl: '/assets/gta-trade/scout-callcenter.jpg',
    accent: '#38bdf8',
    badgeColor: 'bg-sky-500/90 text-white',
    filter: 'all',
  },
  {
    id: 'drafter',
    roleName: '写信哥',
    shortTag: 'DRAFTER',
    location: '海景写字楼 28F · AI 写信与时区发信台',
    missionCode: 'MISSION 02 · 手搓英文开发信 · 错峰直发',
    imageUrl: '/assets/gta-trade/drafter-office.jpg',
    accent: '#a78bfa',
    badgeColor: 'bg-violet-500/90 text-white',
    filter: 'all',
  },
  {
    id: 'guard',
    roleName: '抢救哥',
    shortTag: 'GUARD',
    location: '红线抢救室 · 失联与暂停客户 ICU',
    missionCode: 'MISSION 03 · 听诊器抢救暂停客',
    imageUrl: '/assets/gta-trade/guard-rescue.jpg',
    accent: '#fb7185',
    badgeColor: 'bg-rose-500/90 text-white',
    filter: 'action_needed',
  },
  {
    id: 'sentinel',
    roleName: '码头港',
    shortTag: 'SENTINEL',
    location: '黄金集装箱码头 · 回信成单港区',
    missionCode: 'MISSION 04 · 捕获回信冲大货',
    imageUrl: '/assets/gta-trade/sentinel-port.jpg',
    accent: '#34d399',
    badgeColor: 'bg-emerald-500/90 text-zinc-950',
    filter: 'all',
  },
];

function playSubtleChime(kind: 'switch' | 'mission') {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const notes = kind === 'mission' ? [523.25, 659.25, 783.99, 1046.5] : [330, 440];
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = kind === 'mission' ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.085);
      gain.gain.setValueAtTime(0.001, now + idx * 0.085);
      gain.gain.exponentialRampToValueAtTime(0.06, now + idx * 0.085 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.085 + (kind === 'mission' ? 0.34 : 0.14));
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.085);
      osc.stop(now + idx * 0.085 + (kind === 'mission' ? 0.38 : 0.18));
    });
    window.setTimeout(() => {
      void ctx.close();
    }, 900);
  } catch {
    // Ignore browser autoplay restrictions
  }
}

export function GtaTradeCityStage({
  telemetry,
  loading,
  pulling,
  togglingAutoPull,
  mailboxEmail,
  mailboxReady,
  mailboxWarmupText,
  actionNeededCount = 0,
  eligibleCount = 0,
  skinSwitcher,
  onPullProspects,
  onToggleAutoPull,
  onForceResumePaused,
  onToggleRunning,
  onOpenSettings,
  onSelectQueueFilter,
  onRefresh,
}: GtaTradeCityStageProps) {
  const pipe = telemetry?.pipeline;
  const pool = telemetry?.prospectPool;
  const signals = telemetry?.signals ?? [];
  const enabled = telemetry?.config.enabled ?? false;
  const autoPull = telemetry?.config.autoPullFromProspects ?? true;
  const minScore = telemetry?.config.autoPullMinScore ?? 60;
  const pausedCount = pipe?.pausedCount ?? 0;
  const totalNeedsAttention = Math.max(pausedCount, actionNeededCount);
  const poolReadyCount = (pool?.availableCount ?? 0) + eligibleCount;
  const replied7d = pipe?.replied7d ?? 0;
  const sentToday = pipe?.sentToday ?? 0;
  const dailyLimit = pipe?.dailyLimit ?? 15;
  const readyDrafts = pipe?.readyToSend ?? 0;
  const draftingCount = pipe?.drafting ?? 0;

  // Smart default scene based on real pipeline state
  const recommendedScene: GtaSceneId = React.useMemo(() => {
    if (replied7d > 0) return 'sentinel';
    if (totalNeedsAttention > 0) return 'guard';
    if (draftingCount > 0 || readyDrafts > 0 || sentToday > 0) return 'drafter';
    return 'scout';
  }, [replied7d, totalNeedsAttention, draftingCount, readyDrafts, sentToday]);

  const [activeSceneId, setActiveSceneId] = React.useState<GtaSceneId>(recommendedScene);
  const [userPinnedScene, setUserPinnedScene] = React.useState(false);
  const [switchingFlash, setSwitchingFlash] = React.useState(false);
  const [soundOn, setSoundOn] = React.useState(false);
  const [bannerText, setBannerText] = React.useState<{ title: string; sub: string } | null>(null);
  const [subtitleIdx, setSubtitleIdx] = React.useState(0);

  React.useEffect(() => {
    if (!userPinnedScene) {
      setActiveSceneId(recommendedScene);
    }
  }, [recommendedScene, userPinnedScene]);

  // Cycle subtitle narration every 5.5s so the virtual world feels continuously alive
  React.useEffect(() => {
    const timer = window.setInterval(() => {
      setSubtitleIdx((i) => i + 1);
    }, 5500);
    return () => window.clearInterval(timer);
  }, []);

  const triggerBanner = React.useCallback((title: string, sub: string) => {
    setBannerText({ title, sub });
    if (soundOn) playSubtleChime('mission');
    window.setTimeout(() => {
      setBannerText((cur) => (cur?.title === title ? null : cur));
    }, 3400);
  }, [soundOn]);

  const switchScene = (nextId: GtaSceneId, alsoFilterQueue = false) => {
    setUserPinnedScene(true);
    if (nextId !== activeSceneId) {
      setSwitchingFlash(true);
      if (soundOn) playSubtleChime('switch');
      window.setTimeout(() => {
        setActiveSceneId(nextId);
      }, 110);
      window.setTimeout(() => {
        setSwitchingFlash(false);
      }, 420);
    }
    if (alsoFilterQueue && onSelectQueueFilter) {
      const target = SCENES.find((s) => s.id === nextId);
      if (target?.filter) onSelectQueueFilter(target.filter);
    }
  };

  const scene = SCENES.find((s) => s.id === activeSceneId) ?? SCENES[0];

  // Calculate GTA 5-Star Heat Level from live CRM momentum
  const heatStars = React.useMemo(() => {
    let stars = 1;
    if (enabled) stars += 1;
    if (sentToday > 0 || readyDrafts > 0) stars += 1;
    if ((pipe?.opened7d ?? 0) > 0 || sentToday >= 5) stars += 1;
    if (replied7d > 0) stars += 1;
    return Math.min(5, stars);
  }, [enabled, sentToday, readyDrafts, pipe?.opened7d, replied7d]);

  // Scene-grounded hilarious yet 100% factual live subtitles
  const subtitlePool = React.useMemo(() => {
    const list: string[] = [];
    if (activeSceneId === 'scout') {
      list.push(
        poolReadyCount > 0
          ? `【扫客哥】线索池和客户库里还有 ${poolReadyCount} 位达标买家，两手抓电话正在给你疯狂扒客户！`
          : `【扫客哥】线索池暂时清仓了！只要 ≥${minScore} 分新线索一进池，我秒给你按进第 1 封工位！`,
      );
      list.push(`【扫客哥】自动领客模式当前为「${autoPull ? '全自动巡航' : '手动补位'}」，今日已自动领入 ${pool?.pulledTodayCount ?? 0} 位。`);
    } else if (activeSceneId === 'drafter') {
      list.push(
        `【写信哥】别催别催！海景工位已经手搓好 ${readyDrafts} 封英文开发信（起草中 ${draftingCount} 封），今日已错峰直发 ${sentToday}/${dailyLimit} 封！`,
      );
      list.push(
        telemetry?.currentActivity.summary || `【写信哥】正按买方工作日窗口 ${telemetry?.config.windowStart ?? '09:30'}–${telemetry?.config.windowEnd ?? '17:30'} 精准投递，绝不群发垃圾模板！`,
      );
    } else if (activeSceneId === 'guard') {
      list.push(
        totalNeedsAttention > 0
          ? `【抢救哥】警报拉响！${totalNeedsAttention} 位客户在抢救室卡住了！快点上方「一键心肺复苏」或下方队列「直接放行」把他们救活！`
          : '【抢救哥】抢救室今天一片祥和，0 位客户卡壳！4 条真红线护栏稳稳守住底线。',
      );
      list.push('【抢救哥】已经把那些吹毛求疵的字数和知识过期拦截拆了，现在只拦回复、退订、缺邮箱和占位符！');
    } else {
      list.push(
        replied7d > 0
          ? `【码头哥】漂亮！！近 7 天已经捕获 ${replied7d} 封真实买家回信，自动停发并送进双语邮件中心，准备出大货！`
          : `【码头哥】集装箱码头已就位！近 7 天已送达 ${pipe?.sent7d ?? 0} 封、打开 ${pipe?.opened7d ?? 0} 封，只要客户一回信我立刻吹哨停表！`,
      );
    }
    if (signals[0]) {
      list.push(`【实时电台 · ${signals[0].agent}】${signals[0].message}`);
    }
    return list;
  }, [activeSceneId, poolReadyCount, minScore, autoPull, pool?.pulledTodayCount, readyDrafts, draftingCount, sentToday, dailyLimit, telemetry?.config.windowStart, telemetry?.config.windowEnd, telemetry?.currentActivity.summary, totalNeedsAttention, replied7d, pipe?.sent7d, pipe?.opened7d, signals]);

  const currentSubtitle = subtitlePool[subtitleIdx % subtitlePool.length];

  const roleBadges: Record<GtaSceneId, number> = {
    scout: poolReadyCount,
    drafter: readyDrafts + draftingCount,
    guard: totalNeedsAttention,
    sentinel: replied7d,
  };

  return (
    <section
      aria-label="自动开发 GTA 外贸城实景剧场"
      className="relative overflow-hidden rounded-2xl border border-[#2a2520] bg-[#0b0d13] text-white shadow-[0_24px_60px_-20px_rgba(15,12,8,0.65)]"
    >
      <style>{`
        @keyframes gtaKenBurns {
          0% { transform: scale(1.02) translate3d(0px, 0px, 0px); }
          50% { transform: scale(1.075) translate3d(-1.2%, -0.8%, 0px); }
          100% { transform: scale(1.02) translate3d(0px, 0px, 0px); }
        }
        @keyframes gtaRadarSweep {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }
        @keyframes gtaMissionPop {
          0% { opacity: 0; transform: scale(1.35) translateY(8px); }
          14% { opacity: 1; transform: scale(1) translateY(0px); }
          82% { opacity: 1; transform: scale(1) translateY(0px); }
          100% { opacity: 0; transform: scale(0.96) translateY(-6px); }
        }
        .gta-kenburns { animation: gtaKenBurns 18s ease-in-out infinite; }
        .gta-radar-sweep { animation: gtaRadarSweep 3.2s linear infinite; }
        .gta-mission-pop { animation: gtaMissionPop 3.4s cubic-bezier(0.22, 1, 0.36, 1) forwards; }
        .gta-subtitle-shadow {
          text-shadow: 0 2px 3px rgba(0,0,0,0.98), 0 0 12px rgba(0,0,0,0.95), 1px 1px 0 #000, -1px -1px 0 #000;
        }
        .gta-hud-shadow {
          text-shadow: 0 2px 6px rgba(0,0,0,0.92), 1px 1px 0 rgba(0,0,0,0.85);
        }
      `}</style>

      {/* ==================== 1. UNIFIED TOP COMMAND BAR ==================== */}
      <div className="relative z-20 flex flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-[#10131d]/92 px-4 py-2.5 backdrop-blur-md">
        <div className="flex min-w-0 flex-wrap items-center gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-amber-400 via-orange-500 to-rose-500 font-black text-zinc-950 shadow-md">
            VI
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-sm font-bold tracking-tight text-white">
                自动开发 · GTA 外贸城实景剧场
              </h1>
              <span
                className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10.5px] font-semibold ${
                  enabled
                    ? 'border-emerald-400/50 bg-emerald-500/20 text-emerald-300'
                    : 'border-amber-400/45 bg-amber-500/20 text-amber-200'
                }`}
              >
                <span className={`h-1.5 w-1.5 rounded-full ${enabled ? 'animate-ping bg-emerald-400' : 'bg-amber-300'}`} />
                {enabled ? 'ON AIR · 自动运转' : '待命 · 随时开拍'}
              </span>
              <span
                className={`hidden items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] sm:inline-flex ${
                  mailboxReady
                    ? 'border-sky-400/35 bg-sky-500/15 text-sky-200'
                    : 'border-rose-400/40 bg-rose-500/20 text-rose-200'
                }`}
              >
                <MailCheck className="h-3 w-3" />
                <span className="max-w-[150px] truncate">{mailboxEmail || '未配置发件邮箱'}</span>
              </span>
              {mailboxWarmupText ? (
                <span className="hidden rounded-full border border-white/15 bg-white/5 px-2 py-0.5 text-[10px] text-slate-300 xl:inline-flex">
                  {mailboxWarmupText}
                </span>
              ) : null}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {/* Auto-pull Toggle */}
          <button
            type="button"
            disabled={togglingAutoPull}
            onClick={() => onToggleAutoPull(!autoPull)}
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11.5px] font-medium transition-all ${
              autoPull
                ? 'border-cyan-400/45 bg-cyan-500/20 text-cyan-200 hover:bg-cyan-500/30'
                : 'border-white/15 bg-white/5 text-slate-400 hover:text-white'
            }`}
          >
            <Zap className="h-3.5 w-3.5" />
            自动领客：{autoPull ? '开' : '关'}
          </button>

          {/* Pull Prospects Now + Mission Banner */}
          <button
            type="button"
            disabled={pulling}
            onClick={() => {
              switchScene('scout');
              triggerBanner('SCOUT DEPLOYED!', '扫客哥已冲进线索池拉新客');
              onPullProspects();
            }}
            className="inline-flex items-center gap-1 rounded-lg border border-violet-400/40 bg-violet-500/20 px-2.5 py-1.5 text-[11.5px] font-medium text-violet-200 transition-all hover:bg-violet-500/30 disabled:opacity-50"
          >
            <UserPlus className="h-3.5 w-3.5" />
            {pulling ? '领客中…' : '立即补位'}
          </button>

          {/* One-Click CPR Rescue Paused */}
          {pausedCount > 0 ? (
            <button
              type="button"
              onClick={() => {
                switchScene('guard', true);
                triggerBanner('CPR RESCUE!', `正在抢救 ${pausedCount} 位暂停客户`);
                onForceResumePaused();
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-rose-400/50 bg-rose-500/25 px-2.5 py-1.5 text-[11.5px] font-semibold text-rose-100 transition-all hover:bg-rose-500/35"
            >
              <HeartPulse className="h-3.5 w-3.5 animate-pulse" />
              一键抢救 ({pausedCount})
            </button>
          ) : null}

          {/* Settings Drawer */}
          <button
            type="button"
            onClick={onOpenSettings}
            className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-white/5 px-2.5 py-1.5 text-[11.5px] font-medium text-slate-200 transition-all hover:bg-white/15"
          >
            <Settings2 className="h-3.5 w-3.5" />
            设置
          </button>

          {/* Subtle Sound Effect Toggle */}
          <button
            type="button"
            onClick={() => setSoundOn((v) => !v)}
            title={soundOn ? '关闭切镜音效' : '开启切镜/成单提示音效'}
            className={`inline-flex h-8 w-8 items-center justify-center rounded-lg border transition-all ${
              soundOn
                ? 'border-amber-400/50 bg-amber-500/20 text-amber-200'
                : 'border-white/15 bg-white/5 text-slate-400 hover:text-white'
            }`}
          >
            {soundOn ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
          </button>

          {/* 3-Skin Switcher */}
          {skinSwitcher}

          {/* Refresh */}
          <button
            type="button"
            onClick={onRefresh}
            title="刷新实时数据"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-white/15 bg-white/5 text-slate-300 hover:bg-white/15 hover:text-white"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>

          {/* Start / Pause */}
          <button
            type="button"
            onClick={() => {
              if (!enabled) {
                triggerBanner('MISSION STARTED!', '外贸自动开发小队全员开工');
              }
              onToggleRunning();
            }}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-bold text-white shadow-md transition-all ${
              enabled
                ? 'bg-gradient-to-r from-amber-500 to-orange-600 hover:brightness-110'
                : 'bg-gradient-to-r from-emerald-500 via-teal-500 to-cyan-500 hover:brightness-110'
            }`}
          >
            {enabled ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
            {enabled ? '暂停自动开发' : '启动活系统'}
          </button>
        </div>
      </div>

      {/* ==================== 2. CINEMATIC 16:9 VIRTUAL WORLD VIEWPORT ==================== */}
      <div className="relative h-[430px] w-full overflow-hidden bg-[#090b10] sm:h-[480px] lg:h-[520px]">
        {/* Living Ken-Burns Camera Background Scene */}
        <img
          key={scene.id}
          src={scene.imageUrl}
          alt={scene.location}
          className={`gta-kenburns absolute inset-0 h-full w-full object-cover object-center transition-all duration-300 ${
            switchingFlash ? 'scale-115 blur-[3px] brightness-150' : 'opacity-100'
          }`}
        />

        {/* Cinematic Warm/Vignette Grading & Scanline Overlay */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              'linear-gradient(180deg, rgba(8,10,16,0.58) 0%, rgba(8,10,16,0.08) 32%, rgba(8,10,16,0.14) 64%, rgba(8,10,16,0.86) 100%)',
          }}
        />
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 opacity-20"
          style={{
            backgroundImage: 'repeating-linear-gradient(0deg, rgba(255,255,255,0.04) 0px, rgba(255,255,255,0.04) 1px, transparent 1px, transparent 3px)',
          }}
        />

        {/* Red Emergency Strobe Tint when Guard Scene has Paused Customers */}
        {activeSceneId === 'guard' && totalNeedsAttention > 0 ? (
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0 animate-pulse"
            style={{
              background: 'radial-gradient(circle at 50% 50%, transparent 45%, rgba(225,29,72,0.28) 100%)',
              animationDuration: '1.8s',
            }}
          />
        ) : null}

        {/* Camera Switch Flash Curtain */}
        {switchingFlash ? (
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0 z-30 bg-gradient-to-tr from-amber-300/35 via-white/40 to-cyan-300/35 backdrop-blur-[2px]"
          />
        ) : null}

        {/* ==================== TOP-LEFT: LIVE CAMERA FEED & MISSION TAG ==================== */}
        <div className="absolute left-4 top-4 z-10 flex flex-col gap-1.5">
          <div className="inline-flex items-center gap-2 rounded-lg border border-white/20 bg-black/55 px-3 py-1.5 backdrop-blur-md">
            <span className="flex h-2.5 w-2.5 items-center justify-center">
              <span className="absolute h-2.5 w-2.5 animate-ping rounded-full bg-rose-500 opacity-75" />
              <span className="relative h-2 w-2 rounded-full bg-rose-500" />
            </span>
            <span className="font-mono text-[11px] font-bold tracking-widest text-white">
              CAM · {scene.shortTag}
            </span>
            <span className="text-white/40">|</span>
            <span className="text-xs font-semibold text-amber-200">{scene.location}</span>
          </div>
          <div className="inline-flex w-fit items-center gap-1.5 rounded-md bg-black/50 px-2.5 py-1 font-mono text-[10.5px] font-semibold tracking-wider text-slate-200 backdrop-blur-sm">
            <Crosshair className="h-3 w-3 text-amber-400" />
            {scene.missionCode}
          </div>
        </div>

        {/* ==================== TOP-RIGHT: CLASSIC GTA STATUS HUD ==================== */}
        <div className="absolute right-4 top-4 z-10 flex flex-col items-end gap-1.5 text-right">
          {/* GTA Condensed Green Quota & Pool Readout */}
          <div className="gta-hud-shadow font-mono text-2xl font-black leading-none tracking-tight text-emerald-400 sm:text-3xl">
            {String(sentToday).padStart(2, '0')}
            <span className="text-lg text-emerald-200/80">/{dailyLimit}</span>
            <span className="ml-1.5 text-xs font-bold uppercase tracking-widest text-emerald-300">SENT</span>
          </div>

          <div className="flex items-center gap-2 font-mono text-xs font-bold">
            <span className="gta-hud-shadow text-sky-300">POOL {poolReadyCount}</span>
            <span className="text-white/40">·</span>
            <span className="gta-hud-shadow text-violet-300">DRAFT {readyDrafts}</span>
            <span className="text-white/40">·</span>
            <span className="gta-hud-shadow text-amber-300">REPLY {replied7d}</span>
          </div>

          {/* 5-Star Momentum Rating (Classic GTA Wanted Stars -> Trade Heat Stars!) */}
          <div className="mt-0.5 flex items-center gap-1 rounded-full bg-black/45 px-2.5 py-1 backdrop-blur-sm" title="外贸推进热度星级（随启动、发信、打开、回信实时点亮）">
            <span className="mr-1 font-mono text-[9.5px] font-bold tracking-wider text-slate-300">HEAT</span>
            {Array.from({ length: 5 }).map((_, idx) => {
              const lit = idx < heatStars;
              return (
                <Star
                  key={idx}
                  className={`h-3.5 w-3.5 transition-all duration-500 ${
                    lit ? 'fill-amber-400 text-amber-300 drop-shadow-[0_0_6px_rgba(251,191,36,0.9)]' : 'text-white/25'
                  }`}
                />
              );
            })}
          </div>

          {/* Real Window Clock Pill */}
          <div className="rounded-md bg-black/50 px-2 py-0.5 font-mono text-[10.5px] text-slate-200 backdrop-blur-sm">
            {telemetry?.config.windowStart ?? '09:30'}–{telemetry?.config.windowEnd ?? '17:30'} · {telemetry?.config.useBuyerTimezone ? 'BUYER TZ' : telemetry?.config.timezone ?? 'UTC+8'}
          </div>
        </div>

        {/* ==================== CENTER CELEBRATION BANNER (MISSION PASSED!) ==================== */}
        {bannerText ? (
          <div className="gta-mission-pop pointer-events-none absolute inset-0 z-30 flex flex-col items-center justify-center px-4 text-center">
            <div className="rounded-2xl border border-amber-300/60 bg-black/70 px-8 py-4 backdrop-blur-md shadow-[0_0_50px_rgba(251,191,36,0.45)]">
              <p className="font-mono text-3xl font-black italic tracking-wider text-amber-400 sm:text-4xl" style={{ textShadow: '0 4px 16px rgba(0,0,0,0.95)' }}>
                {bannerText.title}
              </p>
              <p className="mt-1 text-sm font-semibold text-white">{bannerText.sub}</p>
            </div>
          </div>
        ) : activeSceneId === 'sentinel' && replied7d > 0 ? (
          <div className="pointer-events-none absolute left-1/2 top-16 z-10 -translate-x-1/2">
            <div className="inline-flex items-center gap-2 rounded-full border border-emerald-400/50 bg-black/65 px-4 py-1.5 backdrop-blur-md shadow-[0_0_24px_rgba(16,185,129,0.4)]">
              <Sparkles className="h-4 w-4 text-amber-400" />
              <span className="font-mono text-xs font-black tracking-wider text-amber-300">
                INQUIRY PASSED! · 7天捕获 {replied7d} 封真实回信
              </span>
            </div>
          </div>
        ) : null}

        {/* ==================== BOTTOM-LEFT: CLASSIC GTA MINIMAP RADAR ==================== */}
        <div className="absolute bottom-4 left-4 z-20 hidden sm:block">
          <div className="w-[178px] overflow-hidden rounded-xl border-2 border-white/30 bg-[#0b1219]/85 shadow-[0_10px_28px_rgba(0,0,0,0.75)] backdrop-blur-md">
            {/* Radar City Street Grid + Sweeping Beam + Interactive Real Blips */}
            <div className="relative h-[108px] w-full overflow-hidden">
              <svg viewBox="0 0 180 110" className="h-full w-full" aria-hidden>
                {/* Stylized Trade City Road Grid */}
                <g stroke="rgba(148,163,184,0.22)" strokeWidth="2">
                  <line x1="0" y1="26" x2="180" y2="26" />
                  <line x1="0" y1="58" x2="180" y2="58" />
                  <line x1="0" y1="88" x2="180" y2="88" />
                  <line x1="36" y1="0" x2="36" y2="110" />
                  <line x1="90" y1="0" x2="90" y2="110" />
                  <line x1="142" y1="0" x2="142" y2="110" />
                </g>
                {/* Harbor Coastline Accent */}
                <path d="M 135 0 Q 150 55, 130 110 L 180 110 L 180 0 Z" fill="rgba(14,165,233,0.16)" />
                {/* Center Player Arrow */}
                <polygon points="90,48 95,60 90,57 85,60" fill="#ffffff" />
              </svg>

              {/* Rotating Sweeping Radar Cone */}
              <div
                aria-hidden
                className="gta-radar-sweep pointer-events-none absolute left-1/2 top-1/2 h-44 w-44 -translate-x-1/2 -translate-y-1/2 rounded-full"
                style={{
                  background: 'conic-gradient(from 0deg, rgba(16,185,129,0.34) 0deg, rgba(16,185,129,0.0) 68deg, transparent 360deg)',
                }}
              />

              {/* Clickable Real-Data Blips on the Minimap */}
              <button
                type="button"
                onClick={() => switchScene('scout')}
                title={`线索池可领 ${poolReadyCount} 位`}
                className="absolute left-5 top-4 flex h-4 w-4 items-center justify-center rounded-full bg-sky-400/30 text-[9px] font-bold text-sky-200 ring-1 ring-sky-400 hover:scale-125"
              >
                <span className="h-2 w-2 rounded-full bg-sky-400" />
              </button>
              <button
                type="button"
                onClick={() => switchScene('drafter')}
                title={`AI 草稿就绪 ${readyDrafts} 封`}
                className="absolute left-12 top-14 flex h-4 w-4 items-center justify-center rounded-full bg-violet-400/30 ring-1 ring-violet-400 hover:scale-125"
              >
                <span className="h-2 w-2 rounded-full bg-violet-400" />
              </button>
              <button
                type="button"
                onClick={() => switchScene('drafter')}
                title={`今日已发 ${sentToday}/${dailyLimit}`}
                className="absolute right-12 top-5 flex h-4 w-4 items-center justify-center rounded-full bg-amber-400/30 ring-1 ring-amber-400 hover:scale-125"
              >
                <span className="h-2 w-2 rounded-full bg-amber-400" />
              </button>
              {totalNeedsAttention > 0 ? (
                <button
                  type="button"
                  onClick={() => switchScene('guard', true)}
                  title={`抢救室：${totalNeedsAttention} 位待放行`}
                  className="absolute left-20 top-16 flex h-5 w-5 animate-bounce items-center justify-center rounded-full bg-rose-500 text-[10px] font-black text-white shadow-[0_0_12px_rgba(244,63,94,0.95)]"
                >
                  !
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => switchScene('sentinel')}
                title={`港口捷报：7天回信 ${replied7d} 封`}
                className="absolute bottom-4 right-5 flex h-5 w-5 items-center justify-center rounded-full bg-emerald-500/30 ring-1 ring-emerald-400 hover:scale-125"
              >
                <span className="h-2 w-2 rounded-full bg-emerald-400" />
              </button>

              <span className="pointer-events-none absolute left-1/2 top-1 -translate-x-1/2 rounded bg-black/75 px-1 font-mono text-[8.5px] font-black text-white">
                N
              </span>
            </div>

            {/* Classic GTA 3 Status Bars Under Minimap (Mailbox HP / Quota Armor / Auto-Pull Special) */}
            <div className="grid grid-cols-3 gap-1 bg-black/80 p-1">
              <div className="h-1.5 overflow-hidden rounded-xs bg-emerald-950" title={mailboxReady ? '发件邮箱健康 100%' : '发件邮箱未配置'}>
                <div className={`h-full ${mailboxReady ? 'w-full bg-emerald-400' : 'w-1/5 bg-rose-500'}`} />
              </div>
              <div className="h-1.5 overflow-hidden rounded-xs bg-sky-950" title={`今日剩余配额 ${Math.max(0, dailyLimit - sentToday)}/${dailyLimit}`}>
                <div
                  className="h-full bg-sky-400 transition-all duration-700"
                  style={{ width: `${Math.max(8, Math.round(((dailyLimit - sentToday) / Math.max(1, dailyLimit)) * 100))}%` }}
                />
              </div>
              <div className="h-1.5 overflow-hidden rounded-xs bg-amber-950" title={autoPull ? '自动领客能量满格' : '自动领客已关闭'}>
                <div className={`h-full ${autoPull ? 'w-full bg-amber-400' : 'w-1/4 bg-slate-500'}`} />
              </div>
            </div>
          </div>
        </div>

        {/* ==================== BOTTOM-CENTER: CLASSIC GTA CINEMATIC SUBTITLES ==================== */}
        <div className="pointer-events-none absolute bottom-4 left-4 right-4 z-10 flex justify-center sm:left-[204px] sm:right-[268px]">
          <div className="max-w-xl rounded-xl bg-black/45 px-4 py-2 text-center backdrop-blur-[3px]">
            <p className="gta-subtitle-shadow text-xs font-bold leading-5 text-white sm:text-[13.5px] sm:leading-6">
              {currentSubtitle}
            </p>
          </div>
        </div>

        {/* ==================== BOTTOM-RIGHT: CLASSIC GTA CHARACTER SWITCH WHEEL ==================== */}
        <div className="absolute bottom-4 right-4 z-20">
          <div className="rounded-xl border border-white/20 bg-black/68 p-2 shadow-[0_12px_32px_rgba(0,0,0,0.8)] backdrop-blur-md">
            <div className="mb-1.5 flex items-center justify-between px-1">
              <span className="font-mono text-[9.5px] font-bold tracking-widest text-amber-300">
                SWITCH AGENT
              </span>
              <span className="text-[9.5px] text-slate-400">切机位 + 筛队列</span>
            </div>
            <div className="grid grid-cols-4 gap-1.5">
              {SCENES.map((item) => {
                const isActive = item.id === activeSceneId;
                const badgeCount = roleBadges[item.id];
                const isAlert = item.id === 'guard' && badgeCount > 0;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => switchScene(item.id, item.id === 'guard')}
                    className={`group relative flex w-[56px] flex-col items-center overflow-hidden rounded-lg border p-1 transition-all ${
                      isActive
                        ? 'scale-105 border-amber-400 bg-amber-500/20 shadow-[0_0_14px_rgba(251,191,36,0.45)]'
                        : 'border-white/15 bg-white/5 hover:border-white/40 hover:bg-white/10'
                    }`}
                  >
                    <div className="relative h-8 w-8 overflow-hidden rounded-md border border-white/20">
                      <img src={item.imageUrl} alt={item.roleName} className="h-full w-full object-cover" />
                      {isAlert ? (
                        <span className="absolute inset-0 flex items-center justify-center bg-rose-600/45">
                          <ShieldAlert className="h-3.5 w-3.5 animate-pulse text-white" />
                        </span>
                      ) : null}
                    </div>
                    <span className={`mt-1 text-[9.5px] font-bold leading-none ${isActive ? 'text-amber-300' : 'text-slate-200'}`}>
                      {item.roleName}
                    </span>
                    {badgeCount > 0 ? (
                      <span
                        className={`absolute -right-0.5 -top-0.5 rounded-full px-1 py-0 font-mono text-[8.5px] font-black leading-tight ${item.badgeColor}`}
                      >
                        {badgeCount > 99 ? '99+' : badgeCount}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Live Radio Signal Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 bg-[#0d1018] px-4 py-2 text-[11px] text-slate-300">
        <div className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden">
          <span className="inline-flex shrink-0 items-center gap-1.5 font-mono text-[10px] font-bold tracking-wider text-amber-300">
            <Activity className="h-3.5 w-3.5 text-emerald-400" />
            TRADE RADIO
          </span>
          <span className="truncate text-slate-300">
            {signals[0] ? `[${signals[0].agent}] ${signals[0].message}` : '无线电畅通 · 点击右下角角色轮盘可瞬间切机位视察各部门实况'}
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {totalNeedsAttention > 0 && onSelectQueueFilter ? (
            <button
              type="button"
              onClick={() => {
                switchScene('guard', true);
              }}
              className="rounded-md border border-rose-400/40 bg-rose-500/20 px-2 py-0.5 text-[10.5px] font-semibold text-rose-200 hover:bg-rose-500/30"
            >
              定位下方 {totalNeedsAttention} 位待抢救客户 ↓
            </button>
          ) : null}
        </div>
      </div>
    </section>
  );
}
