import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type ReactNode } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RGBELoader } from 'three/examples/jsm/loaders/RGBELoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { Water } from 'three/examples/jsm/objects/Water.js';
import {
  Building2,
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
  Zap,
} from 'lucide-react';
import { Button } from '../ui/button';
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
type CampusZoneId = 'overview' | 'discovery' | 'outreach' | 'compliance' | 'logistics';

interface ZoneMeta {
  id: CampusZoneId;
  name: string;
  enName: string;
  anchor: [number, number, number];
  camPos: [number, number, number];
  camTarget: [number, number, number];
  accent: string;
  queueFilter: 'all' | 'action_needed' | 'paused';
}

const CAMPUS_ZONES: ZoneMeta[] = [
  {
    id: 'overview',
    name: '园区全景',
    enName: 'Waterfront Trade Campus',
    anchor: [0, 3, 0],
    camPos: [-23.5, 9.8, 25.0],
    camTarget: [0.5, 3.8, -2.0],
    accent: '#38bdf8',
    queueFilter: 'all',
  },
  {
    id: 'discovery',
    name: '线索发现中心',
    enName: 'Lead Discovery House',
    anchor: [-11.0, 10.6, -8.5],
    camPos: [-19.5, 8.8, 7.5],
    camTarget: [-11.0, 4.2, -8.0],
    accent: '#38bdf8',
    queueFilter: 'all',
  },
  {
    id: 'outreach',
    name: 'AI 起草与发信总部',
    enName: 'AI Outreach Studio HQ',
    anchor: [4.5, 10.6, -9.0],
    camPos: [-4.5, 9.6, 8.8],
    camTarget: [4.5, 4.2, -8.5],
    accent: '#818cf8',
    queueFilter: 'all',
  },
  {
    id: 'compliance',
    name: '合规审核与放行',
    enName: 'Compliance & Approval Desk',
    anchor: [-12.5, 7.6, 5.5],
    camPos: [-2.0, 6.8, 17.5],
    camTarget: [-12.0, 3.0, 5.5],
    accent: '#f59e0b',
    queueFilter: 'paused',
  },
  {
    id: 'logistics',
    name: '港口履约与回信',
    enName: 'Port Logistics & Replies',
    anchor: [10.0, 7.2, 5.8],
    camPos: [-6.5, 8.4, 18.8],
    camTarget: [9.5, 3.0, 5.8],
    accent: '#34d399',
    queueFilter: 'action_needed',
  },
];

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
    exposure: number;
    envIntensity: number;
    bgIntensity: number;
    fogColor: number;
    fogDensity: number;
    waterColor: number;
    waterSunColor: number;
    windowEmissive: number;
    lampIntensity: number;
  }
> = {
  day: {
    label: '港口晴昼',
    hdri: '/assets/campus-glb/hdri/docklands_day.hdr',
    sunPos: [42, 34, 28],
    sunColor: 0xfff5e4,
    sunIntensity: 2.8,
    hemiSky: 0xdbeafe,
    hemiGround: 0x64748b,
    hemiIntensity: 0.65,
    exposure: 1.06,
    envIntensity: 1.05,
    bgIntensity: 1.0,
    fogColor: 0xcbd5e1,
    fogDensity: 0.0012,
    waterColor: 0x0b3b5b,
    waterSunColor: 0xfff3d6,
    windowEmissive: 0.08,
    lampIntensity: 0.0,
  },
  sunset: {
    label: '滨江黄昏',
    hdri: '/assets/campus-glb/hdri/riverside_sunset.hdr',
    sunPos: [-48, 12, -26],
    sunColor: 0xffa65c,
    sunIntensity: 2.35,
    hemiSky: 0xfdba74,
    hemiGround: 0x334155,
    hemiIntensity: 0.45,
    exposure: 1.02,
    envIntensity: 0.92,
    bgIntensity: 0.98,
    fogColor: 0x8b6b5c,
    fogDensity: 0.0014,
    waterColor: 0x102538,
    waterSunColor: 0xff9b52,
    windowEmissive: 0.65,
    lampIntensity: 14.0,
  },
  night: {
    label: '外滩夜景',
    hdri: '/assets/campus-glb/hdri/bund_night.hdr',
    sunPos: [-28, 22, 30],
    sunColor: 0x93c5fd,
    sunIntensity: 0.72,
    hemiSky: 0x1e3a5f,
    hemiGround: 0x0f172a,
    hemiIntensity: 0.35,
    exposure: 1.05,
    envIntensity: 0.68,
    bgIntensity: 0.9,
    fogColor: 0x0b1526,
    fogDensity: 0.0015,
    waterColor: 0x061423,
    waterSunColor: 0x93c5fd,
    windowEmissive: 1.15,
    lampIntensity: 26.0,
  },
};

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
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [timePreset, setTimePreset] = useState<TimePreset>('sunset');
  const [activeZone, setActiveZone] = useState<CampusZoneId>('overview');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [loadProgress, setLoadProgress] = useState<number>(0);
  const [loadStatus, setLoadStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [customModelName, setCustomModelName] = useState<string | null>(null);
  const [webglError, setWebglError] = useState<string | null>(null);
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

  // Imperative handles so React state updates NEVER tear down WebGL
  const liveRef = useRef({
    enabled,
    timePreset,
    activeZone,
    onSelectQueueFilter,
  });
  liveRef.current = {
    enabled,
    timePreset,
    activeZone,
    onSelectQueueFilter,
  };

  const applyTimePresetRef = useRef<((preset: TimePreset) => void) | null>(null);
  const flyToRef = useRef<((zone: CampusZoneId) => void) | null>(null);
  const loadCustomGlbRef = useRef<((url: string | null, label: string | null) => void) | null>(null);
  const customBlobUrlRef = useRef<string | null>(null);

  const handleSelectZone = useCallback((zoneId: CampusZoneId) => {
    setActiveZone(zoneId);
    flyToRef.current?.(zoneId);
  }, []);

  const handleTimeChange = useCallback((preset: TimePreset) => {
    liveRef.current.timePreset = preset;
    setTimePreset(preset);
    applyTimePresetRef.current?.(preset);
  }, []);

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

  // Initialize Three.js WebGL scene ONCE (empty dependency array = zero 5s black-flash!)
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
    renderer.toneMappingExposure = TIME_PRESETS.sunset.exposure;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    host.innerHTML = '';
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.backgroundBlurriness = 0.035;
    scene.backgroundIntensity = TIME_PRESETS.sunset.bgIntensity;
    scene.environmentIntensity = TIME_PRESETS.sunset.envIntensity;
    scene.fog = new THREE.FogExp2(TIME_PRESETS.sunset.fogColor, TIME_PRESETS.sunset.fogDensity);

    const camera = new THREE.PerspectiveCamera(40, initW / initH, 0.25, 650);
    const initialOverview = CAMPUS_ZONES[0];
    camera.position.set(...initialOverview.camPos);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.065;
    controls.target.set(...initialOverview.camTarget);
    controls.minDistance = 8.5;
    controls.maxDistance = 68;
    controls.maxPolarAngle = Math.PI * 0.465;
    controls.minPolarAngle = 0.18;

    // Camera flight interpolation state
    const flight = {
      active: false,
      targetPos: new THREE.Vector3(...initialOverview.camPos),
      targetLook: new THREE.Vector3(...initialOverview.camTarget),
    };
    const cancelFlight = () => {
      flight.active = false;
    };
    controls.addEventListener('start', cancelFlight);

    flyToRef.current = (zoneId: CampusZoneId) => {
      const z = CAMPUS_ZONES.find((item) => item.id === zoneId) || CAMPUS_ZONES[0];
      flight.targetPos.set(...z.camPos);
      flight.targetLook.set(...z.camTarget);
      flight.active = true;
    };

    // Lights
    const hemiLight = new THREE.HemisphereLight(
      TIME_PRESETS.sunset.hemiSky,
      TIME_PRESETS.sunset.hemiGround,
      TIME_PRESETS.sunset.hemiIntensity
    );
    scene.add(hemiLight);

    const sunLight = new THREE.DirectionalLight(
      TIME_PRESETS.sunset.sunColor,
      TIME_PRESETS.sunset.sunIntensity
    );
    sunLight.position.set(...TIME_PRESETS.sunset.sunPos);
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.width = 2048;
    sunLight.shadow.mapSize.height = 2048;
    sunLight.shadow.camera.near = 5;
    sunLight.shadow.camera.far = 140;
    sunLight.shadow.camera.left = -36;
    sunLight.shadow.camera.right = 36;
    sunLight.shadow.camera.top = 36;
    sunLight.shadow.camera.bottom = -36;
    sunLight.shadow.bias = -0.00045;
    sunLight.shadow.normalBias = 0.035;
    scene.add(sunLight);

    // Warm entrance & plaza practical point lights (bright at sunset/night, off at midday)
    const lampLights: THREE.PointLight[] = [];
    const lampPositions: [number, number, number][] = [
      [-11.0, 3.6, -3.2],
      [4.5, 3.6, -3.6],
      [-7.2, 3.4, 5.5],
      [4.2, 3.8, 5.8],
      [15.2, 3.6, 11.4],
    ];
    for (const [lx, ly, lz] of lampPositions) {
      const pt = new THREE.PointLight(0xffb463, TIME_PRESETS.sunset.lampIntensity, 16, 1.8);
      pt.position.set(lx, ly, lz);
      scene.add(pt);
      lampLights.push(pt);
    }

    // Textured Quay Waterfront Platform (Poly Haven PBR pavers + asphalt service lane + seawall)
    const texLoader = new THREE.TextureLoader();
    const loadTiled = (url: string, repX: number, repY: number, isColor: boolean) => {
      const t = texLoader.load(url);
      t.wrapS = THREE.RepeatWrapping;
      t.wrapT = THREE.RepeatWrapping;
      t.repeat.set(repX, repY);
      if (isColor) t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
      return t;
    };

    const quayGroup = new THREE.Group();
    scene.add(quayGroup);

    // Main stone-paved waterfront plaza (42m x 32m, top at y = 0)
    const paverMat = new THREE.MeshStandardMaterial({
      map: loadTiled('/assets/campus-glb/textures/pavers_diff.jpg', 12, 9, true),
      normalMap: loadTiled('/assets/campus-glb/textures/pavers_nor.jpg', 12, 9, false),
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughnessMap: loadTiled('/assets/campus-glb/textures/pavers_rough.jpg', 12, 9, false),
      roughness: 0.9,
      metalness: 0.04,
    });
    const quayDeck = new THREE.Mesh(new THREE.BoxGeometry(40, 2.6, 32), paverMat);
    quayDeck.position.set(-1.5, -1.3, 0.0);
    quayDeck.receiveShadow = true;
    quayGroup.add(quayDeck);

    // Asphalt logistics driveway running through the central plaza
    const asphaltMat = new THREE.MeshStandardMaterial({
      map: loadTiled('/assets/campus-glb/textures/asphalt_diff.jpg', 8, 2.5, true),
      normalMap: loadTiled('/assets/campus-glb/textures/asphalt_nor.jpg', 8, 2.5, false),
      normalScale: new THREE.Vector2(0.6, 0.6),
      roughnessMap: loadTiled('/assets/campus-glb/textures/asphalt_rough.jpg', 8, 2.5, false),
      roughness: 0.88,
      metalness: 0.05,
    });
    const roadMesh = new THREE.Mesh(new THREE.PlaneGeometry(36, 7.6), asphaltMat);
    roadMesh.rotation.x = -Math.PI / 2;
    roadMesh.position.set(-1.5, 0.015, 0.2);
    roadMesh.receiveShadow = true;
    quayGroup.add(roadMesh);

    // Subtle stone coping rim around the seawall
    const copingMat = new THREE.MeshStandardMaterial({
      color: 0x94a3b8,
      roughness: 0.82,
      metalness: 0.08,
    });
    const southCoping = new THREE.Mesh(new THREE.BoxGeometry(40.4, 0.32, 0.55), copingMat);
    southCoping.position.set(-1.5, -0.02, 16.0);
    southCoping.receiveShadow = true;
    southCoping.castShadow = true;
    quayGroup.add(southCoping);

    const eastCoping = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.32, 32.4), copingMat);
    eastCoping.position.set(18.5, -0.02, 0.0);
    eastCoping.receiveShadow = true;
    eastCoping.castShadow = true;
    quayGroup.add(eastCoping);

    // Real GLSL Physical Ocean Water seamlessly meeting the real photographed HDRI horizon
    const waterNormals = texLoader.load('/assets/campus-glb/textures/waternormals.jpg', (tex) => {
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
    });
    const water = new Water(new THREE.PlaneGeometry(680, 680), {
      textureWidth: 512,
      textureHeight: 512,
      waterNormals,
      sunDirection: new THREE.Vector3(...TIME_PRESETS.sunset.sunPos).normalize(),
      sunColor: TIME_PRESETS.sunset.waterSunColor,
      waterColor: TIME_PRESETS.sunset.waterColor,
      distortionScale: 1.85,
      fog: true,
    });
    water.rotation.x = -Math.PI / 2;
    water.position.y = -1.65;
    scene.add(water);

    // Subtle architectural data-flow curves linking the 4 buildings (only crisp thin luminous filaments)
    const arcSpecs: Array<{ from: [number, number, number]; to: [number, number, number]; color: number }> = [
      { from: [-11.0, 9.8, -8.5], to: [4.5, 9.8, -9.0], color: 0x38bdf8 },
      { from: [4.5, 9.8, -9.0], to: [-12.5, 6.8, 5.5], color: 0xf59e0b },
      { from: [4.5, 9.8, -9.0], to: [10.0, 6.5, 5.8], color: 0x34d399 },
    ];
    const pulsePackets: Array<{ curve: THREE.QuadraticBezierCurve3; mesh: THREE.Mesh; speed: number; offset: number }> = [];
    const arcsGroup = new THREE.Group();
    scene.add(arcsGroup);

    arcSpecs.forEach((spec, idx) => {
      const start = new THREE.Vector3(...spec.from);
      const end = new THREE.Vector3(...spec.to);
      const mid = start.clone().lerp(end, 0.5);
      mid.y += 4.2;
      const curve = new THREE.QuadraticBezierCurve3(start, mid, end);
      const pts = curve.getPoints(48);
      const geo = new THREE.BufferGeometry().setFromPoints(pts);
      const lineMat = new THREE.LineBasicMaterial({
        color: spec.color,
        transparent: true,
        opacity: 0.38,
      });
      arcsGroup.add(new THREE.Line(geo, lineMat));

      const pkt = new THREE.Mesh(
        new THREE.SphereGeometry(0.24, 14, 14),
        new THREE.MeshBasicMaterial({ color: spec.color })
      );
      arcsGroup.add(pkt);
      pulsePackets.push({ curve, mesh: pkt, speed: 0.14 + idx * 0.03, offset: idx * 0.33 });
    });

    // HDRI Environment loader with caching
    const pmrem = new THREE.PMREMGenerator(renderer);
    pmrem.compileEquirectangularShader();
    const rgbeLoader = new RGBELoader();
    const hdriCache = new Map<TimePreset, { env: THREE.Texture; bg: THREE.Texture }>();
    let disposed = false;

    const windowGlowMats: THREE.MeshStandardMaterial[] = [];

    const applyLightingPreset = (preset: TimePreset) => {
      const cfg = TIME_PRESETS[preset];
      renderer.toneMappingExposure = cfg.exposure;
      scene.environmentIntensity = cfg.envIntensity;
      scene.backgroundIntensity = cfg.bgIntensity;
      if (scene.fog instanceof THREE.FogExp2) {
        scene.fog.color.setHex(cfg.fogColor);
        scene.fog.density = cfg.fogDensity;
      }
      sunLight.position.set(...cfg.sunPos);
      sunLight.color.setHex(cfg.sunColor);
      sunLight.intensity = cfg.sunIntensity;
      hemiLight.color.setHex(cfg.hemiSky);
      hemiLight.groundColor.setHex(cfg.hemiGround);
      hemiLight.intensity = cfg.hemiIntensity;
      lampLights.forEach((pt) => {
        pt.intensity = cfg.lampIntensity;
      });
      windowGlowMats.forEach((m) => {
        m.emissiveIntensity = cfg.windowEmissive;
      });
      const wUniforms = water.material.uniforms;
      if (wUniforms.sunDirection) {
        wUniforms.sunDirection.value.set(...cfg.sunPos).normalize();
      }
      if (wUniforms.sunColor) wUniforms.sunColor.value.setHex(cfg.waterSunColor);
      if (wUniforms.waterColor) wUniforms.waterColor.value.setHex(cfg.waterColor);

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
          // Keep current fallback background if HDRI temporarily unavailable
        }
      );
    };
    applyTimePresetRef.current = applyLightingPreset;
    applyLightingPreset('sunset');

    // Load Master Photorealistic Architectural GLB (or user custom .glb)
    const gltfLoader = new GLTFLoader();
    let activeModelGroup: THREE.Object3D | null = null;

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

    const loadCampusModel = (customUrl: string | null, customLabel: string | null) => {
      const targetUrl = customUrl || '/assets/campus-glb/trade-campus-master.glb';
      setLoadStatus('loading');
      setLoadProgress(5);

      gltfLoader.load(
        targetUrl,
        (gltf) => {
          if (disposed) {
            disposeObject(gltf.scene);
            return;
          }
          if (activeModelGroup) {
            scene.remove(activeModelGroup);
            disposeObject(activeModelGroup);
            activeModelGroup = null;
          }
          windowGlowMats.length = 0;

          const root = gltf.scene;
          const presetCfg = TIME_PRESETS[liveRef.current.timePreset];

          root.traverse((obj) => {
            if ((obj as THREE.Mesh).isMesh) {
              const mesh = obj as THREE.Mesh;
              mesh.castShadow = true;
              mesh.receiveShadow = true;
              const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
              mats.forEach((mat) => {
                if (!mat) return;
                if (mat.name === 'CampusWindowGlow' && mat instanceof THREE.MeshStandardMaterial) {
                  mat.emissiveIntensity = presetCfg.windowEmissive;
                  windowGlowMats.push(mat);
                }
              });
            }
          });

          if (customUrl) {
            // Normalize any user-uploaded Blender/Sketchfab GLB onto the waterfront quay
            const box = new THREE.Box3().setFromObject(root);
            const size = new THREE.Vector3();
            const center = new THREE.Vector3();
            box.getSize(size);
            box.getCenter(center);
            const maxHoriz = Math.max(size.x, size.z, 0.01);
            const targetSpan = 28;
            const scaleFactor = maxHoriz > 0 ? targetSpan / maxHoriz : 1;
            root.scale.setScalar(scaleFactor);
            root.position.set(
              -center.x * scaleFactor - 1.5,
              -box.min.y * scaleFactor,
              -center.z * scaleFactor
            );
            setCustomModelName(customLabel);
          } else {
            setCustomModelName(null);
          }

          activeModelGroup = root;
          scene.add(root);
          setLoadProgress(100);
          setLoadStatus('ready');
        },
        (evt) => {
          if (disposed) return;
          if (evt.total > 0) {
            setLoadProgress(Math.min(98, Math.round((evt.loaded / evt.total) * 100)));
          }
        },
        () => {
          if (disposed) return;
          setLoadStatus('error');
        }
      );
    };

    loadCustomGlbRef.current = loadCampusModel;
    loadCampusModel(null, null);

    // Resize observer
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

    // Animation loop
    let rafId = 0;
    const clock = new THREE.Clock();
    const projVec = new THREE.Vector3();
    let lastPinUpdate = 0;

    const animate = () => {
      rafId = requestAnimationFrame(animate);
      const delta = Math.min(clock.getDelta(), 0.05);
      const elapsed = clock.getElapsedTime();

      if (water.material.uniforms.time) {
        water.material.uniforms.time.value += delta * 0.42;
      }

      // Smooth camera fly-to
      if (flight.active) {
        camera.position.lerp(flight.targetPos, Math.min(1, delta * 3.8));
        controls.target.lerp(flight.targetLook, Math.min(1, delta * 4.2));
        if (
          camera.position.distanceTo(flight.targetPos) < 0.08 &&
          controls.target.distanceTo(flight.targetLook) < 0.08
        ) {
          flight.active = false;
        }
      }

      controls.update();

      // Animate subtle workflow data packets between buildings
      const flowSpeedMult = liveRef.current.enabled ? 1.0 : 0.25;
      pulsePackets.forEach((p) => {
        const t = (elapsed * p.speed * flowSpeedMult + p.offset) % 1;
        p.curve.getPoint(t, p.mesh.position);
      });

      renderer.render(scene, camera);

      // Update projected HTML building pins at ~20fps to keep React lightweight
      if (elapsed - lastPinUpdate > 0.05) {
        lastPinUpdate = elapsed;
        const w = renderer.domElement.clientWidth;
        const h = renderer.domElement.clientHeight;
        const next: Record<string, { x: number; y: number; visible: boolean }> = {};
        for (const z of CAMPUS_ZONES) {
          if (z.id === 'overview') continue;
          projVec.set(...z.anchor).project(camera);
          const visible = projVec.z >= -1 && projVec.z <= 1;
          next[z.id] = {
            x: (projVec.x * 0.5 + 0.5) * w,
            y: (-projVec.y * 0.5 + 0.5) * h,
            visible,
          };
        }
        setPinCoords(next);
      }
    };
    animate();

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      ro.disconnect();
      controls.removeEventListener('start', cancelFlight);
      controls.dispose();
      if (activeModelGroup) disposeObject(activeModelGroup);
      hdriCache.forEach(({ env, bg }) => {
        env.dispose();
        bg.dispose();
      });
      pmrem.dispose();
      renderer.dispose();
      if (customBlobUrlRef.current) {
        URL.revokeObjectURL(customBlobUrlRef.current);
        customBlobUrlRef.current = null;
      }
    };
  }, []);

  const currentZone = useMemo(
    () => CAMPUS_ZONES.find((z) => z.id === activeZone) || CAMPUS_ZONES[0],
    [activeZone]
  );

  const pinBadgeText = (id: CampusZoneId): string => {
    if (id === 'discovery') return `可领 ${eligibleProspectCount}`;
    if (id === 'outreach') return `队列 ${activeInQueue} · 今日 ${sentToday}/${dailyLimit}`;
    if (id === 'compliance') return `待审 ${pendingApprovals}`;
    if (id === 'logistics') return `7天回信 ${replies7d}`;
    return '';
  };

  return (
    <div
      ref={stageCardRef}
      className="relative overflow-hidden rounded-2xl border border-slate-200/80 bg-slate-950 shadow-sm dark:border-slate-800"
    >
      {/* Unified Executive Top Control Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-slate-950/95 px-4 py-2.5 text-slate-100 backdrop-blur-md">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-2">
            <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-sky-500/15 text-sky-400 ring-1 ring-sky-400/25">
              <Building2 className="h-4 w-4" />
            </span>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-sm font-semibold tracking-tight text-white">
                  自动开发 · 3D 写实园区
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
                  {enabled ? '运行中' : '已暂停'}
                </span>
                {!senderReady && (
                  <span className="rounded-full bg-rose-500/15 px-2 py-0.5 text-[11px] text-rose-300 ring-1 ring-rose-400/30">
                    未配置发件邮箱
                  </span>
                )}
              </div>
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
            onClick={onPullProspects}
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
              onClick={onForceResumePaused}
              className="h-7 rounded-lg border border-emerald-400/35 bg-emerald-500/15 px-2.5 text-xs text-emerald-200 hover:bg-emerald-500/25"
            >
              <ShieldCheck className="mr-1 h-3.5 w-3.5" />
              一键放行 ({pendingApprovals})
            </Button>
          )}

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
            title="导入本地 Blender / Sketchfab .glb 精模热替换场景"
            className="h-7 rounded-lg border border-white/10 bg-white/5 px-2.5 text-xs text-slate-200 hover:bg-white/10"
          >
            <Upload className="mr-1 h-3.5 w-3.5" />
            导入 GLB
          </Button>

          {customModelName && (
            <Button
              size="sm"
              variant="ghost"
              onClick={handleRestoreDefault}
              className="h-7 rounded-lg border border-amber-400/35 bg-amber-500/15 px-2 text-xs text-amber-200 hover:bg-amber-500/25"
            >
              <RotateCcw className="mr-1 h-3 w-3" />
              恢复园区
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

      {/* 3D WebGL Viewport */}
      <div
        className="relative w-full select-none overflow-hidden bg-slate-950"
        style={{ height: isFullscreen ? 'calc(100vh - 52px)' : '500px' }}
      >
        <div ref={canvasHostRef} className="h-full w-full" />

        {/* Top-Left Architectural Camera & Time Controls */}
        <div className="pointer-events-none absolute left-3 top-3 flex flex-col gap-2">
          <div className="pointer-events-auto flex flex-wrap items-center gap-1 rounded-xl border border-white/15 bg-slate-950/70 p-1 backdrop-blur-md">
            {CAMPUS_ZONES.map((z) => {
              const active = activeZone === z.id;
              return (
                <button
                  key={z.id}
                  type="button"
                  onClick={() => handleSelectZone(z.id)}
                  className={`rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                    active
                      ? 'bg-white text-slate-950 shadow-sm'
                      : 'text-slate-200 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  {z.name}
                </button>
              );
            })}
          </div>

          <div className="pointer-events-auto inline-flex w-fit items-center gap-1 rounded-xl border border-white/15 bg-slate-950/70 p-1 backdrop-blur-md">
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
              港口晴昼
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
              滨江黄昏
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
              外滩夜景
            </button>
          </div>
        </div>

        {/* Top-Right Compact Telemetry HUD */}
        <div className="pointer-events-none absolute right-3 top-3 rounded-xl border border-white/15 bg-slate-950/70 px-3.5 py-2.5 text-right text-slate-100 backdrop-blur-md">
          <div className="text-[11px] text-slate-400">今日发送配额</div>
          <div className="mt-0.5 text-lg font-semibold tabular-nums text-white">
            {sentToday} <span className="text-xs font-normal text-slate-400">/ {dailyLimit}</span>
          </div>
          <div className="mt-1 flex items-center justify-end gap-2 text-[11px] text-slate-300">
            <span>可领 {eligibleProspectCount}</span>
            <span>·</span>
            <span>待审 {pendingApprovals}</span>
            <span>·</span>
            <span>回信 {replies7d}</span>
          </div>
          {customModelName && (
            <div className="mt-1 truncate text-[10px] text-amber-300" style={{ maxWidth: '180px' }}>
              当前精模：{customModelName}
            </div>
          )}
        </div>

        {/* Projected 3D Architectural Pins */}
        {loadStatus === 'ready' && !customModelName && (
          <div className="pointer-events-none absolute inset-0 overflow-hidden">
            {CAMPUS_ZONES.filter((z) => z.id !== 'overview').map((z) => {
              const p = pinCoords[z.id];
              if (!p || !p.visible) return null;
              const isSelected = activeZone === z.id;
              return (
                <button
                  key={z.id}
                  type="button"
                  onClick={() => handleSelectZone(z.id)}
                  style={{
                    transform: `translate(-50%, -100%) translate3d(${p.x}px, ${p.y}px, 0)`,
                  }}
                  className={`pointer-events-auto absolute left-0 top-0 flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium shadow-lg backdrop-blur-md transition ${
                    isSelected
                      ? 'border-white/70 bg-white text-slate-950'
                      : 'border-white/20 bg-slate-950/75 text-white hover:border-white/45 hover:bg-slate-900/90'
                  }`}
                >
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{ backgroundColor: z.accent }}
                  />
                  <span>{z.name}</span>
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
                      isSelected
                        ? 'bg-slate-900/10 text-slate-800'
                        : 'bg-white/10 text-slate-200'
                    }`}
                  >
                    {pinBadgeText(z.id)}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {/* Bottom-Left Contextual Zone Action Card */}
        {activeZone !== 'overview' && (
          <div className="pointer-events-auto absolute bottom-3 left-3 w-72 rounded-xl border border-white/15 bg-slate-950/80 p-3 text-slate-100 shadow-xl backdrop-blur-md">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="text-xs font-semibold text-white">{currentZone.name}</div>
                <div className="text-[10px] text-slate-400">{currentZone.enName}</div>
              </div>
              <span
                className="h-2.5 w-2.5 rounded-full"
                style={{ backgroundColor: currentZone.accent }}
              />
            </div>
            <div className="mt-2 text-[11px] text-slate-300">
              {activeZone === 'discovery' &&
                `当前待领潜客 ${eligibleProspectCount} 位，系统按项目与评分自动筛选并入队。`}
              {activeZone === 'outreach' &&
                `队列活跃 ${activeInQueue} 位 · 排队起草 ${draftsPending} 封 · 今日已发 ${sentToday}/${dailyLimit}。`}
              {activeZone === 'compliance' &&
                (pendingApprovals > 0
                  ? `当前有 ${pendingApprovals} 封开发信等待复核放行，可直接筛选或一键放行。`
                  : '当前全部开发信均已通过合规红线检查，无积压待审草稿。')}
              {activeZone === 'logistics' &&
                `近 7 天累计收到买方回信 ${replies7d} 封，点击可筛选需要跟进的活跃客户。`}
            </div>
            <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
              <Button
                size="sm"
                onClick={() => onSelectQueueFilter?.(currentZone.queueFilter)}
                className="h-7 rounded-lg bg-sky-600 px-2.5 text-[11px] text-white hover:bg-sky-500"
              >
                筛选对应队列
              </Button>
              {activeZone === 'compliance' && pendingApprovals > 0 && (
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={loading}
                  onClick={onForceResumePaused}
                  className="h-7 rounded-lg border border-emerald-400/35 bg-emerald-500/15 px-2 text-[11px] text-emerald-200 hover:bg-emerald-500/25"
                >
                  一键放行 ({pendingApprovals})
                </Button>
              )}
              <Button
                size="sm"
                variant="ghost"
                onClick={() => handleSelectZone('overview')}
                className="h-7 rounded-lg border border-white/15 bg-white/5 px-2 text-[11px] text-slate-300 hover:bg-white/10"
              >
                返回全景
              </Button>
            </div>
          </div>
        )}

        {/* Bottom-Right subtle navigation hint */}
        <div className="pointer-events-none absolute bottom-3 right-3 flex items-center gap-1.5 rounded-full border border-white/15 bg-slate-950/65 px-3 py-1 text-[11px] text-slate-300 backdrop-blur-md">
          <Compass className="h-3.5 w-3.5 text-sky-400" />
          <span>左键旋转 · 右键平移 · 滚轮缩放 · Blender 写实 GLB + 实拍 HDRI</span>
        </div>

        {/* Loading Overlay */}
        {loadStatus === 'loading' && !webglError && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-950/75 text-slate-100 backdrop-blur-sm">
            <div className="text-sm font-medium">正在加载写实 3D 园区精模…</div>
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
              {webglError || '3D 园区模型加载失败，请刷新页面或导入本地 .glb 模型重试。'}
            </div>
            <div className="mt-3 flex gap-2">
              <Button size="sm" onClick={handleRestoreDefault}>
                重新加载园区
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
