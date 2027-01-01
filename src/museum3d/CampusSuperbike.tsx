import { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { CAMPUS_BOUNDS, CAMPUS_STATIC_COLLIDERS } from './campusLayout';
import { PanigaleSuperbikeModel } from './PanigaleSuperbikeModel';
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

function isBlocked(x: number, z: number) {
  if (
    x < CAMPUS_BOUNDS.minX + BIKE_RADIUS ||
    x > CAMPUS_BOUNDS.maxX - BIKE_RADIUS ||
    z < CAMPUS_BOUNDS.minZ + BIKE_RADIUS ||
    z > CAMPUS_BOUNDS.maxZ - BIKE_RADIUS
  ) return true;
  return CAMPUS_STATIC_COLLIDERS.some((box) =>
    x > box.minX - BIKE_RADIUS &&
    x < box.maxX + BIKE_RADIUS &&
    z > box.minZ - BIKE_RADIUS &&
    z < box.maxZ + BIKE_RADIUS
  );
}

export function CampusSuperbike({
  isDriving,
  vehicleRole,
  inputActive,
  onExitVehicle,
  onVehiclePosUpdate,
  onTelemetryChange,
  resetNonce = 0,
}: Props) {
  const { camera } = useThree();
  const rootRef = useRef<THREE.Group>(null);
  const positionRef = useRef(new THREE.Vector3(SPAWN.x, 0, SPAWN.z));
  const yawRef = useRef(SPAWN.yaw);
  const speedRef = useRef(0);
  const steeringRef = useRef(0);
  const wheelRotationRef = useRef(0);
  const headlightsOnRef = useRef(true);
  const brakeOnRef = useRef(false);
  const engineOnRef = useRef(false);
  const keysRef = useRef<Record<string, boolean>>({});
  const lastTelemetryRef = useRef(0);

  useEffect(() => {
    if (resetNonce <= 0) return;
    positionRef.current.set(SPAWN.x, 0, SPAWN.z);
    yawRef.current = SPAWN.yaw;
    speedRef.current = 0;
    steeringRef.current = 0;
    wheelRotationRef.current = 0;
    onVehiclePosUpdate(SPAWN.x, SPAWN.z, SPAWN.yaw);
  }, [resetNonce, onVehiclePosUpdate]);

  useEffect(() => {
    if (isDriving && vehicleRole === 'driver') {
      speedRef.current = 0;
      steeringRef.current = 0;
      brakeOnRef.current = false;
      engineOnRef.current = true;
    } else if (!isDriving && !visitorSync.bikeState.driverId) {
      speedRef.current = 0;
      steeringRef.current = 0;
      brakeOnRef.current = false;
      engineOnRef.current = false;
    }
  }, [isDriving, vehicleRole]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA' || target?.tagName === 'SELECT') return;
      keysRef.current[event.code] = true;
      if (!isDriving || !inputActive) return;

      if (event.code === 'Space') {
        event.preventDefault();
      } else if (event.code === 'KeyE') {
        event.preventDefault();
        const side = vehicleRole === 'passenger' ? 1 : -1;
        const rightX = Math.cos(yawRef.current);
        const rightZ = -Math.sin(yawRef.current);
        if (vehicleRole === 'driver') {
          speedRef.current = 0;
          steeringRef.current = 0;
          brakeOnRef.current = false;
          engineOnRef.current = false;
        }
        onExitVehicle(
          new THREE.Vector3(
            positionRef.current.x + side * rightX * 1.35,
            0,
            positionRef.current.z + side * rightZ * 1.35
          ),
          yawRef.current
        );
        keysRef.current[event.code] = false;
      } else if (event.code === 'KeyL' && vehicleRole === 'driver') {
        event.preventDefault();
        headlightsOnRef.current = !headlightsOnRef.current;
      } else if (event.code === 'KeyR' && vehicleRole === 'driver') {
        event.preventDefault();
        engineOnRef.current = !engineOnRef.current;
      }
    };
    const onKeyUp = (event: KeyboardEvent) => { keysRef.current[event.code] = false; };
    const onBlur = () => { keysRef.current = {}; };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [inputActive, isDriving, onExitVehicle, vehicleRole]);

  useFrame((state, rawDelta) => {
    const dt = Math.min(0.05, Math.max(0.001, rawDelta));
    const localDriverRole = isDriving && vehicleRole === 'driver';
    const localDriver = localDriverRole && inputActive;
    const remoteDriver = Boolean(visitorSync.bikeState.driverId && !localDriverRole);
    if (!localDriverRole) engineOnRef.current = remoteDriver;

    const oldX = positionRef.current.x;
    const oldZ = positionRef.current.z;

    if (localDriver) {
      const keys = keysRef.current;
      const throttle = engineOnRef.current && (keys.KeyW || keys.ArrowUp) ? 1 : 0;
      const braking = Boolean(keys.KeyS || keys.ArrowDown || keys.Space);
      const steer = (keys.KeyA || keys.ArrowLeft ? 1 : 0) - (keys.KeyD || keys.ArrowRight ? 1 : 0);
      brakeOnRef.current = braking && Math.abs(speedRef.current) > 0.2;
      steeringRef.current = THREE.MathUtils.damp(steeringRef.current, steer * 0.38, 9, dt);
      const targetSpeed = braking ? 0 : throttle * MAX_SPEED;
      speedRef.current = THREE.MathUtils.damp(
        speedRef.current,
        targetSpeed,
        braking ? 12 : throttle ? 3.6 : 7.5,
        dt
      );
      const speedFraction = Math.min(1, Math.abs(speedRef.current) / 2);
      const turnRate =
        steeringRef.current *
        (0.9 + Math.min(1, Math.abs(speedRef.current) / MAX_SPEED) * 1.6) *
        speedFraction;
      yawRef.current += turnRate * dt * Math.sign(speedRef.current);

      const nextX = positionRef.current.x - Math.sin(yawRef.current) * speedRef.current * dt;
      const nextZ = positionRef.current.z - Math.cos(yawRef.current) * speedRef.current * dt;
      if (!isBlocked(nextX, nextZ)) positionRef.current.set(nextX, 0, nextZ);
      else speedRef.current *= 0.25;
      visitorSync.sendBikeSync({
        x: positionRef.current.x,
        z: positionRef.current.z,
        yaw: yawRef.current,
        speed: speedRef.current,
        steer: steeringRef.current,
        headlightsOn: headlightsOnRef.current,
      });
    } else if (visitorSync.bikeState.driverId) {
      const target = visitorSync.bikeState;
      headlightsOnRef.current = target.headlightsOn;
      const alpha = 1 - Math.exp(-12 * dt);
      positionRef.current.x = THREE.MathUtils.lerp(positionRef.current.x, target.x, alpha);
      positionRef.current.z = THREE.MathUtils.lerp(positionRef.current.z, target.z, alpha);
      let yawDelta = target.yaw - yawRef.current;
      while (yawDelta > Math.PI) yawDelta -= Math.PI * 2;
      while (yawDelta < -Math.PI) yawDelta += Math.PI * 2;
      yawRef.current += yawDelta * alpha;
      speedRef.current = THREE.MathUtils.lerp(speedRef.current, target.speed, alpha);
      steeringRef.current = THREE.MathUtils.lerp(steeringRef.current, target.steer, alpha);
      brakeOnRef.current = target.speed < speedRef.current - 0.08;
    }

    wheelRotationRef.current -=
      Math.hypot(positionRef.current.x - oldX, positionRef.current.z - oldZ) *
      Math.sign(speedRef.current || 1) / 0.34;
    if (rootRef.current) {
      rootRef.current.position.copy(positionRef.current);
      rootRef.current.rotation.y = yawRef.current;
    }
    onVehiclePosUpdate(positionRef.current.x, positionRef.current.z, yawRef.current);

    if (isDriving && state.clock.elapsedTime - lastTelemetryRef.current > 0.12) {
      lastTelemetryRef.current = state.clock.elapsedTime;
      onTelemetryChange({
        speedKmh: Math.round(Math.abs(speedRef.current) * 3.6),
        gear: engineOnRef.current && speedRef.current > 0.2 ? 'D' : 'P',
        headlightsOn: headlightsOnRef.current,
      });
    }

    if (isDriving && vehicleRole === 'driver') {
      const followCameraPosition = new THREE.Vector3(
        positionRef.current.x + Math.sin(yawRef.current) * 5.8,
        3.1,
        positionRef.current.z + Math.cos(yawRef.current) * 5.8
      );
      camera.position.lerp(followCameraPosition, 1 - Math.exp(-5 * dt));
      camera.lookAt(positionRef.current.x, 1, positionRef.current.z);
    }
  });

  const motion = {
    steering: steeringRef,
    wheelRotation: wheelRotationRef,
    headlightsOn: headlightsOnRef,
    brakeOn: brakeOnRef,
    engineOn: engineOnRef,
  };

  return (
    <group ref={rootRef} position={[SPAWN.x, 0, SPAWN.z]}>
      <PanigaleSuperbikeModel motion={motion} />
    </group>
  );
}
