import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import {
  CAMPUS_BOUNDS,
  CAMPUS_STATIC_COLLIDERS,
  DROPOFF_ZONE_CENTER,
  DROPOFF_ZONE_RADIUS,
  getRoadBumpHeight,
  VEHICLE_EXTRA_COLLIDERS,
  VEHICLE_SPAWN_POS,
  VEHICLE_SPAWN_YAW,
} from './campusLayout';
import {
  CAR_WHEEL_FRONT_Z,
  CAR_WHEEL_RADIUS,
  CAR_WHEEL_REAR_Z,
  CAR_WHEEL_TRACK_HALF,
  DetailedWheel,
  LuxuryCarBody,
  useSharedCarAssets,
} from './LuxuryCarModel';
import { VehicleTelemetry } from '../types/campus';
import { VehicleSeatRole } from '../types/visitor';
import { visitorSync } from '../lib/visitorSync';

interface CampusVehicleProps {
  isDriving: boolean;
  vehicleRole?: VehicleSeatRole;
  remoteDriverPresent?: boolean;
  inputActive: boolean;
  speedOutRef?: React.MutableRefObject<number>;
  driftOutRef?: React.MutableRefObject<number>;
  onSpeedBumpHit?: (intensity: number) => void;
  onExitVehicle: (exitPos: THREE.Vector3, exitYaw: number) => void;
  onVehiclePosUpdate: (x: number, z: number, yaw: number) => void;
  onArrivedDropOff: () => void;
  onTelemetryChange: (tel: VehicleTelemetry) => void;
  resetNonce?: number;
}

const WHEEL_RADIUS = CAR_WHEEL_RADIUS;
const WHEELBASE = CAR_WHEEL_REAR_Z - CAR_WHEEL_FRONT_Z;
const MAX_SPEED_FWD = 18.5; // ~66 km/h exhilarating smooth campus drive
const MAX_SPEED_REV = -6.5;
const ENGINE_ACCEL = 11.2;
const BRAKE_DECEL = 19.5;
const COAST_DRAG = 4.6;
const MAX_STEER_ANGLE = 0.56;

const _chaseIdeal = new THREE.Vector3();
const _chaseLook = new THREE.Vector3();
const _camFwd = new THREE.Vector3();
const _smokeDummy = new THREE.Object3D();
const _skidDummy = new THREE.Object3D();
const ALL_VEHICLE_COLLIDERS = [...CAMPUS_STATIC_COLLIDERS, ...VEHICLE_EXTRA_COLLIDERS];

const SMOKE_POOL_SIZE = 56;
const SKID_POOL_SIZE = 160;
const MAX_SLIP_RAD = 0.74;

interface SmokeParticle {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  life: number;
  scale0: number;
  rot: number;
  rotVel: number;
}

interface SkidMark {
  active: boolean;
  x: number;
  z: number;
  yaw: number;
  len: number;
  age: number;
  maxAge: number;
  peakAlpha: number;
}

function createDriftSmokeTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, size, size);
    const g = ctx.createRadialGradient(size * 0.5, size * 0.5, size * 0.05, size * 0.5, size * 0.5, size * 0.48);
    g.addColorStop(0.0, 'rgba(232, 232, 236, 0.92)');
    g.addColorStop(0.38, 'rgba(216, 218, 224, 0.62)');
    g.addColorStop(0.72, 'rgba(195, 198, 206, 0.22)');
    g.addColorStop(1.0, 'rgba(195, 198, 206, 0.0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
    // Subtle multi-lobe softness for wispy rubber smoke
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      const cx = size * 0.5 + Math.cos(a) * size * 0.14;
      const cy = size * 0.5 + Math.sin(a) * size * 0.14;
      const sub = ctx.createRadialGradient(cx, cy, 2, cx, cy, size * 0.24);
      sub.addColorStop(0, 'rgba(242, 242, 246, 0.25)');
      sub.addColorStop(1, 'rgba(242, 242, 246, 0)');
      ctx.fillStyle = sub;
      ctx.beginPath();
      ctx.arc(cx, cy, size * 0.24, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createDriftEffectAssets() {
  const smokeTex = createDriftSmokeTexture();

  const smokeGeo = new THREE.PlaneGeometry(1, 1);
  const smokeAlphas = new Float32Array(SMOKE_POOL_SIZE);
  smokeGeo.setAttribute('aAlpha', new THREE.InstancedBufferAttribute(smokeAlphas, 1));
  const smokeMat = new THREE.ShaderMaterial({
    uniforms: {
      uMap: { value: smokeTex },
      uTint: { value: new THREE.Color('#D9DCE2') },
    },
    vertexShader: `
      attribute float aAlpha;
      varying vec2 vUv;
      varying float vAlpha;
      void main() {
        vUv = uv;
        vAlpha = aAlpha;
        vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: `
      uniform sampler2D uMap;
      uniform vec3 uTint;
      varying vec2 vUv;
      varying float vAlpha;
      void main() {
        if (vAlpha <= 0.005) discard;
        vec4 tex = texture2D(uMap, vUv);
        float a = tex.a * vAlpha;
        if (a <= 0.005) discard;
        gl_FragColor = vec4(tex.rgb * uTint, a);
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const skidGeo = new THREE.PlaneGeometry(0.24, 1);
  skidGeo.rotateX(-Math.PI / 2);
  const skidAlphas = new Float32Array(SKID_POOL_SIZE);
  skidGeo.setAttribute('aAlpha', new THREE.InstancedBufferAttribute(skidAlphas, 1));
  const skidMat = new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color('#0E0E10') },
    },
    vertexShader: `
      attribute float aAlpha;
      varying vec2 vUv;
      varying float vAlpha;
      void main() {
        vUv = uv;
        vAlpha = aAlpha;
        vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      varying vec2 vUv;
      varying float vAlpha;
      void main() {
        if (vAlpha <= 0.005) discard;
        float edge = 1.0 - smoothstep(0.32, 0.5, abs(vUv.x - 0.5));
        float endFade = smoothstep(0.0, 0.16, vUv.y) * smoothstep(1.0, 0.84, vUv.y);
        gl_FragColor = vec4(uColor, vAlpha * (0.55 + 0.45 * edge) * endFade);
      }
    `,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });

  return { smokeTex, smokeGeo, smokeMat, smokeAlphas, skidGeo, skidMat, skidAlphas };
}

function pushOutOfBox(
  pos: THREE.Vector3,
  radius: number,
  minX: number,
  maxX: number,
  minZ: number,
  maxZ: number
): boolean {
  const cx = THREE.MathUtils.clamp(pos.x, minX, maxX);
  const cz = THREE.MathUtils.clamp(pos.z, minZ, maxZ);
  const dx = pos.x - cx;
  const dz = pos.z - cz;
  const d2 = dx * dx + dz * dz;
  if (d2 >= radius * radius) return false;
  if (d2 > 1e-6) {
    const d = Math.sqrt(d2);
    const push = radius - d;
    pos.x += (dx / d) * push;
    pos.z += (dz / d) * push;
  } else {
    const dL = Math.abs(pos.x - minX);
    const dR = Math.abs(maxX - pos.x);
    const dT = Math.abs(pos.z - minZ);
    const dB = Math.abs(maxZ - pos.z);
    const m = Math.min(dL, dR, dT, dB);
    if (m === dL) pos.x = minX - radius;
    else if (m === dR) pos.x = maxX + radius;
    else if (m === dT) pos.z = minZ - radius;
    else pos.z = maxZ + radius;
  }
  return true;
}

/**
 * Composite multi-part luxury grand tourer coupe with real steering front wheels,
 * ground-locked tire rolling, body pitch/roll suspension, LED headlights/brake/reverse lights,
 * smooth third-person chase camera, and campus collision detection.
 */
export function CampusVehicle({
  isDriving,
  vehicleRole = 'none',
  remoteDriverPresent = false,
  inputActive,
  speedOutRef,
  driftOutRef,
  onSpeedBumpHit,
  onExitVehicle,
  onVehiclePosUpdate,
  onArrivedDropOff,
  onTelemetryChange,
  resetNonce = 0,
}: CampusVehicleProps) {
  const { camera, gl } = useThree();

  const carGroupRef = useRef<THREE.Group>(null);
  const bodyRef = useRef<THREE.Group>(null);
  const flPivotRef = useRef<THREE.Group>(null);
  const frPivotRef = useRef<THREE.Group>(null);
  const rlPivotRef = useRef<THREE.Group>(null);
  const rrPivotRef = useRef<THREE.Group>(null);
  const wheelMeshesRef = useRef<(THREE.Group | null)[]>([null, null, null, null]);
  const headlightTargetRef = useRef<THREE.Object3D>(null);
  const spotLightRef = useRef<THREE.SpotLight>(null);

  const posRef = useRef(new THREE.Vector3(...VEHICLE_SPAWN_POS));
  const yawRef = useRef(VEHICLE_SPAWN_YAW);
  const speedRef = useRef(0);
  const steerRef = useRef(0);
  const slipAngleRef = useRef(0);
  const driftIntensityRef = useRef(0);
  const lastDriftEmitRef = useRef(false);
  const wheelSpinRef = useRef(0);
  const pitchRef = useRef(0);
  const rollRef = useRef(0);
  const suspYRef = useRef(0);
  const suspVelRef = useRef(0);
  const prevFrontBumpRef = useRef(0);
  const prevRearBumpRef = useRef(0);
  const headlightsOnRef = useRef(true);
  const arrivedFiredRef = useRef(false);
  const lastTelRef = useRef(0);

  // Drift tire smoke & skid mark instanced pools
  const smokeMeshRef = useRef<THREE.InstancedMesh>(null);
  const skidMeshRef = useRef<THREE.InstancedMesh>(null);
  const smokePoolRef = useRef<SmokeParticle[]>(
    Array.from({ length: SMOKE_POOL_SIZE }, () => ({
      active: false,
      x: 0,
      y: -10,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      age: 0,
      life: 1,
      scale0: 0.4,
      rot: 0,
      rotVel: 0,
    }))
  );
  const skidPoolRef = useRef<SkidMark[]>(
    Array.from({ length: SKID_POOL_SIZE }, () => ({
      active: false,
      x: 0,
      z: 0,
      yaw: 0,
      len: 0.5,
      age: 0,
      maxAge: 14,
      peakAlpha: 0.45,
    }))
  );
  const smokeCursorRef = useRef(0);
  const skidCursorRef = useRef(0);
  const smokeSpawnTimerRef = useRef(0);
  const lastSkidLeftRef = useRef<{ x: number; z: number; valid: boolean }>({ x: 0, z: 0, valid: false });
  const lastSkidRightRef = useRef<{ x: number; z: number; valid: boolean }>({ x: 0, z: 0, valid: false });
  const driftAssets = useMemo(() => createDriftEffectAssets(), []);

  useEffect(() => {
    // Initialize hidden matrices cleanly on first mount
    _smokeDummy.position.set(0, -100, 0);
    _smokeDummy.scale.set(0.001, 0.001, 0.001);
    _smokeDummy.updateMatrix();
    if (smokeMeshRef.current) {
      for (let i = 0; i < SMOKE_POOL_SIZE; i++) smokeMeshRef.current.setMatrixAt(i, _smokeDummy.matrix);
      smokeMeshRef.current.instanceMatrix.needsUpdate = true;
    }
    if (skidMeshRef.current) {
      for (let i = 0; i < SKID_POOL_SIZE; i++) skidMeshRef.current.setMatrixAt(i, _smokeDummy.matrix);
      skidMeshRef.current.instanceMatrix.needsUpdate = true;
    }
    return () => {
      driftAssets.smokeGeo.dispose();
      driftAssets.smokeMat.dispose();
      driftAssets.smokeTex.dispose();
      driftAssets.skidGeo.dispose();
      driftAssets.skidMat.dispose();
    };
  }, [driftAssets]);

  // Third-person driving chase camera refs
  const orbitYawOffsetRef = useRef(0);
  const orbitPitchRef = useRef(0.24);
  const lastDragTimeRef = useRef(-10);
  const camPosRef = useRef(new THREE.Vector3());
  const camLookRef = useRef(new THREE.Vector3());
  const camInitRef = useRef(false);

  const keysRef = useRef<Record<string, boolean>>({});
  const brakeLightMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const revLightMatRef = useRef<THREE.MeshStandardMaterial>(null);

  const carAssets = useSharedCarAssets();

  // Wire spotlight target
  useEffect(() => {
    if (spotLightRef.current && headlightTargetRef.current) {
      spotLightRef.current.target = headlightTargetRef.current;
    }
  }, []);

  // Reset vehicle position on visit reset
  useEffect(() => {
    if (resetNonce <= 0) return;
    posRef.current.set(...VEHICLE_SPAWN_POS);
    yawRef.current = VEHICLE_SPAWN_YAW;
    speedRef.current = 0;
    steerRef.current = 0;
    slipAngleRef.current = 0;
    driftIntensityRef.current = 0;
    if (driftOutRef) driftOutRef.current = 0;
    wheelSpinRef.current = 0;
    arrivedFiredRef.current = false;
    camInitRef.current = false;
    lastSkidLeftRef.current.valid = false;
    lastSkidRightRef.current.valid = false;
    for (const p of smokePoolRef.current) p.active = false;
    for (const s of skidPoolRef.current) s.active = false;
    if (carGroupRef.current) {
      carGroupRef.current.position.copy(posRef.current);
      carGroupRef.current.rotation.y = yawRef.current;
    }
    onVehiclePosUpdate(posRef.current.x, posRef.current.z, yawRef.current);
  }, [resetNonce, onVehiclePosUpdate, driftOutRef]);

  // Report initial spawn position
  useEffect(() => {
    onVehiclePosUpdate(posRef.current.x, posRef.current.z, yawRef.current);
  }, [onVehiclePosUpdate]);

  // Keyboard & mouse-look handlers while driving
  useEffect(() => {
    const dom = gl.domElement;
    let dragging = false;
    let lastX = 0;
    let lastY = 0;

    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      keysRef.current[e.code] = true;

      if (!isDriving || !inputActive) return;

      if (e.code === 'Space') {
        e.preventDefault();
      } else if (e.code === 'KeyE') {
        e.preventDefault();
        // Safe exit beside driver door (-X) or passenger door (+X)
        const rightX = Math.cos(yawRef.current);
        const rightZ = -Math.sin(yawRef.current);
        const sideSign = vehicleRole === 'passenger' ? 1 : -1;
        const exitPos = new THREE.Vector3(
          posRef.current.x + sideSign * rightX * 1.95,
          0,
          posRef.current.z + sideSign * rightZ * 1.95
        );
        if (vehicleRole === 'driver') {
          speedRef.current = 0;
          slipAngleRef.current = 0;
          driftIntensityRef.current = 0;
          if (driftOutRef) driftOutRef.current = 0;
        }
        camInitRef.current = false;
        keysRef.current['KeyE'] = false;
        onExitVehicle(exitPos, yawRef.current);
      } else if (e.code === 'KeyL' && vehicleRole === 'driver') {
        headlightsOnRef.current = !headlightsOnRef.current;
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      keysRef.current[e.code] = false;
    };

    const onPointerDown = (e: PointerEvent) => {
      if (!isDriving || !inputActive) return;
      dragging = true;
      lastX = e.clientX;
      lastY = e.clientY;
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!isDriving || !inputActive || !dragging) return;
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      lastX = e.clientX;
      lastY = e.clientY;
      orbitYawOffsetRef.current -= dx * 0.0046;
      orbitPitchRef.current = THREE.MathUtils.clamp(orbitPitchRef.current + dy * 0.0034, 0.08, 0.65);
      lastDragTimeRef.current = performance.now() * 0.001;
    };

    const onPointerUp = () => {
      dragging = false;
    };

    const onBlur = () => {
      keysRef.current = {};
      dragging = false;
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    dom.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      dom.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
    };
  }, [isDriving, vehicleRole, inputActive, gl, onExitVehicle, driftOutRef]);

  useFrame((state, rawDelta) => {
    const dt = Math.min(0.05, Math.max(0.001, rawDelta));
    const t = state.clock.elapsedTime;
    const keys = keysRef.current;

    const isLocalDriver = isDriving && vehicleRole === 'driver';
    const isRemoteDriven = !isLocalDriver && remoteDriverPresent;

    let throttle = 0;
    let braking = false;
    let handbrake = false;
    let reversing = false;
    let steerTarget = 0;

    if (isLocalDriver && inputActive) {
      if (keys['KeyW'] || keys['ArrowUp']) throttle += 1;
      if (keys['KeyS'] || keys['ArrowDown']) throttle -= 1;
      if (keys['KeyA'] || keys['ArrowLeft']) steerTarget += 1;
      if (keys['KeyD'] || keys['ArrowRight']) steerTarget -= 1;
      if (keys['Space']) handbrake = true;
    }

    const prevSpeed = speedRef.current;
    const prevX = posRef.current.x;
    const prevZ = posRef.current.z;

    if (isRemoteDriven) {
      // Smoothly interpolate to authoritative remote driver vehicle state
      const rv = visitorSync.vehicleState;
      const alpha = 1 - Math.exp(-12 * dt);
      posRef.current.x = THREE.MathUtils.lerp(posRef.current.x, rv.x, alpha);
      posRef.current.z = THREE.MathUtils.lerp(posRef.current.z, rv.z, alpha);
      let dYaw = rv.yaw - yawRef.current;
      while (dYaw > Math.PI) dYaw -= Math.PI * 2;
      while (dYaw < -Math.PI) dYaw += Math.PI * 2;
      yawRef.current += dYaw * alpha;
      speedRef.current = THREE.MathUtils.lerp(speedRef.current, rv.speed, alpha);
      steerRef.current = THREE.MathUtils.lerp(steerRef.current, rv.steer, alpha);
      headlightsOnRef.current = rv.headlightsOn;
      // Estimate remote drift visually when cornering fast
      const remoteSlipTarget =
        Math.abs(rv.speed) > 9.0 && Math.abs(rv.steer) > 0.24
          ? rv.steer * Math.min(1, (Math.abs(rv.speed) - 8) / 10) * 0.72
          : 0;
      slipAngleRef.current = THREE.MathUtils.damp(slipAngleRef.current, remoteSlipTarget, 5.5, dt);
      driftIntensityRef.current = THREE.MathUtils.damp(
        driftIntensityRef.current,
        Math.min(1, Math.abs(slipAngleRef.current) / 0.42),
        8,
        dt
      );
      braking = rv.speed < -0.2;
      reversing = rv.speed < -0.2;
    } else {
      // Speed-sensitive steering limit; allow extra counter-steer bite while drifting
      const speedFactor = 1 - Math.min(0.42, Math.abs(speedRef.current) / 30);
      const maxSteer = MAX_STEER_ANGLE * (handbrake ? 1.12 : speedFactor);
      steerRef.current = THREE.MathUtils.damp(
        steerRef.current,
        steerTarget * maxSteer,
        handbrake ? 9.5 : 7.5,
        dt
      );

      if (isLocalDriver && inputActive) {
        if (handbrake && speedRef.current > 2.0) {
          // Handbrake locks rear slightly — throttle holds a sweeping powerslide, coast bleeds speed smoothly
          const hbDrag = throttle > 0 ? 1.9 : 6.4;
          speedRef.current = Math.max(0, speedRef.current - hbDrag * dt);
          braking = true;
        } else if (throttle > 0) {
          if (speedRef.current < -0.2) {
            speedRef.current = Math.min(0, speedRef.current + BRAKE_DECEL * dt);
            braking = true;
          } else {
            speedRef.current = Math.min(MAX_SPEED_FWD, speedRef.current + ENGINE_ACCEL * dt);
          }
        } else if (throttle < 0) {
          if (speedRef.current > 0.25) {
            speedRef.current = Math.max(0, speedRef.current - BRAKE_DECEL * dt);
            braking = true;
          } else {
            speedRef.current = Math.max(MAX_SPEED_REV, speedRef.current - ENGINE_ACCEL * 0.65 * dt);
            reversing = true;
          }
        } else {
          // Gentle coast drag
          const drag = COAST_DRAG * dt;
          if (Math.abs(speedRef.current) <= drag) speedRef.current = 0;
          else speedRef.current -= Math.sign(speedRef.current) * drag;
        }
      } else {
        speedRef.current = THREE.MathUtils.damp(speedRef.current, 0, 8, dt);
        braking = !isDriving; // subtle warm park tail glow when parked
      }

      // Rear-wheel-drive drift dynamics: slip angle + controlled oversteer & counter-steer balance
      const spd = speedRef.current;
      const absSpd = Math.abs(spd);
      const speedNorm = THREE.MathUtils.clamp((absSpd - 3.0) / 11.0, 0, 1);
      const highSpeedOversteer =
        isLocalDriver && absSpd > 9.5 && Math.abs(steerTarget) > 0.1
          ? Math.sign(steerTarget) *
            Math.min(1, (absSpd - 9.2) / 9.0) *
            Math.abs(steerRef.current / MAX_STEER_ANGLE) *
            0.34
          : 0;

      let targetSlip = 0;
      if (isLocalDriver && spd > 2.2) {
        if (handbrake && Math.abs(steerRef.current) > 0.04) {
          targetSlip =
            Math.sign(steerRef.current) *
            (0.28 + 0.44 * speedNorm) *
            THREE.MathUtils.clamp(Math.abs(steerRef.current) / 0.34, 0.35, 1.0);
        } else if (handbrake && Math.abs(slipAngleRef.current) > 0.05) {
          // Hold slide straight when tapping Space mid-drift
          targetSlip = slipAngleRef.current * 0.85;
        } else {
          targetSlip = highSpeedOversteer;
        }
        // Extra tail whip when keeping throttle on during a slide (donut / powerslide feel)
        if (throttle > 0 && Math.abs(targetSlip) > 0.12) {
          targetSlip *= 1.12;
        }
      }
      targetSlip = THREE.MathUtils.clamp(targetSlip, -MAX_SLIP_RAD, MAX_SLIP_RAD);

      // Faster breakaway into drift, smoother recovery so exiting a corner feels buttery
      const slipLambda = Math.abs(targetSlip) > Math.abs(slipAngleRef.current) ? (handbrake ? 5.2 : 3.4) : 4.2;
      slipAngleRef.current = THREE.MathUtils.damp(slipAngleRef.current, targetSlip, slipLambda, dt);
      if (absSpd < 1.2) {
        slipAngleRef.current = THREE.MathUtils.damp(slipAngleRef.current, 0, 10, dt);
      }

      // Slight lateral scrubbing drag proportional to slip angle
      if (Math.abs(slipAngleRef.current) > 0.14 && absSpd > 1.5 && !(handbrake && throttle > 0)) {
        speedRef.current -= Math.sign(spd) * Math.abs(slipAngleRef.current) * 2.2 * dt;
      }

      // Bicycle-model Ackermann heading rotation + exhilarating drift yaw boost
      if (absSpd > 0.05) {
        const baseYawRate = (speedRef.current / WHEELBASE) * Math.tan(steerRef.current);
        const driftYawBoost =
          spd > 2.0 ? Math.abs(slipAngleRef.current) * Math.sign(steerRef.current || slipAngleRef.current) * 1.18 * (handbrake ? 1.25 : 0.65) : 0;
        yawRef.current += (baseYawRate + driftYawBoost) * dt;
      }

      // Velocity travels behind nose by slipAngle so rear slides sideways visibly
      const velYaw = yawRef.current - slipAngleRef.current;
      const moveFwdX = -Math.sin(velYaw);
      const moveFwdZ = -Math.cos(velYaw);
      posRef.current.x += moveFwdX * speedRef.current * dt;
      posRef.current.z += moveFwdZ * speedRef.current * dt;

      const rawDrift =
        absSpd > 2.2
          ? THREE.MathUtils.clamp(
              (Math.abs(slipAngleRef.current) - 0.085) / 0.36 + (handbrake && absSpd > 3.5 ? 0.22 : 0),
              0,
              1
            )
          : 0;
      driftIntensityRef.current = THREE.MathUtils.damp(driftIntensityRef.current, rawDrift, 10, dt);

      // Smooth bounce-free collision against campus buildings, pools, bollards & parked cars
      let collided = false;
      const carRadius = 1.65;
      for (let pass = 0; pass < 2; pass++) {
        for (const box of ALL_VEHICLE_COLLIDERS) {
          if (pushOutOfBox(posRef.current, carRadius, box.minX, box.maxX, box.minZ, box.maxZ)) {
            collided = true;
          }
        }
        posRef.current.x = THREE.MathUtils.clamp(posRef.current.x, CAMPUS_BOUNDS.minX + 2.5, CAMPUS_BOUNDS.maxX - 2.5);
        posRef.current.z = THREE.MathUtils.clamp(posRef.current.z, CAMPUS_BOUNDS.minZ + 2.5, CAMPUS_BOUNDS.maxZ - 2.5);
      }
      if (collided) {
        speedRef.current *= 0.45;
        slipAngleRef.current *= 0.35;
      }

      if (isLocalDriver) {
        visitorSync.sendVehicleSync({
          x: posRef.current.x,
          z: posRef.current.z,
          yaw: yawRef.current,
          speed: speedRef.current,
          steer: steerRef.current,
          headlightsOn: headlightsOnRef.current,
        });
      }
    }

    const speed = speedRef.current;
    const slip = slipAngleRef.current;
    const driftIntensity = driftIntensityRef.current;
    const fwdX = -Math.sin(yawRef.current);
    const fwdZ = -Math.cos(yawRef.current);
    const rightX = Math.cos(yawRef.current);
    const rightZ = -Math.sin(yawRef.current);

    const traveled = Math.hypot(posRef.current.x - prevX, posRef.current.z - prevZ) * Math.sign(speed || 1);
    wheelSpinRef.current -= (traveled / WHEEL_RADIUS) * (driftIntensity > 0.2 && throttle > 0 ? 1.65 : 1.0);
    if (speedOutRef) speedOutRef.current = speedRef.current;
    if (driftOutRef) driftOutRef.current = driftIntensity;

    // Sample 3D speed breakers beneath front & rear axles for real suspension bounce
    const fx = posRef.current.x + fwdX * 1.36;
    const fz = posRef.current.z + fwdZ * 1.36;
    const rx = posRef.current.x - fwdX * 1.38;
    const rz = posRef.current.z - fwdZ * 1.38;
    const frontBump = getRoadBumpHeight(fx, fz);
    const rearBump = getRoadBumpHeight(rx, rz);

    if (Math.abs(speed) > 0.6) {
      if (frontBump > 0.025 && prevFrontBumpRef.current <= 0.025) {
        onSpeedBumpHit?.(Math.min(1, Math.abs(speed) / 14));
      } else if (rearBump > 0.025 && prevRearBumpRef.current <= 0.025) {
        onSpeedBumpHit?.(Math.min(0.85, Math.abs(speed) / 16));
      }
    }
    prevFrontBumpRef.current = frontBump;
    prevRearBumpRef.current = rearBump;

    // Critically damped chassis spring-damper riding over speed breaker height
    const avgBump = (frontBump + rearBump) * 0.5;
    const bumpSlopePitch = (frontBump - rearBump) * 0.34;
    const springK = 145;
    const damperC = 17;
    const force = (avgBump - suspYRef.current) * springK - suspVelRef.current * damperC;
    suspVelRef.current += force * dt;
    suspYRef.current += suspVelRef.current * dt;

    // Subtle chassis pitch & cornering roll suspension (amplified naturally while drifting)
    const longAccel = (speedRef.current - prevSpeed) / dt;
    const targetPitch =
      THREE.MathUtils.clamp(longAccel * -0.0022 - (handbrake ? 0.014 : 0), -0.038, 0.038) + bumpSlopePitch;
    const targetRoll = THREE.MathUtils.clamp(
      steerRef.current * speedRef.current * 0.0048 + slip * 0.068,
      -0.088,
      0.088
    );
    pitchRef.current = THREE.MathUtils.damp(pitchRef.current, targetPitch, 10, dt);
    rollRef.current = THREE.MathUtils.damp(rollRef.current, targetRoll, 7.5, dt);

    if (carGroupRef.current) {
      carGroupRef.current.position.set(posRef.current.x, 0, posRef.current.z);
      carGroupRef.current.rotation.y = yawRef.current;
    }
    if (bodyRef.current) {
      bodyRef.current.rotation.set(pitchRef.current, 0, rollRef.current);
      const roadMicro = Math.abs(speed) > 0.4 ? Math.sin(t * 22) * 0.004 : 0;
      bodyRef.current.position.y = suspYRef.current + roadMicro;
    }
    if (flPivotRef.current) {
      flPivotRef.current.rotation.y = steerRef.current;
      flPivotRef.current.position.y = WHEEL_RADIUS + frontBump;
    }
    if (frPivotRef.current) {
      frPivotRef.current.rotation.y = steerRef.current;
      frPivotRef.current.position.y = WHEEL_RADIUS + frontBump;
    }
    if (rlPivotRef.current) rlPivotRef.current.position.y = WHEEL_RADIUS + rearBump;
    if (rrPivotRef.current) rrPivotRef.current.position.y = WHEEL_RADIUS + rearBump;
    for (let i = 0; i < 4; i++) {
      const wm = wheelMeshesRef.current[i];
      if (wm) wm.rotation.x = wheelSpinRef.current;
    }

    // Dynamic brake & reverse light intensity
    if (brakeLightMatRef.current) {
      brakeLightMatRef.current.emissiveIntensity = braking && isDriving ? 4.2 : isDriving ? 1.55 : 0.9;
    }
    if (revLightMatRef.current) {
      revLightMatRef.current.emissiveIntensity = reversing ? 3.2 : 0.0;
    }

    // Smoothly ramp permanently mounted headlight spotLight intensity (avoids shader recompile stall)
    if (spotLightRef.current) {
      const targetSpot = isDriving && headlightsOnRef.current ? 90 : 0;
      if (Math.abs(spotLightRef.current.intensity - targetSpot) > 0.05) {
        spotLightRef.current.intensity = THREE.MathUtils.damp(
          spotLightRef.current.intensity,
          targetSpot,
          10,
          dt
        );
      } else {
        spotLightRef.current.intensity = targetSpot;
      }
    }

    // Rear-tire drift smoke & twin skid marks (1 draw call each, zero GC allocations)
    const rearCenterX = posRef.current.x - fwdX * CAR_WHEEL_REAR_Z;
    const rearCenterZ = posRef.current.z - fwdZ * CAR_WHEEL_REAR_Z;
    const rlX = rearCenterX - rightX * CAR_WHEEL_TRACK_HALF;
    const rlZ = rearCenterZ - rightZ * CAR_WHEEL_TRACK_HALF;
    const rrX = rearCenterX + rightX * CAR_WHEEL_TRACK_HALF;
    const rrZ = rearCenterZ + rightZ * CAR_WHEEL_TRACK_HALF;
    const velYawNow = yawRef.current - slip;

    if (driftIntensity > 0.16 && Math.abs(speed) > 2.0) {
      smokeSpawnTimerRef.current += dt * (18 + driftIntensity * 28);
      while (smokeSpawnTimerRef.current >= 1) {
        smokeSpawnTimerRef.current -= 1;
        for (let side = 0; side < 2; side++) {
          const sx = side === 0 ? rlX : rrX;
          const sz = side === 0 ? rlZ : rrZ;
          const idx = smokeCursorRef.current;
          smokeCursorRef.current = (idx + 1) % SMOKE_POOL_SIZE;
          const p = smokePoolRef.current[idx];
          p.active = true;
          p.x = sx + (Math.random() - 0.5) * 0.24;
          p.y = 0.16 + Math.random() * 0.12;
          p.z = sz + (Math.random() - 0.5) * 0.24;
          p.vx = -fwdX * 0.9 + (Math.random() - 0.5) * 1.15;
          p.vy = 0.55 + Math.random() * 0.85 * (0.6 + driftIntensity * 0.6);
          p.vz = -fwdZ * 0.9 + (Math.random() - 0.5) * 1.15;
          p.age = 0;
          p.life = 0.72 + Math.random() * 0.65;
          p.scale0 = (0.34 + driftIntensity * 0.36) * (0.8 + Math.random() * 0.4);
          p.rot = Math.random() * Math.PI * 2;
          p.rotVel = (Math.random() - 0.5) * 1.6;
        }
      }

      // Stamp twin dark rubber skid marks along actual wheel path
      const stampTire = (
        tx: number,
        tz: number,
        prev: { x: number; z: number; valid: boolean }
      ) => {
        if (!prev.valid) {
          prev.x = tx;
          prev.z = tz;
          prev.valid = true;
          return;
        }
        const d = Math.hypot(tx - prev.x, tz - prev.z);
        if (d >= 0.36 && d < 3.2) {
          const midX = (tx + prev.x) * 0.5;
          const midZ = (tz + prev.z) * 0.5;
          const segYaw = Math.atan2(-(tx - prev.x), -(tz - prev.z));
          const idx = skidCursorRef.current;
          skidCursorRef.current = (idx + 1) % SKID_POOL_SIZE;
          const s = skidPoolRef.current[idx];
          s.active = true;
          s.x = midX;
          s.z = midZ;
          s.yaw = segYaw || velYawNow;
          s.len = d + 0.14;
          s.age = 0;
          s.maxAge = 16;
          s.peakAlpha = Math.min(0.62, 0.22 + driftIntensity * 0.42);
          prev.x = tx;
          prev.z = tz;
        } else if (d >= 3.2) {
          prev.x = tx;
          prev.z = tz;
        }
      };
      stampTire(rlX, rlZ, lastSkidLeftRef.current);
      stampTire(rrX, rrZ, lastSkidRightRef.current);
    } else {
      lastSkidLeftRef.current.valid = false;
      lastSkidRightRef.current.valid = false;
    }

    // Update smoke billboard instanced mesh
    if (smokeMeshRef.current) {
      let dirty = false;
      const alphaAttr = driftAssets.smokeGeo.getAttribute('aAlpha') as THREE.InstancedBufferAttribute;
      for (let i = 0; i < SMOKE_POOL_SIZE; i++) {
        const p = smokePoolRef.current[i];
        if (!p.active) {
          if (driftAssets.smokeAlphas[i] > 0) {
            driftAssets.smokeAlphas[i] = 0;
            dirty = true;
          }
          continue;
        }
        p.age += dt;
        if (p.age >= p.life) {
          p.active = false;
          driftAssets.smokeAlphas[i] = 0;
          _smokeDummy.position.set(0, -100, 0);
          _smokeDummy.scale.set(0.001, 0.001, 0.001);
          _smokeDummy.updateMatrix();
          smokeMeshRef.current.setMatrixAt(i, _smokeDummy.matrix);
          dirty = true;
          continue;
        }
        dirty = true;
        const u = p.age / p.life;
        const drag = Math.exp(-2.2 * dt);
        p.vx *= drag;
        p.vz *= drag;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;
        p.rot += p.rotVel * dt;
        const sc = p.scale0 * (0.75 + u * 2.55);
        driftAssets.smokeAlphas[i] = Math.sin(Math.min(1, u * 4.5) * Math.PI * 0.5) * Math.pow(1 - u, 1.45) * 0.52;
        _smokeDummy.position.set(p.x, p.y, p.z);
        _smokeDummy.quaternion.copy(camera.quaternion);
        _smokeDummy.rotateZ(p.rot);
        _smokeDummy.scale.set(sc, sc, 1);
        _smokeDummy.updateMatrix();
        smokeMeshRef.current.setMatrixAt(i, _smokeDummy.matrix);
      }
      if (dirty) {
        smokeMeshRef.current.instanceMatrix.needsUpdate = true;
        alphaAttr.needsUpdate = true;
      }
    }

    // Update skid-mark instanced mesh
    if (skidMeshRef.current) {
      let dirty = false;
      const alphaAttr = driftAssets.skidGeo.getAttribute('aAlpha') as THREE.InstancedBufferAttribute;
      for (let i = 0; i < SKID_POOL_SIZE; i++) {
        const s = skidPoolRef.current[i];
        if (!s.active) {
          if (driftAssets.skidAlphas[i] > 0) {
            driftAssets.skidAlphas[i] = 0;
            dirty = true;
          }
          continue;
        }
        s.age += dt;
        if (s.age >= s.maxAge) {
          s.active = false;
          driftAssets.skidAlphas[i] = 0;
          _skidDummy.position.set(0, -100, 0);
          _skidDummy.scale.set(0.001, 0.001, 0.001);
          _skidDummy.updateMatrix();
          skidMeshRef.current.setMatrixAt(i, _skidDummy.matrix);
          dirty = true;
          continue;
        }
        dirty = true;
        const fade = s.age > s.maxAge * 0.55 ? 1 - (s.age - s.maxAge * 0.55) / (s.maxAge * 0.45) : 1;
        driftAssets.skidAlphas[i] = s.peakAlpha * Math.max(0, fade);
        _skidDummy.position.set(s.x, 0.026, s.z);
        _skidDummy.rotation.set(0, s.yaw, 0);
        _skidDummy.scale.set(1, 1, s.len);
        _skidDummy.updateMatrix();
        skidMeshRef.current.setMatrixAt(i, _skidDummy.matrix);
      }
      if (dirty) {
        skidMeshRef.current.instanceMatrix.needsUpdate = true;
        alphaAttr.needsUpdate = true;
      }
    }

    // Cinematic third-person chase camera while driving (lags into drift slip angle for drama)
    if (isDriving) {
      const nowSec = performance.now() * 0.001;
      if (nowSec - lastDragTimeRef.current > 1.8) {
        orbitYawOffsetRef.current = THREE.MathUtils.damp(orbitYawOffsetRef.current, 0, 2.2, dt);
      }

      const camYaw = yawRef.current - slip * 0.46 + orbitYawOffsetRef.current;
      const dist = 6.2 + Math.min(1.5, Math.abs(speed) * 0.065) + driftIntensity * 0.65;
      const height = 1.95 + Math.sin(orbitPitchRef.current) * 2.1 + driftIntensity * 0.16;

      _chaseIdeal.set(
        posRef.current.x + Math.sin(camYaw) * dist,
        Math.max(1.2, height),
        posRef.current.z + Math.cos(camYaw) * dist
      );
      _chaseLook.set(
        posRef.current.x + fwdX * 3.2 - Math.sin(velYawNow) * driftIntensity * 1.1,
        1.08,
        posRef.current.z + fwdZ * 3.2 - Math.cos(velYawNow) * driftIntensity * 1.1
      );

      if (!camInitRef.current) {
        orbitYawOffsetRef.current = 0;
        orbitPitchRef.current = 0.24;
        if (camera.position.distanceToSquared(_chaseIdeal) > 900) {
          camPosRef.current.copy(_chaseIdeal);
          camLookRef.current.copy(_chaseLook);
        } else {
          camPosRef.current.copy(camera.position);
          camera.getWorldDirection(_camFwd);
          camLookRef.current.copy(camera.position).addScaledVector(_camFwd, 6);
        }
        camInitRef.current = true;
      }

      const camAlpha = 1 - Math.exp(-(driftIntensity > 0.2 ? 6.8 : 8.5) * dt);
      camPosRef.current.lerp(_chaseIdeal, camAlpha);
      camLookRef.current.lerp(_chaseLook, 1 - Math.exp(-10 * dt));

      camera.position.copy(camPosRef.current);
      camera.lookAt(camLookRef.current);

      const pCam = camera as THREE.PerspectiveCamera;
      if (pCam.isPerspectiveCamera) {
        const targetFov = 50 + Math.min(8.5, Math.abs(speed) * 0.45) + driftIntensity * 4.0;
        if (Math.abs(pCam.fov - targetFov) > 0.02) {
          pCam.fov = THREE.MathUtils.damp(pCam.fov, targetFov, 4.5, dt);
          pCam.updateProjectionMatrix();
        }
      }

      // Check arrival at Museum Porte-Cochère drop-off lane
      if (
        !arrivedFiredRef.current &&
        Math.hypot(posRef.current.x - DROPOFF_ZONE_CENTER.x, posRef.current.z - DROPOFF_ZONE_CENTER.z) < DROPOFF_ZONE_RADIUS
      ) {
        arrivedFiredRef.current = true;
        onArrivedDropOff();
      }
    }

    // Throttled telemetry push (~10Hz or immediately on drift toggle)
    const isDriftingNow = driftIntensity > 0.24 && Math.abs(speed) > 2.2;
    if (t - lastTelRef.current > 0.1 || isDriftingNow !== lastDriftEmitRef.current) {
      lastTelRef.current = t;
      lastDriftEmitRef.current = isDriftingNow;
      onVehiclePosUpdate(posRef.current.x, posRef.current.z, yawRef.current);
      if (isDriving) {
        onTelemetryChange({
          speedKmh: Math.round(Math.abs(speed) * 3.6),
          gear: Math.abs(speed) < 0.2 ? 'P' : speed > 0 ? 'D' : 'R',
          headlightsOn: headlightsOnRef.current,
          drifting: isDriftingNow,
          slipAngleDeg: Math.round(Math.abs(THREE.MathUtils.radToDeg(slip))),
        });
      }
    }
  });

  return (
    <>
      <instancedMesh
        ref={skidMeshRef}
        args={[driftAssets.skidGeo, driftAssets.skidMat, SKID_POOL_SIZE]}
        frustumCulled={false}
        renderOrder={1}
      />
      <instancedMesh
        ref={smokeMeshRef}
        args={[driftAssets.smokeGeo, driftAssets.smokeMat, SMOKE_POOL_SIZE]}
        frustumCulled={false}
        renderOrder={4}
      />
      <group ref={carGroupRef} position={VEHICLE_SPAWN_POS} rotation={[0, VEHICLE_SPAWN_YAW, 0]}>
        {/* Grounded radial contact shadow beneath chassis */}
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.018, 0]}>
          <planeGeometry args={[2.95, 5.55]} />
          <meshBasicMaterial map={carAssets.shadowTex} transparent opacity={0.84} depthWrite={false} />
        </mesh>

        {/* Suspended Chassis & Photorealistic Sculpted Grand Tourer Body */}
        <group ref={bodyRef}>
          <LuxuryCarBody
            paintColor="#20252C"
            caliperColor="#B68A4A"
            headlightsOn={headlightsOnRef.current}
            isDriving={isDriving}
            lightRefs={{ brakeMatRef: brakeLightMatRef, revMatRef: revLightMatRef }}
            assets={carAssets}
          />

          {/* Active Headlight SpotLight Beam (permanently mounted to avoid shader recompilation freeze) */}
          <object3D ref={headlightTargetRef} position={[0, 0.15, -18]} />
          <spotLight
            ref={spotLightRef}
            position={[0, 0.72, -2.35]}
            intensity={0}
            distance={38}
            angle={0.52}
            penumbra={0.68}
            decay={2}
            color="#FFF4DF"
          />
        </group>

        {/* Four Independent Articulated 10-Spoke Y-Split Forged Wheels (front two steer!) */}
        <group ref={flPivotRef} position={[-CAR_WHEEL_TRACK_HALF, WHEEL_RADIUS, CAR_WHEEL_FRONT_Z]}>
          <DetailedWheel
            isLeft
            caliperColor="#B68A4A"
            assets={carAssets}
            wheelRef={(el) => {
              wheelMeshesRef.current[0] = el;
            }}
          />
        </group>
        <group ref={frPivotRef} position={[CAR_WHEEL_TRACK_HALF, WHEEL_RADIUS, CAR_WHEEL_FRONT_Z]}>
          <DetailedWheel
            isLeft={false}
            caliperColor="#B68A4A"
            assets={carAssets}
            wheelRef={(el) => {
              wheelMeshesRef.current[1] = el;
            }}
          />
        </group>
        <group ref={rlPivotRef} position={[-CAR_WHEEL_TRACK_HALF, WHEEL_RADIUS, CAR_WHEEL_REAR_Z]}>
          <DetailedWheel
            isLeft
            caliperColor="#B68A4A"
            assets={carAssets}
            wheelRef={(el) => {
              wheelMeshesRef.current[2] = el;
            }}
          />
        </group>
        <group ref={rrPivotRef} position={[CAR_WHEEL_TRACK_HALF, WHEEL_RADIUS, CAR_WHEEL_REAR_Z]}>
          <DetailedWheel
            isLeft={false}
            caliperColor="#B68A4A"
            assets={carAssets}
            wheelRef={(el) => {
              wheelMeshesRef.current[3] = el;
            }}
          />
        </group>
      </group>
    </>
  );
}
