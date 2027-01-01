import { useEffect, useRef, type MutableRefObject } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import {
  BROADLEAF_TREES,
  CAMPUS_STATIC_COLLIDERS,
  CAMPUS_SPAWN_POS,
  CAMPUS_SPAWN_YAW,
  CYPRESS_TREES,
  VEHICLE_EXTRA_COLLIDERS,
} from './campusLayout';
import { getGroundHeight, resolveCameraArmFraction, type ColliderBox } from './floorplan';
import { WHEEL_COLLIDERS } from './ferrisWheelLayout';

export type ThirdPersonCameraMode = 'walking' | 'motorcycle' | 'car' | 'wheel';

export interface ThirdPersonCameraRigState {
  mode: ThirdPersonCameraMode;
  ready: boolean;
  fixedPose: boolean;
  followYaw: number;
  orbitYawOffset: number;
  yaw: number;
  pitch: number;
  zoom: Record<ThirdPersonCameraMode, number>;
  pivot: THREE.Vector3;
  desiredPosition: THREE.Vector3;
  lookTarget: THREE.Vector3;
  fov: number;
  colliders: ColliderBox[];
  lastManualLookTime: number;
}

const TREE_TRUNK_COLLIDERS: ColliderBox[] = [
  ...BROADLEAF_TREES.map((tree) => ({
    minX: tree.x - 0.35 * tree.scale,
    maxX: tree.x + 0.35 * tree.scale,
    minZ: tree.z - 0.35 * tree.scale,
    maxZ: tree.z + 0.35 * tree.scale,
    maxY: 7 * tree.scale,
  })),
  ...CYPRESS_TREES.map((tree) => ({
    minX: tree.x - 0.2 * tree.scale,
    maxX: tree.x + 0.2 * tree.scale,
    minZ: tree.z - 0.2 * tree.scale,
    maxZ: tree.z + 0.2 * tree.scale,
    maxY: 6.8 * tree.scale,
  })),
];

export const CAMERA_WORLD_COLLIDERS: ColliderBox[] = [
  ...CAMPUS_STATIC_COLLIDERS.filter((box) => !WHEEL_COLLIDERS.includes(box)),
  ...VEHICLE_EXTRA_COLLIDERS,
  ...TREE_TRUNK_COLLIDERS,
];

export function createThirdPersonCameraRigState(): ThirdPersonCameraRigState {
  const initialYaw = CAMPUS_SPAWN_YAW;
  return {
    mode: 'walking',
    ready: false,
    fixedPose: false,
    followYaw: initialYaw,
    orbitYawOffset: 0,
    yaw: initialYaw,
    pitch: 0.18,
    zoom: {
      walking: 5,
      motorcycle: 7,
      car: 7.2,
      wheel: 7.5,
    },
    pivot: new THREE.Vector3(CAMPUS_SPAWN_POS[0], 1.48, CAMPUS_SPAWN_POS[2]),
    desiredPosition: new THREE.Vector3(
      CAMPUS_SPAWN_POS[0] + Math.sin(initialYaw) * 5,
      2.35,
      CAMPUS_SPAWN_POS[2] + Math.cos(initialYaw) * 5
    ),
    lookTarget: new THREE.Vector3(CAMPUS_SPAWN_POS[0], 1.5, CAMPUS_SPAWN_POS[2]),
    fov: 50,
    colliders: CAMERA_WORLD_COLLIDERS,
    lastManualLookTime: -10,
  };
}

function wrapAngle(angle: number) {
  return Math.atan2(Math.sin(angle), Math.cos(angle));
}

function isInteractiveTarget(target: EventTarget | null) {
  const element = target as HTMLElement | null;
  return Boolean(
    element?.isContentEditable ||
    element?.closest('input, textarea, select, button, a, [role="button"], [role="textbox"], [data-no-game-input]')
  );
}

export function ThirdPersonCameraController({
  cameraRigRef,
  enabled,
  pointerLockEnabled,
}: {
  cameraRigRef: MutableRefObject<ThirdPersonCameraRigState>;
  enabled: boolean;
  pointerLockEnabled: boolean;
}) {
  const { camera, gl } = useThree();
  const enabledRef = useRef(enabled);
  const pointerLockEnabledRef = useRef(pointerLockEnabled);
  const draggingRef = useRef(false);
  const lastPointerRef = useRef({ x: 0, y: 0 });
  const lastTapAtRef = useRef(0);
  const activeModeRef = useRef<ThirdPersonCameraMode | null>(null);
  const transitionTimerRef = useRef(0);
  const initializedRef = useRef(false);
  const collisionFractionRef = useRef(1);
  const currentYawRef = useRef(cameraRigRef.current.yaw);
  const currentLookTargetRef = useRef(new THREE.Vector3());
  const desiredPositionRef = useRef(new THREE.Vector3());
  const safePositionRef = useRef(new THREE.Vector3());

  enabledRef.current = enabled;
  pointerLockEnabledRef.current = pointerLockEnabled;

  useEffect(() => {
    const dom = gl.domElement;
    let cursorBeforeDrag = '';

    const requestPointerLock = () => {
      if (!enabledRef.current || !pointerLockEnabledRef.current) return;
      if (document.pointerLockElement === dom) return;
      try {
        const request = dom.requestPointerLock();
        if (request && typeof request.catch === 'function') {
          void request.catch((error: unknown) => {
            console.warn('Pointer lock was not granted; drag-to-look remains available.', error);
          });
        }
      } catch (error) {
        console.warn('Pointer lock request failed; drag-to-look remains available.', error);
      }
    };

    const onPointerDown = (event: PointerEvent) => {
      if (!enabledRef.current || event.button !== 0 || event.target !== dom || isInteractiveTarget(event.target)) return;
      const now = performance.now();
      if (event.detail >= 2 || now - lastTapAtRef.current < 320) requestPointerLock();
      lastTapAtRef.current = now;
      draggingRef.current = true;
      lastPointerRef.current = { x: event.clientX, y: event.clientY };
      cursorBeforeDrag = dom.style.cursor;
      dom.style.cursor = 'grabbing';
    };

    const onPointerMove = (event: PointerEvent) => {
      if (!enabledRef.current || isInteractiveTarget(event.target)) return;
      const locked = document.pointerLockElement === dom;
      if (!locked && !draggingRef.current) return;
      const dx = locked ? event.movementX : event.clientX - lastPointerRef.current.x;
      const dy = locked ? event.movementY : event.clientY - lastPointerRef.current.y;
      lastPointerRef.current = { x: event.clientX, y: event.clientY };
      const rig = cameraRigRef.current;
      rig.orbitYawOffset = wrapAngle(rig.orbitYawOffset - dx * (locked ? 0.0028 : 0.0042));
      rig.pitch = THREE.MathUtils.clamp(rig.pitch + dy * 0.0032, -0.62, 0.82);
      rig.lastManualLookTime = performance.now() * 0.001;
    };

    const onPointerUp = () => {
      draggingRef.current = false;
      dom.style.cursor = cursorBeforeDrag || 'grab';
    };

    const onWheel = (event: WheelEvent) => {
      if (!enabledRef.current || event.target !== dom) return;
      event.preventDefault();
      const rig = cameraRigRef.current;
      const limits: Record<ThirdPersonCameraMode, [number, number]> = {
        walking: [2.5, 9],
        motorcycle: [4.5, 12],
        car: [4.5, 12],
        wheel: [4, 14],
      };
      const [minDistance, maxDistance] = limits[rig.mode];
      rig.zoom[rig.mode] = THREE.MathUtils.clamp(
        rig.zoom[rig.mode] + event.deltaY * 0.004,
        minDistance,
        maxDistance
      );
    };

    const onBlur = () => {
      draggingRef.current = false;
      dom.style.cursor = cursorBeforeDrag || 'grab';
    };

    const onPointerLockChange = () => {
      if (document.pointerLockElement !== dom) onPointerUp();
    };

    dom.style.cursor = 'grab';
    dom.addEventListener('pointerdown', onPointerDown);
    dom.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('blur', onBlur);
    document.addEventListener('pointerlockchange', onPointerLockChange);

    return () => {
      dom.removeEventListener('pointerdown', onPointerDown);
      dom.removeEventListener('wheel', onWheel);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('blur', onBlur);
      document.removeEventListener('pointerlockchange', onPointerLockChange);
      if (document.pointerLockElement === dom) document.exitPointerLock();
      dom.style.cursor = '';
    };
  }, [cameraRigRef, gl]);

  useEffect(() => {
    if (!pointerLockEnabled && document.pointerLockElement === gl.domElement) {
      document.exitPointerLock();
    }
  }, [gl, pointerLockEnabled]);

  useFrame((_, rawDelta) => {
    const dt = Math.min(0.05, Math.max(0.001, rawDelta));
    const rig = cameraRigRef.current;
    if (!rig.ready) return;

    const modeChanged = activeModeRef.current !== rig.mode;
    if (modeChanged) {
      if (activeModeRef.current !== null) {
        rig.orbitYawOffset = wrapAngle(currentYawRef.current - rig.followYaw);
        transitionTimerRef.current = 0.45;
      }
      activeModeRef.current = rig.mode;
    }
    transitionTimerRef.current = Math.max(0, transitionTimerRef.current - dt);

    const targetYaw = wrapAngle(rig.followYaw + rig.orbitYawOffset);
    currentYawRef.current = wrapAngle(
      currentYawRef.current + wrapAngle(targetYaw - currentYawRef.current) * (1 - Math.exp(-12 * dt))
    );
    rig.yaw = currentYawRef.current;

    desiredPositionRef.current.copy(rig.desiredPosition);
    if (!rig.fixedPose) {
      const safeFraction = resolveCameraArmFraction(
        rig.pivot,
        desiredPositionRef.current,
        0.34,
        rig.colliders
      );
      const collisionLambda = safeFraction < collisionFractionRef.current ? 24 : 6;
      collisionFractionRef.current = THREE.MathUtils.damp(
        collisionFractionRef.current,
        safeFraction,
        collisionLambda,
        dt
      );
      safePositionRef.current.lerpVectors(rig.pivot, desiredPositionRef.current, collisionFractionRef.current);
      safePositionRef.current.y = Math.max(
        safePositionRef.current.y,
        getGroundHeight(safePositionRef.current.x, safePositionRef.current.z) + 0.42
      );
    } else {
      safePositionRef.current.copy(desiredPositionRef.current);
    }

    if (!initializedRef.current || camera.position.distanceToSquared(safePositionRef.current) > 900) {
      camera.position.copy(safePositionRef.current);
      currentLookTargetRef.current.copy(rig.lookTarget);
      initializedRef.current = true;
    } else {
      const modeLambda = transitionTimerRef.current > 0 ? 6 : 12;
      camera.position.x = THREE.MathUtils.damp(camera.position.x, safePositionRef.current.x, modeLambda, dt);
      camera.position.y = THREE.MathUtils.damp(camera.position.y, safePositionRef.current.y, modeLambda, dt);
      camera.position.z = THREE.MathUtils.damp(camera.position.z, safePositionRef.current.z, modeLambda, dt);
      currentLookTargetRef.current.x = THREE.MathUtils.damp(
        currentLookTargetRef.current.x,
        rig.lookTarget.x,
        modeLambda + 3,
        dt
      );
      currentLookTargetRef.current.y = THREE.MathUtils.damp(
        currentLookTargetRef.current.y,
        rig.lookTarget.y,
        modeLambda + 3,
        dt
      );
      currentLookTargetRef.current.z = THREE.MathUtils.damp(
        currentLookTargetRef.current.z,
        rig.lookTarget.z,
        modeLambda + 3,
        dt
      );
    }

    camera.lookAt(currentLookTargetRef.current);
    const perspectiveCamera = camera as THREE.PerspectiveCamera;
    if (perspectiveCamera.isPerspectiveCamera) {
      const targetFov = THREE.MathUtils.clamp(rig.fov, 42, 64);
      if (Math.abs(perspectiveCamera.fov - targetFov) > 0.02) {
        perspectiveCamera.fov = THREE.MathUtils.damp(perspectiveCamera.fov, targetFov, 6, dt);
        perspectiveCamera.updateProjectionMatrix();
      }
    }
  });

  return null;
}
