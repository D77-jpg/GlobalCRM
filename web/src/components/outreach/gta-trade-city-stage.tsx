import * as React from 'react';
import {
  Activity,
  Gamepad2,
  Headphones,
  HeartPulse,
  Mail,
  MailCheck,
  Maximize2,
  Minimize2,
  Moon,
  Pause,
  Play,
  RefreshCw,
  Settings2,
  Sparkles,
  Star,
  Sun,
  Sunset,
  Truck,
  UserPlus,
  Users,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import type { OutreachLiveTelemetry } from '@/types/models';

export type GtaZoneId = 'scout' | 'drafter' | 'guard' | 'sentinel';
type TimeOfDay = 'sunset' | 'day' | 'night';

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

interface Vec2 {
  x: number;
  y: number;
}

interface ZoneHotspot {
  id: GtaZoneId;
  name: string;
  enName: string;
  roleLabel: string;
  // Logical 1280x720 coordinates matching /assets/gta-trade/trade-city-diorama.jpg
  hitRect: { x: number; y: number; w: number; h: number };
  agentPos: Vec2;
  visitPos: Vec2;
  accent: string;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
  kind: 'spark' | 'smoke' | 'confetti' | 'ripple' | 'envelope' | 'floatText';
  text?: string;
  tx?: number;
  ty?: number;
}

interface RoadVehicle {
  from: Vec2;
  to: Vec2;
  t: number;
  speed: number;
  bodyColor: string;
  cabColor: string;
}

interface FloatingSpeech {
  x: number;
  y: number;
  text: string;
  color: string;
  until: number;
}

const WORLD_W = 1280;
const WORLD_H = 720;
const DIORAMA_SRC = '/assets/gta-trade/trade-city-diorama.jpg';

const ZONES: ZoneHotspot[] = [
  {
    id: 'scout',
    name: '客户发现中心',
    enName: 'Lead Discovery',
    roleLabel: '客户开发专员',
    hitRect: { x: 16, y: 12, w: 446, h: 336 },
    agentPos: { x: 236, y: 244 },
    visitPos: { x: 344, y: 382 },
    accent: '#38bdf8',
  },
  {
    id: 'drafter',
    name: 'AI 开发信中心',
    enName: 'Outreach Studio',
    roleLabel: '开发信专员',
    hitRect: { x: 468, y: 10, w: 356, h: 246 },
    agentPos: { x: 640, y: 184 },
    visitPos: { x: 604, y: 318 },
    accent: '#a78bfa',
  },
  {
    id: 'guard',
    name: '跟进处理中心',
    enName: 'Follow-up Desk',
    roleLabel: '跟进 / 急救专员',
    hitRect: { x: 84, y: 400, w: 458, h: 312 },
    agentPos: { x: 320, y: 616 },
    visitPos: { x: 540, y: 586 },
    accent: '#fb7185',
  },
  {
    id: 'sentinel',
    name: '出运与订单中心',
    enName: 'Shipping & Orders',
    roleLabel: '出运协调专员',
    hitRect: { x: 836, y: 20, w: 432, h: 580 },
    agentPos: { x: 966, y: 416 },
    visitPos: { x: 820, y: 504 },
    accent: '#34d399',
  },
];

/* ------------------------------------------------------------------ */
/* Procedural Web Audio SFX + Web Speech Chinese Voice Engine         */
/* ------------------------------------------------------------------ */

function playGameSfx(kind: 'ring' | 'send' | 'zap' | 'horn' | 'mission' | 'click') {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const tone = (freq: number, start: number, dur: number, type: OscillatorType, vol: number, freqEnd?: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now + start);
      if (freqEnd) osc.frequency.exponentialRampToValueAtTime(freqEnd, now + start + dur);
      gain.gain.setValueAtTime(0.001, now + start);
      gain.gain.exponentialRampToValueAtTime(vol, now + start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, now + start + dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + start);
      osc.stop(now + start + dur + 0.03);
    };

    if (kind === 'click') {
      tone(520, 0, 0.08, 'triangle', 0.05, 760);
    } else if (kind === 'ring') {
      tone(880, 0, 0.12, 'sine', 0.06);
      tone(1100, 0.14, 0.12, 'sine', 0.06);
      tone(880, 0.28, 0.14, 'sine', 0.05);
    } else if (kind === 'send') {
      tone(440, 0, 0.14, 'triangle', 0.05, 980);
      tone(660, 0.09, 0.16, 'sine', 0.05, 1320);
    } else if (kind === 'zap') {
      tone(180, 0, 0.08, 'sawtooth', 0.08, 920);
      tone(620, 0.08, 0.18, 'sawtooth', 0.07, 110);
      tone(880, 0.26, 0.22, 'triangle', 0.06, 1320);
    } else if (kind === 'horn') {
      tone(146.8, 0, 0.55, 'sawtooth', 0.05, 142);
      tone(185, 0, 0.55, 'triangle', 0.04, 180);
    } else if (kind === 'mission') {
      [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(f, i * 0.085, 0.36, 'triangle', 0.07));
    }
    window.setTimeout(() => void ctx.close(), 1100);
  } catch {
    // Ignore autoplay constraints
  }
}

function speakVoiceLine(text: string, enabled: boolean) {
  if (!enabled) return;
  try {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = 'zh-CN';
    utter.rate = 1.08;
    utter.pitch = 1.02;
    utter.volume = 0.9;
    const voices = window.speechSynthesis.getVoices();
    const zhVoice =
      voices.find((v) => /zh-CN|zh_CN/i.test(v.lang) && /Xiaoxiao|Yunxi|Yunjian|Microsoft|Google/i.test(v.name))
      || voices.find((v) => /zh/i.test(v.lang));
    if (zhVoice) utter.voice = zhVoice;
    window.speechSynthesis.speak(utter);
  } catch {
    // Ignore speech synthesis errors on unsupported browsers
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
  const canvasRef = React.useRef<HTMLCanvasElement | null>(null);
  const bgImgRef = React.useRef<HTMLImageElement | null>(null);

  const [timeOfDay, setTimeOfDay] = React.useState<TimeOfDay>('sunset');
  const [voiceOn, setVoiceOn] = React.useState(true);
  const [expanded, setExpanded] = React.useState(false);
  const [activeZone, setActiveZone] = React.useState<GtaZoneId>('drafter');
  const [subtitle, setSubtitle] = React.useState<string>('欢迎来到 GTA 外贸开放世界！用 WASD / 方向键 或点击地面巡航，点击任意霓虹中心触发语音互动与实时操作！');
  const [missionBanner, setMissionBanner] = React.useState<{ title: string; sub: string; accent: string } | null>(null);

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
  const opened7d = pipe?.opened7d ?? 0;
  const sent7d = pipe?.sent7d ?? 0;
  const sentToday = pipe?.sentToday ?? 0;
  const dailyLimit = pipe?.dailyLimit ?? 15;
  const readyDrafts = pipe?.readyToSend ?? 0;
  const draftingCount = pipe?.drafting ?? 0;

  // Preload 3D Unreal-style diorama image
  React.useEffect(() => {
    const img = new Image();
    img.src = DIORAMA_SRC;
    img.onload = () => {
      bgImgRef.current = img;
    };
  }, []);

  // Mutable 60fps simulation state
  const simRef = React.useRef({
    player: { x: 660, y: 548, tx: 660, ty: 548, walkPhase: 0, moving: false },
    keys: { w: false, a: false, s: false, d: false },
    particles: [] as Particle[],
    vehicles: [
      // Main diagonal wet-asphalt boulevard (bottom-left -> harbor quay)
      { from: { x: -40, y: 492 }, to: { x: 960, y: 174 }, t: 0.35, speed: 0.085, bodyColor: '#f8fafc', cabColor: '#0284c7' },
      // Reverse lane truck
      { from: { x: 920, y: 204 }, to: { x: -40, y: 528 }, t: 0.72, speed: 0.072, bodyColor: '#fef3c7', cabColor: '#d97706' },
      // Cross avenue truck heading to/from Export Warehouse
      { from: { x: 640, y: 318 }, to: { x: 1180, y: 710 }, t: 0.52, speed: 0.078, bodyColor: '#e0f2fe', cabColor: '#0f766e' },
    ] as RoadVehicle[],
    speeches: [] as FloatingSpeech[],
    shakeTime: 0,
    zapFlash: 0,
    hoverZone: null as GtaZoneId | null,
    lastZoneProximity: null as GtaZoneId | null,
    tickAcc: 0,
  });

  const metricsRef = React.useRef({
    enabled,
    autoPull,
    minScore,
    pausedCount,
    totalNeedsAttention,
    poolReadyCount,
    replied7d,
    opened7d,
    sent7d,
    sentToday,
    dailyLimit,
    readyDrafts,
    draftingCount,
    timeOfDay,
    voiceOn,
    activeZone,
  });
  metricsRef.current = {
    enabled,
    autoPull,
    minScore,
    pausedCount,
    totalNeedsAttention,
    poolReadyCount,
    replied7d,
    opened7d,
    sent7d,
    sentToday,
    dailyLimit,
    readyDrafts,
    draftingCount,
    timeOfDay,
    voiceOn,
    activeZone,
  };

  const showBanner = React.useCallback((title: string, sub: string, accent = '#fbbf24') => {
    setMissionBanner({ title, sub, accent });
    window.setTimeout(() => {
      setMissionBanner((cur) => (cur?.title === title ? null : cur));
    }, 3200);
  }, []);

  const pushSpeech = React.useCallback((x: number, y: number, text: string, color: string) => {
    simRef.current.speeches = [
      ...simRef.current.speeches.filter((s) => s.until > performance.now()),
      { x, y, text, color, until: performance.now() + 4200 },
    ].slice(-4);
  }, []);

  const spawnBurst = React.useCallback((x: number, y: number, color: string, kind: Particle['kind'], count = 18, text?: string) => {
    const arr = simRef.current.particles;
    if (kind === 'floatText' && text) {
      arr.push({ x, y, vx: 0, vy: -36, life: 0, maxLife: 1.9, size: 15, color, kind: 'floatText', text });
      return;
    }
    if (kind === 'ripple') {
      arr.push({ x, y, vx: 0, vy: 0, life: 0, maxLife: 0.9, size: 14, color, kind: 'ripple' });
      return;
    }
    for (let i = 0; i < count; i += 1) {
      const ang = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.4;
      const spd = 55 + Math.random() * 165;
      arr.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - (kind === 'confetti' ? 75 : 22),
        life: 0,
        maxLife: 0.65 + Math.random() * 0.8,
        size: kind === 'confetti' ? 6 : 3 + Math.random() * 3.5,
        color,
        kind,
      });
    }
  }, []);

  const spawnEnvelopeFlight = React.useCallback((fromX: number, fromY: number, toX: number, toY: number, color = '#c084fc') => {
    simRef.current.particles.push({
      x: fromX,
      y: fromY,
      vx: 0,
      vy: 0,
      tx: toX,
      ty: toY,
      life: 0,
      maxLife: 1.45,
      size: 11,
      color,
      kind: 'envelope',
    });
  }, []);

  const triggerZoneInteraction = React.useCallback(
    (zoneId: GtaZoneId, executeAction = false) => {
      const z = ZONES.find((item) => item.id === zoneId);
      if (!z) return;
      setActiveZone(zoneId);
      const m = metricsRef.current;

      simRef.current.player.tx = z.visitPos.x;
      simRef.current.player.ty = z.visitPos.y;

      if (zoneId === 'scout') {
        playGameSfx('ring');
        spawnBurst(z.agentPos.x, z.agentPos.y, '#38bdf8', 'ripple', 1);
        spawnBurst(z.agentPos.x, z.agentPos.y - 16, '#38bdf8', 'spark', 18);
        const line = m.poolReadyCount > 0
          ? `客户发现中心汇报：线索池与可入列库还有 ${m.poolReadyCount} 位达标买家，随时可自动领入队列！`
          : `客户发现中心汇报：当前线索池已全部清仓，新线索达到 ${m.minScore} 分将自动领入第 1 封！`;
        setSubtitle(`【客户发现中心】${line}`);
        pushSpeech(z.agentPos.x, z.agentPos.y - 44, `🌐 已锁定 ${m.poolReadyCount} 位高潜买家`, '#38bdf8');
        speakVoiceLine(line, m.voiceOn);
        if (executeAction) {
          showBanner('LEAD DISCOVERY!', '客户发现中心已派发新线索入队', '#38bdf8');
          onPullProspects();
        }
      } else if (zoneId === 'drafter') {
        playGameSfx('send');
        spawnEnvelopeFlight(z.agentPos.x, z.agentPos.y - 12, 1080, 118, '#c084fc');
        spawnEnvelopeFlight(z.agentPos.x + 36, z.agentPos.y - 6, 1120, 152, '#fbbf24');
        spawnBurst(z.agentPos.x, z.agentPos.y - 14, '#a78bfa', 'spark', 18);
        const line = `AI 开发信中心汇报：已就绪 ${m.readyDrafts} 封个性化英文开发信，今日已错峰直发 ${m.sentToday} 封！`;
        setSubtitle(`【AI 开发信中心】${line}`);
        pushSpeech(z.agentPos.x, z.agentPos.y - 44, `✉️ ${m.readyDrafts} 封定制信已就绪`, '#c084fc');
        speakVoiceLine(line, m.voiceOn);
        if (executeAction) {
          onSelectQueueFilter?.('all');
        }
      } else if (zoneId === 'guard') {
        playGameSfx('zap');
        simRef.current.shakeTime = 0.36;
        simRef.current.zapFlash = 0.28;
        spawnBurst(z.agentPos.x, z.agentPos.y - 12, '#38bdf8', 'spark', 32);
        spawnBurst(z.agentPos.x, z.agentPos.y - 12, '#fb7185', 'spark', 22);
        spawnBurst(z.agentPos.x, z.agentPos.y - 42, '#34d399', 'floatText', 1, '⚡ CPR 电击放行!');
        const line = m.totalNeedsAttention > 0
          ? `跟进处理中心急报：当前有 ${m.totalNeedsAttention} 位客户等待急救放行，已定位到下方队列！`
          : '跟进处理中心汇报：0 位客户卡壳，4 条红线护栏全绿护航！';
        setSubtitle(`【跟进处理中心】${line}`);
        pushSpeech(z.agentPos.x, z.agentPos.y - 44, m.totalNeedsAttention > 0 ? `⚡ 急救 ${m.totalNeedsAttention} 位暂停客！` : '🛡️ 4 红线绿灯安全', '#fb7185');
        speakVoiceLine(line, m.voiceOn);
        if (executeAction) {
          onSelectQueueFilter?.('action_needed');
          if (m.pausedCount > 0) {
            showBanner('⚡ CPR RESCUE!', `正在一键电击放行 ${m.pausedCount} 位暂停客户`, '#fb7185');
            onForceResumePaused();
          }
        }
      } else {
        playGameSfx('horn');
        spawnBurst(1055, 130, '#fbbf24', 'confetti', 28);
        spawnBurst(1010, 290, '#34d399', 'confetti', 24);
        const line = m.replied7d > 0
          ? `出运与订单中心捷报：近 7 天捕获 ${m.replied7d} 封真实买家回信，已自动停发并推送到邮件中心，准备出大货！`
          : `出运与订单中心汇报：黄金海港 24 小时监听中，近 7 天已送达 ${m.sent7d} 封、打开 ${m.opened7d} 封！`;
        setSubtitle(`【出运与订单中心】${line}`);
        pushSpeech(z.agentPos.x, z.agentPos.y - 44, m.replied7d > 0 ? `🚢 捕获 ${m.replied7d} 封真实回信！` : '🚢 港口 24h 实时盯盘', '#34d399');
        speakVoiceLine(line, m.voiceOn);
        if (m.replied7d > 0 || executeAction) {
          showBanner(
            m.replied7d > 0 ? 'INQUIRY PASSED!' : 'PORT SENTINEL LIVE',
            m.replied7d > 0 ? `捕获 ${m.replied7d} 封真实回信 · 自动转人工跟单` : '集装箱港口每 15 秒实时监测客户回信',
            '#34d399',
          );
        }
      }
    },
    [onForceResumePaused, onPullProspects, onSelectQueueFilter, pushSpeech, showBanner, spawnBurst, spawnEnvelopeFlight],
  );

  // WASD / Arrow movement
  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      const k = e.key.toLowerCase();
      if (k === 'w' || e.key === 'ArrowUp') simRef.current.keys.w = true;
      if (k === 's' || e.key === 'ArrowDown') simRef.current.keys.s = true;
      if (k === 'a' || e.key === 'ArrowLeft') simRef.current.keys.a = true;
      if (k === 'd' || e.key === 'ArrowRight') simRef.current.keys.d = true;
    };
    const onKeyUp = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (k === 'w' || e.key === 'ArrowUp') simRef.current.keys.w = false;
      if (k === 's' || e.key === 'ArrowDown') simRef.current.keys.s = false;
      if (k === 'a' || e.key === 'ArrowLeft') simRef.current.keys.a = false;
      if (k === 'd' || e.key === 'ArrowRight') simRef.current.keys.d = false;
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, []);

  // Main 60FPS Hybrid UE5 Diorama + Live Animated Interactive World Loop
  React.useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let lastTime = performance.now();

    const drawRoundedRect = (x: number, y: number, w: number, h: number, r: number) => {
      ctx.beginPath();
      ctx.moveTo(x + r, y);
      ctx.arcTo(x + w, y, x + w, y + h, r);
      ctx.arcTo(x + w, y + h, x, y + h, r);
      ctx.arcTo(x, y + h, x, y, r);
      ctx.arcTo(x, y, x + w, y, r);
      ctx.closePath();
    };

    const drawStylized3DAgent = (
      x: number,
      y: number,
      shirtColor: string,
      label: string,
      phase: number,
      accent: string,
      isPlayer = false,
    ) => {
      const bob = Math.sin(phase) * (isPlayer ? 2.4 : 1.2);
      const scale = isPlayer ? 1.18 : 0.88;
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(scale, scale);

      // Volumetric ground shadow
      ctx.fillStyle = 'rgba(0,0,0,0.48)';
      ctx.beginPath();
      ctx.ellipse(0, 18, 16, 7, 0, 0, Math.PI * 2);
      ctx.fill();

      // Player glowing golden GTA ground halo
      if (isPlayer) {
        const pulse = 24 + Math.sin(phase * 1.4) * 3;
        const grad = ctx.createRadialGradient(0, 17, 6, 0, 17, pulse + 10);
        grad.addColorStop(0, 'rgba(251,191,36,0.55)');
        grad.addColorStop(0.65, 'rgba(251,191,36,0.18)');
        grad.addColorStop(1, 'rgba(251,191,36,0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.ellipse(0, 17, pulse + 10, (pulse + 10) * 0.44, 0, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = '#fde047';
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.ellipse(0, 17, pulse, pulse * 0.42, 0, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Legs
      const leg = Math.sin(phase * 1.6) * (isPlayer ? 4.5 : 0.6);
      ctx.fillStyle = '#0f172a';
      drawRoundedRect(-7, 2 + leg * 0.45, 5.5, 14, 2.5);
      ctx.fill();
      drawRoundedRect(1.5, 2 - leg * 0.45, 5.5, 14, 2.5);
      ctx.fill();

      // Torso with rim highlight
      const torsoGrad = ctx.createLinearGradient(-10, -16, 10, 6);
      torsoGrad.addColorStop(0, shirtColor);
      torsoGrad.addColorStop(1, isPlayer ? '#cbd5e1' : '#94a3b8');
      ctx.fillStyle = torsoGrad;
      drawRoundedRect(-10, -16 + bob, 20, 20, 6);
      ctx.fill();

      // Sleek dark backpack on player (matches reference image!)
      if (isPlayer) {
        ctx.fillStyle = '#18181b';
        drawRoundedRect(-7, -14 + bob, 14, 15, 4);
        ctx.fill();
        ctx.strokeStyle = 'rgba(251,191,36,0.45)';
        ctx.lineWidth = 1;
        ctx.stroke();
      }

      // Head + Hair
      ctx.fillStyle = '#f5cba7';
      ctx.beginPath();
      ctx.arc(0, -24 + bob, 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#18181b';
      ctx.beginPath();
      ctx.arc(0, -26 + bob, 8.2, Math.PI * 0.9, Math.PI * 2.1);
      ctx.fill();

      // Crisp Dark Glass Name Pill (Matches user's reference style!)
      ctx.font = 'bold 11px ui-sans-serif, system-ui, sans-serif';
      const tw = ctx.measureText(label).width + 18;
      ctx.fillStyle = 'rgba(10,14,26,0.88)';
      drawRoundedRect(-tw / 2, -52 + bob, tw, 20, 10);
      ctx.fill();
      ctx.strokeStyle = isPlayer ? '#fbbf24' : `${accent}cc`;
      ctx.lineWidth = 1.4;
      ctx.stroke();
      ctx.fillStyle = isPlayer ? '#fde047' : '#ffffff';
      ctx.textAlign = 'center';
      ctx.fillText(label, 0, -38.5 + bob);

      ctx.restore();
    };

    const drawIsometricTruck = (v: RoadVehicle, isNightOrSunset: boolean) => {
      const x = v.from.x + (v.to.x - v.from.x) * v.t;
      const y = v.from.y + (v.to.y - v.from.y) * v.t;
      const angle = Math.atan2(v.to.y - v.from.y, v.to.x - v.from.x);

      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(angle);

      // Volumetric yellow headlight cone on wet asphalt
      if (isNightOrSunset) {
        const hl = ctx.createLinearGradient(22, 0, 105, 0);
        hl.addColorStop(0, 'rgba(254,240,138,0.42)');
        hl.addColorStop(1, 'rgba(254,240,138,0)');
        ctx.fillStyle = hl;
        ctx.beginPath();
        ctx.moveTo(22, -7);
        ctx.lineTo(105, -26);
        ctx.lineTo(105, 26);
        ctx.lineTo(22, 7);
        ctx.closePath();
        ctx.fill();
      }

      // Ground shadow
      ctx.fillStyle = 'rgba(0,0,0,0.45)';
      drawRoundedRect(-30, -8, 56, 22, 5);
      ctx.fill();

      // Cargo box (3D roof + side shade)
      ctx.fillStyle = v.bodyColor;
      drawRoundedRect(-28, -12, 38, 18, 3);
      ctx.fill();
      ctx.fillStyle = 'rgba(15,23,42,0.18)';
      ctx.fillRect(-28, 1, 38, 5);

      // Cab
      ctx.fillStyle = v.cabColor;
      drawRoundedRect(10, -10, 14, 15, 3);
      ctx.fill();
      // Windshield glint
      ctx.fillStyle = '#bae6fd';
      ctx.fillRect(18, -8, 4, 11);

      // Bright red tail lights & yellow headlights
      ctx.fillStyle = '#ef4444';
      ctx.fillRect(-29, -10, 2, 4);
      ctx.fillRect(-29, 0, 2, 4);
      ctx.fillStyle = '#fef08a';
      ctx.fillRect(23, -8, 2.5, 4);
      ctx.fillRect(23, -1, 2.5, 4);

      ctx.restore();
    };

    const renderFrame = (now: number) => {
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;
      const t = now / 1000;
      const s = simRef.current;
      const m = metricsRef.current;

      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const rect = canvas.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        const targetW = Math.round(rect.width * dpr);
        const targetH = Math.round(rect.height * dpr);
        if (canvas.width !== targetW || canvas.height !== targetH) {
          canvas.width = targetW;
          canvas.height = targetH;
        }
      }

      const scaleX = canvas.width / WORLD_W;
      const scaleY = canvas.height / WORLD_H;

      // --- UPDATE SIMULATION ---
      const moveSpeed = 230;
      let dx = 0;
      let dy = 0;
      if (s.keys.w) dy -= 1;
      if (s.keys.s) dy += 1;
      if (s.keys.a) dx -= 1;
      if (s.keys.d) dx += 1;
      if (dx !== 0 || dy !== 0) {
        const len = Math.hypot(dx, dy);
        s.player.x = Math.max(40, Math.min(WORLD_W - 60, s.player.x + (dx / len) * moveSpeed * dt));
        s.player.y = Math.max(50, Math.min(WORLD_H - 40, s.player.y + (dy / len) * moveSpeed * dt));
        s.player.tx = s.player.x;
        s.player.ty = s.player.y;
        s.player.walkPhase += dt * 11;
        s.player.moving = true;
      } else {
        const tdx = s.player.tx - s.player.x;
        const tdy = s.player.ty - s.player.y;
        const dist = Math.hypot(tdx, tdy);
        if (dist > 4) {
          s.player.x += (tdx / dist) * moveSpeed * dt;
          s.player.y += (tdy / dist) * moveSpeed * dt;
          s.player.walkPhase += dt * 10;
          s.player.moving = true;
        } else {
          s.player.moving = false;
        }
      }

      // Proximity greeting
      let nearZone: GtaZoneId | null = null;
      for (const z of ZONES) {
        if (Math.hypot(s.player.x - z.visitPos.x, s.player.y - z.visitPos.y) < 92) {
          nearZone = z.id;
          break;
        }
      }
      if (nearZone && nearZone !== s.lastZoneProximity) {
        s.lastZoneProximity = nearZone;
        setActiveZone(nearZone);
        if (nearZone === 'scout') pushSpeech(ZONES[0].agentPos.x, ZONES[0].agentPos.y - 44, `池内还有 ${m.poolReadyCount} 位高分买家！`, '#38bdf8');
        if (nearZone === 'drafter') pushSpeech(ZONES[1].agentPos.x, ZONES[1].agentPos.y - 44, `已就绪 ${m.readyDrafts} 封定制开发信`, '#c084fc');
        if (nearZone === 'guard') pushSpeech(ZONES[2].agentPos.x, ZONES[2].agentPos.y - 44, m.totalNeedsAttention > 0 ? `⚡ 快来放行 ${m.totalNeedsAttention} 位客户！` : '🛡️ 红线全部正常', '#fb7185');
        if (nearZone === 'sentinel') pushSpeech(ZONES[3].agentPos.x, ZONES[3].agentPos.y - 44, `近7天捕获回信 ${m.replied7d} 封`, '#34d399');
      } else if (!nearZone) {
        s.lastZoneProximity = null;
      }

      // Move trucks along exact 3D wet asphalt streets
      for (const v of s.vehicles) {
        v.t += dt * v.speed;
        if (v.t > 1) v.t = 0;
      }

      // Periodic living ambient VFX
      s.tickAcc += dt;
      if (s.tickAcc > (m.enabled ? 1.1 : 1.9)) {
        s.tickAcc = 0;
        // Flying luminous envelope from AI Studio -> Sunset Container Ship
        s.particles.push({
          x: 678,
          y: 162,
          vx: 0,
          vy: 0,
          tx: 1096,
          ty: 112 + Math.random() * 44,
          life: 0,
          maxLife: 1.55,
          size: 11,
          color: m.enabled ? '#fbbf24' : '#c084fc',
          kind: 'envelope',
        });

        // Smoke & electric sparks on Rose Follow-up Desk if paused/needs action > 0
        if (m.totalNeedsAttention > 0) {
          s.particles.push({
            x: 332 + (Math.random() - 0.5) * 28,
            y: 602,
            vx: (Math.random() - 0.5) * 16,
            vy: -32 - Math.random() * 20,
            life: 0,
            maxLife: 1.4,
            size: 12 + Math.random() * 8,
            color: 'rgba(203,213,225,0.42)',
            kind: 'smoke',
          });
          s.particles.push({
            x: 338,
            y: 612,
            vx: (Math.random() - 0.5) * 110,
            vy: -40 - Math.random() * 60,
            life: 0,
            maxLife: 0.45,
            size: 3.5,
            color: '#38bdf8',
            kind: 'spark',
          });
        }
      }

      for (let i = s.particles.length - 1; i >= 0; i -= 1) {
        const p = s.particles[i];
        p.life += dt;
        if (p.life >= p.maxLife) {
          s.particles.splice(i, 1);
          continue;
        }
        if (p.kind !== 'envelope' && p.kind !== 'ripple') {
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          if (p.kind === 'confetti') p.vy += 190 * dt;
        }
      }

      if (s.shakeTime > 0) s.shakeTime = Math.max(0, s.shakeTime - dt);
      if (s.zapFlash > 0) s.zapFlash = Math.max(0, s.zapFlash - dt);

      // --- DRAW WORLD ---
      ctx.save();
      ctx.scale(scaleX, scaleY);
      if (s.shakeTime > 0) {
        const mag = s.shakeTime * 20;
        ctx.translate((Math.random() - 0.5) * mag, (Math.random() - 0.5) * mag);
      }

      // 1. Draw Ultra-Detailed 3D Unreal-Style Diorama Backdrop
      if (bgImgRef.current) {
        ctx.save();
        if (m.timeOfDay === 'day') {
          ctx.filter = 'brightness(1.22) saturate(1.12) contrast(1.03)';
        } else if (m.timeOfDay === 'night') {
          ctx.filter = 'brightness(0.76) saturate(1.28) contrast(1.12) hue-rotate(-8deg)';
        } else {
          ctx.filter = 'brightness(1.02) saturate(1.08)';
        }
        ctx.drawImage(bgImgRef.current, 0, 0, WORLD_W, WORLD_H);
        ctx.restore();
      } else {
        ctx.fillStyle = '#0d1323';
        ctx.fillRect(0, 0, WORLD_W, WORLD_H);
      }

      // 2. Subtle Live Breathing Neon Aura over Hovered/Emergency Pavilions
      if (s.hoverZone) {
        const hz = ZONES.find((z) => z.id === s.hoverZone);
        if (hz) {
          ctx.save();
          const hg = ctx.createRadialGradient(hz.agentPos.x, hz.agentPos.y, 18, hz.agentPos.x, hz.agentPos.y, 210);
          hg.addColorStop(0, `${hz.accent}2e`);
          hg.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = hg;
          ctx.beginPath();
          ctx.arc(hz.agentPos.x, hz.agentPos.y, 210, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }

      // Flashing Red/Blue Siren Bloom on Follow-up Desk when paused > 0
      if (m.totalNeedsAttention > 0) {
        const redPhase = Math.sin(t * 8) > 0;
        const sg = ctx.createRadialGradient(310, 560, 10, 310, 560, 190);
        sg.addColorStop(0, redPhase ? 'rgba(244,63,94,0.34)' : 'rgba(56,189,248,0.28)');
        sg.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = sg;
        ctx.beginPath();
        ctx.arc(310, 560, 190, 0, Math.PI * 2);
        ctx.fill();
      }

      // 3. Pulsing Glowing Neon Road Flow Chevrons (>>>) on Main Boulevard
      ctx.save();
      for (let i = 0; i < 6; i += 1) {
        const progress = ((t * 0.28 + i / 6) % 1);
        const cx = 120 + progress * 680;
        const cy = 448 - progress * 224;
        const alpha = Math.sin(progress * Math.PI) * 0.72;
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(-0.32);
        ctx.strokeStyle = `rgba(56,189,248,${alpha.toFixed(2)})`;
        ctx.lineWidth = 2.6;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        ctx.moveTo(-7, -6);
        ctx.lineTo(3, 0);
        ctx.lineTo(-7, 6);
        ctx.stroke();
        ctx.restore();
      }
      ctx.restore();

      // 4. Shimmering Sunset Water Sparkles on the Harbor
      ctx.save();
      for (let i = 0; i < 10; i += 1) {
        const sx = 760 + ((i * 53) % 480);
        const sy = 16 + ((i * 29) % 130);
        const pulse = (Math.sin(t * 3 + i * 1.3) + 1) * 0.5;
        ctx.fillStyle = `rgba(254,215,170,${(0.18 + pulse * 0.48).toFixed(2)})`;
        ctx.fillRect(sx, sy, 14 + pulse * 12, 2);
      }
      ctx.restore();

      // 5. Draw Driving Isometric Delivery Trucks along the exact 3D Streets!
      for (const v of s.vehicles) {
        drawIsometricTruck(v, m.timeOfDay !== 'day');
      }

      // 6. Draw 4 Animated Specialists + Your Playable 3D-Shaded Salesperson!
      drawStylized3DAgent(ZONES[0].agentPos.x, ZONES[0].agentPos.y, '#e2e8f0', '客户开发专员', t * 4.5, '#38bdf8');
      drawStylized3DAgent(ZONES[1].agentPos.x, ZONES[1].agentPos.y, '#e2e8f0', '开发信专员', t * 5.8, '#a78bfa');
      drawStylized3DAgent(ZONES[2].agentPos.x, ZONES[2].agentPos.y, '#e2e8f0', '跟进/急救专员', t * (m.totalNeedsAttention > 0 ? 7.2 : 3.5), '#fb7185');
      drawStylized3DAgent(ZONES[3].agentPos.x, ZONES[3].agentPos.y, '#f59e0b', '出运协调专员', t * 4, '#34d399');

      drawStylized3DAgent(
        s.player.x,
        s.player.y,
        '#f8fafc',
        '★ 业务员 (WASD移动)',
        s.player.moving ? s.player.walkPhase : t * 2.4,
        '#fbbf24',
        true,
      );

      // 7. Draw Live Particles (Glowing Flying Envelopes, Sparks, Smoke, Confetti, Ripples, FloatText)
      for (const p of s.particles) {
        const ratio = p.life / p.maxLife;
        const alpha = Math.max(0, 1 - ratio);
        ctx.save();
        if (p.kind === 'envelope' && p.tx !== undefined && p.ty !== undefined) {
          const ex = p.x + (p.tx - p.x) * ratio;
          const ey = p.y + (p.ty - p.y) * ratio - Math.sin(ratio * Math.PI) * 115;
          ctx.translate(ex, ey);
          ctx.rotate(Math.sin(ratio * Math.PI) * 0.22);
          ctx.fillStyle = `${p.color}55`;
          ctx.beginPath();
          ctx.arc(0, 0, 17, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#ffffff';
          drawRoundedRect(-11, -7, 22, 14, 2.5);
          ctx.fill();
          ctx.strokeStyle = p.color;
          ctx.lineWidth = 1.8;
          ctx.stroke();
          ctx.beginPath();
          ctx.moveTo(-11, -7);
          ctx.lineTo(0, 1.5);
          ctx.lineTo(11, -7);
          ctx.stroke();
        } else if (p.kind === 'ripple') {
          ctx.strokeStyle = p.color;
          ctx.globalAlpha = alpha;
          ctx.lineWidth = 2.8;
          ctx.beginPath();
          ctx.ellipse(p.x, p.y, 16 + ratio * 84, (16 + ratio * 84) * 0.45, 0, 0, Math.PI * 2);
          ctx.stroke();
        } else if (p.kind === 'smoke') {
          ctx.fillStyle = p.color;
          ctx.globalAlpha = alpha * 0.72;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size * (0.8 + ratio * 1.6), 0, Math.PI * 2);
          ctx.fill();
        } else if (p.kind === 'floatText' && p.text) {
          ctx.globalAlpha = alpha;
          ctx.font = 'bold 16px ui-sans-serif, system-ui, sans-serif';
          ctx.textAlign = 'center';
          ctx.fillStyle = '#000000';
          ctx.fillText(p.text, p.x + 1.5, p.y + 1.5);
          ctx.fillStyle = p.color;
          ctx.fillText(p.text, p.x, p.y);
        } else {
          ctx.globalAlpha = alpha;
          ctx.fillStyle = p.color;
          ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
        }
        ctx.restore();
      }

      // 8. High-Voltage Electric Lightning Bolt Flash when triggering CPR!
      if (s.zapFlash > 0) {
        ctx.save();
        ctx.strokeStyle = '#7dd3fc';
        ctx.shadowColor = '#38bdf8';
        ctx.shadowBlur = 18;
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.moveTo(310, 410);
        ctx.lineTo(286, 470);
        ctx.lineTo(334, 515);
        ctx.lineTo(306, 588);
        ctx.stroke();
        ctx.restore();
      }

      // 9. Floating In-World Speech Bubbles
      for (const sp of s.speeches) {
        if (sp.until <= now) continue;
        ctx.save();
        ctx.font = 'bold 12px ui-sans-serif, system-ui, sans-serif';
        const bw = ctx.measureText(sp.text).width + 22;
        ctx.fillStyle = 'rgba(9,13,24,0.92)';
        drawRoundedRect(sp.x - bw / 2, sp.y - 30, bw, 26, 13);
        ctx.fill();
        ctx.strokeStyle = sp.color;
        ctx.lineWidth = 1.6;
        ctx.stroke();
        ctx.fillStyle = '#ffffff';
        ctx.textAlign = 'center';
        ctx.fillText(sp.text, sp.x, sp.y - 13);
        ctx.restore();
      }

      ctx.restore();
      rafId = window.requestAnimationFrame(renderFrame);
    };

    rafId = window.requestAnimationFrame(renderFrame);
    return () => window.cancelAnimationFrame(rafId);
  }, [pushSpeech]);

  const toWorldPoint = (e: React.MouseEvent<HTMLCanvasElement>): Vec2 => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / Math.max(1, rect.width)) * WORLD_W,
      y: ((e.clientY - rect.top) / Math.max(1, rect.height)) * WORLD_H,
    };
  };

  const hitTestZone = (pt: Vec2): GtaZoneId | null => {
    for (const z of ZONES) {
      const r = z.hitRect;
      if (pt.x >= r.x && pt.x <= r.x + r.w && pt.y >= r.y && pt.y <= r.y + r.h) {
        return z.id;
      }
    }
    return null;
  };

  const handleCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const pt = toWorldPoint(e);
    const hit = hitTestZone(pt);
    if (hit) {
      triggerZoneInteraction(hit, false);
    } else {
      playGameSfx('click');
      simRef.current.player.tx = pt.x;
      simRef.current.player.ty = pt.y;
      spawnBurst(pt.x, pt.y, '#fbbf24', 'ripple', 1);
    }
  };

  const handleCanvasMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const pt = toWorldPoint(e);
    const hit = hitTestZone(pt);
    simRef.current.hoverZone = hit;
    e.currentTarget.style.cursor = hit ? 'pointer' : 'crosshair';
  };

  const heatStars = React.useMemo(() => {
    let stars = 1;
    if (enabled) stars += 1;
    if (sentToday > 0 || readyDrafts > 0) stars += 1;
    if (opened7d > 0 || sentToday >= 5) stars += 1;
    if (replied7d > 0) stars += 1;
    return Math.min(5, stars);
  }, [enabled, sentToday, readyDrafts, opened7d, replied7d]);

  return (
    <section
      aria-label="GTA 外贸开放世界 3D 实景舞台"
      className={`relative overflow-hidden border border-[#2a2520] bg-[#0b0e17] text-white shadow-[0_24px_60px_-22px_rgba(12,10,8,0.72)] ${
        expanded ? 'fixed inset-3 z-50 flex flex-col rounded-2xl' : 'rounded-2xl'
      }`}
    >
      <style>{`
        @keyframes gtaMissionZoom {
          0% { opacity: 0; transform: scale(1.3); }
          15% { opacity: 1; transform: scale(1); }
          85% { opacity: 1; transform: scale(1); }
          100% { opacity: 0; transform: scale(0.95); }
        }
        .gta-mission-zoom { animation: gtaMissionZoom 3.2s cubic-bezier(0.22, 1, 0.36, 1) forwards; }
      `}</style>

      {/* ==================== 1. UNIFIED TOP COMMAND BAR ==================== */}
      <div className="relative z-20 flex flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-[#101421]/95 px-4 py-2.5 backdrop-blur-md">
        <div className="flex min-w-0 flex-wrap items-center gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-amber-400 via-orange-500 to-rose-500 font-black text-zinc-950 shadow-md">
            <Gamepad2 className="h-4 w-4" />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-sm font-bold tracking-tight text-white">
              自动开发 · GTA 外贸开放世界
            </h1>
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10.5px] font-semibold ${
                enabled
                  ? 'border-emerald-400/50 bg-emerald-500/20 text-emerald-300'
                  : 'border-amber-400/45 bg-amber-500/20 text-amber-200'
              }`}
            >
              <span className={`h-1.5 w-1.5 rounded-full ${enabled ? 'animate-ping bg-emerald-400' : 'bg-amber-300'}`} />
              {enabled ? 'LIVE WORLD · 自动运转' : '待命 · 可自由巡航交互'}
            </span>
            <span
              className={`hidden items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] sm:inline-flex ${
                mailboxReady
                  ? 'border-sky-400/35 bg-sky-500/15 text-sky-200'
                  : 'border-rose-400/40 bg-rose-500/20 text-rose-200'
              }`}
            >
              <MailCheck className="h-3 w-3" />
              <span className="max-w-[140px] truncate">{mailboxEmail || '未配置发件邮箱'}</span>
            </span>
            {mailboxWarmupText ? (
              <span className="hidden rounded-full border border-white/15 bg-white/5 px-2 py-0.5 text-[10px] text-slate-300 xl:inline-flex">
                {mailboxWarmupText}
              </span>
            ) : null}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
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

          <button
            type="button"
            disabled={pulling}
            onClick={() => triggerZoneInteraction('scout', true)}
            className="inline-flex items-center gap-1 rounded-lg border border-violet-400/40 bg-violet-500/20 px-2.5 py-1.5 text-[11.5px] font-medium text-violet-200 transition-all hover:bg-violet-500/30 disabled:opacity-50"
          >
            <UserPlus className="h-3.5 w-3.5" />
            {pulling ? '领客中…' : '立即补位'}
          </button>

          {pausedCount > 0 ? (
            <button
              type="button"
              onClick={() => triggerZoneInteraction('guard', true)}
              className="inline-flex items-center gap-1 rounded-lg border border-rose-400/50 bg-rose-500/25 px-2.5 py-1.5 text-[11.5px] font-semibold text-rose-100 transition-all hover:bg-rose-500/35"
            >
              <HeartPulse className="h-3.5 w-3.5 animate-pulse" />
              电击放行 ({pausedCount})
            </button>
          ) : null}

          <button
            type="button"
            onClick={() => setTimeOfDay((cur) => (cur === 'sunset' ? 'day' : cur === 'day' ? 'night' : 'sunset'))}
            title="切换 3D 世界光照（黄昏 / 白天 / 霓虹夜）"
            className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-white/5 px-2 py-1.5 text-[11px] text-amber-200 hover:bg-white/15"
          >
            {timeOfDay === 'sunset' ? <Sunset className="h-3.5 w-3.5" /> : timeOfDay === 'day' ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
            <span className="hidden lg:inline">{timeOfDay === 'sunset' ? '黄昏' : timeOfDay === 'day' ? '白天' : '夜景'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              const next = !voiceOn;
              setVoiceOn(next);
              if (next) speakVoiceLine('GTA 外贸城语音播报已开启！', true);
            }}
            className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1.5 text-[11px] font-medium transition-all ${
              voiceOn
                ? 'border-emerald-400/45 bg-emerald-500/20 text-emerald-200'
                : 'border-white/15 bg-white/5 text-slate-400 hover:text-white'
            }`}
          >
            {voiceOn ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
            <span className="hidden xl:inline">{voiceOn ? '语音开' : '静音'}</span>
          </button>

          <button
            type="button"
            onClick={onOpenSettings}
            className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-white/5 px-2 py-1.5 text-[11.5px] font-medium text-slate-200 hover:bg-white/15"
          >
            <Settings2 className="h-3.5 w-3.5" />
            设置
          </button>

          {skinSwitcher}

          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            title={expanded ? '退出全屏' : '全屏沉浸视察'}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-white/15 bg-white/5 text-slate-300 hover:bg-white/15 hover:text-white"
          >
            {expanded ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
          </button>

          <button
            type="button"
            onClick={onRefresh}
            title="刷新实时数据"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-white/15 bg-white/5 text-slate-300 hover:bg-white/15 hover:text-white"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>

          <button
            type="button"
            onClick={() => {
              if (!enabled) {
                playGameSfx('mission');
                showBanner('MISSION STARTED!', '外贸城 4 大中心全员运转', '#34d399');
                speakVoiceLine('自动开发已启动，全体外贸中心开始运转！', voiceOn);
              }
              onToggleRunning();
            }}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold text-white shadow-md transition-all ${
              enabled
                ? 'bg-gradient-to-r from-amber-500 to-orange-600 hover:brightness-110'
                : 'bg-gradient-to-r from-emerald-500 via-teal-500 to-cyan-500 hover:brightness-110'
            }`}
          >
            {enabled ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
            {enabled ? '暂停' : '启动'}
          </button>
        </div>
      </div>

      {/* ==================== 2. HYBRID UE5 3D DIORAMA + 60FPS INTERACTIVE STAGE ==================== */}
      <div className={`relative w-full overflow-hidden bg-[#0a0e18] ${expanded ? 'flex-1' : 'aspect-[16/9] max-h-[580px]'}`}>
        <canvas
          ref={canvasRef}
          onClick={handleCanvasClick}
          onMouseMove={handleCanvasMove}
          className="block h-full w-full select-none"
        />

        {/* -------- Floating Glassmorphism Neon Building Signboards (Exact 3D Alignment) -------- */}
        {/* 1. Top-Left: 客户发现中心 · Lead Discovery (Cyan) */}
        <button
          type="button"
          onClick={() => triggerZoneInteraction('scout', false)}
          className="group absolute left-[3.5%] top-[3.5%] z-10 flex items-center gap-2.5 rounded-xl border border-cyan-400/55 bg-[#071525]/78 px-3 py-1.5 text-left shadow-[0_0_24px_rgba(34,211,238,0.3)] backdrop-blur-md transition-all hover:scale-[1.03] hover:border-cyan-300"
        >
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-cyan-500/20 text-cyan-300">
            <Users className="h-4 w-4" />
          </span>
          <div className="leading-tight">
            <p className="text-xs font-bold text-white">客户发现中心</p>
            <p className="font-mono text-[9.5px] text-cyan-200/80">Lead Discovery</p>
          </div>
          <span className="ml-1 rounded-md border border-cyan-400/40 bg-cyan-500/20 px-2 py-0.5 font-mono text-[11px] font-bold text-cyan-200">
            可领 {poolReadyCount}
          </span>
        </button>

        {/* 2. Top-Center: AI 开发信中心 · Outreach Studio (Violet) */}
        <button
          type="button"
          onClick={() => triggerZoneInteraction('drafter', false)}
          className="group absolute left-[37.5%] top-[3.5%] z-10 flex items-center gap-2.5 rounded-xl border border-violet-400/55 bg-[#160d29]/80 px-3 py-1.5 text-left shadow-[0_0_24px_rgba(167,139,250,0.32)] backdrop-blur-md transition-all hover:scale-[1.03] hover:border-violet-300"
        >
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-violet-500/20 text-violet-300">
            <Mail className="h-4 w-4" />
          </span>
          <div className="leading-tight">
            <p className="text-xs font-bold text-white">AI 开发信中心</p>
            <p className="font-mono text-[9.5px] text-violet-200/80">Outreach Studio</p>
          </div>
          <span className="ml-1 rounded-md border border-violet-400/40 bg-violet-500/20 px-2 py-0.5 font-mono text-[11px] font-bold text-violet-200">
            就绪 {readyDrafts} · 发 {sentToday}/{dailyLimit}
          </span>
        </button>

        {/* 3. Bottom-Left: 跟进处理中心 · Follow-up Desk (Rose) + Direct CPR Action Button */}
        <div className="absolute left-[8%] top-[56%] z-10 flex flex-col items-start gap-2">
          <button
            type="button"
            onClick={() => triggerZoneInteraction('guard', false)}
            className={`group flex items-center gap-2.5 rounded-xl border px-3 py-1.5 text-left backdrop-blur-md transition-all hover:scale-[1.03] ${
              totalNeedsAttention > 0
                ? 'border-rose-400/75 bg-[#290b16]/82 shadow-[0_0_28px_rgba(244,63,94,0.45)]'
                : 'border-rose-400/45 bg-[#1e0c14]/78 shadow-[0_0_20px_rgba(244,63,94,0.22)]'
            }`}
          >
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-rose-500/25 text-rose-300">
              <Headphones className="h-4 w-4" />
            </span>
            <div className="leading-tight">
              <p className="text-xs font-bold text-white">跟进处理中心</p>
              <p className="font-mono text-[9.5px] text-rose-200/80">Follow-up Desk</p>
            </div>
            <span
              className={`ml-1 rounded-md px-2 py-0.5 font-mono text-[11px] font-bold ${
                totalNeedsAttention > 0
                  ? 'animate-pulse bg-rose-500 text-white'
                  : 'border border-emerald-400/40 bg-emerald-500/20 text-emerald-200'
              }`}
            >
              {totalNeedsAttention > 0 ? `⚡ 急救 ${totalNeedsAttention}` : '🛡️ 0 异常'}
            </span>
          </button>

          {totalNeedsAttention > 0 ? (
            <button
              type="button"
              onClick={() => triggerZoneInteraction('guard', true)}
              className="inline-flex items-center gap-1.5 rounded-full border border-rose-300/60 bg-gradient-to-r from-rose-600 via-red-500 to-rose-600 px-3.5 py-1 text-[11.5px] font-bold text-white shadow-[0_0_22px_rgba(244,63,94,0.65)] transition-transform hover:scale-105"
            >
              <Zap className="h-3.5 w-3.5 fill-amber-300 text-amber-300" />
              点击一键电击放行
            </button>
          ) : null}
        </div>

        {/* 4. Right: 出运与订单中心 · Shipping & Orders (Emerald) */}
        <div className="absolute right-[3%] top-[22%] z-10 hidden flex-col items-end gap-1.5 sm:flex">
          <button
            type="button"
            onClick={() => triggerZoneInteraction('sentinel', false)}
            className="flex items-center gap-2.5 rounded-xl border border-emerald-400/55 bg-[#07211a]/82 px-3 py-1.5 text-left shadow-[0_0_26px_rgba(16,185,129,0.34)] backdrop-blur-md transition-all hover:scale-[1.03] hover:border-emerald-300"
          >
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-emerald-500/25 text-emerald-300">
              <Truck className="h-4 w-4" />
            </span>
            <div className="leading-tight">
              <p className="text-xs font-bold text-white">出运与订单中心</p>
              <p className="font-mono text-[9.5px] text-emerald-200/80">Shipping & Orders</p>
            </div>
            <span className="ml-1 rounded-md border border-emerald-400/40 bg-emerald-500/20 px-2 py-0.5 font-mono text-[11px] font-bold text-emerald-200">
              回信 {replied7d}
            </span>
          </button>

          <div className="flex flex-col items-end gap-1 text-[10.5px] font-semibold">
            <span className="rounded-lg border border-amber-400/45 bg-amber-500/20 px-2.5 py-0.5 text-amber-100 backdrop-blur-md">
              ✉️ 近7天送达 {sent7d}
            </span>
            <span className="rounded-lg border border-sky-400/45 bg-sky-500/20 px-2.5 py-0.5 text-sky-100 backdrop-blur-md">
              👀 已打开 {opened7d}
            </span>
            <span className="rounded-lg border border-emerald-400/45 bg-emerald-500/20 px-2.5 py-0.5 text-emerald-100 backdrop-blur-md">
              🚢 捕获回信 {replied7d}
            </span>
          </div>
        </div>

        {/* Top-Right Compact GTA Status HUD */}
        <div className="pointer-events-none absolute right-3 top-3 z-10">
          <div className="rounded-xl border border-white/20 bg-black/62 px-3 py-1.5 text-right backdrop-blur-md">
            <div className="font-mono text-xl font-black leading-none text-emerald-400">
              {String(sentToday).padStart(2, '0')}
              <span className="text-sm text-emerald-200/80">/{dailyLimit}</span>
              <span className="ml-1 text-[10px] font-bold tracking-widest text-emerald-300">SENT</span>
            </div>
            <div className="mt-1 flex items-center justify-end gap-1">
              {Array.from({ length: 5 }).map((_, i) => (
                <Star
                  key={i}
                  className={`h-3 w-3 ${
                    i < heatStars ? 'fill-amber-400 text-amber-300 drop-shadow-[0_0_6px_rgba(251,191,36,0.95)]' : 'text-white/25'
                  }`}
                />
              ))}
            </div>
          </div>
        </div>

        {/* Center Mission Passed / Action Banner */}
        {missionBanner ? (
          <div className="gta-mission-zoom pointer-events-none absolute inset-0 z-30 flex items-center justify-center px-4 text-center">
            <div
              className="rounded-2xl border bg-black/78 px-8 py-4 backdrop-blur-md"
              style={{ borderColor: `${missionBanner.accent}99`, boxShadow: `0 0 48px ${missionBanner.accent}55` }}
            >
              <p className="font-mono text-3xl font-black italic tracking-wider" style={{ color: missionBanner.accent }}>
                {missionBanner.title}
              </p>
              <p className="mt-1 text-sm font-semibold text-white">{missionBanner.sub}</p>
            </div>
          </div>
        ) : null}

        {/* Bottom-Left Interactive Quick-Jump Department Pills */}
        <div className="absolute bottom-3 left-3 z-20 flex flex-wrap items-center gap-1.5">
          {ZONES.map((z) => {
            const isCur = activeZone === z.id;
            return (
              <button
                key={z.id}
                type="button"
                onClick={() => triggerZoneInteraction(z.id, z.id === 'guard')}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-bold backdrop-blur-md transition-all ${
                  isCur
                    ? 'scale-105 border-amber-400 bg-black/82 text-amber-300 shadow-[0_0_16px_rgba(251,191,36,0.45)]'
                    : 'border-white/20 bg-black/62 text-white/90 hover:border-white/50 hover:bg-black/80'
                }`}
              >
                <span className="h-2 w-2 rounded-full" style={{ backgroundColor: z.accent }} />
                {z.name.replace('中心', '')}
              </button>
            );
          })}
          <span className="hidden rounded-lg border border-white/15 bg-black/58 px-2.5 py-1.5 font-mono text-[10px] text-slate-300 backdrop-blur-md xl:inline">
            WASD / 点击地面巡航 · 点击建筑语音互动
          </span>
        </div>

        {/* Bottom-Right Live Cinematic Subtitle Box */}
        <div className="pointer-events-none absolute bottom-3 right-3 z-10 max-w-md rounded-xl border border-white/15 bg-black/72 px-3.5 py-2 text-right backdrop-blur-md">
          <p className="text-xs font-semibold leading-5 text-white">{subtitle}</p>
        </div>
      </div>

      {/* ==================== 3. LIVE RADIO FOOTER ==================== */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 bg-[#0d111b] px-4 py-2 text-[11px] text-slate-300">
        <div className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden">
          <span className="inline-flex shrink-0 items-center gap-1.5 font-mono text-[10px] font-bold tracking-wider text-amber-300">
            <Activity className="h-3.5 w-3.5 text-emerald-400" />
            LIVE RADIO
          </span>
          <span className="truncate">
            {signals[0] ? `[${signals[0].agent}] ${signals[0].message}` : '无线电在线 · 点击场景里任意霓虹中心或用 WASD 走过去即可触发语音汇报与特效'}
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {replied7d > 0 ? (
            <span className="inline-flex items-center gap-1 rounded-md bg-emerald-500/20 px-2 py-0.5 text-[10.5px] font-semibold text-emerald-300">
              <Sparkles className="h-3 w-3" />
              7天回信 {replied7d} 封
            </span>
          ) : null}
          {totalNeedsAttention > 0 && onSelectQueueFilter ? (
            <button
              type="button"
              onClick={() => triggerZoneInteraction('guard', true)}
              className="rounded-md border border-rose-400/40 bg-rose-500/20 px-2 py-0.5 text-[10.5px] font-semibold text-rose-200 hover:bg-rose-500/30"
            >
              ⚡ 定位下方 {totalNeedsAttention} 位待抢救客户 ↓
            </button>
          ) : null}
        </div>
      </div>
    </section>
  );
}
