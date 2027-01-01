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

function SuperbikeWheel({ rear = false }: { rear?: boolean }) {
  return (
    <group>
      <mesh castShadow>
        <torusGeometry args={[0.34, 0.075, 18, 48]} />
        <meshStandardMaterial color="#08090b" roughness={0.76} metalness={0.08} />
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
      {Array.from({ length: 10 }, (_, index) => {
        const angle = (index / 10) * Math.PI * 2;
        return (
          <mesh
            key={index}
            position={[0, Math.cos(angle) * 0.13, Math.sin(angle) * 0.13]}
            rotation={[angle, 0, 0]}
          >
            <boxGeometry args={[0.012, 0.022, 0.22]} />
            <meshStandardMaterial color="#aeb8c4" roughness={0.22} metalness={0.88} />
          </mesh>
        );
      })}
      <mesh>
        <cylinderGeometry args={[0.074, 0.074, 0.02, 24]} />
        <meshStandardMaterial color="#7b8794" roughness={0.18} metalness={0.94} />
      </mesh>
      {rear && (
        <>
          <mesh position={[0, 0, 0.02]}>
            <torusGeometry args={[0.13, 0.012, 8, 24]} />
            <meshStandardMaterial color="#141820" roughness={0.4} metalness={0.75} />
          </mesh>
          {Array.from({ length: 16 }, (_, index) => {
            const angle = (index / 16) * Math.PI * 2;
            return (
              <mesh
                key={index}
                position={[0, Math.cos(angle) * 0.135, Math.sin(angle) * 0.135]}
                rotation={[angle, 0, 0]}
              >
                <boxGeometry args={[0.012, 0.018, 0.045]} />
                <meshStandardMaterial color="#48515d" roughness={0.28} metalness={0.82} />
              </mesh>
            );
          })}
        </>
      )}
      <mesh position={[rear ? 0.1 : -0.1, 0, 0]}>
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
    {/* Wheels are aligned on the Z-axis; the X-axis is the real axle. */}
    <group position={[0, 0.42, -0.88]} rotation={[0, 0, Math.PI / 2]}>
      <SuperbikeWheel rear />
    </group>
    <group position={[0, 0.42, 0.82]} rotation={[0, 0, Math.PI / 2]}>
      <SuperbikeWheel />
    </group>

    {/* Brushed floating brake discs and four-piston race calipers. */}
    {[-0.1, 0.1].map((x) => (
      <group key={x} position={[x, 0.42, 0.82]}>
        <mesh rotation={[0, Math.PI / 2, 0]}>
          <torusGeometry args={[0.29, 0.018, 10, 48]} />
          <meshStandardMaterial color="#dfe6ed" metalness={1} roughness={0.16} />
        </mesh>
        {Array.from({ length: 6 }, (_, i) => {
          const angle = (i / 6) * Math.PI * 2;
          return (
            <mesh key={i} position={[x > 0 ? 0.012 : -0.012, Math.cos(angle) * 0.22, Math.sin(angle) * 0.22]}>
              <cylinderGeometry args={[0.018, 0.018, 0.018, 10]} />
              <meshStandardMaterial color="#9ba6b3" metalness={0.94} roughness={0.18} />
            </mesh>
          );
        })}
      </group>
    ))}
    <mesh position={[0.19, 0.57, 0.82]} rotation={[0.12, 0, -0.12]} castShadow>
      <boxGeometry args={[0.105, 0.18, 0.13]} />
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
      <meshPhysicalMaterial color="#c70725" metalness={0.92} roughness={0.12} clearcoat={1} clearcoatRoughness={0.055} />
    </mesh>
    <mesh position={[0, 0.76, 0.34]} scale={[0.92, 0.42, 0.72]} rotation={[-0.06, 0, 0]} castShadow>
      <sphereGeometry args={[0.38, 28, 16]} />
      <meshPhysicalMaterial color="#d20c2d" metalness={0.88} roughness={0.14} clearcoat={1} clearcoatRoughness={0.06} />
    </mesh>
    {[-1, 1].map((side) => (
      <group key={side}>
        <mesh position={[side * 0.29, 0.67, -0.05]} scale={[0.28, 0.38, 0.68]} rotation={[0.06, side * 0.04, side * -0.08]} castShadow>
          <sphereGeometry args={[0.5, 24, 16]} />
          <meshPhysicalMaterial color="#c90827" metalness={0.86} roughness={0.13} clearcoat={1} clearcoatRoughness={0.05} />
        </mesh>
        <mesh position={[side * 0.34, 0.58, -0.16]} scale={[0.018, 0.16, 0.38]} rotation={[0.02, 0, side * 0.12]} castShadow>
          <boxGeometry args={[1, 1, 1]} />
          <meshStandardMaterial color="#090b10" roughness={0.32} metalness={0.68} />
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
        <mesh scale={[0.13, 0.055, 0.026]}>
          <sphereGeometry args={[1, 20, 12]} />
          <meshPhysicalMaterial color="#eaf7ff" emissive="#a9d8ff" emissiveIntensity={3.4} roughness={0.08} metalness={0.08} />
        </mesh>
        <mesh position={[0, 0, -0.025]} scale={[0.17, 0.075, 0.012]}>
          <sphereGeometry args={[1, 20, 12]} />
          <meshPhysicalMaterial color="#1e2c3a" transparent opacity={0.55} roughness={0.12} />
        </mesh>
      </group>
    ))}
    <pointLight position={[0, 0.96, -1]} color="#b9e4ff" intensity={2.2} distance={11} />

    {/* Carbon aerodynamic winglets and red fairing blades. */}
    {[-1, 1].map((side) => (
      <group key={side}>
        <mesh position={[side * 0.38, 0.82, -0.54]} scale={[0.38, 0.035, 0.15]} rotation={[0.08, side * 0.12, side * -0.08]} castShadow>
          <boxGeometry args={[1, 1, 1]} />
          <meshStandardMaterial color="#080b10" roughness={0.28} metalness={0.72} />
        </mesh>
        <mesh position={[side * 0.33, 0.86, -0.55]} scale={[0.018, 0.11, 0.19]} rotation={[0.05, 0, side * -0.28]} castShadow>
          <boxGeometry args={[1, 1, 1]} />
          <meshPhysicalMaterial color="#d10a2a" roughness={0.14} metalness={0.82} clearcoat={1} />
        </mesh>
        <mesh position={[side * 0.41, 1.02, -0.58]} rotation={[0.12, side * 0.18, side * -0.38]} castShadow>
          <cylinderGeometry args={[0.018, 0.018, 0.28, 10]} />
          <meshStandardMaterial color="#202630" roughness={0.22} metalness={0.86} />
        </mesh>
        <mesh position={[side * 0.51, 1.12, -0.61]} scale={[0.13, 0.055, 0.1]} rotation={[0.1, side * 0.35, side * -0.12]}>
          <sphereGeometry args={[1, 18, 10]} />
          <meshPhysicalMaterial color="#11151b" roughness={0.16} metalness={0.72} clearcoat={0.5} />
        </mesh>
      </group>
    ))}

    {/* Clip-ons, controls and instrument cluster. */}
    <mesh position={[0, 1.02, -0.48]} rotation={[0, 0, 0]}>
      <boxGeometry args={[0.62, 0.035, 0.038]} />
      <meshStandardMaterial color="#151921" roughness={0.18} metalness={0.92} />
    </mesh>
    {[-1, 1].map((side) => (
      <group key={side}>
        <mesh position={[side * 0.33, 1.01, -0.48]} rotation={[0, side * 0.08, side * -0.12]}>
          <cylinderGeometry args={[0.022, 0.022, 0.28, 12]} />
          <meshStandardMaterial color="#20242b" roughness={0.22} metalness={0.88} />
        </mesh>
        <mesh position={[side * 0.42, 0.49, 0.18]} scale={[0.12, 0.025, 0.24]}>
          <boxGeometry args={[1, 1, 1]} />
          <meshStandardMaterial color="#7f8995" roughness={0.25} metalness={0.9} />
        </mesh>
      </group>
    ))}
    <mesh position={[0, 1.04, -0.36]} scale={[0.09, 0.055, 0.025]}>
      <sphereGeometry args={[1, 16, 10]} />
      <meshStandardMaterial color="#20262d" emissive="#73b8ca" emissiveIntensity={0.38} roughness={0.12} metalness={0.6} />
    </mesh>

    {/* Inverted front forks, rear monoshock and swingarm. */}
    {[-0.13, 0.13].map((x) => (
      <group key={x}>
        <mesh position={[x, 0.69, -0.74]} rotation={[0.14, 0, 0]} castShadow>
          <cylinderGeometry args={[0.038, 0.038, 0.72, 16]} />
          <meshStandardMaterial color="#d0d7df" roughness={0.12} metalness={0.96} />
        </mesh>
        <mesh position={[x, 0.92, -0.78]} rotation={[0.14, 0, 0]}>
          <cylinderGeometry args={[0.052, 0.052, 0.12, 16]} />
          <meshStandardMaterial color="#262d35" roughness={0.19} metalness={0.88} />
        </mesh>
      </group>
    ))}
    <mesh position={[0.15, 0.58, -0.28]} rotation={[0.1, 0, 0.18]}>
      <cylinderGeometry args={[0.045, 0.045, 0.88, 12]} />
      <meshStandardMaterial color="#aeb7c1" roughness={0.18} metalness={0.92} />
    </mesh>
    <mesh position={[0.24, 0.55, -0.24]} rotation={[0.1, 0, 0.18]}>
      <cylinderGeometry args={[0.065, 0.065, 0.25, 16]} />
      <meshStandardMaterial color="#cc1233" roughness={0.22} metalness={0.62} />
    </mesh>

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
      <meshStandardMaterial color="#ff1f38" emissive="#ff102d" emissiveIntensity={2.8} roughness={0.12} />
    </mesh>
    <mesh position={[0, 0.56, 0.78]} scale={[0.38, 0.035, 0.18]} castShadow>
      <boxGeometry args={[1, 1, 1]} />
      <meshStandardMaterial color="#080a0d" roughness={0.35} metalness={0.68} />
    </mesh>
  </group>;
}
