import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { CAMPUS_BOUNDS, CAMPUS_STATIC_COLLIDERS } from './campusLayout';
import { VehicleTelemetry } from '../types/campus';
import { VehicleSeatRole } from '../types/visitor';
import { visitorSync } from '../lib/visitorSync';

interface Props {
  isDriving: boolean;
  vehicleRole: VehicleSeatRole;
  inputActive: boolean;
  onExitVehicle: (exitPos: THREE.Vector3, exitYaw: number) => void;
  onVehiclePosUpdate: (x: number, z: number, yaw: number) => void;
  onTelemetryChange: (tel: VehicleTelemetry) => void;
  resetNonce?: number;
}

const SPAWN = { x: 12.5, z: 98.5, yaw: 0 };
const MAX_SPEED = 16;
const BIKE_RADIUS = 1.2;

const DRIVE_CHAIN_CURVE = new THREE.CatmullRomCurve3([
  new THREE.Vector3(0.18, 0.54, -0.3),
  new THREE.Vector3(0.18, 0.55, 0.58),
  new THREE.Vector3(0.18, 0.51, 0.84),
  new THREE.Vector3(0.18, 0.36, 0.94),
  new THREE.Vector3(0.18, 0.28, 0.78),
  new THREE.Vector3(0.18, 0.29, -0.25),
  new THREE.Vector3(0.18, 0.39, -0.39),
  new THREE.Vector3(0.18, 0.51, -0.34),
], true);

const EXHAUST_HEADER_CURVES = [-0.15, -0.05, 0.05, 0.15].map((x) =>
  new THREE.CatmullRomCurve3([
    new THREE.Vector3(x, 0.47, -0.3),
    new THREE.Vector3(x * 0.82, 0.32, -0.08),
    new THREE.Vector3(0.13, 0.3, 0.14 + Math.abs(x) * 0.25),
    new THREE.Vector3(0.26, 0.36, 0.46),
  ])
);

const SHOCK_COIL_CURVE = new THREE.CatmullRomCurve3(
  Array.from({ length: 57 }, (_, index) => {
    const t = index / 56;
    const angle = t * Math.PI * 2 * 7;
    return new THREE.Vector3(0.23 + Math.cos(angle) * 0.045, 0.43 + t * 0.3, 0.34 + Math.sin(angle) * 0.045);
  })
);

const SIDE_FAIRING_SHAPE = new THREE.Shape();
SIDE_FAIRING_SHAPE.moveTo(0, 0.12);
SIDE_FAIRING_SHAPE.quadraticCurveTo(0.16, 0.21, 0.36, 0.18);
SIDE_FAIRING_SHAPE.quadraticCurveTo(0.68, 0.1, 0.92, -0.08);
SIDE_FAIRING_SHAPE.lineTo(0.82, -0.18);
SIDE_FAIRING_SHAPE.quadraticCurveTo(0.58, -0.14, 0.36, -0.08);
SIDE_FAIRING_SHAPE.quadraticCurveTo(0.15, -0.09, 0, 0.12);

function makeCanvasTexture(draw: (ctx: CanvasRenderingContext2D, size: number) => void, colorMap: boolean) {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Unable to create motorcycle material texture.');
  draw(context, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = colorMap ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  texture.anisotropy = 8;
  return texture;
}

function createBikeTextures() {
  const carbonMap = makeCanvasTexture((ctx, size) => {
    ctx.fillStyle = '#111419';
    ctx.fillRect(0, 0, size, size);
    const weave = 16;
    for (let y = 0; y < size; y += weave) {
      for (let x = 0; x < size; x += weave) {
        const offset = (y / weave) % 2 ? weave / 2 : 0;
        ctx.fillStyle = ((x / weave + y / weave) % 2) ? '#20252b' : '#15191e';
        ctx.fillRect(x + offset, y, weave / 2, weave / 2);
        ctx.fillStyle = '#090c10';
        ctx.fillRect(x + offset + weave / 2, y + weave / 2, weave / 2, weave / 2);
        ctx.fillStyle = 'rgba(255,255,255,0.12)';
        ctx.fillRect(x + offset + 2, y + 2, weave / 2 - 3, 1);
      }
    }
  }, true);
  const carbonRoughnessMap = makeCanvasTexture((ctx, size) => {
    ctx.fillStyle = '#bdbdbd';
    ctx.fillRect(0, 0, size, size);
    for (let y = 0; y < size; y += 16) {
      for (let x = 0; x < size; x += 16) {
        ctx.fillStyle = ((x / 16 + y / 16) % 2) ? '#d5d5d5' : '#a9a9a9';
        ctx.fillRect(x, y, 8, 8);
      }
    }
  }, false);
  const tyreMap = makeCanvasTexture((ctx, size) => {
    ctx.fillStyle = '#181a1d';
    ctx.fillRect(0, 0, size, size);
    ctx.strokeStyle = '#292c30';
    ctx.lineWidth = 5;
    for (let i = -size; i < size * 2; i += 28) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i + size, size);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(i + size, 0);
      ctx.lineTo(i, size);
      ctx.stroke();
    }
  }, true);
  const tyreRoughnessMap = makeCanvasTexture((ctx, size) => {
    ctx.fillStyle = '#e2e2e2';
    ctx.fillRect(0, 0, size, size);
    ctx.strokeStyle = '#c9c9c9';
    ctx.lineWidth = 5;
    for (let i = -size; i < size * 2; i += 28) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i + size, size);
      ctx.stroke();
    }
  }, false);
  return { carbonMap, carbonRoughnessMap, tyreMap, tyreRoughnessMap };
}

function RadialDetailInstances({
  count,
  radius,
  length,
  width,
  depth,
  color,
  roughness,
  metalness,
}: {
  count: number;
  radius: number;
  length: number;
  width: number;
  depth: number;
  color: string;
  roughness: number;
  metalness: number;
}) {
  const mesh = useMemo(() => {
    const geometry = new THREE.BoxGeometry(length, width, depth);
    const material = new THREE.MeshStandardMaterial({ color, roughness, metalness });
    const instances = new THREE.InstancedMesh(geometry, material, count);
    const transform = new THREE.Object3D();
    for (let index = 0; index < count; index += 1) {
      const angle = (index / count) * Math.PI * 2;
      transform.position.set(Math.cos(angle) * radius, Math.sin(angle) * radius, 0);
      transform.rotation.set(0, 0, angle);
      transform.updateMatrix();
      instances.setMatrixAt(index, transform.matrix);
    }
    instances.instanceMatrix.needsUpdate = true;
    instances.castShadow = true;
    instances.receiveShadow = true;
    return instances;
  }, [color, count, depth, length, metalness, radius, roughness, width]);

  useEffect(() => () => {
    mesh.geometry.dispose();
    if (Array.isArray(mesh.material)) mesh.material.forEach((material) => material.dispose());
    else mesh.material.dispose();
  }, [mesh]);

  return <primitive object={mesh} />;
}

function SuperbikeWheel({
  rear = false,
  tyreMap,
  tyreRoughnessMap,
}: {
  rear?: boolean;
  tyreMap: THREE.CanvasTexture;
  tyreRoughnessMap: THREE.CanvasTexture;
}) {
  return (
    <group>
      <mesh castShadow>
        <torusGeometry args={[0.34, 0.075, 18, 48]} />
        <meshStandardMaterial map={tyreMap} roughnessMap={tyreRoughnessMap} color="#777a7e" roughness={0.88} metalness={0.02} />
      </mesh>
      <mesh castShadow scale={1.015}>
        <torusGeometry args={[0.34, 0.018, 10, 48]} />
        <meshStandardMaterial color="#20242a" roughness={0.72} metalness={0.16} />
      </mesh>
      <mesh>
        <torusGeometry args={[0.245, 0.018, 10, 36]} />
        <meshStandardMaterial color="#778290" roughness={0.19} metalness={0.92} />
      </mesh>
      <mesh>
        <torusGeometry args={[0.19, 0.012, 8, 32]} />
        <meshStandardMaterial color="#bac4cf" roughness={0.16} metalness={0.96} />
      </mesh>
      <RadialDetailInstances count={10} radius={0.13} length={0.22} width={0.014} depth={0.012} color="#aeb8c4" roughness={0.22} metalness={0.88} />
      <mesh rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[0.074, 0.074, 0.02, 24]} />
        <meshStandardMaterial color="#7b8794" roughness={0.18} metalness={0.94} />
      </mesh>
      {rear && (
        <>
          <mesh position={[0, 0, 0.02]}>
            <torusGeometry args={[0.13, 0.012, 8, 24]} />
            <meshStandardMaterial color="#141820" roughness={0.4} metalness={0.75} />
          </mesh>
          <group position={[0, 0, 0.02]}>
            <RadialDetailInstances count={16} radius={0.135} length={0.045} width={0.018} depth={0.012} color="#48515d" roughness={0.28} metalness={0.82} />
          </group>
        </>
      )}
      <mesh position={[0, 0, rear ? 0.1 : -0.1]}>
        <torusGeometry args={[0.255, rear ? 0.018 : 0.022, 12, 36]} />
        <meshStandardMaterial color="#d5dae1" roughness={0.19} metalness={0.95} />
      </mesh>
    </group>
  );
}

function blocked(x: number, z: number) {
  if (x < CAMPUS_BOUNDS.minX + BIKE_RADIUS || x > CAMPUS_BOUNDS.maxX - BIKE_RADIUS || z < CAMPUS_BOUNDS.minZ + BIKE_RADIUS || z > CAMPUS_BOUNDS.maxZ - BIKE_RADIUS) return true;
  return CAMPUS_STATIC_COLLIDERS.some((b) => x > b.minX - BIKE_RADIUS && x < b.maxX + BIKE_RADIUS && z > b.minZ - BIKE_RADIUS && z < b.maxZ + BIKE_RADIUS);
}

export function CampusMotorbike({ isDriving, vehicleRole, inputActive, onExitVehicle, onVehiclePosUpdate, onTelemetryChange, resetNonce = 0 }: Props) {
  const { camera, gl } = useThree();
  const surfaceMaps = useMemo(createBikeTextures, []);
  const rootRef = useRef<THREE.Group>(null);
  const frontSteerRef = useRef<THREE.Group>(null);
  const steeringControlsRef = useRef<THREE.Group>(null);
  const frontWheelSpinRef = useRef<THREE.Group>(null);
  const rearWheelSpinRef = useRef<THREE.Group>(null);
  const brakeLightMaterialRef = useRef<THREE.MeshStandardMaterial>(null);
  const leftHeadlightMaterialRef = useRef<THREE.MeshStandardMaterial>(null);
  const rightHeadlightMaterialRef = useRef<THREE.MeshStandardMaterial>(null);
  const headlightSpotRef = useRef<THREE.SpotLight>(null);
  const headlightTargetRef = useRef<THREE.Object3D>(null);
  const engineOnRef = useRef(false);
  const headlightsOnRef = useRef(true);
  const brakingRef = useRef(false);
  const wheelSpinRef = useRef(0);
  const posRef = useRef(new THREE.Vector3(SPAWN.x, 0, SPAWN.z));
  const yawRef = useRef(SPAWN.yaw);
  const speedRef = useRef(0);
  const steerRef = useRef(0);
  const keysRef = useRef<Record<string, boolean>>({});
  const lastTelemetry = useRef(0);

  useEffect(() => {
    if (headlightSpotRef.current && headlightTargetRef.current) {
      headlightSpotRef.current.target = headlightTargetRef.current;
    }
    return () => {
      surfaceMaps.carbonMap.dispose();
      surfaceMaps.carbonRoughnessMap.dispose();
      surfaceMaps.tyreMap.dispose();
      surfaceMaps.tyreRoughnessMap.dispose();
    };
  }, [surfaceMaps]);

  useEffect(() => {
    if (resetNonce <= 0) return;
    posRef.current.set(SPAWN.x, 0, SPAWN.z); yawRef.current = SPAWN.yaw; speedRef.current = 0; steerRef.current = 0;
    wheelSpinRef.current = 0;
    onVehiclePosUpdate(SPAWN.x, SPAWN.z, SPAWN.yaw);
  }, [resetNonce, onVehiclePosUpdate]);

  useEffect(() => {
    if (isDriving && vehicleRole === 'driver') {
      speedRef.current = 0;
      steerRef.current = 0;
      brakingRef.current = false;
      engineOnRef.current = true;
    } else if (!isDriving && !visitorSync.bikeState.driverId) {
      speedRef.current = 0;
      steerRef.current = 0;
      brakingRef.current = false;
      engineOnRef.current = false;
    }
  }, [isDriving, vehicleRole]);

  useEffect(() => {
    const onDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA' || target?.tagName === 'SELECT') return;
      keysRef.current[e.code] = true;
      if (!isDriving || !inputActive) return;
      if (e.code === 'Space') e.preventDefault();
      if (e.code === 'KeyE') {
        e.preventDefault();
        const rightX = Math.cos(yawRef.current), rightZ = -Math.sin(yawRef.current);
        const side = vehicleRole === 'passenger' ? 1 : -1;
        if (vehicleRole === 'driver') {
          speedRef.current = 0;
          steerRef.current = 0;
          brakingRef.current = false;
          engineOnRef.current = false;
        }
        onExitVehicle(new THREE.Vector3(posRef.current.x + side * rightX * 1.35, 0, posRef.current.z + side * rightZ * 1.35), yawRef.current);
        keysRef.current[e.code] = false;
      } else if (e.code === 'KeyL' && vehicleRole === 'driver') {
        e.preventDefault();
        headlightsOnRef.current = !headlightsOnRef.current;
      } else if (e.code === 'KeyR' && vehicleRole === 'driver') {
        e.preventDefault();
        engineOnRef.current = !engineOnRef.current;
      }
    };
    const onUp = (e: KeyboardEvent) => { keysRef.current[e.code] = false; };
    const onBlur = () => { keysRef.current = {}; };
    window.addEventListener('keydown', onDown); window.addEventListener('keyup', onUp); window.addEventListener('blur', onBlur);
    return () => { window.removeEventListener('keydown', onDown); window.removeEventListener('keyup', onUp); window.removeEventListener('blur', onBlur); };
  }, [isDriving, inputActive, vehicleRole, onExitVehicle]);

  useFrame((state, rawDt) => {
    const dt = Math.min(0.05, Math.max(0.001, rawDt));
    const localDriverRole = isDriving && vehicleRole === 'driver';
    const localDriver = localDriverRole && inputActive;
    const remoteDriver = Boolean(visitorSync.bikeState.driverId && !localDriverRole);
    const driverActive = localDriverRole || remoteDriver;
    const vehicleLightsOn = remoteDriver ? visitorSync.bikeState.headlightsOn : headlightsOnRef.current;
    if (!localDriverRole) engineOnRef.current = remoteDriver;
    const previousBikeX = posRef.current.x;
    const previousBikeZ = posRef.current.z;
    if (localDriver) {
      const keys = keysRef.current;
      const throttle = engineOnRef.current && (keys.KeyW || keys.ArrowUp) ? 1 : 0;
      const steer = (keys.KeyA || keys.ArrowLeft ? 1 : 0) - (keys.KeyD || keys.ArrowRight ? 1 : 0);
      const braking = Boolean(keys.KeyS || keys.ArrowDown || keys.Space);
      brakingRef.current = braking && Math.abs(speedRef.current) > 0.2;
      steerRef.current = THREE.MathUtils.damp(steerRef.current, steer * 0.38, 9, dt);
      const speedTarget = braking ? 0 : throttle * MAX_SPEED;
      speedRef.current = THREE.MathUtils.damp(speedRef.current, speedTarget, braking ? 12 : throttle ? 3.6 : 7.5, dt);
      const speedFraction = Math.min(1, Math.abs(speedRef.current) / 2);
      const turnRate = steerRef.current * (0.9 + Math.min(1, Math.abs(speedRef.current) / MAX_SPEED) * 1.6) * speedFraction;
      yawRef.current += turnRate * dt * Math.sign(speedRef.current);
      const nx = posRef.current.x - Math.sin(yawRef.current) * speedRef.current * dt;
      const nz = posRef.current.z - Math.cos(yawRef.current) * speedRef.current * dt;
      if (!blocked(nx, nz)) posRef.current.set(nx, 0, nz); else speedRef.current *= 0.25;
      visitorSync.sendBikeSync({ x: posRef.current.x, z: posRef.current.z, yaw: yawRef.current, speed: speedRef.current, steer: steerRef.current, headlightsOn: headlightsOnRef.current });
    } else if (visitorSync.bikeState.driverId) {
      const target = visitorSync.bikeState;
      const a = 1 - Math.exp(-12 * dt);
      posRef.current.x = THREE.MathUtils.lerp(posRef.current.x, target.x, a);
      posRef.current.z = THREE.MathUtils.lerp(posRef.current.z, target.z, a);
      let d = target.yaw - yawRef.current; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2;
      yawRef.current += d * a; speedRef.current = THREE.MathUtils.lerp(speedRef.current, target.speed, a);
      steerRef.current = THREE.MathUtils.lerp(steerRef.current, target.steer, a);
      brakingRef.current = target.speed < speedRef.current - 0.08;
    }
    const traveled = Math.hypot(posRef.current.x - previousBikeX, posRef.current.z - previousBikeZ) * Math.sign(speedRef.current || 1);
    wheelSpinRef.current -= traveled / 0.34;
    if (rootRef.current) { rootRef.current.position.copy(posRef.current); rootRef.current.rotation.y = yawRef.current; }
    if (frontSteerRef.current) frontSteerRef.current.rotation.y = steerRef.current;
    if (steeringControlsRef.current) steeringControlsRef.current.rotation.y = steerRef.current;
    if (frontWheelSpinRef.current) frontWheelSpinRef.current.rotation.x = wheelSpinRef.current;
    if (rearWheelSpinRef.current) rearWheelSpinRef.current.rotation.x = wheelSpinRef.current;
    const runningLightIntensity = vehicleLightsOn ? driverActive ? 2.2 : 0.75 : 0.02;
    if (leftHeadlightMaterialRef.current) leftHeadlightMaterialRef.current.emissiveIntensity = runningLightIntensity;
    if (rightHeadlightMaterialRef.current) rightHeadlightMaterialRef.current.emissiveIntensity = runningLightIntensity;
    if (headlightSpotRef.current) headlightSpotRef.current.intensity = vehicleLightsOn && driverActive ? 28 : 0;
    if (brakeLightMaterialRef.current) {
      brakeLightMaterialRef.current.emissiveIntensity = brakingRef.current ? 4.5 : engineOnRef.current ? 1.3 : 0.25;
    }
    onVehiclePosUpdate(posRef.current.x, posRef.current.z, yawRef.current);
    if (isDriving && (state.clock.elapsedTime - lastTelemetry.current > 0.12)) {
      lastTelemetry.current = state.clock.elapsedTime;
      onTelemetryChange({ speedKmh: Math.round(Math.abs(speedRef.current) * 3.6), gear: engineOnRef.current && speedRef.current > 0.2 ? 'D' : 'P', headlightsOn: vehicleLightsOn });
    }
    if (isDriving && vehicleRole === 'driver') {
      const follow = new THREE.Vector3(posRef.current.x + Math.sin(yawRef.current) * 5.8, 3.1, posRef.current.z + Math.cos(yawRef.current) * 5.8);
      camera.position.lerp(follow, 1 - Math.exp(-5 * dt));
      camera.lookAt(posRef.current.x, 1.0, posRef.current.z);
    }
  });

  return <group ref={rootRef} position={[SPAWN.x, 0, SPAWN.z]}>
    {/* Front axle, forks and brake discs steer as a single assembly. */}
    <group ref={frontSteerRef} position={[0, 0, -0.88]}>
      {[-0.13, 0.13].map((x) => (
        <group key={x}>
          <mesh position={[x, 0.69, 0.14]} rotation={[0.14, 0, 0]} castShadow>
            <cylinderGeometry args={[0.038, 0.038, 0.72, 20]} />
            <meshStandardMaterial color="#d0d7df" roughness={0.12} metalness={0.96} />
          </mesh>
          <mesh position={[x, 0.92, 0.1]} rotation={[0.14, 0, 0]}>
            <cylinderGeometry args={[0.052, 0.052, 0.12, 20]} />
            <meshStandardMaterial color="#262d35" roughness={0.19} metalness={0.88} />
          </mesh>
        </group>
      ))}
      <group ref={frontWheelSpinRef}>
        <group position={[0, 0.42, 0]} rotation={[0, Math.PI / 2, 0]}>
          <SuperbikeWheel tyreMap={surfaceMaps.tyreMap} tyreRoughnessMap={surfaceMaps.tyreRoughnessMap} />
        </group>
        {[-0.1, 0.1].map((x) => (
          <mesh key={x} position={[x, 0.42, 0]} rotation={[0, Math.PI / 2, 0]}>
            <torusGeometry args={[0.29, 0.018, 10, 48]} />
            <meshStandardMaterial color="#dfe6ed" metalness={1} roughness={0.16} />
          </mesh>
        ))}
      </group>
      <mesh position={[0.19, 0.57, 0]} rotation={[0.12, 0, -0.12]} castShadow>
        <boxGeometry args={[0.105, 0.18, 0.13]} />
        <meshStandardMaterial color="#cf1233" metalness={0.55} roughness={0.22} />
      </mesh>
    </group>

    {/* The rear wheel carries its sprocket, rotor and driven rotation. */}
    <group ref={rearWheelSpinRef} position={[0, 0.42, 0.82]}>
      <group rotation={[0, Math.PI / 2, 0]}>
        <SuperbikeWheel rear tyreMap={surfaceMaps.tyreMap} tyreRoughnessMap={surfaceMaps.tyreRoughnessMap} />
      </group>
      <mesh position={[-0.1, 0, 0]} rotation={[0, Math.PI / 2, 0]}>
        <torusGeometry args={[0.2, 0.015, 10, 40]} />
        <meshStandardMaterial color="#b4bec8" metalness={0.96} roughness={0.18} />
      </mesh>
    </group>
    <mesh position={[-0.2, 0.53, 0.82]} rotation={[0.1, 0, 0]} castShadow>
      <boxGeometry args={[0.09, 0.15, 0.12]} />
      <meshStandardMaterial color="#cf1233" metalness={0.55} roughness={0.22} />
    </mesh>

    {/* Sculpted aluminium perimeter frame and V4 engine. */}
    <mesh position={[0, 0.61, -0.02]} castShadow>
      <boxGeometry args={[0.34, 0.28, 1.18]} />
      <meshStandardMaterial color="#171b22" metalness={0.82} roughness={0.24} />
    </mesh>
    <mesh position={[0, 0.48, -0.02]} castShadow>
      <boxGeometry args={[0.48, 0.43, 0.48]} />
      <meshStandardMaterial color="#2a3038" metalness={0.88} roughness={0.24} />
    </mesh>
    <mesh position={[0, 0.58, -0.28]} castShadow>
      <cylinderGeometry args={[0.19, 0.19, 0.07, 32]} />
      <meshStandardMaterial color="#656f7b" metalness={0.92} roughness={0.18} />
    </mesh>
    {[-0.17, -0.055, 0.055, 0.17].map((x) => (
      <mesh key={x} position={[x, 0.51, -0.29]} castShadow>
        <cylinderGeometry args={[0.045, 0.045, 0.12, 16]} />
        <meshStandardMaterial color="#bec7d0" metalness={0.94} roughness={0.16} />
      </mesh>
    ))}
    {[-0.16, 0.16].map((x) => (
      <mesh key={x} position={[x, 0.54, -0.38]} rotation={[0, 0, Math.PI / 2]}>
        <torusGeometry args={[0.13, 0.018, 10, 24]} />
        <meshStandardMaterial color="#9aa4ae" metalness={0.92} roughness={0.19} />
      </mesh>
    ))}

    {/* Deep metallic red sculpted fuel tank and side fairings. */}
    <mesh position={[0, 0.79, -0.26]} scale={[0.82, 0.62, 1.05]} rotation={[0.08, 0, 0]} castShadow>
      <sphereGeometry args={[0.36, 32, 20]} />
      <meshPhysicalMaterial color="#c70725" metalness={0.72} roughness={0.2} clearcoat={1} clearcoatRoughness={0.08} />
    </mesh>
    <mesh position={[0, 0.76, 0.34]} scale={[0.92, 0.42, 0.72]} rotation={[-0.06, 0, 0]} castShadow>
      <sphereGeometry args={[0.38, 28, 16]} />
      <meshPhysicalMaterial color="#d20c2d" metalness={0.68} roughness={0.22} clearcoat={1} clearcoatRoughness={0.09} />
    </mesh>
    <mesh position={[0, 0.992, -0.26]} rotation={[Math.PI / 2, 0, 0]}>
      <torusGeometry args={[0.064, 0.009, 10, 32]} />
      <meshStandardMaterial color="#808890" roughness={0.22} metalness={0.94} />
    </mesh>
    <mesh position={[0, 0.992, -0.26]}>
      <cylinderGeometry args={[0.05, 0.05, 0.012, 32]} />
      <meshStandardMaterial color="#242a31" roughness={0.3} metalness={0.78} />
    </mesh>
    {[-1, 1].map((side) => (
      <group key={side}>
        <mesh position={[side * 0.25, 0.68, -0.54]} rotation={[0, side * Math.PI / 2, 0]} castShadow>
          <extrudeGeometry args={[SIDE_FAIRING_SHAPE, { depth: 0.065, bevelEnabled: true, bevelSegments: 3, steps: 1, bevelSize: 0.014, bevelThickness: 0.012 }]} />
          <meshPhysicalMaterial color="#d10b2b" side={THREE.DoubleSide} metalness={0.68} roughness={0.22} clearcoat={0.9} clearcoatRoughness={0.1} />
        </mesh>
        <mesh position={[side * 0.31, 0.62, -0.14]} scale={[0.025, 0.065, 0.16]} rotation={[0.08, 0, side * 0.1]}>
          <sphereGeometry args={[1, 20, 12]} />
          <meshStandardMaterial color="#090c11" roughness={0.3} metalness={0.68} />
        </mesh>
        <mesh position={[side * 0.25, 0.43, 0.22]} scale={[0.12, 0.16, 0.3]} rotation={[0.08, 0, side * 0.1]}>
          <sphereGeometry args={[0.5, 16, 10]} />
          <meshStandardMaterial color="#0a0d12" roughness={0.34} metalness={0.72} />
        </mesh>
      </group>
    ))}

    {/* Premium leather rider and passenger seats. */}
    <mesh position={[0, 0.84, 0.22]} rotation={[-0.13, 0, 0]} scale={[0.42, 0.08, 0.48]} castShadow>
      <boxGeometry args={[1, 1, 1]} />
      <meshStandardMaterial color="#090a0c" roughness={0.42} metalness={0.06} />
    </mesh>
    <mesh position={[0, 0.83, 0.55]} rotation={[-0.1, 0, 0]} scale={[0.42, 0.07, 0.28]} castShadow>
      <boxGeometry args={[1, 1, 1]} />
      <meshStandardMaterial color="#111318" roughness={0.38} metalness={0.08} />
    </mesh>
    <mesh position={[0, 0.98, 0.64]} scale={[0.08, 0.28, 0.04]} castShadow>
      <boxGeometry args={[1, 1, 1]} />
      <meshStandardMaterial color="#0b0d12" roughness={0.28} metalness={0.78} />
    </mesh>

    {/* Front shark-nose fairing, windscreen and dual projector headlights. */}
    <mesh position={[0, 0.86, -0.67]} scale={[0.78, 0.82, 0.68]} rotation={[0.18, 0, 0]} castShadow>
      <sphereGeometry args={[0.38, 32, 18]} />
      <meshPhysicalMaterial color="#c90727" metalness={0.9} roughness={0.12} clearcoat={1} clearcoatRoughness={0.05} />
    </mesh>
    <mesh position={[0, 1.13, -0.69]} scale={[0.38, 0.27, 0.025]} rotation={[0.28, 0, 0]} castShadow>
      <sphereGeometry args={[1, 28, 14]} />
      <meshPhysicalMaterial color="#9dc4d6" transparent opacity={0.62} transmission={0.35} roughness={0.08} metalness={0.15} />
    </mesh>
    {[-1, 1].map((side) => (
      <group key={side} position={[side * 0.16, 0.93, -0.94]} rotation={[0.08, side * 0.04, 0]}>
        <mesh scale={[0.085, 0.045, 0.022]}>
          <sphereGeometry args={[1, 20, 12]} />
          <meshStandardMaterial
            ref={side < 0 ? leftHeadlightMaterialRef : rightHeadlightMaterialRef}
            color="#dceeff"
            emissive="#95cfff"
            emissiveIntensity={0.75}
            roughness={0.12}
            metalness={0.08}
          />
        </mesh>
        <mesh position={[0, 0, 0.018]} scale={[0.105, 0.064, 0.018]}>
          <sphereGeometry args={[1, 20, 12]} />
          <meshPhysicalMaterial color="#10151c" roughness={0.16} metalness={0.68} />
        </mesh>
      </group>
    ))}
    <spotLight ref={headlightSpotRef} position={[0, 0.96, -1.08]} color="#b9e4ff" intensity={0} angle={0.28} penumbra={0.55} distance={26} decay={2} />
    <group ref={headlightTargetRef} position={[0, 0.33, -14]} />

    {/* Carbon aerodynamic winglets and red fairing blades. */}
    {[-1, 1].map((side) => (
      <group key={side}>
        <mesh position={[side * 0.38, 0.82, -0.54]} scale={[0.38, 0.035, 0.15]} rotation={[0.08, side * 0.12, side * -0.08]} castShadow>
          <boxGeometry args={[1, 1, 1]} />
          <meshStandardMaterial map={surfaceMaps.carbonMap} roughnessMap={surfaceMaps.carbonRoughnessMap} color="#62666b" roughness={0.42} metalness={0.38} />
        </mesh>
        <mesh position={[side * 0.33, 0.86, -0.55]} scale={[0.018, 0.11, 0.19]} rotation={[0.05, 0, side * -0.28]} castShadow>
          <boxGeometry args={[1, 1, 1]} />
          <meshPhysicalMaterial color="#d10a2a" roughness={0.14} metalness={0.82} clearcoat={1} />
        </mesh>
      </group>
    ))}

    {/* Steering-mounted clip-ons, grips, mirrors and instrument cluster. */}
    <group ref={steeringControlsRef} position={[0, 1.02, -0.48]}>
      <mesh>
        <boxGeometry args={[0.48, 0.028, 0.032]} />
        <meshStandardMaterial color="#151921" roughness={0.18} metalness={0.92} />
      </mesh>
      {[-1, 1].map((side) => (
        <group key={side}>
          <mesh position={[side * 0.27, -0.01, 0]} rotation={[0, side * 0.08, Math.PI / 2]}>
            <cylinderGeometry args={[0.018, 0.018, 0.22, 12]} />
            <meshStandardMaterial color="#20242b" roughness={0.22} metalness={0.88} />
          </mesh>
          <mesh position={[side * 0.38, 0, 0]} rotation={[0, side * 0.08, Math.PI / 2]}>
            <cylinderGeometry args={[0.026, 0.026, 0.09, 12]} />
            <meshStandardMaterial color="#090b0f" roughness={0.72} metalness={0.08} />
          </mesh>
          <mesh position={[side * 0.38, 0.02, -0.08]} rotation={[0.12, side * 0.18, side * -0.38]} castShadow>
            <cylinderGeometry args={[0.012, 0.012, 0.2, 10]} />
            <meshStandardMaterial color="#202630" roughness={0.22} metalness={0.86} />
          </mesh>
          <mesh position={[side * 0.41, 0.11, -0.11]} scale={[0.075, 0.038, 0.06]} rotation={[0.1, side * 0.35, side * -0.12]}>
            <sphereGeometry args={[1, 18, 10]} />
            <meshPhysicalMaterial color="#11151b" roughness={0.16} metalness={0.72} clearcoat={0.5} />
          </mesh>
        </group>
      ))}
      <mesh position={[0, 0.02, 0.12]} scale={[0.09, 0.055, 0.025]}>
        <sphereGeometry args={[1, 16, 10]} />
        <meshStandardMaterial color="#20262d" emissive="#73b8ca" emissiveIntensity={0.38} roughness={0.12} metalness={0.6} />
      </mesh>
    </group>
    {[-1, 1].map((side) => (
      <mesh key={side} position={[side * 0.42, 0.49, 0.18]} scale={[0.12, 0.025, 0.24]}>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial color="#7f8995" roughness={0.25} metalness={0.9} />
      </mesh>
    ))}

    {/* Rear swingarm, chain drive and adjustable monoshock. */}
    {[-1, 1].map((side) => (
      <group key={side}>
        <mesh position={[side * 0.18, 0.46, 0.25]} rotation={[0.08, 0, 0]} castShadow>
          <boxGeometry args={[0.075, 0.095, 1.04]} />
          <meshStandardMaterial color="#7c8792" roughness={0.22} metalness={0.91} />
        </mesh>
        <mesh position={[side * 0.18, 0.46, 0.25]} rotation={[0.08, 0, 0]}>
          <boxGeometry args={[0.02, 0.12, 0.82]} />
          <meshStandardMaterial map={surfaceMaps.carbonMap} roughnessMap={surfaceMaps.carbonRoughnessMap} color="#53575c" roughness={0.42} metalness={0.36} />
        </mesh>
      </group>
    ))}
    <mesh>
      <tubeGeometry args={[DRIVE_CHAIN_CURVE, 64, 0.009, 8, false]} />
      <meshStandardMaterial color="#42484f" roughness={0.62} metalness={0.72} />
    </mesh>
    <mesh position={[0.23, 0.58, 0.34]} rotation={[0.46, 0, 0]}>
      <cylinderGeometry args={[0.035, 0.035, 0.42, 16]} />
      <meshStandardMaterial color="#262c33" roughness={0.22} metalness={0.88} />
    </mesh>
    <mesh castShadow>
      <tubeGeometry args={[SHOCK_COIL_CURVE, 84, 0.006, 8, false]} />
      <meshStandardMaterial color="#c0c6ce" roughness={0.3} metalness={0.84} />
    </mesh>
    {EXHAUST_HEADER_CURVES.map((curve, index) => (
      <mesh key={index} castShadow>
        <tubeGeometry args={[curve, 32, 0.018, 10, false]} />
        <meshStandardMaterial color="#9ba5af" roughness={0.2} metalness={0.96} />
      </mesh>
    ))}

    {/* Stainless exhaust, muffler and heat shield. */}
    <mesh position={[0.34, 0.4, 0.52]} rotation={[0, Math.PI / 2, 0]} castShadow>
      <cylinderGeometry args={[0.065, 0.065, 0.66, 20]} />
      <meshStandardMaterial color="#737f8b" roughness={0.18} metalness={0.96} />
    </mesh>
    <mesh position={[0.68, 0.4, 0.52]} rotation={[0, Math.PI / 2, 0]} castShadow>
      <cylinderGeometry args={[0.085, 0.085, 0.26, 24]} />
      <meshStandardMaterial color="#b1bac4" roughness={0.14} metalness={0.96} />
    </mesh>
    <mesh position={[0.81, 0.4, 0.52]} rotation={[0, Math.PI / 2, 0]}>
      <cylinderGeometry args={[0.065, 0.065, 0.012, 24]} />
      <meshStandardMaterial color="#1a1e23" roughness={0.22} metalness={0.8} />
    </mesh>
    <mesh position={[0.35, 0.43, 0.22]} scale={[0.018, 0.13, 0.42]} castShadow>
      <boxGeometry args={[1, 1, 1]} />
      <meshStandardMaterial color="#b2bbc5" roughness={0.22} metalness={0.92} />
    </mesh>

    {/* Rear tail, LED and under-tail mudguard. */}
    <mesh position={[0, 0.81, 0.63]} scale={[0.42, 0.16, 0.42]} rotation={[0.16, 0, 0]} castShadow>
      <sphereGeometry args={[0.5, 24, 12]} />
      <meshPhysicalMaterial color="#bf0925" metalness={0.88} roughness={0.14} clearcoat={1} />
    </mesh>
    <mesh position={[0, 0.91, 0.69]} scale={[0.23, 0.045, 0.035]}>
      <boxGeometry args={[1, 1, 1]} />
      <meshStandardMaterial ref={brakeLightMaterialRef} color="#ff1f38" emissive="#ff102d" emissiveIntensity={1.3} roughness={0.12} />
    </mesh>
    <mesh position={[0, 0.56, 0.78]} scale={[0.38, 0.035, 0.18]} castShadow>
      <boxGeometry args={[1, 1, 1]} />
      <meshStandardMaterial map={surfaceMaps.carbonMap} roughnessMap={surfaceMaps.carbonRoughnessMap} color="#53575c" roughness={0.42} metalness={0.36} />
    </mesh>
  </group>;
}
