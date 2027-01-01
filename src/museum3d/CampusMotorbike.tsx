import { useEffect, useRef } from 'react';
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

function blocked(x: number, z: number) {
  if (x < CAMPUS_BOUNDS.minX + BIKE_RADIUS || x > CAMPUS_BOUNDS.maxX - BIKE_RADIUS || z < CAMPUS_BOUNDS.minZ + BIKE_RADIUS || z > CAMPUS_BOUNDS.maxZ - BIKE_RADIUS) return true;
  return CAMPUS_STATIC_COLLIDERS.some((b) => x > b.minX - BIKE_RADIUS && x < b.maxX + BIKE_RADIUS && z > b.minZ - BIKE_RADIUS && z < b.maxZ + BIKE_RADIUS);
}

export function CampusMotorbike({ isDriving, vehicleRole, inputActive, onExitVehicle, onVehiclePosUpdate, onTelemetryChange, resetNonce = 0 }: Props) {
  const { camera, gl } = useThree();
  const rootRef = useRef<THREE.Group>(null);
  const posRef = useRef(new THREE.Vector3(SPAWN.x, 0, SPAWN.z));
  const yawRef = useRef(SPAWN.yaw);
  const speedRef = useRef(0);
  const steerRef = useRef(0);
  const keysRef = useRef<Record<string, boolean>>({});
  const lastTelemetry = useRef(0);

  useEffect(() => {
    if (resetNonce <= 0) return;
    posRef.current.set(SPAWN.x, 0, SPAWN.z); yawRef.current = SPAWN.yaw; speedRef.current = 0; steerRef.current = 0;
    onVehiclePosUpdate(SPAWN.x, SPAWN.z, SPAWN.yaw);
  }, [resetNonce, onVehiclePosUpdate]);

  useEffect(() => {
    const onDown = (e: KeyboardEvent) => {
      keysRef.current[e.code] = true;
      if (!isDriving || !inputActive) return;
      if (e.code === 'Space') e.preventDefault();
      if (e.code === 'KeyE') {
        e.preventDefault();
        const rightX = Math.cos(yawRef.current), rightZ = -Math.sin(yawRef.current);
        const side = vehicleRole === 'passenger' ? 1 : -1;
        onExitVehicle(new THREE.Vector3(posRef.current.x + side * rightX * 1.35, 0, posRef.current.z + side * rightZ * 1.35), yawRef.current);
        keysRef.current[e.code] = false;
      }
    };
    const onUp = (e: KeyboardEvent) => { keysRef.current[e.code] = false; };
    const onBlur = () => { keysRef.current = {}; };
    window.addEventListener('keydown', onDown); window.addEventListener('keyup', onUp); window.addEventListener('blur', onBlur);
    return () => { window.removeEventListener('keydown', onDown); window.removeEventListener('keyup', onUp); window.removeEventListener('blur', onBlur); };
  }, [isDriving, inputActive, vehicleRole, onExitVehicle]);

  useFrame((state, rawDt) => {
    const dt = Math.min(0.05, Math.max(0.001, rawDt));
    const localDriver = isDriving && vehicleRole === 'driver' && inputActive;
    if (localDriver) {
      const keys = keysRef.current;
      const throttle = (keys.KeyW || keys.ArrowUp ? 1 : 0) - (keys.KeyS || keys.ArrowDown ? 1 : 0);
      const steer = (keys.KeyA || keys.ArrowLeft ? 1 : 0) - (keys.KeyD || keys.ArrowRight ? 1 : 0);
      steerRef.current = THREE.MathUtils.damp(steerRef.current, steer * 0.48, 9, dt);
      speedRef.current = THREE.MathUtils.damp(speedRef.current, throttle * MAX_SPEED, throttle ? 3.6 : 7.5, dt);
      const turnRate = steerRef.current * (0.9 + Math.min(1, Math.abs(speedRef.current) / MAX_SPEED) * 1.6);
      yawRef.current += turnRate * dt * Math.sign(speedRef.current || 1);
      const nx = posRef.current.x + Math.sin(yawRef.current) * speedRef.current * dt;
      const nz = posRef.current.z + Math.cos(yawRef.current) * speedRef.current * dt;
      if (!blocked(nx, nz)) posRef.current.set(nx, 0, nz); else speedRef.current *= 0.25;
      visitorSync.sendBikeSync({ x: posRef.current.x, z: posRef.current.z, yaw: yawRef.current, speed: speedRef.current, steer: steerRef.current, headlightsOn: true });
    } else if (visitorSync.bikeState.driverId) {
      const target = visitorSync.bikeState;
      const a = 1 - Math.exp(-12 * dt);
      posRef.current.x = THREE.MathUtils.lerp(posRef.current.x, target.x, a);
      posRef.current.z = THREE.MathUtils.lerp(posRef.current.z, target.z, a);
      let d = target.yaw - yawRef.current; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2;
      yawRef.current += d * a; speedRef.current = THREE.MathUtils.lerp(speedRef.current, target.speed, a);
    }
    if (rootRef.current) { rootRef.current.position.copy(posRef.current); rootRef.current.rotation.y = yawRef.current; }
    onVehiclePosUpdate(posRef.current.x, posRef.current.z, yawRef.current);
    if (isDriving && (state.clock.elapsedTime - lastTelemetry.current > 0.12)) {
      lastTelemetry.current = state.clock.elapsedTime;
      onTelemetryChange({ speedKmh: Math.round(Math.abs(speedRef.current) * 3.6), gear: speedRef.current < -0.2 ? 'R' : speedRef.current > 0.2 ? 'D' : 'P', headlightsOn: true });
    }
    if (isDriving && vehicleRole === 'driver') {
      const follow = new THREE.Vector3(posRef.current.x - Math.sin(yawRef.current) * 5.8, 3.1, posRef.current.z - Math.cos(yawRef.current) * 5.8);
      camera.position.lerp(follow, 1 - Math.exp(-5 * dt));
      camera.lookAt(posRef.current.x, 1.0, posRef.current.z);
    }
  });

  return <group ref={rootRef} position={[SPAWN.x, 0, SPAWN.z]}>
    <mesh position={[0, 0.62, 0]} castShadow><boxGeometry args={[0.48, 0.34, 1.9]} /><meshStandardMaterial color="#c5143b" metalness={0.75} roughness={0.23} /></mesh>
    <mesh position={[0, 0.92, 0.18]} rotation={[0.12, 0, 0]} castShadow><boxGeometry args={[0.42, 0.22, 0.9]} /><meshStandardMaterial color="#11131b" metalness={0.5} roughness={0.28} /></mesh>
    <mesh position={[0, 1.03, -0.38]}><boxGeometry args={[0.5, 0.06, 0.1]} /><meshStandardMaterial color="#d9e6ff" emissive="#8bbcff" emissiveIntensity={1.2} /></mesh>
    <mesh position={[0, 1.12, 0.42]}><boxGeometry args={[0.46, 0.06, 0.06]} /><meshStandardMaterial color="#ef274f" emissive="#ef274f" emissiveIntensity={0.9} /></mesh>
    <mesh position={[0, 0.95, -0.08]} rotation={[Math.PI / 2, 0, 0]}><cylinderGeometry args={[0.035, 0.035, 0.8, 10]} /><meshStandardMaterial color="#aab6c6" metalness={0.8} /></mesh>
    {[-0.38, 0.38].map((x) => <group key={x} position={[x, 0.38, 0]} rotation={[Math.PI / 2, 0, 0]}><mesh><cylinderGeometry args={[0.34, 0.34, 0.16, 16]} /><meshStandardMaterial color="#101217" roughness={0.65} /></mesh><mesh position={[0, 0.09, 0]}><cylinderGeometry args={[0.17, 0.17, 0.02, 12]} /><meshStandardMaterial color="#c9d2dd" metalness={0.8} /></mesh></group>)}
    <mesh position={[0, 1.0, 0.08]}><boxGeometry args={[1.05, 0.05, 0.05]} /><meshStandardMaterial color="#d3d9e4" metalness={0.8} /></mesh>
    <pointLight position={[0, 1.0, -0.7]} color="#8bbcff" intensity={0.7} distance={7} />
  </group>;
}
