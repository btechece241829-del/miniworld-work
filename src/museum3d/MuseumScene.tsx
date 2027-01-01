import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { AdaptiveEvents, Environment, Lightformer } from '@react-three/drei';
import * as THREE from 'three';
import { RectAreaLightUniformsLib } from 'three/examples/jsm/lights/RectAreaLightUniformsLib.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import {
  Armchair,
  Bike,
  Car,
  Check,
  Clock,
  Hand,
  Handshake,
  Headphones,
  Heart,
  Home,
  Images,
  Lamp,
  Maximize2,
  Pause,
  PawPrint,
  Play,
  ShieldCheck,
  Disc,
  Moon,
  SlidersHorizontal,
  Sun,
  Ticket,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { LuckyCompanion } from './LuckyCompanion';
import { Artwork, MuseumSettings } from '../types/museum';
import {
  PerfDiagnosticsPanel,
  PerfProbe,
  isPerfDiagnosticsEnabled,
  isPerfDiagnosticsExpanded,
  recordRenderPassStats,
} from '../components/PerfDiagnostics';
import {
  MuseumTicket,
  NearbyCampusTarget,
  ScanOutcome,
  TICKET_TIERS,
  TicketTierId,
  VehicleTelemetry,
  formatCountdown,
  formatDurationLabel,
  generateTicketId,
  getTicketMaxDurationSeconds,
} from '../types/campus';
import {
  CAMPUS_SPAWN_POS,
  CAMPUS_SPAWN_YAW,
  distanceToRoad,
  GATE_Z,
  getCampusZoneLabel,
  getWaterProximity,
  isInsideMuseumBuilding,
  ROAD_WIDTH,
  VEHICLE_SPAWN_POS,
  VEHICLE_SPAWN_YAW,
} from './campusLayout';
import { getGroundHeight, ROOM_ZONES, RoomZone, SeatSpot } from './floorplan';
import {
  detectHardwareCapabilities,
  GRAPHICS_TIER_CYCLE,
  GraphicsQualityConfig,
  GraphicsTier,
  ResolvedGraphicsTier,
  resolveGraphicsQuality,
  stepTierDown,
  stepTierUp,
} from './graphicsQuality';
import { MuseumArchitecture } from './MuseumArchitecture';
import { CampusEnvironment } from './CampusEnvironment';
import { DayNightSystem, type DayNightMode } from './DayNightSystem';
import { CampusVehicle } from './CampusVehicle';
import { CampusSuperbike } from './CampusSuperbike';
import {
  bikeDismountWorldPosition,
  type BikeRiderMotion,
} from './superbikeRiderAttachments';
import {
  createThirdPersonCameraRigState,
  ThirdPersonCameraController,
} from './ThirdPersonCameraController';
import { MuseumNPCs } from './MuseumNPCs';
import { ArtworkExhibits } from './ArtworkExhibits';
import {
  NearbyVisitorTarget,
  PlacedExhibitInfo,
  TouchInputState,
  VisitorCharacter,
} from './VisitorCharacter';
import { RemoteVisitors, SharedLuckyActor } from './RemoteVisitors';
import { ambientAudio, audioGuide } from '../lib/audioGuide';
import { FootstepSurface, spatialAudio } from '../lib/spatialAudio';
import { visitorSync } from '../lib/visitorSync';
import { boardingCabin, isCabinAtPlatform, type WheelRideSeat } from './ferrisWheelLayout';
import {
  SOCIAL_LABELS,
  SocialIncomingRequest,
  SocialOutgoingRequest,
  SocialPreferences,
  SocialSessionState,
} from '../types/social';
import {
  DEFAULT_MALE_APPEARANCE,
  SharedVehicleState,
  VehicleSeatRole,
  VisitorProfile,
} from '../types/visitor';
import { MobileTouchControls } from '../components/MobileTouchControls';
import { TicketPurchaseModal } from '../components/TicketPurchaseModal';
import { TicketPassModal } from '../components/TicketPassModal';
import { TicketScannerModal } from '../components/TicketScannerModal';
import { FestivalModal } from '../components/FestivalModal';
import { FESTIVAL_ORIGIN } from '../types/festivalLayout';
import { djAudio } from '../lib/djAudio';
import { getDJTrack, refreshMusicLibrary, useMusicLibrary } from '../lib/musicLibrary';
import type { DJQueueItem } from '../types/festival';

const TICKET_STORAGE_KEY = 'galerie_visitor_ticket_session_v1';

const OUTDOOR_QUICK_PLACES = [
  { id: 'dj-stage', label: 'DJ Stage', title: 'Festival Stage', pos: [44, 0, 58.4] as [number, number, number], yaw: Math.PI },
  { id: 'wheel', label: 'Wheel', title: 'Observation Wheel', pos: [-42.2, 0, 68] as [number, number, number], yaw: 0 },
  { id: 'garden', label: 'Garden', title: 'Sculpture Garden', pos: [-9.5, 0, 61.5] as [number, number, number], yaw: 0.35 },
] as const;

function loadStoredTicket(): MuseumTicket | null {
  try {
    const raw = window.sessionStorage.getItem(TICKET_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as MuseumTicket;
    return parsed && typeof parsed.id === 'string' ? parsed : null;
  } catch {
    return null;
  }
}

interface MuseumSceneProps {
  artworks: Artwork[];
  settings: MuseumSettings;
  visitorProfile?: VisitorProfile | null;
  active: boolean; // false when welcome screen, pause menu, viewer, or admin modal is open
  paused: boolean;
  resetEntranceNonce?: number;
  resetVisitNonce?: number;
  onTogglePause: () => void;
  onOpenArtwork: (artwork: Artwork) => void;
  onOpenAdmin: () => void;
  onToggleSpotlights: () => void;
  onModalOpenChange?: (open: boolean) => void;
  onTimeExpired?: () => void;
}

/**
 * Smooth hysteresis-based adaptive DPR & tier governor + shadow cadence controller.
 * Avoids knee-jerk oscillation and pixelated resolution flashing during movement.
 */
function AdaptiveQualityController({
  quality,
  isAutoMode,
  maxAutoTier,
  dirLightRef,
  onAdjustDpr,
  onAdjustTier,
}: {
  quality: GraphicsQualityConfig;
  isAutoMode: boolean;
  maxAutoTier: ResolvedGraphicsTier;
  dirLightRef: React.MutableRefObject<THREE.DirectionalLight | null>;
  onAdjustDpr: (next: [number, number]) => void;
  onAdjustTier: (dir: 'down' | 'up') => void;
}) {
  const { gl, camera } = useThree();
  const stateRef = useRef({
    accumMs: 0,
    frames: 0,
    slowSince: 0,
    fastSince: 0,
    lastChangeAt: 0,
    currentDprMax: quality.dpr[1],
    shadowTick: 0,
  });

  useEffect(() => {
    stateRef.current.currentDprMax = quality.dpr[1];
    camera.far = quality.farClip;
    camera.updateProjectionMatrix();

    // Update shadow visibility, softness, and refresh cadence in place (never toggle castShadow on the light to avoid shader recompilation)
    if (dirLightRef.current) {
      dirLightRef.current.shadow.intensity = quality.shadowsEnabled ? 1 : 0;
      dirLightRef.current.shadow.radius = quality.shadowRadius;
    }

    if (!quality.shadowsEnabled) {
      gl.shadowMap.autoUpdate = false;
      gl.shadowMap.needsUpdate = false;
    } else if (quality.shadowUpdateEveryNFrames <= 1) {
      gl.shadowMap.autoUpdate = true;
      gl.shadowMap.needsUpdate = true;
    } else {
      gl.shadowMap.autoUpdate = false;
      gl.shadowMap.needsUpdate = true;
    }
  }, [camera, dirLightRef, gl, quality]);

  useFrame((_, rawDt) => {
    const st = stateRef.current;

    // Shadow map refresh cadence (cuts shadow pass cost by 50–66% on balanced/perf tiers)
    if (quality.shadowsEnabled && quality.shadowUpdateEveryNFrames > 1) {
      st.shadowTick = (st.shadowTick + 1) % quality.shadowUpdateEveryNFrames;
      if (st.shadowTick === 0) {
        gl.shadowMap.needsUpdate = true;
      }
    }

    if (quality.isSoftwareGl || rawDt > 0.25) return;

    const dtMs = rawDt * 1000;
    st.accumMs += dtMs;
    st.frames += 1;
    if (st.frames < 15) return;

    const avgMs = st.accumMs / st.frames;
    st.accumMs = 0;
    st.frames = 0;

    const now = performance.now();
    if (now - st.lastChangeAt < 8000) return;

    const slowThreshold = quality.targetFrameMs * 1.32;
    const fastThreshold = quality.targetFrameMs * 0.85;

    if (avgMs > slowThreshold) {
      st.fastSince = 0;
      if (st.slowSince === 0) {
        st.slowSince = now;
        return;
      }
      if (now - st.slowSince < 3500) return;

      st.slowSince = 0;
      st.lastChangeAt = now;
      const minDpr = quality.dpr[0];
      if (st.currentDprMax > minDpr + 0.04) {
        const step = st.currentDprMax <= 1.05 ? 0.1 : 0.15;
        const nextDpr = Math.max(minDpr, Number((st.currentDprMax - step).toFixed(2)));
        st.currentDprMax = nextDpr;
        onAdjustDpr([minDpr, nextDpr]);
      } else if (isAutoMode && quality.tier !== 'compatibility') {
        onAdjustTier('down');
      }
    } else if (avgMs < fastThreshold) {
      st.slowSince = 0;
      if (st.fastSince === 0) {
        st.fastSince = now;
        return;
      }
      if (now - st.fastSince < 8000) return;

      st.fastSince = 0;
      const minDpr = quality.dpr[0];
      if (st.currentDprMax < quality.dpr[1] - 0.04) {
        st.lastChangeAt = now;
        const step = st.currentDprMax < 1.0 ? 0.1 : 0.15;
        const nextDpr = Math.min(quality.dpr[1], Number((st.currentDprMax + step).toFixed(2)));
        st.currentDprMax = nextDpr;
        onAdjustDpr([minDpr, nextDpr]);
      } else if (isAutoMode && quality.tier !== maxAutoTier) {
        st.lastChangeAt = now;
        onAdjustTier('up');
      }
    } else {
      st.slowSince = 0;
      st.fastSince = 0;
    }
  });

  return null;
}

/**
 * Ultra-subtle architectural photography color grade in linear space.
 * Zero vignette, zero fog, zero grain, zero chromatic aberration — preserves
 * print accuracy inside frames while adding delicate midtone separation and
 * warm shadow poise with neutral highlights.
 */
const FilmicGradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uContrast: { value: 1.045 },
    uSaturation: { value: 1.04 },
    uShadowWarmth: { value: new THREE.Vector3(0.008, 0.002, -0.007) },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uContrast;
    uniform float uSaturation;
    uniform vec3 uShadowWarmth;
    varying vec2 vUv;

    void main() {
      vec4 tex = texture2D(tDiffuse, vUv);
      vec3 c = max(tex.rgb, vec3(0.0));

      // Gentle filmic micro-contrast pivoted around architectural mid-grey
      const float pivot = 0.18;
      vec3 logC = log2(max(c, vec3(1e-4)) / pivot);
      c = pivot * exp2(logC * uContrast);

      // Subtle warm shadow poise that vanishes smoothly into highlights so white mats stay neutral
      float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
      float shadowMask = 1.0 - smoothstep(0.0, 0.48, lum);
      c = max(c + uShadowWarmth * shadowMask * c * 1.4, vec3(0.0));

      // Gentle saturation poise
      float gLum = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c = max(mix(vec3(gLum), c, uSaturation), vec3(0.0));

      gl_FragColor = vec4(c, tex.a);
    }
  `,
};

/**
 * Architectural RectAreaLight ceiling softboxes for elongated soft reflections
 * across honed marble, brass moldings, and anti-reflective artwork glazing.
 */
const SOFTBOX_INTENSITIES = [1.9, 2.4, 2.1, 1.65, 1.65] as const;

function ArchitecturalSoftboxes({ active }: { active: boolean }) {
  const l0 = useRef<THREE.RectAreaLight>(null);
  const l1 = useRef<THREE.RectAreaLight>(null);
  const l2 = useRef<THREE.RectAreaLight>(null);
  const l3 = useRef<THREE.RectAreaLight>(null);
  const l4 = useRef<THREE.RectAreaLight>(null);

  useMemo(() => {
    RectAreaLightUniformsLib.init();
  }, []);

  // Update intensities in place — never mount/unmount rectAreaLights (prevents full-scene PBR shader recompilation)
  useEffect(() => {
    const refs = [l0, l1, l2, l3, l4];
    for (let i = 0; i < refs.length; i++) {
      if (refs[i].current) {
        refs[i].current!.intensity = active ? SOFTBOX_INTENSITIES[i] : 0;
      }
    }
  }, [active]);

  return (
    <group>
      {/* Grand Atrium soaring skylight softbox (7.8m ceiling) */}
      <rectAreaLight
        ref={l0}
        position={[0, 7.55, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        width={7.4}
        height={8.2}
        intensity={active ? SOFTBOX_INTENSITIES[0] : 0}
        color="#DDE7F5"
      />
      {/* Warm reception wall grazing softbox */}
      <rectAreaLight
        ref={l1}
        position={[0, 6.2, 5.2]}
        rotation={[-Math.PI / 2.6, 0, 0]}
        width={6.4}
        height={1.6}
        intensity={active ? SOFTBOX_INTENSITIES[1] : 0}
        color="#FFD8A2"
      />
      {/* Wing II elevated skylight softbox (7.0m ceiling) */}
      <rectAreaLight
        ref={l2}
        position={[0, 6.75, -21.0]}
        rotation={[-Math.PI / 2, 0, 0]}
        width={9.0}
        height={6.2}
        intensity={active ? SOFTBOX_INTENSITIES[2] : 0}
        color="#E6DFD2"
      />
      {/* Wing I & Wing III soft overhead diffusers (6.0m ceilings) */}
      <rectAreaLight
        ref={l3}
        position={[-17.5, 5.8, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        width={7.6}
        height={3.6}
        intensity={active ? SOFTBOX_INTENSITIES[3] : 0}
        color="#FFE2BC"
      />
      <rectAreaLight
        ref={l4}
        position={[17.5, 5.8, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        width={7.6}
        height={3.6}
        intensity={active ? SOFTBOX_INTENSITIES[4] : 0}
        color="#FFE2BC"
      />
    </group>
  );
}

/**
 * Luxury architectural-photography post-processing with real hardware MSAA:
 * allocated ONCE per session and bypassed/toggled in place to prevent stalls when switching tiers.
 */
function ArchitecturalPostFX({
  enabled,
  useBloom,
  msaaSamples,
}: {
  enabled: boolean;
  useBloom: boolean;
  msaaSamples: number;
}) {
  const { gl, scene, camera, size } = useThree();
  const composerRef = useRef<EffectComposer | null>(null);
  const bloomRef = useRef<UnrealBloomPass | null>(null);
  const rtRef = useRef<THREE.WebGLRenderTarget | null>(null);
  const sceneStatsRef = useRef({ calls: 0, tris: 0 });
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;
  const lockedMsaaRef = useRef(msaaSamples);

  // Allocate EffectComposer + UnrealBloomPass + grade passes ONCE per session
  useEffect(() => {
    const pr = gl.getPixelRatio();
    const w = Math.max(1, Math.floor(size.width * pr));
    const h = Math.max(1, Math.floor(size.height * pr));

    // Restore real hardware MSAA (EffectComposer defaults to samples=0 which bypasses Canvas antialias)
    const maxSamples = gl.capabilities.isWebGL2 ? gl.capabilities.maxSamples : 0;
    const effectiveSamples = Math.min(lockedMsaaRef.current, maxSamples);

    const renderTarget = new THREE.WebGLRenderTarget(w, h, {
      type: THREE.HalfFloatType,
      samples: effectiveSamples,
      depthBuffer: true,
      stencilBuffer: false,
    });
    rtRef.current = renderTarget;

    const composer = new EffectComposer(gl, renderTarget);
    composer.setPixelRatio(pr);
    composer.setSize(size.width, size.height);
    const renderPass = new RenderPass(scene, camera);
    const origRenderPassRender = renderPass.render.bind(renderPass);
    const sceneStats = { calls: 0, tris: 0 };
    renderPass.render = (renderer, writeBuffer, readBuffer, deltaTime, maskActive) => {
      if (isPerfDiagnosticsExpanded()) {
        const beforeCalls = renderer.info.render.calls;
        const beforeTris = renderer.info.render.triangles;
        origRenderPassRender(renderer, writeBuffer, readBuffer, deltaTime, maskActive);
        sceneStats.calls = renderer.info.render.calls - beforeCalls;
        sceneStats.tris = renderer.info.render.triangles - beforeTris;
      } else {
        origRenderPassRender(renderer, writeBuffer, readBuffer, deltaTime, maskActive);
      }
    };
    composer.addPass(renderPass);
    sceneStatsRef.current = sceneStats;

    const bloom = new UnrealBloomPass(
      new THREE.Vector2(Math.max(1, size.width / 2), Math.max(1, size.height / 2)),
      0.10, // ultra-delicate halation strictly on recessed warm LEDs
      0.32, // crisp soft radius
      1.20  // high threshold so white mats & marble never wash out
    );
    bloom.enabled = useBloom;
    composer.addPass(bloom);
    bloomRef.current = bloom;

    const gradePass = new ShaderPass(FilmicGradeShader);
    composer.addPass(gradePass);

    composer.addPass(new OutputPass());
    composerRef.current = composer;

    return () => {
      gl.info.autoReset = true;
      composer.dispose();
      bloom.dispose();
      renderTarget.dispose();
      composerRef.current = null;
      bloomRef.current = null;
      rtRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gl, scene, camera]);

  // Toggle bloom pass in place without rebuilding the composer
  useEffect(() => {
    if (bloomRef.current) {
      bloomRef.current.enabled = useBloom;
    }
  }, [useBloom]);

  useEffect(() => {
    if (!composerRef.current) return;
    const pr = gl.getPixelRatio();
    composerRef.current.setPixelRatio(pr);
    composerRef.current.setSize(size.width, size.height);
    if (bloomRef.current) {
      bloomRef.current.resolution.set(Math.max(1, size.width / 2), Math.max(1, size.height / 2));
    }
  }, [gl, size.width, size.height]);

  useFrame(() => {
    const collectStats = isPerfDiagnosticsExpanded();
    if (enabledRef.current && composerRef.current) {
      if (collectStats) {
        gl.info.autoReset = false;
        gl.info.reset();
        composerRef.current.render();
        const totalCalls = gl.info.render.calls;
        const totalTris = gl.info.render.triangles;
        const st = sceneStatsRef.current;
        recordRenderPassStats(
          st.calls > 0 ? st.calls : totalCalls,
          st.tris > 0 ? st.tris : totalTris,
          totalCalls,
          totalTris,
          true
        );
      } else {
        if (!gl.info.autoReset) gl.info.autoReset = true;
        composerRef.current.render();
      }
    } else {
      // Direct native render when PostFX is toggled off in Performance/Compatibility tiers
      if (collectStats) {
        gl.info.autoReset = false;
        gl.info.reset();
        gl.render(scene, camera);
        recordRenderPassStats(
          gl.info.render.calls,
          gl.info.render.triangles,
          gl.info.render.calls,
          gl.info.render.triangles,
          false
        );
      } else {
        if (!gl.info.autoReset) gl.info.autoReset = true;
        gl.render(scene, camera);
      }
    }
  }, 1);

  return null;
}

/**
 * Fires once when the very first WebGL frame finishes rendering inside Canvas,
 * triggering smooth veil fade-out and deferred background system mounting.
 */
function FirstFrameNotifier({ onFirstFrame }: { onFirstFrame: () => void }) {
  const firedRef = useRef(false);
  useFrame(() => {
    if (!firedRef.current) {
      firedRef.current = true;
      onFirstFrame();
    }
  });
  return null;
}

/**
 * Runs once behind the loading veil after every progressive campus chunk is mounted,
 * asynchronously compiling remaining shaders and painting two settle frames before reveal.
 */
function SceneWarmupPass({
  readyToWarm,
  onWarmupDone,
}: {
  readyToWarm: boolean;
  onWarmupDone: () => void;
}) {
  const { gl, scene, camera } = useThree();
  const startedRef = useRef(false);

  useEffect(() => {
    if (!readyToWarm || startedRef.current) return;
    startedRef.current = true;
    let cancelled = false;
    let raf1 = 0;
    let raf2 = 0;

    const finish = () => {
      if (cancelled) return;
      raf1 = window.requestAnimationFrame(() => {
        if (cancelled) return;
        raf2 = window.requestAnimationFrame(() => {
          if (!cancelled) onWarmupDone();
        });
      });
    };

    const rendererWithAsync = gl as THREE.WebGLRenderer & {
      compileAsync?: (s: THREE.Scene, c: THREE.Camera) => Promise<unknown>;
    };
    if (typeof rendererWithAsync.compileAsync === 'function') {
      rendererWithAsync.compileAsync(scene, camera).catch(() => {}).finally(finish);
    } else {
      finish();
    }

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(raf1);
      window.cancelAnimationFrame(raf2);
    };
  }, [readyToWarm, gl, scene, camera, onWarmupDone]);

  return null;
}

/**
 * Lightweight frame driver coupling live player/vehicle motion and location
 * to the procedural spatial Web Audio engine (zero React re-renders per frame).
 */
function SpatialAudioController({
  playerPosRef,
  vehicleSpeedRef,
  vehicleDriftRef,
  isDriving,
}: {
  playerPosRef: React.MutableRefObject<{ x: number; z: number; yaw: number }>;
  vehicleSpeedRef: React.MutableRefObject<number>;
  vehicleDriftRef: React.MutableRefObject<number>;
  isDriving: boolean;
}) {
  const lastPxRef = useRef(playerPosRef.current.x);
  const lastPzRef = useRef(playerPosRef.current.z);
  const stepDistRef = useRef(0);

  useFrame((state, rawDt) => {
    const dt = Math.min(0.05, Math.max(0.001, rawDt));
    const px = playerPosRef.current.x;
    const pz = playerPosRef.current.z;
    const indoors = isInsideMuseumBuilding(px, pz);

    spatialAudio.updateContinuous({
      time: state.clock.elapsedTime,
      isDriving,
      vehicleSpeed: vehicleSpeedRef.current,
      isIndoors: indoors,
      waterProximity: indoors ? 0 : getWaterProximity(px, pz),
      driftIntensity: vehicleDriftRef.current,
    });

    if (!isDriving) {
      const dist = Math.hypot(px - lastPxRef.current, pz - lastPzRef.current);
      if (dist > 0.001 && dist < 1.2) {
        stepDistRef.current += dist;
        const speed = dist / dt;
        const stride = speed > 3.6 ? 0.96 : 0.74;
        if (stepDistRef.current >= stride) {
          stepDistRef.current -= stride;
          let surface: FootstepSurface = 'grass';
          if (indoors) {
            surface = 'marble';
          } else if (pz >= 9 && pz <= 25 && Math.abs(px) <= 21) {
            surface = 'stone';
          } else if (pz >= 79 && pz <= 106 && Math.abs(px) <= 26) {
            surface = 'asphalt';
          } else if (distanceToRoad(px, pz) < ROAD_WIDTH * 0.5 + 2.5) {
            surface = 'asphalt';
          }
          spatialAudio.playFootstep(surface, speed > 3.6);
        }
      }
    }
    lastPxRef.current = px;
    lastPzRef.current = pz;
  });

  return null;
}

export function MuseumScene({
  artworks,
  settings,
  visitorProfile = null,
  active,
  paused,
  resetEntranceNonce = 0,
  resetVisitNonce = 0,
  onTogglePause,
  onOpenArtwork,
  onOpenAdmin,
  onToggleSpotlights,
  onModalOpenChange,
  onTimeExpired,
}: MuseumSceneProps) {
  const hwCaps = useMemo(() => detectHardwareCapabilities(), []);
  // Session-locked GPU allocation budgets — computed ONCE on mount so switching graphics tiers never reallocates PMREM, shadow maps, RectAreaLights, or EffectComposer
  const sessionBudgets = useMemo(() => {
    const base = resolveGraphicsQuality(hwCaps.recommendedTier, hwCaps);
    // Keep post-processing and auxiliary softbox allocations off balanced
    // hardware. Balanced is the common integrated-GPU path; those effects are
    // only worth allocating when the detector has identified a high/ultra GPU.
    const capableGpu = hwCaps.recommendedTier === 'ultra' || hwCaps.recommendedTier === 'high';
    return {
      shadowsEnabled: base.shadowsEnabled,
      shadowMapSize: base.shadowMapSize,
      envResolution: base.envResolution,
      allocateSoftboxes: capableGpu,
      allocatePostFX: capableGpu,
      msaaSamples: Math.max(0, base.msaaSamples),
    };
  }, [hwCaps]);
  const dirLightRef = useRef<THREE.DirectionalLight | null>(null);
  const hemisphereLightRef = useRef<THREE.HemisphereLight | null>(null);
  const fillLightRef = useRef<THREE.DirectionalLight | null>(null);
  const [dayNightMode, setDayNightMode] = useState<DayNightMode>('auto');

  const [qualityTier, setQualityTier] = useState<GraphicsTier>('auto');
  const [autoTierOverride, setAutoTierOverride] = useState<ResolvedGraphicsTier | null>(null);
  const effectiveRequestedTier: GraphicsTier =
    qualityTier === 'auto' && autoTierOverride ? autoTierOverride : qualityTier;
  const quality = useMemo(
    () => resolveGraphicsQuality(effectiveRequestedTier, hwCaps),
    [effectiveRequestedTier, hwCaps]
  );

  const [dpr, setDpr] = useState<[number, number]>(quality.dpr);
  useEffect(() => {
    setDpr(quality.dpr);
  }, [quality.dpr]);

  const handleAdaptiveTier = useCallback(
    (dir: 'down' | 'up') => {
      setAutoTierOverride((cur) => {
        const active = cur ?? hwCaps.recommendedTier;
        return dir === 'down' ? stepTierDown(active) : stepTierUp(active, hwCaps.recommendedTier);
      });
    },
    [hwCaps.recommendedTier]
  );

  const cycleQuality = () => {
    setAutoTierOverride(null);
    setQualityTier((prev) => {
      const idx = GRAPHICS_TIER_CYCLE.indexOf(prev);
      return GRAPHICS_TIER_CYCLE[(idx + 1) % GRAPHICS_TIER_CYCLE.length];
    });
  };

  const cycleDayNight = () => {
    const next = dayNightMode === 'auto' ? 'day' : dayNightMode === 'day' ? 'night' : 'auto';
    // The server owns this world setting and broadcasts it to every visitor.
    // Do not keep a private local-only sky mode.
    visitorSync.setSkyMode(next);
  };

  // --- Campus, Ticketing, Vehicle & Verification State Machine ---
  const [ticket, setTicket] = useState<MuseumTicket | null>(() => loadStoredTicket());
  const [gateOpen, setGateOpen] = useState<boolean>(() => {
    const stored = loadStoredTicket();
    return stored?.status === 'used';
  });
  const [lastScanOutcome, setLastScanOutcome] = useState<ScanOutcome>('idle');
  const hasEnteredMuseumRef = useRef<boolean>(loadStoredTicket()?.status === 'used');
  const enteredTicketIdRef = useRef<string | null>(
    (() => {
      const stored = loadStoredTicket();
      return stored && stored.enteredAt ? stored.id : null;
    })()
  );
  const expiredHandledRef = useRef<string | null>(null);
  const lastWarnedRef = useRef<{ ticketId: string | null; at60: boolean; at30: boolean }>({
    ticketId: null,
    at60: false,
    at30: false,
  });
  const [remainingSeconds, setRemainingSeconds] = useState<number | null>(null);
  const [isDriving, setIsDriving] = useState(false);
  const [vehicleRole, setVehicleRole] = useState<VehicleSeatRole>('none');
  const [activeVehicleKind, setActiveVehicleKind] = useState<'none' | 'car' | 'bike'>('none');
  const [sharedVehicle, setSharedVehicle] = useState<SharedVehicleState>(() => ({ ...visitorSync.vehicleState }));
  const [sharedBike, setSharedBike] = useState<SharedVehicleState>(() => ({ ...visitorSync.bikeState }));
  const [onlineCount, setOnlineCount] = useState(1);
  const [connectionStatus, setConnectionStatus] = useState<'connecting' | 'connected' | 'reconnecting'>('connecting');
  const [wheelAvailability, setWheelAvailability] = useState(() => ({ ...visitorSync.wheelAvailability }));
  const [waveNonce, setWaveNonce] = useState(0);
  const [nearbyVisitor, setNearbyVisitor] = useState<NearbyVisitorTarget | null>(null);
  const [incomingSocial, setIncomingSocial] = useState<SocialIncomingRequest | null>(null);
  const [outgoingSocial, setOutgoingSocial] = useState<SocialOutgoingRequest | null>(null);
  const [activeSocial, setActiveSocial] = useState<SocialSessionState | null>(null);
  const [socialPrefs, setSocialPrefs] = useState<SocialPreferences>(() => ({
    ...visitorSync.socialPrefs,
    allowRomantic: true,
  }));
  const [arrivedAtDropoff, setArrivedAtDropoff] = useState(false);
  const [vehicleTelemetry, setVehicleTelemetry] = useState<VehicleTelemetry>({
    speedKmh: 0,
    gear: 'P',
    headlightsOn: true,
  });
  const [campusZone, setCampusZone] = useState<{ code: string; title: string } | null>(
    getCampusZoneLabel(CAMPUS_SPAWN_POS[0], CAMPUS_SPAWN_POS[2])
  );
  const [nearbyCampus, setNearbyCampus] = useState<NearbyCampusTarget>(null);
  const [showTicketModal, setShowTicketModal] = useState(false);
  const [showWheelTicket, setShowWheelTicket] = useState(false);
  const [wheelPass, setWheelPass] = useState(false);
  const [showPassModal, setShowPassModal] = useState(false);
  const [showScannerModal, setShowScannerModal] = useState(false);
  const [showFestivalModal, setShowFestivalModal] = useState(false);
  const [audioMode, setAudioMode] = useState<'shared' | 'personal'>('shared');
  const [djState, setDjState] = useState<{
    currentTrackId: string;
    isPlaying: boolean;
    controllerId: string | null;
    controllerName: string | null;
    queue: DJQueueItem[];
  }>(() => ({ ...visitorSync.djState }));
  const [isNearIndoors, setIsNearIndoors] = useState(false);
  const perfEnabled = useMemo(() => isPerfDiagnosticsEnabled(), []);
  const isDancing = false;
  const djPlayingRef = useRef<{ trackId: string; playing: boolean }>({ trackId: '', playing: false });
  const djClockRef = useRef('');
  const musicLibrary = useMusicLibrary();
  useEffect(() => {
    if (!visitorSync.socialPrefs.allowRomantic) {
      visitorSync.setSocialPrefs({ ...visitorSync.socialPrefs, allowRomantic: true });
    }
  }, []);
  useEffect(() => {
    const active = djPlayingRef.current.trackId;
    if (musicLibrary.loaded && active && !getDJTrack(active)) {
      djAudio.stop();
      djPlayingRef.current = { trackId: '', playing: false };
      if (audioModeRef.current === 'personal') setDjState(prev => ({ ...prev, currentTrackId: '', isPlaying: false }));
    }
  }, [musicLibrary]);
  const startLocalDJTrack = useCallback((id: string, offsetSeconds = 0) => {
    djPlayingRef.current = { trackId: id, playing: true };
    const start = () => {
      const track = getDJTrack(id);
      if (track && djPlayingRef.current.playing && djPlayingRef.current.trackId === id) {
        djAudio.playTrack(track.id, track.bpm, track.audioUrl, offsetSeconds);
      }
    };
    if (getDJTrack(id)) start();
    else void refreshMusicLibrary().then(start).catch(() => {});
  }, []);
  const audioModeRef = useRef<'shared' | 'personal'>('shared');
  audioModeRef.current = audioMode;
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [firstFrameReady, setFirstFrameReady] = useState(false);
  const [entryVeilCleared, setEntryVeilCleared] = useState(false);
  const [bootStage, setBootStage] = useState<0 | 1 | 2 | 3 | 4>(0);
  const [artworkStreamRatio, setArtworkStreamRatio] = useState(0);
  const [artworksTimedOut, setArtworksTimedOut] = useState(false);
  const [waterReady, setWaterReady] = useState(false);
  const [waterReflectionReady, setWaterReflectionReady] = useState(false);
  const [treesRatio, setTreesRatio] = useState(0);
  const [gardensRatio, setGardensRatio] = useState(0);
  const [streamComplete, setStreamComplete] = useState(false);
  const [warmupComplete, setWarmupComplete] = useState(false);

  const handleFirstFrame = useCallback(() => {
    setFirstFrameReady(true);
  }, []);
  const handleArtworkProgress = useCallback((loaded: number, total: number) => {
    setArtworkStreamRatio(total > 0 ? Math.min(1, loaded / total) : 1);
  }, []);
  const handleWaterReady = useCallback(() => {
    setWaterReady(true);
  }, []);
  const handleWaterReflectionReady = useCallback(() => {
    setWaterReflectionReady(true);
  }, []);
  const handleTreesProgress = useCallback((ratio: number) => {
    setTreesRatio(Math.min(1, Math.max(0, ratio)));
  }, []);
  const handleTreesReady = useCallback(() => {
    setTreesRatio(1);
    setBootStage((s) => (s < 3 ? 3 : s));
  }, []);
  const handleGardensProgress = useCallback((ratio: number) => {
    setGardensRatio(Math.min(1, Math.max(0, ratio)));
  }, []);
  const handleGardensReady = useCallback(() => {
    setGardensRatio(1);
    setBootStage((s) => (s < 4 ? 4 : s));
  }, []);
  const handleWarmupDone = useCallback(() => {
    setWarmupComplete(true);
  }, []);

  // Stage 0 -> 1: start artwork & water streaming right after first frame paints behind the veil
  useEffect(() => {
    if (!firstFrameReady || bootStage !== 0) return;
    const raf = window.requestAnimationFrame(() => {
      setBootStage((s) => (s < 1 ? 1 : s));
    });
    return () => window.cancelAnimationFrame(raf);
  }, [firstFrameReady, bootStage]);

  // Stage 1 -> 2: advance to trees as soon as water mounts (artworks continue streaming behind the veil)
  useEffect(() => {
    if (bootStage !== 1) return;
    const advance = () => setBootStage((s) => (s < 2 ? 2 : s));
    if (waterReady) {
      const raf = window.requestAnimationFrame(advance);
      return () => window.cancelAnimationFrame(raf);
    }
    const fallback = window.setTimeout(advance, 650);
    return () => window.clearTimeout(fallback);
  }, [bootStage, waterReady]);

  // Safety fallback timers so later stages can never stall even on very slow devices
  useEffect(() => {
    if (bootStage === 2) {
      const t = window.setTimeout(() => setBootStage((s) => (s < 3 ? 3 : s)), 3000);
      return () => window.clearTimeout(t);
    }
    if (bootStage === 3) {
      const t = window.setTimeout(() => setBootStage((s) => (s < 4 ? 4 : s)), 2600);
      return () => window.clearTimeout(t);
    }
    if (bootStage === 4 && !streamComplete) {
      let raf = 0;
      const t = window.setTimeout(() => {
        raf = window.requestAnimationFrame(() => setStreamComplete(true));
      }, 240);
      return () => {
        window.clearTimeout(t);
        window.cancelAnimationFrame(raf);
      };
    }
  }, [bootStage, streamComplete]);

  // Do not let an unreachable external image host hold the loading screen indefinitely
  useEffect(() => {
    if (bootStage < 4 || artworkStreamRatio >= 1) return;
    const t = window.setTimeout(() => setArtworksTimedOut(true), 6000);
    return () => window.clearTimeout(t);
  }, [bootStage, artworkStreamRatio]);

  // Hard safety fallback so the veil can never lock out the visitor on any device
  useEffect(() => {
    if (!firstFrameReady || entryVeilCleared) return;
    const t = window.setTimeout(() => setEntryVeilCleared(true), 15000);
    return () => window.clearTimeout(t);
  }, [firstFrameReady, entryVeilCleared]);

  const allAssetsReady =
    streamComplete &&
    treesRatio >= 1 &&
    gardensRatio >= 1 &&
    waterReflectionReady &&
    (artworkStreamRatio >= 1 || artworksTimedOut);

  // Reveal the museum & character only after every layer, reflection & async shader warmup has finished
  useEffect(() => {
    if (!warmupComplete || entryVeilCleared) return;
    let raf = 0;
    const t = window.setTimeout(() => {
      raf = window.requestAnimationFrame(() => setEntryVeilCleared(true));
    }, 80);
    return () => {
      window.clearTimeout(t);
      window.cancelAnimationFrame(raf);
    };
  }, [warmupComplete, entryVeilCleared]);

  const rawStreamPercent =
    (firstFrameReady ? 14 : 6) +
    (bootStage >= 1 ? 8 : 0) +
    (waterReady ? 8 : 0) +
    (waterReflectionReady ? 8 : 0) +
    artworkStreamRatio * 20 +
    treesRatio * 20 +
    gardensRatio * 12 +
    (streamComplete ? 5 : 0) +
    (warmupComplete ? 5 : 0);
  const streamPercent = Math.min(
    100,
    Math.round(warmupComplete ? 100 : allAssetsReady ? Math.max(95, rawStreamPercent) : Math.min(94, rawStreamPercent))
  );
  const streamLabel = !firstFrameReady
    ? 'Preparing architecture, lighting & grounds…'
    : bootStage < 1
      ? 'Opening the gallery grounds…'
      : !waterReady
        ? 'Filling reflecting pools & fountains…'
        : bootStage < 3 && treesRatio < 1
          ? 'Growing avenue canopy & courtyard trees…'
          : bootStage < 4 && gardensRatio < 1
            ? 'Landscaping gardens & stone pathways…'
            : artworkStreamRatio < 1 && !artworksTimedOut
              ? 'Loading gallery photographs…'
              : !streamComplete
                ? 'Waking campus wildlife & evening stage…'
                : !waterReflectionReady
                  ? 'Baking water reflections…'
                  : !warmupComplete
                    ? 'Compiling shaders & preparing smooth frame…'
                    : 'Ready';
  const [exitVehicleEvent, setExitVehicleEvent] = useState<{
    pos: [number, number, number];
    yaw: number;
    nonce: number;
  } | null>(null);
  const [vehicleResetNonce, setVehicleResetNonce] = useState(0);
  const [ticketHandoverNonce, setTicketHandoverNonce] = useState(0);
  const [sfxOn, setSfxOn] = useState(spatialAudio.isEnabled());
  const [sfxVol, setSfxVol] = useState(spatialAudio.getMasterVolume());

  const vehiclePosRef = useRef({
    x: VEHICLE_SPAWN_POS[0],
    z: VEHICLE_SPAWN_POS[2],
    yaw: VEHICLE_SPAWN_YAW,
  });
  const bikePosRef = useRef({ x: 12.5, z: 98.5, yaw: 0 });
  const bikeRiderSeatAnchorRef = useRef<THREE.Group>(null);
  const bikeRiderAttachmentPointsRef = useRef<THREE.Group>(null);
  const bikeRiderMotionRef = useRef<BikeRiderMotion>({ speed: 0, steering: 0, braking: false });
  const cameraRigRef = useRef(createThirdPersonCameraRigState());
  const vehicleSpeedRef = useRef(0);
  const vehicleDriftRef = useRef(0);
  const playerPosRef = useRef({
    x: CAMPUS_SPAWN_POS[0],
    z: CAMPUS_SPAWN_POS[2],
    yaw: CAMPUS_SPAWN_YAW,
  });

  // Unlock procedural Web Audio safely on first pointer/keyboard interaction
  useEffect(() => {
    const unlock = () => {
      if (spatialAudio.isEnabled()) spatialAudio.ensureInitialized();
      // Browser autoplay policies require a user gesture before remote DJ audio
      // can start. Re-sync the current server track at the shared clock as soon
      // as that first gesture arrives, so every visitor can hear the same set.
      djAudio.initialize();
      const shared = visitorSync.djState;
      if (audioModeRef.current === 'shared' && shared.isPlaying && shared.currentTrackId) {
        const elapsed = shared.playbackStartedAt
          ? Math.max(0, (Date.now() + visitorSync.serverClockOffsetMs - shared.playbackStartedAt) / 1000)
          : 0;
        startLocalDJTrack(shared.currentTrackId, (shared.playbackOffset ?? 0) + elapsed);
      }
    };
    window.addEventListener('pointerdown', unlock, { once: true });
    window.addEventListener('keydown', unlock, { once: true });
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, [startLocalDJTrack]);

  // Notify parent when any campus modal opens so keyboard shortcuts don't hijack Escape
  const anyCampusModalOpen = showTicketModal || showPassModal || showScannerModal || showWheelTicket;
  useEffect(() => {
    if (!showWheelTicket) return;
    const close = (event: KeyboardEvent) => { if (event.key === 'Escape') setShowWheelTicket(false); };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [showWheelTicket]);
  useEffect(() => {
    onModalOpenChange?.(anyCampusModalOpen);
  }, [anyCampusModalOpen, onModalOpenChange]);

  // Persist ticket per independent guest session (sessionStorage)
  useEffect(() => {
    try {
      if (ticket) {
        window.sessionStorage.setItem(TICKET_STORAGE_KEY, JSON.stringify(ticket));
      } else {
        window.sessionStorage.removeItem(TICKET_STORAGE_KEY);
      }
    } catch {
      // ignore storage quota errors
    }
  }, [ticket]);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => {
      setToastMsg((cur) => (cur === msg ? null : cur));
    }, 3400);
  }, []);

  // Connect real-time multi-visitor WebSocket session once visitor completes Character Selection
  useEffect(() => {
    if (!visitorProfile) return;
    setConnectionStatus(visitorSync.isConnected ? 'connected' : 'connecting');
    const unsub = visitorSync.subscribe((ev) => {
      if (ev.type === 'count') {
        setOnlineCount(ev.count);
      } else if (ev.type === 'connected') {
        setConnectionStatus('connected');
      } else if (ev.type === 'world:sky') {
        setDayNightMode(ev.mode);
      } else if (ev.type === 'lucky:shared') {
        setLuckyControllerId(ev.controllerId);
        if (ev.state) setLuckyMode(ev.state.mode);
        if (ev.controllerId === visitorProfile.id) {
          if (ev.action === 'come') setLuckyComeNonce((n) => n + 1);
          if (ev.action === 'pet') setLuckyPetNonce((n) => n + 1);
        }
      } else if (ev.type === 'disconnected') {
        setConnectionStatus('reconnecting');
        setOnlineCount(1);
        setLuckyControllerId(null);
        setIncomingSocial(null);
        setOutgoingSocial(null);
        setActiveSocial(null);
        setIsDriving(false);
        setVehicleRole('none');
        setActiveVehicleKind('none');
        setSharedVehicle({ ...visitorSync.vehicleState });
        setSharedBike({ ...visitorSync.bikeState });
        setNearbyVisitor(null);
        wheelBoardPendingRef.current = false;
        setWheelRide(null);
      } else if (ev.type === 'vehicle:state') {
        setSharedVehicle({ ...ev.vehicle });
      } else if (ev.type === 'vehicle:entered') {
        setSharedVehicle({ ...ev.vehicle });
        setVehicleRole(ev.role);
        setActiveVehicleKind('car');
        setIsDriving(true);
        setNearbyCampus(null);
        setNearbyVisitor(null);
        visitorSync.cancelActiveSocial();
      } else if (ev.type === 'vehicle:denied') {
        setIsDriving(false);
        setVehicleRole('none');
        setActiveVehicleKind('none');
        showToast(ev.reason);
      } else if (ev.type === 'bike:state') {
        setSharedBike({ ...ev.vehicle });
      } else if (ev.type === 'bike:entered') {
        setSharedBike({ ...ev.vehicle });
        setVehicleRole(ev.role);
        setActiveVehicleKind('bike');
        setIsDriving(true);
        setNearbyCampus(null);
        setNearbyVisitor(null);
        visitorSync.cancelActiveSocial();
      } else if (ev.type === 'bike:denied') {
        setIsDriving(false);
        setVehicleRole('none');
        setActiveVehicleKind('none');
        showToast(ev.reason);
      } else if (ev.type === 'wheel:entered') {
        wheelBoardPendingRef.current = false;
        setWheelRide(ev.ride);
        setWheelPass(false);
        showToast(`Cabin ${ev.ride.cabin + 1} · Seat ${ev.ride.seat + 1} of 2 allocated. Enjoy the ride!`);
      } else if (ev.type === 'wheel:state') {
        setWheelAvailability({ occupied: ev.occupied, available: ev.available, total: ev.total, cabins: ev.cabins });
      } else if (ev.type === 'wheel:denied') {
        wheelBoardPendingRef.current = false;
        showToast(ev.reason);
      } else if (ev.type === 'wheel:exited') {
        setWheelRide(null);
      } else if (ev.type === 'visitor:wave') {
        if (ev.targetId && ev.targetId === visitorProfile.id && ev.fromName) {
          showToast(`${ev.fromName} waved at you`);
        }
      } else if (ev.type === 'social:incoming') {
        setIncomingSocial(ev.request);
      } else if (ev.type === 'social:outgoing') {
        setOutgoingSocial(ev.request);
      } else if (ev.type === 'social:request_closed') {
        setIncomingSocial((cur) => (cur?.requestId === ev.requestId ? null : cur));
        setOutgoingSocial((cur) => (cur?.requestId === ev.requestId ? null : cur));
      } else if (ev.type === 'social:started') {
        if (
          ev.session.initiatorId === visitorProfile.id ||
          ev.session.partnerId === visitorProfile.id
        ) {
          setActiveSocial(ev.session);
          setIncomingSocial(null);
          setOutgoingSocial(null);
        }
      } else if (ev.type === 'social:ended') {
        setActiveSocial((cur) => (cur?.sessionId === ev.sessionId ? null : cur));
      } else if (ev.type === 'social:notice') {
        showToast(ev.message);
      } else if (ev.type === 'social:prefs') {
        setSocialPrefs({ ...ev.prefs, allowRomantic: true });
      } else if (ev.type === 'dj:state') {
        setDjState({ ...ev.dj });
        if (audioModeRef.current === 'shared') {
          const clock = `${ev.dj.currentTrackId}:${ev.dj.playbackStartedAt}:${ev.dj.playbackOffset ?? 0}`;
          const elapsed = ev.dj.playbackStartedAt ? Math.max(0, (Date.now() + visitorSync.serverClockOffsetMs - ev.dj.playbackStartedAt) / 1000) : 0;
          const seconds = (ev.dj.playbackOffset ?? 0) + elapsed;
          if (ev.dj.isPlaying) {
            if (
              !djPlayingRef.current.playing ||
              djPlayingRef.current.trackId !== ev.dj.currentTrackId
            ) {
              startLocalDJTrack(ev.dj.currentTrackId, seconds);
            } else if (clock !== djClockRef.current) djAudio.seek(seconds);
          } else if (djPlayingRef.current.playing) {
            djAudio.stop();
            djPlayingRef.current.playing = false;
            if (ev.dj.currentTrackId) djAudio.seek(seconds);
          } else if (ev.dj.currentTrackId && clock !== djClockRef.current && djPlayingRef.current.trackId === ev.dj.currentTrackId) {
            djAudio.seek(seconds);
          }
          djClockRef.current = clock;
        }
      } else if (ev.type === 'dj:fx') {
        djAudio.triggerSoundEffect(ev.fx);
      } else if (ev.type === 'dj:denied') {
        showToast(ev.reason);
      }
    });
    // Subscribe before connect: an already-open gallery socket emits `connected`
    // synchronously when the visitor joins, so attaching afterwards can leave the
    // status plaque stuck on CONNECTING even though multiplayer is healthy.
    visitorSync.connect(visitorProfile, {
      x: playerPosRef.current.x,
      y: 0,
      z: playerPosRef.current.z,
      yaw: playerPosRef.current.yaw,
    });
    return () => {
      unsub();
      djAudio.stop();
      visitorSync.disconnect();
    };
  }, [visitorProfile?.id, showToast]);

  // Push live appearance/displayName changes to other connected visitors without reconnecting
  useEffect(() => {
    if (!visitorProfile || !visitorSync.isConnected) return;
    visitorSync.updateProfile(visitorProfile.displayName, visitorProfile.appearance);
  }, [visitorProfile?.displayName, visitorProfile?.appearance]);

  // Capture Escape when a social interaction or invitation is active so it cancels cleanly without opening Pause Menu
  useEffect(() => {
    if (!activeSocial && !outgoingSocial && !incomingSocial) return;
    const onEscSocial = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (activeSocial) {
        visitorSync.cancelActiveSocial();
      } else if (outgoingSocial) {
        visitorSync.respondSocialRequest(outgoingSocial.requestId, 'cancel');
      } else if (incomingSocial) {
        visitorSync.respondSocialRequest(incomingSocial.requestId, 'decline');
      }
    };
    window.addEventListener('keydown', onEscSocial, { capture: true });
    return () => window.removeEventListener('keydown', onEscSocial, { capture: true });
  }, [activeSocial, outgoingSocial, incomingSocial]);

  const [currentRoom, setCurrentRoom] = useState<RoomZone>(ROOM_ZONES[0]);
  const [nearbyArtworkId, setNearbyArtworkId] = useState<string | null>(null);
  const [nearbySeat, setNearbySeat] = useState<SeatSpot | null>(null);
  const [seatedOn, setSeatedOn] = useState<SeatSpot | null>(null);
  const [requestedSeat, setRequestedSeat] = useState<{ seat: SeatSpot; nonce: number } | null>(null);
  const [standUpNonce, setStandUpNonce] = useState(0);
  const [luckyMode, setLuckyMode] = useState<'follow' | 'sit'>('follow');
  const [luckyControllerId, setLuckyControllerId] = useState<string | null>(visitorSync.luckyControllerId);
  const [luckyComeNonce, setLuckyComeNonce] = useState(0);
  const [luckyPetNonce, setLuckyPetNonce] = useState(0);
  const [showHudDrawer, setShowHudDrawer] = useState(false);
  const [showNameplates, setShowNameplates] = useState(() => localStorage.getItem('miniworld-nameplates') !== 'off');
  useEffect(() => {
    localStorage.setItem('miniworld-nameplates', showNameplates ? 'on' : 'off');
  }, [showNameplates]);
  const [exhibits, setExhibits] = useState<PlacedExhibitInfo[]>([]);
  const [musicOn, setMusicOn] = useState(ambientAudio.isPlaying());
  const [speakingId, setSpeakingId] = useState<string | null>(audioGuide.getSpeakingId());
  const [webglLost, setWebglLost] = useState(false);
  const [teleportTarget, setTeleportTarget] = useState<{
    pos: [number, number, number];
    yaw: number;
    nonce: number;
  } | null>(null);
  const [wheelRide, setWheelRide] = useState<WheelRideSeat | null>(null);
  const wheelBoardPendingRef = useRef(false);
  const [wheelExitPending, setWheelExitPending] = useState(false);
  useEffect(() => {
    if (wheelRide != null) visitorSync.requestWheelExit();
    wheelBoardPendingRef.current = false;
    setWheelRide(null);
    setWheelExitPending(false);
  }, [teleportTarget]);
  const finishWheelExit = useCallback(() => {
    visitorSync.requestWheelExit();
    setWheelRide(null);
    setWheelExitPending(false);
    setTeleportTarget({ pos: [-42.2, 0.05, 62], yaw: -Math.PI / 2, nonce: Date.now() });
    showToast('You left the observation wheel.');
  }, [showToast]);
  useEffect(() => {
    if (!wheelExitPending || wheelRide == null) return;
    const timer = window.setInterval(() => {
      if (isCabinAtPlatform(wheelRide.cabin, visitorSync.getServerNowMs())) finishWheelExit();
    }, 100);
    return () => window.clearInterval(timer);
  }, [wheelExitPending, wheelRide, finishWheelExit]);

  const touchInputRef = useRef<TouchInputState>({
    forward: false,
    backward: false,
    left: false,
    right: false,
    run: false,
    jumpQueued: false,
  });

  // Trigger Return to Entrance / Reset Visit when parent increments resetEntranceNonce
  useEffect(() => {
    if (resetEntranceNonce <= 0) return;
    visitorSync.cancelActiveSocial();
    if (gateOpen) {
      const entrance = ROOM_ZONES[0];
      setIsDriving(false);
      setTeleportTarget({
        pos: entrance.spawnPos,
        yaw: entrance.spawnYaw,
        nonce: Date.now(),
      });
      setCurrentRoom(entrance);
    } else {
      // Return outside to Security Gate or Ticket Plaza
      setIsDriving(false);
      setTeleportTarget({
        pos: CAMPUS_SPAWN_POS,
        yaw: CAMPUS_SPAWN_YAW,
        nonce: Date.now(),
      });
      setVehicleResetNonce((n) => n + 1);
      setCampusZone(getCampusZoneLabel(CAMPUS_SPAWN_POS[0], CAMPUS_SPAWN_POS[2]));
    }
  }, [resetEntranceNonce, gateOpen]);

  // Full visit reset: clear ticket, close & lock gates, reset vehicle & respawn at Ticket Plaza
  useEffect(() => {
    if (resetVisitNonce <= 0) return;
    visitorSync.cancelActiveSocial();
    setTicket(null);
    setGateOpen(false);
    setLastScanOutcome('idle');
    setRemainingSeconds(null);
    enteredTicketIdRef.current = null;
    expiredHandledRef.current = null;
    hasEnteredMuseumRef.current = false;
    setIsDriving(false);
    setArrivedAtDropoff(false);
    setShowTicketModal(false);
    setShowPassModal(false);
    setShowScannerModal(false);
    setVehicleResetNonce((n) => n + 1);
    setTeleportTarget({
      pos: CAMPUS_SPAWN_POS,
      yaw: CAMPUS_SPAWN_YAW,
      nonce: Date.now(),
    });
    setCampusZone(getCampusZoneLabel(CAMPUS_SPAWN_POS[0], CAMPUS_SPAWN_POS[2]));
    showToast('Visit reset · Purchase a new pass at the Ticket Counter');
  }, [resetVisitNonce, showToast]);

  // Escape closes any active campus modal cleanly
  useEffect(() => {
    if (!anyCampusModalOpen) return;
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowTicketModal(false);
        setShowPassModal(false);
        setShowScannerModal(false);
      }
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, [anyCampusModalOpen]);

  const handleExhibitsMapped = useCallback((list: PlacedExhibitInfo[]) => {
    setExhibits(list);
  }, []);

  const nearbyArtwork = useMemo(
    () => artworks.find((a) => a.id === nearbyArtworkId) ?? null,
    [artworks, nearbyArtworkId]
  );

  const handleInteract = useCallback(
    (artworkId: string) => {
      const found = artworks.find((a) => a.id === artworkId);
      if (found) onOpenArtwork(found);
    },
    [artworks, onOpenArtwork]
  );

  const handleSelectSeatSpot = useCallback(
    (seat: SeatSpot) => {
      if (isDriving) return;
      if (!gateOpen && seat.seatPos[2] < GATE_Z) {
        showToast('Museum doors are locked · Scan a valid ticket at the Security Gate first.');
        return;
      }
      visitorSync.cancelActiveSocial();
      setRequestedSeat({ seat, nonce: Date.now() });
    },
    [gateOpen, isDriving, showToast]
  );

  const handleConfirmPurchase = useCallback(
    (tierId: TicketTierId, visitorName: string): MuseumTicket => {
      const tier = TICKET_TIERS.find((t) => t.id === tierId) ?? TICKET_TIERS[0];
      const today = new Date().toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      });
      const created: MuseumTicket = {
        id: generateTicketId(),
        tierId: tier.id,
        tierName: tier.name,
        price: tier.price,
        maxDurationSeconds: tier.maxDurationSeconds,
        museumName: settings.museumName,
        visitorName,
        purchasedAt: new Date().toISOString(),
        validFor: `Today · ${today}`,
        status: 'valid',
        singleEntry: true,
      };
      setTicket(created);
      setGateOpen(false);
      setLastScanOutcome('idle');
      setRemainingSeconds(null);
      enteredTicketIdRef.current = null;
      expiredHandledRef.current = null;
      hasEnteredMuseumRef.current = false;
      setTicketHandoverNonce((n) => n + 1);
      spatialAudio.playTicketIssued();
      return created;
    },
    [settings.museumName]
  );

  const handleOpenScanner = useCallback(() => {
    if (!ticket) {
      setLastScanOutcome('missing');
    } else if (ticket.status === 'used') {
      setLastScanOutcome('already_used');
    } else {
      setLastScanOutcome('idle');
    }
    setShowScannerModal(true);
  }, [ticket]);

  const handleScanNow = useCallback(() => {
    if (!ticket) {
      setLastScanOutcome('missing');
      spatialAudio.playScanDenied();
      return;
    }
    if (ticket.status === 'used') {
      setLastScanOutcome('already_used');
      spatialAudio.playScanDenied();
      return;
    }
    setTicket({
      ...ticket,
      status: 'used',
      usedAt: new Date().toISOString(),
    });
    setLastScanOutcome('approved');
    setGateOpen(true);
    spatialAudio.playScanApproved();
  }, [ticket]);

  const expireForReentry = useCallback(
    (showNotice = true) => {
      setTicket(null);
      setGateOpen(false);
      setLastScanOutcome('idle');
      setRemainingSeconds(null);
      setArrivedAtDropoff(false);
      hasEnteredMuseumRef.current = false;
      enteredTicketIdRef.current = null;
      spatialAudio.playGateSlide();
      if (showNotice) {
        showToast('Exited museum · Purchase a new ticket to re-enter');
      }
    },
    [showToast]
  );

  const markEnteredMuseum = useCallback(() => {
    hasEnteredMuseumRef.current = true;
    setTicket((prev) => {
      if (!prev || prev.status !== 'used') return prev;
      if (prev.enteredAt || enteredTicketIdRef.current === prev.id) return prev;
      enteredTicketIdRef.current = prev.id;
      return {
        ...prev,
        enteredAt: new Date().toISOString(),
      };
    });
  }, []);

  // Enforce timed inside-museum duration (General: 3 min, Curator: 5 min, Evening Vault: unlimited)
  useEffect(() => {
    if (!ticket || ticket.status !== 'used' || !ticket.enteredAt) {
      setRemainingSeconds(null);
      return;
    }
    const maxDuration = getTicketMaxDurationSeconds(ticket);
    if (maxDuration === null) {
      setRemainingSeconds(null);
      return;
    }
    const enteredMs = Date.parse(ticket.enteredAt);
    if (!Number.isFinite(enteredMs)) {
      setRemainingSeconds(null);
      return;
    }
    if (lastWarnedRef.current.ticketId !== ticket.id) {
      lastWarnedRef.current = { ticketId: ticket.id, at60: false, at30: false };
    }

    const tick = (): boolean => {
      const left = Math.max(0, Math.ceil(maxDuration - (Date.now() - enteredMs) / 1000));
      setRemainingSeconds(left);

      if (left <= 0) {
        if (expiredHandledRef.current === ticket.id) return true;
        expiredHandledRef.current = ticket.id;
        setShowTicketModal(false);
        setShowPassModal(false);
        setShowScannerModal(false);
        visitorSync.cancelActiveSocial();
        onTimeExpired?.();
        setIsDriving(false);
        setTeleportTarget({
          pos: [0, 0, 14.8],
          yaw: 0,
          nonce: Date.now(),
        });
        setCampusZone({ code: 'Checkpoint', title: 'Security Gate' });
        expireForReentry(false);
        showToast(
          `Time ended for ${ticket.tierName} (${formatDurationLabel(maxDuration)}) · Please exit & buy a new pass to re-enter`
        );
        return true;
      }

      if (left <= 30 && !lastWarnedRef.current.at30) {
        lastWarnedRef.current.at30 = true;
        showToast('30 seconds remaining inside · Please head toward the museum exit');
      } else if (left <= 60 && !lastWarnedRef.current.at60) {
        lastWarnedRef.current.at60 = true;
        showToast('1 minute remaining inside · Please wrap up your visit');
      }
      return false;
    };

    if (tick()) return;
    const id = window.setInterval(() => {
      if (tick()) window.clearInterval(id);
    }, 500);
    return () => window.clearInterval(id);
  }, [ticket, expireForReentry, showToast, onTimeExpired]);

  const handleCampusInteract = useCallback(
    (kind: NonNullable<NearbyCampusTarget>['kind']) => {
      if (kind === 'wheel_ticket') {
        setShowWheelTicket(true);
        return;
      }
      if (kind === 'ferris_wheel') {
        const now = visitorSync.getServerNowMs();
        if (wheelRide != null) {
          if (wheelExitPending) {
            setWheelExitPending(false);
            showToast('Exit cancelled.');
            return;
          }
          if (!isCabinAtPlatform(wheelRide.cabin, now)) {
            setWheelExitPending(true);
            showToast('Exit requested. You will get off when the cabin returns.');
            return;
          }
          finishWheelExit();
        } else {
          if (!wheelPass) {
            showToast('Get a complimentary ride ticket at the wheel counter first.');
            return;
          }
          const cabin = boardingCabin(now);
          if (cabin == null) {
            showToast('Wait for a cabin to reach the platform, then board.');
            return;
          }
          if (wheelBoardPendingRef.current) {
            showToast('Allocating one of the two cabin seats…');
            return;
          }
          visitorSync.cancelActiveSocial();
          wheelBoardPendingRef.current = true;
          visitorSync.requestWheelBoard(cabin);
          showToast('Allocating your two-person cabin seat…');
        }
        return;
      }
      if (kind === 'dj_booth') {
        djAudio.initialize();
        setShowFestivalModal(true);
        return;
      }
      if (kind === 'ticket_counter') {
        if (ticket && ticket.status === 'valid') setShowPassModal(true);
        else setShowTicketModal(true);
        return;
      }
      if (kind === 'scanner') {
        handleOpenScanner();
        return;
      }
      if (kind === 'bike' || kind === 'bike_passenger') {
        const desiredRole: 'driver' | 'passenger' = kind === 'bike_passenger' ? 'passenger' : 'driver';
        spatialAudio.playCarDoor();
        setVehicleRole(desiredRole);
        setActiveVehicleKind('bike');
        setIsDriving(true);
        setNearbyCampus(null);
        visitorSync.requestBikeEnter(desiredRole);
        return;
      }
      if (kind === 'vehicle' || kind === 'vehicle_passenger') {
        const desiredRole: 'driver' | 'passenger' = kind === 'vehicle_passenger' ? 'passenger' : 'driver';
        spatialAudio.playCarDoor();
        setVehicleRole(desiredRole);
        setActiveVehicleKind('car');
        setIsDriving(true);
        setNearbyCampus(null);
        visitorSync.requestVehicleEnter(desiredRole);
      }
    },
    [handleOpenScanner, ticket, wheelRide, wheelExitPending, wheelPass, finishWheelExit, showToast]
  );

  const handleExitVehicle = useCallback((
    exitPos: THREE.Vector3,
    exitYaw: number,
    bikeWorldTransform?: { x: number; z: number; yaw: number }
  ) => {
    spatialAudio.playCarDoor();
    setIsDriving(false);
    setVehicleRole('none');
    if (activeVehicleKind === 'bike') {
      visitorSync.sendBikeExit(bikeWorldTransform ?? {
        x: vehiclePosRef.current.x,
        z: vehiclePosRef.current.z,
        yaw: vehiclePosRef.current.yaw,
      });
    } else {
      visitorSync.sendVehicleExit();
    }
    setActiveVehicleKind('none');
    setExitVehicleEvent({
      pos: [exitPos.x, 0, exitPos.z],
      yaw: exitYaw,
      nonce: Date.now(),
    });
  }, [activeVehicleKind]);

  const handlePlayerPosUpdate = useCallback(
    (x: number, z: number, yaw: number) => {
      playerPosRef.current.x = x;
      playerPosRef.current.z = z;
      playerPosRef.current.yaw = yaw;
      djAudio.updatePosition(x, z, FESTIVAL_ORIGIN.x, FESTIVAL_ORIGIN.z);

      // Enable expensive planar atrium reflector only when visitor is near/inside the museum building
      const nearIndoor = z < 18 && Math.abs(x) < 28;
      setIsNearIndoors((prev) => (prev === nearIndoor ? prev : nearIndoor));

      // Track entry inside museum & automatically lock gate + require fresh ticket when walking back out
      if (gateOpen && z < GATE_Z - 1.2) {
        markEnteredMuseum();
      } else if (gateOpen && hasEnteredMuseumRef.current && z > GATE_Z + 1.8) {
        expireForReentry(true);
      }
    },
    [gateOpen, markEnteredMuseum, expireForReentry]
  );

  const handleVehiclePosUpdate = useCallback((x: number, z: number, yaw: number) => {
    if (activeVehicleKind === 'bike') return;
    vehiclePosRef.current.x = x;
    vehiclePosRef.current.z = z;
    vehiclePosRef.current.yaw = yaw;
    if (isDriving || vehicleRole === 'passenger') djAudio.updatePosition(x, z);
  }, [isDriving, vehicleRole, activeVehicleKind]);

  const handleBikePosUpdate = useCallback((x: number, z: number, yaw: number) => {
    bikePosRef.current.x = x;
    bikePosRef.current.z = z;
    bikePosRef.current.yaw = yaw;
    if (activeVehicleKind === 'bike') {
      vehiclePosRef.current.x = x;
      vehiclePosRef.current.z = z;
      vehiclePosRef.current.yaw = yaw;
    }
    if (isDriving && activeVehicleKind === 'bike') djAudio.updatePosition(x, z);
  }, [isDriving, activeVehicleKind]);

  const handleArrivedDropOff = useCallback(() => {
    setArrivedAtDropoff(true);
    showToast('Arrived at Museum Entrance · Press E to exit & scan your ticket');
  }, [showToast]);

  const handleClickTicketCounter = useCallback(() => handleCampusInteract('ticket_counter'), [handleCampusInteract]);
  const handleClickScanner = useCallback(() => handleCampusInteract('scanner'), [handleCampusInteract]);
  const handleInteractBooth = useCallback(() => handleCampusInteract('dj_booth'), [handleCampusInteract]);

  const teleportToRoom = (room: RoomZone) => {
    visitorSync.cancelActiveSocial();
    if (!gateOpen) {
      // Strictly prevent bypassing mandatory ticket verification
      setIsDriving(false);
      setTeleportTarget({
        pos: [0, 0, 14.2],
        yaw: 0,
        nonce: Date.now(),
      });
      setCampusZone({ code: 'Checkpoint', title: 'Security Gate' });
      showToast('Scan a valid ticket at the Security Gate to enter the exhibition halls.');
      return;
    }
    setIsDriving(false);
    markEnteredMuseum();
    setTeleportTarget({
      pos: room.spawnPos,
      yaw: room.spawnYaw,
      nonce: Date.now(),
    });
    setCurrentRoom(room);
    setCampusZone(null);
  };

  const teleportToCampus = () => {
    visitorSync.cancelActiveSocial();
    const leavingAfterEntry = gateOpen || ticket?.status === 'used';
    setIsDriving(false);
    setTeleportTarget({
      pos: CAMPUS_SPAWN_POS,
      yaw: CAMPUS_SPAWN_YAW,
      nonce: Date.now(),
    });
    setCampusZone(getCampusZoneLabel(CAMPUS_SPAWN_POS[0], CAMPUS_SPAWN_POS[2]));
    if (leavingAfterEntry) {
      expireForReentry(true);
    }
  };

  const teleportToOutdoorPlace = (place: typeof OUTDOOR_QUICK_PLACES[number]) => {
    visitorSync.cancelActiveSocial();
    setIsDriving(false);
    setTeleportTarget({ pos: place.pos, yaw: place.yaw, nonce: Date.now() });
    setCampusZone({ code: place.id === 'dj-stage' ? 'Festival' : 'Park', title: place.title });
  };

  const controlsActive = active && entryVeilCleared && !anyCampusModalOpen;
  const selfId = visitorProfile?.id ?? null;
  const remoteDriverPresent = Boolean(sharedVehicle.driverId && sharedVehicle.driverId !== selfId);
  const remotePassengerPresent = Boolean(sharedVehicle.passengerId && sharedVehicle.passengerId !== selfId);

  // Subtle non-compulsory contextual cue matching current activity
  const objectiveCue = isDriving
    ? vehicleRole === 'passenger'
      ? `Riding with ${(activeVehicleKind === 'bike' ? sharedBike.driverName : sharedVehicle.driverName) ?? 'visitor'} · E to exit`
      : arrivedAtDropoff
        ? 'Arrived at entrance · E to exit'
        : 'Press E anytime to exit'
    : !ticket && campusZone
      ? 'Optional car · Ticket desk for entry'
      : !gateOpen && campusZone
        ? 'Scan your ticket at the entrance gate'
        : campusZone
          ? 'Gate unlocked · Walk inside anytime'
          : null;

  const bgColor = '#091426';

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-[#12100E]">
      {/* React Three Fiber 3D Photorealistic Museum World */}
      {!webglLost ? (
        <Canvas
          shadows={sessionBudgets.shadowsEnabled ? 'percentage' : false}
          dpr={dpr}
          camera={{ fov: 50, near: 0.1, far: 340, position: [-14.2, 2.25, 95.8] }}
          gl={{
            antialias:
              !hwCaps.isSoftwareGl &&
              hwCaps.recommendedTier !== 'legacy' &&
              hwCaps.recommendedTier !== 'compatibility',
            precision:
              hwCaps.recommendedTier === 'legacy' || hwCaps.recommendedTier === 'compatibility'
                ? 'mediump'
                : 'highp',
            powerPreference: 'high-performance',
            toneMapping: THREE.ACESFilmicToneMapping,
            toneMappingExposure: 1.06,
            outputColorSpace: THREE.SRGBColorSpace,
          }}
          onCreated={({ gl }) => {
            gl.shadowMap.type = THREE.PCFShadowMap;
            gl.domElement.addEventListener('webglcontextlost', (e) => {
              e.preventDefault();
              setWebglLost(true);
            });
            gl.domElement.addEventListener('webglcontextrestored', () => {
              setWebglLost(false);
            });
          }}
        >
          <color attach="background" args={[bgColor]} />

          <DayNightSystem
            mode={dayNightMode}
            getServerNowMs={() => visitorSync.getServerNowMs()}
            sunRef={dirLightRef}
            hemisphereRef={hemisphereLightRef}
            fillRef={fillLightRef}
          />

          {/* Hysteresis-governed adaptive DPR, tier fallback/recovery & shadow cadence */}
          <AdaptiveQualityController
            quality={quality}
            isAutoMode={qualityTier === 'auto'}
            maxAutoTier={hwCaps.recommendedTier}
            dirLightRef={dirLightRef}
            onAdjustDpr={setDpr}
            onAdjustTier={handleAdaptiveTier}
          />
          <AdaptiveEvents />

          {/* High-contrast Evening Vault PMREM environment reflections (resolution locked per session to prevent re-bake stalls) */}
          <Environment
            resolution={sessionBudgets.envResolution}
            frames={1}
            environmentIntensity={dayNightMode === 'night' ? 0.12 : dayNightMode === 'day' ? 0.78 : 0.46}
          >
            <Lightformer
              form="rect"
              intensity={1.35}
              color="#A5BFE6"
              position={[0, 12, 0]}
              rotation={[Math.PI / 2, 0, 0]}
              scale={[16, 16, 1]}
            />
            <Lightformer
              form="ring"
              intensity={2.2}
              color="#FFD9A0"
              position={[0, 8.5, 0]}
              rotation={[Math.PI / 2, 0, 0]}
              scale={[22, 22, 1]}
            />
            <Lightformer
              form="rect"
              intensity={0.95}
              color="#FFE2B8"
              position={[-16, 4, 0]}
              rotation={[0, Math.PI / 2, 0]}
              scale={[20, 6, 1]}
            />
            <Lightformer
              form="rect"
              intensity={0.95}
              color="#FFE2B8"
              position={[16, 4, 0]}
              rotation={[0, -Math.PI / 2, 0]}
              scale={[20, 6, 1]}
            />
            <Lightformer
              form="rect"
              intensity={0.85}
              color="#D8E2F0"
              position={[0, 5, -18]}
              rotation={[0, 0, 0]}
              scale={[20, 6, 1]}
            />
            <Lightformer
              form="rect"
              intensity={0.18}
              color="#2A231C"
              position={[0, -4, 0]}
              rotation={[-Math.PI / 2, 0, 0]}
              scale={[40, 40, 1]}
            />
          </Environment>

          {/* Warm/Cool Balanced Evening Vault Lighting Rig */}
          <hemisphereLight ref={hemisphereLightRef} args={['#8CA8CF', '#2E251B', 0.54]} />

          {/* Raking twilight skylight key casting crisp soft architectural shadows (session-stable shadow map) */}
          <directionalLight
            ref={dirLightRef}
            position={[18, 32, 34]}
            intensity={0.92}
            color="#FFE2BC"
            castShadow={sessionBudgets.shadowsEnabled}
            shadow-mapSize={[sessionBudgets.shadowMapSize, sessionBudgets.shadowMapSize]}
            shadow-camera-left={-38}
            shadow-camera-right={38}
            shadow-camera-top={38}
            shadow-camera-bottom={-38}
            shadow-camera-near={2}
            shadow-camera-far={105}
            shadow-bias={-0.00028}
            shadow-normalBias={0.025}
            shadow-radius={quality.shadowRadius}
          />

          {/* Subtle cool twilight fill from opposite azimuth */}
          <directionalLight ref={fillLightRef} position={[-18, 18, -14]} intensity={0.34} color="#9BB6DC" />

          {/* Studio RectAreaLight softboxes (permanently mounted on capable GPUs; intensity toggled in place) */}
          {sessionBudgets.allocateSoftboxes && (
            <ArchitecturalSoftboxes active={quality.useSoftboxes && settings.showSpotlights && isNearIndoors} />
          )}

          <Suspense fallback={null}>
            {/* Seamless Outdoor Museum Campus, Curved Avenue, Ticket Pavilion & Security Checkpoint */}
            <CampusEnvironment
              museumName={settings.museumName}
              gateOpen={gateOpen}
              ticketOwned={Boolean(ticket)}
              lastScanOutcome={lastScanOutcome}
              currentTrackId={djState.currentTrackId}
              isPlayingDJ={djState.isPlaying}
              controllerName={djState.controllerName}
              anisotropy={quality.anisotropy}
              qualityTier={quality.tier}
              treeLodSplitDist={quality.treeLodSplitDist}
              useSimpleWater={quality.useSimpleWater}
              showWater={bootStage >= 1}
              showTrees={bootStage >= 2}
              showGardens={bootStage >= 3}
              showBackgroundSystems={bootStage >= 4}
              waterEnvReady={treesRatio >= 1 && gardensRatio >= 1}
              onWaterReady={handleWaterReady}
              onWaterReflectionReady={handleWaterReflectionReady}
              onTreesProgress={handleTreesProgress}
              onTreesReady={handleTreesReady}
              onGardensProgress={handleGardensProgress}
              onGardensReady={handleGardensReady}
              listenerPosRef={playerPosRef}
              onClickTicketCounter={handleClickTicketCounter}
              onClickScanner={handleClickScanner}
              onSelectSeatSpot={handleSelectSeatSpot}
              onInteractBooth={handleInteractBooth}
            />

            {/* Drivable 3D Luxury Grand Tourer Coupe (Optional Shared Driver + Passenger) */}
            <CampusVehicle
              cameraRigRef={cameraRigRef}
              isDriving={isDriving && activeVehicleKind === 'car'}
              vehicleRole={vehicleRole}
              remoteDriverPresent={remoteDriverPresent}
              inputActive={controlsActive}
              speedOutRef={vehicleSpeedRef}
              driftOutRef={vehicleDriftRef}
              onSpeedBumpHit={(intensity) => spatialAudio.playSpeedBumpThump(intensity)}
              resetNonce={vehicleResetNonce}
              onExitVehicle={handleExitVehicle}
              onVehiclePosUpdate={handleVehiclePosUpdate}
              onArrivedDropOff={handleArrivedDropOff}
              onTelemetryChange={setVehicleTelemetry}
            />

            <CampusSuperbike
              cameraRigRef={cameraRigRef}
              isDriving={isDriving && activeVehicleKind === 'bike'}
              vehicleRole={vehicleRole}
              inputActive={controlsActive}
              resetNonce={vehicleResetNonce}
              onExitVehicle={handleExitVehicle}
              onVehiclePosUpdate={handleBikePosUpdate}
              onTelemetryChange={setVehicleTelemetry}
              riderSeatAnchorRef={bikeRiderSeatAnchorRef}
              riderAttachmentPointsRef={bikeRiderAttachmentPointsRef}
              riderMotionRef={bikeRiderMotionRef}
            />

            {/* Real Connected Visitors in Shared Virtual Museum */}
            <RemoteVisitors vehiclePosRef={vehiclePosRef} bikePosRef={bikePosRef} showNameplates={showNameplates} />

            {/* Local Visitor's Loyal Puppy Companion — Lucky */}
            {luckyControllerId && luckyControllerId === visitorProfile?.id ? <LuckyCompanion
              enabled={controlsActive}
              playerPosRef={playerPosRef}
              vehiclePosRef={vehiclePosRef}
              isDriving={isDriving}
              isDancing={isDancing}
              djIsPlaying={djState.isPlaying}
              gateOpen={gateOpen}
              seatedSeat={seatedOn}
              command={luckyMode}
              comeNonce={luckyComeNonce}
              petNonce={luckyPetNonce}
              showNameplate={showNameplates}
              onFeedback={showToast}
            /> : luckyControllerId ? <SharedLuckyActor showNameplate={showNameplates} /> : null}

            {/* Animated Ticket Counter Employee & Entrance Security Guard NPCs */}
            <MuseumNPCs
              playerPosRef={playerPosRef}
              ticketOwned={Boolean(ticket)}
              ticketModalOpen={showTicketModal}
              ticketHandoverNonce={ticketHandoverNonce}
              scannerModalOpen={showScannerModal}
              lastScanOutcome={lastScanOutcome}
              gateOpen={gateOpen}
              onEmployeeGreeting={() => spatialAudio.playNpcGreeting('employee')}
              onGuardGreeting={() => spatialAudio.playNpcGreeting('guard')}
            />

            {/* Distance-Aware Spatial Audio Controller */}
            <SpatialAudioController
              playerPosRef={playerPosRef}
              vehicleSpeedRef={vehicleSpeedRef}
              vehicleDriftRef={vehicleDriftRef}
              isDriving={isDriving}
            />

            {/* EXISTING 3D Museum Architecture (100% preserved) */}
            <MuseumArchitecture
              showSpotlights={settings.showSpotlights}
              museumName={settings.museumName}
              isSoftwareGl={quality.isSoftwareGl}
              quality={quality}
              enableReflector={isNearIndoors}
              onSelectSeatSpot={handleSelectSeatSpot}
            />

            {/* EXISTING Framed Photographs & Artwork Exhibits (staged after frame 1 for instant freeze-free entry) */}
            {bootStage >= 1 && (
              <ArtworkExhibits
                artworks={artworks}
                nearbyArtworkId={controlsActive && !isDriving ? nearbyArtworkId : null}
                onSelectArtwork={onOpenArtwork}
                onExhibitsMapped={handleExhibitsMapped}
                onProgress={handleArtworkProgress}
                anisotropy={quality.anisotropy}
                detailTexSize={quality.detailTexSize}
                maxPhotoSize={quality.maxPhotoSize}
              />
            )}

            {/* EXISTING Third-Person Visitor Character (customizable Male/Female + outdoor/driving/shared sync) */}
            <VisitorCharacter
              wheelRide={wheelRide}
              enabled={controlsActive}
              cameraRigRef={cameraRigRef}
              appearance={visitorProfile?.appearance ?? DEFAULT_MALE_APPEARANCE}
              isDriving={isDriving}
              isBikeDriving={isDriving && activeVehicleKind === 'bike'}
              bikeSeatAnchorRef={bikeRiderSeatAnchorRef}
              bikeRiderAttachmentPointsRef={bikeRiderAttachmentPointsRef}
              bikeRiderMotionRef={bikeRiderMotionRef}
              vehicleRole={vehicleRole}
              remoteDriverPresent={remoteDriverPresent}
              remotePassengerPresent={remotePassengerPresent}
              waveNonce={waveNonce}
              gateOpen={gateOpen}
              ticketOwned={Boolean(ticket)}
              vehiclePosRef={vehiclePosRef}
              bikePosRef={bikePosRef}
              remoteBikeDriverPresent={Boolean(sharedBike.driverId && sharedBike.driverId !== selfId)}
              remoteBikePassengerPresent={Boolean(sharedBike.passengerId && sharedBike.passengerId !== selfId)}
              exitVehicleEvent={exitVehicleEvent}
              teleportTarget={teleportTarget}
              requestedSeat={requestedSeat}
              standUpNonce={standUpNonce}
              exhibits={exhibits}
              touchInputRef={touchInputRef}
              onRoomChange={setCurrentRoom}
              onCampusZoneChange={setCampusZone}
              onNearbyArtworkChange={setNearbyArtworkId}
              onNearbySeatChange={setNearbySeat}
              onNearbyCampusChange={setNearbyCampus}
              onNearbyVisitorChange={setNearbyVisitor}
              onCampusInteract={handleCampusInteract}
              onSeatedChange={setSeatedOn}
              onInteract={handleInteract}
              onPlayerPositionUpdate={handlePlayerPosUpdate}
              onTriggerWave={() => setWaveNonce((n) => n + 1)}
              isDancing={isDancing}
            />
          </Suspense>

          <ThirdPersonCameraController
            cameraRigRef={cameraRigRef}
            enabled={controlsActive}
            pointerLockEnabled={!showFestivalModal}
          />

          {/* Multisampled MSAA post-processing (allocated once per session on capable GPUs; bypassed/bloom toggled in place) */}
          {sessionBudgets.allocatePostFX && (
            <ArchitecturalPostFX
              enabled={quality.usePostFX}
              useBloom={quality.useBloom}
              msaaSamples={sessionBudgets.msaaSamples}
            />
          )}
          {perfEnabled && (
            <PerfProbe area={campusZone ? campusZone.title : currentRoom.title} />
          )}
          <FirstFrameNotifier onFirstFrame={handleFirstFrame} />
          <SceneWarmupPass readyToWarm={allAssetsReady} onWarmupDone={handleWarmupDone} />
        </Canvas>
      ) : (
        <div className="flex h-full w-full flex-col items-center justify-center p-8 text-center">
          <h2 className="font-serif text-3xl text-[#F5F1E8]">
            3D Rendering Paused
          </h2>
          <p className="mt-2 max-w-md text-sm text-[#B3AA9C]">
            WebGL context was interrupted. Reload the page or open the Administrator panel to view your photographs.
          </p>
        </div>
      )}

      {/* Full-screen architectural loading veil stays up until all campus layers, reflections & shaders finish */}
      {!webglLost && (
        <div
          aria-hidden={entryVeilCleared}
          className={`fixed inset-0 z-50 flex flex-col items-center justify-center bg-[radial-gradient(ellipse_at_50%_40%,#241D16_0%,#12100E_70%)] px-6 text-center text-[#F5F1E8] transition-opacity duration-500 ease-out ${
            entryVeilCleared ? 'pointer-events-none opacity-0' : 'opacity-100'
          }`}
        >
          <p className="font-mono text-[10px] uppercase tracking-[0.26em] text-[#D4A373]">
            {settings.museumName}
          </p>
          <p className="mt-2.5 font-serif text-2xl font-normal tracking-tight sm:text-3xl">
            Preparing your museum experience…
          </p>
          <div className="mt-5 h-[2px] w-60 overflow-hidden bg-[#F5F1E8]/15">
            <div
              className="h-full bg-[#D4A373] transition-[width] duration-300 ease-out"
              style={{ width: `${Math.max(8, Math.min(100, streamPercent))}%` }}
            />
          </div>
          <div className="mt-3 flex w-60 items-center justify-between font-mono text-[10px] tracking-[0.1em] text-[#A89E90]">
            <span className="truncate pr-2">{streamLabel}</span>
            <span className="tabular-nums text-[#D4A373]">{streamPercent}%</span>
          </div>
        </div>
      )}

      {perfEnabled && (
        <PerfDiagnosticsPanel
          quality={quality}
          hwCaps={hwCaps}
          isAutoMode={qualityTier === 'auto'}
          isNearIndoors={isNearIndoors}
          showSpotlights={settings.showSpotlights}
        />
      )}

      {/* Transparent Top-Left Location & Journey Plaque */}
      {controlsActive && (
        <div className="pointer-events-none fixed left-4 top-4 z-20 max-w-[44vw] border border-[#F5F1E8]/22 bg-[#12100E]/28 px-3.5 py-2 text-[#F5F1E8] [text-shadow:0_1px_4px_rgba(0,0,0,0.9)]">
          <p className="font-mono text-[9px] uppercase tracking-[0.18em] text-[#E6BA8A]">
            {campusZone ? campusZone.code : currentRoom.code}
            {onlineCount > 1 ? ` · ${onlineCount} visitors` : ''}
            {` · ${connectionStatus === 'connected' ? 'online' : connectionStatus === 'connecting' ? 'connecting' : 'reconnecting'}`}
          </p>
          <p className="font-serif text-lg leading-tight truncate">
            {campusZone ? campusZone.title : currentRoom.title}
          </p>
          {visitorProfile && (
            <p className="mt-0.5 font-mono text-[9px] uppercase tracking-[0.14em] text-[#B3AA9C]">
              Guest · {visitorProfile.displayName}
            </p>
          )}
          {objectiveCue && (
            <p className="mt-0.5 text-[10px] leading-snug text-[#E2DACD]">{objectiveCue}</p>
          )}
          {ticket && ticket.status === 'used' && ticket.enteredAt && (
            <p
              className={`mt-1 inline-flex items-center gap-1 font-mono text-[10px] tabular-nums ${
                remainingSeconds !== null && remainingSeconds <= 30
                  ? 'text-[#FCA5A5]'
                  : remainingSeconds !== null && remainingSeconds <= 60
                    ? 'text-[#FCD34D]'
                    : 'text-[#E6BA8A]'
              }`}
            >
              <Clock className="h-3 w-3" aria-hidden="true" />
              {remainingSeconds !== null
                ? `Time Left · ${formatCountdown(remainingSeconds)}`
                : 'Unlimited Access'}
            </p>
          )}
        </div>
      )}

      {/* Incoming Mutual-Consent Social Invitation Banner */}
      {controlsActive && incomingSocial && (
        <div
          role="dialog"
          aria-label="Social interaction invitation"
          className="fixed left-1/2 top-[78px] z-30 flex max-w-[94vw] -translate-x-1/2 flex-wrap items-center justify-center gap-3 border border-[#D4A373]/65 bg-[#12100E]/82 px-4 py-2 text-[#F5F1E8] [text-shadow:0_1px_3px_rgba(0,0,0,0.9)]"
        >
          <div className="min-w-0">
            <p className="font-mono text-[9px] uppercase tracking-[0.16em] text-[#E6BA8A]">
              Visitor Invitation
            </p>
            <p className="font-serif text-sm leading-tight whitespace-nowrap">
              {incomingSocial.type === 'kiss'
                ? `Share a kiss with ${incomingSocial.fromName}?`
                : incomingSocial.type === 'hug'
                  ? `Hug with ${incomingSocial.fromName}?`
                  : `Shake hands with ${incomingSocial.fromName}?`}
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => visitorSync.respondSocialRequest(incomingSocial.requestId, 'accept')}
              className="inline-flex h-8 items-center gap-1 bg-[#F5F1E8] px-3 text-xs font-medium text-[#141311] hover:bg-[#D4A373] cursor-pointer [text-shadow:none] whitespace-nowrap"
            >
              <Check className="h-3.5 w-3.5" aria-hidden="true" />
              Accept
            </button>
            <button
              type="button"
              onClick={() => visitorSync.respondSocialRequest(incomingSocial.requestId, 'decline')}
              className="inline-flex h-8 items-center gap-1 border border-[#F5F1E8]/28 bg-[#12100E]/40 px-2.5 text-xs font-medium text-[#EAE2D6] hover:bg-[#F5F1E8]/15 cursor-pointer whitespace-nowrap"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
              Decline
            </button>
            <button
              type="button"
              onClick={() => setIncomingSocial(null)}
              className="inline-flex h-8 items-center px-2 text-xs text-[#B3AA9C] hover:text-[#F5F1E8] cursor-pointer whitespace-nowrap"
            >
              Ignore
            </button>
          </div>
        </div>
      )}

      {/* Subtle Transient Toast Notice (positioned cleanly below top corner controls) */}
      {controlsActive && toastMsg && (
        <div
          className={`pointer-events-none fixed left-1/2 z-30 max-w-[90vw] -translate-x-1/2 border border-[#D4A373]/50 bg-[#12100E]/58 px-4 py-1.5 text-center text-xs text-[#F5F1E8] [text-shadow:0_1px_3px_rgba(0,0,0,0.9)] ${
            incomingSocial ? 'top-[142px] sm:top-[136px]' : 'top-[88px] sm:top-20'
          }`}
        >
          {toastMsg}
        </div>
      )}

      {/* Transparent Top-Right Action Controls */}
      {controlsActive && (
        <div className="hud-controls fixed right-4 top-4 z-20 flex items-center gap-1.5">
          {ticket && (
            <button
              type="button"
              onClick={() => setShowPassModal(true)}
              className={`inline-flex h-9 items-center gap-1.5 border bg-[#12100E]/28 px-2.5 text-xs font-medium transition-colors cursor-pointer [text-shadow:0_1px_3px_rgba(0,0,0,0.85)] ${
                remainingSeconds !== null && remainingSeconds <= 30
                  ? 'border-[#EF4444]/70 text-[#FCA5A5] hover:bg-[#EF4444] hover:text-[#141311]'
                  : remainingSeconds !== null && remainingSeconds <= 60
                    ? 'border-[#F59E0B]/70 text-[#FCD34D] hover:bg-[#F59E0B] hover:text-[#141311]'
                    : 'border-[#D4A373]/55 text-[#E8BC8A] hover:bg-[#D4A373] hover:text-[#141311]'
              }`}
            >
              <Ticket className="h-3.5 w-3.5" aria-hidden="true" />
              {remainingSeconds !== null ? (
                <span className="font-mono tabular-nums">{formatCountdown(remainingSeconds)}</span>
              ) : (
                <span className="hidden sm:inline">My Ticket</span>
              )}
            </button>
          )}
          <button
            type="button"
            onClick={onOpenAdmin}
            className="inline-flex h-9 items-center gap-1.5 border border-[#F5F1E8]/22 bg-[#12100E]/28 px-2.5 text-xs font-medium text-[#F5F1E8] hover:bg-[#F5F1E8] hover:text-[#141311] transition-colors cursor-pointer [text-shadow:0_1px_3px_rgba(0,0,0,0.85)]"
          >
            <Images className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Photos</span>
          </button>
          <button
            type="button"
            onClick={onTogglePause}
            aria-label={paused ? 'Resume' : 'Pause menu'}
            className="inline-flex h-9 items-center gap-1.5 border border-[#F5F1E8]/22 bg-[#12100E]/28 px-2.5 text-xs font-medium text-[#F5F1E8] hover:bg-[#F5F1E8]/15 cursor-pointer [text-shadow:0_1px_3px_rgba(0,0,0,0.85)]"
          >
            {paused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
            Menu
          </button>
        </div>
      )}

      {/* Single Unified Non-Overlapping Proximity & Social Action Prompt */}
      {controlsActive &&
        !isDriving &&
        (activeSocial || outgoingSocial || nearbyVisitor || nearbyCampus || seatedOn || nearbySeat || nearbyArtwork) && (
          <div className="hud-controls fixed bottom-[150px] left-1/2 z-40 flex max-w-[94vw] -translate-x-1/2 flex-col gap-2 border border-[#F5F1E8]/26 bg-[#12100E]/86 px-3.5 py-2 text-[#F5F1E8] [text-shadow:0_1px_3px_rgba(0,0,0,0.9)] md:bottom-[150px] xl:bottom-[154px]">
            {activeSocial ? (
              <div className="flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <p className="font-mono text-[9px] uppercase tracking-[0.14em] text-[#E6BA8A]">
                    Social Interaction
                  </p>
                  <p className="font-serif text-base leading-tight whitespace-nowrap truncate">
                    {SOCIAL_LABELS[activeSocial.type]} with{' '}
                    {activeSocial.initiatorId === selfId
                      ? activeSocial.partnerSlot.displayName
                      : activeSocial.initiatorSlot.displayName}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => visitorSync.cancelActiveSocial()}
                  className="inline-flex h-8 shrink-0 items-center gap-1.5 border border-[#F5F1E8]/30 bg-[#12100E]/40 px-3 text-xs font-medium text-[#F5F1E8] hover:bg-[#F5F1E8] hover:text-[#141311] cursor-pointer whitespace-nowrap"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                  Cancel · Esc
                </button>
              </div>
            ) : outgoingSocial ? (
              <div className="flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <p className="font-mono text-[9px] uppercase tracking-[0.14em] text-[#E6BA8A]">
                    Waiting for Response
                  </p>
                  <p className="font-serif text-base leading-tight whitespace-nowrap truncate">
                    {SOCIAL_LABELS[outgoingSocial.type]} · {outgoingSocial.toName}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => visitorSync.respondSocialRequest(outgoingSocial.requestId, 'cancel')}
                  className="inline-flex h-8 shrink-0 items-center gap-1.5 border border-[#F5F1E8]/30 bg-[#12100E]/40 px-3 text-xs font-medium text-[#F5F1E8] hover:bg-[#F5F1E8] hover:text-[#141311] cursor-pointer whitespace-nowrap"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                  Cancel · Esc
                </button>
              </div>
            ) : (
              <>
                {nearbyVisitor && (
                  <div className="flex flex-wrap items-center justify-between gap-2.5">
                    <div className="min-w-0">
                      <p className="font-mono text-[9px] uppercase tracking-[0.14em] text-[#E6BA8A]">
                        {nearbyVisitor.socialPrefs?.dnd ? 'Visitor · Do Not Disturb' : 'Nearby Visitor'}
                      </p>
                      <p className="font-serif text-base leading-tight whitespace-nowrap truncate">
                        {nearbyVisitor.displayName}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setWaveNonce((n) => n + 1);
                          visitorSync.sendWave(nearbyVisitor.id);
                        }}
                        className="inline-flex h-8 items-center gap-1 border border-[#F5F1E8]/28 bg-[#12100E]/35 px-2.5 text-xs font-medium text-[#F5F1E8] hover:bg-[#F5F1E8]/15 cursor-pointer whitespace-nowrap"
                      >
                        <Hand className="h-3.5 w-3.5" aria-hidden="true" />
                        Wave
                      </button>
                      <button
                        type="button"
                        disabled={Boolean(nearbyVisitor.socialPrefs?.dnd)}
                        onClick={() => visitorSync.sendSocialRequest(nearbyVisitor.id, 'handshake')}
                        title={
                          nearbyVisitor.socialPrefs?.dnd
                            ? `${nearbyVisitor.displayName} has Do Not Disturb enabled`
                            : 'Invite to shake hands'
                        }
                        className="inline-flex h-8 items-center gap-1 bg-[#F5F1E8] px-2.5 text-xs font-medium text-[#141311] hover:bg-[#D4A373] disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer [text-shadow:none] whitespace-nowrap"
                      >
                        <Handshake className="h-3.5 w-3.5" aria-hidden="true" />
                        Handshake
                      </button>
                      <button
                        type="button"
                        disabled={Boolean(nearbyVisitor.socialPrefs?.dnd)}
                        onClick={() => visitorSync.sendSocialRequest(nearbyVisitor.id, 'hug')}
                        title={
                          nearbyVisitor.socialPrefs?.dnd
                            ? `${nearbyVisitor.displayName} has Do Not Disturb enabled`
                            : 'Invite to hug'
                        }
                        className="inline-flex h-8 items-center gap-1 border border-[#D4A373]/55 bg-[#12100E]/35 px-2.5 text-xs font-medium text-[#E8BC8A] hover:bg-[#D4A373] hover:text-[#141311] disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer whitespace-nowrap"
                      >
                        Hug
                      </button>
                      <button
                        type="button"
                        disabled={
                          Boolean(nearbyVisitor.socialPrefs?.dnd) ||
                          !socialPrefs.allowRomantic ||
                          nearbyVisitor.socialPrefs?.allowRomantic === false
                        }
                        onClick={() => visitorSync.sendSocialRequest(nearbyVisitor.id, 'kiss')}
                        title={
                          nearbyVisitor.socialPrefs?.dnd
                            ? `${nearbyVisitor.displayName} has Do Not Disturb enabled`
                            : !socialPrefs.allowRomantic
                              ? 'Enable Romantic interactions in bottom-right dock'
                              : nearbyVisitor.socialPrefs?.allowRomantic === false
                                ? `${nearbyVisitor.displayName} opted out of romantic interactions`
                                : 'Invite to share a kiss'
                        }
                        className="inline-flex h-8 items-center gap-1 border border-[#D4A373]/55 bg-[#12100E]/35 px-2.5 text-xs font-medium text-[#E8BC8A] hover:bg-[#D4A373] hover:text-[#141311] disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer whitespace-nowrap"
                      >
                        <Heart className="h-3 w-3" aria-hidden="true" />
                        Kiss
                      </button>
                    </div>
                  </div>
                )}

                {nearbyVisitor && (nearbyCampus || seatedOn || nearbySeat || nearbyArtwork) && (
                  <div className="h-[1px] w-full bg-[#F5F1E8]/14" aria-hidden="true" />
                )}

                {nearbyCampus ? (
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-mono text-[9px] uppercase tracking-[0.14em] text-[#E6BA8A]">
                        {nearbyCampus.kind === 'wheel_ticket'
                          ? 'Observation Wheel'
                          : nearbyCampus.kind === 'ferris_wheel'
                          ? 'Observation Wheel'
                          : nearbyCampus.kind === 'dj_booth'
                          ? 'Open-Air Festival'
                          : nearbyCampus.kind === 'ticket_counter'
                            ? 'Ticket Pavilion'
                            : nearbyCampus.kind === 'bike' || nearbyCampus.kind === 'bike_passenger'
                              ? 'Superbike'
                            : nearbyCampus.kind === 'vehicle' || nearbyCampus.kind === 'vehicle_passenger'
                              ? 'Campus Vehicle'
                              : 'Security Gate'}
                      </p>
                      <p className="font-serif text-base leading-tight whitespace-nowrap truncate">{nearbyCampus.label}</p>
                      {nearbyCampus.kind === 'ferris_wheel' && (
                        <p className="font-mono text-[9px] uppercase tracking-[0.12em] text-[#E6BA8A]">
                          {wheelAvailability.available}/{wheelAvailability.total} seats available
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => handleCampusInteract(nearbyCampus.kind)}
                      className="inline-flex h-8 shrink-0 items-center gap-1.5 bg-[#F5F1E8] px-3 text-xs font-medium text-[#141311] hover:bg-[#D4A373] cursor-pointer [text-shadow:none] whitespace-nowrap"
                    >
                      {nearbyCampus.kind === 'wheel_ticket' ? (
                        <Ticket className="h-3.5 w-3.5" aria-hidden="true" />
                      ) : nearbyCampus.kind === 'ferris_wheel' ? (
                        <Armchair className="h-3.5 w-3.5" aria-hidden="true" />
                      ) : nearbyCampus.kind === 'dj_booth' ? (
                        <Disc className="h-3.5 w-3.5" aria-hidden="true" />
                      ) : nearbyCampus.kind === 'ticket_counter' ? (
                        <Ticket className="h-3.5 w-3.5" aria-hidden="true" />
                      ) : nearbyCampus.kind === 'bike' || nearbyCampus.kind === 'bike_passenger' ? (
                        <Bike className="h-3.5 w-3.5" aria-hidden="true" />
                      ) : nearbyCampus.kind === 'vehicle' || nearbyCampus.kind === 'vehicle_passenger' ? (
                        <Car className="h-3.5 w-3.5" aria-hidden="true" />
                      ) : (
                        <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      {nearbyCampus.kind === 'wheel_ticket'
                        ? 'E · Ride tickets'
                        : nearbyCampus.kind === 'ferris_wheel'
                        ? wheelRide != null ? wheelExitPending ? 'E · Cancel exit' : 'E · Exit at platform' : 'E · Board wheel'
                        : nearbyCampus.kind === 'dj_booth'
                        ? 'E · DJ Console'
                        : nearbyCampus.kind === 'ticket_counter'
                          ? ticket && ticket.status === 'valid'
                            ? 'E · View Pass'
                            : 'E · Buy Ticket'
                          : nearbyCampus.kind === 'bike'
                            ? 'E · Mount Superbike'
                            : nearbyCampus.kind === 'bike_passenger'
                              ? 'E · Ride Passenger'
                          : nearbyCampus.kind === 'vehicle_passenger'
                            ? 'E · Ride Passenger'
                            : nearbyCampus.kind === 'vehicle'
                              ? 'E · Enter Car'
                              : 'E · Scan Ticket'}
                    </button>
                  </div>
                ) : seatedOn ? (
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-mono text-[9px] uppercase tracking-[0.14em] text-[#E6BA8A]">Resting</p>
                      <p className="font-serif text-base leading-tight whitespace-nowrap truncate">{seatedOn.label}</p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {nearbyArtwork && (
                        <button
                          type="button"
                          onClick={() => onOpenArtwork(nearbyArtwork)}
                          className="inline-flex h-8 items-center gap-1 border border-[#F5F1E8]/25 bg-[#12100E]/30 px-2.5 text-xs font-medium hover:bg-[#F5F1E8]/15 cursor-pointer whitespace-nowrap"
                        >
                          <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
                          Art
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setStandUpNonce((n) => n + 1)}
                        className="inline-flex h-8 items-center gap-1.5 bg-[#F5F1E8] px-3 text-xs font-medium text-[#141311] hover:bg-[#D4A373] cursor-pointer [text-shadow:none] whitespace-nowrap"
                      >
                        <Armchair className="h-3.5 w-3.5" aria-hidden="true" />
                        Stand · E
                      </button>
                    </div>
                  </div>
                ) : nearbyArtwork ? (
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-mono text-[9px] tracking-[0.14em] text-[#E6BA8A]">
                        {nearbyArtwork.accessionNumber}
                      </p>
                      <p className="font-serif text-base leading-tight whitespace-nowrap max-w-[160px] truncate">{nearbyArtwork.title}</p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {nearbySeat && (
                        <button
                          type="button"
                          onClick={() => handleSelectSeatSpot(nearbySeat)}
                          className="inline-flex h-8 items-center gap-1 border border-[#D4A373]/50 bg-[#12100E]/30 px-2 text-xs font-medium text-[#E8BC8A] hover:bg-[#D4A373] hover:text-[#141311] cursor-pointer"
                        >
                          <Armchair className="h-3.5 w-3.5" aria-hidden="true" />
                          Sit
                        </button>
                      )}
                      {audioGuide.isSupported() && (
                        <button
                          type="button"
                          onClick={() => {
                            audioGuide.speakArtwork(nearbyArtwork, currentRoom.title);
                            setSpeakingId(audioGuide.getSpeakingId());
                          }}
                          className={`inline-flex h-8 items-center gap-1 border px-2 text-xs font-medium cursor-pointer ${
                            speakingId === nearbyArtwork.id
                              ? 'border-[#D4A373] bg-[#D4A373] text-[#141311] [text-shadow:none]'
                              : 'border-[#F5F1E8]/25 bg-[#12100E]/30 hover:bg-[#F5F1E8]/15'
                          }`}
                        >
                          <Headphones className="h-3.5 w-3.5" aria-hidden="true" />
                          Listen
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onOpenArtwork(nearbyArtwork)}
                        className="inline-flex h-8 items-center gap-1.5 bg-[#F5F1E8] px-3 text-xs font-medium text-[#141311] hover:bg-[#D4A373] cursor-pointer [text-shadow:none] whitespace-nowrap"
                      >
                        <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
                        E · View
                      </button>
                    </div>
                  </div>
                ) : nearbySeat ? (
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-mono text-[9px] uppercase tracking-[0.14em] text-[#E6BA8A]">
                        {nearbySeat.kind === 'chair' ? 'Seating' : 'Bench'}
                      </p>
                      <p className="font-serif text-base leading-tight whitespace-nowrap truncate">{nearbySeat.label}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleSelectSeatSpot(nearbySeat)}
                      className="inline-flex h-8 shrink-0 items-center gap-1.5 bg-[#F5F1E8] px-3 text-xs font-medium text-[#141311] hover:bg-[#D4A373] cursor-pointer [text-shadow:none] whitespace-nowrap"
                    >
                      <Armchair className="h-3.5 w-3.5" aria-hidden="true" />
                      E · Sit
                    </button>
                  </div>
                ) : null}
              </>
            )}
          </div>
        )}

      {/* Transparent Bottom-Right Vehicle Telemetry OR Compact Corner Quick Dock */}
      {controlsActive && isDriving && (
        <div className="fixed bottom-4 right-4 z-20 flex items-center gap-3.5 border border-[#F5F1E8]/22 bg-[#12100E]/28 px-4 py-2.5 text-[#F5F1E8] [text-shadow:0_1px_4px_rgba(0,0,0,0.9)]">
          <div className="flex items-baseline gap-1.5">
            <span className="font-mono text-3xl font-medium tabular-nums text-[#F5F1E8]">
              {vehicleTelemetry.speedKmh}
            </span>
            <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#E6BA8A]">
              km/h
            </span>
          </div>
          <span className="h-6 w-[1px] bg-[#F5F1E8]/22" aria-hidden="true" />
          <div className="font-mono text-sm text-[#E6BA8A]">
            {vehicleTelemetry.gear}
          </div>
          {activeVehicleKind === 'bike' && (
            <span className="max-w-[210px] text-[9px] leading-3 text-[#F5F1E8]/80">
              W/↑ accelerate · S/↓ reverse · A/D/←/→ steer · Space brake · Shift+W boost
            </span>
          )}
          {vehicleTelemetry.drifting && (
            <span className="border border-[#D4A373]/80 bg-[#D4A373]/22 px-2 py-0.5 font-mono text-[10px] font-medium uppercase tracking-[0.18em] text-[#F4D0A4]">
              DRIFT {vehicleTelemetry.slipAngleDeg ? `${vehicleTelemetry.slipAngleDeg}°` : ''}
            </span>
          )}
          <button
            type="button"
            onClick={() => {
              const isBike = activeVehicleKind === 'bike';
              const vehicleTransform = isBike ? bikePosRef.current : vehiclePosRef.current;
              handleExitVehicle(
                isBike
                  ? bikeDismountWorldPosition(vehicleTransform, -1)
                  : new THREE.Vector3(
                    vehicleTransform.x - Math.cos(vehicleTransform.yaw) * 1.95,
                    0,
                    vehicleTransform.z + Math.sin(vehicleTransform.yaw) * 1.95
                  ),
                vehicleTransform.yaw,
                isBike ? vehicleTransform : undefined
              );
            }}
            className="h-8 bg-[#F5F1E8] px-3 text-xs font-medium text-[#141311] hover:bg-[#D4A373] whitespace-nowrap cursor-pointer [text-shadow:none]"
          >
            Exit · E
          </button>
        </div>
      )}

      {controlsActive && !isDriving && (
        <div className="hud-controls fixed bottom-4 right-4 z-20 flex w-fit max-w-[min(540px,calc(100vw-2rem))] flex-col items-end gap-1.5 [text-shadow:0_1px_3px_rgba(0,0,0,0.88)]">
          <button
            type="button"
            aria-expanded={showHudDrawer}
            aria-controls="world-controls-drawer"
            onClick={() => setShowHudDrawer((open) => !open)}
            className="inline-flex h-9 items-center gap-2 rounded-sm border border-[#D4A373]/45 bg-[#12100E]/35 px-3 text-[11px] font-medium uppercase tracking-[0.12em] text-[#F5F1E8] backdrop-blur-sm transition-colors hover:bg-[#D4A373]/25"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
            Controls
          </button>
          {showHudDrawer && <div id="world-controls-drawer" className="flex w-fit max-w-full flex-col items-end gap-1.5">
          {/* Row 0: Loyal Puppy Companion Controls — Lucky */}
          <div className="flex w-fit max-w-full flex-wrap items-center justify-end gap-0.5 rounded-sm border border-[#D4A373]/38 bg-[#12100E]/18 p-1 text-[11px] text-[#F5F1E8] backdrop-blur-sm">
            <span className="inline-flex h-7 items-center gap-1.5 px-2 font-mono text-[10px] font-medium uppercase tracking-[0.16em] text-[#E6BA8A]">
              <PawPrint className="h-3 w-3" aria-hidden="true" />
              Lucky
            </span>
            <span className="h-3.5 w-[1px] bg-[#F5F1E8]/18" aria-hidden="true" />
            <button
              type="button"
              onClick={() => {
                visitorSync.sendLuckyCommand('come');
                showToast('Lucky is coming!');
              }}
              className="h-7 px-2 font-medium text-[#F5F1E8] transition-colors hover:bg-[#D4A373] hover:text-[#141311] hover:[text-shadow:none] whitespace-nowrap cursor-pointer"
            >
              COME LUCKY
            </button>
            <button
              type="button"
              onClick={() => {
                const next = luckyMode === 'sit' ? 'follow' : 'sit';
                visitorSync.sendLuckyCommand(next);
                showToast(next === 'sit' ? 'Lucky is sitting nearby.' : 'Lucky is following you!');
              }}
              className={`h-7 px-2 font-medium transition-colors whitespace-nowrap cursor-pointer ${
                luckyMode === 'sit'
                  ? 'bg-[#D4A373] text-[#141311] [text-shadow:none]'
                  : 'text-[#EAE2D6] hover:bg-[#F5F1E8]/12'
              }`}
            >
              {luckyMode === 'sit' ? 'FOLLOW ME' : 'SIT'}
            </button>
            <button
              type="button"
              onClick={() => {
                visitorSync.sendLuckyCommand('pet');
                showToast('Good boy, Lucky!');
              }}
              title="Pet Lucky on the head"
              aria-label="Pet Lucky"
              className="inline-flex h-7 items-center gap-1 px-2 font-medium text-[#F5F1E8] transition-colors hover:bg-[#E88B96]/24 whitespace-nowrap cursor-pointer"
            >
              <Heart className="h-3 w-3 text-[#E88B96]" aria-hidden="true" />
              Pet
            </button>
          </div>

          {/* Row 1: Compact Location Quick Navigation */}
          <div className="flex w-fit max-w-full flex-wrap items-center justify-end gap-0.5 rounded-sm border border-[#F5F1E8]/18 bg-[#12100E]/18 p-1 text-[11px] text-[#F5F1E8] backdrop-blur-sm">
            <span className="mr-1 px-2 font-mono text-[9px] font-medium uppercase tracking-[0.16em] text-[#A89E90]">Places</span>
            <button
              type="button"
              onClick={teleportToCampus}
              title="Campus South & Ticket Pavilion"
              className={`h-7 px-2 font-medium transition-colors whitespace-nowrap cursor-pointer ${
                campusZone
                  ? 'bg-[#D4A373] text-[#141311] [text-shadow:none]'
                  : 'text-[#EAE2D6] hover:bg-[#F5F1E8]/12'
              }`}
            >
              Campus
            </button>

            {OUTDOOR_QUICK_PLACES.map((place) => (
              <button
                key={place.id}
                type="button"
                onClick={() => teleportToOutdoorPlace(place)}
                title={`Go to ${place.title}`}
                className={`h-7 px-2 font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  campusZone?.title === place.title
                    ? 'bg-[#D4A373] text-[#141311] [text-shadow:none]'
                    : 'text-[#EAE2D6] hover:bg-[#F5F1E8]/12'
                }`}
              >
                {place.label}
              </button>
            ))}

            {ROOM_ZONES.map((room) => (
              <button
                key={room.id}
                type="button"
                onClick={() => teleportToRoom(room)}
                title={room.title}
                className={`h-7 px-2 font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  !campusZone && currentRoom.id === room.id
                    ? 'bg-[#F5F1E8] text-[#141311] [text-shadow:none]'
                    : 'text-[#EAE2D6] hover:bg-[#F5F1E8]/12'
                }`}
              >
                {room.id === 'atrium' ? (
                  <span className="inline-flex items-center gap-1">
                    <Home className="h-3 w-3" aria-hidden="true" />
                    Atrium
                  </span>
                ) : (
                  room.code
                )}
              </button>
            ))}
          </div>

          {/* Row 2: Compact Audio, Lighting & Graphics Controls */}
          <div className="flex w-fit max-w-full flex-wrap items-center justify-end gap-0.5 rounded-sm border border-[#F5F1E8]/18 bg-[#12100E]/18 p-1 text-[11px] text-[#F5F1E8] backdrop-blur-sm">
            <span className="mr-1 px-2 font-mono text-[9px] font-medium uppercase tracking-[0.16em] text-[#A89E90]">World</span>
            <div className="inline-flex h-7 items-center gap-1.5 px-1.5">
              <button
                type="button"
                onClick={() => setSfxOn(spatialAudio.toggle())}
                aria-label="Toggle environmental sound effects"
                className={`inline-flex h-7 items-center gap-1 px-1 whitespace-nowrap cursor-pointer ${
                  sfxOn
                    ? 'text-[#F5F1E8] hover:text-[#D4A373]'
                    : 'text-[#9A9286] hover:text-[#F5F1E8]'
                }`}
              >
                {sfxOn ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
                SFX
              </button>
              <input
                type="range"
                min={0}
                max={100}
                step={5}
                value={sfxOn ? Math.round(sfxVol * 100) : 0}
                aria-label="Environmental SFX volume"
                title={`Audio volume: ${sfxOn ? Math.round(sfxVol * 100) : 0}%`}
                onChange={(e) => {
                  const next = Number(e.target.value) / 100;
                  setSfxVol(spatialAudio.setMasterVolume(next));
                  setSfxOn(next > 0);
                }}
                className="h-1 w-14 cursor-pointer accent-[#D4A373]"
              />
            </div>

            <span className="h-3.5 w-[1px] bg-[#F5F1E8]/18" aria-hidden="true" />

            <button
              type="button"
              onClick={() => {
                setWaveNonce((n) => n + 1);
                visitorSync.sendWave(nearbyVisitor?.id);
              }}
              aria-label="Wave gesture"
              className="inline-flex h-7 items-center gap-1 px-2 text-[#EAE2D6] hover:bg-[#F5F1E8]/12 whitespace-nowrap cursor-pointer"
            >
              <Hand className="h-3.5 w-3.5" aria-hidden="true" />
              Wave
            </button>

            <span className="h-3.5 w-[1px] bg-[#F5F1E8]/18" aria-hidden="true" />

            <span className="h-3.5 w-[1px] bg-[#F5F1E8]/18" aria-hidden="true" />

            <span className="h-3.5 w-[1px] bg-[#F5F1E8]/18" aria-hidden="true" />

            <button
              type="button"
              onClick={() => setMusicOn(ambientAudio.toggle())}
              aria-label="Toggle ambient music"
              className={`inline-flex h-7 items-center gap-1 px-2 whitespace-nowrap cursor-pointer ${
                musicOn
                  ? 'bg-[#D4A373] text-[#141311] [text-shadow:none]'
                  : 'text-[#EAE2D6] hover:bg-[#F5F1E8]/12'
              }`}
            >
              {musicOn ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
              Music
            </button>

            <span className="h-3.5 w-[1px] bg-[#F5F1E8]/18" aria-hidden="true" />

            <button
              type="button"
              onClick={onToggleSpotlights}
              aria-label="Toggle gallery lights"
              className="inline-flex h-7 items-center gap-1 px-2 text-[#EAE2D6] hover:bg-[#F5F1E8]/12 whitespace-nowrap cursor-pointer"
            >
              <Lamp className="h-3.5 w-3.5" />
              {settings.showSpotlights ? 'Lights' : 'Dim'}
            </button>

            <span className="h-3.5 w-[1px] bg-[#F5F1E8]/18" aria-hidden="true" />

            <button
              type="button"
              onClick={cycleDayNight}
              title={`Sky: ${dayNightMode === 'auto' ? 'Auto day/night' : dayNightMode === 'day' ? 'Daylight' : 'Night'}`}
              aria-label="Cycle day and night sky"
              className="inline-flex h-7 items-center gap-1 px-2 text-[#EAE2D6] hover:bg-[#F5F1E8]/12 whitespace-nowrap cursor-pointer"
            >
              {dayNightMode === 'night' ? <Moon className="h-3.5 w-3.5" /> : <Sun className="h-3.5 w-3.5" />}
              {dayNightMode === 'auto' ? 'Sky Auto' : dayNightMode === 'day' ? 'Day' : 'Night'}
            </button>

            <span className="h-3.5 w-[1px] bg-[#F5F1E8]/18" aria-hidden="true" />

            <button
              type="button"
              onClick={cycleQuality}
              title={`Graphics quality: ${qualityTier === 'auto' ? `Auto (${quality.label})` : quality.label}`}
              aria-label="Cycle graphics quality"
              className="inline-flex h-7 items-center gap-1 px-2 text-[#EAE2D6] hover:bg-[#F5F1E8]/12 whitespace-nowrap cursor-pointer"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
              {qualityTier === 'auto' ? 'Auto' : quality.label}
            </button>

            <span className="h-3.5 w-[1px] bg-[#F5F1E8]/18" aria-hidden="true" />

            <button
              type="button"
              onClick={() => setShowNameplates((visible) => !visible)}
              aria-pressed={showNameplates}
              title="Toggle floating visitor and Lucky names"
              className={`inline-flex h-7 items-center gap-1 px-2 whitespace-nowrap cursor-pointer ${
                showNameplates ? 'text-[#EAE2D6] hover:bg-[#F5F1E8]/12' : 'text-[#9A9286] hover:bg-[#F5F1E8]/12'
              }`}
            >
              Names {showNameplates ? 'On' : 'Off'}
            </button>
          </div>
          </div>}
        </div>
      )}

      {/* Responsive Mobile Touch Controls & Lucky Quick Actions (auto-shown strictly below md) */}
      {controlsActive && !isDriving && (
        <>
          <div className="hud-controls fixed right-3 top-20 z-20 flex flex-col gap-1 border border-[#D4A373]/38 bg-[#12100E]/68 p-1 text-[10px] font-medium text-[#F5F1E8] md:hidden">
            <button
              type="button"
              onClick={() => {
                visitorSync.sendLuckyCommand('come');
                showToast('Lucky is coming!');
              }}
              className="inline-flex h-7 items-center justify-center gap-1 bg-[#D4A373]/22 px-2 text-[#F7E8D2] whitespace-nowrap"
            >
              <PawPrint className="h-3 w-3" aria-hidden="true" />
              COME LUCKY
            </button>
            <div className="flex gap-1">
              <button
                type="button"
                onClick={() => {
                  const next = luckyMode === 'sit' ? 'follow' : 'sit';
                  visitorSync.sendLuckyCommand(next);
                  showToast(next === 'sit' ? 'Lucky is sitting nearby.' : 'Lucky is following you!');
                }}
                className={`h-7 flex-1 px-2 whitespace-nowrap ${
                  luckyMode === 'sit' ? 'bg-[#D4A373] text-[#141311]' : 'bg-[#F5F1E8]/12 text-[#F5F1E8]'
                }`}
              >
                {luckyMode === 'sit' ? 'FOLLOW ME' : 'SIT'}
              </button>
              <button
                type="button"
                onClick={() => {
                  visitorSync.sendLuckyCommand('pet');
                  showToast('Good boy, Lucky!');
                }}
                aria-label="Pet Lucky"
                className="inline-flex h-7 items-center justify-center bg-[#E88B96]/22 px-2 text-[#F5F1E8]"
              >
                <Heart className="h-3 w-3 text-[#E88B96]" aria-hidden="true" />
              </button>
            </div>
          </div>

          <MobileTouchControls
            touchInputRef={touchInputRef}
            canInteract={Boolean(nearbyArtwork || nearbyCampus || nearbySeat)}
            onInteract={() => {
              if (nearbyCampus) handleCampusInteract(nearbyCampus.kind);
              else if (nearbyArtwork) onOpenArtwork(nearbyArtwork);
              else if (nearbySeat) handleSelectSeatSpot(nearbySeat);
            }}
          />
        </>
      )}

      {/* Campus Modals (Ticket Purchase / Digital Pass / Security Scanner) */}
      {showWheelTicket && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4" onClick={() => setShowWheelTicket(false)}>
          <section role="dialog" aria-modal="true" aria-label="Observation Wheel tickets" onClick={event => event.stopPropagation()}
            className="w-full max-w-sm border border-[#9f8058] bg-[#1b211f] p-6 text-[#f5f1e8] shadow-2xl">
            <p className="font-mono text-[10px] uppercase tracking-widest text-[#e6ba8a]">Park ticket counter</p>
            <h2 className="mt-2 font-serif text-2xl">Observation Wheel</h2>
            <p className="mt-3 text-sm text-[#d3c9b9]">{wheelPass ? 'Your complimentary ride pass is ready.' : 'Collect a complimentary simulated ticket for one full rotation.'}</p>
            <div className="mt-5 flex gap-3">
              <button type="button" className="bg-[#e6ba8a] px-4 py-2 text-sm font-medium text-[#141311]" onClick={() => {
                setWheelPass(true); setShowWheelTicket(false); showToast('Ride pass ready. Follow the walkway to the boarding platform.');
              }}>{wheelPass ? 'Done' : 'Collect ride pass'}</button>
              <button type="button" className="border border-[#776c5c] px-4 py-2 text-sm" onClick={() => setShowWheelTicket(false)}>Close</button>
            </div>
          </section>
        </div>
      )}

      {showTicketModal && (
        <TicketPurchaseModal
          museumName={settings.museumName}
          defaultVisitorName={visitorProfile?.displayName ?? 'Gallery Guest'}
          existingTicket={ticket}
          onConfirmPurchase={handleConfirmPurchase}
          onClose={() => setShowTicketModal(false)}
          onProceedToVehicle={() => {
            setShowTicketModal(false);
            showToast('Walk east to the parked coupe and press E to drive!');
          }}
        />
      )}

      {showPassModal && ticket && (
        <TicketPassModal
          ticket={ticket}
          remainingSeconds={remainingSeconds}
          onClose={() => setShowPassModal(false)}
        />
      )}

      {showScannerModal && (
        <TicketScannerModal
          ticket={ticket}
          outcome={lastScanOutcome}
          onScanNow={handleScanNow}
          onClose={() => setShowScannerModal(false)}
        />
      )}

      {showFestivalModal && (
        <FestivalModal
          currentTrackId={djState.currentTrackId}
          isPlaying={djState.isPlaying}
          controllerName={djState.controllerName}
          selfId={visitorProfile?.id ?? null}
          controllerId={djState.controllerId}
          audioMode={audioMode}
          queue={djState.queue}
          onClose={() => setShowFestivalModal(false)}
          onPlayTrack={(trackId) => {
            startLocalDJTrack(trackId);
            if (audioMode === 'shared') {
              visitorSync.sendDJTrack(trackId);
            } else {
              setDjState((prev) => ({ ...prev, currentTrackId: trackId, isPlaying: true }));
            }
          }}
          onTogglePlay={() => {
            const nextPlaying = !djState.isPlaying;
            if (nextPlaying) {
              startLocalDJTrack(djState.currentTrackId, djAudio.getPlaybackPosition().seconds);
            } else {
              djAudio.stop();
              djPlayingRef.current.playing = false;
            }
            if (audioMode === 'shared') {
              visitorSync.sendDJPlay(nextPlaying);
            } else {
              setDjState((prev) => ({ ...prev, isPlaying: nextPlaying }));
            }
          }}
          onClaimControl={() => {
            visitorSync.sendDJClaim();
          }}
          onReleaseControl={() => {
            visitorSync.sendDJRelease();
          }}
          onSetVolume={(vol) => {
            djAudio.setVolume(vol);
          }}
          onSeek={(seconds) => {
            djAudio.seek(seconds);
            if (audioMode === 'shared') visitorSync.sendDJSeek(seconds);
          }}
          onSetBass={(bass) => {
            djAudio.setBass(bass);
          }}
          onToggleAudioMode={() => {
            setAudioMode((prev) => {
              const next = prev === 'shared' ? 'personal' : 'shared';
              djAudio.setPersonalMode(next === 'personal');
              showToast(
                next === 'personal'
                  ? 'Switched to personal mix inside the festival area'
                  : 'Switched to Shared Festival Speakers mode'
              );
              return next;
            });
          }}
          onRequestTrack={(trackId) => {
            const track = getDJTrack(trackId);
            if (!track) return;
            visitorSync.sendDJRequest(track.id, track.title, track.artist);
            showToast(`Requested "${track.title}"`);
          }}
          onTriggerFx={(fx) => {
            if (audioMode === 'shared') visitorSync.sendDJFx(fx);
            else djAudio.triggerSoundEffect(fx);
          }}
        />
      )}
    </div>
  );
}
