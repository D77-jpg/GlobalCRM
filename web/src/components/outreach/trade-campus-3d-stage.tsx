import * as React from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import {
  Activity,
  Box,
  Compass,
  FolderUp,
  MailCheck,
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
  UserPlus,
  Zap,
} from 'lucide-react';
import type { OutreachLiveTelemetry } from '@/types/models';

export type CampusZoneId = 'overview' | 'discovery' | 'outreach' | 'compliance' | 'harbor';
type LightingPreset = 'daylight' | 'golden' | 'twilight';

export interface TradeCampus3DStageProps {
  telemetry: OutreachLiveTelemetry | null;
  loading?: boolean;
  pulling?: boolean;
  togglingAutoPull?: boolean;
  mailboxEmail?: string;
  mailboxReady?: boolean;
  mailboxWarmupText?: string;
  actionNeededCount?: number;
  eligibleCount?: number;
  viewSwitcher: React.ReactNode;
  onPullProspects: () => void;
  onToggleAutoPull: (next: boolean) => void;
  onForceResumePaused: () => void;
  onToggleRunning: () => void;
  onOpenSettings: () => void;
  onSelectQueueFilter?: (filter: 'all' | 'action_needed' | 'paused') => void;
  onRefresh: () => void;
}

interface CameraPreset {
  pos: [number, number, number];
  target: [number, number, number];
}

interface ZoneAnchor {
  id: Exclude<CampusZoneId, 'overview'>;
  title: string;
  enTitle: string;
  worldPos: [number, number, number];
  accent: string;
}

const CAMERA_PRESETS: Record<CampusZoneId, CameraPreset> = {
  overview: { pos: [-2.5, 21.5, 27.5], target: [0.5, 0.8, 0.2] },
  discovery: { pos: [-17.5, 9.2, 5.5], target: [-10.5, 1.5, -5.2] },
  outreach: { pos: [0.5, 9.5, 5.5], target: [0.2, 1.8, -7.2] },
  compliance: { pos: [-16.5, 8.8, 17.2], target: [-9.8, 1.4, 6.2] },
  harbor: { pos: [21.5, 11.2, 14.5], target: [11.2, 1.8, -0.5] },
};

const ZONE_ANCHORS: ZoneAnchor[] = [
  { id: 'discovery', title: '线索发现中心', enTitle: 'Lead Discovery', worldPos: [-10.5, 4.7, -5.2], accent: '#0284c7' },
  { id: 'outreach', title: 'AI 起草与发信', enTitle: 'Outreach Studio', worldPos: [0.2, 5.3, -7.2], accent: '#6d28d9' },
  { id: 'compliance', title: '合规审核与放行', enTitle: 'Compliance & Review', worldPos: [-9.8, 4.3, 6.2], accent: '#d97706' },
  { id: 'harbor', title: '港口履约与回信', enTitle: 'Harbor & Replies', worldPos: [11.2, 5.8, -0.5], accent: '#059669' },
];

const LIGHTING_CONFIGS: Record<
  LightingPreset,
  {
    bg: number;
    fogDensity: number;
    sunColor: number;
    sunIntensity: number;
    sunPos: [number, number, number];
    hemiSky: number;
    hemiGround: number;
    hemiIntensity: number;
    interiorGlow: number;
    lampIntensity: number;
    exposure: number;
  }
> = {
  daylight: {
    bg: 0xf1ece3,
    fogDensity: 0.011,
    sunColor: 0xfff6e5,
    sunIntensity: 2.55,
    sunPos: [22, 32, 18],
    hemiSky: 0xdbeafe,
    hemiGround: 0xd8cbb8,
    hemiIntensity: 1.05,
    interiorGlow: 0.4,
    lampIntensity: 0,
    exposure: 1.08,
  },
  golden: {
    bg: 0xe6d5c3,
    fogDensity: 0.013,
    sunColor: 0xffb36b,
    sunIntensity: 2.7,
    sunPos: [30, 14, -14],
    hemiSky: 0xfed7aa,
    hemiGround: 0x7c6a58,
    hemiIntensity: 0.85,
    interiorGlow: 1.05,
    lampIntensity: 1.2,
    exposure: 1.04,
  },
  twilight: {
    bg: 0x131b2b,
    fogDensity: 0.014,
    sunColor: 0x93c5fd,
    sunIntensity: 0.9,
    sunPos: [-18, 22, -16],
    hemiSky: 0x334155,
    hemiGround: 0x1e293b,
    hemiIntensity: 0.55,
    interiorGlow: 2.1,
    lampIntensity: 3.2,
    exposure: 1.12,
  },
};

/* ------------------------------------------------------------------ */
/* Procedural Architectural Stone & Asphalt Canvas Textures           */
/* ------------------------------------------------------------------ */

function createLimestoneTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#e9e2d5';
  ctx.fillRect(0, 0, 512, 512);
  // Subtle travertine tonal variation & architectural paving joints
  const tile = 64;
  for (let y = 0; y < 512; y += tile) {
    for (let x = 0; x < 512; x += tile) {
      const shade = 230 + Math.floor(Math.sin(x * 0.13 + y * 0.19) * 5);
      ctx.fillStyle = `rgb(${shade}, ${shade - 6}, ${shade - 16})`;
      ctx.fillRect(x + 1, y + 1, tile - 2, tile - 2);
      ctx.strokeStyle = 'rgba(148, 134, 114, 0.24)';
      ctx.lineWidth = 1;
      ctx.strokeRect(x + 0.5, y + 0.5, tile - 1, tile - 1);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(7, 5);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createRoadTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#474c54';
  ctx.fillRect(0, 0, 512, 128);
  // Fine asphalt grain
  for (let i = 0; i < 2400; i += 1) {
    const v = 64 + Math.floor(Math.random() * 24);
    ctx.fillStyle = `rgba(${v},${v + 2},${v + 5},0.35)`;
    ctx.fillRect(Math.random() * 512, Math.random() * 128, 2, 2);
  }
  // Crisp white architectural edge lines & center dashes
  ctx.fillStyle = 'rgba(248,250,252,0.72)';
  ctx.fillRect(0, 8, 512, 3);
  ctx.fillRect(0, 117, 512, 3);
  ctx.fillStyle = 'rgba(248,250,252,0.65)';
  for (let x = 16; x < 512; x += 64) {
    ctx.fillRect(x, 62, 30, 4);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.repeat.set(4, 1);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export default function TradeCampus3DStage({
  telemetry,
  loading,
  pulling,
  togglingAutoPull,
  mailboxEmail,
  mailboxReady,
  mailboxWarmupText,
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
}: TradeCampus3DStageProps) {
  const mountRef = React.useRef<HTMLDivElement | null>(null);
  const fileInputRef = React.useRef<HTMLInputElement | null>(null);
  const pinElsRef = React.useRef<Record<string, HTMLButtonElement | null>>({});

  const [lighting, setLighting] = React.useState<LightingPreset>('daylight');
  const [selectedZone, setSelectedZone] = React.useState<CampusZoneId>('overview');
  const [expanded, setExpanded] = React.useState(false);
  const [customModelName, setCustomModelName] = React.useState<string | null>(null);
  const [webglError, setWebglError] = React.useState<string | null>(null);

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

  // Live refs read by Three.js animation loop without restarting WebGL context
  const liveRef = React.useRef({
    lighting,
    selectedZone,
    enabled,
    autoPull,
    totalNeedsAttention,
    sentToday,
    replied7d,
    cameraGoalPos: new THREE.Vector3(...CAMERA_PRESETS.overview.pos),
    cameraGoalTarget: new THREE.Vector3(...CAMERA_PRESETS.overview.target),
    isFlying: false,
  });

  liveRef.current.lighting = lighting;
  liveRef.current.selectedZone = selectedZone;
  liveRef.current.enabled = enabled;
  liveRef.current.autoPull = autoPull;
  liveRef.current.totalNeedsAttention = totalNeedsAttention;
  liveRef.current.sentToday = sentToday;
  liveRef.current.replied7d = replied7d;

  const customModelGroupRef = React.useRef<THREE.Group | null>(null);
  const builtInCampusGroupRef = React.useRef<THREE.Group | null>(null);

  const flyToZone = React.useCallback((zone: CampusZoneId, syncQueue = false) => {
    setSelectedZone(zone);
    const preset = CAMERA_PRESETS[zone];
    liveRef.current.cameraGoalPos.set(...preset.pos);
    liveRef.current.cameraGoalTarget.set(...preset.target);
    liveRef.current.isFlying = true;
    if (syncQueue && onSelectQueueFilter) {
      if (zone === 'compliance') onSelectQueueFilter('action_needed');
      else if (zone === 'outreach' || zone === 'discovery') onSelectQueueFilter('all');
    }
  }, [onSelectQueueFilter]);

  const handleLoadGlbFile = React.useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !customModelGroupRef.current || !builtInCampusGroupRef.current) return;
    const url = URL.createObjectURL(file);
    const loader = new GLTFLoader();
    loader.load(
      url,
      (gltf) => {
        URL.revokeObjectURL(url);
        const group = customModelGroupRef.current;
        if (!group) return;
        group.clear();
        const root = gltf.scene;
        // Auto-normalize scale & center onto campus plinth
        const box = new THREE.Box3().setFromObject(root);
        const size = new THREE.Vector3();
        const center = new THREE.Vector3();
        box.getSize(size);
        box.getCenter(center);
        const maxDim = Math.max(size.x, size.y, size.z, 0.001);
        const scale = 26 / maxDim;
        root.scale.setScalar(scale);
        root.position.set(-center.x * scale, -box.min.y * scale, -center.z * scale);
        root.traverse((obj) => {
          if ((obj as THREE.Mesh).isMesh) {
            obj.castShadow = true;
            obj.receiveShadow = true;
          }
        });
        group.add(root);
        if (builtInCampusGroupRef.current) builtInCampusGroupRef.current.visible = false;
        setCustomModelName(file.name);
        flyToZone('overview');
      },
      undefined,
      () => {
        URL.revokeObjectURL(url);
      },
    );
    e.target.value = '';
  }, [flyToZone]);

  const restoreBuiltInCampus = React.useCallback(() => {
    if (customModelGroupRef.current) customModelGroupRef.current.clear();
    if (builtInCampusGroupRef.current) builtInCampusGroupRef.current.visible = true;
    setCustomModelName(null);
    flyToZone('overview');
  }, [flyToZone]);

  // Initialize Real Three.js PBR WebGL Scene
  React.useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    } catch {
      setWebglError('当前浏览器环境未开启 WebGL 3D 硬件加速，请切换至「暖白拓扑」视图。');
      return;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(container.clientWidth || 960, container.clientHeight || 500);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = LIGHTING_CONFIGS.daylight.exposure;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(LIGHTING_CONFIGS.daylight.bg);
    scene.fog = new THREE.FogExp2(LIGHTING_CONFIGS.daylight.bg, LIGHTING_CONFIGS.daylight.fogDensity);

    // Studio PMREM IBL for realistic reflections on glass, aluminum & ocean
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;

    const camera = new THREE.PerspectiveCamera(
      36,
      (container.clientWidth || 960) / Math.max(1, container.clientHeight || 500),
      0.5,
      180,
    );
    camera.position.set(...CAMERA_PRESETS.overview.pos);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(...CAMERA_PRESETS.overview.target);
    controls.enableDamping = true;
    controls.dampingFactor = 0.065;
    controls.maxPolarAngle = Math.PI / 2.25;
    controls.minPolarAngle = 0.25;
    controls.minDistance = 10;
    controls.maxDistance = 48;
    controls.addEventListener('start', () => {
      liveRef.current.isFlying = false;
    });

    // Lights
    const hemiLight = new THREE.HemisphereLight(
      LIGHTING_CONFIGS.daylight.hemiSky,
      LIGHTING_CONFIGS.daylight.hemiGround,
      LIGHTING_CONFIGS.daylight.hemiIntensity,
    );
    scene.add(hemiLight);

    const sunLight = new THREE.DirectionalLight(
      LIGHTING_CONFIGS.daylight.sunColor,
      LIGHTING_CONFIGS.daylight.sunIntensity,
    );
    sunLight.position.set(...LIGHTING_CONFIGS.daylight.sunPos);
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.set(2048, 2048);
    sunLight.shadow.camera.near = 2;
    sunLight.shadow.camera.far = 90;
    sunLight.shadow.camera.left = -28;
    sunLight.shadow.camera.right = 28;
    sunLight.shadow.camera.top = 24;
    sunLight.shadow.camera.bottom = -24;
    sunLight.shadow.bias = -0.0004;
    sunLight.shadow.normalBias = 0.025;
    scene.add(sunLight);

    // Built-in Campus Group & Custom Blender GLB Slot Group
    const campusGroup = new THREE.Group();
    const customGroup = new THREE.Group();
    scene.add(campusGroup);
    scene.add(customGroup);
    builtInCampusGroupRef.current = campusGroup;
    customModelGroupRef.current = customGroup;

    // Shared Refined PBR Materials
    const limestoneTex = createLimestoneTexture();
    const roadTex = createRoadTexture();
    const matLimestone = new THREE.MeshStandardMaterial({ map: limestoneTex, roughness: 0.86, metalness: 0.02 });
    const matConcrete = new THREE.MeshStandardMaterial({ color: 0xd9d4cb, roughness: 0.88, metalness: 0.04 });
    const matPlaster = new THREE.MeshStandardMaterial({ color: 0xf7f4ee, roughness: 0.72, metalness: 0.04 });
    const matRoof = new THREE.MeshStandardMaterial({ color: 0x3b4048, roughness: 0.62, metalness: 0.25 });
    const matBronze = new THREE.MeshStandardMaterial({ color: 0x2f333a, roughness: 0.35, metalness: 0.75 });
    const matOak = new THREE.MeshStandardMaterial({ color: 0xb08457, roughness: 0.62, metalness: 0.05 });
    const matCarton = new THREE.MeshStandardMaterial({ color: 0xc59b6d, roughness: 0.88, metalness: 0.0 });
    const matGlass = new THREE.MeshPhysicalMaterial({
      color: 0xdcebf7,
      transparent: true,
      opacity: 0.34,
      roughness: 0.08,
      metalness: 0.08,
      reflectivity: 0.9,
      clearcoat: 1.0,
    });
    const matRoad = new THREE.MeshStandardMaterial({ map: roadTex, roughness: 0.76, metalness: 0.05 });
    const matScreen = new THREE.MeshStandardMaterial({ color: 0x1e293b, emissive: 0x38bdf8, emissiveIntensity: 0.65, roughness: 0.2 });

    // --- 1. BASE CAMPUS TERRAIN & ANIMATED COASTAL OCEAN ---
    const terrace = new THREE.Mesh(new THREE.BoxGeometry(36, 1.4, 28), matLimestone);
    terrace.position.set(-4.5, -0.7, 0);
    terrace.receiveShadow = true;
    campusGroup.add(terrace);

    // Harbor Seawall Quay Edge
    const seawall = new THREE.Mesh(new THREE.BoxGeometry(1.4, 2.2, 28.2), matConcrete);
    seawall.position.set(13.8, -0.9, 0);
    seawall.receiveShadow = true;
    campusGroup.add(seawall);

    // Animated 3D Ocean Surface (Right & Far Back)
    const oceanGeo = new THREE.PlaneGeometry(56, 68, 42, 42);
    oceanGeo.rotateX(-Math.PI / 2);
    const oceanBaseY = new Float32Array(oceanGeo.attributes.position.count);
    for (let i = 0; i < oceanBaseY.length; i += 1) {
      oceanBaseY[i] = oceanGeo.attributes.position.getY(i);
    }
    const matOcean = new THREE.MeshPhysicalMaterial({
      color: 0x246285,
      roughness: 0.16,
      metalness: 0.14,
      clearcoat: 0.85,
      clearcoatRoughness: 0.12,
    });
    const ocean = new THREE.Mesh(oceanGeo, matOcean);
    ocean.position.set(28, -1.05, 0);
    ocean.receiveShadow = true;
    campusGroup.add(ocean);

    // Central Campus Boulevard & Cross Road
    const mainRoad = new THREE.Mesh(new THREE.BoxGeometry(33, 0.08, 4.2), matRoad);
    mainRoad.position.set(-3, 0.04, 0.8);
    mainRoad.receiveShadow = true;
    campusGroup.add(mainRoad);

    // Interactive Clickable Registry
    const clickableMeshes: THREE.Object3D[] = [];
    const interiorLights: THREE.PointLight[] = [];
    const lampLights: THREE.PointLight[] = [];

    const registerZoneClick = (root: THREE.Object3D, zoneId: Exclude<CampusZoneId, 'overview'>) => {
      root.traverse((child) => {
        if ((child as THREE.Mesh).isMesh) {
          child.userData.zoneId = zoneId;
          clickableMeshes.push(child);
        }
      });
    };

    // Helper: Architectural Pavilion Builder (Real Plinth + Interior + Glass Walls + Timber Louvers + Roof)
    const buildArchitecturalPavilion = (opts: {
      zoneId: Exclude<CampusZoneId, 'overview'>;
      x: number;
      z: number;
      w: number;
      d: number;
      h: number;
      accentColor: number;
      addLouvers?: boolean;
    }) => {
      const g = new THREE.Group();
      g.position.set(opts.x, 0, opts.z);

      // Stepped stone plinth
      const plinth = new THREE.Mesh(new THREE.BoxGeometry(opts.w + 1.1, 0.32, opts.d + 1.1), matConcrete);
      plinth.position.y = 0.16;
      plinth.castShadow = true;
      plinth.receiveShadow = true;
      g.add(plinth);

      // Warm oak interior floor
      const floor = new THREE.Mesh(new THREE.BoxGeometry(opts.w - 0.15, 0.06, opts.d - 0.15), matOak);
      floor.position.y = 0.35;
      floor.receiveShadow = true;
      g.add(floor);

      // Architectural back solid limestone wall
      const backWall = new THREE.Mesh(new THREE.BoxGeometry(opts.w, opts.h, 0.28), matPlaster);
      backWall.position.set(0, 0.32 + opts.h / 2, -opts.d / 2 + 0.14);
      backWall.castShadow = true;
      backWall.receiveShadow = true;
      g.add(backWall);

      // Glass Curtain Walls (Front, Left, Right)
      const frontGlass = new THREE.Mesh(new THREE.BoxGeometry(opts.w - 0.12, opts.h, 0.08), matGlass);
      frontGlass.position.set(0, 0.32 + opts.h / 2, opts.d / 2 - 0.04);
      g.add(frontGlass);

      const leftGlass = new THREE.Mesh(new THREE.BoxGeometry(0.08, opts.h, opts.d - 0.2), matGlass);
      leftGlass.position.set(-opts.w / 2 + 0.04, 0.32 + opts.h / 2, 0);
      g.add(leftGlass);

      const rightGlass = new THREE.Mesh(new THREE.BoxGeometry(0.08, opts.h, opts.d - 0.2), matGlass);
      rightGlass.position.set(opts.w / 2 - 0.04, 0.32 + opts.h / 2, 0);
      g.add(rightGlass);

      // Brushed bronze structural corner columns & mullions
      const colGeo = new THREE.BoxGeometry(0.18, opts.h, 0.18);
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          const col = new THREE.Mesh(colGeo, matBronze);
          col.position.set(sx * (opts.w / 2 - 0.09), 0.32 + opts.h / 2, sz * (opts.d / 2 - 0.09));
          col.castShadow = true;
          g.add(col);
        }
      }

      // Optional Architectural Timber Louvers (Warm modern aesthetic!)
      if (opts.addLouvers) {
        const louverGeo = new THREE.BoxGeometry(0.08, opts.h - 0.1, 0.24);
        for (let lx = -opts.w / 2 + 0.8; lx <= opts.w / 2 - 0.8; lx += 0.95) {
          const slat = new THREE.Mesh(louverGeo, matOak);
          slat.position.set(lx, 0.32 + opts.h / 2, opts.d / 2 + 0.08);
          slat.castShadow = true;
          g.add(slat);
        }
      }

      // Cantilevered Architectural Roof Slab + Subtle Recessed Status Accent Bar
      const roof = new THREE.Mesh(new THREE.BoxGeometry(opts.w + 1.0, 0.36, opts.d + 1.0), matRoof);
      roof.position.y = 0.32 + opts.h + 0.18;
      roof.castShadow = true;
      roof.receiveShadow = true;
      g.add(roof);

      const roofTrim = new THREE.Mesh(
        new THREE.BoxGeometry(opts.w + 1.06, 0.08, 0.08),
        new THREE.MeshStandardMaterial({
          color: opts.accentColor,
          emissive: opts.accentColor,
          emissiveIntensity: 0.7,
          roughness: 0.25,
        }),
      );
      roofTrim.position.set(0, 0.32 + opts.h + 0.06, opts.d / 2 + 0.52);
      g.add(roofTrim);

      // Interior warm point light (soft in daylight, glowing warmly at golden/twilight)
      const iLight = new THREE.PointLight(0xffe6c2, LIGHTING_CONFIGS.daylight.interiorGlow, 12, 1.8);
      iLight.position.set(0, 0.32 + opts.h - 0.45, 0);
      g.add(iLight);
      interiorLights.push(iLight);

      campusGroup.add(g);
      registerZoneClick(g, opts.zoneId);
      return { group: g, roofTrim };
    };

    // --- 2. FOUR ARCHITECTURAL PAVILIONS + DETAILED INTERIORS ---
    // (A) Lead Discovery Pavilion (Top-Left)
    const discovery = buildArchitecturalPavilion({
      zoneId: 'discovery',
      x: -10.5,
      z: -5.2,
      w: 8.6,
      d: 5.8,
      h: 3.1,
      accentColor: 0x0284c7,
    });
    // Rotating 3D Wireframe Trade Globe inside Discovery Center
    const globeMat = new THREE.MeshStandardMaterial({
      color: 0x0284c7,
      emissive: 0x0ea5e9,
      emissiveIntensity: 0.55,
      wireframe: true,
    });
    const discoveryGlobe = new THREE.Mesh(new THREE.IcosahedronGeometry(0.95, 2), globeMat);
    discoveryGlobe.position.set(-1.2, 2.0, 0.2);
    discovery.group.add(discoveryGlobe);
    const globePedestal = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.25, 0.85, 24), matPlaster);
    globePedestal.position.set(-1.2, 0.78, 0.2);
    globePedestal.castShadow = true;
    discovery.group.add(globePedestal);
    // Shelving rack with neatly stacked cartons
    for (let sRow = 0; sRow < 2; sRow += 1) {
      for (let sCol = 0; sCol < 3; sCol += 1) {
        const box = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.65, 0.75), matCarton);
        box.position.set(1.6 + sCol * 0.9, 0.7 + sRow * 0.75, -1.5);
        box.castShadow = true;
        discovery.group.add(box);
      }
    }

    // (B) AI Outreach Studio (Top-Center, taller flagship pavilion with timber louvers)
    const outreach = buildArchitecturalPavilion({
      zoneId: 'outreach',
      x: 0.2,
      z: -7.2,
      w: 9.8,
      d: 6.2,
      h: 3.7,
      accentColor: 0x6d28d9,
      addLouvers: true,
    });
    // 3 Modern Workstations with glowing curved monitors
    for (let idx = -1; idx <= 1; idx += 1) {
      const desk = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.12, 1.0), matOak);
      desk.position.set(idx * 2.8, 1.1, 0);
      desk.castShadow = true;
      outreach.group.add(desk);
      const mon = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.58, 0.08), matScreen);
      mon.position.set(idx * 2.8, 1.56, -0.22);
      outreach.group.add(mon);
    }

    // (C) Compliance & Review Pavilion (Bottom-Left)
    const compliance = buildArchitecturalPavilion({
      zoneId: 'compliance',
      x: -9.8,
      z: 6.2,
      w: 8.2,
      d: 5.4,
      h: 2.85,
      accentColor: 0xd97706,
    });
    const complianceStatusMat = new THREE.MeshStandardMaterial({
      color: 0x10b981,
      emissive: 0x10b981,
      emissiveIntensity: 0.75,
      roughness: 0.25,
    });
    compliance.roofTrim.material = complianceStatusMat;
    // Two review desks inside Compliance Pavilion
    for (const sx of [-1.7, 1.7]) {
      const desk = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.12, 1.0), matPlaster);
      desk.position.set(sx, 1.08, 0.2);
      compliance.group.add(desk);
      const scr = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.5, 0.07), matScreen);
      scr.position.set(sx, 1.48, -0.1);
      compliance.group.add(scr);
    }

    // (D) Export Fulfillment Warehouse + Coastal Port & Container Vessel (Right)
    const harborGroup = new THREE.Group();
    campusGroup.add(harborGroup);

    // Warehouse building on quay
    const whBody = new THREE.Mesh(new THREE.BoxGeometry(7.2, 3.6, 8.6), matPlaster);
    whBody.position.set(8.6, 1.8, 3.2);
    whBody.castShadow = true;
    whBody.receiveShadow = true;
    harborGroup.add(whBody);

    const whRoof = new THREE.Mesh(new THREE.BoxGeometry(7.7, 0.35, 9.1), matRoof);
    whRoof.position.set(8.6, 3.78, 3.2);
    whRoof.castShadow = true;
    harborGroup.add(whRoof);

    const whAccent = new THREE.Mesh(
      new THREE.BoxGeometry(0.14, 0.14, 8.8),
      new THREE.MeshStandardMaterial({ color: 0x059669, emissive: 0x10b981, emissiveIntensity: 0.7 }),
    );
    whAccent.position.set(4.95, 3.65, 3.2);
    harborGroup.add(whAccent);

    // Open Loading Bay & Pallets
    const bayBack = new THREE.Mesh(new THREE.BoxGeometry(0.15, 2.5, 4.4), new THREE.MeshStandardMaterial({ color: 0x2b3038, roughness: 0.9 }));
    bayBack.position.set(4.98, 1.25, 3.2);
    harborGroup.add(bayBack);
    for (let p = 0; p < 4; p += 1) {
      const crate = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.85, 0.9), matCarton);
      crate.position.set(4.1, 0.43, 1.7 + p * 1.05);
      crate.castShadow = true;
      harborGroup.add(crate);
    }

    // Stacked Shipping Containers on the Pier
    const containerPalette = [0x1d4ed8, 0xb45309, 0x047857, 0x991b1b, 0x334155];
    const containerGeo = new THREE.BoxGeometry(1.75, 1.2, 3.8);
    for (let c = 0; c < 5; c += 1) {
      const box = new THREE.Mesh(
        containerGeo,
        new THREE.MeshStandardMaterial({ color: containerPalette[c % containerPalette.length], roughness: 0.58, metalness: 0.28 }),
      );
      box.position.set(9.4 + (c % 2) * 2.05, 0.6 + Math.floor(c / 2) * 1.22, -6.2);
      box.castShadow = true;
      box.receiveShadow = true;
      harborGroup.add(box);
    }

    // Port Gantry Crane with Animated Moving Trolley
    const matCrane = new THREE.MeshStandardMaterial({ color: 0xc2410c, roughness: 0.45, metalness: 0.35 });
    const craneGroup = new THREE.Group();
    craneGroup.position.set(13.2, 0, -2.5);
    for (const lz of [-1.8, 1.8]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.45, 7.6, 0.45), matCrane);
      leg.position.set(0, 3.8, lz);
      leg.castShadow = true;
      craneGroup.add(leg);
    }
    const boom = new THREE.Mesh(new THREE.BoxGeometry(11.5, 0.5, 0.65), matCrane);
    boom.position.set(3.2, 7.2, 0);
    boom.castShadow = true;
    craneGroup.add(boom);

    const craneTrolley = new THREE.Group();
    craneTrolley.position.set(4.5, 6.85, 0);
    const cable = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 2.2), matBronze);
    cable.position.y = -1.1;
    craneTrolley.add(cable);
    const liftedBox = new THREE.Mesh(
      new THREE.BoxGeometry(1.5, 1.0, 2.8),
      new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.5, metalness: 0.25 }),
    );
    liftedBox.position.y = -2.6;
    liftedBox.castShadow = true;
    craneTrolley.add(liftedBox);
    craneGroup.add(craneTrolley);
    harborGroup.add(craneGroup);

    // Detailed 3D Ocean Container Ship gently pitching on waves
    const shipGroup = new THREE.Group();
    shipGroup.position.set(19.6, -0.35, -1.5);
    const hull = new THREE.Mesh(
      new THREE.BoxGeometry(4.4, 1.9, 14.5),
      new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.5, metalness: 0.35 }),
    );
    hull.position.y = 0.6;
    hull.castShadow = true;
    shipGroup.add(hull);
    const waterline = new THREE.Mesh(
      new THREE.BoxGeometry(4.5, 0.45, 14.6),
      new THREE.MeshStandardMaterial({ color: 0x991b1b, roughness: 0.55 }),
    );
    waterline.position.y = -0.2;
    shipGroup.add(waterline);
    const bridge = new THREE.Mesh(new THREE.BoxGeometry(3.8, 3.2, 2.4), matPlaster);
    bridge.position.set(0, 3.0, 5.2);
    bridge.castShadow = true;
    shipGroup.add(bridge);
    // Container stacks on ship deck
    for (let r = 0; r < 3; r += 1) {
      for (let col = 0; col < 2; col += 1) {
        for (let tier = 0; tier < 2; tier += 1) {
          const cont = new THREE.Mesh(
            new THREE.BoxGeometry(1.65, 1.0, 3.1),
            new THREE.MeshStandardMaterial({
              color: containerPalette[(r * 2 + col + tier) % containerPalette.length],
              roughness: 0.52,
              metalness: 0.25,
            }),
          );
          cont.position.set(-0.9 + col * 1.8, 2.0 + tier * 1.05, -4.4 + r * 3.4);
          cont.castShadow = true;
          shipGroup.add(cont);
        }
      }
    }
    harborGroup.add(shipGroup);
    registerZoneClick(harborGroup, 'harbor');

    // --- 3. ARCHITECTURAL TREES & WARM STREETLAMPS ---
    const matTrunk = new THREE.MeshStandardMaterial({ color: 0x6b5344, roughness: 0.9 });
    const matFoliage = new THREE.MeshStandardMaterial({ color: 0x4f7356, roughness: 0.82 });
    const treeCoords: [number, number][] = [
      [-16.5, -0.8],
      [-5.5, -1.8],
      [5.5, -2.1],
      [-4.2, 4.2],
      [1.8, 6.4],
      [-15.6, 8.8],
    ];
    for (const [tx, tz] of treeCoords) {
      const tree = new THREE.Group();
      tree.position.set(tx, 0, tz);
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.18, 1.4, 8), matTrunk);
      trunk.position.y = 0.7;
      trunk.castShadow = true;
      tree.add(trunk);
      const canopy = new THREE.Mesh(new THREE.DodecahedronGeometry(1.05, 1), matFoliage);
      canopy.position.y = 2.05;
      canopy.scale.set(1, 0.82, 1);
      canopy.castShadow = true;
      tree.add(canopy);
      campusGroup.add(tree);
    }

    const lampCoords: [number, number][] = [
      [-12, -1.5],
      [-2, -1.5],
      [6, -1.5],
      [-12, 3.1],
      [-2, 3.1],
    ];
    for (const [lx, lz] of lampCoords) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 3.1, 8), matBronze);
      pole.position.set(lx, 1.55, lz);
      pole.castShadow = true;
      campusGroup.add(pole);
      const bulb = new THREE.Mesh(
        new THREE.SphereGeometry(0.14, 12, 12),
        new THREE.MeshStandardMaterial({ color: 0xfff3d1, emissive: 0xfde68a, emissiveIntensity: 0.8 }),
      );
      bulb.position.set(lx, 3.12, lz);
      campusGroup.add(bulb);
      const pl = new THREE.PointLight(0xffe1a8, 0, 9, 2);
      pl.position.set(lx, 2.9, lz);
      campusGroup.add(pl);
      lampLights.push(pl);
    }

    // --- 4. DRIVING 3D LOGISTICS TRUCKS ---
    const build3DTruck = (cabHex: number) => {
      const tGroup = new THREE.Group();
      const box = new THREE.Mesh(new THREE.BoxGeometry(2.3, 1.15, 1.1), matPlaster);
      box.position.set(-0.35, 0.82, 0);
      box.castShadow = true;
      tGroup.add(box);
      const cab = new THREE.Mesh(
        new THREE.BoxGeometry(0.85, 0.95, 1.04),
        new THREE.MeshStandardMaterial({ color: cabHex, roughness: 0.38, metalness: 0.3 }),
      );
      cab.position.set(1.22, 0.72, 0);
      cab.castShadow = true;
      tGroup.add(cab);
      const wheelGeo = new THREE.CylinderGeometry(0.24, 0.24, 1.18, 12);
      wheelGeo.rotateX(Math.PI / 2);
      for (const wx of [-1.05, 0.35, 1.25]) {
        const wheel = new THREE.Mesh(wheelGeo, matBronze);
        wheel.position.set(wx, 0.24, 0);
        tGroup.add(wheel);
      }
      campusGroup.add(tGroup);
      return tGroup;
    };

    const truckEast = build3DTruck(0x0284c7);
    const truckWest = build3DTruck(0x475569);
    truckWest.rotation.y = Math.PI;

    // --- 5. THREE.JS 3D LUMINOUS DATA FLOW ARCS ---
    interface DataArc {
      curve: THREE.QuadraticBezierCurve3;
      orbs: THREE.Mesh[];
      tubeMat: THREE.MeshStandardMaterial;
      speed: number;
      id: 'pull' | 'review' | 'send';
    }

    const createDataArc = (
      id: DataArc['id'],
      start: [number, number, number],
      mid: [number, number, number],
      end: [number, number, number],
      color: number,
      speed: number,
    ): DataArc => {
      const curve = new THREE.QuadraticBezierCurve3(
        new THREE.Vector3(...start),
        new THREE.Vector3(...mid),
        new THREE.Vector3(...end),
      );
      const tubeGeo = new THREE.TubeGeometry(curve, 36, 0.055, 8, false);
      const tubeMat = new THREE.MeshStandardMaterial({
        color,
        emissive: color,
        emissiveIntensity: 0.45,
        transparent: true,
        opacity: 0.42,
        roughness: 0.2,
      });
      const tube = new THREE.Mesh(tubeGeo, tubeMat);
      campusGroup.add(tube);

      const orbs: THREE.Mesh[] = [];
      const orbGeo = new THREE.SphereGeometry(0.2, 16, 16);
      const orbMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        emissive: color,
        emissiveIntensity: 1.8,
        roughness: 0.1,
      });
      for (let i = 0; i < 3; i += 1) {
        const orb = new THREE.Mesh(orbGeo, orbMat);
        campusGroup.add(orb);
        orbs.push(orb);
      }
      return { curve, orbs, tubeMat, speed, id };
    };

    const arcs: DataArc[] = [
      createDataArc('pull', [-10.5, 3.6, -5.2], [-5.2, 7.2, -6.8], [0.2, 4.1, -7.2], 0x0284c7, 0.24),
      createDataArc('review', [0.2, 4.1, -7.2], [-5.0, 7.0, 0.5], [-9.8, 3.4, 6.2], 0xd97706, 0.2),
      createDataArc('send', [0.2, 4.1, -7.2], [9.5, 9.8, -5.0], [18.8, 3.2, -1.5], 0x059669, 0.26),
    ];

    // --- 6. RAYCASTER CLICK & HOVER INTERACTION ---
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let pointerDownPos = { x: 0, y: 0 };

    const handlePointerDown = (ev: PointerEvent) => {
      pointerDownPos = { x: ev.clientX, y: ev.clientY };
    };

    const handlePointerUp = (ev: PointerEvent) => {
      if (Math.hypot(ev.clientX - pointerDownPos.x, ev.clientY - pointerDownPos.y) > 6) return;
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(clickableMeshes, false);
      const hitZone = hits[0]?.object.userData.zoneId as Exclude<CampusZoneId, 'overview'> | undefined;
      if (hitZone) {
        flyToZone(hitZone, hitZone === 'compliance');
      }
    };

    const handlePointerMove = (ev: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(clickableMeshes, false);
      renderer.domElement.style.cursor = hits.length > 0 ? 'pointer' : 'grab';
    };

    renderer.domElement.addEventListener('pointerdown', handlePointerDown);
    renderer.domElement.addEventListener('pointerup', handlePointerUp);
    renderer.domElement.addEventListener('pointermove', handlePointerMove);

    // ResizeObserver for crisp responsive fitting
    const ro = new ResizeObserver(() => {
      if (!container) return;
      const w = container.clientWidth;
      const h = container.clientHeight;
      if (w > 0 && h > 0) {
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
      }
    });
    ro.observe(container);

    // --- 7. ANIMATION LOOP (60FPS) ---
    let rafId = 0;
    let lastTs = performance.now();
    const tmpVec = new THREE.Vector3();
    let appliedPreset: LightingPreset = 'daylight';

    const animate = (now: number) => {
      const dt = Math.min(0.05, (now - lastTs) / 1000);
      lastTs = now;
      const t = now / 1000;
      const st = liveRef.current;

      // Apply Lighting Preset transitions cleanly
      if (appliedPreset !== st.lighting) {
        appliedPreset = st.lighting;
        const cfg = LIGHTING_CONFIGS[appliedPreset];
        scene.background = new THREE.Color(cfg.bg);
        scene.fog = new THREE.FogExp2(cfg.bg, cfg.fogDensity);
        sunLight.color.setHex(cfg.sunColor);
        sunLight.intensity = cfg.sunIntensity;
        sunLight.position.set(...cfg.sunPos);
        hemiLight.color.setHex(cfg.hemiSky);
        hemiLight.groundColor.setHex(cfg.hemiGround);
        hemiLight.intensity = cfg.hemiIntensity;
        renderer.toneMappingExposure = cfg.exposure;
        for (const il of interiorLights) il.intensity = cfg.interiorGlow;
        for (const ll of lampLights) ll.intensity = cfg.lampIntensity;
      }

      // Smooth Camera Fly-To
      if (st.isFlying) {
        camera.position.lerp(st.cameraGoalPos, 1 - Math.exp(-5.5 * dt));
        controls.target.lerp(st.cameraGoalTarget, 1 - Math.exp(-5.5 * dt));
        if (
          camera.position.distanceTo(st.cameraGoalPos) < 0.08 &&
          controls.target.distanceTo(st.cameraGoalTarget) < 0.08
        ) {
          st.isFlying = false;
        }
      }
      controls.update();

      // Rotate Discovery 3D Globe
      discoveryGlobe.rotation.y = t * 0.48;
      discoveryGlobe.position.y = 2.0 + Math.sin(t * 1.6) * 0.08;

      // Compliance Roof Status Color (Live Sync!)
      if (st.totalNeedsAttention > 0) {
        complianceStatusMat.color.setHex(0xe11d48);
        complianceStatusMat.emissive.setHex(0xe11d48);
        complianceStatusMat.emissiveIntensity = 0.7 + (Math.sin(t * 4.5) + 1) * 0.55;
      } else {
        complianceStatusMat.color.setHex(0x10b981);
        complianceStatusMat.emissive.setHex(0x10b981);
        complianceStatusMat.emissiveIntensity = 0.55;
      }

      // Animate 3D Ocean Waves
      const posAttr = oceanGeo.attributes.position;
      for (let i = 0; i < posAttr.count; i += 1) {
        const vx = posAttr.getX(i);
        const vz = posAttr.getZ(i);
        const wave = Math.sin(vx * 0.35 + t * 1.3) * 0.14 + Math.cos(vz * 0.28 + t * 1.1) * 0.12;
        posAttr.setY(i, oceanBaseY[i] + wave);
      }
      posAttr.needsUpdate = true;

      // Gently pitch & roll Cargo Ship + animate Port Gantry Crane
      shipGroup.position.y = -0.35 + Math.sin(t * 1.1) * 0.12;
      shipGroup.rotation.z = Math.sin(t * 0.85) * 0.018;
      craneTrolley.position.x = 4.2 + Math.sin(t * 0.65) * 2.4;

      // Drive 3D Logistics Trucks along boulevard
      const eastX = -17 + ((t * 2.4) % 28);
      truckEast.position.set(eastX, 0.08, 1.75);
      const westX = 11 - ((t * 2.0 + 9) % 28);
      truckWest.position.set(westX, 0.08, -0.15);

      // Glide luminous orbs along 3D Data Arcs
      const speedMult = st.enabled ? 1.35 : 0.65;
      for (const arc of arcs) {
        const activeArc =
          arc.id === 'pull'
            ? st.autoPull
            : arc.id === 'review'
              ? st.totalNeedsAttention > 0
              : st.enabled || st.sentToday > 0 || st.replied7d > 0;
        arc.tubeMat.opacity = activeArc ? 0.55 : 0.18;
        arc.orbs.forEach((orb, idx) => {
          orb.visible = activeArc;
          if (!activeArc) return;
          const u = (t * arc.speed * speedMult + idx / arc.orbs.length) % 1;
          arc.curve.getPointAt(u, orb.position);
        });
      }

      renderer.render(scene, camera);

      // Project 3D Building Anchors -> 2D Screen Positions for Crisp HTML Pins
      const cw = container.clientWidth;
      const ch = container.clientHeight;
      const showPins = !customModelGroupRef.current?.children.length;
      for (const anchor of ZONE_ANCHORS) {
        const el = pinElsRef.current[anchor.id];
        if (!el) continue;
        if (!showPins) {
          el.style.opacity = '0';
          el.style.pointerEvents = 'none';
          continue;
        }
        tmpVec.set(...anchor.worldPos).project(camera);
        const visible = tmpVec.z < 1 && tmpVec.x > -1.05 && tmpVec.x < 1.05 && tmpVec.y > -1.05 && tmpVec.y < 1.05;
        if (!visible) {
          el.style.opacity = '0';
          el.style.pointerEvents = 'none';
        } else {
          const sx = (tmpVec.x * 0.5 + 0.5) * cw;
          const sy = (-tmpVec.y * 0.5 + 0.5) * ch;
          el.style.opacity = '1';
          el.style.pointerEvents = 'auto';
          el.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -100%)`;
        }
      }

      rafId = window.requestAnimationFrame(animate);
    };

    rafId = window.requestAnimationFrame(animate);

    return () => {
      window.cancelAnimationFrame(rafId);
      ro.disconnect();
      renderer.domElement.removeEventListener('pointerdown', handlePointerDown);
      renderer.domElement.removeEventListener('pointerup', handlePointerUp);
      renderer.domElement.removeEventListener('pointermove', handlePointerMove);
      controls.dispose();
      pmrem.dispose();
      envTex.dispose();
      limestoneTex.dispose();
      roadTex.dispose();
      renderer.dispose();
    };
  }, [flyToZone]);

  const isTwilight = lighting === 'twilight';

  const zoneCards: Record<
    Exclude<CampusZoneId, 'overview'>,
    { badge: string; alert?: boolean; summary: string; actionLabel: string; onAction: () => void }
  > = {
    discovery: {
      badge: `可领 ${poolReadyCount}`,
      summary: `线索池达标 ${pool?.availableCount ?? 0} 位 · CRM 待入列 ${eligibleCount} 位 · 自动领客门槛 ≥${minScore} 分`,
      actionLabel: pulling ? '正在领客…' : '立即从线索池领客',
      onAction: onPullProspects,
    },
    outreach: {
      badge: `就绪 ${readyDrafts} · 今日 ${sentToday}/${dailyLimit}`,
      summary: `排队起草 ${draftingCount} 封 · 窗口 ${telemetry?.config.windowStart ?? '09:30'}–${telemetry?.config.windowEnd ?? '17:30'}（${telemetry?.config.useBuyerTimezone ? '按买方当地时区' : telemetry?.config.timezone ?? '默认时区'}）`,
      actionLabel: '查看在跑开发队列',
      onAction: () => onSelectQueueFilter?.('all'),
    },
    compliance: {
      badge: totalNeedsAttention > 0 ? `待处理 ${totalNeedsAttention}` : '状态正常',
      alert: totalNeedsAttention > 0,
      summary:
        totalNeedsAttention > 0
          ? `当前有 ${totalNeedsAttention} 位客户待确认或已暂停（仅 4 条合规红线硬拦截，支持一键放行）。`
          : '4 条发送红线（已回复 / 退订黑名单 / 缺邮箱或占位符 / 人工拒绝）均处于绿灯状态。',
      actionLabel: pausedCount > 0 ? `一键放行暂停 (${pausedCount})` : '筛选待处理队列',
      onAction: () => {
        onSelectQueueFilter?.('action_needed');
        if (pausedCount > 0) onForceResumePaused();
      },
    },
    harbor: {
      badge: `7天回信 ${replied7d}`,
      summary: `近 7 天已送达 ${sent7d} 封 · 客户已打开 ${opened7d} 封 · 捕获回信 ${replied7d} 封（自动停发并推送至双语邮件中心）。`,
      actionLabel: '查看全部执行队列',
      onAction: () => onSelectQueueFilter?.('all'),
    },
  };

  return (
    <section
      aria-label="自动开发 3D 园区沙盘"
      className={`relative overflow-hidden border transition-colors duration-300 ${
        isTwilight
          ? 'border-slate-800 bg-[#0f172a] text-slate-100'
          : 'border-[#e6ddd0] bg-[#f7f2e9] text-zinc-900 shadow-[0_14px_40px_-24px_rgba(120,98,68,0.22)]'
      } ${expanded ? 'fixed inset-3 z-50 flex flex-col rounded-2xl' : 'rounded-2xl'}`}
    >
      {/* Hidden local .glb model loader input for Blender custom scene preview */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".glb,.gltf"
        className="hidden"
        onChange={handleLoadGlbFile}
      />

      {/* ==================== 1. UNIFIED PROFESSIONAL COMMAND BAR ==================== */}
      <div
        className={`relative z-20 flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2.5 backdrop-blur-md ${
          isTwilight ? 'border-white/10 bg-[#0f172a]/90' : 'border-[#e6ddd0] bg-white/85'
        }`}
      >
        <div className="flex min-w-0 flex-wrap items-center gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-sky-600 to-indigo-600 text-white shadow-xs">
            <Box className="h-4 w-4" />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className={`text-sm font-bold tracking-tight ${isTwilight ? 'text-white' : 'text-zinc-900'}`}>
              自动开发 · 3D 园区沙盘
            </h1>
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10.5px] font-semibold ${
                enabled
                  ? isTwilight
                    ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-300'
                    : 'border-emerald-300 bg-emerald-50 text-emerald-700'
                  : isTwilight
                    ? 'border-slate-600 bg-slate-800 text-slate-300'
                    : 'border-stone-300 bg-stone-100 text-stone-700'
              }`}
            >
              <span className={`h-1.5 w-1.5 rounded-full ${enabled ? 'animate-pulse bg-emerald-500' : 'bg-stone-400'}`} />
              {enabled ? '自动运行中' : '已暂停'}
            </span>
            <span
              className={`hidden items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] sm:inline-flex ${
                mailboxReady
                  ? isTwilight
                    ? 'border-sky-400/30 bg-sky-500/10 text-sky-200'
                    : 'border-sky-200 bg-sky-50 text-sky-700'
                  : isTwilight
                    ? 'border-rose-400/35 bg-rose-500/15 text-rose-200'
                    : 'border-rose-200 bg-rose-50 text-rose-700'
              }`}
            >
              <MailCheck className="h-3 w-3" />
              <span className="max-w-[150px] truncate">{mailboxEmail || '未配置发件邮箱'}</span>
            </span>
            {mailboxWarmupText ? (
              <span className={`hidden rounded-full border px-2 py-0.5 text-[10px] xl:inline-flex ${isTwilight ? 'border-slate-700 bg-slate-800 text-slate-300' : 'border-stone-200 bg-stone-100 text-stone-600'}`}>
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
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11.5px] font-medium transition-colors ${
              autoPull
                ? isTwilight
                  ? 'border-sky-400/40 bg-sky-500/15 text-sky-200'
                  : 'border-sky-200 bg-sky-50 text-sky-800 hover:bg-sky-100'
                : isTwilight
                  ? 'border-slate-700 bg-slate-800 text-slate-400'
                  : 'border-stone-200 bg-white text-zinc-500 hover:text-zinc-900'
            }`}
          >
            <Zap className="h-3.5 w-3.5" />
            自动领客：{autoPull ? '开' : '关'}
          </button>

          <button
            type="button"
            disabled={pulling}
            onClick={onPullProspects}
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11.5px] font-medium transition-colors disabled:opacity-50 ${
              isTwilight
                ? 'border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700'
                : 'border-stone-200 bg-white text-zinc-700 hover:bg-stone-50'
            }`}
          >
            <UserPlus className="h-3.5 w-3.5" />
            {pulling ? '领客中…' : '立即领客'}
          </button>

          {pausedCount > 0 ? (
            <button
              type="button"
              onClick={onForceResumePaused}
              className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11.5px] font-semibold transition-colors ${
                isTwilight
                  ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-200'
                  : 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
              }`}
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              一键放行 ({pausedCount})
            </button>
          ) : null}

          {/* Architectural Lighting Cycle */}
          <button
            type="button"
            onClick={() => setLighting((cur) => (cur === 'daylight' ? 'golden' : cur === 'golden' ? 'twilight' : 'daylight'))}
            title="切换 3D 场景光照（晨光 / 落日 / 暮色）"
            className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1.5 text-[11px] font-medium transition-colors ${
              isTwilight
                ? 'border-slate-700 bg-slate-800 text-amber-200'
                : 'border-stone-200 bg-white text-zinc-700 hover:bg-stone-50'
            }`}
          >
            {lighting === 'daylight' ? <Sun className="h-3.5 w-3.5 text-amber-500" /> : lighting === 'golden' ? <Sunset className="h-3.5 w-3.5 text-orange-500" /> : <Moon className="h-3.5 w-3.5 text-sky-300" />}
            <span className="hidden lg:inline">{lighting === 'daylight' ? '晨光' : lighting === 'golden' ? '落日' : '暮色'}</span>
          </button>

          {/* Blender .glb Preview Loader */}
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            title="导入本地 Blender 导出的 .glb/.gltf 3D 园区模型进行实时预览"
            className={`hidden items-center gap-1 rounded-lg border px-2 py-1.5 text-[11px] font-medium transition-colors xl:inline-flex ${
              isTwilight
                ? 'border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700'
                : 'border-stone-200 bg-white text-zinc-600 hover:bg-stone-50 hover:text-zinc-900'
            }`}
          >
            <FolderUp className="h-3.5 w-3.5" />
            导入 GLB
          </button>

          <button
            type="button"
            onClick={onOpenSettings}
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11.5px] font-medium transition-colors ${
              isTwilight
                ? 'border-slate-700 bg-slate-800 text-slate-200'
                : 'border-stone-200 bg-white text-zinc-700 hover:bg-stone-50'
            }`}
          >
            <Settings2 className="h-3.5 w-3.5" />
            发送设置
          </button>

          {viewSwitcher}

          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            title={expanded ? '退出全屏' : '全屏查看 3D 沙盘'}
            className={`inline-flex h-8 w-8 items-center justify-center rounded-lg border transition-colors ${
              isTwilight
                ? 'border-slate-700 bg-slate-800 text-slate-300 hover:text-white'
                : 'border-stone-200 bg-white text-zinc-500 hover:text-zinc-900'
            }`}
          >
            {expanded ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
          </button>

          <button
            type="button"
            onClick={onRefresh}
            title="刷新实时数据"
            className={`inline-flex h-8 w-8 items-center justify-center rounded-lg border transition-colors ${
              isTwilight
                ? 'border-slate-700 bg-slate-800 text-slate-300 hover:text-white'
                : 'border-stone-200 bg-white text-zinc-500 hover:text-zinc-900'
            }`}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>

          <button
            type="button"
            onClick={onToggleRunning}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold text-white shadow-xs transition-all ${
              enabled ? 'bg-amber-600 hover:bg-amber-700' : 'bg-zinc-900 hover:bg-zinc-800 dark:bg-emerald-600 dark:hover:bg-emerald-500'
            }`}
          >
            {enabled ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
            {enabled ? '暂停自动开发' : '启动自动开发'}
          </button>
        </div>
      </div>

      {/* ==================== 2. REAL THREE.JS WEBGL 3D VIEWPORT ==================== */}
      <div className={`relative w-full overflow-hidden ${expanded ? 'flex-1' : 'h-[470px] sm:h-[510px] lg:h-[540px]'}`}>
        {webglError ? (
          <div className="flex h-full items-center justify-center p-6 text-sm text-muted-foreground">
            {webglError}
          </div>
        ) : (
          <div ref={mountRef} className="h-full w-full" />
        )}

        {/* 3D Projected Crisp Floating Building Pins (Move smoothly in 60fps 3D space!) */}
        {ZONE_ANCHORS.map((anchor) => {
          const info = zoneCards[anchor.id];
          const isSelected = selectedZone === anchor.id;
          return (
            <button
              key={anchor.id}
              ref={(el) => {
                pinElsRef.current[anchor.id] = el;
              }}
              type="button"
              onClick={() => flyToZone(anchor.id, anchor.id === 'compliance')}
              style={{ opacity: 0 }}
              className={`absolute left-0 top-0 z-10 flex items-center gap-2 rounded-xl border px-2.5 py-1.5 text-left shadow-md backdrop-blur-md transition-colors ${
                isTwilight
                  ? isSelected
                    ? 'border-sky-400 bg-slate-900/90 text-white'
                    : 'border-white/15 bg-slate-900/78 text-slate-100 hover:border-white/40'
                  : isSelected
                    ? 'border-zinc-900 bg-white/95 text-zinc-950'
                    : 'border-stone-300/90 bg-white/88 text-zinc-900 hover:border-zinc-500'
              }`}
            >
              <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: info.alert ? '#e11d48' : anchor.accent }} />
              <span className="whitespace-nowrap text-[11.5px] font-semibold">{anchor.title}</span>
              <span
                className={`whitespace-nowrap rounded-md px-1.5 py-0.5 font-mono text-[10px] font-bold tabular-nums ${
                  info.alert
                    ? 'bg-rose-500 text-white'
                    : isTwilight
                      ? 'bg-white/10 text-slate-200'
                      : 'bg-stone-100 text-zinc-700'
                }`}
              >
                {info.badge}
              </span>
            </button>
          );
        })}

        {/* Top-Left Camera Navigation Preset Pills */}
        <div className="absolute left-3.5 top-3.5 z-20 flex flex-wrap items-center gap-1.5">
          {(
            [
              ['overview', '全景视角'],
              ['discovery', '线索发现'],
              ['outreach', 'AI 起草发信'],
              ['compliance', '合规审核'],
              ['harbor', '港口回信'],
            ] as Array<[CampusZoneId, string]>
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => flyToZone(id, id === 'compliance')}
              className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium backdrop-blur-md transition-all ${
                selectedZone === id
                  ? isTwilight
                    ? 'border-sky-400 bg-sky-500/20 text-white'
                    : 'border-zinc-900 bg-zinc-900 text-white'
                  : isTwilight
                    ? 'border-white/15 bg-slate-900/70 text-slate-300 hover:text-white'
                    : 'border-stone-300/80 bg-white/80 text-zinc-700 hover:bg-white'
              }`}
            >
              {label}
            </button>
          ))}
          {customModelName ? (
            <button
              type="button"
              onClick={restoreBuiltInCampus}
              className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50/95 px-2.5 py-1 text-[11px] font-medium text-amber-900 backdrop-blur-md"
            >
              <RotateCcw className="h-3 w-3" />
              还原内置园区（当前：{customModelName}）
            </button>
          ) : null}
        </div>

        {/* Top-Right Compact Live Telemetry Summary Card */}
        <div
          className={`pointer-events-none absolute right-3.5 top-3.5 z-10 hidden rounded-xl border px-3 py-2 text-right backdrop-blur-md sm:block ${
            isTwilight ? 'border-white/15 bg-slate-900/80 text-slate-100' : 'border-stone-300/80 bg-white/86 text-zinc-900'
          }`}
        >
          <p className={`text-[10px] font-medium ${isTwilight ? 'text-slate-400' : 'text-zinc-500'}`}>今日发送配额</p>
          <p className="font-mono text-lg font-bold leading-tight tabular-nums">
            {sentToday}
            <span className={`text-xs font-normal ${isTwilight ? 'text-slate-400' : 'text-zinc-500'}`}> / {dailyLimit}</span>
          </p>
          <p className={`mt-0.5 text-[10px] tabular-nums ${isTwilight ? 'text-slate-400' : 'text-zinc-500'}`}>
            可领 {poolReadyCount} · 待审 {totalNeedsAttention} · 回信 {replied7d}
          </p>
        </div>

        {/* Bottom-Left Selected Zone Inspector Card */}
        {selectedZone !== 'overview' ? (
          <div
            className={`absolute bottom-3.5 left-3.5 z-20 max-w-sm rounded-xl border p-3 shadow-lg backdrop-blur-md ${
              isTwilight ? 'border-white/15 bg-slate-900/88 text-slate-100' : 'border-stone-300/90 bg-white/92 text-zinc-900'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-bold">
                {ZONE_ANCHORS.find((a) => a.id === selectedZone)?.title}
              </p>
              <span className="font-mono text-[10px] text-muted-foreground">
                {ZONE_ANCHORS.find((a) => a.id === selectedZone)?.enTitle}
              </span>
            </div>
            <p className={`mt-1 text-[11px] leading-5 ${isTwilight ? 'text-slate-300' : 'text-zinc-600'}`}>
              {zoneCards[selectedZone].summary}
            </p>
            <div className="mt-2.5 flex items-center gap-2">
              <button
                type="button"
                onClick={zoneCards[selectedZone].onAction}
                className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold text-white transition-colors ${
                  zoneCards[selectedZone].alert ? 'bg-rose-600 hover:bg-rose-700' : 'bg-zinc-900 hover:bg-zinc-800 dark:bg-sky-600'
                }`}
              >
                {zoneCards[selectedZone].actionLabel}
              </button>
              <button
                type="button"
                onClick={() => flyToZone('overview')}
                className={`rounded-lg border px-2 py-1 text-[11px] ${
                  isTwilight ? 'border-white/15 text-slate-300 hover:text-white' : 'border-stone-300 text-zinc-600 hover:text-zinc-900'
                }`}
              >
                返回全景
              </button>
            </div>
          </div>
        ) : null}

        {/* Bottom-Right Orbit Controls Guide */}
        <div
          className={`pointer-events-none absolute bottom-3.5 right-3.5 z-10 inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[10.5px] backdrop-blur-md ${
            isTwilight ? 'border-white/15 bg-slate-900/75 text-slate-300' : 'border-stone-300/80 bg-white/82 text-zinc-600'
          }`}
        >
          <Compass className="h-3.5 w-3.5" />
          左键旋转 · 滚轮缩放 · 点击 3D 建筑聚焦查看
        </div>
      </div>

      {/* ==================== 3. COMPACT LIVE TELEMETRY FOOTER ==================== */}
      <div
        className={`flex flex-wrap items-center justify-between gap-2 border-t px-4 py-2 text-[11px] ${
          isTwilight ? 'border-white/10 bg-[#0b1120] text-slate-300' : 'border-[#e6ddd0] bg-white/80 text-zinc-600'
        }`}
      >
        <div className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden">
          <Activity className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
          <span className="truncate">
            {signals[0]
              ? `${signals[0].message}`
              : telemetry?.currentActivity.summary || 'Three.js 实时渲染 · 支持自定义 Blender .glb 模型直导预览'}
          </span>
        </div>
        {totalNeedsAttention > 0 && onSelectQueueFilter ? (
          <button
            type="button"
            onClick={() => flyToZone('compliance', true)}
            className="shrink-0 rounded-md border border-rose-300 bg-rose-50 px-2 py-0.5 text-[10.5px] font-semibold text-rose-700 hover:bg-rose-100 dark:border-rose-500/40 dark:bg-rose-500/15 dark:text-rose-200"
          >
            筛选下方 {totalNeedsAttention} 位待处理客户
          </button>
        ) : null}
      </div>
    </section>
  );
}
