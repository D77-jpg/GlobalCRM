import * as React from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  Activity,
  Clock3,
  Compass,
  Globe2,
  MailCheck,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RefreshCw,
  Settings2,
  ShieldCheck,
  Sun,
  UserPlus,
  Zap,
} from 'lucide-react';
import type { OutreachLiveTelemetry } from '@/types/models';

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

type SolarMode = 'realtime' | 'europe' | 'americas' | 'apac';
type RegionPresetId = 'global' | 'hq' | 'europe' | 'americas' | 'apac';

interface GeoEntry {
  key: string;
  label: string;
  lat: number;
  lon: number;
  timezone: string;
  aliases: string[];
}

interface ResolvedRoute {
  id: string;
  label: string;
  lat: number;
  lon: number;
  timezone: string;
  totalCount: number;
  activeCount: number;
  pausedCount: number;
  sentCount: number;
  repliedCount: number;
  sampleCompany: string;
  isLiveQueue: boolean;
  statusKind: 'replied' | 'paused' | 'active' | 'standby';
}

const EARTH_RADIUS = 6.2;
const ORIGIN_HUB = { label: '厦门总部港', lat: 24.48, lon: 118.09, timezone: 'Asia/Shanghai' };

const COUNTRY_ATLAS: GeoEntry[] = [
  { key: 'de', label: '德国', lat: 51.16, lon: 10.45, timezone: 'Europe/Berlin', aliases: ['germany', 'de', 'deutschland', '德国', 'berlin', 'munich', 'hamburg'] },
  { key: 'gb', label: '英国', lat: 53.5, lon: -1.5, timezone: 'Europe/London', aliases: ['united kingdom', 'uk', 'gb', 'britain', 'england', '英国', 'london'] },
  { key: 'us', label: '美国', lat: 39.8, lon: -98.5, timezone: 'America/New_York', aliases: ['united states', 'usa', 'us', 'america', '美国', 'new york', 'california', 'los angeles'] },
  { key: 'fr', label: '法国', lat: 46.6, lon: 2.2, timezone: 'Europe/Paris', aliases: ['france', 'fr', '法国', 'paris'] },
  { key: 'nl', label: '荷兰', lat: 52.13, lon: 5.29, timezone: 'Europe/Amsterdam', aliases: ['netherlands', 'nl', 'holland', '荷兰', 'amsterdam'] },
  { key: 'it', label: '意大利', lat: 42.8, lon: 12.6, timezone: 'Europe/Rome', aliases: ['italy', 'it', '意大利', 'milan', 'rome'] },
  { key: 'es', label: '西班牙', lat: 40.4, lon: -3.7, timezone: 'Europe/Madrid', aliases: ['spain', 'es', '西班牙', 'madrid', 'barcelona'] },
  { key: 'ch', label: '瑞士', lat: 46.8, lon: 8.2, timezone: 'Europe/Zurich', aliases: ['switzerland', 'ch', '瑞士', 'zurich'] },
  { key: 'be', label: '比利时', lat: 50.85, lon: 4.35, timezone: 'Europe/Brussels', aliases: ['belgium', 'be', '比利时'] },
  { key: 'se', label: '瑞典', lat: 59.33, lon: 18.06, timezone: 'Europe/Stockholm', aliases: ['sweden', 'se', '瑞典', 'stockholm'] },
  { key: 'pl', label: '波兰', lat: 52.23, lon: 21.01, timezone: 'Europe/Warsaw', aliases: ['poland', 'pl', '波兰'] },
  { key: 'at', label: '奥地利', lat: 47.5, lon: 14.5, timezone: 'Europe/Vienna', aliases: ['austria', 'at', '奥地利'] },
  { key: 'dk', label: '丹麦', lat: 55.67, lon: 12.56, timezone: 'Europe/Copenhagen', aliases: ['denmark', 'dk', '丹麦'] },
  { key: 'ca', label: '加拿大', lat: 45.4, lon: -75.7, timezone: 'America/Toronto', aliases: ['canada', 'ca', '加拿大', 'toronto', 'vancouver'] },
  { key: 'au', label: '澳大利亚', lat: -33.86, lon: 151.2, timezone: 'Australia/Sydney', aliases: ['australia', 'au', '澳大利亚', '澳洲', 'sydney', 'melbourne'] },
  { key: 'nz', label: '新西兰', lat: -36.85, lon: 174.76, timezone: 'Pacific/Auckland', aliases: ['new zealand', 'nz', '新西兰'] },
  { key: 'jp', label: '日本', lat: 35.68, lon: 139.76, timezone: 'Asia/Tokyo', aliases: ['japan', 'jp', '日本', 'tokyo'] },
  { key: 'kr', label: '韩国', lat: 37.56, lon: 126.97, timezone: 'Asia/Seoul', aliases: ['south korea', 'korea', 'kr', '韩国', 'seoul'] },
  { key: 'sg', label: '新加坡', lat: 1.35, lon: 103.82, timezone: 'Asia/Singapore', aliases: ['singapore', 'sg', '新加坡'] },
  { key: 'ae', label: '阿联酋', lat: 25.2, lon: 55.27, timezone: 'Asia/Dubai', aliases: ['uae', 'ae', 'dubai', 'united arab emirates', '阿联酋', '迪拜'] },
  { key: 'sa', label: '沙特', lat: 24.71, lon: 46.67, timezone: 'Asia/Riyadh', aliases: ['saudi arabia', 'sa', '沙特'] },
  { key: 'br', label: '巴西', lat: -23.55, lon: -46.63, timezone: 'America/Sao_Paulo', aliases: ['brazil', 'br', '巴西'] },
  { key: 'mx', label: '墨西哥', lat: 19.43, lon: -99.13, timezone: 'America/Mexico_City', aliases: ['mexico', 'mx', '墨西哥'] },
  { key: 'ie', label: '爱尔兰', lat: 53.35, lon: -6.26, timezone: 'Europe/Dublin', aliases: ['ireland', 'ie', '爱尔兰'] },
  { key: 'pt', label: '葡萄牙', lat: 38.72, lon: -9.14, timezone: 'Europe/Lisbon', aliases: ['portugal', 'pt', '葡萄牙'] },
  { key: 'no', label: '挪威', lat: 59.91, lon: 10.75, timezone: 'Europe/Oslo', aliases: ['norway', 'no', '挪威'] },
];

const FALLBACK_CORRIDOR_KEYS = ['de', 'gb', 'us', 'fr', 'au', 'jp', 'ae'];

function resolveCountryEntry(raw: string): GeoEntry | null {
  const norm = raw.trim().toLowerCase();
  if (!norm) return null;
  for (const entry of COUNTRY_ATLAS) {
    if (entry.aliases.some((a) => norm === a || norm.includes(a))) return entry;
  }
  return null;
}

/** Standard equirectangular Three.js SphereGeometry mapping: lon 0 -> +X? No, Three.js SphereGeometry UV u=0.5 is lon 0 (+X/-Z). */
function latLonToVec3(lat: number, lon: number, radius: number): THREE.Vector3 {
  const phi = THREE.MathUtils.degToRad(90 - lat);
  const theta = THREE.MathUtils.degToRad(lon + 180);
  const x = -radius * Math.sin(phi) * Math.cos(theta);
  const y = radius * Math.cos(phi);
  const z = radius * Math.sin(phi) * Math.sin(theta);
  return new THREE.Vector3(x, y, z);
}

function computeSolarDirection(mode: SolarMode): THREE.Vector3 {
  const now = new Date();
  const dayOfYear = Math.floor((now.getTime() - new Date(now.getUTCFullYear(), 0, 0).getTime()) / 86400000);
  const declDeg = -23.44 * Math.cos(((2 * Math.PI) / 365) * (dayOfYear + 10));
  let subSolarLon = 0;
  if (mode === 'realtime') {
    const utcHours = now.getUTCHours() + now.getUTCMinutes() / 60;
    subSolarLon = (12 - utcHours) * 15;
  } else if (mode === 'europe') {
    subSolarLon = 15; // Sun directly over Europe (daytime EU, dawn US, dusk China)
  } else if (mode === 'americas') {
    subSolarLon = -85; // Sun over Americas (daytime US, evening EU, night Asia)
  } else {
    subSolarLon = 118; // Sun over East Asia / Xiamen
  }
  return latLonToVec3(declDeg, subSolarLon, 1).normalize();
}

function formatBuyerLocalClock(tz: string): { time: string; inWorkHours: boolean; dayLabel: string } {
  try {
    const now = new Date();
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: tz,
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(now);
    const weekday = parts.find((p) => p.type === 'weekday')?.value ?? 'Mon';
    const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? '12');
    const minute = parts.find((p) => p.type === 'minute')?.value ?? '00';
    const isWeekend = weekday === 'Sat' || weekday === 'Sun';
    const inWorkHours = !isWeekend && hour >= 9 && hour < 18;
    const dayMap: Record<string, string> = { Mon: '周一', Tue: '周二', Wed: '周三', Thu: '周四', Fri: '周五', Sat: '周六', Sun: '周日' };
    return { time: `${String(hour).padStart(2, '0')}:${minute}`, inWorkHours, dayLabel: dayMap[weekday] || weekday };
  } catch {
    return { time: '--:--', inWorkHours: false, dayLabel: '' };
  }
}

/* ------------------------------------------------------------------ */
/* Custom GLSL Shaders: NASA Real Day/Night Terminator + Fresnel Halo */
/* ------------------------------------------------------------------ */

const EARTH_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vNormalWorld;
  varying vec3 vPosWorld;
  void main() {
    vUv = uv;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vPosWorld = wp.xyz;
    vNormalWorld = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const EARTH_FRAGMENT_SHADER = /* glsl */ `
  uniform sampler2D uDayMap;
  uniform sampler2D uNightMap;
  uniform sampler2D uSpecMap;
  uniform sampler2D uNormalMap;
  uniform vec3 uSunDir;

  varying vec2 vUv;
  varying vec3 vNormalWorld;
  varying vec3 vPosWorld;

  void main() {
    vec3 N = normalize(vNormalWorld);
    vec3 L = normalize(uSunDir);
    vec3 V = normalize(cameraPosition - vPosWorld);

    // Subtle mountain relief perturbation from NASA normal map
    vec3 mapN = texture2D(uNormalMap, vUv).rgb * 2.0 - 1.0;
    float relief = clamp(mapN.z * 0.14 + 0.86, 0.72, 1.06);

    float ndotl = dot(N, L);
    float dayMix = smoothstep(-0.14, 0.22, ndotl);
    float nightMix = 1.0 - smoothstep(-0.22, 0.08, ndotl);
    float twilight = exp(-pow((ndotl + 0.02) / 0.14, 2.0));

    vec3 dayTex = texture2D(uDayMap, vUv).rgb;
    vec3 nightTex = texture2D(uNightMap, vUv).rgb;
    float oceanMask = texture2D(uSpecMap, vUv).r;

    // Realistic sunlight diffuse + subtle ocean specular reflection glint
    float diffuse = max(ndotl, 0.0) * relief;
    vec3 H = normalize(L + V);
    float spec = pow(max(dot(N, H), 0.0), 46.0) * oceanMask * smoothstep(0.0, 0.25, ndotl);

    vec3 litDay = dayTex * (0.14 + 1.18 * diffuse) + vec3(1.0, 0.96, 0.88) * spec * 0.58;

    // Night hemisphere: deep realistic oceanic blue ambient + glowing NASA Black Marble city lights
    vec3 nightAmbient = dayTex * vec3(0.035, 0.055, 0.10);
    vec3 cityLights = nightTex * vec3(1.55, 1.15, 0.62) * 1.45;
    vec3 litNight = nightAmbient + cityLights;

    vec3 color = mix(litNight, litDay, dayMix);

    // Golden-orange sunset terminator scattering band
    color += vec3(0.85, 0.36, 0.12) * twilight * (0.18 + 0.16 * oceanMask);

    // Subtle atmospheric Rayleigh blue limb scatter on the sunlit horizon
    float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.2);
    vec3 limbColor = mix(vec3(0.08, 0.18, 0.42), vec3(0.32, 0.68, 1.0), dayMix);
    color += limbColor * fresnel * (0.28 + 0.45 * dayMix);

    // Filmic tone curve for crisp realistic contrast
    color = color / (color + vec3(0.92));
    color = pow(max(color, vec3(0.0)), vec3(0.95));

    gl_FragColor = vec4(color, 1.0);
  }
`;

const CLOUDS_FRAGMENT_SHADER = /* glsl */ `
  uniform sampler2D uCloudMap;
  uniform vec3 uSunDir;
  varying vec2 vUv;
  varying vec3 vNormalWorld;
  void main() {
    float c = texture2D(uCloudMap, vUv).r;
    if (c < 0.04) discard;
    float ndotl = dot(normalize(vNormalWorld), normalize(uSunDir));
    float dayAmt = smoothstep(-0.16, 0.24, ndotl);
    float twilight = exp(-pow((ndotl + 0.02) / 0.15, 2.0));
    vec3 col = mix(vec3(0.06, 0.09, 0.16), vec3(0.98, 0.99, 1.0), dayAmt);
    col += vec3(0.75, 0.35, 0.15) * twilight * 0.35;
    gl_FragColor = vec4(col, c * (0.25 + 0.62 * dayAmt));
  }
`;

const ATMO_VERTEX_SHADER = /* glsl */ `
  varying vec3 vNormalWorld;
  varying vec3 vPosWorld;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vPosWorld = wp.xyz;
    vNormalWorld = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const ATMO_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uSunDir;
  varying vec3 vNormalWorld;
  varying vec3 vPosWorld;
  void main() {
    vec3 N = normalize(vNormalWorld);
    vec3 V = normalize(cameraPosition - vPosWorld);
    vec3 L = normalize(uSunDir);
    float rim = pow(clamp(0.68 - dot(N, V), 0.0, 1.0), 3.6);
    float sunFace = smoothstep(-0.35, 0.45, dot(N, L));
    vec3 col = mix(vec3(0.06, 0.18, 0.48), vec3(0.30, 0.66, 1.0), sunFace);
    gl_FragColor = vec4(col, rim * (0.28 + 0.68 * sunFace));
  }
`;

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
  const pinElsRef = React.useRef<Record<string, HTMLButtonElement | null>>({});

  const [solarMode, setSolarMode] = React.useState<SolarMode>('realtime');
  const [activeRegion, setActiveRegion] = React.useState<RegionPresetId>('global');
  const [selectedRouteId, setSelectedRouteId] = React.useState<string | null>(null);
  const [expanded, setExpanded] = React.useState(false);
  const [autoRotate, setAutoRotate] = React.useState(true);
  const [texturesReady, setTexturesReady] = React.useState(false);
  const [webglError, setWebglError] = React.useState<string | null>(null);
  const [clockTick, setClockTick] = React.useState(0);

  // Refresh buyer local clocks every 30s
  React.useEffect(() => {
    const id = window.setInterval(() => setClockTick((v) => v + 1), 30000);
    return () => window.clearInterval(id);
  }, []);

  const pipe = telemetry?.pipeline;
  const pool = telemetry?.prospectPool;
  const signals = telemetry?.signals ?? [];
  const enabled = telemetry?.config.enabled ?? false;
  const autoPull = telemetry?.config.autoPullFromProspects ?? true;
  const pausedCount = pipe?.pausedCount ?? 0;
  const totalNeedsAttention = Math.max(pausedCount, actionNeededCount);
  const poolReadyCount = (pool?.availableCount ?? 0) + eligibleCount;
  const replied7d = pipe?.replied7d ?? 0;
  const opened7d = pipe?.opened7d ?? 0;
  const sent7d = pipe?.sent7d ?? 0;
  const sentToday = pipe?.sentToday ?? 0;
  const dailyLimit = pipe?.dailyLimit ?? 15;
  const readyDrafts = pipe?.readyToSend ?? 0;

  // Build real 3D global routes from backend geoTargets (fallback to major buyer timezone monitors if queue has no countries yet)
  const routes: ResolvedRoute[] = React.useMemo(() => {
    const raw = telemetry?.geoTargets ?? [];
    const list: ResolvedRoute[] = [];
    const seen = new Set<string>();
    for (const item of raw) {
      const geo = resolveCountryEntry(item.country);
      if (!geo || seen.has(geo.key)) continue;
      seen.add(geo.key);
      const statusKind: ResolvedRoute['statusKind'] =
        item.repliedCount > 0 ? 'replied' : item.pausedCount > 0 ? 'paused' : item.sentCount > 0 || item.activeCount > 0 ? 'active' : 'standby';
      list.push({
        id: geo.key,
        label: geo.label,
        lat: geo.lat,
        lon: geo.lon,
        timezone: item.timezone || geo.timezone,
        totalCount: item.totalCount,
        activeCount: item.activeCount,
        pausedCount: item.pausedCount,
        sentCount: item.sentCount,
        repliedCount: item.repliedCount,
        sampleCompany: item.sampleCompany,
        isLiveQueue: true,
        statusKind,
      });
    }
    if (list.length === 0) {
      for (const k of FALLBACK_CORRIDOR_KEYS) {
        const geo = COUNTRY_ATLAS.find((c) => c.key === k);
        if (!geo) continue;
        list.push({
          id: geo.key,
          label: geo.label,
          lat: geo.lat,
          lon: geo.lon,
          timezone: geo.timezone,
          totalCount: 0,
          activeCount: 0,
          pausedCount: 0,
          sentCount: 0,
          repliedCount: 0,
          sampleCompany: '',
          isLiveQueue: false,
          statusKind: 'standby',
        });
      }
    }
    return list;
  }, [telemetry?.geoTargets]);

  const routesSignature = React.useMemo(
    () => routes.map((r) => `${r.id}:${r.totalCount}:${r.pausedCount}:${r.repliedCount}:${r.statusKind}`).join('|'),
    [routes],
  );

  // Ref store so Three.js WebGL context NEVER restarts on 5-second data polls!
  const liveRef = React.useRef({
    solarMode,
    autoRotate,
    enabled,
    routes,
    routesSignature,
    builtSignature: '',
    cameraGoalPos: latLonToVec3(26, 75, 19.2), // Initial view framing Eurasia (Xiamen -> Europe!)
    isFlying: false,
  });
  liveRef.current.solarMode = solarMode;
  liveRef.current.autoRotate = autoRotate;
  liveRef.current.enabled = enabled;
  liveRef.current.routes = routes;
  liveRef.current.routesSignature = routesSignature;

  const focusLatLon = React.useCallback((lat: number, lon: number, dist = 16.2) => {
    liveRef.current.cameraGoalPos.copy(latLonToVec3(lat, lon, dist));
    liveRef.current.isFlying = true;
    setAutoRotate(false);
  }, []);

  const jumpRegion = React.useCallback(
    (region: RegionPresetId) => {
      setActiveRegion(region);
      setSelectedRouteId(null);
      if (region === 'global') {
        liveRef.current.cameraGoalPos.copy(latLonToVec3(26, 68, 19.6));
        liveRef.current.isFlying = true;
        setAutoRotate(true);
      } else if (region === 'hq') {
        focusLatLon(ORIGIN_HUB.lat, ORIGIN_HUB.lon, 14.5);
      } else if (region === 'europe') {
        focusLatLon(49.5, 10.5, 14.2);
      } else if (region === 'americas') {
        focusLatLon(39.0, -90.0, 15.2);
      } else if (region === 'apac') {
        focusLatLon(14.0, 130.0, 16.5);
      }
    },
    [focusLatLon],
  );

  // Initialize Three.js NASA Earth ONCE ([] dependencies — ZERO black-flash reloads!)
  React.useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    } catch {
      setWebglError('当前浏览器环境未开启 WebGL 3D 加速，请切换至「暖白」视图。');
      return;
    }

    const initW = container.clientWidth || 1000;
    const initH = container.clientHeight || 520;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(initW, initH);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x030711);

    const camera = new THREE.PerspectiveCamera(38, initW / Math.max(1, initH), 0.1, 300);
    camera.position.copy(liveRef.current.cameraGoalPos);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.055;
    controls.enablePan = false;
    controls.minDistance = 10.2;
    controls.maxDistance = 30;
    controls.rotateSpeed = 0.65;
    controls.addEventListener('start', () => {
      liveRef.current.isFlying = false;
    });

    // Subtle Realistic Deep-Space Starfield
    const starCount = 2200;
    const starPositions = new Float32Array(starCount * 3);
    const starColors = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i += 1) {
      const r = 85 + Math.random() * 80;
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      starPositions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      starPositions[i * 3 + 1] = r * Math.cos(phi);
      starPositions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
      const tint = 0.72 + Math.random() * 0.28;
      starColors[i * 3] = tint;
      starColors[i * 3 + 1] = tint * (0.94 + Math.random() * 0.06);
      starColors[i * 3 + 2] = Math.min(1, tint * 1.08);
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
    starGeo.setAttribute('color', new THREE.BufferAttribute(starColors, 3));
    const starMat = new THREE.PointsMaterial({ size: 0.42, vertexColors: true, transparent: true, opacity: 0.85, sizeAttenuation: true });
    scene.add(new THREE.Points(starGeo, starMat));

    // Load Real NASA 2K Textures
    let loadedCount = 0;
    const onTexLoad = () => {
      loadedCount += 1;
      if (loadedCount >= 5) setTexturesReady(true);
    };
    const texLoader = new THREE.TextureLoader();
    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    const loadTex = (url: string, isColor = false) => {
      const t = texLoader.load(url, onTexLoad);
      t.anisotropy = maxAniso;
      if (isColor) t.colorSpace = THREE.SRGBColorSpace;
      return t;
    };

    const dayMap = loadTex('/assets/earth/earth_day.jpg', true);
    const nightMap = loadTex('/assets/earth/earth_night.jpg', true);
    const specMap = loadTex('/assets/earth/earth_specular.jpg', false);
    const normalMap = loadTex('/assets/earth/earth_normal.jpg', false);
    const cloudMap = loadTex('/assets/earth/earth_clouds.png', true);

    const sunDir = computeSolarDirection(liveRef.current.solarMode);

    // 1. Real NASA Earth Sphere with Custom Day/Night Terminator GLSL Shader
    const earthUniforms = {
      uDayMap: { value: dayMap },
      uNightMap: { value: nightMap },
      uSpecMap: { value: specMap },
      uNormalMap: { value: normalMap },
      uSunDir: { value: sunDir.clone() },
    };
    const earthMat = new THREE.ShaderMaterial({
      uniforms: earthUniforms,
      vertexShader: EARTH_VERTEX_SHADER,
      fragmentShader: EARTH_FRAGMENT_SHADER,
    });
    const earthMesh = new THREE.Mesh(new THREE.SphereGeometry(EARTH_RADIUS, 96, 96), earthMeshMat(earthMat));
    scene.add(earthMesh);

    function earthMeshMat(m: THREE.ShaderMaterial) {
      return m;
    }

    // 2. Real Drifting 3D NASA Cloud Shell
    const cloudUniforms = {
      uCloudMap: { value: cloudMap },
      uSunDir: { value: sunDir.clone() },
    };
    const cloudMat = new THREE.ShaderMaterial({
      uniforms: cloudUniforms,
      vertexShader: EARTH_VERTEX_SHADER,
      fragmentShader: CLOUDS_FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
    });
    const cloudMesh = new THREE.Mesh(new THREE.SphereGeometry(EARTH_RADIUS * 1.011, 72, 72), cloudMat);
    scene.add(cloudMesh);

    // 3. Real Volumetric Fresnel Rayleigh Atmosphere Halo
    const atmoUniforms = { uSunDir: { value: sunDir.clone() } };
    const atmoMat = new THREE.ShaderMaterial({
      uniforms: atmoUniforms,
      vertexShader: ATMO_VERTEX_SHADER,
      fragmentShader: ATMO_FRAGMENT_SHADER,
      side: THREE.BackSide,
      blending: THREE.AdditiveBlending,
      transparent: true,
      depthWrite: false,
    });
    const atmoMesh = new THREE.Mesh(new THREE.SphereGeometry(EARTH_RADIUS * 1.115, 64, 64), atmoMat);
    scene.add(atmoMesh);

    // 4. Xiamen Headquarters Origin Beacon + Dynamic Geodesic Trade Arcs Group
    const hqPos = latLonToVec3(ORIGIN_HUB.lat, ORIGIN_HUB.lon, EARTH_RADIUS * 1.006);
    const hqBeacon = new THREE.Mesh(
      new THREE.SphereGeometry(0.11, 16, 16),
      new THREE.MeshBasicMaterial({ color: 0x34d399 }),
    );
    hqBeacon.position.copy(hqPos);
    scene.add(hqBeacon);

    const hqRingGeo = new THREE.RingGeometry(0.14, 0.2, 32);
    const hqRingMat = new THREE.MeshBasicMaterial({ color: 0x34d399, side: THREE.DoubleSide, transparent: true, opacity: 0.9 });
    const hqRing = new THREE.Mesh(hqRingGeo, hqRingMat);
    hqRing.position.copy(hqPos.clone().multiplyScalar(1.003));
    hqRing.lookAt(hqPos.clone().multiplyScalar(2));
    scene.add(hqRing);

    const arcsGroup = new THREE.Group();
    scene.add(arcsGroup);

    interface AnimatedArc {
      curve: THREE.CubicBezierCurve3;
      packets: THREE.Mesh[];
      speed: number;
    }
    let animatedArcs: AnimatedArc[] = [];

    const rebuildArcs = (routeList: ResolvedRoute[]) => {
      // Cleanly dispose previous arc meshes
      while (arcsGroup.children.length > 0) {
        const ch = arcsGroup.children[0];
        arcsGroup.remove(ch);
        if ((ch as THREE.Mesh).geometry) (ch as THREE.Mesh).geometry.dispose();
      }
      animatedArcs = [];

      const startVec = latLonToVec3(ORIGIN_HUB.lat, ORIGIN_HUB.lon, EARTH_RADIUS * 1.008);
      for (const route of routeList) {
        const endVec = latLonToVec3(route.lat, route.lon, EARTH_RADIUS * 1.008);
        const dist = startVec.distanceTo(endVec);
        const altitude = EARTH_RADIUS + Math.min(3.4, 0.75 + dist * 0.24);

        const c1 = startVec.clone().lerp(endVec, 0.28).normalize().multiplyScalar(altitude);
        const c2 = startVec.clone().lerp(endVec, 0.72).normalize().multiplyScalar(altitude);
        const curve = new THREE.CubicBezierCurve3(startVec, c1, c2, endVec);

        const hex =
          route.statusKind === 'replied'
            ? 0x34d399
            : route.statusKind === 'paused'
              ? 0xfb7185
              : route.statusKind === 'active'
                ? 0xfbbf24
                : 0x38bdf8;

        const tubeGeo = new THREE.TubeGeometry(curve, 52, route.isLiveQueue ? 0.026 : 0.017, 6, false);
        const tubeMat = new THREE.MeshBasicMaterial({
          color: hex,
          transparent: true,
          opacity: route.isLiveQueue ? 0.75 : 0.36,
        });
        arcsGroup.add(new THREE.Mesh(tubeGeo, tubeMat));

        // Destination pinpoint marker on Earth surface
        const pinDot = new THREE.Mesh(
          new THREE.SphereGeometry(route.isLiveQueue ? 0.095 : 0.068, 12, 12),
          new THREE.MeshBasicMaterial({ color: hex }),
        );
        pinDot.position.copy(endVec);
        arcsGroup.add(pinDot);

        // Gliding luminous energy packets soaring along the geodesic arc
        const packets: THREE.Mesh[] = [];
        const pktCount = route.isLiveQueue ? 2 : 1;
        const pktGeo = new THREE.SphereGeometry(route.isLiveQueue ? 0.075 : 0.055, 10, 10);
        const pktMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
        for (let p = 0; p < pktCount; p += 1) {
          const m = new THREE.Mesh(pktGeo, pktMat);
          arcsGroup.add(m);
          packets.push(m);
        }
        animatedArcs.push({ curve, packets, speed: route.isLiveQueue ? 0.22 : 0.14 });
      }
    };

    const ro = new ResizeObserver(() => {
      const w = container.clientWidth;
      const h = container.clientHeight;
      if (w > 0 && h > 0) {
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
      }
    });
    ro.observe(container);

    // 60FPS Loop
    let rafId = 0;
    let lastTs = performance.now();
    const tmpPos = new THREE.Vector3();
    const tmpNormal = new THREE.Vector3();
    const tmpToCam = new THREE.Vector3();
    const targetSunDir = sunDir.clone();

    const animate = (now: number) => {
      const dt = Math.min(0.05, (now - lastTs) / 1000);
      lastTs = now;
      const t = now / 1000;
      const st = liveRef.current;

      // Rebuild geodesic arcs ONLY when customer route data actually changes
      if (st.builtSignature !== st.routesSignature) {
        st.builtSignature = st.routesSignature;
        rebuildArcs(st.routes);
      }

      // Smoothly update solar terminator direction
      targetSunDir.copy(computeSolarDirection(st.solarMode));
      earthUniforms.uSunDir.value.lerp(targetSunDir, 1 - Math.exp(-4 * dt)).normalize();
      cloudUniforms.uSunDir.value.copy(earthUniforms.uSunDir.value);
      atmoUniforms.uSunDir.value.copy(earthUniforms.uSunDir.value);

      // Gentle cloud drift
      cloudMesh.rotation.y += dt * 0.008;

      // Expanding HQ pulse ring
      const ringPhase = (t * 0.75) % 1;
      const ringScale = 1 + ringPhase * 2.8;
      hqRing.scale.setScalar(ringScale);
      hqRingMat.opacity = (1 - ringPhase) * 0.85;

      // Camera fly-to OR gentle globe orbit
      if (st.isFlying) {
        camera.position.lerp(st.cameraGoalPos, 1 - Math.exp(-5.0 * dt));
        camera.lookAt(0, 0, 0);
        if (camera.position.distanceTo(st.cameraGoalPos) < 0.08) {
          st.isFlying = false;
        }
      } else if (st.autoRotate) {
        controls.autoRotate = true;
        controls.autoRotateSpeed = 0.35;
      } else {
        controls.autoRotate = false;
      }
      controls.update();

      // Glide luminous packets along every 3D trade arc
      const speedMult = st.enabled ? 1.35 : 0.75;
      for (const arc of animatedArcs) {
        arc.packets.forEach((pkt, idx) => {
          const u = (t * arc.speed * speedMult + idx / arc.packets.length) % 1;
          arc.curve.getPointAt(u, pkt.position);
        });
      }

      renderer.render(scene, camera);

      // Horizon-occluded 3D -> 2D Screen Projection for Country Pins & Xiamen HQ Pin
      const cw = container.clientWidth;
      const ch = container.clientHeight;
      const projectPin = (id: string, lat: number, lon: number) => {
        const el = pinElsRef.current[id];
        if (!el) return;
        tmpPos.copy(latLonToVec3(lat, lon, EARTH_RADIUS * 1.035));
        tmpNormal.copy(tmpPos).normalize();
        tmpToCam.copy(camera.position).sub(tmpPos).normalize();
        const facing = tmpNormal.dot(tmpToCam);
        if (facing < 0.14) {
          el.style.opacity = '0';
          el.style.pointerEvents = 'none';
          return;
        }
        tmpPos.project(camera);
        if (tmpPos.z > 1) {
          el.style.opacity = '0';
          el.style.pointerEvents = 'none';
          return;
        }
        const sx = (tmpPos.x * 0.5 + 0.5) * cw;
        const sy = (-tmpPos.y * 0.5 + 0.5) * ch;
        el.style.opacity = String(Math.min(1, (facing - 0.14) * 3.5));
        el.style.pointerEvents = 'auto';
        el.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -100%)`;
      };

      projectPin('hq', ORIGIN_HUB.lat, ORIGIN_HUB.lon);
      for (const route of st.routes) {
        projectPin(route.id, route.lat, route.lon);
      }

      rafId = window.requestAnimationFrame(animate);
    };

    rafId = window.requestAnimationFrame(animate);

    return () => {
      window.cancelAnimationFrame(rafId);
      ro.disconnect();
      controls.dispose();
      dayMap.dispose();
      nightMap.dispose();
      specMap.dispose();
      normalMap.dispose();
      cloudMap.dispose();
      starGeo.dispose();
      starMat.dispose();
      earthMat.dispose();
      cloudMat.dispose();
      atmoMat.dispose();
      renderer.dispose();
    };
  }, []);

  const selectedRoute = routes.find((r) => r.id === selectedRouteId) ?? null;
  const selectedClock = React.useMemo(
    () => (selectedRoute ? formatBuyerLocalClock(selectedRoute.timezone) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [selectedRoute, clockTick],
  );

  return (
    <section
      aria-label="全球实景 3D 卫星地球外贸航线沙盘"
      className={`relative overflow-hidden border border-slate-800 bg-[#040814] text-slate-100 shadow-[0_24px_64px_-24px_rgba(2,6,23,0.92)] ${
        expanded ? 'fixed inset-3 z-50 flex flex-col rounded-2xl' : 'rounded-2xl'
      }`}
    >
      {/* ==================== 1. UNIFIED PROFESSIONAL COMMAND BAR ==================== */}
      <div className="relative z-20 flex flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-[#080f1f]/92 px-4 py-2.5 backdrop-blur-md">
        <div className="flex min-w-0 flex-wrap items-center gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-sky-500 to-blue-700 text-white shadow-sm">
            <Globe2 className="h-4 w-4" />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-sm font-bold tracking-tight text-white">
              自动开发 · 全球实景 3D 航线沙盘
            </h1>
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10.5px] font-semibold ${
                enabled
                  ? 'border-emerald-400/45 bg-emerald-500/15 text-emerald-300'
                  : 'border-slate-600 bg-slate-800/90 text-slate-300'
              }`}
            >
              <span className={`h-1.5 w-1.5 rounded-full ${enabled ? 'animate-pulse bg-emerald-400' : 'bg-slate-400'}`} />
              {enabled ? '自动运行中' : '已暂停'}
            </span>
            <span
              className={`hidden items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] sm:inline-flex ${
                mailboxReady
                  ? 'border-sky-400/35 bg-sky-500/15 text-sky-200'
                  : 'border-rose-400/40 bg-rose-500/15 text-rose-200'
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

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            disabled={togglingAutoPull}
            onClick={() => onToggleAutoPull(!autoPull)}
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11.5px] font-medium transition-colors ${
              autoPull
                ? 'border-sky-400/45 bg-sky-500/15 text-sky-200 hover:bg-sky-500/25'
                : 'border-white/15 bg-white/5 text-slate-400 hover:text-white'
            }`}
          >
            <Zap className="h-3.5 w-3.5" />
            自动领客：{autoPull ? '开' : '关'}
          </button>

          <button
            type="button"
            disabled={pulling}
            onClick={onPullProspects}
            className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-white/5 px-2.5 py-1.5 text-[11.5px] font-medium text-slate-200 hover:bg-white/15 disabled:opacity-50"
          >
            <UserPlus className="h-3.5 w-3.5" />
            {pulling ? '领客中…' : '立即领客'}
          </button>

          {pausedCount > 0 ? (
            <button
              type="button"
              onClick={onForceResumePaused}
              className="inline-flex items-center gap-1 rounded-lg border border-emerald-400/45 bg-emerald-500/15 px-2.5 py-1.5 text-[11.5px] font-semibold text-emerald-200 hover:bg-emerald-500/25"
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              一键放行 ({pausedCount})
            </button>
          ) : null}

          <button
            type="button"
            onClick={onOpenSettings}
            className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-white/5 px-2.5 py-1.5 text-[11.5px] font-medium text-slate-200 hover:bg-white/15"
          >
            <Settings2 className="h-3.5 w-3.5" />
            发送设置
          </button>

          {viewSwitcher}

          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            title={expanded ? '退出全屏' : '全屏查看地球沙盘'}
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
            onClick={onToggleRunning}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold text-white shadow-xs transition-all ${
              enabled ? 'bg-amber-600 hover:bg-amber-700' : 'bg-emerald-600 hover:bg-emerald-500'
            }`}
          >
            {enabled ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
            {enabled ? '暂停自动开发' : '启动自动开发'}
          </button>
        </div>
      </div>

      {/* ==================== 2. NASA 3D DAY/NIGHT EARTH VIEWPORT ==================== */}
      <div className={`relative w-full overflow-hidden bg-[#030711] ${expanded ? 'flex-1' : 'min-h-[520px] h-[calc(100dvh-188px)]'}`}>
        {webglError ? (
          <div className="flex h-full items-center justify-center p-6 text-sm text-slate-400">{webglError}</div>
        ) : (
          <div ref={mountRef} className="h-full w-full" />
        )}

        {!texturesReady && !webglError ? (
          <div className="pointer-events-none absolute inset-x-0 top-14 z-10 flex justify-center">
            <span className="rounded-full border border-white/15 bg-slate-950/75 px-3 py-1 text-[11px] text-slate-200 backdrop-blur-md">
              正在载入 NASA 2K 实拍地表、云层与全球夜灯…
            </span>
          </div>
        ) : null}

        {/* Xiamen HQ Pin */}
        <button
          ref={(el) => {
            pinElsRef.current.hq = el;
          }}
          type="button"
          onClick={() => jumpRegion('hq')}
          style={{ opacity: 0 }}
          className="absolute left-0 top-0 z-10 flex items-center gap-1.5 rounded-full border border-emerald-400/70 bg-slate-950/85 px-2.5 py-1 text-[11px] font-semibold text-emerald-200 shadow-[0_0_16px_rgba(16,185,129,0.45)] backdrop-blur-md"
        >
          <span className="h-2 w-2 animate-ping rounded-full bg-emerald-400" />
          <span className="whitespace-nowrap">{ORIGIN_HUB.label}</span>
        </button>

        {/* Horizon-Occluded 3D Projected Country Pins with Live Local Workday Clocks */}
        {routes.map((route) => {
          const clk = formatBuyerLocalClock(route.timezone);
          const isSel = selectedRouteId === route.id;
          const dotColor =
            route.statusKind === 'replied'
              ? 'bg-emerald-400'
              : route.statusKind === 'paused'
                ? 'bg-rose-400'
                : route.statusKind === 'active'
                  ? 'bg-amber-400'
                  : 'bg-sky-400';

          return (
            <button
              key={route.id}
              ref={(el) => {
                pinElsRef.current[route.id] = el;
              }}
              type="button"
              onClick={() => {
                setSelectedRouteId(route.id);
                setActiveRegion('global');
                focusLatLon(route.lat, route.lon, 13.8);
              }}
              style={{ opacity: 0 }}
              className={`absolute left-0 top-0 z-10 flex items-center gap-1.5 rounded-xl border px-2.5 py-1 text-left shadow-md backdrop-blur-md transition-colors ${
                isSel
                  ? 'border-sky-300 bg-white text-zinc-950'
                  : 'border-white/20 bg-slate-950/78 text-white hover:border-white/55'
              }`}
            >
              <span className={`h-2 w-2 shrink-0 rounded-full ${dotColor}`} />
              <span className="whitespace-nowrap text-[11px] font-semibold">{route.label}</span>
              <span
                className={`whitespace-nowrap font-mono text-[10px] tabular-nums ${
                  clk.inWorkHours
                    ? isSel
                      ? 'font-bold text-emerald-700'
                      : 'text-emerald-300'
                    : isSel
                      ? 'text-zinc-500'
                      : 'text-slate-400'
                }`}
                title={clk.inWorkHours ? '买方当地处于工作日上班时段' : '买方当地非工作时段'}
              >
                {clk.time}
              </span>
              {route.totalCount > 0 ? (
                <span
                  className={`rounded px-1.5 py-0 font-mono text-[9.5px] font-bold tabular-nums ${
                    route.pausedCount > 0
                      ? 'bg-rose-500 text-white'
                      : route.repliedCount > 0
                        ? 'bg-emerald-500 text-zinc-950'
                        : isSel
                          ? 'bg-zinc-200 text-zinc-900'
                          : 'bg-white/15 text-slate-100'
                  }`}
                >
                  {route.totalCount}
                </span>
              ) : null}
            </button>
          );
        })}

        {/* Top-Left Region Navigation & Astronomical Sun Controls */}
        <div className="absolute left-3.5 top-3.5 z-20 flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                ['global', '全球航线'],
                ['hq', '厦门总部'],
                ['europe', '欧洲买方区'],
                ['americas', '北美买方区'],
                ['apac', '亚太大洋洲'],
              ] as Array<[RegionPresetId, string]>
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => jumpRegion(id)}
                className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium backdrop-blur-md transition-all ${
                  activeRegion === id && !selectedRouteId
                    ? 'border-sky-300 bg-white text-zinc-950 shadow-sm'
                    : 'border-white/20 bg-slate-950/65 text-slate-200 hover:border-white/45 hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {/* Real Astronomical Day/Night Solar Terminator Selector */}
          <div className="inline-flex w-fit items-center gap-1 rounded-lg border border-white/15 bg-slate-950/65 p-0.5 text-[10.5px] backdrop-blur-md">
            <Sun className="ml-1.5 h-3 w-3 text-amber-300" />
            {(
              [
                ['realtime', '实时昼夜'],
                ['europe', '欧洲早班'],
                ['americas', '北美早班'],
                ['apac', '亚太白天'],
              ] as Array<[SolarMode, string]>
            ).map(([m, lbl]) => (
              <button
                key={m}
                type="button"
                onClick={() => setSolarMode(m)}
                className={`rounded-md px-2 py-0.5 transition-colors ${
                  solarMode === m ? 'bg-amber-400/90 font-semibold text-zinc-950' : 'text-slate-300 hover:text-white'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
        </div>

        {/* Top-Right Compact Real-Time Global Pipeline Telemetry */}
        <div className="pointer-events-none absolute right-3.5 top-3.5 z-10 hidden rounded-xl border border-white/15 bg-slate-950/72 px-3.5 py-2.5 text-right backdrop-blur-md sm:block">
          <p className="text-[10px] text-slate-400">今日全球发送配额</p>
          <p className="font-mono text-xl font-bold leading-tight tabular-nums text-white">
            {sentToday}
            <span className="text-xs font-normal text-slate-400"> / {dailyLimit}</span>
          </p>
          <div className="mt-1.5 grid grid-cols-3 gap-2 border-t border-white/10 pt-1.5 text-[10px] tabular-nums">
            <div>
              <p className="text-slate-400">可领线索</p>
              <p className="font-mono font-bold text-sky-300">{poolReadyCount}</p>
            </div>
            <div>
              <p className="text-slate-400">待审草稿</p>
              <p className="font-mono font-bold text-amber-300">{readyDrafts}</p>
            </div>
            <div>
              <p className="text-slate-400">7天回信</p>
              <p className="font-mono font-bold text-emerald-300">{replied7d}</p>
            </div>
          </div>
        </div>

        {/* Bottom-Left Selected Country Timezone & Buyer Queue Card */}
        {selectedRoute && selectedClock ? (
          <div className="absolute bottom-3.5 left-3.5 z-20 max-w-sm rounded-xl border border-white/20 bg-slate-950/85 p-3.5 text-white shadow-2xl backdrop-blur-md">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <span className="text-sm font-bold">{selectedRoute.label}</span>
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                    selectedClock.inWorkHours
                      ? 'bg-emerald-500/20 text-emerald-300'
                      : 'bg-slate-700/80 text-slate-300'
                  }`}
                >
                  <Clock3 className="h-3 w-3" />
                  {selectedClock.dayLabel} {selectedClock.time} · {selectedClock.inWorkHours ? '上班时段可发信' : '非工作时段'}
                </span>
              </div>
            </div>
            <p className="mt-1.5 text-[11px] leading-5 text-slate-300">
              {selectedRoute.isLiveQueue
                ? `队列客户 ${selectedRoute.totalCount} 位（在跑 ${selectedRoute.activeCount} · 待处理 ${selectedRoute.pausedCount} · 7天已发 ${selectedRoute.sentCount} · 回信 ${selectedRoute.repliedCount}）${selectedRoute.sampleCompany ? ` · 代表客户：${selectedRoute.sampleCompany}` : ''}`
                : `国际买方时区监测节点（${selectedRoute.timezone}）。当队列录入该国客户后，将自动点亮实时开发航线。`}
            </p>
            <div className="mt-2.5 flex items-center gap-2">
              {selectedRoute.pausedCount > 0 ? (
                <button
                  type="button"
                  onClick={() => onSelectQueueFilter?.('action_needed')}
                  className="rounded-lg bg-rose-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-rose-500"
                >
                  筛选待处理 ({selectedRoute.pausedCount})
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => onSelectQueueFilter?.('all')}
                  className="rounded-lg bg-sky-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-sky-500"
                >
                  查看全部队列
                </button>
              )}
              <button
                type="button"
                onClick={() => jumpRegion('global')}
                className="rounded-lg border border-white/20 px-2.5 py-1 text-[11px] text-slate-300 hover:text-white"
              >
                返回全球视角
              </button>
            </div>
          </div>
        ) : (
          <div className="pointer-events-none absolute bottom-3.5 left-3.5 z-10 hidden items-center gap-3 rounded-xl border border-white/15 bg-slate-950/68 px-3 py-1.5 text-[10.5px] text-slate-300 backdrop-blur-md md:inline-flex">
            <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-emerald-400" />已回信</span>
            <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-amber-400" />在跑/已发</span>
            <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-rose-400" />待确认</span>
            <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-sky-400" />时区监测</span>
          </div>
        )}

        {/* Bottom-Right Orbit Guide & Auto-Rotate Toggle */}
        <div className="absolute bottom-3.5 right-3.5 z-20 flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setAutoRotate((v) => !v)}
            className="rounded-lg border border-white/20 bg-slate-950/65 px-2.5 py-1 text-[10.5px] text-slate-200 backdrop-blur-md hover:border-white/45"
          >
            {autoRotate ? '暂停自转' : '开启自转'}
          </button>
          <span className="pointer-events-none hidden items-center gap-1.5 rounded-lg border border-white/15 bg-slate-950/60 px-2.5 py-1 text-[10.5px] text-slate-300 backdrop-blur-md sm:inline-flex">
            <Compass className="h-3.5 w-3.5" />
            拖拽旋转地球 · 滚轮缩放 · 点击国家查看当地上班时段
          </span>
        </div>
      </div>

      {/* ==================== 3. COMPACT LIVE TELEMETRY FOOTER ==================== */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 bg-[#060c19] px-4 py-2 text-[11px] text-slate-300">
        <div className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden">
          <Activity className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
          <span className="truncate">
            {signals[0]
              ? signals[0].message
              : telemetry?.currentActivity.summary || `近 7 天全球送达 ${sent7d} 封 · 打开 ${opened7d} 封 · 回信 ${replied7d} 封`}
          </span>
        </div>
        {totalNeedsAttention > 0 && onSelectQueueFilter ? (
          <button
            type="button"
            onClick={() => onSelectQueueFilter('action_needed')}
            className="shrink-0 rounded-md border border-rose-400/40 bg-rose-500/15 px-2 py-0.5 text-[10.5px] font-semibold text-rose-200 hover:bg-rose-500/25"
          >
            筛选下方 {totalNeedsAttention} 位待处理客户
          </button>
        ) : null}
      </div>
    </section>
  );
}
