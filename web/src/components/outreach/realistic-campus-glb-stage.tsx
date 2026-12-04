import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type ReactNode } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RGBELoader } from 'three/examples/jsm/loaders/RGBELoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import {
  ArrowRight,
  Building2,
  Coffee,
  Compass,
  Maximize2,
  Minimize2,
  Moon,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Settings2,
  ShieldCheck,
  Sun,
  Sunset,
  Upload,
  UserPlus,
  Users,
  Zap,
} from 'lucide-react';
import { Button } from '../ui/button';
import { useAuthStore } from '../../store/auth.store';
import type { OutreachLiveTelemetry } from '../../types/models';

export interface RealisticCampusGlbStageProps {
  telemetry: OutreachLiveTelemetry | null;
  loading?: boolean;
  pulling?: boolean;
  togglingAutoPull?: boolean;
  mailboxEmail?: string;
  mailboxReady?: boolean;
  mailboxWarmupText?: string;
  actionNeededCount?: number;
  eligibleCount?: number;
  viewSwitcher: ReactNode;
  onPullProspects: () => void;
  onToggleAutoPull: (next: boolean) => void;
  onForceResumePaused: () => void;
  onToggleRunning: () => void;
  onOpenSettings: () => void;
  onSelectQueueFilter?: (filter: 'all' | 'action_needed' | 'paused') => void;
  onRefresh: () => void;
}

type TimePreset = 'day' | 'sunset' | 'night';
type StationId = 'overview' | 'discovery' | 'outreach' | 'compliance' | 'dispatch';

interface StationMeta {
  id: StationId;
  stepNum: string;
  roleTitle: string;
  shortName: string;
  enName: string;
  deskX: number;
  deskZ: number;
  standPos: [number, number, number];
  walkLaneZ: number;
  camPos: [number, number, number];
  camTarget: [number, number, number];
  accentHex: string;
  accentNum: number;
  queueFilter: 'all' | 'action_needed' | 'paused';
}

const OFFICE_STATIONS: StationMeta[] = [
  {
    id: 'overview',
    stepNum: '全景',
    roleTitle: '外贸开放式办公大厅',
    shortName: '大厅全景',
    enName: 'Global Trade Operations Floor',
    deskX: 0,
    deskZ: -2.0,
    standPos: [0, 0, 0],
    walkLaneZ: -0.42,
    camPos: [-0.2, 2.58, 6.55],
    camTarget: [0.0, 1.32, -1.9],
    accentHex: '#38bdf8',
    accentNum: 0x38bdf8,
    queueFilter: 'all',
  },
  {
    id: 'discovery',
    stepNum: '①',
    roleTitle: '线索开发专员',
    shortName: '① 线索开发',
    enName: 'Lead Discovery Desk',
    deskX: -5.2,
    deskZ: -2.0,
    standPos: [-5.2, 0, -1.08],
    walkLaneZ: -0.42,
    camPos: [-6.1, 2.05, 2.35],
    camTarget: [-5.1, 1.25, -1.65],
    accentHex: '#0ea5e9',
    accentNum: 0x0ea5e9,
    queueFilter: 'all',
  },
  {
    id: 'outreach',
    stepNum: '②',
    roleTitle: 'AI 起草专员',
    shortName: '② AI 起草',
    enName: 'Outreach Drafting Desk',
    deskX: -1.8,
    deskZ: -2.0,
    standPos: [-1.8, 0, -1.08],
    walkLaneZ: -0.42,
    camPos: [-2.3, 2.05, 2.35],
    camTarget: [-1.8, 1.25, -1.65],
    accentHex: '#6366f1',
    accentNum: 0x6366f1,
    queueFilter: 'all',
  },
  {
    id: 'compliance',
    stepNum: '③',
    roleTitle: '合规审核主管',
    shortName: '③ 合规审核',
    enName: 'Compliance & Approval Desk',
    deskX: 1.6,
    deskZ: -2.0,
    standPos: [1.6, 0, -1.08],
    walkLaneZ: -0.42,
    camPos: [1.8, 2.05, 2.35],
    camTarget: [1.6, 1.25, -1.65],
    accentHex: '#f59e0b',
    accentNum: 0xf59e0b,
    queueFilter: 'paused',
  },
  {
    id: 'dispatch',
    stepNum: '④',
    roleTitle: '全球发信专员',
    shortName: '④ 全球发信',
    enName: 'Global Dispatch & Replies',
    deskX: 5.0,
    deskZ: -2.0,
    standPos: [5.0, 0, -1.08],
    walkLaneZ: -0.42,
    camPos: [2.8, 2.1, 2.55],
    camTarget: [5.6, 1.38, -1.75],
    accentHex: '#10b981',
    accentNum: 0x10b981,
    queueFilter: 'action_needed',
  },
];

interface AvatarSpec {
  url: string;
  gender: 'F' | 'M';
  scale: number;
  seatY: number;
  sofaSeatY: number;
  preserveRootY: boolean;
  tintOverrides?: {
    hairHex?: number;
    suitHex?: number;
  };
}

const AVATAR_SPECS: AvatarSpec[] = [
  {
    url: '/assets/office-glb/characters/avatar_scout.glb',
    gender: 'F',
    scale: 0.98,
    seatY: -0.27,
    sofaSeatY: -0.26,
    preserveRootY: true,
    tintOverrides: { hairHex: 0x3b2a22 },
  },
  {
    url: '/assets/office-glb/characters/avatar_drafter.glb',
    gender: 'M',
    scale: 1.07,
    seatY: -0.29,
    sofaSeatY: -0.27,
    preserveRootY: false,
  },
  {
    url: '/assets/office-glb/characters/avatar_drafter.glb',
    gender: 'M',
    scale: 1.09,
    seatY: -0.29,
    sofaSeatY: -0.27,
    preserveRootY: false,
    tintOverrides: { suitHex: 0x3a4a63, hairHex: 0x4b382a },
  },
  {
    url: '/assets/office-glb/characters/avatar_dispatch.glb',
    gender: 'F',
    scale: 1.13,
    seatY: -0.21,
    sofaSeatY: -0.22,
    preserveRootY: false,
  },
];

function normalizeBoneKey(name: string): string {
  return name
    .replace(/^mixamorig\d*[:_]?/i, '')
    .replace(/[^a-z0-9]/gi, '')
    .toLowerCase();
}

function retargetClipToAvatar(
  sourceClip: THREE.AnimationClip,
  targetRoot: THREE.Object3D,
  clipName: string,
  preserveRootY: boolean
): THREE.AnimationClip {
  const boneMap = new Map<string, string>();
  targetRoot.traverse((obj) => {
    if (obj.name) {
      const key = normalizeBoneKey(obj.name);
      if (key && !boneMap.has(key)) {
        boneMap.set(key, obj.name);
      }
    }
  });

  const tracks: THREE.KeyframeTrack[] = [];
  for (const track of sourceClip.tracks) {
    const dotIdx = track.name.lastIndexOf('.');
    if (dotIdx <= 0) continue;
    const rawBone = track.name.slice(0, dotIdx);
    const prop = track.name.slice(dotIdx + 1);
    if (prop === 'scale') continue;

    const boneKey = normalizeBoneKey(rawBone);
    const matchedName = boneMap.get(boneKey);
    if (!matchedName) continue;

    if (prop === 'position') {
      // Only preserve subtle vertical hip bob on native RPM skeleton; strip X/Z drift so walking path is exact
      if (preserveRootY && boneKey === 'hips' && track.values.length >= 3) {
        const cloned = track.clone();
        cloned.name = `${matchedName}.position`;
        const baseX = cloned.values[0];
        const baseZ = cloned.values[2];
        for (let i = 0; i < cloned.values.length; i += 3) {
          cloned.values[i] = baseX;
          cloned.values[i + 2] = baseZ;
        }
        tracks.push(cloned);
      }
      continue;
    }

    if (prop === 'quaternion') {
      const cloned = track.clone();
      cloned.name = `${matchedName}.quaternion`;
      tracks.push(cloned);
    }
  }

  return new THREE.AnimationClip(clipName, sourceClip.duration, tracks);
}

const CHAR_AXIS_X = new THREE.Vector3(1, 0, 0);
const CHAR_AXIS_Y = new THREE.Vector3(0, 1, 0);
const CHAR_AXIS_Z = new THREE.Vector3(0, 0, 1);
const _tmpRootQ = new THREE.Quaternion();
const _tmpParentQ = new THREE.Quaternion();
const _tmpAxis = new THREE.Vector3();
const _tmpDeltaQ = new THREE.Quaternion();

function applyCharacterAxisDelta(
  bone: THREE.Object3D | undefined,
  charRoot: THREE.Object3D,
  charAxis: THREE.Vector3,
  angleRad: number
) {
  if (!bone || !bone.parent || Math.abs(angleRad) < 1e-4) return;
  charRoot.updateMatrixWorld(true);
  charRoot.getWorldQuaternion(_tmpRootQ);
  bone.parent.getWorldQuaternion(_tmpParentQ);
  _tmpAxis.copy(charAxis).applyQuaternion(_tmpRootQ).normalize();
  _tmpAxis.applyQuaternion(_tmpParentQ.invert()).normalize();
  _tmpDeltaQ.setFromAxisAngle(_tmpAxis, angleRad);
  bone.quaternion.premultiply(_tmpDeltaQ);
}

interface KeyBones {
  spine?: THREE.Object3D;
  spine1?: THREE.Object3D;
  head?: THREE.Object3D;
  leftUpLeg?: THREE.Object3D;
  leftLeg?: THREE.Object3D;
  rightUpLeg?: THREE.Object3D;
  rightLeg?: THREE.Object3D;
  leftArm?: THREE.Object3D;
  leftForeArm?: THREE.Object3D;
  rightArm?: THREE.Object3D;
  rightForeArm?: THREE.Object3D;
  rightHand?: THREE.Object3D;
}

function extractKeyBones(root: THREE.Object3D): KeyBones {
  const b: KeyBones = {};
  root.traverse((obj) => {
    const k = normalizeBoneKey(obj.name || '');
    if (k === 'spine' && !b.spine) b.spine = obj;
    else if (k === 'spine1' && !b.spine1) b.spine1 = obj;
    else if (k === 'head' && !b.head) b.head = obj;
    else if (k === 'leftupleg' && !b.leftUpLeg) b.leftUpLeg = obj;
    else if (k === 'leftleg' && !b.leftLeg) b.leftLeg = obj;
    else if (k === 'rightupleg' && !b.rightUpLeg) b.rightUpLeg = obj;
    else if (k === 'rightleg' && !b.rightLeg) b.rightLeg = obj;
    else if (k === 'leftarm' && !b.leftArm) b.leftArm = obj;
    else if (k === 'leftforearm' && !b.leftForeArm) b.leftForeArm = obj;
    else if (k === 'rightarm' && !b.rightArm) b.rightArm = obj;
    else if (k === 'rightforearm' && !b.rightForeArm) b.rightForeArm = obj;
    else if (k === 'righthand' && !b.rightHand) b.rightHand = obj;
  });
  return b;
}

function lerpAngle(current: number, target: number, alpha: number): number {
  let diff = ((target - current + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return current + diff * alpha;
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 6, 64, 64, 60);
  grad.addColorStop(0, 'rgba(15, 23, 42, 0.44)');
  grad.addColorStop(0.55, 'rgba(15, 23, 42, 0.22)');
  grad.addColorStop(1, 'rgba(15, 23, 42, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

function applySeatedTypingPose(
  bones: KeyBones,
  root: THREE.Object3D,
  elapsed: number,
  phaseOffset: number,
  weight: number
) {
  if (weight <= 0.01) return;
  const t = elapsed + phaseOffset;
  applyCharacterAxisDelta(bones.leftUpLeg, root, CHAR_AXIS_X, -1.42 * weight);
  applyCharacterAxisDelta(bones.rightUpLeg, root, CHAR_AXIS_X, -1.42 * weight);
  applyCharacterAxisDelta(bones.leftLeg, root, CHAR_AXIS_X, 1.4 * weight);
  applyCharacterAxisDelta(bones.rightLeg, root, CHAR_AXIS_X, 1.4 * weight);
  applyCharacterAxisDelta(bones.spine, root, CHAR_AXIS_X, (0.09 + Math.sin(t * 1.3) * 0.012) * weight);
  // Keep arms tucked naturally down at laptop keyboard level (ZERO midair hovering hands!)
  const typeL = Math.sin(t * 8.4) * 0.018;
  const typeR = Math.sin(t * 8.4 + 1.8) * 0.018;
  applyCharacterAxisDelta(bones.leftArm, root, CHAR_AXIS_X, (-0.34 + typeL * 0.35) * weight);
  applyCharacterAxisDelta(bones.rightArm, root, CHAR_AXIS_X, (-0.34 + typeR * 0.35) * weight);
  applyCharacterAxisDelta(bones.leftArm, root, CHAR_AXIS_Z, 0.16 * weight);
  applyCharacterAxisDelta(bones.rightArm, root, CHAR_AXIS_Z, -0.16 * weight);
  applyCharacterAxisDelta(bones.leftForeArm, root, CHAR_AXIS_X, (-0.54 + typeL) * weight);
  applyCharacterAxisDelta(bones.rightForeArm, root, CHAR_AXIS_X, (-0.54 + typeR) * weight);
  applyCharacterAxisDelta(bones.head, root, CHAR_AXIS_X, 0.16 * weight);
  applyCharacterAxisDelta(bones.head, root, CHAR_AXIS_Y, Math.sin(t * 0.55) * 0.12 * weight);
}

function applyCarryDossierPose(
  bones: KeyBones,
  root: THREE.Object3D,
  weight: number,
  reachForward: number
) {
  if (weight <= 0.01) return;
  const armPitch = THREE.MathUtils.lerp(-0.28, -0.68, reachForward);
  const forePitch = THREE.MathUtils.lerp(-0.88, -0.35, reachForward);
  applyCharacterAxisDelta(bones.rightArm, root, CHAR_AXIS_X, armPitch * weight);
  applyCharacterAxisDelta(bones.rightArm, root, CHAR_AXIS_Z, -0.14 * weight);
  applyCharacterAxisDelta(bones.rightForeArm, root, CHAR_AXIS_X, forePitch * weight);
  if (reachForward > 0.05) {
    applyCharacterAxisDelta(bones.spine, root, CHAR_AXIS_X, 0.09 * reachForward * weight);
  }
}

function applySofaRelaxPose(bones: KeyBones, root: THREE.Object3D, elapsed: number, weight: number) {
  if (weight <= 0.01) return;
  applyCharacterAxisDelta(bones.leftUpLeg, root, CHAR_AXIS_X, -1.34 * weight);
  applyCharacterAxisDelta(bones.rightUpLeg, root, CHAR_AXIS_X, -1.34 * weight);
  applyCharacterAxisDelta(bones.leftLeg, root, CHAR_AXIS_X, 1.2 * weight);
  applyCharacterAxisDelta(bones.rightLeg, root, CHAR_AXIS_X, 1.2 * weight);
  applyCharacterAxisDelta(bones.spine, root, CHAR_AXIS_X, -0.14 * weight);
  // Tuck left arm comfortably down onto lap/armrest (fixes stiff outstretched arm!)
  applyCharacterAxisDelta(bones.leftArm, root, CHAR_AXIS_Z, 0.42 * weight);
  applyCharacterAxisDelta(bones.leftArm, root, CHAR_AXIS_X, -0.12 * weight);
  applyCharacterAxisDelta(bones.leftForeArm, root, CHAR_AXIS_X, -0.58 * weight);
  // Right arm holds warm coffee mug gently near lap/chest with subtle sipping motion
  const sipCycle = Math.max(0, Math.sin(elapsed * 0.78 - 0.5));
  const sipLift = sipCycle * sipCycle * 0.3;
  applyCharacterAxisDelta(bones.rightArm, root, CHAR_AXIS_Z, -0.26 * weight);
  applyCharacterAxisDelta(bones.rightArm, root, CHAR_AXIS_X, (-0.34 - sipLift * 0.38) * weight);
  applyCharacterAxisDelta(bones.rightForeArm, root, CHAR_AXIS_X, (-0.82 - sipLift * 0.55) * weight);
  applyCharacterAxisDelta(bones.head, root, CHAR_AXIS_Y, Math.sin(elapsed * 0.42) * 0.14 * weight);
}

function applyCoffeeSipStandingPose(bones: KeyBones, root: THREE.Object3D, elapsed: number, weight: number) {
  if (weight <= 0.01) return;
  const sip = Math.max(0, Math.sin(elapsed * 1.35)) * 0.34;
  applyCharacterAxisDelta(bones.rightArm, root, CHAR_AXIS_X, (-0.48 - sip * 0.38) * weight);
  applyCharacterAxisDelta(bones.rightForeArm, root, CHAR_AXIS_X, (-1.0 - sip * 0.62) * weight);
  applyCharacterAxisDelta(bones.head, root, CHAR_AXIS_X, 0.07 * weight);
}

const WORKER_STATIONS = OFFICE_STATIONS.slice(1);

const TIME_PRESETS: Record<
  TimePreset,
  {
    label: string;
    hdri: string;
    sunPos: [number, number, number];
    sunColor: number;
    sunIntensity: number;
    hemiSky: number;
    hemiGround: number;
    hemiIntensity: number;
    ceilingLampIntensity: number;
    exposure: number;
    envIntensity: number;
    bgIntensity: number;
  }
> = {
  day: {
    label: '日间办公',
    hdri: '/assets/office-glb/hdri/docklands_day.hdr',
    sunPos: [12, 16, -14],
    sunColor: 0xfff8ec,
    sunIntensity: 2.4,
    hemiSky: 0xf1f5f9,
    hemiGround: 0x94a3b8,
    hemiIntensity: 0.95,
    ceilingLampIntensity: 5.5,
    exposure: 1.06,
    envIntensity: 0.92,
    bgIntensity: 1.0,
  },
  sunset: {
    label: '傍晚暖光',
    hdri: '/assets/office-glb/hdri/riverside_sunset.hdr',
    sunPos: [-14, 9, -15],
    sunColor: 0xffb36b,
    sunIntensity: 2.05,
    hemiSky: 0xfed7aa,
    hemiGround: 0x475569,
    hemiIntensity: 0.65,
    ceilingLampIntensity: 13.5,
    exposure: 1.04,
    envIntensity: 0.85,
    bgIntensity: 0.96,
  },
  night: {
    label: '加班夜景',
    hdri: '/assets/office-glb/hdri/bund_night.hdr',
    sunPos: [-8, 10, 12],
    sunColor: 0x93c5fd,
    sunIntensity: 0.55,
    hemiSky: 0x334155,
    hemiGround: 0x1e293b,
    hemiIntensity: 0.48,
    ceilingLampIntensity: 22.0,
    exposure: 1.08,
    envIntensity: 0.68,
    bgIntensity: 0.92,
  },
};

type HandoffStageIdx = 0 | 1 | 2; // 0: ①->②, 1: ②->③, 2: ③->④

interface HandoffScript {
  fromIdx: number;
  toIdx: number;
  label: string;
  color: number;
}

const HANDOFF_SCRIPTS: HandoffScript[] = [
  { fromIdx: 0, toIdx: 1, label: '① 线索开发 → ② AI 起草：走动交接新筛选高潜客户档案', color: 0x0ea5e9 },
  { fromIdx: 1, toIdx: 2, label: '② AI 起草 → ③ 合规审核：递交个性化开发信草稿复核', color: 0x6366f1 },
  { fromIdx: 2, toIdx: 3, label: '③ 合规审核 → ④ 全球发信：核准放行，按买方工作时区排程发出', color: 0x10b981 },
];

function drawWallSignTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Subtle top accent line
  const grad = ctx.createLinearGradient(0, 0, 1024, 0);
  grad.addColorStop(0, '#0ea5e9');
  grad.addColorStop(0.5, '#6366f1');
  grad.addColorStop(1, '#10b981');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1024, 10);

  ctx.fillStyle = '#f8fafc';
  ctx.font = '700 62px "Microsoft YaHei", "Segoe UI", sans-serif';
  ctx.fillText('GlobalCRM · 外贸自动开发大厅', 58, 124);

  ctx.fillStyle = '#94a3b8';
  ctx.font = '500 30px "Segoe UI", sans-serif';
  ctx.fillText('LEAD DISCOVERY   →   AI DRAFTING   →   COMPLIANCE   →   GLOBAL DISPATCH', 60, 188);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function drawCommandScreenCanvas(
  canvas: HTMLCanvasElement,
  data: {
    enabled: boolean;
    eligible: number;
    active: number;
    pending: number;
    sentToday: number;
    dailyLimit: number;
    replies7d: number;
    handoffText: string;
  }
) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const W = canvas.width;
  const H = canvas.height;

  // Deep slate glass background
  ctx.fillStyle = '#09111f';
  ctx.fillRect(0, 0, W, H);

  // Subtle grid
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
  ctx.lineWidth = 1;
  for (let x = 0; x < W; x += 64) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, H);
    ctx.stroke();
  }
  for (let y = 0; y < H; y += 64) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(W, y);
    ctx.stroke();
  }

  // Header bar
  ctx.fillStyle = '#0f1c30';
  ctx.fillRect(0, 0, W, 92);
  ctx.fillStyle = data.enabled ? '#10b981' : '#f59e0b';
  ctx.beginPath();
  ctx.arc(48, 46, 12, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#f8fafc';
  ctx.font = '700 36px "Microsoft YaHei", "Segoe UI", sans-serif';
  ctx.fillText('全球买方时区与自动开发实时大屏', 78, 58);

  ctx.fillStyle = data.enabled ? '#34d399' : '#fbbf24';
  ctx.font = '600 26px "Microsoft YaHei", sans-serif';
  ctx.fillText(data.enabled ? '● 自动发信运行中' : '● 待启动 / 人工复核', W - 280, 56);

  // 4 Metric Cards
  const cards = [
    { label: '① 线索池可领', val: String(data.eligible), color: '#38bdf8' },
    { label: '② 在跑队列', val: String(data.active), color: '#818cf8' },
    { label: '③ 待审放行', val: String(data.pending), color: data.pending > 0 ? '#f59e0b' : '#34d399' },
    { label: '④ 近 7 天回信', val: String(data.replies7d), color: '#34d399' },
  ];
  cards.forEach((c, idx) => {
    const cx = 42 + idx * 240;
    const cy = 122;
    ctx.fillStyle = 'rgba(30, 41, 59, 0.72)';
    ctx.fillRect(cx, cy, 220, 142);
    ctx.fillStyle = c.color;
    ctx.fillRect(cx, cy, 220, 6);
    ctx.fillStyle = '#94a3b8';
    ctx.font = '500 22px "Microsoft YaHei", sans-serif';
    ctx.fillText(c.label, cx + 18, cy + 44);
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 56px "Segoe UI", sans-serif';
    ctx.fillText(c.val, cx + 18, cy + 114);
  });

  // Daily Quota Bar
  ctx.fillStyle = '#cbd5e1';
  ctx.font = '600 24px "Microsoft YaHei", sans-serif';
  ctx.fillText(`今日发送配额：${data.sentToday} / ${data.dailyLimit} 封`, 42, 318);

  ctx.fillStyle = '#1e293b';
  ctx.fillRect(42, 336, W - 84, 24);
  const ratio = Math.min(1, data.dailyLimit > 0 ? data.sentToday / data.dailyLimit : 0);
  const barGrad = ctx.createLinearGradient(42, 0, W - 42, 0);
  barGrad.addColorStop(0, '#0ea5e9');
  barGrad.addColorStop(1, '#10b981');
  ctx.fillStyle = barGrad;
  ctx.fillRect(42, 336, Math.max(18, (W - 84) * ratio), 24);

  // Live Buyer Timezone Row
  const tzZones = [
    { name: '欧洲 DE/UK', tz: 'Europe/Berlin' },
    { name: '北美 US-East', tz: 'America/New_York' },
    { name: '亚太 CN/SG', tz: 'Asia/Shanghai' },
    { name: '大洋洲 AU', tz: 'Australia/Sydney' },
  ];
  const now = new Date();
  tzZones.forEach((z, idx) => {
    const zx = 42 + idx * 240;
    const zy = 392;
    let timeStr = '--:--';
    let open = false;
    try {
      const parts = new Intl.DateTimeFormat('en-GB', {
        timeZone: z.tz,
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }).formatToParts(now);
      const hh = Number(parts.find((p) => p.type === 'hour')?.value ?? 0);
      const mm = parts.find((p) => p.type === 'minute')?.value ?? '00';
      timeStr = `${String(hh).padStart(2, '0')}:${mm}`;
      open = hh >= 9 && hh < 18;
    } catch {
      // fallback
    }
    ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
    ctx.fillRect(zx, zy, 220, 72);
    ctx.fillStyle = '#94a3b8';
    ctx.font = '500 18px "Microsoft YaHei", sans-serif';
    ctx.fillText(z.name, zx + 14, zy + 28);
    ctx.fillStyle = '#f8fafc';
    ctx.font = '700 26px "Segoe UI", sans-serif';
    ctx.fillText(timeStr, zx + 14, zy + 60);
    ctx.fillStyle = open ? '#34d399' : '#64748b';
    ctx.font = '600 16px "Microsoft YaHei", sans-serif';
    ctx.fillText(open ? '窗口开启' : '非工作时', zx + 124, zy + 58);
  });

  // Live Handoff Banner at Bottom
  ctx.fillStyle = 'rgba(14, 165, 233, 0.16)';
  ctx.fillRect(42, 482, W - 84, 52);
  ctx.fillStyle = '#7dd3fc';
  ctx.font = '600 22px "Microsoft YaHei", sans-serif';
  ctx.fillText(`实时交接：${data.handoffText}`, 58, 516);
}

export default function RealisticCampusGlbStage({
  telemetry,
  loading,
  pulling,
  togglingAutoPull,
  mailboxReady = true,
  actionNeededCount = 0,
  eligibleCount = 0,
  viewSwitcher,
  onPullProspects,
  onToggleAutoPull,
  onForceResumePaused,
  onToggleRunning,
  onOpenSettings,
  onSelectQueueFilter,
  onRefresh,
}: RealisticCampusGlbStageProps) {
  const stageCardRef = useRef<HTMLDivElement | null>(null);
  const canvasHostRef = useRef<HTMLDivElement | null>(null);
  const isAdmin = useAuthStore((s) => s.user?.role === 'admin');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [timePreset, setTimePreset] = useState<TimePreset>('day');
  const [activeStation, setActiveStation] = useState<StationId>('overview');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [loadProgress, setLoadProgress] = useState<number>(0);
  const [loadStatus, setLoadStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [customModelName, setCustomModelName] = useState<string | null>(null);
  const [webglError, setWebglError] = useState<string | null>(null);
  const [activeHandoffIdx, setActiveHandoffIdx] = useState<HandoffStageIdx>(0);
  const [workerModes, setWorkerModes] = useState<Record<string, string>>({});
  const [pinCoords, setPinCoords] = useState<Record<string, { x: number; y: number; visible: boolean }>>({});

  const enabled = telemetry?.config.enabled ?? false;
  const autoEnrollEnabled = telemetry?.config.autoPullFromProspects ?? true;
  const eligibleProspectCount = (telemetry?.prospectPool.availableCount ?? 0) + eligibleCount;
  const pendingApprovals = Math.max(telemetry?.pipeline.pausedCount ?? 0, actionNeededCount);
  const activeInQueue = telemetry?.pipeline.activeCount ?? 0;
  const sentToday = telemetry?.pipeline.sentToday ?? 0;
  const dailyLimit = telemetry?.pipeline.dailyLimit ?? 15;
  const replies7d = telemetry?.pipeline.replied7d ?? 0;
  const draftsPending = telemetry?.pipeline.drafting ?? 0;
  const senderReady = mailboxReady;

  const liveRef = useRef({
    enabled,
    timePreset,
    activeStation,
    eligibleProspectCount,
    activeInQueue,
    pendingApprovals,
    sentToday,
    dailyLimit,
    replies7d,
    onSelectQueueFilter,
  });
  liveRef.current = {
    enabled,
    timePreset,
    activeStation,
    eligibleProspectCount,
    activeInQueue,
    pendingApprovals,
    sentToday,
    dailyLimit,
    replies7d,
    onSelectQueueFilter,
  };

  const applyTimePresetRef = useRef<((preset: TimePreset) => void) | null>(null);
  const flyToRef = useRef<((station: StationId) => void) | null>(null);
  const loadCustomGlbRef = useRef<((url: string | null, label: string | null) => void) | null>(null);
  const triggerHandoffRef = useRef<((stage: HandoffStageIdx) => void) | null>(null);
  const triggerBreakRef = useRef<(() => void) | null>(null);
  const redrawScreenRef = useRef<(() => void) | null>(null);
  const customBlobUrlRef = useRef<string | null>(null);

  const handleSelectStation = useCallback((stationId: StationId) => {
    setActiveStation(stationId);
    flyToRef.current?.(stationId);
  }, []);

  const handleTimeChange = useCallback((preset: TimePreset) => {
    liveRef.current.timePreset = preset;
    setTimePreset(preset);
    applyTimePresetRef.current?.(preset);
  }, []);

  const handlePullAndAnimate = useCallback(() => {
    triggerHandoffRef.current?.(0);
    onPullProspects();
  }, [onPullProspects]);

  const handleApproveAndAnimate = useCallback(() => {
    triggerHandoffRef.current?.(2);
    onForceResumePaused();
  }, [onForceResumePaused]);

  const handleToggleFullscreen = useCallback(async () => {
    try {
      if (!document.fullscreenElement && stageCardRef.current) {
        await stageCardRef.current.requestFullscreen();
      } else if (document.fullscreenElement) {
        await document.exitFullscreen();
      }
    } catch {
      // Ignore fullscreen denial
    }
  }, []);

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  // Redraw 3D wall command monitor whenever telemetry changes
  useEffect(() => {
    redrawScreenRef.current?.();
  }, [enabled, eligibleProspectCount, activeInQueue, pendingApprovals, sentToday, dailyLimit, replies7d, activeHandoffIdx]);

  const handleFileChange = useCallback((e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (customBlobUrlRef.current) {
      URL.revokeObjectURL(customBlobUrlRef.current);
    }
    const url = URL.createObjectURL(file);
    customBlobUrlRef.current = url;
    loadCustomGlbRef.current?.(url, file.name);
    e.target.value = '';
  }, []);

  const handleRestoreDefault = useCallback(() => {
    if (customBlobUrlRef.current) {
      URL.revokeObjectURL(customBlobUrlRef.current);
      customBlobUrlRef.current = null;
    }
    loadCustomGlbRef.current?.(null, null);
  }, []);

  // Initialize Three.js WebGL Office Scene ONCE (empty dependency array = zero 5s black-flash!)
  useEffect(() => {
    const host = canvasHostRef.current;
    if (!host) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: false,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglError('当前浏览器暂不支持 WebGL 3D 渲染，请切换到暖白或暗夜视图。');
      return;
    }

    const initW = Math.max(host.clientWidth, 640);
    const initH = Math.max(host.clientHeight, 440);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(initW, initH);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = TIME_PRESETS.day.exposure;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    host.innerHTML = '';
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.backgroundBlurriness = 0.018;
    scene.backgroundIntensity = TIME_PRESETS.day.bgIntensity;
    scene.environmentIntensity = TIME_PRESETS.day.envIntensity;

    const camera = new THREE.PerspectiveCamera(50, initW / initH, 0.15, 220);
    const initialOverview = OFFICE_STATIONS[0];
    camera.position.set(...initialOverview.camPos);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.065;
    controls.target.set(...initialOverview.camTarget);
    controls.minDistance = 2.4;
    controls.maxDistance = 10.6;
    controls.maxPolarAngle = Math.PI * 0.51;
    controls.minPolarAngle = 0.52;

    const flight = {
      active: false,
      targetPos: new THREE.Vector3(...initialOverview.camPos),
      targetLook: new THREE.Vector3(...initialOverview.camTarget),
    };
    const cancelFlight = () => {
      flight.active = false;
    };
    controls.addEventListener('start', cancelFlight);

    flyToRef.current = (stationId: StationId) => {
      const z = OFFICE_STATIONS.find((item) => item.id === stationId) || OFFICE_STATIONS[0];
      flight.targetPos.set(...z.camPos);
      flight.targetLook.set(...z.camTarget);
      flight.active = true;
    };

    // Lighting rig: Natural city window sunlight + warm overhead office pendant lights
    const hemiLight = new THREE.HemisphereLight(
      TIME_PRESETS.day.hemiSky,
      TIME_PRESETS.day.hemiGround,
      TIME_PRESETS.day.hemiIntensity
    );
    scene.add(hemiLight);

    const sunLight = new THREE.DirectionalLight(
      TIME_PRESETS.day.sunColor,
      TIME_PRESETS.day.sunIntensity
    );
    sunLight.position.set(...TIME_PRESETS.day.sunPos);
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.width = 2048;
    sunLight.shadow.mapSize.height = 2048;
    sunLight.shadow.camera.near = 2;
    sunLight.shadow.camera.far = 48;
    sunLight.shadow.camera.left = -12;
    sunLight.shadow.camera.right = 12;
    sunLight.shadow.camera.top = 10;
    sunLight.shadow.camera.bottom = -10;
    sunLight.shadow.bias = -0.0004;
    sunLight.shadow.normalBias = 0.025;
    scene.add(sunLight);

    // 4 Warm Pendant PointLights suspended directly over each workstation
    const ceilingLights: THREE.PointLight[] = [];
    WORKER_STATIONS.forEach((st) => {
      const pt = new THREE.PointLight(0xffe0b2, TIME_PRESETS.day.ceilingLampIntensity, 12, 1.8);
      pt.position.set(st.deskX, 2.75, st.deskZ);
      scene.add(pt);
      ceilingLights.push(pt);
    });

    // Subtle Compliance Desk Amber Attention Beacon (glows warmly when pendingApprovals > 0)
    const complianceBeaconLight = new THREE.PointLight(0xf59e0b, 0, 5.5, 2.0);
    complianceBeaconLight.position.set(1.6, 1.35, -1.7);
    scene.add(complianceBeaconLight);

    // =========================================================================
    // ARCHITECTURAL OPEN-PLAN OFFICE SHELL (Oak Parquet + Plaster + Glass Curtain Wall)
    // =========================================================================
    const texLoader = new THREE.TextureLoader();
    const loadTiled = (url: string, rx: number, ry: number, isColor: boolean) => {
      const t = texLoader.load(url);
      t.wrapS = THREE.RepeatWrapping;
      t.wrapT = THREE.RepeatWrapping;
      t.repeat.set(rx, ry);
      if (isColor) t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
      return t;
    };

    const shellGroup = new THREE.Group();
    scene.add(shellGroup);

    // 1. Continuous Warm Oak Herringbone Parquet Floor (16.6m x 13.0m — fully enclosed real office room!)
    const oakMat = new THREE.MeshStandardMaterial({
      map: loadTiled('/assets/office-glb/textures/oak_floor_diff.jpg', 7.5, 5.8, true),
      normalMap: loadTiled('/assets/office-glb/textures/oak_floor_nor.jpg', 7.5, 5.8, false),
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughnessMap: loadTiled('/assets/office-glb/textures/oak_floor_rough.jpg', 7.5, 5.8, false),
      roughness: 0.62,
      metalness: 0.05,
    });
    const floorTop = new THREE.Mesh(new THREE.BoxGeometry(16.6, 0.12, 13.0), oakMat);
    floorTop.position.set(0, -0.06, 1.2);
    floorTop.receiveShadow = true;
    shellGroup.add(floorTop);

    // 2. White Architectural Plaster Walls + Full Acoustic Office Ceiling (ZERO floating floor ever!)
    const plasterMat = new THREE.MeshStandardMaterial({
      map: loadTiled('/assets/office-glb/textures/plaster_wall_diff.jpg', 4, 1.5, true),
      normalMap: loadTiled('/assets/office-glb/textures/plaster_wall_nor.jpg', 4, 1.5, false),
      normalScale: new THREE.Vector2(0.42, 0.42),
      roughnessMap: loadTiled('/assets/office-glb/textures/plaster_wall_rough.jpg', 4, 1.5, false),
      color: 0xf4f1ea,
      roughness: 0.88,
      metalness: 0.02,
    });
    const ceilingMat = new THREE.MeshStandardMaterial({
      color: 0xf1f3f5,
      roughness: 0.92,
      metalness: 0.02,
    });
    const mullionMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.35,
      metalness: 0.78,
    });

    // Full Architectural Ceiling (y = 3.92m) with recessed warm-white linear LED office light panels
    const ceilingSlab = new THREE.Mesh(new THREE.BoxGeometry(16.8, 0.16, 13.2), ceilingMat);
    ceilingSlab.position.set(0, 3.94, 1.2);
    shellGroup.add(ceilingSlab);

    const ledStripMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0xfff8eb,
      emissiveIntensity: 1.15,
      roughness: 0.25,
    });
    for (const lz of [-2.1, 1.2, 4.3]) {
      const strip = new THREE.Mesh(new THREE.BoxGeometry(13.8, 0.03, 0.18), ledStripMat);
      strip.position.set(0, 3.85, lz);
      shellGroup.add(strip);
    }

    // West Sample Showroom Wall (full length z in [-5.3, +7.7])
    const westWall = new THREE.Mesh(new THREE.BoxGeometry(0.24, 4.0, 13.0), plasterMat);
    westWall.position.set(-8.12, 1.96, 1.2);
    westWall.receiveShadow = true;
    westWall.castShadow = true;
    shellGroup.add(westWall);

    // Warm oak acoustic wall slats behind sample area
    const slatMat = new THREE.MeshStandardMaterial({ color: 0x8b6342, roughness: 0.65, metalness: 0.04 });
    for (let i = 0; i < 14; i++) {
      const slat = new THREE.Mesh(new THREE.BoxGeometry(0.05, 3.55, 0.09), slatMat);
      slat.position.set(-7.97, 1.85, 2.2 + i * 0.24);
      slat.castShadow = true;
      slat.receiveShadow = true;
      shellGroup.add(slat);
    }

    // Company Brand Signboard mounted high on West Feature Wall
    const wallSignTex = drawWallSignTexture();
    const wallSign = new THREE.Mesh(
      new THREE.PlaneGeometry(4.2, 1.05),
      new THREE.MeshStandardMaterial({
        map: wallSignTex,
        roughness: 0.35,
        metalness: 0.15,
      })
    );
    wallSign.rotation.y = Math.PI / 2;
    wallSign.position.set(-7.97, 2.92, -0.5);
    shellGroup.add(wallSign);

    // East Command Wall (full length z in [-5.3, +7.7]) hosting the Live Global Screen
    const eastWall = new THREE.Mesh(new THREE.BoxGeometry(0.24, 4.0, 13.0), plasterMat);
    eastWall.position.set(8.12, 1.96, 1.2);
    eastWall.receiveShadow = true;
    eastWall.castShadow = true;
    shellGroup.add(eastWall);

    // South Reception/Corridor Enclosure Wall behind the camera (z = +7.55) so 360° interior orbit is 100% enclosed!
    const southWall = new THREE.Mesh(new THREE.BoxGeometry(16.6, 4.0, 0.24), plasterMat);
    southWall.position.set(0, 1.96, 7.55);
    southWall.receiveShadow = true;
    shellGroup.add(southWall);

    // Sleek dark baseboard skirting around all enclosed walls for real architectural finish
    const baseWest = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.14, 12.8), mullionMat);
    baseWest.position.set(-7.98, 0.07, 1.2);
    const baseEast = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.14, 12.8), mullionMat);
    baseEast.position.set(7.98, 0.07, 1.2);
    const baseSouth = new THREE.Mesh(new THREE.BoxGeometry(16.2, 0.14, 0.05), mullionMat);
    baseSouth.position.set(0, 0.07, 7.42);
    shellGroup.add(baseWest, baseEast, baseSouth);

    // Live 3D Global Outreach Command Wall Screen (facing West into the office right next to Station ④!)
    const screenCanvas = document.createElement('canvas');
    screenCanvas.width = 1024;
    screenCanvas.height = 560;
    const screenTex = new THREE.CanvasTexture(screenCanvas);
    screenTex.colorSpace = THREE.SRGBColorSpace;
    screenTex.anisotropy = 8;

    const screenBezel = new THREE.Mesh(new THREE.BoxGeometry(0.12, 2.28, 4.15), mullionMat);
    screenBezel.position.set(7.94, 2.05, -1.65);
    screenBezel.castShadow = true;
    shellGroup.add(screenBezel);

    const screenFace = new THREE.Mesh(
      new THREE.PlaneGeometry(3.96, 2.12),
      new THREE.MeshStandardMaterial({
        map: screenTex,
        emissive: new THREE.Color(0xffffff),
        emissiveMap: screenTex,
        emissiveIntensity: 0.72,
        roughness: 0.2,
        metalness: 0.1,
      })
    );
    screenFace.rotation.y = -Math.PI / 2;
    screenFace.position.set(7.87, 2.05, -1.65);
    shellGroup.add(screenFace);

    // 3. North Panoramic Floor-to-Ceiling Glass Curtain Wall (z = -5.12) looking onto real city HDRI!
    const topBeam = new THREE.Mesh(new THREE.BoxGeometry(16.48, 0.24, 0.28), mullionMat);
    topBeam.position.set(0, 3.82, -5.12);
    shellGroup.add(topBeam);

    const lowSill = new THREE.Mesh(new THREE.BoxGeometry(16.48, 0.42, 0.28), plasterMat);
    lowSill.position.set(0, 0.21, -5.12);
    lowSill.receiveShadow = true;
    shellGroup.add(lowSill);

    for (let mx = -8.0; mx <= 8.01; mx += 2.666) {
      const mullion = new THREE.Mesh(new THREE.BoxGeometry(0.11, 3.85, 0.18), mullionMat);
      mullion.position.set(mx, 1.925, -5.12);
      mullion.castShadow = true;
      shellGroup.add(mullion);
    }

    // Overhead architectural lighting track beam connecting all 4 hanging pendant lamps cleanly
    const lightTrack = new THREE.Mesh(new THREE.BoxGeometry(16.2, 0.1, 0.14), mullionMat);
    lightTrack.position.set(0, 3.82, -2.0);
    shellGroup.add(lightTrack);

    const curtainGlass = new THREE.Mesh(
      new THREE.PlaneGeometry(16.0, 3.3),
      new THREE.MeshPhysicalMaterial({
        color: 0xdbeafe,
        transparent: true,
        opacity: 0.14,
        roughness: 0.08,
        metalness: 0.1,
        reflectivity: 0.7,
        side: THREE.DoubleSide,
      })
    );
    curtainGlass.position.set(0, 2.08, -5.12);
    shellGroup.add(curtainGlass);

    // =========================================================================
    // SUBTLE FLOOR WORKFLOW GUIDE STRIPS (① -> ② -> ③ -> ④)
    // =========================================================================
    const floorRailMats: THREE.MeshBasicMaterial[] = [];
    const chevronMeshes: THREE.Mesh[] = [];
    const railSegments: Array<{ x1: number; x2: number; color: number }> = [
      { x1: -5.2, x2: -1.8, color: 0x0ea5e9 },
      { x1: -1.8, x2: 1.6, color: 0x6366f1 },
      { x1: 1.6, x2: 5.0, color: 0x10b981 },
    ];
    railSegments.forEach((seg) => {
      const len = seg.x2 - seg.x1;
      const midX = (seg.x1 + seg.x2) / 2;
      const mat = new THREE.MeshBasicMaterial({
        color: seg.color,
        transparent: true,
        opacity: 0.28,
      });
      floorRailMats.push(mat);
      const rail = new THREE.Mesh(new THREE.PlaneGeometry(len - 0.55, 0.065), mat);
      rail.rotation.x = -Math.PI / 2;
      rail.position.set(midX, 0.008, -0.45);
      shellGroup.add(rail);

      // Sleek directional arrow triangle on oak floor showing handoff direction ->
      const arrowShape = new THREE.Shape();
      arrowShape.moveTo(-0.14, -0.11);
      arrowShape.lineTo(0.16, 0);
      arrowShape.lineTo(-0.14, 0.11);
      arrowShape.closePath();
      const arrowGeo = new THREE.ShapeGeometry(arrowShape);
      const arrowMesh = new THREE.Mesh(arrowGeo, mat);
      arrowMesh.rotation.x = -Math.PI / 2;
      arrowMesh.position.set(midX, 0.01, -0.45);
      shellGroup.add(arrowMesh);
      chevronMeshes.push(arrowMesh);
    });

    // Subtle circular floor station rings under each specialist's standing zone
    WORKER_STATIONS.forEach((st) => {
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(0.42, 0.49, 32),
        new THREE.MeshBasicMaterial({
          color: st.accentNum,
          transparent: true,
          opacity: 0.45,
          side: THREE.DoubleSide,
        })
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(st.standPos[0], 0.009, st.standPos[2]);
      shellGroup.add(ring);
    });

    // Glowing Handoff Dossier Folder carried visibly by walking specialist during handoff!
    const dossierGroup = new THREE.Group();
    const dossierBodyMat = new THREE.MeshStandardMaterial({
      color: 0x0ea5e9,
      emissive: 0x0ea5e9,
      emissiveIntensity: 0.65,
      roughness: 0.3,
      metalness: 0.1,
    });
    const dossierMesh = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.045, 0.36), dossierBodyMat);
    const dossierPages = new THREE.Mesh(
      new THREE.BoxGeometry(0.25, 0.03, 0.33),
      new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.8 })
    );
    dossierPages.position.y = 0.015;
    dossierGroup.add(dossierMesh, dossierPages);
    dossierGroup.visible = false;
    scene.add(dossierGroup);

    // Warm Ceramic Coffee Mug prop carried during Coffee Cart & Lounge Sofa break!
    const mugGroup = new THREE.Group();
    const mugBody = new THREE.Mesh(
      new THREE.CylinderGeometry(0.056, 0.048, 0.125, 16),
      new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.25, metalness: 0.05 })
    );
    const mugBand = new THREE.Mesh(
      new THREE.CylinderGeometry(0.057, 0.054, 0.036, 16),
      new THREE.MeshStandardMaterial({ color: 0xb45309, roughness: 0.38 })
    );
    const mugCoffee = new THREE.Mesh(
      new THREE.CircleGeometry(0.048, 14),
      new THREE.MeshStandardMaterial({ color: 0x451a03, roughness: 0.18 })
    );
    mugCoffee.rotation.x = -Math.PI / 2;
    mugCoffee.position.y = 0.058;
    const mugHandle = new THREE.Mesh(
      new THREE.TorusGeometry(0.035, 0.01, 8, 14, Math.PI),
      new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.25 })
    );
    mugHandle.rotation.z = -Math.PI / 2;
    mugHandle.position.set(0.052, 0.0, 0);
    mugGroup.add(mugBody, mugBand, mugCoffee, mugHandle);
    mugGroup.visible = false;
    scene.add(mugGroup);

    // Real soft ambient-occlusion ground contact shadow texture (eliminates floating-feet feel!)
    const contactShadowTex = createContactShadowTexture();
    const contactShadowGeo = new THREE.PlaneGeometry(0.82, 0.62);
    const contactShadowMat = new THREE.MeshBasicMaterial({
      map: contactShadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.9,
    });

    // Dispatch pulse flying from Desk ④ up into the live Wall Command Screen on step 3->4 completion
    const dispatchBeam = new THREE.Mesh(
      new THREE.SphereGeometry(0.11, 14, 14),
      new THREE.MeshBasicMaterial({ color: 0x34d399 })
    );
    dispatchBeam.visible = false;
    scene.add(dispatchBeam);

    // =========================================================================
    // HDRI CITY SKYLINE ENVIRONMENT LOADER (Cached, zero flicker)
    // =========================================================================
    const pmrem = new THREE.PMREMGenerator(renderer);
    pmrem.compileEquirectangularShader();
    const rgbeLoader = new RGBELoader();
    const hdriCache = new Map<TimePreset, { env: THREE.Texture; bg: THREE.Texture }>();
    let disposed = false;

    const applyLightingPreset = (preset: TimePreset) => {
      const cfg = TIME_PRESETS[preset];
      renderer.toneMappingExposure = cfg.exposure;
      scene.environmentIntensity = cfg.envIntensity;
      scene.backgroundIntensity = cfg.bgIntensity;
      sunLight.position.set(...cfg.sunPos);
      sunLight.color.setHex(cfg.sunColor);
      sunLight.intensity = cfg.sunIntensity;
      hemiLight.color.setHex(cfg.hemiSky);
      hemiLight.groundColor.setHex(cfg.hemiGround);
      hemiLight.intensity = cfg.hemiIntensity;
      ceilingLights.forEach((pt) => {
        pt.intensity = cfg.ceilingLampIntensity;
      });

      const cached = hdriCache.get(preset);
      if (cached) {
        scene.environment = cached.env;
        scene.background = cached.bg;
        return;
      }
      rgbeLoader.load(
        cfg.hdri,
        (hdrTex) => {
          if (disposed) {
            hdrTex.dispose();
            return;
          }
          hdrTex.mapping = THREE.EquirectangularReflectionMapping;
          const envRT = pmrem.fromEquirectangular(hdrTex);
          hdriCache.set(preset, { env: envRT.texture, bg: hdrTex });
          if (liveRef.current.timePreset === preset) {
            scene.environment = envRT.texture;
            scene.background = hdrTex;
          }
        },
        undefined,
        () => {
          // ignore transient hdri error
        }
      );
    };
    applyTimePresetRef.current = applyLightingPreset;
    applyLightingPreset('day');

    // =========================================================================
    // LOAD OFFICE FURNITURE GLB + 4 REAL RIGGED 3D HUMAN SPECIALISTS
    // =========================================================================
    const gltfLoader = new GLTFLoader();
    const dracoLoader = new DRACOLoader();
    dracoLoader.setDecoderPath('/assets/draco/');
    gltfLoader.setDRACOLoader(dracoLoader);
    let activeOfficeGroup: THREE.Object3D | null = null;

    interface WorkerAgent {
      meta: StationMeta;
      spec: AvatarSpec;
      root: THREE.Object3D;
      shadowDecal: THREE.Mesh;
      bones: KeyBones;
      mixer: THREE.AnimationMixer;
      actions: Record<string, THREE.AnimationAction>;
      currentAction: string;
      seatPos: THREE.Vector3;
      aisleExitPos: THREE.Vector3;
      standFrontPos: THREE.Vector3;
      homeRotY: number;
      posture: 'sit_work' | 'stand_up' | 'sit_down' | 'stand_walk' | 'stand_talk' | 'pour_coffee' | 'sit_sofa';
      sitBlend: number;
      sofaBlend: number;
      carryBlend: number;
      reachBlend: number;
      coffeeBlend: number;
      statusTag: string;
    }

    const workers: WorkerAgent[] = [];
    const teamGroup = new THREE.Group();
    scene.add(teamGroup);

    const switchAction = (w: WorkerAgent, nextName: string, fadeSec = 0.25) => {
      if (w.currentAction === nextName) return;
      const next = w.actions[nextName] || w.actions['idle'];
      const prev = w.actions[w.currentAction];
      if (!next) return;
      next.reset().setEffectiveTimeScale(1).setEffectiveWeight(1).play();
      if (prev && prev !== next) {
        prev.crossFadeTo(next, fadeSec, false);
      }
      w.currentAction = nextName;
    };

    // Live Handoff Choreography State Machine (Workflow ①->②->③->④)
    const choreo = {
      stageIdx: 0 as HandoffStageIdx,
      phase: 'pause' as 'pause' | 'walk_out' | 'exchange' | 'walk_back',
      phaseTime: 0,
      dispatchFlash: 0,
      manualStageQueued: null as HandoffStageIdx | null,
    };

    // Independent Coffee Cart & Lounge Sofa Break State Machine (makes office feel genuinely alive!)
    const breakState = {
      workerIdx: 3, // Start with Dispatch specialist taking a quick coffee/sofa break while ①②③ work!
      phase: 'sofa_rest' as 'idle_wait' | 'to_coffee' | 'pour_coffee' | 'to_sofa' | 'sofa_rest' | 'to_desk',
      phaseTime: 0,
    };
    const COFFEE_SPOT = new THREE.Vector3(-5.25, 0, 3.05);
    const SOFA_SPOT_SEAT = new THREE.Vector3(-2.15, -0.24, 3.45);
    const SOFA_APPROACH = new THREE.Vector3(-2.15, 0, 2.65);

    const redrawWallScreen = () => {
      const st = liveRef.current;
      const script = HANDOFF_SCRIPTS[choreo.stageIdx];
      drawCommandScreenCanvas(screenCanvas, {
        enabled: st.enabled,
        eligible: st.eligibleProspectCount,
        active: st.activeInQueue,
        pending: st.pendingApprovals,
        sentToday: st.sentToday,
        dailyLimit: st.dailyLimit,
        replies7d: st.replies7d,
        handoffText:
          st.pendingApprovals > 0 && choreo.stageIdx === 1
            ? `③ 合规主管：收到草稿，当前 ${st.pendingApprovals} 封待你确认放行`
            : script.label,
      });
      screenTex.needsUpdate = true;
    };
    redrawScreenRef.current = redrawWallScreen;
    redrawWallScreen();

    triggerHandoffRef.current = (stage: HandoffStageIdx) => {
      // If the needed specialist is on break, smoothly bring them back to their desk first
      const sc = HANDOFF_SCRIPTS[stage];
      if (breakState.workerIdx === sc.fromIdx || breakState.workerIdx === sc.toIdx) {
        breakState.phase = 'idle_wait';
        breakState.phaseTime = 0;
        const bw = workers[breakState.workerIdx];
        if (bw) {
          bw.root.position.copy(bw.seatPos);
          bw.root.rotation.y = bw.homeRotY;
          bw.posture = 'sit_work';
          bw.statusTag = '办公中';
        }
      }
      choreo.manualStageQueued = stage;
      choreo.phase = 'pause';
      choreo.phaseTime = 99;
    };

    triggerBreakRef.current = () => {
      // Pick an available specialist not involved in the current handoff to go grab coffee & sit on sofa!
      const sc = HANDOFF_SCRIPTS[choreo.stageIdx];
      const candidates = [3, 0, 1, 2].filter((i) => i !== sc.fromIdx && i !== sc.toIdx);
      const chosen = candidates[0] ?? 3;
      if (breakState.workerIdx !== chosen && workers[breakState.workerIdx]) {
        const oldW = workers[breakState.workerIdx];
        oldW.root.position.copy(oldW.seatPos);
        oldW.root.rotation.y = oldW.homeRotY;
        oldW.posture = 'sit_work';
        oldW.statusTag = '办公中';
      }
      breakState.workerIdx = chosen;
      breakState.phase = 'to_coffee';
      breakState.phaseTime = 0;
    };

    const disposeObject = (obj: THREE.Object3D) => {
      obj.traverse((child) => {
        if ((child as THREE.Mesh).isMesh) {
          const mesh = child as THREE.Mesh;
          mesh.geometry?.dispose();
          const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          mats.forEach((m) => m?.dispose());
        }
      });
    };

    let officeLoaded = false;
    let charsLoaded = false;
    const markReadyIfDone = () => {
      if (officeLoaded && charsLoaded) {
        setLoadProgress(100);
        setLoadStatus('ready');
      }
    };

    const loadOfficeModel = (customUrl: string | null, customLabel: string | null) => {
      const targetUrl = customUrl || '/assets/office-glb/trade-office-master.glb';
      officeLoaded = false;
      setLoadStatus('loading');
      setLoadProgress(10);

      gltfLoader.load(
        targetUrl,
        (gltf) => {
          if (disposed) {
            disposeObject(gltf.scene);
            return;
          }
          if (activeOfficeGroup) {
            scene.remove(activeOfficeGroup);
            disposeObject(activeOfficeGroup);
            activeOfficeGroup = null;
          }
          const root = gltf.scene;
          root.traverse((obj) => {
            if ((obj as THREE.Mesh).isMesh) {
              const mesh = obj as THREE.Mesh;
              mesh.castShadow = true;
              mesh.receiveShadow = true;
            }
          });

          if (customUrl) {
            const box = new THREE.Box3().setFromObject(root);
            const size = new THREE.Vector3();
            const center = new THREE.Vector3();
            box.getSize(size);
            box.getCenter(center);
            const maxHoriz = Math.max(size.x, size.z, 0.01);
            const scaleFactor = 14 / maxHoriz;
            root.scale.setScalar(scaleFactor);
            root.position.set(-center.x * scaleFactor, -box.min.y * scaleFactor, -center.z * scaleFactor);
            teamGroup.visible = false;
            setCustomModelName(customLabel);
          } else {
            teamGroup.visible = true;
            setCustomModelName(null);
          }

          activeOfficeGroup = root;
          scene.add(root);
          officeLoaded = true;
          markReadyIfDone();
        },
        (evt) => {
          if (disposed) return;
          if (evt.total > 0) {
            setLoadProgress(Math.min(92, Math.round((evt.loaded / evt.total) * 90)));
          }
        },
        () => {
          if (disposed) return;
          setLoadStatus('error');
        }
      );
    };

    loadCustomGlbRef.current = loadOfficeModel;
    loadOfficeModel(null, null);

    // Load 4 DISTINCT REALISTIC CLOTHED HUMANS + Natural Mocap Idle / Walk / Talk Animation Clips!
    const loadGlbAsync = (url: string) =>
      new Promise<{ scene: THREE.Group; animations: THREE.AnimationClip[] }>((resolve, reject) => {
        gltfLoader.load(url, resolve, undefined, reject);
      });

    Promise.all([
      loadGlbAsync('/assets/office-glb/characters/F_Idle.glb'),
      loadGlbAsync('/assets/office-glb/characters/F_Walk.glb'),
      loadGlbAsync('/assets/office-glb/characters/F_Talk.glb'),
      loadGlbAsync('/assets/office-glb/characters/M_Idle.glb'),
      loadGlbAsync('/assets/office-glb/characters/M_Walk.glb'),
      loadGlbAsync('/assets/office-glb/characters/M_Talk.glb'),
      ...AVATAR_SPECS.map((sp) => loadGlbAsync(sp.url)),
    ])
      .then(([fIdle, fWalk, fTalk, mIdle, mWalk, mTalk, ...avatarGltfs]) => {
        if (disposed) return;

        const clipsByGender = {
          F: {
            idle: fIdle.animations[0],
            walk: fWalk.animations[0],
            talk: fTalk.animations[0],
          },
          M: {
            idle: mIdle.animations[0],
            walk: mWalk.animations[0],
            talk: mTalk.animations[0],
          },
        };

        WORKER_STATIONS.forEach((st, idx) => {
          const spec = AVATAR_SPECS[idx];
          const root = avatarGltfs[idx].scene;
          root.scale.setScalar(spec.scale);
          // Seat closer to desk so knees tuck under and hands rest naturally on keyboard; wide clearance walkway!
          const seatPos = new THREE.Vector3(st.deskX, spec.seatY, st.deskZ - 0.65);
          const aisleExitPos = new THREE.Vector3(st.deskX + 1.48, 0, st.deskZ - 0.15);
          const standFrontPos = new THREE.Vector3(st.deskX, 0, -0.68);
          const homeRotY = idx === 3 ? -0.18 : 0.0;

          root.position.copy(seatPos);
          root.rotation.y = homeRotY;

          root.traverse((child) => {
            if ((child as THREE.Mesh).isMesh) {
              const mesh = child as THREE.Mesh;
              mesh.castShadow = true;
              mesh.receiveShadow = true;
              mesh.frustumCulled = false;
              const rawMat = mesh.material;
              if (
                spec.tintOverrides &&
                (rawMat instanceof THREE.MeshStandardMaterial || rawMat instanceof THREE.MeshBasicMaterial)
              ) {
                const matName = (rawMat.name || '').toLowerCase();
                if (spec.tintOverrides.hairHex && matName.includes('hair')) {
                  const clonedMat = rawMat.clone();
                  clonedMat.color.setHex(spec.tintOverrides.hairHex);
                  mesh.material = clonedMat;
                } else if (
                  spec.tintOverrides.suitHex &&
                  (matName === 'mat-body' || matName.includes('outfit_top'))
                ) {
                  const clonedMat = rawMat.clone();
                  clonedMat.color.setHex(spec.tintOverrides.suitHex);
                  mesh.material = clonedMat;
                }
              }
            }
          });

          const bones = extractKeyBones(root);
          const mixer = new THREE.AnimationMixer(root);
          const gClips = clipsByGender[spec.gender];
          const actions: Record<string, THREE.AnimationAction> = {};

          if (gClips.idle) {
            actions['idle'] = mixer.clipAction(
              retargetClipToAvatar(gClips.idle, root, 'idle', spec.preserveRootY)
            );
          }
          if (gClips.walk) {
            actions['walk'] = mixer.clipAction(
              retargetClipToAvatar(gClips.walk, root, 'walk', spec.preserveRootY)
            );
          }
          if (gClips.talk) {
            const talkClip = retargetClipToAvatar(gClips.talk, root, 'agree', spec.preserveRootY);
            actions['agree'] = mixer.clipAction(talkClip);
            actions['headShake'] = mixer.clipAction(talkClip);
          }

          if (actions['idle']) {
            actions['idle'].play();
            mixer.update(idx * 0.85);
          }

          const startOnSofa = idx === breakState.workerIdx && breakState.phase === 'sofa_rest';
          if (startOnSofa) {
            root.position.set(SOFA_SPOT_SEAT.x, spec.sofaSeatY, SOFA_SPOT_SEAT.z);
            root.rotation.y = Math.PI - 0.28; // Natural relaxed 3/4 angle facing coffee table & colleagues!
          }

          const shadowDecal = new THREE.Mesh(contactShadowGeo, contactShadowMat);
          shadowDecal.rotation.x = -Math.PI / 2;
          shadowDecal.position.set(root.position.x, 0.006, root.position.z);
          teamGroup.add(shadowDecal);
          teamGroup.add(root);
          workers.push({
            meta: st,
            spec,
            root,
            shadowDecal,
            bones,
            mixer,
            actions,
            currentAction: 'idle',
            seatPos,
            aisleExitPos,
            standFrontPos,
            homeRotY,
            posture: startOnSofa ? 'sit_sofa' : 'sit_work',
            sitBlend: startOnSofa ? 0 : 1,
            sofaBlend: startOnSofa ? 1 : 0,
            carryBlend: 0,
            reachBlend: 0,
            coffeeBlend: startOnSofa ? 1 : 0,
            statusTag: startOnSofa ? '沙发小憩' : '工位办公',
          });
        });

        charsLoaded = true;
        markReadyIfDone();
      })
      .catch(() => {
        charsLoaded = true;
        markReadyIfDone();
      });

    // Resize Observer
    const handleResize = () => {
      if (!host) return;
      const w = Math.max(host.clientWidth, 320);
      const h = Math.max(host.clientHeight, 320);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    const ro = new ResizeObserver(handleResize);
    ro.observe(host);

    // Animation Loop
    let rafId = 0;
    const clock = new THREE.Clock();
    const projVec = new THREE.Vector3();
    let lastPinUpdate = 0;

    const animate = () => {
      rafId = requestAnimationFrame(animate);
      const delta = Math.min(clock.getDelta(), 0.05);
      const elapsed = clock.getElapsedTime();

      // Update all 4 skeletal AnimationMixers
      for (const w of workers) {
        w.mixer.update(delta);
      }

      // Smooth camera flight
      if (flight.active) {
        camera.position.lerp(flight.targetPos, Math.min(1, delta * 4.0));
        controls.target.lerp(flight.targetLook, Math.min(1, delta * 4.2));
        if (
          camera.position.distanceTo(flight.targetPos) < 0.06 &&
          controls.target.distanceTo(flight.targetLook) < 0.06
        ) {
          flight.active = false;
        }
      }
      controls.update();
      // Keep camera smoothly inside the real 4-wall office interior (never clips outside into thin air!)
      camera.position.x = THREE.MathUtils.clamp(camera.position.x, -7.25, 7.25);
      camera.position.y = THREE.MathUtils.clamp(camera.position.y, 1.15, 3.45);
      camera.position.z = THREE.MathUtils.clamp(camera.position.z, -4.0, 6.75);
      controls.target.x = THREE.MathUtils.clamp(controls.target.x, -6.8, 6.8);
      controls.target.y = THREE.MathUtils.clamp(controls.target.y, 0.7, 2.6);
      controls.target.z = THREE.MathUtils.clamp(controls.target.z, -4.4, 4.5);

      // Compliance desk gentle amber pulse when approvals are pending
      const hasPending = liveRef.current.pendingApprovals > 0;
      complianceBeaconLight.intensity = hasPending ? 4.5 + Math.sin(elapsed * 3.2) * 2.2 : 0;

      // =======================================================================
      // 1) SMOOTH CURVED WALKING + HAND-LOCKED FOLDER + SMOOTH STAND-UP/SIT-DOWN
      // 2) SIMULTANEOUS COFFEE CART & LOUNGE SOFA BREAK LIFE CYCLE
      // =======================================================================
      const walkAlongSmoothCurve = (
        w: WorkerAgent,
        pts: THREE.Vector3[],
        tNorm: number,
        durationSec: number
      ) => {
        const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal', 0.35);
        const clampedT = Math.min(1, Math.max(0, tNorm));
        // Smooth ease-in-out S-curve for acceleration & deceleration!
        const eased = clampedT * clampedT * (3 - 2 * clampedT);
        const pos = curve.getPointAt(eased);
        const tangent = curve.getTangentAt(Math.min(0.995, eased));
        const prevX = w.root.position.x;
        const prevZ = w.root.position.z;
        w.root.position.set(pos.x, 0, pos.z);
        if (Math.hypot(tangent.x, tangent.z) > 0.01) {
          const targetAngle = Math.atan2(tangent.x, tangent.z);
          w.root.rotation.y = lerpAngle(w.root.rotation.y, targetAngle, 1 - Math.exp(-8.5 * delta));
        }
        // Sync walk animation playback speed to real stride speed so feet never skate on floor!
        const instSpeed = Math.hypot(pos.x - prevX, pos.z - prevZ) / Math.max(delta, 0.008);
        const walkAct = w.actions['walk'];
        if (walkAct) {
          const avgSpeed = curve.getLength() / Math.max(0.5, durationSec);
          const strideScale = THREE.MathUtils.clamp((instSpeed * 0.65 + avgSpeed * 0.35) / 1.25, 0.55, 1.35);
          walkAct.setEffectiveTimeScale(strideScale);
        }
      };

      if (workers.length === 4 && teamGroup.visible) {
        // --- A. WORKFLOW HANDOFF STATE MACHINE ---
        choreo.phaseTime += delta;
        const script = HANDOFF_SCRIPTS[choreo.stageIdx];
        const sender = workers[script.fromIdx];
        const receiver = workers[script.toIdx];

        floorRailMats.forEach((m, idx) => {
          const isCur = idx === choreo.stageIdx && choreo.phase !== 'pause';
          m.opacity = isCur ? 0.72 + Math.sin(elapsed * 5) * 0.2 : 0.22;
        });

        const standBesideChair = new THREE.Vector3(sender.aisleExitPos.x, 0, sender.seatPos.z + 0.05);
        // Stop cleanly 56cm clear in front of target desk (desk front edge is -1.52 -> stop at -0.96, ZERO clipping!)
        const meetPt = new THREE.Vector3(receiver.meta.deskX + 0.35, 0, -0.96);
        const outPath = [
          standBesideChair,
          new THREE.Vector3(sender.aisleExitPos.x, 0, -0.32),
          new THREE.Vector3((sender.aisleExitPos.x + meetPt.x) * 0.5, 0, -0.22),
          meetPt,
        ];
        const backPath = [...outPath].reverse();

        const standUpDur = 0.55;
        const walkOutDur = 2.75;
        const exchangeDur = 2.5;
        const walkBackDur = 2.75;
        const sitDownDur = 0.55;
        const pauseDur = liveRef.current.enabled ? 1.8 : 2.8;

        let dossierHolder: WorkerAgent | null = null;
        let dossierPlacedOnDesk = false;
        let deskDropPos: THREE.Vector3 | null = null;

        if (choreo.phase === 'pause') {
          workers.forEach((w, idx) => {
            if (idx === breakState.workerIdx && breakState.phase !== 'idle_wait') return;
            w.root.position.lerp(w.seatPos, 1 - Math.exp(-9 * delta));
            w.root.rotation.y = lerpAngle(w.root.rotation.y, w.homeRotY, 1 - Math.exp(-8 * delta));
            w.posture = 'sit_work';
            w.statusTag = idx === 2 && hasPending ? '审阅待放行' : '工位办公';
            switchAction(w, 'idle', 0.3);
          });

          if (choreo.phaseTime >= pauseDur) {
            let nextStage: HandoffStageIdx;
            if (choreo.manualStageQueued !== null) {
              nextStage = choreo.manualStageQueued;
              choreo.manualStageQueued = null;
            } else {
              nextStage = ((choreo.stageIdx + 1) % 3) as HandoffStageIdx;
              const ns = HANDOFF_SCRIPTS[nextStage];
              if (
                breakState.phase !== 'idle_wait' &&
                (breakState.workerIdx === ns.fromIdx || breakState.workerIdx === ns.toIdx)
              ) {
                nextStage = ((nextStage + 1) % 3) as HandoffStageIdx;
              }
            }
            choreo.stageIdx = nextStage;
            setActiveHandoffIdx(choreo.stageIdx);
            choreo.phase = 'walk_out';
            choreo.phaseTime = 0;
          }
        } else if (choreo.phase === 'walk_out') {
          if (choreo.phaseTime < standUpDur) {
            // Smooth stand-up from chair and step clear of desk before walking!
            const u = choreo.phaseTime / standUpDur;
            const s = u * u * (3 - 2 * u);
            sender.posture = 'stand_up';
            sender.statusTag = '起身交接';
            sender.root.position.lerpVectors(sender.seatPos, standBesideChair, s);
            sender.root.rotation.y = lerpAngle(sender.root.rotation.y, Math.PI * 0.45, 1 - Math.exp(-7 * delta));
            switchAction(sender, 'idle', 0.25);
            dossierHolder = sender;
          } else {
            const wt = Math.min(1, (choreo.phaseTime - standUpDur) / walkOutDur);
            sender.posture = 'stand_walk';
            sender.statusTag = '走动交接';
            walkAlongSmoothCurve(sender, outPath, wt, walkOutDur);
            switchAction(sender, 'walk', 0.22);
            dossierHolder = sender;
            if (wt >= 1) {
              choreo.phase = 'exchange';
              choreo.phaseTime = 0;
            }
          }
        } else if (choreo.phase === 'exchange') {
          sender.posture = 'stand_talk';
          sender.statusTag = '面对面交接';
          const toDeskAngle = Math.atan2(
            receiver.meta.deskX - sender.root.position.x,
            receiver.meta.deskZ - sender.root.position.z
          );
          sender.root.rotation.y = lerpAngle(sender.root.rotation.y, toDeskAngle, 1 - Math.exp(-8 * delta));
          switchAction(sender, 'agree', 0.28);

          receiver.posture = 'sit_work';
          receiver.statusTag = '接收交接';
          switchAction(receiver, 'idle', 0.25);

          // First 45%: sender holds folder & reaches arm forward to desk; next 55%: folder rests FLUSH on desk (y = 0.805)!
          const placeProgress = choreo.phaseTime / exchangeDur;
          if (placeProgress < 0.42) {
            dossierHolder = sender;
          } else {
            dossierPlacedOnDesk = true;
            // Place cleanly on the open front-right corner of the desk, completely clear of the laptop!
            deskDropPos = new THREE.Vector3(receiver.meta.deskX + 0.48, 0.806, receiver.meta.deskZ + 0.24);
          }

          if (choreo.stageIdx === 2 && placeProgress > 0.48 && choreo.dispatchFlash <= 0) {
            choreo.dispatchFlash = 1.0;
          }
          if (choreo.phaseTime >= exchangeDur) {
            choreo.phase = 'walk_back';
            choreo.phaseTime = 0;
          }
        } else if (choreo.phase === 'walk_back') {
          if (choreo.phaseTime < walkBackDur) {
            const wt = Math.min(1, choreo.phaseTime / walkBackDur);
            sender.posture = 'stand_walk';
            sender.statusTag = '返回工位';
            walkAlongSmoothCurve(sender, backPath, wt, walkBackDur);
            switchAction(sender, 'walk', 0.22);
          } else {
            // Smooth sit-down back into desk chair!
            const u = Math.min(1, (choreo.phaseTime - walkBackDur) / sitDownDur);
            const s = u * u * (3 - 2 * u);
            sender.posture = 'sit_down';
            sender.statusTag = '坐回工位';
            sender.root.position.lerpVectors(standBesideChair, sender.seatPos, s);
            sender.root.rotation.y = lerpAngle(sender.root.rotation.y, sender.homeRotY, 1 - Math.exp(-8 * delta));
            switchAction(sender, 'idle', 0.25);
            if (u >= 1) {
              sender.root.position.copy(sender.seatPos);
              sender.root.rotation.y = sender.homeRotY;
              sender.posture = 'sit_work';
              sender.statusTag = '工位办公';
              choreo.phase = 'pause';
              choreo.phaseTime = 0;
            }
          }
        }

        // --- B. COFFEE CART & LOUNGE SOFA BREAK LIFE CYCLE (Smooth Curves + Smooth Sit/Stand!) ---
        const bw = workers[breakState.workerIdx];
        if (bw) {
          breakState.phaseTime += delta;
          const bwStandSide = new THREE.Vector3(bw.aisleExitPos.x, 0, bw.seatPos.z + 0.05);
          const bwSofaTarget = new THREE.Vector3(SOFA_SPOT_SEAT.x, bw.spec.sofaSeatY, SOFA_SPOT_SEAT.z);

          if (breakState.phase === 'idle_wait') {
            if (breakState.phaseTime > 9.0) {
              const cands = [3, 0, 1, 2].filter(
                (i) => i !== script.fromIdx && i !== script.toIdx
              );
              breakState.workerIdx = cands[Math.floor(elapsed) % cands.length] ?? 3;
              breakState.phase = 'to_coffee';
              breakState.phaseTime = 0;
            }
          } else if (breakState.phase === 'to_coffee') {
            const walkDur = 4.2;
            if (breakState.phaseTime < standUpDur) {
              const s = (breakState.phaseTime / standUpDur) ** 2 * (3 - 2 * (breakState.phaseTime / standUpDur));
              bw.posture = 'stand_up';
              bw.statusTag = '起身茶歇';
              bw.root.position.lerpVectors(bw.seatPos, bwStandSide, s);
              switchAction(bw, 'idle', 0.25);
            } else {
              const wt = Math.min(1, (breakState.phaseTime - standUpDur) / walkDur);
              const path = [
                bwStandSide,
                new THREE.Vector3(bw.aisleExitPos.x, 0, 1.35),
                new THREE.Vector3(-4.2, 0, 1.45),
                COFFEE_SPOT,
              ];
              bw.posture = 'stand_walk';
              bw.statusTag = '去倒咖啡';
              walkAlongSmoothCurve(bw, path, wt, walkDur);
              switchAction(bw, 'walk', 0.22);
              if (wt >= 1) {
                breakState.phase = 'pour_coffee';
                breakState.phaseTime = 0;
              }
            }
          } else if (breakState.phase === 'pour_coffee') {
            bw.root.position.lerp(COFFEE_SPOT, 1 - Math.exp(-8 * delta));
            bw.root.rotation.y = lerpAngle(bw.root.rotation.y, -Math.PI * 0.35, 1 - Math.exp(-7 * delta));
            bw.posture = 'pour_coffee';
            bw.statusTag = '倒水喝咖啡';
            switchAction(bw, 'idle', 0.25);
            if (breakState.phaseTime > 3.6) {
              breakState.phase = 'to_sofa';
              breakState.phaseTime = 0;
            }
          } else if (breakState.phase === 'to_sofa') {
            const walkDur = 2.6;
            if (breakState.phaseTime < walkDur) {
              const wt = Math.min(1, breakState.phaseTime / walkDur);
              bw.posture = 'stand_walk';
              bw.statusTag = '前往沙发休息';
              walkAlongSmoothCurve(
                bw,
                [COFFEE_SPOT, new THREE.Vector3(-3.6, 0, 2.55), SOFA_APPROACH],
                wt,
                walkDur
              );
              switchAction(bw, 'walk', 0.22);
            } else {
              // Smooth sit-down onto lounge sofa!
              const u = Math.min(1, (breakState.phaseTime - walkDur) / sitDownDur);
              const s = u * u * (3 - 2 * u);
              bw.posture = 'sit_sofa';
              bw.statusTag = '沙发小憩';
              bw.root.position.lerpVectors(SOFA_APPROACH, bwSofaTarget, s);
              bw.root.rotation.y = lerpAngle(bw.root.rotation.y, Math.PI - 0.28, 1 - Math.exp(-7 * delta));
              switchAction(bw, 'idle', 0.25);
              if (u >= 1) {
                breakState.phase = 'sofa_rest';
                breakState.phaseTime = 0;
              }
            }
          } else if (breakState.phase === 'sofa_rest') {
            bw.root.position.lerp(bwSofaTarget, 1 - Math.exp(-8 * delta));
            bw.root.rotation.y = lerpAngle(bw.root.rotation.y, Math.PI - 0.28, 1 - Math.exp(-7 * delta));
            bw.posture = 'sit_sofa';
            bw.statusTag = '沙发小憩';
            switchAction(bw, 'idle', 0.25);
            if (breakState.phaseTime > 8.5) {
              breakState.phase = 'to_desk';
              breakState.phaseTime = 0;
            }
          } else if (breakState.phase === 'to_desk') {
            const walkDur = 4.0;
            if (breakState.phaseTime < standUpDur) {
              const u = breakState.phaseTime / standUpDur;
              const s = u * u * (3 - 2 * u);
              bw.posture = 'stand_up';
              bw.statusTag = '起身回工位';
              bw.root.position.lerpVectors(bwSofaTarget, SOFA_APPROACH, s);
              switchAction(bw, 'idle', 0.25);
            } else if (breakState.phaseTime < standUpDur + walkDur) {
              const wt = Math.min(1, (breakState.phaseTime - standUpDur) / walkDur);
              const backDeskPath = [
                SOFA_APPROACH,
                new THREE.Vector3(bw.aisleExitPos.x, 0, 1.35),
                new THREE.Vector3(bw.aisleExitPos.x, 0, -0.35),
                bwStandSide,
              ];
              bw.posture = 'stand_walk';
              bw.statusTag = '休息完毕回工位';
              walkAlongSmoothCurve(bw, backDeskPath, wt, walkDur);
              switchAction(bw, 'walk', 0.22);
            } else {
              const u = Math.min(1, (breakState.phaseTime - standUpDur - walkDur) / sitDownDur);
              const s = u * u * (3 - 2 * u);
              bw.posture = 'sit_down';
              bw.statusTag = '坐回工位';
              bw.root.position.lerpVectors(bwStandSide, bw.seatPos, s);
              bw.root.rotation.y = lerpAngle(bw.root.rotation.y, bw.homeRotY, 1 - Math.exp(-8 * delta));
              switchAction(bw, 'idle', 0.25);
              if (u >= 1) {
                bw.root.position.copy(bw.seatPos);
                bw.root.rotation.y = bw.homeRotY;
                bw.posture = 'sit_work';
                bw.statusTag = '工位办公';
                breakState.phase = 'idle_wait';
                breakState.phaseTime = 0;
              }
            }
          }
        }

        // --- C. SMOOTHLY BLEND ALL POSTURE WEIGHTS & APPLY BONE DELTAS AFTER MIXER ---
        const blendRate = 1 - Math.exp(-7.5 * delta);
        let mugHeldBy: WorkerAgent | null = null;

        workers.forEach((w, idx) => {
          const wantSit = w.posture === 'sit_work' || w.posture === 'sit_down' ? 1 : 0;
          const wantSofa = w.posture === 'sit_sofa' ? 1 : 0;
          const wantCarry = dossierHolder === w ? 1 : 0;
          const wantReach = dossierHolder === w && choreo.phase === 'exchange' ? 1 : 0;
          const wantCoffee =
            w.posture === 'pour_coffee' ||
            (idx === breakState.workerIdx && breakState.phase === 'to_sofa')
              ? 1
              : 0;

          w.sitBlend = THREE.MathUtils.lerp(w.sitBlend, wantSit, blendRate);
          w.sofaBlend = THREE.MathUtils.lerp(w.sofaBlend, wantSofa, blendRate);
          w.carryBlend = THREE.MathUtils.lerp(w.carryBlend, wantCarry, blendRate);
          w.reachBlend = THREE.MathUtils.lerp(w.reachBlend, wantReach, blendRate);
          w.coffeeBlend = THREE.MathUtils.lerp(w.coffeeBlend, wantCoffee, blendRate);

          applySeatedTypingPose(w.bones, w.root, elapsed, idx * 1.7, w.sitBlend);
          applySofaRelaxPose(w.bones, w.root, elapsed, w.sofaBlend);
          applyCarryDossierPose(w.bones, w.root, w.carryBlend, w.reachBlend);
          applyCoffeeSipStandingPose(w.bones, w.root, elapsed, w.coffeeBlend);

          if (w.sofaBlend > 0.35 || w.coffeeBlend > 0.35) {
            mugHeldBy = w;
          }

          // Update real ground contact shadow directly beneath each specialist's feet!
          const isGroundedStanding = w.sitBlend < 0.5 && w.sofaBlend < 0.5;
          w.shadowDecal.visible = isGroundedStanding;
          w.shadowDecal.position.set(w.root.position.x, 0.006, w.root.position.z);
        });

        // --- D. HAND-LOCKED DOSSIER FOLDER (Clean upright palm carry, ZERO clipping/floating!) ---
        if (dossierHolder) {
          const h = dossierHolder as WorkerAgent;
          h.root.updateMatrixWorld(true);
          dossierBodyMat.color.setHex(script.color);
          dossierBodyMat.emissive.setHex(script.color);
          if (h.bones.rightHand) {
            const handPos = new THREE.Vector3();
            h.bones.rightHand.getWorldPosition(handPos);
            dossierGroup.visible = true;
            dossierGroup.position.set(handPos.x, Math.max(0.82, handPos.y - 0.03), handPos.z);
            dossierGroup.rotation.set(0.18, h.root.rotation.y, 0.06);
          }
        } else if (dossierPlacedOnDesk && deskDropPos) {
          dossierBodyMat.color.setHex(script.color);
          dossierBodyMat.emissive.setHex(script.color);
          dossierGroup.visible = true;
          dossierGroup.position.lerp(deskDropPos, 1 - Math.exp(-12 * delta));
          dossierGroup.rotation.set(0, 0.14, 0);
        } else {
          dossierGroup.visible = false;
        }

        // --- E. HAND-LOCKED CERAMIC COFFEE MUG (Always upright in right palm!) ---
        if (mugHeldBy) {
          const holder = mugHeldBy as WorkerAgent;
          holder.root.updateMatrixWorld(true);
          if (holder.bones.rightHand) {
            const handWorld = new THREE.Vector3();
            holder.bones.rightHand.getWorldPosition(handWorld);
            mugGroup.visible = true;
            mugGroup.position.set(handWorld.x, handWorld.y - 0.015, handWorld.z);
            mugGroup.rotation.set(0, holder.root.rotation.y, 0);
          }
        } else {
          mugGroup.visible = false;
        }
      }

      // Animate emerald dispatch beam shooting from Station ④ into the East Live Command Screen
      if (choreo.dispatchFlash > 0) {
        choreo.dispatchFlash = Math.max(0, choreo.dispatchFlash - delta * 1.1);
        const u = 1 - choreo.dispatchFlash;
        dispatchBeam.visible = true;
        dispatchBeam.position.set(
          THREE.MathUtils.lerp(5.1, 7.82, u),
          THREE.MathUtils.lerp(0.95, 2.05, u) + Math.sin(u * Math.PI) * 0.55,
          THREE.MathUtils.lerp(-1.9, -1.65, u)
        );
      } else {
        dispatchBeam.visible = false;
      }

      renderer.render(scene, camera);

      // Project floating role badges right above each specialist's live 3D head position
      if (elapsed - lastPinUpdate > 0.08) {
        lastPinUpdate = elapsed;
        const w = renderer.domElement.clientWidth;
        const h = renderer.domElement.clientHeight;
        const next: Record<string, { x: number; y: number; visible: boolean }> = {};
        const nextModes: Record<string, string> = {};
        WORKER_STATIONS.forEach((st, idx) => {
          const worker = workers[idx];
          const anchorX = worker ? worker.root.position.x : st.deskX;
          const anchorZ = worker ? worker.root.position.z : st.deskZ - 0.78;
          const isSeated = worker?.posture === 'sit_work' || worker?.posture === 'sit_sofa';
          const headY = isSeated ? 1.68 : 2.08;
          projVec.set(anchorX, headY, anchorZ).project(camera);
          const visible = projVec.z >= -1 && projVec.z <= 1;
          next[st.id] = {
            x: (projVec.x * 0.5 + 0.5) * w,
            y: (-projVec.y * 0.5 + 0.5) * h,
            visible,
          };
          if (worker) nextModes[st.id] = worker.statusTag;
        });
        setPinCoords(next);
        setWorkerModes(nextModes);
      }
    };
    animate();

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      ro.disconnect();
      controls.removeEventListener('start', cancelFlight);
      controls.dispose();
      if (activeOfficeGroup) disposeObject(activeOfficeGroup);
      wallSignTex.dispose();
      screenTex.dispose();
      contactShadowTex.dispose();
      contactShadowGeo.dispose();
      contactShadowMat.dispose();
      hdriCache.forEach(({ env, bg }) => {
        env.dispose();
        bg.dispose();
      });
      pmrem.dispose();
      dracoLoader.dispose();
      renderer.dispose();
      if (customBlobUrlRef.current) {
        URL.revokeObjectURL(customBlobUrlRef.current);
        customBlobUrlRef.current = null;
      }
    };
  }, []);

  const currentStation = useMemo(
    () => OFFICE_STATIONS.find((z) => z.id === activeStation) || OFFICE_STATIONS[0],
    [activeStation]
  );

  const stationBadgeText = (id: StationId): string => {
    if (id === 'discovery') return `可领 ${eligibleProspectCount}`;
    if (id === 'outreach') return `队列 ${activeInQueue}`;
    if (id === 'compliance') return pendingApprovals > 0 ? `待审 ${pendingApprovals}` : '已清空';
    if (id === 'dispatch') return `今日 ${sentToday}/${dailyLimit}`;
    return '';
  };

  const activeHandoffBanner =
    pendingApprovals > 0 && activeHandoffIdx === 1
      ? `② 起草专员 → ③ 合规主管：当前 ${pendingApprovals} 封待你确认放行`
      : HANDOFF_SCRIPTS[activeHandoffIdx].label;

  return (
    <div
      ref={stageCardRef}
      className="relative overflow-hidden border-b border-slate-200/80 bg-slate-950 dark:border-slate-800"
    >
      {/* Unified Executive Top Control Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-slate-950/95 px-4 py-2.5 text-slate-100 backdrop-blur-md">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-2">
            <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-sky-500/15 text-sky-400 ring-1 ring-sky-400/25">
              <Users className="h-4 w-4" />
            </span>
            <div className="flex items-center gap-2">
              <span className="text-sm font-semibold tracking-tight text-white">
                自动开发 · 3D 办公大厅
              </span>
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                  enabled
                    ? 'bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-400/30'
                    : 'bg-slate-800 text-slate-300 ring-1 ring-white/10'
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    enabled ? 'animate-pulse bg-emerald-400' : 'bg-slate-400'
                  }`}
                />
                {enabled ? '团队协作运行中' : '待启动 · 演示交接'}
              </span>
              {!senderReady && (
                <span className="rounded-full bg-rose-500/15 px-2 py-0.5 text-[11px] text-rose-300 ring-1 ring-rose-400/30">
                  未配置发件邮箱
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            size="sm"
            variant="ghost"
            disabled={togglingAutoPull}
            onClick={() => onToggleAutoPull(!autoEnrollEnabled)}
            className={`h-7 rounded-lg border px-2.5 text-xs ${
              autoEnrollEnabled
                ? 'border-sky-400/35 bg-sky-500/15 text-sky-200 hover:bg-sky-500/25'
                : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
            }`}
          >
            <Zap className="mr-1 h-3.5 w-3.5" />
            自动领客：{autoEnrollEnabled ? '开' : '关'}
          </Button>

          <Button
            size="sm"
            variant="ghost"
            disabled={pulling || eligibleProspectCount === 0}
            onClick={handlePullAndAnimate}
            className="h-7 rounded-lg border border-white/10 bg-white/5 px-2.5 text-xs text-slate-200 hover:bg-white/10"
          >
            <UserPlus className="mr-1 h-3.5 w-3.5" />
            立即领客{eligibleProspectCount > 0 ? ` (${eligibleProspectCount})` : ''}
          </Button>

          {pendingApprovals > 0 && (
            <Button
              size="sm"
              variant="ghost"
              disabled={loading}
              onClick={handleApproveAndAnimate}
              className="h-7 rounded-lg border border-emerald-400/35 bg-emerald-500/15 px-2.5 text-xs text-emerald-200 hover:bg-emerald-500/25"
            >
              <ShieldCheck className="mr-1 h-3.5 w-3.5" />
              一键放行 ({pendingApprovals})
            </Button>
          )}

          {isAdmin ? (
            <>
              <input
                ref={fileInputRef}
                type="file"
                accept=".glb,.gltf"
                className="hidden"
                onChange={handleFileChange}
              />
              <Button
                size="sm"
                variant="ghost"
                onClick={() => fileInputRef.current?.click()}
                title="导入自定义 3D 办公场景模型（仅管理员）"
                className="h-7 rounded-lg border border-white/10 bg-white/5 px-2.5 text-xs text-slate-200 hover:bg-white/10"
              >
                <Upload className="mr-1 h-3.5 w-3.5" />
                更换模型
              </Button>
            </>
          ) : null}

          {customModelName && (
            <Button
              size="sm"
              variant="ghost"
              onClick={handleRestoreDefault}
              className="h-7 rounded-lg border border-amber-400/35 bg-amber-500/15 px-2 text-xs text-amber-200 hover:bg-amber-500/25"
            >
              <RotateCcw className="mr-1 h-3 w-3" />
              恢复办公厅
            </Button>
          )}

          <Button
            size="sm"
            variant="ghost"
            onClick={onOpenSettings}
            className="h-7 rounded-lg border border-white/10 bg-white/5 px-2.5 text-xs text-slate-200 hover:bg-white/10"
          >
            <Settings2 className="mr-1 h-3.5 w-3.5" />
            发送设置
          </Button>

          {viewSwitcher}

          <Button
            size="sm"
            variant="ghost"
            onClick={handleToggleFullscreen}
            className="h-7 w-7 rounded-lg border border-white/10 bg-white/5 p-0 text-slate-200 hover:bg-white/10"
            title={isFullscreen ? '退出全屏' : '全屏浏览'}
          >
            {isFullscreen ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
          </Button>

          <Button
            size="sm"
            variant="ghost"
            onClick={onRefresh}
            className="h-7 w-7 rounded-lg border border-white/10 bg-white/5 p-0 text-slate-200 hover:bg-white/10"
            title="刷新遥测"
          >
            <RefreshCw className="h-3.5 w-3.5" />
          </Button>

          <Button
            size="sm"
            disabled={loading}
            onClick={onToggleRunning}
            className={`h-7 rounded-lg px-3 text-xs font-medium ${
              enabled
                ? 'bg-rose-600 text-white hover:bg-rose-500'
                : 'bg-sky-600 text-white hover:bg-sky-500'
            }`}
          >
            {enabled ? <Pause className="mr-1 h-3.5 w-3.5" /> : <Play className="mr-1 h-3.5 w-3.5" />}
            {enabled ? '暂停自动开发' : '启动自动开发'}
          </Button>
        </div>
      </div>

      {/* 3D WebGL Office Viewport — Full Workspace Fill for Maximum Visual Immersion */}
      <div
        className="relative w-full select-none overflow-hidden bg-slate-950"
        style={{
          height: isFullscreen ? 'calc(100vh - 52px)' : 'calc(100dvh - 188px)',
          minHeight: isFullscreen ? undefined : '520px',
        }}
      >
        <div ref={canvasHostRef} className="h-full w-full" />

        {/* Top-Left Workstation Camera Switcher & Time Lighting */}
        <div className="pointer-events-none absolute left-3 top-3 flex flex-col gap-2">
          <div className="pointer-events-auto flex flex-wrap items-center gap-1 rounded-xl border border-white/15 bg-slate-950/75 p-1 backdrop-blur-md">
            {OFFICE_STATIONS.map((st) => {
              const active = activeStation === st.id;
              return (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => handleSelectStation(st.id)}
                  className={`rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                    active
                      ? 'bg-white text-slate-950 shadow-sm'
                      : 'text-slate-200 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  {st.shortName}
                </button>
              );
            })}
          </div>

          <div className="pointer-events-auto inline-flex w-fit items-center gap-1 rounded-xl border border-white/15 bg-slate-950/75 p-1 backdrop-blur-md">
            <button
              type="button"
              onClick={() => handleTimeChange('day')}
              className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium transition ${
                timePreset === 'day'
                  ? 'bg-sky-500/25 text-sky-200 ring-1 ring-sky-400/40'
                  : 'text-slate-300 hover:bg-white/10'
              }`}
            >
              <Sun className="h-3 w-3" />
              日间办公
            </button>
            <button
              type="button"
              onClick={() => handleTimeChange('sunset')}
              className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium transition ${
                timePreset === 'sunset'
                  ? 'bg-amber-500/25 text-amber-200 ring-1 ring-amber-400/40'
                  : 'text-slate-300 hover:bg-white/10'
              }`}
            >
              <Sunset className="h-3 w-3" />
              傍晚暖光
            </button>
            <button
              type="button"
              onClick={() => handleTimeChange('night')}
              className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium transition ${
                timePreset === 'night'
                  ? 'bg-indigo-500/25 text-indigo-200 ring-1 ring-indigo-400/40'
                  : 'text-slate-300 hover:bg-white/10'
              }`}
            >
              <Moon className="h-3 w-3" />
              加班夜景
            </button>
          </div>
        </div>

        {/* Top-Right Compact Telemetry HUD */}
        <div className="pointer-events-none absolute right-3 top-3 rounded-xl border border-white/15 bg-slate-950/75 px-3.5 py-2.5 text-right text-slate-100 backdrop-blur-md">
          <div className="text-[11px] text-slate-400">今日发送配额</div>
          <div className="mt-0.5 text-lg font-semibold tabular-nums text-white">
            {sentToday} <span className="text-xs font-normal text-slate-400">/ {dailyLimit}</span>
          </div>
          <div className="mt-1 flex items-center justify-end gap-2 text-[11px] text-slate-300">
            <span>可领 {eligibleProspectCount}</span>
            <span>·</span>
            <span className={pendingApprovals > 0 ? 'font-semibold text-amber-300' : ''}>
              待审 {pendingApprovals}
            </span>
            <span>·</span>
            <span>回信 {replies7d}</span>
          </div>
          {customModelName && (
            <div className="mt-1 truncate text-[10px] text-amber-300" style={{ maxWidth: '180px' }}>
              当前精模：{customModelName}
            </div>
          )}
        </div>

        {/* Projected 3D Specialist Role Badges following the live animated characters! */}
        {loadStatus === 'ready' && !customModelName && (
          <div className="pointer-events-none absolute inset-0 overflow-hidden">
            {WORKER_STATIONS.map((st, idx) => {
              const p = pinCoords[st.id];
              if (!p || !p.visible) return null;
              const isSelected = activeStation === st.id;
              const isHandingOff =
                HANDOFF_SCRIPTS[activeHandoffIdx].fromIdx === idx ||
                HANDOFF_SCRIPTS[activeHandoffIdx].toIdx === idx;
              const isComplianceAlert = st.id === 'compliance' && pendingApprovals > 0;
              return (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => handleSelectStation(st.id)}
                  style={{
                    transform: `translate(-50%, -100%) translate3d(${p.x}px, ${p.y}px, 0)`,
                  }}
                  className={`pointer-events-auto absolute left-0 top-0 flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium shadow-lg backdrop-blur-md transition ${
                    isSelected
                      ? 'border-white/80 bg-white text-slate-950'
                      : isComplianceAlert
                        ? 'border-amber-400/70 bg-amber-950/85 text-amber-100 hover:bg-amber-900/90'
                        : isHandingOff
                          ? 'border-sky-400/60 bg-slate-950/85 text-white'
                          : 'border-white/20 bg-slate-950/75 text-white hover:border-white/50'
                  }`}
                >
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{ backgroundColor: st.accentHex }}
                  />
                  <span>
                    {st.stepNum} {st.roleTitle}
                  </span>
                  {workerModes[st.id] && (
                    <span className="text-[10px] opacity-75">· {workerModes[st.id]}</span>
                  )}
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
                      isSelected
                        ? 'bg-slate-900/10 text-slate-800'
                        : isComplianceAlert
                          ? 'bg-amber-400/25 text-amber-200'
                          : 'bg-white/10 text-slate-200'
                    }`}
                  >
                    {stationBadgeText(st.id)}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {/* Bottom-Left Live Workflow Handoff Strip OR Selected Workstation Card */}
        {activeStation !== 'overview' ? (
          <div className="pointer-events-auto absolute bottom-3 left-3 w-80 rounded-xl border border-white/15 bg-slate-950/85 p-3 text-slate-100 shadow-xl backdrop-blur-md">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="text-xs font-semibold text-white">
                  {currentStation.stepNum} {currentStation.roleTitle}
                </div>
                <div className="text-[10px] text-slate-400">{currentStation.enName}</div>
              </div>
              <span
                className="h-2.5 w-2.5 rounded-full"
                style={{ backgroundColor: currentStation.accentHex }}
              />
            </div>
            <div className="mt-2 text-[11px] leading-relaxed text-slate-300">
              {activeStation === 'discovery' &&
                `负责从线索池自动抓取高潜客户并建档，当前可领 ${eligibleProspectCount} 位，建档后直接走动交接给 ② 号起草工位。`}
              {activeStation === 'outreach' &&
                `紧邻外贸样品架与知识库，结合客户官网信号起草个性化开发信（在跑队列 ${activeInQueue} 位 · 起草中 ${draftsPending} 封），完成后递交 ③ 号审核台。`}
              {activeStation === 'compliance' &&
                (pendingApprovals > 0
                  ? `当前有 ${pendingApprovals} 封开发信在主管桌前等待你确认放行；点击放行后主管立刻交接给 ④ 号发信专员。`
                  : '当前全部开发信均已通过红线合规检查，无待审积压。')}
              {activeStation === 'dispatch' &&
                `紧邻全球买方时区大屏，按收件人当地工作日错峰投递（今日已发 ${sentToday}/${dailyLimit} · 近 7 天回信 ${replies7d}）。`}
            </div>
            <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
              <Button
                size="sm"
                onClick={() => onSelectQueueFilter?.(currentStation.queueFilter)}
                className="h-7 rounded-lg bg-sky-600 px-2.5 text-[11px] text-white hover:bg-sky-500"
              >
                筛选对应队列
              </Button>
              {activeStation === 'discovery' && eligibleProspectCount > 0 && (
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={pulling}
                  onClick={handlePullAndAnimate}
                  className="h-7 rounded-lg border border-sky-400/35 bg-sky-500/15 px-2 text-[11px] text-sky-200 hover:bg-sky-500/25"
                >
                  立即领客并交接
                </Button>
              )}
              {activeStation === 'compliance' && pendingApprovals > 0 && (
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={loading}
                  onClick={handleApproveAndAnimate}
                  className="h-7 rounded-lg border border-emerald-400/35 bg-emerald-500/15 px-2 text-[11px] text-emerald-200 hover:bg-emerald-500/25"
                >
                  一键放行 ({pendingApprovals})
                </Button>
              )}
              <Button
                size="sm"
                variant="ghost"
                onClick={() => handleSelectStation('overview')}
                className="h-7 rounded-lg border border-white/15 bg-white/5 px-2 text-[11px] text-slate-300 hover:bg-white/10"
              >
                返回全景
              </Button>
            </div>
          </div>
        ) : (
          <div className="pointer-events-auto absolute bottom-3 left-3 flex items-center gap-2 rounded-xl border border-white/20 bg-slate-950/90 px-3 py-2 text-xs text-slate-100 shadow-xl backdrop-blur-md">
            <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-sky-500/20 text-sky-300">
              <ArrowRight className="h-3 w-3" />
            </span>
            <span className="font-medium text-slate-100">{activeHandoffBanner}</span>
            <div className="ml-1 flex items-center gap-1 border-l border-white/15 pl-2">
              {([0, 1, 2] as HandoffStageIdx[]).map((idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => triggerHandoffRef.current?.(idx)}
                  title={HANDOFF_SCRIPTS[idx].label}
                  className={`rounded px-1.5 py-0.5 text-[10px] font-semibold transition ${
                    activeHandoffIdx === idx
                      ? 'bg-sky-500/30 text-sky-200 ring-1 ring-sky-400/40'
                      : 'text-slate-400 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  {idx + 1}→{idx + 2}
                </button>
              ))}
              <button
                type="button"
                onClick={() => triggerBreakRef.current?.()}
                title="触发一位专员去咖啡车倒水并坐沙发休息"
                className="ml-0.5 inline-flex items-center gap-1 rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-amber-200 ring-1 ring-amber-400/35 transition hover:bg-amber-500/35"
              >
                <Coffee className="h-2.5 w-2.5" />
                茶歇
              </button>
            </div>
          </div>
        )}

        {/* Bottom-Right subtle navigation hint */}
        <div className="pointer-events-none absolute bottom-3 right-3 hidden items-center gap-1.5 rounded-full border border-white/15 bg-slate-950/65 px-3 py-1 text-[11px] text-slate-300 backdrop-blur-md xl:flex">
          <Compass className="h-3.5 w-3.5 text-sky-400" />
          <span>左键旋转 · 右键平移 · 滚轮缩放 · 点击工位/人物聚焦</span>
        </div>

        {/* Loading Overlay */}
        {loadStatus === 'loading' && !webglError && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-950/80 text-slate-100 backdrop-blur-sm">
            <Building2 className="mb-2 h-6 w-6 animate-pulse text-sky-400" />
            <div className="text-sm font-medium">正在加载 3D 外贸办公大厅与团队人物…</div>
            <div className="mt-2 h-1.5 w-48 overflow-hidden rounded-full bg-white/15">
              <div
                className="h-full rounded-full bg-sky-400 transition-all duration-200"
                style={{ width: `${Math.max(8, loadProgress)}%` }}
              />
            </div>
            <div className="mt-1.5 text-xs tabular-nums text-slate-400">{loadProgress}%</div>
          </div>
        )}

        {(loadStatus === 'error' || webglError) && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-950/90 p-6 text-center text-slate-200">
            <div className="text-sm font-semibold">
              {webglError || '3D 办公大厅模型加载失败，请刷新页面或导入本地 .glb 模型重试。'}
            </div>
            <div className="mt-3 flex gap-2">
              <Button size="sm" onClick={handleRestoreDefault}>
                重新加载办公厅
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
