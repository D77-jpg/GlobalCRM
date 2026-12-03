import * as React from 'react';
import {
  Activity,
  Gamepad2,
  HeartPulse,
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
  UserPlus,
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

interface ZoneDef {
  id: GtaZoneId;
  name: string;
  role: string;
  x: number; // logical world coords (0..1120)
  y: number; // logical world coords (0..540)
  w: number;
  h: number;
  accent: string;
  agentPos: Vec2;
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
  kind: 'spark' | 'smoke' | 'confetti' | 'ripple' | 'envelope' | 'lightning' | 'floatText';
  text?: string;
  tx?: number;
  ty?: number;
}

interface Courier {
  x: number;
  y: number;
  from: Vec2;
  to: Vec2;
  t: number;
  speed: number;
  color: string;
  carrying: 'lead' | 'mail' | 'reply';
}

interface Truck {
  x: number;
  y: number;
  vx: number;
  color: string;
}

interface FloatingSpeech {
  x: number;
  y: number;
  text: string;
  color: string;
  until: number;
}

const WORLD_W = 1120;
const WORLD_H = 540;

const ZONES: ZoneDef[] = [
  {
    id: 'scout',
    name: '扫客呼叫中心',
    role: '扫客哥 Scout',
    x: 44,
    y: 44,
    w: 290,
    h: 184,
    accent: '#38bdf8',
    agentPos: { x: 188, y: 150 },
  },
  {
    id: 'drafter',
    name: '海景 AI 写信总部',
    role: '写信哥 Drafter',
    x: 378,
    y: 40,
    w: 320,
    h: 192,
    accent: '#a78bfa',
    agentPos: { x: 538, y: 148 },
  },
  {
    id: 'guard',
    name: '失联抢救 ICU',
    role: '抢救哥 Guard',
    x: 56,
    y: 304,
    w: 306,
    h: 184,
    accent: '#fb7185',
    agentPos: { x: 208, y: 406 },
  },
  {
    id: 'sentinel',
    name: '黄金集装箱港口',
    role: '码头哨兵 Sentinel',
    x: 744,
    y: 66,
    w: 342,
    h: 416,
    accent: '#34d399',
    agentPos: { x: 842, y: 296 },
  },
];

/* ------------------------------------------------------------------ */
/* Procedural Web Audio SFX + Web Speech Chinese Voice Engine         */
/* ------------------------------------------------------------------ */

function playGameSfx(kind: 'step' | 'ring' | 'send' | 'zap' | 'horn' | 'mission' | 'click') {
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
    utter.volume = 0.88;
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
  const containerRef = React.useRef<HTMLDivElement | null>(null);

  const [timeOfDay, setTimeOfDay] = React.useState<TimeOfDay>('sunset');
  const [voiceOn, setVoiceOn] = React.useState(true);
  const [expanded, setExpanded] = React.useState(false);
  const [activeZone, setActiveZone] = React.useState<GtaZoneId>('drafter');
  const [subtitle, setSubtitle] = React.useState<string>('欢迎来到 GTA 外贸城！用 WASD / 方向键 或直接点击地面操控主角巡视，点击建筑触发真实交互与语音！');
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
  const sentToday = pipe?.sentToday ?? 0;
  const dailyLimit = pipe?.dailyLimit ?? 15;
  const readyDrafts = pipe?.readyToSend ?? 0;
  const draftingCount = pipe?.drafting ?? 0;

  // Live mutable world simulation state (60fps ref, zero React re-render overhead!)
  const simRef = React.useRef({
    player: { x: 468, y: 274, tx: 468, ty: 274, facing: 1, walkPhase: 0, moving: false },
    keys: { w: false, a: false, s: false, d: false },
    particles: [] as Particle[],
    couriers: [] as Courier[],
    trucks: [
      { x: 180, y: 266, vx: 38, color: '#0284c7' },
      { x: 640, y: 282, vx: -34, color: '#f59e0b' },
    ] as Truck[],
    speeches: [] as FloatingSpeech[],
    shipX: 980,
    planeX: -120,
    craneAngle: 0,
    shakeTime: 0,
    hoverZone: null as GtaZoneId | null,
    lastZoneProximity: null as GtaZoneId | null,
    tickAcc: 0,
  });

  // Latest live metrics ref for the 60fps canvas loop
  const metricsRef = React.useRef({
    enabled,
    autoPull,
    minScore,
    pausedCount,
    totalNeedsAttention,
    poolReadyCount,
    replied7d,
    sentToday,
    dailyLimit,
    readyDrafts,
    draftingCount,
    timeOfDay,
    voiceOn,
    activeZone,
    mailboxReady: Boolean(mailboxReady),
  });
  metricsRef.current = {
    enabled,
    autoPull,
    minScore,
    pausedCount,
    totalNeedsAttention,
    poolReadyCount,
    replied7d,
    sentToday,
    dailyLimit,
    readyDrafts,
    draftingCount,
    timeOfDay,
    voiceOn,
    activeZone,
    mailboxReady: Boolean(mailboxReady),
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
      arr.push({ x, y, vx: 0, vy: -32, life: 0, maxLife: 1.8, size: 13, color, kind: 'floatText', text });
      return;
    }
    if (kind === 'ripple') {
      arr.push({ x, y, vx: 0, vy: 0, life: 0, maxLife: 0.9, size: 12, color, kind: 'ripple' });
      return;
    }
    for (let i = 0; i < count; i += 1) {
      const ang = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.4;
      const spd = 45 + Math.random() * 140;
      arr.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - (kind === 'confetti' ? 60 : 20),
        life: 0,
        maxLife: 0.65 + Math.random() * 0.75,
        size: kind === 'confetti' ? 5 : 3 + Math.random() * 3,
        color,
        kind,
      });
    }
  }, []);

  const spawnEnvelopeFlight = React.useCallback((fromX: number, fromY: number, toX: number, toY: number, color = '#fbbf24') => {
    simRef.current.particles.push({
      x: fromX,
      y: fromY,
      vx: 0,
      vy: 0,
      tx: toX,
      ty: toY,
      life: 0,
      maxLife: 1.35,
      size: 10,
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

      // Move player over near the zone
      simRef.current.player.tx = Math.min(WORLD_W - 80, Math.max(80, z.agentPos.x));
      simRef.current.player.ty = Math.min(WORLD_H - 50, Math.max(80, z.agentPos.y + 62));

      if (zoneId === 'scout') {
        playGameSfx('ring');
        spawnBurst(z.agentPos.x, z.agentPos.y, '#38bdf8', 'ripple', 1);
        spawnBurst(z.agentPos.x, z.agentPos.y - 12, '#38bdf8', 'spark', 16);
        const line = m.poolReadyCount > 0
          ? `扫客哥汇报：线索池还有 ${m.poolReadyCount} 位高分买家，马上给你抓进第 1 封工位！`
          : `扫客哥汇报：线索池暂时空仓，新线索只要达到 ${m.minScore} 分我就自动领入！`;
        setSubtitle(`【扫客哥】${line}`);
        pushSpeech(z.agentPos.x, z.agentPos.y - 36, '📞 正在狂扫高分买家！', '#38bdf8');
        speakVoiceLine(line, m.voiceOn);
        if (executeAction) {
          showBanner('SCOUT DEPLOYED!', '扫客哥已冲入线索池拉新客', '#38bdf8');
          onPullProspects();
        }
      } else if (zoneId === 'drafter') {
        playGameSfx('send');
        spawnEnvelopeFlight(z.agentPos.x, z.agentPos.y - 10, 930, 190, '#a78bfa');
        spawnEnvelopeFlight(z.agentPos.x + 20, z.agentPos.y, 960, 270, '#fbbf24');
        spawnBurst(z.agentPos.x, z.agentPos.y - 12, '#a78bfa', 'spark', 16);
        const line = `写信哥汇报：海景工位已就绪 ${m.readyDrafts} 封定制英文信，今日已发出 ${m.sentToday} 封，正在按买方时区错峰投递！`;
        setSubtitle(`【写信哥】${line}`);
        pushSpeech(z.agentPos.x, z.agentPos.y - 38, '✉️ 手搓定制开发信发射！', '#c084fc');
        speakVoiceLine(line, m.voiceOn);
        if (executeAction) {
          onSelectQueueFilter?.('all');
        }
      } else if (zoneId === 'guard') {
        playGameSfx('zap');
        simRef.current.shakeTime = 0.35;
        spawnBurst(z.agentPos.x, z.agentPos.y - 10, '#38bdf8', 'spark', 28);
        spawnBurst(z.agentPos.x, z.agentPos.y - 10, '#fbbf24', 'spark', 20);
        spawnBurst(z.agentPos.x, z.agentPos.y - 35, '#34d399', 'floatText', 1, '⚡ CPR 除颤放行!');
        const line = m.totalNeedsAttention > 0
          ? `抢救哥急报：${m.totalNeedsAttention} 位客户在抢救室卡住了！电击除颤已充电，随时可以放行！`
          : '抢救哥汇报：抢救室今天 0 位卡壳，4 条红线护栏一切正常！';
        setSubtitle(`【抢救哥】${line}`);
        pushSpeech(z.agentPos.x, z.agentPos.y - 40, m.totalNeedsAttention > 0 ? `⚡ 抢救 ${m.totalNeedsAttention} 位客户！` : '🛡️ 4 红线绿灯安全', '#fb7185');
        speakVoiceLine(line, m.voiceOn);
        if (executeAction) {
          onSelectQueueFilter?.('action_needed');
          if (m.pausedCount > 0) {
            showBanner('⚡ CPR RESCUE!', `已定位并准备抢救 ${m.pausedCount} 位暂停客户`, '#fb7185');
            onForceResumePaused();
          }
        }
      } else {
        playGameSfx('horn');
        spawnBurst(860, 220, '#fbbf24', 'confetti', 26);
        spawnBurst(910, 260, '#34d399', 'confetti', 24);
        const line = m.replied7d > 0
          ? `码头哨兵捷报：近 7 天捕获 ${m.replied7d} 封真实客户回信！已毫秒级停发并送入双语邮件中心，准备出大货！`
          : `码头哨兵汇报：货轮已靠岸待命，今日发出 ${m.sentToday} 封，客户一旦回信立刻鸣笛停表！`;
        setSubtitle(`【码头哨兵】${line}`);
        pushSpeech(z.agentPos.x, z.agentPos.y - 38, m.replied7d > 0 ? `🚢 捕获 ${m.replied7d} 封回信！` : '🚢 港口 24h 监听中', '#34d399');
        speakVoiceLine(line, m.voiceOn);
        if (m.replied7d > 0 || executeAction) {
          showBanner(
            m.replied7d > 0 ? 'INQUIRY PASSED!' : 'PORT SENTINEL ACTIVE',
            m.replied7d > 0 ? `捕获 ${m.replied7d} 封真实回信 · 自动转人工跟单` : '海港哨兵每 15 秒扫描收件箱',
            '#34d399',
          );
        }
      }
    },
    [onForceResumePaused, onPullProspects, onSelectQueueFilter, pushSpeech, showBanner, spawnBurst, spawnEnvelopeFlight],
  );

  // Keyboard WASD / Arrow movement for the playable Sales Boss character
  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      const k = e.key.toLowerCase();
      if (k === 'w' || e.key === 'ArrowUp') { simRef.current.keys.w = true; }
      if (k === 's' || e.key === 'ArrowDown') { simRef.current.keys.s = true; }
      if (k === 'a' || e.key === 'ArrowLeft') { simRef.current.keys.a = true; }
      if (k === 'd' || e.key === 'ArrowRight') { simRef.current.keys.d = true; }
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

  // Main 60FPS Living World Canvas Engine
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

    const drawCharacter = (
      x: number,
      y: number,
      shirtColor: string,
      hairColor: string,
      label: string,
      phase: number,
      action: 'phone' | 'type' | 'cpr' | 'wave' | 'boss',
      badgeColor: string,
    ) => {
      const bob = Math.sin(phase) * (action === 'boss' ? 2.5 : 1.6);
      ctx.save();
      ctx.translate(x, y);

      // Ground shadow
      ctx.fillStyle = 'rgba(0,0,0,0.38)';
      ctx.beginPath();
      ctx.ellipse(0, 14, 14, 6, 0, 0, Math.PI * 2);
      ctx.fill();

      // Boss glowing selection ring under feet
      if (action === 'boss') {
        ctx.strokeStyle = 'rgba(251,191,36,0.9)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.ellipse(0, 14, 19 + Math.sin(phase * 1.4) * 2, 8, 0, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Legs
      const legSwing = Math.sin(phase * 1.6) * (action === 'boss' ? 4 : 1);
      ctx.fillStyle = '#1e293b';
      drawRoundedRect(-7, 2 + legSwing * 0.4, 5.5, 12, 2);
      ctx.fill();
      drawRoundedRect(1.5, 2 - legSwing * 0.4, 5.5, 12, 2);
      ctx.fill();

      // Torso (rolled-sleeve trade shirt / vest)
      ctx.fillStyle = shirtColor;
      drawRoundedRect(-10, -14 + bob, 20, 18, 5);
      ctx.fill();
      ctx.strokeStyle = 'rgba(15,23,42,0.35)';
      ctx.lineWidth = 1;
      ctx.stroke();

      // Tie or Stethoscope detail
      if (action === 'cpr') {
        ctx.strokeStyle = '#e2e8f0';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(0, -10 + bob, 6, 0.2, Math.PI - 0.2);
        ctx.stroke();
      } else if (action === 'boss') {
        ctx.fillStyle = '#f59e0b';
        ctx.fillRect(-1.5, -13 + bob, 3, 11);
      }

      // Animated Arms
      ctx.strokeStyle = '#f3c6a5';
      ctx.lineWidth = 4;
      ctx.lineCap = 'round';
      if (action === 'phone') {
        // Dual wielding TWO telephones to both ears!!
        ctx.beginPath();
        ctx.moveTo(-9, -8 + bob);
        ctx.lineTo(-14, -20 + Math.sin(phase * 2.5) * 2);
        ctx.moveTo(9, -8 + bob);
        ctx.lineTo(14, -20 - Math.sin(phase * 2.5) * 2);
        ctx.stroke();
        // Two phone handsets
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(-18, -26 + bob, 5, 10);
        ctx.fillRect(13, -26 + bob, 5, 10);
      } else if (action === 'type') {
        // Rapidly typing on keyboard
        ctx.beginPath();
        ctx.moveTo(-9, -6 + bob);
        ctx.lineTo(-4, -1 + Math.sin(phase * 8) * 2.5);
        ctx.moveTo(9, -6 + bob);
        ctx.lineTo(4, -1 - Math.sin(phase * 8) * 2.5);
        ctx.stroke();
      } else if (action === 'cpr') {
        // Pumping CPR on smoking laptop
        const pump = Math.abs(Math.sin(phase * 4)) * 5;
        ctx.beginPath();
        ctx.moveTo(-9, -8 + bob);
        ctx.lineTo(-3, 2 + pump);
        ctx.moveTo(9, -8 + bob);
        ctx.lineTo(3, 2 + pump);
        ctx.stroke();
      } else if (action === 'wave') {
        ctx.beginPath();
        ctx.moveTo(-9, -8 + bob);
        ctx.lineTo(-14, -2 + bob);
        ctx.moveTo(9, -8 + bob);
        ctx.lineTo(15, -22 + Math.sin(phase * 3) * 4);
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.moveTo(-9, -8 + bob);
        ctx.lineTo(-12, 1 - legSwing * 0.6);
        ctx.moveTo(9, -8 + bob);
        ctx.lineTo(12, 1 + legSwing * 0.6);
        ctx.stroke();
      }

      // Head
      ctx.fillStyle = '#f5cba7';
      ctx.beginPath();
      ctx.arc(0, -22 + bob, 8.5, 0, Math.PI * 2);
      ctx.fill();

      // Hair
      ctx.fillStyle = hairColor;
      ctx.beginPath();
      ctx.arc(0, -24.5 + bob, 8.5, Math.PI, Math.PI * 2);
      ctx.fill();

      // Eyes
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(-3.5, -23 + bob, 2, 2);
      ctx.fillRect(1.5, -23 + bob, 2, 2);

      // Nameplate Tag above head
      ctx.font = 'bold 10px ui-sans-serif, system-ui, sans-serif';
      const tw = ctx.measureText(label).width + 12;
      ctx.fillStyle = 'rgba(9,13,24,0.82)';
      drawRoundedRect(-tw / 2, -45 + bob, tw, 16, 8);
      ctx.fill();
      ctx.strokeStyle = badgeColor;
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.fillText(label, 0, -33.5 + bob);

      ctx.restore();
    };

    const renderFrame = (now: number) => {
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;
      const t = now / 1000;
      const s = simRef.current;
      const m = metricsRef.current;

      // Sync canvas backing size with DPR for razor-sharp visuals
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
      // 1. Update playable Boss character (WASD overrides click target)
      const moveSpeed = 185;
      let dx = 0;
      let dy = 0;
      if (s.keys.w) dy -= 1;
      if (s.keys.s) dy += 1;
      if (s.keys.a) dx -= 1;
      if (s.keys.d) dx += 1;
      if (dx !== 0 || dy !== 0) {
        const len = Math.hypot(dx, dy);
        s.player.x = Math.max(36, Math.min(WORLD_W - 60, s.player.x + (dx / len) * moveSpeed * dt));
        s.player.y = Math.max(46, Math.min(WORLD_H - 36, s.player.y + (dy / len) * moveSpeed * dt));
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

      // Check proximity trigger when player walks near a department
      let nearZone: GtaZoneId | null = null;
      for (const z of ZONES) {
        if (Math.hypot(s.player.x - z.agentPos.x, s.player.y - z.agentPos.y) < 92) {
          nearZone = z.id;
          break;
        }
      }
      if (nearZone && nearZone !== s.lastZoneProximity) {
        s.lastZoneProximity = nearZone;
        setActiveZone(nearZone);
        if (nearZone === 'scout') pushSpeech(ZONES[0].agentPos.x, ZONES[0].agentPos.y - 38, `老板好！池内还有 ${m.poolReadyCount} 个买家`, '#38bdf8');
        if (nearZone === 'drafter') pushSpeech(ZONES[1].agentPos.x, ZONES[1].agentPos.y - 38, `正在手搓英文信，已就绪 ${m.readyDrafts} 封！`, '#a78bfa');
        if (nearZone === 'guard') pushSpeech(ZONES[2].agentPos.x, ZONES[2].agentPos.y - 38, m.totalNeedsAttention > 0 ? `老板快点我放行 ${m.totalNeedsAttention} 位客户！` : '红线护栏一切正常！', '#fb7185');
        if (nearZone === 'sentinel') pushSpeech(ZONES[3].agentPos.x, ZONES[3].agentPos.y - 38, `7天回信 ${m.replied7d} 封，港口全速运转！`, '#34d399');
      } else if (!nearZone) {
        s.lastZoneProximity = null;
      }

      // 2. Update trucks, cargo ship, cargo plane, crane
      for (const tr of s.trucks) {
        tr.x += tr.vx * dt;
        if (tr.vx > 0 && tr.x > 730) tr.x = -70;
        if (tr.vx < 0 && tr.x < -70) tr.x = 730;
      }
      s.shipX = 965 + Math.sin(t * 0.45) * 18;
      s.planeX += dt * 42;
      if (s.planeX > WORLD_W + 160) s.planeX = -160;
      s.craneAngle = Math.sin(t * 0.9) * 14;

      // 3. Periodic living autonomous world events (couriers running leads, flying emails, smoking ICU!)
      s.tickAcc += dt;
      if (s.tickAcc > (m.enabled ? 1.15 : 2.1)) {
        s.tickAcc = 0;
        // Spawn a walking courier carrying a lead from Scout -> Drafter
        if (s.couriers.length < 4 && (m.autoPull || m.poolReadyCount > 0)) {
          s.couriers.push({
            x: 325,
            y: 165,
            from: { x: 325, y: 165 },
            to: { x: 392, y: 165 },
            t: 0,
            speed: 0.55,
            color: '#38bdf8',
            carrying: 'lead',
          });
        }
        // Launch glowing email envelope from Drafter -> Harbor Cargo Ship
        if (m.enabled || m.readyDrafts > 0 || m.sentToday > 0) {
          s.particles.push({
            x: 642,
            y: 138,
            vx: 0,
            vy: 0,
            tx: 970,
            ty: 180 + Math.random() * 140,
            life: 0,
            maxLife: 1.5,
            size: 10,
            color: m.enabled ? '#fbbf24' : '#a78bfa',
            kind: 'envelope',
          });
        }
        // Smoking & sparking laptop in Guard ICU when paused/action needed > 0!
        if (m.totalNeedsAttention > 0) {
          s.particles.push({
            x: 168 + (Math.random() - 0.5) * 18,
            y: 394,
            vx: (Math.random() - 0.5) * 18,
            vy: -28 - Math.random() * 20,
            life: 0,
            maxLife: 1.4,
            size: 10 + Math.random() * 7,
            color: 'rgba(148,163,184,0.45)',
            kind: 'smoke',
          });
          s.particles.push({
            x: 170,
            y: 398,
            vx: (Math.random() - 0.5) * 90,
            vy: -40 - Math.random() * 50,
            life: 0,
            maxLife: 0.45,
            size: 3,
            color: '#38bdf8',
            kind: 'spark',
          });
        }
      }

      // Update couriers
      for (let i = s.couriers.length - 1; i >= 0; i -= 1) {
        const c = s.couriers[i];
        c.t += dt * c.speed;
        c.x = c.from.x + (c.to.x - c.from.x) * c.t;
        c.y = c.from.y + (c.to.y - c.from.y) * c.t + Math.sin(c.t * Math.PI * 6) * 2.5;
        if (c.t >= 1) s.couriers.splice(i, 1);
      }

      // Update particles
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
          if (p.kind === 'confetti') p.vy += 180 * dt;
        }
      }

      if (s.shakeTime > 0) s.shakeTime = Math.max(0, s.shakeTime - dt);

      // --- DRAW WORLD ---
      ctx.save();
      ctx.scale(scaleX, scaleY);
      if (s.shakeTime > 0) {
        const mag = s.shakeTime * 18;
        ctx.translate((Math.random() - 0.5) * mag, (Math.random() - 0.5) * mag);
      }

      // 1. Sky / Ground Palette based on TimeOfDay (GTA VI Vice Sunset / Sunny Day / Neon Night)
      const groundBg =
        m.timeOfDay === 'sunset'
          ? ['#292234', '#382a3d', '#242938']
          : m.timeOfDay === 'day'
            ? ['#e8dfd1', '#dfd4c3', '#d4c8b4']
            : ['#0b1020', '#10182b', '#090d1a'];
      const gGrad = ctx.createLinearGradient(0, 0, WORLD_W, WORLD_H);
      gGrad.addColorStop(0, groundBg[0]);
      gGrad.addColorStop(0.55, groundBg[1]);
      gGrad.addColorStop(1, groundBg[2]);
      ctx.fillStyle = gGrad;
      ctx.fillRect(0, 0, WORLD_W, WORLD_H);

      // Subtle architectural concrete plaza grid
      ctx.strokeStyle = m.timeOfDay === 'day' ? 'rgba(120,100,75,0.12)' : 'rgba(255,255,255,0.045)';
      ctx.lineWidth = 1;
      for (let gx = 0; gx < 760; gx += 38) {
        ctx.beginPath();
        ctx.moveTo(gx, 0);
        ctx.lineTo(gx, WORLD_H);
        ctx.stroke();
      }
      for (let gy = 0; gy < WORLD_H; gy += 38) {
        ctx.beginPath();
        ctx.moveTo(0, gy);
        ctx.lineTo(760, gy);
        ctx.stroke();
      }

      // 2. Coastal Harbor Ocean (Right Side · Living Animated Waves!)
      const oceanGrad = ctx.createLinearGradient(760, 0, WORLD_W, WORLD_H);
      if (m.timeOfDay === 'sunset') {
        oceanGrad.addColorStop(0, '#0c4a6e');
        oceanGrad.addColorStop(0.55, '#1d4ed8');
        oceanGrad.addColorStop(1, '#c2410c');
      } else if (m.timeOfDay === 'day') {
        oceanGrad.addColorStop(0, '#0284c7');
        oceanGrad.addColorStop(1, '#0ea5e9');
      } else {
        oceanGrad.addColorStop(0, '#061326');
        oceanGrad.addColorStop(1, '#0c2340');
      }
      ctx.fillStyle = oceanGrad;
      ctx.fillRect(852, 0, WORLD_W - 852, WORLD_H);

      // Animated shimmering water wave crests
      ctx.strokeStyle = m.timeOfDay === 'sunset' ? 'rgba(253,186,116,0.34)' : 'rgba(255,255,255,0.24)';
      ctx.lineWidth = 2;
      for (let wy = 24; wy < WORLD_H; wy += 32) {
        const shift = Math.sin(t * 1.6 + wy * 0.08) * 14;
        ctx.beginPath();
        ctx.moveTo(868 + shift, wy);
        ctx.quadraticCurveTo(920 + shift, wy - 5, 968 + shift, wy);
        ctx.moveTo(1000 - shift, wy + 12);
        ctx.quadraticCurveTo(1050 - shift, wy + 7, 1098 - shift, wy + 12);
        ctx.stroke();
      }

      // Quay concrete dock edge
      ctx.fillStyle = m.timeOfDay === 'day' ? '#cbd5e1' : '#334155';
      ctx.fillRect(740, 0, 114, WORLD_H);
      ctx.fillStyle = '#f59e0b';
      for (let sy = 8; sy < WORLD_H; sy += 26) {
        ctx.fillRect(848, sy, 4, 14);
      }

      // 3. Central Boulevard Road + Moving Container Trucks!
      ctx.fillStyle = m.timeOfDay === 'day' ? '#475569' : '#1e293b';
      ctx.fillRect(0, 248, 742, 46);
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 2;
      ctx.setLineDash([14, 12]);
      ctx.beginPath();
      ctx.moveTo(0, 271);
      ctx.lineTo(740, 271);
      ctx.stroke();
      ctx.setLineDash([]);

      // Palm Trees along Coastal Boulevard (GTA VI Vice vibe!)
      const palms = [
        { x: 356, y: 242 },
        { x: 716, y: 242 },
        { x: 390, y: 312 },
        { x: 716, y: 312 },
      ];
      for (const p of palms) {
        ctx.strokeStyle = '#78350f';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y + 12);
        ctx.quadraticCurveTo(p.x + 3, p.y - 4, p.x + Math.sin(t * 1.4 + p.x) * 2, p.y - 14);
        ctx.stroke();
        ctx.fillStyle = m.timeOfDay === 'night' ? '#065f46' : '#16a34a';
        for (let a = 0; a < 5; a += 1) {
          const ang = (a * Math.PI * 2) / 5 + Math.sin(t * 1.2 + p.x) * 0.08;
          ctx.beginPath();
          ctx.ellipse(p.x + Math.cos(ang) * 9, p.y - 15 + Math.sin(ang) * 5, 9, 3.2, ang, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Draw driving logistics trucks on the road
      for (const tr of s.trucks) {
        ctx.save();
        ctx.translate(tr.x, tr.y);
        ctx.fillStyle = 'rgba(0,0,0,0.35)';
        ctx.fillRect(-24, 6, 48, 6);
        ctx.fillStyle = tr.color;
        drawRoundedRect(-24, -10, 34, 16, 3);
        ctx.fill();
        ctx.fillStyle = '#f8fafc';
        drawRoundedRect(10, -7, 12, 13, 2);
        ctx.fill();
        // Headlight beams at night/sunset
        if (m.timeOfDay !== 'day') {
          ctx.fillStyle = 'rgba(254,240,138,0.28)';
          ctx.beginPath();
          if (tr.vx > 0) {
            ctx.moveTo(22, -2);
            ctx.lineTo(66, -12);
            ctx.lineTo(66, 10);
          } else {
            ctx.moveTo(-24, -2);
            ctx.lineTo(-68, -12);
            ctx.lineTo(-68, 10);
          }
          ctx.closePath();
          ctx.fill();
        }
        ctx.restore();
      }

      // 4. Draw the 4 Interactive Buildings / Departments!
      for (const z of ZONES) {
        const isHovered = s.hoverZone === z.id;
        const isActive = m.activeZone === z.id;
        const isEmergency = z.id === 'guard' && m.totalNeedsAttention > 0;

        ctx.save();
        // Building drop shadow
        ctx.fillStyle = 'rgba(0,0,0,0.28)';
        drawRoundedRect(z.x + 8, z.y + 10, z.w, z.h, 16);
        ctx.fill();

        // Building interior floor
        if (z.id === 'sentinel') {
          // Port dock highlight zone
          ctx.fillStyle = isHovered ? 'rgba(16,185,129,0.12)' : 'rgba(15,23,42,0.18)';
          drawRoundedRect(z.x, z.y, z.w, z.h, 16);
          ctx.fill();
          ctx.strokeStyle = isHovered || isActive ? '#34d399' : 'rgba(52,211,153,0.45)';
          ctx.lineWidth = isHovered ? 2.5 : 1.5;
          ctx.setLineDash([8, 6]);
          ctx.stroke();
          ctx.setLineDash([]);
        } else {
          ctx.fillStyle =
            m.timeOfDay === 'day'
              ? 'rgba(255,253,248,0.92)'
              : m.timeOfDay === 'sunset'
                ? 'rgba(22,26,42,0.9)'
                : 'rgba(13,18,34,0.94)';
          drawRoundedRect(z.x, z.y, z.w, z.h, 16);
          ctx.fill();

          // Glowing Roof Rim
          ctx.strokeStyle = isEmergency
            ? Math.sin(t * 9) > 0 ? '#f43f5e' : '#38bdf8'
            : isHovered || isActive
              ? z.accent
              : `${z.accent}66`;
          ctx.lineWidth = isHovered || isActive || isEmergency ? 2.6 : 1.5;
          ctx.stroke();

          // Top colored architectural header strip
          ctx.fillStyle = isEmergency ? '#e11d48' : z.accent;
          drawRoundedRect(z.x, z.y, z.w, 6, 4);
          ctx.fill();
        }

        // Building Signboard Pill
        ctx.fillStyle = 'rgba(9,13,24,0.88)';
        drawRoundedRect(z.x + 12, z.y + 14, 152, 24, 8);
        ctx.fill();
        ctx.strokeStyle = `${z.accent}99`;
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.fillStyle = z.accent;
        ctx.beginPath();
        ctx.arc(z.x + 24, z.y + 26, 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 11.5px ui-sans-serif, system-ui, sans-serif';
        ctx.textAlign = 'left';
        ctx.fillText(z.name, z.x + 34, z.y + 30);

        // Live Counter Chip on top-right of each building
        const metricLabel =
          z.id === 'scout'
            ? `可领 ${m.poolReadyCount}`
            : z.id === 'drafter'
              ? `就绪 ${m.readyDrafts} · 发 ${m.sentToday}/${m.dailyLimit}`
              : z.id === 'guard'
                ? m.totalNeedsAttention > 0 ? `⚡ 急救 ${m.totalNeedsAttention}` : '🛡️ 0 异常'
                : `回信 ${m.replied7d}`;
        ctx.font = 'bold 10.5px ui-monospace, monospace';
        const mw = ctx.measureText(metricLabel).width + 16;
        ctx.fillStyle = isEmergency ? 'rgba(225,29,72,0.9)' : 'rgba(15,23,42,0.86)';
        drawRoundedRect(z.x + z.w - mw - 12, z.y + 14, mw, 24, 8);
        ctx.fill();
        ctx.fillStyle = isEmergency ? '#ffffff' : z.accent;
        ctx.textAlign = 'right';
        ctx.fillText(metricLabel, z.x + z.w - 20, z.y + 30);

        // --- Interior Interactive Props per Zone ---
        if (z.id === 'scout') {
          // Radar dish & pulsing sonar circles
          const rx = z.x + 68;
          const ry = z.y + 108;
          const rWave = ((t * 36) % 44) + 10;
          ctx.strokeStyle = `rgba(56,189,248,${Math.max(0, 1 - rWave / 54)})`;
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.arc(rx, ry, rWave, 0, Math.PI * 2);
          ctx.stroke();

          // World map glowing monitor
          ctx.fillStyle = '#0c4a6e';
          drawRoundedRect(z.x + 30, z.y + 78, 76, 48, 6);
          ctx.fill();
          ctx.strokeStyle = '#38bdf8';
          ctx.lineWidth = 1.5;
          ctx.stroke();
          // Glowing buyer dots on monitor
          for (let d = 0; d < 6; d += 1) {
            ctx.fillStyle = Math.sin(t * 4 + d) > 0 ? '#7dd3fc' : '#fbbf24';
            ctx.beginPath();
            ctx.arc(z.x + 42 + d * 11, z.y + 92 + ((d * 17) % 24), 2.5, 0, Math.PI * 2);
            ctx.fill();
          }

          // Long table full of vibrating retro landline phones!
          ctx.fillStyle = '#92400e';
          drawRoundedRect(z.x + 122, z.y + 128, 146, 30, 6);
          ctx.fill();
          for (let p = 0; p < 5; p += 1) {
            const jitter = Math.sin(t * 28 + p * 2) * (m.autoPull ? 1.4 : 0.3);
            ctx.fillStyle = p % 2 === 0 ? '#1e293b' : '#e2e8f0';
            drawRoundedRect(z.x + 130 + p * 27 + jitter, z.y + 134, 18, 12, 3);
            ctx.fill();
          }

          // Export cartons stacked on right
          ctx.fillStyle = '#d97706';
          ctx.fillRect(z.x + 240, z.y + 62, 26, 22);
          ctx.fillStyle = '#b45309';
          ctx.fillRect(z.x + 250, z.y + 84, 24, 22);
        } else if (z.id === 'drafter') {
          // 3 Panoramic High-Rise AI Workstations with glowing curved screens
          for (let wIdx = 0; wIdx < 3; wIdx += 1) {
            const dxDesk = z.x + 26 + wIdx * 96;
            const dyDesk = z.y + 92;
            ctx.fillStyle = '#78350f';
            drawRoundedRect(dxDesk, dyDesk + 22, 80, 26, 5);
            ctx.fill();
            // Curved glowing monitor
            ctx.fillStyle = '#1e1b4b';
            drawRoundedRect(dxDesk + 10, dyDesk - 8, 60, 32, 5);
            ctx.fill();
            ctx.strokeStyle = '#a78bfa';
            ctx.lineWidth = 1.5;
            ctx.stroke();
            // Scrolling email lines on screen
            ctx.fillStyle = '#c4b5fd';
            for (let ln = 0; ln < 4; ln += 1) {
              const barW = 20 + ((Math.sin(t * 5 + wIdx + ln) + 1) * 16);
              ctx.fillRect(dxDesk + 16, dyDesk - 1 + ln * 6, barW, 2.5);
            }
          }
        } else if (z.id === 'guard') {
          // Metal ICU Workbench + Rugged Laptop (smokes when paused > 0!)
          ctx.fillStyle = '#475569';
          drawRoundedRect(z.x + 88, z.y + 106, 134, 34, 6);
          ctx.fill();
          // Rugged laptop
          ctx.fillStyle = '#0f172a';
          drawRoundedRect(z.x + 114, z.y + 84, 46, 30, 4);
          ctx.fill();
          ctx.strokeStyle = isEmergency ? '#f43f5e' : '#34d399';
          ctx.lineWidth = 2;
          ctx.stroke();
          // Heartbeat ECG line on laptop screen
          ctx.strokeStyle = isEmergency ? '#fb7185' : '#34d399';
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.moveTo(z.x + 118, z.y + 100);
          ctx.lineTo(z.x + 128, z.y + 100);
          ctx.lineTo(z.x + 134, z.y + (isEmergency ? 90 : 94));
          ctx.lineTo(z.x + 140, z.y + (isEmergency ? 108 : 104));
          ctx.lineTo(z.x + 146, z.y + 100);
          ctx.lineTo(z.x + 156, z.y + 100);
          ctx.stroke();

          // Red/Blue Flashing Emergency Beacon on roof corner!
          if (isEmergency) {
            const flashRed = Math.sin(t * 10) > 0;
            ctx.fillStyle = flashRed ? 'rgba(244,63,94,0.45)' : 'rgba(56,189,248,0.45)';
            ctx.beginPath();
            ctx.arc(z.x + 270, z.y + 72, 26, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = flashRed ? '#f43f5e' : '#38bdf8';
            ctx.beginPath();
            ctx.arc(z.x + 270, z.y + 72, 7, 0, Math.PI * 2);
            ctx.fill();
          }

          // Clickable action prompt inside ICU
          ctx.fillStyle = isEmergency ? 'rgba(244,63,94,0.92)' : 'rgba(16,185,129,0.85)';
          drawRoundedRect(z.x + 92, z.y + 152, 126, 22, 11);
          ctx.fill();
          ctx.fillStyle = '#ffffff';
          ctx.font = 'bold 10.5px ui-sans-serif, system-ui, sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText(isEmergency ? '⚡ 点击一键电击放行' : '✅ 红线全绿 · 点击巡检', z.x + 155, z.y + 167);
        } else if (z.id === 'sentinel') {
          // Stacked Colorful Shipping Containers on the Pier
          const containers = [
            { x: 756, y: 120, c: '#ea580c' },
            { x: 756, y: 152, c: '#0284c7' },
            { x: 756, y: 184, c: '#059669' },
            { x: 756, y: 348, c: '#dc2626' },
            { x: 756, y: 380, c: '#2563eb' },
          ];
          for (const box of containers) {
            ctx.fillStyle = box.c;
            drawRoundedRect(box.x, box.y, 68, 26, 3);
            ctx.fill();
            ctx.strokeStyle = 'rgba(0,0,0,0.3)';
            ctx.lineWidth = 1;
            ctx.stroke();
          }

          // Animated Giant Port Gantry Crane
          ctx.save();
          ctx.translate(848, 200);
          ctx.strokeStyle = '#fbbf24';
          ctx.lineWidth = 4;
          ctx.beginPath();
          ctx.moveTo(-22, -20);
          ctx.lineTo(95, -20);
          ctx.moveTo(0, -20);
          ctx.lineTo(0, 32);
          ctx.stroke();
          // Moving trolley & hanging container
          const trolleyX = 48 + s.craneAngle;
          ctx.strokeStyle = '#e2e8f0';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(trolleyX, -20);
          ctx.lineTo(trolleyX, 16);
          ctx.stroke();
          ctx.fillStyle = '#f59e0b';
          ctx.fillRect(trolleyX - 14, 16, 28, 14);
          ctx.restore();

          // Giant Floating Cargo Ship bobbing in the Ocean!
          ctx.save();
          ctx.translate(s.shipX, 320 + Math.sin(t * 1.1) * 5);
          ctx.fillStyle = '#991b1b';
          ctx.beginPath();
          ctx.moveTo(-58, 84);
          ctx.lineTo(58, 84);
          ctx.lineTo(72, -62);
          ctx.lineTo(0, -108);
          ctx.lineTo(-72, -62);
          ctx.closePath();
          ctx.fill();
          ctx.fillStyle = '#1e293b';
          ctx.fillRect(-52, -52, 104, 118);
          // Colorful cargo stacks on deck
          const deckColors = ['#0284c7', '#f59e0b', '#10b981', '#ef4444', '#8b5cf6'];
          for (let r = 0; r < 5; r += 1) {
            for (let c = 0; c < 3; c += 1) {
              ctx.fillStyle = deckColors[(r + c) % deckColors.length];
              ctx.fillRect(-44 + c * 30, -44 + r * 20, 26, 16);
            }
          }
          // Bridge cabin
          ctx.fillStyle = '#f8fafc';
          drawRoundedRect(-36, 56, 72, 22, 4);
          ctx.fill();
          ctx.restore();
        }
        ctx.restore();
      }

      // 5. Draw Animated Couriers Running Between Departments
      for (const c of s.couriers) {
        ctx.save();
        ctx.translate(c.x, c.y);
        ctx.fillStyle = c.color;
        ctx.beginPath();
        ctx.arc(0, 0, 6, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#fbbf24';
        ctx.fillRect(4, -5, 8, 6);
        ctx.restore();
      }

      // 6. Draw the 4 Animated AI Specialist Characters + Your Playable Boss Character!
      drawCharacter(ZONES[0].agentPos.x, ZONES[0].agentPos.y, '#f8fafc', '#18181b', '扫客哥', t * 5, 'phone', '#38bdf8');
      drawCharacter(ZONES[1].agentPos.x, ZONES[1].agentPos.y, '#f8fafc', '#18181b', '写信哥', t * 6, 'type', '#a78bfa');
      drawCharacter(ZONES[2].agentPos.x, ZONES[2].agentPos.y, '#f8fafc', '#18181b', '抢救哥', t * (m.totalNeedsAttention > 0 ? 7 : 3), m.totalNeedsAttention > 0 ? 'cpr' : 'wave', '#fb7185');
      // Panicked warehouse coworker behind Guard when emergency!
      if (m.totalNeedsAttention > 0) {
        drawCharacter(ZONES[2].agentPos.x + 62, ZONES[2].agentPos.y - 12, '#1e3a8a', '#27272a', '网线哥', t * 9, 'wave', '#38bdf8');
      }
      drawCharacter(ZONES[3].agentPos.x, ZONES[3].agentPos.y, '#ea580c', '#18181b', '码头哨兵', t * 4, 'wave', '#34d399');

      // Your Playable Sales Boss Character (WASD / Click-to-walk!)
      drawCharacter(s.player.x, s.player.y, '#18181b', '#09090b', '★ 我 (WASD移动)', s.player.moving ? s.player.walkPhase : t * 2.2, 'boss', '#fbbf24');

      // 7. Flying Cargo Plane across the Harbor Sky
      ctx.save();
      ctx.translate(s.planeX, 46 + Math.sin(t) * 6);
      ctx.fillStyle = 'rgba(255,255,255,0.28)';
      ctx.fillRect(-90, -1, 74, 2);
      ctx.fillStyle = '#f8fafc';
      ctx.beginPath();
      ctx.moveTo(16, 0);
      ctx.lineTo(-10, -5);
      ctx.lineTo(-10, 5);
      ctx.closePath();
      ctx.fill();
      ctx.fillRect(-4, -14, 5, 28);
      ctx.restore();

      // 8. Draw All Live VFX Particles (Glowing Flying Envelopes, Sparks, Smoke, Confetti, Ripples, Floating Text)
      for (const p of s.particles) {
        const ratio = p.life / p.maxLife;
        const alpha = Math.max(0, 1 - ratio);
        ctx.save();
        if (p.kind === 'envelope' && p.tx !== undefined && p.ty !== undefined) {
          const ex = p.x + (p.tx - p.x) * ratio;
          const ey = p.y + (p.ty - p.y) * ratio - Math.sin(ratio * Math.PI) * 78;
          ctx.translate(ex, ey);
          ctx.rotate(Math.sin(ratio * Math.PI) * 0.25);
          // Glowing trail
          ctx.fillStyle = `${p.color}55`;
          ctx.beginPath();
          ctx.arc(0, 0, 14, 0, Math.PI * 2);
          ctx.fill();
          // Crisp envelope icon
          ctx.fillStyle = '#ffffff';
          drawRoundedRect(-9, -6, 18, 12, 2);
          ctx.fill();
          ctx.strokeStyle = p.color;
          ctx.lineWidth = 1.6;
          ctx.stroke();
          ctx.beginPath();
          ctx.moveTo(-9, -6);
          ctx.lineTo(0, 1);
          ctx.lineTo(9, -6);
          ctx.stroke();
        } else if (p.kind === 'ripple') {
          ctx.strokeStyle = p.color;
          ctx.globalAlpha = alpha;
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.arc(p.x, p.y, 12 + ratio * 75, 0, Math.PI * 2);
          ctx.stroke();
        } else if (p.kind === 'smoke') {
          ctx.fillStyle = p.color;
          ctx.globalAlpha = alpha * 0.7;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size * (0.8 + ratio * 1.4), 0, Math.PI * 2);
          ctx.fill();
        } else if (p.kind === 'floatText' && p.text) {
          ctx.globalAlpha = alpha;
          ctx.font = 'bold 14px ui-sans-serif, system-ui, sans-serif';
          ctx.textAlign = 'center';
          ctx.fillStyle = '#000000';
          ctx.fillText(p.text, p.x + 1, p.y + 1);
          ctx.fillStyle = p.color;
          ctx.fillText(p.text, p.x, p.y);
        } else {
          ctx.globalAlpha = alpha;
          ctx.fillStyle = p.color;
          ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
        }
        ctx.restore();
      }

      // 9. Draw Floating In-World Speech Bubbles
      for (const sp of s.speeches) {
        if (sp.until <= now) continue;
        ctx.save();
        ctx.font = 'bold 11px ui-sans-serif, system-ui, sans-serif';
        const bw = ctx.measureText(sp.text).width + 18;
        ctx.fillStyle = 'rgba(9,13,24,0.9)';
        drawRoundedRect(sp.x - bw / 2, sp.y - 26, bw, 24, 12);
        ctx.fill();
        ctx.strokeStyle = sp.color;
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.fillStyle = '#ffffff';
        ctx.textAlign = 'center';
        ctx.fillText(sp.text, sp.x, sp.y - 10);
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
      if (pt.x >= z.x && pt.x <= z.x + z.w && pt.y >= z.y && pt.y <= z.y + z.h) {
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
    if ((pipe?.opened7d ?? 0) > 0 || sentToday >= 5) stars += 1;
    if (replied7d > 0) stars += 1;
    return Math.min(5, stars);
  }, [enabled, sentToday, readyDrafts, pipe?.opened7d, replied7d]);

  return (
    <section
      ref={containerRef}
      aria-label="GTA 外贸城活体开放世界"
      className={`relative overflow-hidden border border-[#2a2520] bg-[#0b0e17] text-white shadow-[0_24px_60px_-22px_rgba(12,10,8,0.7)] ${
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
          <div className="min-w-0">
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
                {enabled ? 'LIVE WORLD · 自动运转' : '待命 · 可自由巡视交互'}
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

          {/* Pull Prospects Now */}
          <button
            type="button"
            disabled={pulling}
            onClick={() => triggerZoneInteraction('scout', true)}
            className="inline-flex items-center gap-1 rounded-lg border border-violet-400/40 bg-violet-500/20 px-2.5 py-1.5 text-[11.5px] font-medium text-violet-200 transition-all hover:bg-violet-500/30 disabled:opacity-50"
          >
            <UserPlus className="h-3.5 w-3.5" />
            {pulling ? '领客中…' : '立即补位'}
          </button>

          {/* One-Click CPR Rescue */}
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

          {/* Time of Day Switcher (GTA Vice Sunset / Sunny Day / Neon Night) */}
          <button
            type="button"
            onClick={() => setTimeOfDay((cur) => (cur === 'sunset' ? 'day' : cur === 'day' ? 'night' : 'sunset'))}
            title="切换世界昼夜天色（黄昏 / 白天 / 霓虹夜）"
            className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-white/5 px-2 py-1.5 text-[11px] text-amber-200 hover:bg-white/15"
          >
            {timeOfDay === 'sunset' ? <Sunset className="h-3.5 w-3.5" /> : timeOfDay === 'day' ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
            <span className="hidden lg:inline">{timeOfDay === 'sunset' ? '黄昏' : timeOfDay === 'day' ? '白天' : '夜景'}</span>
          </button>

          {/* Voice Acting & SFX Toggle */}
          <button
            type="button"
            onClick={() => {
              const next = !voiceOn;
              setVoiceOn(next);
              if (next) speakVoiceLine('语音电台已开启，随时为你实时播报！', true);
            }}
            title={voiceOn ? '关闭语音播报与音效' : '开启中文语音播报与游戏音效'}
            className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1.5 text-[11px] font-medium transition-all ${
              voiceOn
                ? 'border-emerald-400/45 bg-emerald-500/20 text-emerald-200'
                : 'border-white/15 bg-white/5 text-slate-400 hover:text-white'
            }`}
          >
            {voiceOn ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
            <span className="hidden xl:inline">{voiceOn ? '语音开' : '静音'}</span>
          </button>

          {/* Settings Drawer */}
          <button
            type="button"
            onClick={onOpenSettings}
            className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-white/5 px-2 py-1.5 text-[11.5px] font-medium text-slate-200 hover:bg-white/15"
          >
            <Settings2 className="h-3.5 w-3.5" />
            设置
          </button>

          {/* 3-Skin Switcher */}
          {skinSwitcher}

          {/* Fullscreen Toggle */}
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            title={expanded ? '退出全屏' : '全屏沉浸视察'}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-white/15 bg-white/5 text-slate-300 hover:bg-white/15 hover:text-white"
          >
            {expanded ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
          </button>

          {/* Refresh */}
          <button
            type="button"
            onClick={onRefresh}
            title="刷新实时数据"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-white/15 bg-white/5 text-slate-300 hover:bg-white/15 hover:text-white"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>

          {/* Primary Start / Pause */}
          <button
            type="button"
            onClick={() => {
              if (!enabled) {
                playGameSfx('mission');
                showBanner('MISSION STARTED!', '外贸城全员开工 · 自动开发已激活', '#34d399');
                speakVoiceLine('自动开发已启动，全体外贸小队开始运转！', voiceOn);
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

      {/* ==================== 2. LIVE PLAYABLE 60FPS 2.5D OPEN-WORLD CANVAS ==================== */}
      <div className={`relative w-full overflow-hidden bg-[#0a0e18] ${expanded ? 'flex-1' : 'h-[450px] sm:h-[500px] lg:h-[530px]'}`}>
        <canvas
          ref={canvasRef}
          onClick={handleCanvasClick}
          onMouseMove={handleCanvasMove}
          className="block h-full w-full select-none"
        />

        {/* Top-Right Compact GTA Status HUD */}
        <div className="pointer-events-none absolute right-3.5 top-3 z-10 flex flex-col items-end gap-1">
          <div className="rounded-xl border border-white/15 bg-black/55 px-3 py-1.5 text-right backdrop-blur-md">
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
                    i < heatStars ? 'fill-amber-400 text-amber-300 drop-shadow-[0_0_5px_rgba(251,191,36,0.9)]' : 'text-white/25'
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
              className="rounded-2xl border bg-black/75 px-8 py-4 backdrop-blur-md"
              style={{ borderColor: `${missionBanner.accent}99`, boxShadow: `0 0 48px ${missionBanner.accent}55` }}
            >
              <p className="font-mono text-3xl font-black italic tracking-wider" style={{ color: missionBanner.accent }}>
                {missionBanner.title}
              </p>
              <p className="mt-1 text-sm font-semibold text-white">{missionBanner.sub}</p>
            </div>
          </div>
        ) : null}

        {/* Bottom-Left Controls Hint & Interactive Quick Action Wheel */}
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
                    ? 'scale-105 border-amber-400 bg-black/80 text-amber-300 shadow-[0_0_14px_rgba(251,191,36,0.4)]'
                    : 'border-white/20 bg-black/60 text-white/90 hover:border-white/50 hover:bg-black/80'
                }`}
              >
                <span className="h-2 w-2 rounded-full" style={{ backgroundColor: z.accent }} />
                {z.role.split(' ')[0]}
              </button>
            );
          })}
          <span className="hidden rounded-lg border border-white/15 bg-black/55 px-2 py-1.5 font-mono text-[10px] text-slate-300 backdrop-blur-md xl:inline">
            WASD / 点击地面走动 · 点击建筑语音互动
          </span>
        </div>

        {/* Bottom-Right Live Cinematic Subtitle Box */}
        <div className="pointer-events-none absolute bottom-3 right-3 z-10 max-w-md rounded-xl border border-white/15 bg-black/70 px-3.5 py-2 text-right backdrop-blur-md">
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
            {signals[0] ? `[${signals[0].agent}] ${signals[0].message}` : '无线电在线 · 点击场景里任意部门或用 WASD 走过去即可触发语音汇报与特效'}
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
