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
    {/* Aligned sport-bike wheels: the axle runs across X, not side-by-side. */}
    {[-0.88, 0.82].map((z, i) => <group key={z} position={[0, 0.38, z]} rotation={[0, 0, Math.PI / 2]}>
      <mesh castShadow><cylinderGeometry args={[0.34, 0.34, 0.16, 20]} /><meshStandardMaterial color="#080a0e" roughness={0.72} /></mesh>
      <mesh position={[0, 0, 0]}><cylinderGeometry args={[0.19, 0.19, 0.18, 16]} /><meshStandardMaterial color="#b8c4d2" metalness={0.9} roughness={0.2} /></mesh>
      <mesh position={[0.091, 0, 0]}><cylinderGeometry args={[0.08, 0.08, 0.012, 12]} /><meshStandardMaterial color={i === 0 ? '#e5edf7' : '#e33b55'} emissive={i === 0 ? '#8bbcff' : '#e33b55'} emissiveIntensity={0.6} /></mesh>
    </group>)}
    {/* Brushed-steel discs, red racing calipers and rear sprocket */}
    <mesh position={[-0.095, 0.38, -0.88]} rotation={[0, Math.PI / 2, 0]}><torusGeometry args={[0.22, 0.018, 8, 24]} /><meshStandardMaterial color="#cbd4df" metalness={0.95} roughness={0.18} /></mesh>
    <mesh position={[0.095, 0.38, -0.88]} rotation={[0, Math.PI / 2, 0]}><torusGeometry args={[0.22, 0.018, 8, 24]} /><meshStandardMaterial color="#cbd4df" metalness={0.95} roughness={0.18} /></mesh>
    <mesh position={[0.19, 0.57, -0.88]} rotation={[0, 0.1, 0]}><boxGeometry args={[0.08, 0.16, 0.12]} /><meshStandardMaterial color="#d51b3f" metalness={0.45} roughness={0.25} /></mesh>
    <mesh position={[-0.12, 0.38, 0.82]} rotation={[0, Math.PI / 2, 0]}><torusGeometry args={[0.12, 0.016, 8, 18]} /><meshStandardMaterial color="#aeb9c8" metalness={0.9} roughness={0.2} /></mesh>
    {/* Low chassis, sculpted tank and rear fairing */}
    <mesh position={[0, 0.62, -0.02]} castShadow><boxGeometry args={[0.34, 0.28, 1.28]} /><meshStandardMaterial color="#141923" metalness={0.72} roughness={0.25} /></mesh>
    <mesh position={[0, 0.78, -0.26]} rotation={[0.12, 0, 0]} scale={[0.78, 0.58, 1.18]} castShadow><sphereGeometry args={[0.34, 18, 10]} /><meshStandardMaterial color="#a90f2f" metalness={0.72} roughness={0.2} /></mesh>
    <mesh position={[0, 0.75, 0.38]} rotation={[-0.08, 0, 0]} castShadow><boxGeometry args={[0.42, 0.16, 0.58]} /><meshStandardMaterial color="#a81232" metalness={0.62} roughness={0.26} /></mesh>
    {/* V4-inspired exposed engine block with four contrasting headers */}
    <mesh position={[0, 0.48, -0.02]} castShadow><boxGeometry args={[0.46, 0.42, 0.42]} /><meshStandardMaterial color="#252b34" metalness={0.86} roughness={0.28} /></mesh>
    {[-0.16, -0.05, 0.05, 0.16].map((x) => <mesh key={x} position={[x, 0.48, -0.25]} rotation={[Math.PI / 2, 0, 0]}><cylinderGeometry args={[0.045, 0.045, 0.26, 10]} /><meshStandardMaterial color="#8b96a5" metalness={0.9} roughness={0.2} /></mesh>)}
    <mesh position={[0.27, 0.43, 0.18]} rotation={[0, 0, Math.PI / 2]}><torusGeometry args={[0.2, 0.018, 8, 20]} /><meshStandardMaterial color="#161a20" metalness={0.8} roughness={0.3} /></mesh>
    {/* Two distinct seats for driver and passenger */}
    <mesh position={[0, 0.88, 0.02]} rotation={[-0.08, 0, 0]}><boxGeometry args={[0.38, 0.08, 0.42]} /><meshStandardMaterial color="#080b11" roughness={0.38} /></mesh>
    <mesh position={[0, 0.84, 0.49]} rotation={[-0.1, 0, 0]}><boxGeometry args={[0.38, 0.08, 0.34]} /><meshStandardMaterial color="#111622" roughness={0.4} /></mesh>
    {/* Front aerodynamic fairing, windscreen, mirrors and headlamp */}
    <mesh position={[0, 0.86, -0.62]} rotation={[0.18, 0, 0]} scale={[0.78, 0.72, 0.86]} castShadow><coneGeometry args={[0.3, 0.62, 16, 1, false, 0, Math.PI * 2]} /><meshStandardMaterial color="#a90f2f" metalness={0.7} roughness={0.2} /></mesh>
    <mesh position={[0, 1.12, -0.67]} rotation={[0.28, 0, 0]}><boxGeometry args={[0.32, 0.2, 0.05]} /><meshStandardMaterial color="#1a2738" transparent opacity={0.72} metalness={0.35} roughness={0.18} /></mesh>
    <mesh position={[0, 0.98, -0.92]}><boxGeometry args={[0.2, 0.08, 0.04]} /><meshStandardMaterial color="#e9f4ff" emissive="#9ccaff" emissiveIntensity={2.1} /></mesh>
    <mesh position={[0, 0.98, 0.72]}><boxGeometry args={[0.24, 0.055, 0.035]} /><meshStandardMaterial color="#ff294c" emissive="#ff294c" emissiveIntensity={1.4} /></mesh>
    <mesh position={[0, 1.06, -0.48]}><boxGeometry args={[0.72, 0.035, 0.035]} /><meshStandardMaterial color="#aeb9c8" metalness={0.9} /></mesh>
    <mesh position={[-0.28, 0.94, -0.62]} rotation={[0, 0, -0.3]}><boxGeometry args={[0.04, 0.04, 0.32]} /><meshStandardMaterial color="#11151d" metalness={0.8} /></mesh>
    <mesh position={[0.28, 0.94, -0.62]} rotation={[0, 0, 0.3]}><boxGeometry args={[0.04, 0.04, 0.32]} /><meshStandardMaterial color="#11151d" metalness={0.8} /></mesh>
    {/* Carbon-fibre winglets, mirrors, clip-ons and rider controls */}
    <mesh position={[-0.34, 0.78, -0.49]} rotation={[0.05, 0.08, -0.12]}><boxGeometry args={[0.42, 0.035, 0.15]} /><meshStandardMaterial color="#090c12" metalness={0.55} roughness={0.34} /></mesh>
    <mesh position={[0.34, 0.78, -0.49]} rotation={[0.05, -0.08, 0.12]}><boxGeometry args={[0.42, 0.035, 0.15]} /><meshStandardMaterial color="#090c12" metalness={0.55} roughness={0.34} /></mesh>
    <mesh position={[-0.31, 1.08, -0.53]} rotation={[0, 0, -0.38]}><boxGeometry args={[0.035, 0.035, 0.25]} /><meshStandardMaterial color="#202630" metalness={0.8} /></mesh>
    <mesh position={[0.31, 1.08, -0.53]} rotation={[0, 0, 0.38]}><boxGeometry args={[0.035, 0.035, 0.25]} /><meshStandardMaterial color="#202630" metalness={0.8} /></mesh>
    <mesh position={[-0.43, 1.12, -0.58]} rotation={[0.1, 0.2, -0.15]}><boxGeometry args={[0.16, 0.035, 0.08]} /><meshStandardMaterial color="#11151b" metalness={0.7} roughness={0.2} /></mesh>
    <mesh position={[0.43, 1.12, -0.58]} rotation={[0.1, -0.2, 0.15]}><boxGeometry args={[0.16, 0.035, 0.08]} /><meshStandardMaterial color="#11151b" metalness={0.7} roughness={0.2} /></mesh>
    <mesh position={[-0.33, 0.52, 0.25]}><boxGeometry args={[0.18, 0.035, 0.05]} /><meshStandardMaterial color="#aeb9c8" metalness={0.88} /></mesh>
    <mesh position={[0.33, 0.52, 0.25]}><boxGeometry args={[0.18, 0.035, 0.05]} /><meshStandardMaterial color="#aeb9c8" metalness={0.88} /></mesh>
    {/* Forks and side exhaust */}
    <mesh position={[-0.12, 0.64, -0.73]} rotation={[0.16, 0, 0]}><cylinderGeometry args={[0.035, 0.035, 0.72, 10]} /><meshStandardMaterial color="#d4dde8" metalness={0.9} /></mesh>
    <mesh position={[0.12, 0.64, -0.73]} rotation={[0.16, 0, 0]}><cylinderGeometry args={[0.035, 0.035, 0.72, 10]} /><meshStandardMaterial color="#d4dde8" metalness={0.9} /></mesh>
    <mesh position={[0.27, 0.52, 0.54]} rotation={[0, Math.PI / 2, 0]}><cylinderGeometry args={[0.07, 0.07, 0.62, 12]} /><meshStandardMaterial color="#7d8795" metalness={0.9} roughness={0.2} /></mesh>
    <pointLight position={[0, 1.0, -0.98]} color="#a8d4ff" intensity={1.1} distance={9} />
  </group>;
}
