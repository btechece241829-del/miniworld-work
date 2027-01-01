import { useEffect, useRef, type RefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { CAMPUS_BOUNDS, CAMPUS_STATIC_COLLIDERS } from './campusLayout';
import { PanigaleSuperbikeModel } from './PanigaleSuperbikeModel';
import { stepSuperbikePhysics, SUPERBIKE_WHEEL_RADIUS } from './superbikePhysics';
import { VehicleTelemetry } from '../types/campus';
import { VehicleSeatRole } from '../types/visitor';
import { visitorSync } from '../lib/visitorSync';
import {
  CAMERA_WORLD_COLLIDERS,
  type ThirdPersonCameraRigState,
} from './ThirdPersonCameraController';

interface Props {
  cameraRigRef: React.MutableRefObject<ThirdPersonCameraRigState>;
  isDriving: boolean;
  vehicleRole: VehicleSeatRole;
  inputActive: boolean;
  onExitVehicle: (
    exitPos: THREE.Vector3,
    exitYaw: number,
    bikeWorldTransform?: { x: number; z: number; yaw: number }
  ) => void;
  onVehiclePosUpdate: (x: number, z: number, yaw: number) => void;
  onTelemetryChange: (tel: VehicleTelemetry) => void;
  riderSeatAnchorRef: RefObject<THREE.Group | null>;
  resetNonce?: number;
}

const SPAWN = { x: 12.5, z: 98.5, yaw: 0 };
const BIKE_RADIUS = 1.2;
const CONTROL_CODES = new Set([
  'KeyW', 'ArrowUp', 'KeyS', 'ArrowDown', 'KeyA', 'ArrowLeft', 'KeyD',
  'ArrowRight', 'Space', 'ShiftLeft', 'ShiftRight',
]);

function getWorldTransform(
  object: THREE.Object3D | null,
  fallback: { x: number; z: number; yaw: number }
) {
  if (!object) return fallback;
  object.updateWorldMatrix(true, false);
  const worldPosition = object.getWorldPosition(new THREE.Vector3());
  const worldQuaternion = object.getWorldQuaternion(new THREE.Quaternion());
  const worldYaw = new THREE.Euler().setFromQuaternion(worldQuaternion, 'YXZ').y;
  return { x: worldPosition.x, z: worldPosition.z, yaw: worldYaw };
}

function isInteractiveTarget(target: EventTarget | null) {
  const element = target as HTMLElement | null;
  return Boolean(
    element?.isContentEditable ||
    element?.closest('input, textarea, select, button, a, [role="button"], [role="textbox"], [data-no-game-input]')
  );
}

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
  cameraRigRef,
  isDriving,
  vehicleRole,
  inputActive,
  onExitVehicle,
  onVehiclePosUpdate,
  onTelemetryChange,
  riderSeatAnchorRef,
  resetNonce = 0,
}: Props) {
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
  const parkedWorldTransformRef = useRef<{ x: number; z: number; yaw: number } | null>(null);
  const remoteDriverRef = useRef(false);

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
    keysRef.current = {};
  }, [isDriving, inputActive, vehicleRole]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (isInteractiveTarget(event.target)) return;
      if (event.code === 'KeyE' && isDriving && inputActive && !event.repeat) {
        event.preventDefault();
        if (vehicleRole === 'driver') {
          speedRef.current = 0;
          steeringRef.current = 0;
          brakeOnRef.current = false;
          engineOnRef.current = false;
        }
        keysRef.current = {};
        const bikeTransform = getWorldTransform(rootRef.current, {
          x: positionRef.current.x,
          z: positionRef.current.z,
          yaw: yawRef.current,
        });
        if (vehicleRole === 'driver') parkedWorldTransformRef.current = bikeTransform;
        const side = vehicleRole === 'passenger' ? 1 : -1;
        const rightX = Math.cos(bikeTransform.yaw);
        const rightZ = -Math.sin(bikeTransform.yaw);
        onExitVehicle(
          new THREE.Vector3(
            bikeTransform.x + side * rightX * 1.35,
            0,
            bikeTransform.z + side * rightZ * 1.35
          ),
          bikeTransform.yaw,
          vehicleRole === 'driver' ? bikeTransform : undefined
        );
        return;
      }

      if (!isDriving || !inputActive || vehicleRole !== 'driver') return;
      if (CONTROL_CODES.has(event.code)) {
        keysRef.current[event.code] = true;
        event.preventDefault();
      }
      if (event.repeat) return;

      if (event.code === 'KeyL') {
        event.preventDefault();
        headlightsOnRef.current = !headlightsOnRef.current;
      } else if (event.code === 'KeyR') {
        event.preventDefault();
        engineOnRef.current = !engineOnRef.current;
      }
    };
    const onKeyUp = (event: KeyboardEvent) => {
      keysRef.current[event.code] = false;
    };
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
    if (remoteDriver || localDriverRole) parkedWorldTransformRef.current = null;
    if (!remoteDriver && !localDriverRole && parkedWorldTransformRef.current) {
      const parked = parkedWorldTransformRef.current;
      positionRef.current.set(parked.x, 0, parked.z);
      yawRef.current = parked.yaw;
      parkedWorldTransformRef.current = null;
    }
    if (!remoteDriver && remoteDriverRef.current) {
      const parked = parkedWorldTransformRef.current ?? {
        x: visitorSync.bikeState.x,
        z: visitorSync.bikeState.z,
        yaw: visitorSync.bikeState.yaw,
      };
      positionRef.current.set(parked.x, 0, parked.z);
      yawRef.current = parked.yaw;
      speedRef.current = 0;
      steeringRef.current = 0;
      brakeOnRef.current = false;
      parkedWorldTransformRef.current = null;
    }
    remoteDriverRef.current = remoteDriver;
    if (!localDriverRole) engineOnRef.current = remoteDriver;

    const oldX = positionRef.current.x;
    const oldZ = positionRef.current.z;

    if (localDriverRole) {
      const keys = localDriver ? keysRef.current : {};
      const next = stepSuperbikePhysics(
        {
          x: positionRef.current.x,
          z: positionRef.current.z,
          yaw: yawRef.current,
          speed: speedRef.current,
          steering: steeringRef.current,
          wheelRotation: wheelRotationRef.current,
          brakeOn: brakeOnRef.current,
        },
        {
          accelerate: Boolean(keys.KeyW || keys.ArrowUp),
          reverse: Boolean(keys.KeyS || keys.ArrowDown),
          steer: Number(Boolean(keys.KeyA || keys.ArrowLeft)) - Number(Boolean(keys.KeyD || keys.ArrowRight)),
          emergencyBrake: Boolean(keys.Space),
          boost: Boolean(keys.ShiftLeft || keys.ShiftRight),
          engineOn: engineOnRef.current,
        },
        dt,
        isBlocked
      );
      positionRef.current.set(next.x, 0, next.z);
      yawRef.current = next.yaw;
      speedRef.current = next.speed;
      steeringRef.current = next.steering;
      wheelRotationRef.current = next.wheelRotation;
      brakeOnRef.current = next.brakeOn;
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
      brakeOnRef.current =
        Math.abs(target.speed) < Math.abs(speedRef.current) - 0.08 ||
        target.speed * speedRef.current < -0.08;
    } else {
      speedRef.current = THREE.MathUtils.damp(speedRef.current, 0, 7.5, dt);
      steeringRef.current = THREE.MathUtils.damp(steeringRef.current, 0, 8, dt);
      brakeOnRef.current = false;
    }

    if (remoteDriver) {
      wheelRotationRef.current +=
        Math.hypot(positionRef.current.x - oldX, positionRef.current.z - oldZ) *
        Math.sign(speedRef.current || 1) /
        SUPERBIKE_WHEEL_RADIUS;
    }
    if (rootRef.current) {
      rootRef.current.position.copy(positionRef.current);
      rootRef.current.rotation.y = yawRef.current;
      rootRef.current.updateMatrixWorld(true);
    }
    onVehiclePosUpdate(positionRef.current.x, positionRef.current.z, yawRef.current);

    if (isDriving && state.clock.elapsedTime - lastTelemetryRef.current > 0.12) {
      lastTelemetryRef.current = state.clock.elapsedTime;
      onTelemetryChange({
        speedKmh: Math.round(Math.abs(speedRef.current) * 3.6),
        gear: speedRef.current < -0.2 ? 'R' : engineOnRef.current && speedRef.current > 0.2 ? 'D' : 'P',
        headlightsOn: headlightsOnRef.current,
      });
    }

    if (isDriving && vehicleRole !== 'none') {
      const speedRatio = Math.min(1, Math.abs(speedRef.current) / 22);
      const rig = cameraRigRef.current;
      const pitch = THREE.MathUtils.clamp(rig.pitch, -0.3, 0.8);
      const distance = rig.zoom.motorcycle + speedRatio * 0.65;
      const horizontalDistance = Math.cos(pitch) * distance;
      rig.mode = 'motorcycle';
      rig.followYaw = yawRef.current;
      const cameraYaw = rig.followYaw + rig.orbitYawOffset;
      rig.pivot.set(positionRef.current.x, 1.42, positionRef.current.z);
      rig.desiredPosition.set(
        positionRef.current.x + Math.sin(cameraYaw) * horizontalDistance,
        1.42 + Math.sin(pitch) * distance,
        positionRef.current.z + Math.cos(cameraYaw) * horizontalDistance
      );
      rig.lookTarget.set(positionRef.current.x, 1.3, positionRef.current.z);
      rig.colliders = CAMERA_WORLD_COLLIDERS;
      rig.fixedPose = false;
      rig.fov = 52 + speedRatio * 3;
      rig.ready = true;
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
      <group
        ref={riderSeatAnchorRef}
        name="riderSeatAnchor"
        position={[0, 0.87, vehicleRole === 'passenger' ? 0.48 : 0.22]}
      />
    </group>
  );
}
