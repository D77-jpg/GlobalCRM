import * as React from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RGBELoader } from 'three/examples/jsm/loaders/RGBELoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { Water } from 'three/examples/jsm/objects/Water.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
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

const ASSET_ROOT = '/assets/campus3d';

const CAMERA_PRESETS: Record<CampusZoneId, CameraPreset> = {
  overview: { pos: [-14.5, 16.5, 29.5], target: [2.2, 1.4, -1.0] },
  discovery: { pos: [-20.5, 7.6, 5.2], target: [-11.5, 2.0, -5.8] },
  outreach: { pos: [0.5, 8.2, 6.2], target: [0.2, 2.2, -7.8] },
  compliance: { pos: [-18.2, 7.4, 17.5], target: [-10.2, 1.8, 6.8] },
  harbor: { pos: [26.0, 9.8, 17.2], target: [13.0, 2.2, -1.2] },
};

const ZONE_ANCHORS: ZoneAnchor[] = [
  { id: 'discovery', title: '线索发现中心', enTitle: 'Lead Discovery', worldPos: [-11.5, 5.4, -5.8], accent: '#0284c7' },
  { id: 'outreach', title: 'AI 起草与发信', enTitle: 'Outreach Studio', worldPos: [0.2, 6.1, -7.8], accent: '#6d28d9' },
  { id: 'compliance', title: '合规审核与放行', enTitle: 'Compliance & Review', worldPos: [-10.2, 5.0, 6.8], accent: '#d97706' },
  { id: 'harbor', title: '港口履约与回信', enTitle: 'Harbor & Replies', worldPos: [12.5, 6.6, -1.0], accent: '#059669' },
];

const LIGHTING_CONFIGS: Record<
  LightingPreset,
  {
    hdri: string;
    fogColor: number;
    fogDensity: number;
    sunColor: number;
    sunIntensity: number;
    sunPos: [number, number, number];
    waterColor: number;
    waterSunColor: number;
    hemiSky: number;
    hemiGround: number;
    hemiIntensity: number;
    interiorGlow: number;
    lampIntensity: number;
    exposure: number;
    bloomStrength: number;
  }
> = {
  daylight: {
    hdri: `${ASSET_ROOT}/hdri/day.hdr`,
    fogColor: 0xc8d9e8,
    fogDensity: 0.0042,
    sunColor: 0xfff8eb,
    sunIntensity: 3.1,
    sunPos: [36, 42, 24],
    waterColor: 0x0b3a53,
    waterSunColor: 0xfff5e0,
    hemiSky: 0xdbeafe,
    hemiGround: 0x7c7265,
    hemiIntensity: 0.65,
    interiorGlow: 0.35,
    lampIntensity: 0,
    exposure: 1.0,
    bloomStrength: 0.16,
  },
  golden: {
    hdri: `${ASSET_ROOT}/hdri/sunset.hdr`,
    fogColor: 0xc99c7a,
    fogDensity: 0.0052,
    sunColor: 0xffa654,
    sunIntensity: 3.2,
    sunPos: [52, 16, -24],
    waterColor: 0x102c42,
    waterSunColor: 0xffb86c,
    hemiSky: 0xfed7aa,
    hemiGround: 0x4f4338,
    hemiIntensity: 0.55,
    interiorGlow: 1.25,
    lampIntensity: 2.2,
    exposure: 1.02,
    bloomStrength: 0.28,
  },
  twilight: {
    hdri: `${ASSET_ROOT}/hdri/night.hdr`,
    fogColor: 0x0d1526,
    fogDensity: 0.0058,
    sunColor: 0x8fb8ff,
    sunIntensity: 0.95,
    sunPos: [-28, 28, -22],
    waterColor: 0x061626,
    waterSunColor: 0x93c5fd,
    hemiSky: 0x2a3b5c,
    hemiGround: 0x111827,
    hemiIntensity: 0.45,
    interiorGlow: 2.8,
    lampIntensity: 5.5,
    exposure: 1.12,
    bloomStrength: 0.34,
  },
};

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

  const [lighting, setLighting] = React.useState<LightingPreset>('golden');
  const [selectedZone, setSelectedZone] = React.useState<CampusZoneId>('overview');
  const [expanded, setExpanded] = React.useState(false);
  const [customModelName, setCustomModelName] = React.useState<string | null>(null);
  const [assetsReady, setAssetsReady] = React.useState(false);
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
        const box = new THREE.Box3().setFromObject(root);
        const size = new THREE.Vector3();
        const center = new THREE.Vector3();
        box.getSize(size);
        box.getCenter(center);
        const maxDim = Math.max(size.x, size.y, size.z, 0.001);
        const scale = 28 / maxDim;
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
      () => URL.revokeObjectURL(url),
    );
    e.target.value = '';
  }, [flyToZone]);

  const restoreBuiltInCampus = React.useCallback(() => {
    if (customModelGroupRef.current) customModelGroupRef.current.clear();
    if (builtInCampusGroupRef.current) builtInCampusGroupRef.current.visible = true;
    setCustomModelName(null);
    flyToZone('overview');
  }, [flyToZone]);

  React.useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    } catch {
      setWebglError('当前浏览器环境未开启 WebGL 3D 硬件加速，请切换至「暖白」视图。');
      return;
    }

    const initW = container.clientWidth || 1000;
    const initH = container.clientHeight || 520;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(initW, initH);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = LIGHTING_CONFIGS.golden.exposure;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(LIGHTING_CONFIGS.golden.fogColor, LIGHTING_CONFIGS.golden.fogDensity);

    const camera = new THREE.PerspectiveCamera(38, initW / Math.max(1, initH), 0.4, 900);
    camera.position.set(...CAMERA_PRESETS.overview.pos);

    // Filmic Post-Processing Pipeline (RenderPass -> Subtle Sun/Lamp Bloom -> ACES OutputPass)
    const composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, camera));
    const bloomPass = new UnrealBloomPass(new THREE.Vector2(initW, initH), LIGHTING_CONFIGS.golden.bloomStrength, 0.35, 0.92);
    composer.addPass(bloomPass);
    composer.addPass(new OutputPass());

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(...CAMERA_PRESETS.overview.target);
    controls.enableDamping = true;
    controls.dampingFactor = 0.06;
    controls.maxPolarAngle = Math.PI / 2.08;
    controls.minPolarAngle = 0.16;
    controls.minDistance = 8;
    controls.maxDistance = 68;
    controls.addEventListener('start', () => {
      liveRef.current.isFlying = false;
    });

    // --- REAL PHOTOGRAPHED 360° HDRI ENVIRONMENT & SKY LOADER ---
    const rgbeLoader = new RGBELoader();
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    pmremGenerator.compileEquirectangularShader();
    const hdriCache: Partial<Record<LightingPreset, { env: THREE.Texture; bg: THREE.Texture }>> = {};
    let disposed = false;

    const applyHdri = (preset: LightingPreset) => {
      const cached = hdriCache[preset];
      if (cached) {
        scene.background = cached.bg;
        scene.backgroundBlurriness = 0.025;
        scene.environment = cached.env;
        return;
      }
      rgbeLoader.load(LIGHTING_CONFIGS[preset].hdri, (rawTex) => {
        if (disposed) {
          rawTex.dispose();
          return;
        }
        rawTex.mapping = THREE.EquirectangularReflectionMapping;
        const envTex = pmremGenerator.fromEquirectangular(rawTex).texture;
        hdriCache[preset] = { env: envTex, bg: rawTex };
        if (liveRef.current.lighting === preset) {
          scene.background = rawTex;
          scene.backgroundBlurriness = 0.025;
          scene.environment = envTex;
          setAssetsReady(true);
        }
      });
    };

    // Lights
    const hemiLight = new THREE.HemisphereLight(
      LIGHTING_CONFIGS.golden.hemiSky,
      LIGHTING_CONFIGS.golden.hemiGround,
      LIGHTING_CONFIGS.golden.hemiIntensity,
    );
    scene.add(hemiLight);

    const sunLight = new THREE.DirectionalLight(LIGHTING_CONFIGS.golden.sunColor, LIGHTING_CONFIGS.golden.sunIntensity);
    sunLight.position.set(...LIGHTING_CONFIGS.golden.sunPos);
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.set(2048, 2048);
    sunLight.shadow.camera.near = 2;
    sunLight.shadow.camera.far = 140;
    sunLight.shadow.camera.left = -36;
    sunLight.shadow.camera.right = 36;
    sunLight.shadow.camera.top = 32;
    sunLight.shadow.camera.bottom = -32;
    sunLight.shadow.bias = -0.00035;
    sunLight.shadow.normalBias = 0.025;
    scene.add(sunLight);

    // --- LOAD REAL PHOTOGRAPHED PBR TEXTURE SETS (Diffuse + Normal + Roughness) ---
    const texLoader = new THREE.TextureLoader();
    const loadedTextures: THREE.Texture[] = [];

    const loadPbrSet = (
      prefix: string,
      rx: number,
      ry: number,
      opts?: { color?: number; roughness?: number; metalness?: number; normalScale?: number },
    ) => {
      const configure = (url: string, isColor: boolean) => {
        const t = texLoader.load(url);
        t.wrapS = THREE.RepeatWrapping;
        t.wrapT = THREE.RepeatWrapping;
        t.repeat.set(rx, ry);
        t.anisotropy = maxAniso;
        if (isColor) t.colorSpace = THREE.SRGBColorSpace;
        loadedTextures.push(t);
        return t;
      };
      const map = configure(`${ASSET_ROOT}/textures/${prefix}_diff.jpg`, true);
      const normalMap = configure(`${ASSET_ROOT}/textures/${prefix}_nor.jpg`, false);
      const roughnessMap = configure(`${ASSET_ROOT}/textures/${prefix}_rough.jpg`, false);
      return new THREE.MeshStandardMaterial({
        map,
        normalMap,
        normalScale: new THREE.Vector2(opts?.normalScale ?? 1.0, opts?.normalScale ?? 1.0),
        roughnessMap,
        roughness: opts?.roughness ?? 1.0,
        metalness: opts?.metalness ?? 0.05,
        color: opts?.color ?? 0xffffff,
      });
    };

    const matPavers = loadPbrSet('pavers', 14, 10, { roughness: 0.92, normalScale: 1.15 });
    const matAsphalt = loadPbrSet('asphalt', 12, 2, { roughness: 0.85, normalScale: 1.25 });
    const matConcrete = loadPbrSet('concrete', 4, 2, { roughness: 0.9, normalScale: 0.95 });
    const matCorrugated = loadPbrSet('corrugated', 4, 2, { roughness: 0.6, metalness: 0.45, normalScale: 1.3 });
    const matOak = loadPbrSet('oak', 3, 2, { roughness: 0.68, normalScale: 0.8 });

    const matDarkAlu = new THREE.MeshStandardMaterial({ color: 0x23272f, roughness: 0.32, metalness: 0.82 });
    const matRoofMembrane = new THREE.MeshStandardMaterial({ color: 0x3f444c, roughness: 0.82, metalness: 0.12 });
    const matGlassCurtain = new THREE.MeshPhysicalMaterial({
      color: 0xd4e6f4,
      transparent: true,
      opacity: 0.36,
      roughness: 0.05,
      metalness: 0.12,
      reflectivity: 1.0,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      envMapIntensity: 1.85,
    });
    const matInteriorScreen = new THREE.MeshStandardMaterial({
      color: 0x111827,
      emissive: 0x38bdf8,
      emissiveIntensity: 0.9,
      roughness: 0.18,
    });

    // --- 1. REAL PLANAR MIRROR-REFLECTION OCEAN (Three.js Water Shader!) ---
    const waterNormals = texLoader.load(`${ASSET_ROOT}/textures/waternormals.jpg`, (t) => {
      t.wrapS = THREE.RepeatWrapping;
      t.wrapT = THREE.RepeatWrapping;
    });
    loadedTextures.push(waterNormals);

    const water = new Water(new THREE.PlaneGeometry(760, 760), {
      textureWidth: 512,
      textureHeight: 512,
      waterNormals,
      sunDirection: new THREE.Vector3(...LIGHTING_CONFIGS.golden.sunPos).normalize(),
      sunColor: LIGHTING_CONFIGS.golden.waterSunColor,
      waterColor: LIGHTING_CONFIGS.golden.waterColor,
      distortionScale: 2.6,
      fog: true,
    });
    water.rotation.x = -Math.PI / 2;
    water.position.y = -1.15;
    scene.add(water);

    // Campus Groups
    const campusGroup = new THREE.Group();
    const customGroup = new THREE.Group();
    scene.add(campusGroup);
    scene.add(customGroup);
    builtInCampusGroupRef.current = campusGroup;
    customModelGroupRef.current = customGroup;

    // --- 2. REAL COASTAL PENINSULA TERRAIN & DISTANT HARBOR HORIZON (NO FLOATING SLAB!) ---
    // Deep submerged concrete pier foundation meeting the reflective ocean seamlessly
    const pierFoundation = new THREE.Mesh(new THREE.BoxGeometry(58, 3.8, 42), matConcrete);
    pierFoundation.position.set(-13.5, -1.9, 0);
    pierFoundation.receiveShadow = true;
    campusGroup.add(pierFoundation);

    // Main Stone Paver Courtyard Surface
    const plazaSurface = new THREE.Mesh(new THREE.BoxGeometry(56.4, 0.16, 40.4), matPavers);
    plazaSurface.position.set(-13.5, 0.04, 0);
    plazaSurface.receiveShadow = true;
    campusGroup.add(plazaSurface);

    // Heavy Concrete Seawall Coping + Rubber Dock Fenders & Mooring Bollards
    const seawallCoping = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.35, 42.2), matConcrete);
    seawallCoping.position.set(15.0, 0.12, 0);
    seawallCoping.castShadow = true;
    seawallCoping.receiveShadow = true;
    campusGroup.add(seawallCoping);

    const matRubber = new THREE.MeshStandardMaterial({ color: 0x181a1f, roughness: 0.9, metalness: 0.05 });
    const matYellowSteel = new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.45, metalness: 0.4 });
    for (let zf = -18; zf <= 18; zf += 4.5) {
      const fender = new THREE.Mesh(new THREE.BoxGeometry(0.45, 1.3, 0.9), matRubber);
      fender.position.set(15.65, -0.55, zf);
      campusGroup.add(fender);
      const bollard = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 0.48, 12), matYellowSteel);
      bollard.position.set(14.85, 0.46, zf + 2.2);
      bollard.castShadow = true;
      campusGroup.add(bollard);
    }

    // Real Asphalt Boulevard + Raised Concrete Curbs + Crisp Painted Lane Dashes
    const boulevard = new THREE.Mesh(new THREE.BoxGeometry(54, 0.09, 5.2), matAsphalt);
    boulevard.position.set(-12.8, 0.11, 0.9);
    boulevard.receiveShadow = true;
    campusGroup.add(boulevard);

    for (const cz of [-1.78, 3.58]) {
      const curb = new THREE.Mesh(new THREE.BoxGeometry(54, 0.16, 0.24), matConcrete);
      curb.position.set(-12.8, 0.16, cz);
      curb.receiveShadow = true;
      curb.castShadow = true;
      campusGroup.add(curb);
    }
    const matPaint = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.85 });
    for (let rx = -36; rx <= 11; rx += 3.6) {
      const dash = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.02, 0.12), matPaint);
      dash.position.set(rx, 0.165, 0.9);
      campusGroup.add(dash);
    }

    // Distant Coastal Headland & City Skyline Silhouettes across the Bay (True Horizon Depth!)
    const distantLandMat = new THREE.MeshStandardMaterial({ color: 0x3d4c5c, roughness: 0.95, metalness: 0.0 });
    const skylineMat = new THREE.MeshStandardMaterial({ color: 0x4b5b6b, roughness: 0.78, metalness: 0.18 });
    const headlandPoints = [
      { x: 155, z: -135, r: 65, h: 16 },
      { x: 65, z: -165, r: 80, h: 22 },
      { x: -70, z: -175, r: 95, h: 26 },
      { x: -165, z: -115, r: 75, h: 19 },
    ];
    for (const hl of headlandPoints) {
      const hill = new THREE.Mesh(new THREE.ConeGeometry(hl.r, hl.h, 7), distantLandMat);
      hill.position.set(hl.x, hl.h * 0.35 - 3, hl.z);
      hill.scale.set(1.8, 1, 0.9);
      campusGroup.add(hill);
    }
    for (let b = 0; b < 24; b += 1) {
      const bw = 4 + (b % 4) * 2.2;
      const bh = 10 + ((b * 13) % 24);
      const tower = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, bw * 0.85), skylineMat);
      tower.position.set(-95 + b * 11.5, bh / 2 - 1.5, -138 - (b % 3) * 10);
      campusGroup.add(tower);
    }

    // Interactive Registries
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

    // --- 3. HIGH-DETAIL ARCHITECTURAL GLASS-AND-CONCRETE PAVILIONS ---
    const buildRealisticPavilion = (opts: {
      zoneId: Exclude<CampusZoneId, 'overview'>;
      x: number;
      z: number;
      w: number;
      d: number;
      h: number;
      accentHex: number;
      timberLouvers?: boolean;
    }) => {
      const g = new THREE.Group();
      g.position.set(opts.x, 0.12, opts.z);

      // Architectural concrete plinth with recessed entry steps
      const plinth = new THREE.Mesh(new THREE.BoxGeometry(opts.w + 1.4, 0.38, opts.d + 1.4), matConcrete);
      plinth.position.y = 0.19;
      plinth.castShadow = true;
      plinth.receiveShadow = true;
      g.add(plinth);

      // Warm real oak floor inside
      const floor = new THREE.Mesh(new THREE.BoxGeometry(opts.w - 0.12, 0.06, opts.d - 0.12), matOak);
      floor.position.y = 0.41;
      floor.receiveShadow = true;
      g.add(floor);

      // Solid weathered architectural concrete back core + side structural fins
      const backCore = new THREE.Mesh(new THREE.BoxGeometry(opts.w, opts.h, 0.42), matConcrete);
      backCore.position.set(0, 0.38 + opts.h / 2, -opts.d / 2 + 0.21);
      backCore.castShadow = true;
      backCore.receiveShadow = true;
      g.add(backCore);

      // Warm acoustic oak interior ceiling soffit + recessed warm ceiling light strips
      const ceiling = new THREE.Mesh(new THREE.BoxGeometry(opts.w + 0.9, 0.12, opts.d + 0.9), matOak);
      ceiling.position.y = 0.38 + opts.h;
      g.add(ceiling);

      const ceilingStripMat = new THREE.MeshStandardMaterial({
        color: 0xfff7e6,
        emissive: 0xffe4b5,
        emissiveIntensity: 0.9,
      });
      for (const lz of [-opts.d * 0.22, opts.d * 0.22]) {
        const strip = new THREE.Mesh(new THREE.BoxGeometry(opts.w * 0.72, 0.04, 0.18), ceilingStripMat);
        strip.position.set(0, 0.32 + opts.h, lz);
        g.add(strip);
      }

      // Multi-Pane Curtain Wall Glass + Dark Aluminum Vertical Mullions & Horizontal Transoms
      const frontGlass = new THREE.Mesh(new THREE.BoxGeometry(opts.w - 0.14, opts.h - 0.06, 0.07), matGlassCurtain);
      frontGlass.position.set(0, 0.38 + opts.h / 2, opts.d / 2 - 0.05);
      g.add(frontGlass);
      const leftGlass = new THREE.Mesh(new THREE.BoxGeometry(0.07, opts.h - 0.06, opts.d - 0.45), matGlassCurtain);
      leftGlass.position.set(-opts.w / 2 + 0.05, 0.38 + opts.h / 2, 0.16);
      g.add(leftGlass);
      const rightGlass = new THREE.Mesh(new THREE.BoxGeometry(0.07, opts.h - 0.06, opts.d - 0.45), matGlassCurtain);
      rightGlass.position.set(opts.w / 2 - 0.05, 0.38 + opts.h / 2, 0.16);
      g.add(rightGlass);

      // Vertical curtain-wall mullions (every ~2.1m)
      const mullions = Math.max(3, Math.round(opts.w / 2.2));
      for (let i = 0; i <= mullions; i += 1) {
        const mx = -opts.w / 2 + (opts.w * i) / mullions;
        const mBar = new THREE.Mesh(new THREE.BoxGeometry(0.11, opts.h, 0.16), matDarkAlu);
        mBar.position.set(mx, 0.38 + opts.h / 2, opts.d / 2 - 0.04);
        mBar.castShadow = true;
        g.add(mBar);
      }
      // Horizontal transom rail across facade
      const transom = new THREE.Mesh(new THREE.BoxGeometry(opts.w, 0.1, 0.16), matDarkAlu);
      transom.position.set(0, 0.38 + opts.h * 0.72, opts.d / 2 - 0.04);
      g.add(transom);

      // Side structural mullions
      for (const sx of [-opts.w / 2 + 0.06, opts.w / 2 - 0.06]) {
        for (const sz of [-opts.d * 0.1, opts.d * 0.25]) {
          const sBar = new THREE.Mesh(new THREE.BoxGeometry(0.14, opts.h, 0.12), matDarkAlu);
          sBar.position.set(sx, 0.38 + opts.h / 2, sz);
          sBar.castShadow = true;
          g.add(sBar);
        }
      }

      // Optional vertical warm oak shading louvers
      if (opts.timberLouvers) {
        for (let lx = -opts.w / 2 + 0.6; lx <= opts.w / 2 - 0.6; lx += 0.82) {
          const fin = new THREE.Mesh(new THREE.BoxGeometry(0.07, opts.h - 0.08, 0.28), matOak);
          fin.position.set(lx, 0.38 + opts.h / 2, opts.d / 2 + 0.14);
          fin.castShadow = true;
          g.add(fin);
        }
      }

      // Detailed Rooftop Slab + Parapet Coping + Realistic Rooftop HVAC Chiller Unit!
      const roof = new THREE.Mesh(new THREE.BoxGeometry(opts.w + 1.2, 0.42, opts.d + 1.2), matRoofMembrane);
      roof.position.y = 0.38 + opts.h + 0.24;
      roof.castShadow = true;
      roof.receiveShadow = true;
      g.add(roof);

      const hvac = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.62, 1.1), matDarkAlu);
      hvac.position.set(-opts.w * 0.28, 0.38 + opts.h + 0.75, -opts.d * 0.2);
      hvac.castShadow = true;
      g.add(hvac);

      // Crisp recessed status strip under fascia
      const statusMat = new THREE.MeshStandardMaterial({
        color: opts.accentHex,
        emissive: opts.accentHex,
        emissiveIntensity: 0.9,
        roughness: 0.2,
      });
      const fasciaStrip = new THREE.Mesh(new THREE.BoxGeometry(opts.w + 1.24, 0.09, 0.08), statusMat);
      fasciaStrip.position.set(0, 0.38 + opts.h + 0.14, opts.d / 2 + 0.62);
      g.add(fasciaStrip);

      // Warm Interior PointLight
      const iLight = new THREE.PointLight(0xffe0b2, LIGHTING_CONFIGS.golden.interiorGlow, 15, 1.7);
      iLight.position.set(0, 0.38 + opts.h - 0.4, 0);
      g.add(iLight);
      interiorLights.push(iLight);

      campusGroup.add(g);
      registerZoneClick(g, opts.zoneId);
      return { group: g, statusMat };
    };

    // Build 3 Modern Architectural Glass Pavilions
    const discovery = buildRealisticPavilion({
      zoneId: 'discovery',
      x: -11.5,
      z: -5.8,
      w: 9.2,
      d: 6.2,
      h: 3.4,
      accentHex: 0x0284c7,
    });
    const discoveryGlobe = new THREE.Mesh(
      new THREE.IcosahedronGeometry(1.05, 2),
      new THREE.MeshStandardMaterial({ color: 0x0ea5e9, emissive: 0x0284c7, emissiveIntensity: 0.85, wireframe: true }),
    );
    discoveryGlobe.position.set(-1.6, 2.1, 0.3);
    discovery.group.add(discoveryGlobe);
    const discPedestal = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.3, 0.85, 28), matConcrete);
    discPedestal.position.set(-1.6, 0.82, 0.3);
    discPedestal.castShadow = true;
    discovery.group.add(discPedestal);

    const outreach = buildRealisticPavilion({
      zoneId: 'outreach',
      x: 0.2,
      z: -7.8,
      w: 10.6,
      d: 6.6,
      h: 4.0,
      accentHex: 0x7c3aed,
      timberLouvers: true,
    });
    // 3 Oak Workstations + Curved Monitors inside Outreach Studio
    for (const dx of [-3.0, 0, 3.0]) {
      const desk = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.1, 1.05), matOak);
      desk.position.set(dx, 1.14, 0.2);
      desk.castShadow = true;
      outreach.group.add(desk);
      const mon = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.56, 0.06), matInteriorScreen);
      mon.position.set(dx, 1.56, -0.08);
      outreach.group.add(mon);
    }

    const compliance = buildRealisticPavilion({
      zoneId: 'compliance',
      x: -10.2,
      z: 6.8,
      w: 8.8,
      d: 5.8,
      h: 3.15,
      accentHex: 0x10b981,
    });
    for (const dx of [-1.9, 1.9]) {
      const desk = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.1, 1.0), matOak);
      desk.position.set(dx, 1.12, 0.25);
      compliance.group.add(desk);
      const mon = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.5, 0.06), matInteriorScreen);
      mon.position.set(dx, 1.52, -0.05);
      compliance.group.add(mon);
    }

    // --- 4. REALISTIC CORRUGATED EXPORT WAREHOUSE + PORT CRANES + SCULPTED CONTAINER VESSEL ---
    const harborGroup = new THREE.Group();
    campusGroup.add(harborGroup);

    // Export Fulfillment Warehouse with real corrugated steel PBR normal maps & pitched gable roof
    const whWalls = new THREE.Mesh(new THREE.BoxGeometry(8.2, 4.0, 10.4), matCorrugated);
    whWalls.position.set(9.2, 2.12, 4.6);
    whWalls.castShadow = true;
    whWalls.receiveShadow = true;
    harborGroup.add(whWalls);

    const whRoof = new THREE.Mesh(new THREE.BoxGeometry(8.8, 0.36, 11.0), matRoofMembrane);
    whRoof.position.set(9.2, 4.26, 4.6);
    whRoof.castShadow = true;
    harborGroup.add(whRoof);

    // Open Loading Bay & Interior Warm Floodlight
    const bayRecess = new THREE.Mesh(new THREE.BoxGeometry(0.3, 2.8, 5.2), matDarkAlu);
    bayRecess.position.set(5.05, 1.52, 4.6);
    harborGroup.add(bayRecess);
    const whLight = new THREE.PointLight(0xffdfb0, LIGHTING_CONFIGS.golden.interiorGlow * 1.1, 16, 1.6);
    whLight.position.set(4.5, 3.2, 4.6);
    harborGroup.add(whLight);
    interiorLights.push(whLight);

    // Realistic Corrugated Steel Shipping Containers on Pier
    const containerTints = [0x1e40af, 0x9a3412, 0x065f46, 0x7f1d1d, 0x334155];
    const containerGeo = new THREE.BoxGeometry(2.1, 1.45, 4.6);
    const containerMats = containerTints.map(
      (hex) =>
        new THREE.MeshStandardMaterial({
          map: matCorrugated.map,
          normalMap: matCorrugated.normalMap,
          normalScale: new THREE.Vector2(1.4, 1.4),
          roughnessMap: matCorrugated.roughnessMap,
          color: hex,
          roughness: 0.62,
          metalness: 0.38,
        }),
    );
    for (let c = 0; c < 6; c += 1) {
      const box = new THREE.Mesh(containerGeo, containerMats[c % containerMats.length]);
      box.position.set(9.4 + (c % 2) * 2.35, 0.85 + Math.floor(c / 2) * 1.47, -7.2);
      box.castShadow = true;
      box.receiveShadow = true;
      harborGroup.add(box);
    }

    // Towering Steel Port Gantry Crane with Trussed Legs & Animated Trolley
    const matCraneSteel = new THREE.MeshStandardMaterial({ color: 0xb91c1c, roughness: 0.45, metalness: 0.45 });
    const craneGroup = new THREE.Group();
    craneGroup.position.set(14.0, 0.12, -2.5);
    for (const lx of [-1.2, 1.2]) {
      for (const lz of [-2.4, 2.4]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.42, 9.6, 0.42), matCraneSteel);
        leg.position.set(lx, 4.8, lz);
        leg.castShadow = true;
        craneGroup.add(leg);
      }
    }
    const crossBeam = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.55, 5.2), matCraneSteel);
    crossBeam.position.set(0, 6.2, 0);
    craneGroup.add(crossBeam);
    const boom = new THREE.Mesh(new THREE.BoxGeometry(16.5, 0.65, 0.9), matCraneSteel);
    boom.position.set(4.5, 9.2, 0);
    boom.castShadow = true;
    craneGroup.add(boom);

    const craneTrolley = new THREE.Group();
    craneTrolley.position.set(6.5, 8.8, 0);
    const cable = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 2.8), matDarkAlu);
    cable.position.y = -1.4;
    craneTrolley.add(cable);
    const liftedCont = new THREE.Mesh(new THREE.BoxGeometry(1.9, 1.3, 3.8), containerMats[0]);
    liftedCont.position.y = -3.35;
    liftedCont.castShadow = true;
    craneTrolley.add(liftedCont);
    craneGroup.add(craneTrolley);
    harborGroup.add(craneGroup);

    // Sculpted 3D Ocean Container Ship (Real Extruded Tapered Bow Hull!)
    const shipGroup = new THREE.Group();
    shipGroup.position.set(22.8, -0.35, -2.0);

    const hullShape = new THREE.Shape();
    hullShape.moveTo(-2.7, -9.5);
    hullShape.lineTo(2.7, -9.5);
    hullShape.lineTo(2.9, 5.8);
    hullShape.quadraticCurveTo(2.5, 9.5, 0, 11.4);
    hullShape.quadraticCurveTo(-2.5, 9.5, -2.9, 5.8);
    hullShape.closePath();

    const hullGeo = new THREE.ExtrudeGeometry(hullShape, { depth: 2.3, bevelEnabled: true, bevelSize: 0.14, bevelThickness: 0.14, bevelSegments: 2 });
    hullGeo.rotateX(Math.PI / 2);
    const shipHull = new THREE.Mesh(hullGeo, new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.52, metalness: 0.35 }));
    shipHull.position.y = 1.65;
    shipHull.castShadow = true;
    shipHull.receiveShadow = true;
    shipGroup.add(shipHull);

    const keelGeo = new THREE.ExtrudeGeometry(hullShape, { depth: 0.65, bevelEnabled: false });
    keelGeo.rotateX(Math.PI / 2);
    const shipKeel = new THREE.Mesh(keelGeo, new THREE.MeshStandardMaterial({ color: 0x7f1d1d, roughness: 0.6 }));
    shipKeel.position.y = -0.35;
    shipGroup.add(shipKeel);

    // Multi-tier White Superstructure Bridge + Tinted Bridge Windows + Funnel + Radar Mast
    const bridgeBase = new THREE.Mesh(new THREE.BoxGeometry(4.8, 3.8, 3.0), new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.55 }));
    bridgeBase.position.set(0, 3.55, -6.5);
    bridgeBase.castShadow = true;
    shipGroup.add(bridgeBase);
    const bridgeWing = new THREE.Mesh(new THREE.BoxGeometry(6.6, 0.85, 1.3), new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.5 }));
    bridgeWing.position.set(0, 5.05, -5.8);
    bridgeWing.castShadow = true;
    shipGroup.add(bridgeWing);
    const bridgeGlass = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.45, 0.12), matDarkAlu);
    bridgeGlass.position.set(0, 5.1, -5.12);
    shipGroup.add(bridgeGlass);
    const funnel = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.72, 2.2, 12), matCraneSteel);
    funnel.position.set(0, 6.2, -7.2);
    funnel.castShadow = true;
    shipGroup.add(funnel);

    // Real Corrugated Container Stacks on Ship Deck
    for (let row = 0; row < 3; row += 1) {
      for (let col = 0; col < 2; col += 1) {
        for (let tier = 0; tier < 2; tier += 1) {
          const cont = new THREE.Mesh(
            new THREE.BoxGeometry(2.05, 1.35, 3.9),
            containerMats[(row * 2 + col + tier) % containerMats.length],
          );
          cont.position.set(-1.12 + col * 2.24, 2.38 + tier * 1.38, -2.2 + row * 4.25);
          cont.castShadow = true;
          shipGroup.add(cont);
        }
      }
    }
    harborGroup.add(shipGroup);
    registerZoneClick(harborGroup, 'harbor');

    // --- 5. REALISTIC MULTI-FROND COASTAL PALM TREES (ZERO DODECAHEDRON BLOBS!) ---
    const matPalmBark = new THREE.MeshStandardMaterial({ map: matOak.map, color: 0x7c624d, roughness: 0.92 });
    const matPalmLeaf = new THREE.MeshStandardMaterial({ color: 0x3b6e3f, roughness: 0.65, side: THREE.DoubleSide });
    const palmCrowns: THREE.Group[] = [];

    const buildCoastalPalm = (px: number, pz: number, height = 4.6) => {
      const palm = new THREE.Group();
      palm.position.set(px, 0.12, pz);
      // Segmented gently curved trunk
      let curY = 0;
      let curX = 0;
      const segs = 6;
      for (let s = 0; s < segs; s += 1) {
        const segH = height / segs;
        const rBot = 0.24 - s * 0.022;
        const rTop = 0.22 - s * 0.022;
        const seg = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBot, segH + 0.06, 8), matPalmBark);
        seg.position.set(curX, curY + segH / 2, 0);
        seg.rotation.z = -0.05 - s * 0.02;
        seg.castShadow = true;
        palm.add(seg);
        curY += segH;
        curX += 0.06 + s * 0.02;
      }
      // Graceful arched palm frond crown
      const crown = new THREE.Group();
      crown.position.set(curX, curY, 0);
      for (let f = 0; f < 9; f += 1) {
        const ang = (f * Math.PI * 2) / 9;
        const frondGroup = new THREE.Group();
        frondGroup.rotation.y = ang;
        for (let leaf = 0; leaf < 4; leaf += 1) {
          const blade = new THREE.Mesh(new THREE.PlaneGeometry(0.48 - leaf * 0.06, 0.95), matPalmLeaf);
          blade.position.set(0, 0.25 - leaf * 0.18, 0.45 + leaf * 0.68);
          blade.rotation.x = -Math.PI / 2 + 0.28 + leaf * 0.24;
          blade.castShadow = true;
          frondGroup.add(blade);
        }
        crown.add(frondGroup);
      }
      palm.add(crown);
      palmCrowns.push(crown);
      campusGroup.add(palm);
    };

    const palmCoords: [number, number, number][] = [
      [-18.2, -1.6, 5.2],
      [-5.6, -2.2, 4.7],
      [6.2, -2.5, 5.0],
      [-4.2, 4.6, 4.6],
      [2.8, 5.8, 5.1],
      [-16.4, 9.6, 4.8],
    ];
    for (const [px, pz, ph] of palmCoords) buildCoastalPalm(px, pz, ph);

    // --- 6. LOAD REAL PHOTOGRAMMETRY / SCULPTED CC0 GLTF PROPS INTO THE CAMPUS ---
    const gltfLoader = new GLTFLoader();

    const loadNormalizedGltf = (path: string, targetHeight: number, onReady: (template: THREE.Group) => void) => {
      gltfLoader.load(path, (gltf) => {
        if (disposed) return;
        const root = gltf.scene;
        const box = new THREE.Box3().setFromObject(root);
        const size = new THREE.Vector3();
        const center = new THREE.Vector3();
        box.getSize(size);
        box.getCenter(center);
        const scale = targetHeight / Math.max(size.y, 0.001);
        const wrap = new THREE.Group();
        root.scale.setScalar(scale);
        root.position.set(-center.x * scale, -box.min.y * scale, -center.z * scale);
        root.traverse((obj) => {
          if ((obj as THREE.Mesh).isMesh) {
            obj.castShadow = true;
            obj.receiveShadow = true;
          }
        });
        wrap.add(root);
        onReady(wrap);
      });
    };

    // Real Street Lamps along the boulevard + dynamic warm PointLights
    loadNormalizedGltf(`${ASSET_ROOT}/models/street_lamp_01/street_lamp_01.gltf`, 4.4, (tpl) => {
      const lampSpots: [number, number, number][] = [
        [-14.5, -2.2, 0],
        [-3.5, -2.2, 0],
        [4.5, -2.2, 0],
        [-14.5, 4.1, Math.PI],
        [-3.5, 4.1, Math.PI],
      ];
      for (const [lx, lz, rot] of lampSpots) {
        const inst = tpl.clone(true);
        inst.position.set(lx, 0.12, lz);
        inst.rotation.y = rot;
        campusGroup.add(inst);
        const pl = new THREE.PointLight(0xffd79a, LIGHTING_CONFIGS[liveRef.current.lighting].lampIntensity, 13, 1.9);
        pl.position.set(lx, 3.85, lz);
        campusGroup.add(pl);
        lampLights.push(pl);
      }
    });

    // Real Photogrammetry Export Cartons stacked at Warehouse Loading Bay & Discovery Pavilion
    loadNormalizedGltf(`${ASSET_ROOT}/models/cardboard_box_01/cardboard_box_01.gltf`, 0.78, (tpl) => {
      const cartonSpots: [number, number, number, number][] = [
        [3.6, 0.12, 3.2, 0.1],
        [4.5, 0.12, 3.2, -0.15],
        [4.0, 0.9, 3.2, 0.25],
        [3.6, 0.12, 5.8, 0.05],
        [4.4, 0.12, 5.9, 0.3],
        [-9.2, 0.56, -7.2, 0.05],
        [-8.3, 0.56, -7.2, -0.1],
      ];
      for (const [cx, cy, cz, ry] of cartonSpots) {
        const inst = tpl.clone(true);
        inst.position.set(cx, cy, cz);
        inst.rotation.y = ry;
        campusGroup.add(inst);
      }
    });

    // Real Modern Architectural Plaza Benches on Central Courtyard
    loadNormalizedGltf(`${ASSET_ROOT}/models/modular_street_seating/modular_street_seating.gltf`, 0.85, (tpl) => {
      const benchSpots: [number, number, number][] = [
        [-2.2, 6.2, 0],
        [1.4, 7.6, Math.PI / 2],
      ];
      for (const [bx, bz, ry] of benchSpots) {
        const inst = tpl.clone(true);
        inst.position.set(bx, 0.12, bz);
        inst.rotation.y = ry;
        campusGroup.add(inst);
      }
    });

    // Real Botanical Potted Plants flanking Glass Pavilion Entrances
    loadNormalizedGltf(`${ASSET_ROOT}/models/potted_plant_02/potted_plant_02.gltf`, 1.45, (tpl) => {
      const plantSpots: [number, number][] = [
        [-15.6, -2.4],
        [-7.2, -2.4],
        [-4.8, -4.1],
        [5.2, -4.1],
        [-5.6, 9.6],
      ];
      for (const [px, pz] of plantSpots) {
        const inst = tpl.clone(true);
        inst.position.set(px, 0.12, pz);
        campusGroup.add(inst);
      }
    });

    // Real Warehouse Logistics Cart near Warehouse Loading Bay
    loadNormalizedGltf(`${ASSET_ROOT}/models/industrial_storage_cart/industrial_storage_cart.gltf`, 1.25, (tpl) => {
      const inst = tpl.clone(true);
      inst.position.set(3.2, 0.12, 7.2);
      inst.rotation.y = 0.45;
      campusGroup.add(inst);
    });

    // Real 3D Laptops placed directly on Office Desks inside Outreach & Compliance Pavilions
    loadNormalizedGltf(`${ASSET_ROOT}/models/classic_laptop/classic_laptop.gltf`, 0.34, (tpl) => {
      const lapSpots: [number, number, number][] = [
        [-2.8, 1.31, -7.5],
        [0.2, 1.31, -7.5],
        [3.2, 1.31, -7.5],
        [-12.1, 1.29, 7.1],
        [-8.3, 1.29, 7.1],
      ];
      for (const [lx, ly, lz] of lapSpots) {
        const inst = tpl.clone(true);
        inst.position.set(lx, ly, lz);
        campusGroup.add(inst);
      }
    });

    // --- 7. REALISTIC ARTICULATED 3D SEMI-TRUCKS DRIVING ON ASPHALT ---
    const buildSemiTruck = (cabColor: number) => {
      const tg = new THREE.Group();
      const trailer = new THREE.Mesh(
        new THREE.BoxGeometry(3.8, 1.45, 1.25),
        new THREE.MeshStandardMaterial({ color: 0xf4f4f5, roughness: 0.42, metalness: 0.18 }),
      );
      trailer.position.set(-0.7, 1.08, 0);
      trailer.castShadow = true;
      tg.add(trailer);
      const cab = new THREE.Mesh(
        new THREE.BoxGeometry(1.15, 1.22, 1.18),
        new THREE.MeshStandardMaterial({ color: cabColor, roughness: 0.3, metalness: 0.42 }),
      );
      cab.position.set(1.85, 0.94, 0);
      cab.castShadow = true;
      tg.add(cab);
      const windshield = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.5, 1.04), matDarkAlu);
      windshield.position.set(2.42, 1.15, 0);
      tg.add(windshield);
      const wheelGeo = new THREE.CylinderGeometry(0.28, 0.28, 1.34, 14);
      wheelGeo.rotateX(Math.PI / 2);
      for (const wx of [-2.1, -1.35, 0.75, 1.95]) {
        const w = new THREE.Mesh(wheelGeo, matRubber);
        w.position.set(wx, 0.28, 0);
        tg.add(w);
      }
      campusGroup.add(tg);
      return tg;
    };

    const truckEast = buildSemiTruck(0x1d4ed8);
    const truckWest = buildSemiTruck(0x334155);
    truckWest.rotation.y = Math.PI;

    // --- 8. SUBTLE ARCHITECTURAL 3D DATA ARCS ---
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
      const tubeMat = new THREE.MeshStandardMaterial({
        color,
        emissive: color,
        emissiveIntensity: 0.65,
        transparent: true,
        opacity: 0.36,
      });
      campusGroup.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 36, 0.048, 8, false), tubeMat));
      const orbs: THREE.Mesh[] = [];
      const orbGeo = new THREE.SphereGeometry(0.2, 14, 14);
      const orbMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: color, emissiveIntensity: 2.2 });
      for (let i = 0; i < 3; i += 1) {
        const orb = new THREE.Mesh(orbGeo, orbMat);
        campusGroup.add(orb);
        orbs.push(orb);
      }
      return { curve, orbs, tubeMat, speed, id };
    };

    const arcs: DataArc[] = [
      createDataArc('pull', [-11.5, 4.1, -5.8], [-5.6, 8.2, -7.2], [0.2, 4.6, -7.8], 0x0ea5e9, 0.24),
      createDataArc('review', [0.2, 4.6, -7.8], [-5.2, 7.6, -0.5], [-10.2, 3.8, 6.8], 0xf59e0b, 0.2),
      createDataArc('send', [0.2, 4.6, -7.8], [11.5, 11.2, -5.2], [22.0, 4.2, -2.0], 0x10b981, 0.26),
    ];

    // Load initial HDRI sky
    applyHdri(liveRef.current.lighting);

    // Raycaster clicks
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let downPt = { x: 0, y: 0 };

    const onDown = (ev: PointerEvent) => {
      downPt = { x: ev.clientX, y: ev.clientY };
    };
    const onUp = (ev: PointerEvent) => {
      if (Math.hypot(ev.clientX - downPt.x, ev.clientY - downPt.y) > 6) return;
      const r = renderer.domElement.getBoundingClientRect();
      pointer.x = ((ev.clientX - r.left) / r.width) * 2 - 1;
      pointer.y = -((ev.clientY - r.top) / r.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hitZone = raycaster.intersectObjects(clickableMeshes, false)[0]?.object.userData.zoneId as
        | Exclude<CampusZoneId, 'overview'>
        | undefined;
      if (hitZone) flyToZone(hitZone, hitZone === 'compliance');
    };
    const onMove = (ev: PointerEvent) => {
      const r = renderer.domElement.getBoundingClientRect();
      pointer.x = ((ev.clientX - r.left) / r.width) * 2 - 1;
      pointer.y = -((ev.clientY - r.top) / r.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      renderer.domElement.style.cursor = raycaster.intersectObjects(clickableMeshes, false).length > 0 ? 'pointer' : 'grab';
    };

    renderer.domElement.addEventListener('pointerdown', onDown);
    renderer.domElement.addEventListener('pointerup', onUp);
    renderer.domElement.addEventListener('pointermove', onMove);

    const ro = new ResizeObserver(() => {
      const w = container.clientWidth;
      const h = container.clientHeight;
      if (w > 0 && h > 0) {
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
        composer.setSize(w, h);
      }
    });
    ro.observe(container);

    // --- 60FPS RENDER LOOP ---
    let rafId = 0;
    let lastTs = performance.now();
    const tmpVec = new THREE.Vector3();
    let appliedPreset: LightingPreset = liveRef.current.lighting;

    const animate = (now: number) => {
      const dt = Math.min(0.05, (now - lastTs) / 1000);
      lastTs = now;
      const t = now / 1000;
      const st = liveRef.current;

      if (appliedPreset !== st.lighting) {
        appliedPreset = st.lighting;
        const cfg = LIGHTING_CONFIGS[appliedPreset];
        scene.fog = new THREE.FogExp2(cfg.fogColor, cfg.fogDensity);
        sunLight.color.setHex(cfg.sunColor);
        sunLight.intensity = cfg.sunIntensity;
        sunLight.position.set(...cfg.sunPos);
        hemiLight.color.setHex(cfg.hemiSky);
        hemiLight.groundColor.setHex(cfg.hemiGround);
        hemiLight.intensity = cfg.hemiIntensity;
        renderer.toneMappingExposure = cfg.exposure;
        bloomPass.strength = cfg.bloomStrength;
        water.material.uniforms.sunDirection.value.copy(sunLight.position).normalize();
        water.material.uniforms.sunColor.value.setHex(cfg.waterSunColor);
        water.material.uniforms.waterColor.value.setHex(cfg.waterColor);
        for (const il of interiorLights) il.intensity = cfg.interiorGlow;
        for (const ll of lampLights) ll.intensity = cfg.lampIntensity;
        applyHdri(appliedPreset);
      }

      if (st.isFlying) {
        camera.position.lerp(st.cameraGoalPos, 1 - Math.exp(-5.2 * dt));
        controls.target.lerp(st.cameraGoalTarget, 1 - Math.exp(-5.2 * dt));
        if (camera.position.distanceTo(st.cameraGoalPos) < 0.08 && controls.target.distanceTo(st.cameraGoalTarget) < 0.08) {
          st.isFlying = false;
        }
      }
      controls.update();

      // Real planar mirror-reflection water motion
      water.material.uniforms.time.value += dt * 0.45;

      // Living scene motion
      discoveryGlobe.rotation.y = t * 0.45;
      if (st.totalNeedsAttention > 0) {
        compliance.statusMat.color.setHex(0xe11d48);
        compliance.statusMat.emissive.setHex(0xe11d48);
        compliance.statusMat.emissiveIntensity = 0.8 + (Math.sin(t * 4.5) + 1) * 0.6;
      } else {
        compliance.statusMat.color.setHex(0x10b981);
        compliance.statusMat.emissive.setHex(0x10b981);
        compliance.statusMat.emissiveIntensity = 0.65;
      }

      shipGroup.position.y = -0.35 + Math.sin(t * 1.05) * 0.13;
      shipGroup.rotation.z = Math.sin(t * 0.8) * 0.016;
      craneTrolley.position.x = 6.2 + Math.sin(t * 0.55) * 3.1;

      for (let i = 0; i < palmCrowns.length; i += 1) {
        palmCrowns[i].rotation.z = Math.sin(t * 1.15 + i) * 0.03;
      }

      const eastX = -32 + ((t * 3.1) % 44);
      truckEast.position.set(eastX, 0.16, 2.15);
      const westX = 11 - ((t * 2.5 + 14) % 44);
      truckWest.position.set(westX, 0.16, -0.35);

      const speedMult = st.enabled ? 1.35 : 0.65;
      for (const arc of arcs) {
        const activeArc =
          arc.id === 'pull'
            ? st.autoPull
            : arc.id === 'review'
              ? st.totalNeedsAttention > 0
              : st.enabled || st.sentToday > 0 || st.replied7d > 0;
        arc.tubeMat.opacity = activeArc ? 0.5 : 0.14;
        arc.orbs.forEach((orb, idx) => {
          orb.visible = activeArc;
          if (!activeArc) return;
          const u = (t * arc.speed * speedMult + idx / arc.orbs.length) % 1;
          arc.curve.getPointAt(u, orb.position);
        });
      }

      composer.render();

      // Update 3D projected labels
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
        const visible = tmpVec.z < 1 && tmpVec.x > -1.04 && tmpVec.x < 1.04 && tmpVec.y > -1.04 && tmpVec.y < 1.04;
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
      disposed = true;
      window.cancelAnimationFrame(rafId);
      ro.disconnect();
      renderer.domElement.removeEventListener('pointerdown', onDown);
      renderer.domElement.removeEventListener('pointerup', onUp);
      renderer.domElement.removeEventListener('pointermove', onMove);
      controls.dispose();
      pmremGenerator.dispose();
      Object.values(hdriCache).forEach((entry) => {
        entry?.env.dispose();
        entry?.bg.dispose();
      });
      loadedTextures.forEach((t) => t.dispose());
      composer.dispose();
      renderer.dispose();
    };
  }, [flyToZone]);

  const isDarkUi = lighting === 'twilight';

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
      aria-label="自动开发 3D 实景海港园区"
      className={`relative overflow-hidden border transition-colors duration-300 ${
        isDarkUi
          ? 'border-slate-800 bg-[#0d1526] text-slate-100'
          : 'border-[#e6ddd0] bg-[#f7f2e9] text-zinc-900 shadow-[0_14px_40px_-24px_rgba(120,98,68,0.22)]'
      } ${expanded ? 'fixed inset-3 z-50 flex flex-col rounded-2xl' : 'rounded-2xl'}`}
    >
      <input ref={fileInputRef} type="file" accept=".glb,.gltf" className="hidden" onChange={handleLoadGlbFile} />

      {/* ==================== 1. UNIFIED PROFESSIONAL COMMAND BAR ==================== */}
      <div
        className={`relative z-20 flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2.5 backdrop-blur-md ${
          isDarkUi ? 'border-white/10 bg-[#0d1526]/90' : 'border-[#e6ddd0] bg-white/88'
        }`}
      >
        <div className="flex min-w-0 flex-wrap items-center gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-sky-600 to-indigo-600 text-white shadow-xs">
            <Box className="h-4 w-4" />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className={`text-sm font-bold tracking-tight ${isDarkUi ? 'text-white' : 'text-zinc-900'}`}>
              自动开发 · 3D 园区沙盘
            </h1>
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10.5px] font-semibold ${
                enabled
                  ? isDarkUi
                    ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-300'
                    : 'border-emerald-300 bg-emerald-50 text-emerald-700'
                  : isDarkUi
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
                  ? isDarkUi
                    ? 'border-sky-400/30 bg-sky-500/10 text-sky-200'
                    : 'border-sky-200 bg-sky-50 text-sky-700'
                  : isDarkUi
                    ? 'border-rose-400/35 bg-rose-500/15 text-rose-200'
                    : 'border-rose-200 bg-rose-50 text-rose-700'
              }`}
            >
              <MailCheck className="h-3 w-3" />
              <span className="max-w-[150px] truncate">{mailboxEmail || '未配置发件邮箱'}</span>
            </span>
            {mailboxWarmupText ? (
              <span className={`hidden rounded-full border px-2 py-0.5 text-[10px] xl:inline-flex ${isDarkUi ? 'border-slate-700 bg-slate-800 text-slate-300' : 'border-stone-200 bg-stone-100 text-stone-600'}`}>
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
                ? isDarkUi
                  ? 'border-sky-400/40 bg-sky-500/15 text-sky-200'
                  : 'border-sky-200 bg-sky-50 text-sky-800 hover:bg-sky-100'
                : isDarkUi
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
              isDarkUi ? 'border-slate-700 bg-slate-800 text-slate-200' : 'border-stone-200 bg-white text-zinc-700 hover:bg-stone-50'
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
                isDarkUi
                  ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-200'
                  : 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
              }`}
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              一键放行 ({pausedCount})
            </button>
          ) : null}

          <button
            type="button"
            onClick={() => setLighting((cur) => (cur === 'golden' ? 'daylight' : cur === 'daylight' ? 'twilight' : 'golden'))}
            title="切换实拍 HDRI 天空光照（日落海港 / 晴空白天 / 外滩夜景）"
            className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1.5 text-[11px] font-medium transition-colors ${
              isDarkUi ? 'border-slate-700 bg-slate-800 text-amber-200' : 'border-stone-200 bg-white text-zinc-700 hover:bg-stone-50'
            }`}
          >
            {lighting === 'daylight' ? <Sun className="h-3.5 w-3.5 text-amber-500" /> : lighting === 'golden' ? <Sunset className="h-3.5 w-3.5 text-orange-500" /> : <Moon className="h-3.5 w-3.5 text-sky-300" />}
            <span className="hidden lg:inline">{lighting === 'daylight' ? '晴空' : lighting === 'golden' ? '日落' : '夜景'}</span>
          </button>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            title="导入本地 Blender 导出的 .glb/.gltf 写实模型"
            className={`hidden items-center gap-1 rounded-lg border px-2 py-1.5 text-[11px] font-medium transition-colors xl:inline-flex ${
              isDarkUi ? 'border-slate-700 bg-slate-800 text-slate-200' : 'border-stone-200 bg-white text-zinc-600 hover:bg-stone-50 hover:text-zinc-900'
            }`}
          >
            <FolderUp className="h-3.5 w-3.5" />
            导入 GLB
          </button>

          <button
            type="button"
            onClick={onOpenSettings}
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11.5px] font-medium transition-colors ${
              isDarkUi ? 'border-slate-700 bg-slate-800 text-slate-200' : 'border-stone-200 bg-white text-zinc-700 hover:bg-stone-50'
            }`}
          >
            <Settings2 className="h-3.5 w-3.5" />
            发送设置
          </button>

          {viewSwitcher}

          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            title={expanded ? '退出全屏' : '全屏查看'}
            className={`inline-flex h-8 w-8 items-center justify-center rounded-lg border transition-colors ${
              isDarkUi ? 'border-slate-700 bg-slate-800 text-slate-300 hover:text-white' : 'border-stone-200 bg-white text-zinc-500 hover:text-zinc-900'
            }`}
          >
            {expanded ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
          </button>

          <button
            type="button"
            onClick={onRefresh}
            title="刷新实时数据"
            className={`inline-flex h-8 w-8 items-center justify-center rounded-lg border transition-colors ${
              isDarkUi ? 'border-slate-700 bg-slate-800 text-slate-300 hover:text-white' : 'border-stone-200 bg-white text-zinc-500 hover:text-zinc-900'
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

      {/* ==================== 2. REAL PHOTOREALISTIC HDRI + WATER + PBR 3D VIEWPORT ==================== */}
      <div className={`relative w-full overflow-hidden ${expanded ? 'flex-1' : 'h-[480px] sm:h-[520px] lg:h-[560px]'}`}>
        {webglError ? (
          <div className="flex h-full items-center justify-center p-6 text-sm text-muted-foreground">{webglError}</div>
        ) : (
          <div ref={mountRef} className="h-full w-full" />
        )}

        {!assetsReady && !webglError ? (
          <div className="pointer-events-none absolute inset-x-0 top-14 z-10 flex justify-center">
            <span className="rounded-full bg-black/55 px-3 py-1 text-[11px] text-white backdrop-blur-md">
              正在加载实拍 HDRI 天空球与 PBR 材质…
            </span>
          </div>
        ) : null}

        {/* 3D Projected Crisp Floating Building Pins */}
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
                isSelected
                  ? 'border-zinc-900 bg-white/95 text-zinc-950'
                  : 'border-white/30 bg-slate-950/68 text-white hover:border-white/70'
              }`}
            >
              <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: info.alert ? '#f43f5e' : anchor.accent }} />
              <span className="whitespace-nowrap text-[11.5px] font-semibold">{anchor.title}</span>
              <span
                className={`whitespace-nowrap rounded-md px-1.5 py-0.5 font-mono text-[10px] font-bold tabular-nums ${
                  info.alert
                    ? 'bg-rose-500 text-white'
                    : isSelected
                      ? 'bg-stone-100 text-zinc-800'
                      : 'bg-white/15 text-slate-100'
                }`}
              >
                {info.badge}
              </span>
            </button>
          );
        })}

        {/* Top-Left Camera Preset Pills */}
        <div className="absolute left-3.5 top-3.5 z-20 flex flex-wrap items-center gap-1.5">
          {(
            [
              ['overview', '海港全景'],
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
                  ? 'border-white bg-white text-zinc-950 shadow-sm'
                  : 'border-white/25 bg-slate-950/55 text-white hover:bg-slate-950/75'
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
              还原内置园区（{customModelName}）
            </button>
          ) : null}
        </div>

        {/* Top-Right Compact Telemetry Pill */}
        <div className="pointer-events-none absolute right-3.5 top-3.5 z-10 hidden rounded-xl border border-white/25 bg-slate-950/60 px-3 py-2 text-right text-white backdrop-blur-md sm:block">
          <p className="text-[10px] text-slate-300">今日发送配额</p>
          <p className="font-mono text-lg font-bold leading-tight tabular-nums">
            {sentToday}
            <span className="text-xs font-normal text-slate-300"> / {dailyLimit}</span>
          </p>
          <p className="mt-0.5 text-[10px] tabular-nums text-slate-300">
            可领 {poolReadyCount} · 待审 {totalNeedsAttention} · 回信 {replied7d}
          </p>
        </div>

        {/* Bottom-Left Selected Zone Inspector */}
        {selectedZone !== 'overview' ? (
          <div className="absolute bottom-3.5 left-3.5 z-20 max-w-sm rounded-xl border border-white/25 bg-slate-950/78 p-3 text-white shadow-xl backdrop-blur-md">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-bold">{ZONE_ANCHORS.find((a) => a.id === selectedZone)?.title}</p>
              <span className="font-mono text-[10px] text-slate-300">
                {ZONE_ANCHORS.find((a) => a.id === selectedZone)?.enTitle}
              </span>
            </div>
            <p className="mt-1 text-[11px] leading-5 text-slate-200">{zoneCards[selectedZone].summary}</p>
            <div className="mt-2.5 flex items-center gap-2">
              <button
                type="button"
                onClick={zoneCards[selectedZone].onAction}
                className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold text-white transition-colors ${
                  zoneCards[selectedZone].alert ? 'bg-rose-600 hover:bg-rose-700' : 'bg-sky-600 hover:bg-sky-500'
                }`}
              >
                {zoneCards[selectedZone].actionLabel}
              </button>
              <button
                type="button"
                onClick={() => flyToZone('overview')}
                className="rounded-lg border border-white/25 px-2 py-1 text-[11px] text-slate-200 hover:text-white"
              >
                返回海港全景
              </button>
            </div>
          </div>
        ) : null}

        {/* Bottom-Right Orbit Guide */}
        <div className="pointer-events-none absolute bottom-3.5 right-3.5 z-10 inline-flex items-center gap-1.5 rounded-lg border border-white/20 bg-slate-950/58 px-2.5 py-1 text-[10.5px] text-slate-100 backdrop-blur-md">
          <Compass className="h-3.5 w-3.5" />
          左键旋转 · 滚轮缩放 · 实拍 HDRI 天空与实时镜面海浪
        </div>
      </div>

      {/* ==================== 3. COMPACT LIVE TELEMETRY FOOTER ==================== */}
      <div
        className={`flex flex-wrap items-center justify-between gap-2 border-t px-4 py-2 text-[11px] ${
          isDarkUi ? 'border-white/10 bg-[#09101d] text-slate-300' : 'border-[#e6ddd0] bg-white/85 text-zinc-600'
        }`}
      >
        <div className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden">
          <Activity className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
          <span className="truncate">
            {signals[0]
              ? signals[0].message
              : telemetry?.currentActivity.summary || '实拍 HDRI 光照 + 真实镜面海面反射 + Poly Haven 写实 PBR 材质与 glTF 道具'}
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
