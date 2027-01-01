import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { LuckyAnimState } from '../types/visitor';
import { visitorSync } from '../lib/visitorSync';
import { spatialAudio } from '../lib/spatialAudio';
import {
  CAMPUS_STATIC_COLLIDERS,
  POND_SWIM_ZONES,
  SECURITY_GATE_COLLIDER,
  type PondSwimZone,
} from './campusLayout';
import {
  FESTIVAL_DANCE_FLOOR,
  FESTIVAL_STAGE,
  getGroundHeight,
  resolveCharacterCollisions,
  type ColliderBox,
  type SeatSpot,
} from './floorplan';
import {
  animateLuckyRig,
  createLuckyAnimVars,
  LuckyPuppyMesh,
  type LuckyRigRefs,
} from './LuckyPuppyMesh';
import { triggerButterflyFlutter, wildlifeRegistry } from './wildlifeRegistry';

const LUCKY_RADIUS = 0.27;
const FOLLOW_DIST_TARGET = 1.42;
const STOP_DIST = 1.55;
const RUN_DIST = 3.2;
const SPRINT_DIST = 6.5;
const TELEPORT_SAFETY_DIST = 40;

function wrapAngleDiff(target: number, current: number): number {
  let d = target - current;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

type PoolPlayPhase =
  | 'FRONT_PLAY_BOW'
  | 'CHASE_BUTTERFLY'
  | 'POUNCE_BUTTERFLY'
  | 'GO_TO_POOL'
  | 'WATCH_POOL'
  | 'CHECK_OWNER';

function findNearestPondForSeat(seat: SeatSpot | null): PondSwimZone | null {
  if (!seat || seat.kind !== 'bench' || seat.roomId !== 'campus-garden') return null;
  const fwdX = -Math.sin(seat.facingYaw);
  const fwdZ = -Math.cos(seat.facingYaw);
  let best: PondSwimZone | null = null;
  let bestDist = 10.5;
  for (let i = 0; i < POND_SWIM_ZONES.length; i++) {
    const pond = POND_SWIM_ZONES[i];
    const dx = pond.centerX - seat.seatPos[0];
    const dz = pond.centerZ - seat.seatPos[2];
    const d = Math.hypot(dx, dz);
    if (d >= bestDist) continue;
    // Must be roughly in front of or beside the bench (never a plaza pool far behind the seat)
    const dot = (dx * fwdX + dz * fwdZ) / Math.max(0.01, d);
    if (dot > -0.15) {
      bestDist = d;
      best = pond;
    }
  }
  return best;
}

const _probeVec = new THREE.Vector3();

function isClearSpot(x: number, z: number, colliders: ColliderBox[], radius: number): number {
  _probeVec.set(x, 0, z);
  resolveCharacterCollisions(_probeVec, radius, colliders);
  return Math.hypot(_probeVec.x - x, _probeVec.z - z);
}

/**
 * Finds a wide, collider-free foreground play center right in front of the bench
 * (never inside a bench, pool coping, or granite rockery).
 */
function computeBenchPlayStage(
  seat: SeatSpot,
  pond: PondSwimZone,
  colliders: ColliderBox[],
  radius: number
): { x: number; z: number } {
  const sFwdX = -Math.sin(seat.facingYaw);
  const sFwdZ = -Math.cos(seat.facingYaw);
  const sRightX = Math.cos(seat.facingYaw);
  const sRightZ = -Math.sin(seat.facingYaw);

  const candidates: [number, number][] = [
    [1.15, 0.2],
    [0.95, -0.35],
    [1.25, 0.75],
    [1.25, -0.85],
    [1.45, -1.45],
    [1.45, 1.45],
    [0.55, -1.6],
    [0.55, 1.6],
    [0.2, 0.0],
  ];

  let bestX = seat.standExitPos[0];
  let bestZ = seat.standExitPos[2];
  let bestScore = -Infinity;

  for (let i = 0; i < candidates.length; i++) {
    const [fDist, rDist] = candidates[i];
    const cx = seat.standExitPos[0] + sFwdX * fDist + sRightX * rDist;
    const cz = seat.standExitPos[2] + sFwdZ * fDist + sRightZ * rDist;
    const pushErr = isClearSpot(cx, cz, colliders, radius + 0.14);
    const toPond = Math.hypot(cx - pond.centerX, cz - pond.centerZ);
    const score = (pushErr < 0.03 ? 10 : -pushErr * 14) - i * 0.12 - toPond * 0.05;
    if (score > bestScore) {
      bestScore = score;
      bestX = _probeVec.x;
      bestZ = _probeVec.z;
    }
    if (pushErr < 0.02 && i <= 1) break;
  }

  return { x: bestX, z: bestZ };
}

function computePoolWatchPoint(
  pond: PondSwimZone,
  fromX: number,
  fromZ: number,
  colliders: ColliderBox[],
  radius: number
): { x: number; z: number } {
  const out = new THREE.Vector3();
  if (pond.shape === 'circle') {
    const dx = fromX - pond.centerX;
    const dz = fromZ - pond.centerZ;
    const len = Math.max(0.01, Math.hypot(dx, dz));
    // Outer stone coping radius is ~2.45m; stand ~0.45m outside coping
    const r = pond.maxRadius + 1.06;
    out.set(pond.centerX + (dx / len) * r, 0, pond.centerZ + (dz / len) * r);
  } else {
    // Stand neatly outside the stone coping rim on the bench-facing side
    const outerHalfW = pond.halfW + 0.66;
    const outerHalfD = pond.halfD + 0.66;
    const relX = fromX - pond.centerX;
    const relZ = fromZ - pond.centerZ;
    const ax = Math.abs(relX) / Math.max(0.5, outerHalfW);
    const az = Math.abs(relZ) / Math.max(0.5, outerHalfD);
    if (ax >= az) {
      const signX = relX >= 0 ? 1 : -1;
      out.set(
        pond.centerX + signX * (outerHalfW + 0.45),
        0,
        pond.centerZ + THREE.MathUtils.clamp(relZ, -outerHalfD * 0.6, outerHalfD * 0.6)
      );
    } else {
      const signZ = relZ >= 0 ? 1 : -1;
      out.set(
        pond.centerX + THREE.MathUtils.clamp(relX, -outerHalfW * 0.6, outerHalfW * 0.6),
        0,
        pond.centerZ + signZ * (outerHalfD + 0.45)
      );
    }
  }
  resolveCharacterCollisions(out, radius + 0.08, colliders);
  return { x: out.x, z: out.z };
}

interface LuckyCompanionProps {
  enabled: boolean;
  playerPosRef: React.MutableRefObject<{ x: number; z: number; yaw: number }>;
  vehiclePosRef: React.MutableRefObject<{ x: number; z: number; yaw: number }>;
  isDriving: boolean;
  isDancing?: boolean;
  djIsPlaying?: boolean;
  gateOpen: boolean;
  seatedSeat: SeatSpot | null;
  command: 'follow' | 'sit';
  comeNonce: number;
  petNonce: number;
  showNameplate?: boolean;
  onFeedback?: (msg: string) => void;
}

/**
 * Local visitor's loyal puppy companion — Lucky.
 * Handles autonomous following (~1–2m), steering around walls/furniture/ponds,
 * bench sitting, playful greetings, occasional sniff/sleep/soft bark, petting,
 * beat-synced dancing with the visitor or at the DJ Festival venue,
 * and throttled 10Hz multiplayer sync so every visitor sees the exact right Lucky.
 */
export function LuckyCompanion({
  enabled,
  playerPosRef,
  vehiclePosRef,
  isDriving,
  isDancing = false,
  djIsPlaying = false,
  gateOpen,
  seatedSeat,
  command,
  comeNonce,
  petNonce,
  showNameplate = true,
  onFeedback,
}: LuckyCompanionProps) {
  const rootRef = useRef<THREE.Group>(null);
  const bodyRef = useRef<THREE.Group>(null);
  const chestRef = useRef<THREE.Group>(null);
  const neckRef = useRef<THREE.Group>(null);
  const headRef = useRef<THREE.Group>(null);
  const leftEarRef = useRef<THREE.Group>(null);
  const rightEarRef = useRef<THREE.Group>(null);
  const leftLidRef = useRef<THREE.Mesh>(null);
  const rightLidRef = useRef<THREE.Mesh>(null);
  const tongueRef = useRef<THREE.Mesh>(null);
  const tailRef = useRef<THREE.Group>(null);
  const tailTipRef = useRef<THREE.Group>(null);
  const flLegRef = useRef<THREE.Group>(null);
  const frLegRef = useRef<THREE.Group>(null);
  const blLegRef = useRef<THREE.Group>(null);
  const brLegRef = useRef<THREE.Group>(null);
  const heartsRef = useRef<THREE.Group>(null);

  const rig = useMemo<LuckyRigRefs>(
    () => ({
      rootRef,
      bodyRef,
      chestRef,
      neckRef,
      headRef,
      leftEarRef,
      rightEarRef,
      leftLidRef,
      rightLidRef,
      tongueRef,
      tailRef,
      tailTipRef,
      flLegRef,
      frLegRef,
      blLegRef,
      brLegRef,
      heartsRef,
    }),
    []
  );

  // Mutable simulation state (zero React renders per frame)
  const initialLucky = visitorSync.sharedLucky;
  const posRef = useRef(
    new THREE.Vector3(
      initialLucky?.x ?? playerPosRef.current.x + 1.35,
      initialLucky?.y ?? getGroundHeight(playerPosRef.current.x + 1.35, playerPosRef.current.z + 0.5),
      initialLucky?.z ?? playerPosRef.current.z + 0.5
    )
  );
  const testPosRef = useRef(new THREE.Vector3());
  const yawRef = useRef(initialLucky?.yaw ?? playerPosRef.current.yaw);
  const speedRef = useRef(0);
  const animStateRef = useRef<LuckyAnimState>('idle');
  const varsRef = useRef(createLuckyAnimVars());
  const idleTimeRef = useRef(0);
  const ownerIdleTimeRef = useRef(0);
  const prevOwnerRef = useRef({ x: playerPosRef.current.x, z: playerPosRef.current.z });
  const ownerFarAwayRef = useRef(false);
  const behaviorTimerRef = useRef(0);
  const nextFlavorTimerRef = useRef(7 + Math.random() * 5);
  const nextBarkTimerRef = useRef(26 + Math.random() * 18);
  const localPetNonceRef = useRef(0);
  const localBarkNonceRef = useRef(0);
  const jumpTimerRef = useRef(0);
  const wasDrivingRef = useRef(false);
  const lastComeNonceRef = useRef(0);
  const lastPetNonceRef = useRef(0);
  const lastCommandRef = useRef(command);
  const wasDancingRef = useRef(isDancing);

  // Poolside butterfly chase & koi-watching state when seated at a reflecting pool
  const activePoolRef = useRef<PondSwimZone | null>(null);
  const poolPhaseRef = useRef<PoolPlayPhase>('FRONT_PLAY_BOW');
  const poolPhaseTimerRef = useRef(0);
  const chasedButterflyIdRef = useRef<number>(-1);
  const butterflyRoundCountRef = useRef(0);
  const butterflyCatchCooldownRef = useRef(0);
  const poolReactCooldownRef = useRef(0);
  const steerBiasRef = useRef<1 | -1>(1);
  const steerBiasTimerRef = useRef(0);
  const stuckSampleRef = useRef({ x: playerPosRef.current.x, z: playerPosRef.current.z, timer: 0 });
  const leapOffsetRef = useRef(0);

  const colliders = useMemo(
    () => (gateOpen ? CAMPUS_STATIC_COLLIDERS : [...CAMPUS_STATIC_COLLIDERS, SECURITY_GATE_COLLIDER]),
    [gateOpen]
  );

  const nearbyPool = useMemo(() => findNearestPondForSeat(seatedSeat), [seatedSeat]);
  const poolPlayStage = useMemo(
    () =>
      seatedSeat && nearbyPool
        ? computeBenchPlayStage(seatedSeat, nearbyPool, colliders, LUCKY_RADIUS)
        : null,
    [seatedSeat, nearbyPool, colliders]
  );

  useEffect(() => {
    activePoolRef.current = nearbyPool;
    if (nearbyPool && seatedSeat && poolPlayStage && !isDriving) {
      wildlifeRegistry.poolPlayRequest.active = true;
      wildlifeRegistry.poolPlayRequest.poolId = nearbyPool.id;
      wildlifeRegistry.poolPlayRequest.centerX = nearbyPool.centerX;
      wildlifeRegistry.poolPlayRequest.centerZ = nearbyPool.centerZ;
      wildlifeRegistry.poolPlayRequest.playX = poolPlayStage.x;
      wildlifeRegistry.poolPlayRequest.playZ = poolPlayStage.z;

      // If Lucky was sitting on top of the bench or inside the bench collider, step cleanly out in front first
      const pos = posRef.current;
      const distBench = Math.hypot(pos.x - seatedSeat.seatPos[0], pos.z - seatedSeat.seatPos[2]);
      if (pos.y > 0.2 || distBench < 0.95) {
        pos.set(
          seatedSeat.standExitPos[0],
          getGroundHeight(seatedSeat.standExitPos[0], seatedSeat.standExitPos[2]),
          seatedSeat.standExitPos[2]
        );
        resolveCharacterCollisions(pos, LUCKY_RADIUS, colliders);
      }

      poolPhaseRef.current = 'FRONT_PLAY_BOW';
      poolPhaseTimerRef.current = 1.9;
      chasedButterflyIdRef.current = -1;
      butterflyRoundCountRef.current = 0;
      stuckSampleRef.current.x = pos.x;
      stuckSampleRef.current.z = pos.z;
      stuckSampleRef.current.timer = 0;
      idleTimeRef.current = 0;
      ownerIdleTimeRef.current = 0;
      if (command !== 'sit') {
        spatialAudio.playPuppyHappyChirp();
        onFeedback?.('Lucky ran ahead to chase butterflies & watch the pool!');
      }
    } else {
      wildlifeRegistry.poolPlayRequest.active = false;
    }
    return () => {
      wildlifeRegistry.poolPlayRequest.active = false;
    };
  }, [nearbyPool, seatedSeat, poolPlayStage, isDriving, colliders]);

  // Brief joyful feedback when Lucky joins the visitor's dance
  useEffect(() => {
    if (isDancing && !wasDancingRef.current && command !== 'sit' && !isDriving) {
      idleTimeRef.current = 0;
      ownerIdleTimeRef.current = 0;
      spatialAudio.playPuppyHappyChirp();
      onFeedback?.('Lucky is dancing with you!');
    }
    wasDancingRef.current = isDancing;
  }, [isDancing, command, isDriving, onFeedback]);

  // Shared colliders declared above before poolPlayStage

  const triggerPet = (playFeedback = true) => {
    localPetNonceRef.current += 1;
    varsRef.current.happyTimer = 2.4;
    idleTimeRef.current = 0;
    ownerIdleTimeRef.current = 0;
    spatialAudio.playPuppyHappyChirp();
    visitorSync.sendLuckyAction('pet');
    visitorSync.sendLuckyUpdate(
      {
        x: posRef.current.x,
        y: posRef.current.y,
        z: posRef.current.z,
        yaw: yawRef.current,
        speed: 0,
        animState: 'pet',
        mode: command,
        petNonce: localPetNonceRef.current,
        barkNonce: localBarkNonceRef.current,
      },
      true
    );
    if (playFeedback) {
      onFeedback?.('Good boy, Lucky!');
    }
  };

  // Trigger COME LUCKY greeting jump + happy chirp
  useEffect(() => {
    if (comeNonce === lastComeNonceRef.current) return;
    lastComeNonceRef.current = comeNonce;
    idleTimeRef.current = 0;
    ownerIdleTimeRef.current = 0;
    jumpTimerRef.current = 0.72;
    varsRef.current.happyTimer = 1.6;
    if (activePoolRef.current) {
      poolPhaseRef.current = 'FRONT_PLAY_BOW';
      poolPhaseTimerRef.current = 2.4;
    }
    spatialAudio.playPuppyBark(0);
    localBarkNonceRef.current += 1;
    visitorSync.sendLuckyAction('bark');
    visitorSync.sendLuckyAction('jump');
    visitorSync.sendLuckyUpdate(
      {
        x: posRef.current.x,
        y: posRef.current.y,
        z: posRef.current.z,
        yaw: yawRef.current,
        speed: speedRef.current,
        animState: 'jump',
        mode: 'follow',
        petNonce: localPetNonceRef.current,
        barkNonce: localBarkNonceRef.current,
      },
      true
    );
  }, [comeNonce]);

  // Trigger Pet command from HUD button
  useEffect(() => {
    if (petNonce === lastPetNonceRef.current) return;
    lastPetNonceRef.current = petNonce;
    triggerPet(false);
  }, [petNonce]);

  // Force immediate sync when switching follow/sit mode
  useEffect(() => {
    if (command === lastCommandRef.current) return;
    lastCommandRef.current = command;
    idleTimeRef.current = 0;
    behaviorTimerRef.current = 0;
    visitorSync.sendLuckyUpdate(
      {
        x: posRef.current.x,
        y: posRef.current.y,
        z: posRef.current.z,
        yaw: yawRef.current,
        speed: speedRef.current,
        animState: command === 'sit' ? 'sit' : 'idle',
        mode: command,
        petNonce: localPetNonceRef.current,
        barkNonce: localBarkNonceRef.current,
      },
      true
    );
  }, [command]);

  useFrame((state, rawDt) => {
    const dt = Math.min(0.05, Math.max(0.001, rawDt));
    const t = state.clock.elapsedTime;
    const pos = posRef.current;

    const owner = isDriving ? vehiclePosRef.current : playerPosRef.current;
    const ownerMoved = Math.hypot(owner.x - prevOwnerRef.current.x, owner.z - prevOwnerRef.current.z);
    prevOwnerRef.current.x = owner.x;
    prevOwnerRef.current.z = owner.z;
    if (ownerMoved > 0.015) {
      ownerIdleTimeRef.current = 0;
    } else if (enabled) {
      ownerIdleTimeRef.current += dt;
    }

    // Joyful greeting jump after exiting the car
    if (wasDrivingRef.current && !isDriving) {
      jumpTimerRef.current = 0.85;
      varsRef.current.happyTimer = 2.0;
      spatialAudio.playPuppyHappyChirp();
      visitorSync.sendLuckyAction('jump');
    }
    wasDrivingRef.current = isDriving;

    // Right vector in world XZ for owner (forward is (-sin(yaw), -cos(yaw)))
    const rightX = Math.cos(owner.yaw);
    const rightZ = -Math.sin(owner.yaw);
    const fwdX = -Math.sin(owner.yaw);
    const fwdZ = -Math.cos(owner.yaw);

    // Choose Lucky's target position
    let targetX = owner.x + rightX * (isDriving ? 2.15 : 1.05) - fwdX * (isDriving ? 0.6 : 0.92);
    let targetZ = owner.z + rightZ * (isDriving ? 2.15 : 1.05) - fwdZ * (isDriving ? 0.6 : 0.92);
    let targetY = getGroundHeight(targetX, targetZ);
    let onBench = false;

    if (seatedSeat && !isDriving) {
      const sRightX = Math.cos(seatedSeat.facingYaw);
      const sRightZ = -Math.sin(seatedSeat.facingYaw);
      if (seatedSeat.kind === 'bench') {
        targetX = seatedSeat.seatPos[0] + sRightX * 0.66;
        targetZ = seatedSeat.seatPos[2] + sRightZ * 0.66;
        targetY = seatedSeat.seatPos[1];
        onBench = true;
      } else {
        targetX = seatedSeat.standExitPos[0] + sRightX * 0.72;
        targetZ = seatedSeat.standExitPos[2] + sRightZ * 0.72;
        targetY = getGroundHeight(targetX, targetZ);
      }
    }

    const dxToOwner = owner.x - pos.x;
    const dzToOwner = owner.z - pos.z;
    const distToOwner = Math.hypot(dxToOwner, dzToOwner);

    // Safety reposition only for huge teleports (e.g. instant room jump buttons)
    if (distToOwner > TELEPORT_SAFETY_DIST) {
      pos.set(targetX, getGroundHeight(targetX, targetZ), targetZ);
      if (!onBench) resolveCharacterCollisions(pos, LUCKY_RADIUS, colliders);
      yawRef.current = owner.yaw;
      speedRef.current = 0;
    }

    // Detect when visitor walked far and Lucky is catching back up to greet
    if (distToOwner > 6.5) ownerFarAwayRef.current = true;

    const dxTarget = targetX - pos.x;
    const dzTarget = targetZ - pos.z;
    const distToTarget = Math.hypot(dxTarget, dzTarget);

    if (steerBiasTimerRef.current > 0) {
      steerBiasTimerRef.current = Math.max(0, steerBiasTimerRef.current - dt);
    }

    let currentSpeed = 0;
    let desiredAnim: LuckyAnimState = 'idle';
    let ownerLookYaw = 0;
    let ownerLookPitch = 0;
    let targetLeapY = 0;

    // Smart multi-probe wall-following steering (glides around wide pools, benches & rockeries)
    const steerMoveToward = (gx: number, gz: number, maxSpd: number, snapDist = 0.28): number => {
      const gdx = gx - pos.x;
      const gdz = gz - pos.z;
      const gd = Math.hypot(gdx, gdz);
      if (gd < snapDist) {
        currentSpeed = THREE.MathUtils.lerp(speedRef.current, 0, 1 - Math.exp(-12 * dt));
        return gd;
      }

      const desSpd = Math.min(maxSpd, Math.max(1.35, gd * 2.15));
      currentSpeed = THREE.MathUtils.lerp(speedRef.current, desSpd, 1 - Math.exp(-9 * dt));
      const baseYaw = Math.atan2(-gdx, -gdz);
      let moveYaw = baseYaw;
      const nearCheck = Math.min(0.75, Math.max(0.45, currentSpeed * 0.22));
      const farCheck = nearCheck + 0.65;
      const testOffsets = [0, 0.38, -0.38, 0.78, -0.78, 1.22, -1.22, 1.65, -1.65, 2.1, -2.1, 2.55, -2.55];
      let bestScore = -Infinity;
      let straightBlocked = false;

      for (let i = 0; i < testOffsets.length; i++) {
        const ang = testOffsets[i];
        const candYaw = baseYaw + ang;
        const fx = -Math.sin(candYaw);
        const fz = -Math.cos(candYaw);

        const tp1 = testPosRef.current.set(pos.x + fx * nearCheck, 0, pos.z + fz * nearCheck);
        const ox1 = tp1.x;
        const oz1 = tp1.z;
        resolveCharacterCollisions(tp1, LUCKY_RADIUS, colliders);
        const push1 = Math.hypot(tp1.x - ox1, tp1.z - oz1);

        const tp2 = testPosRef.current.set(pos.x + fx * farCheck, 0, pos.z + fz * farCheck);
        const ox2 = tp2.x;
        const oz2 = tp2.z;
        resolveCharacterCollisions(tp2, LUCKY_RADIUS, colliders);
        const push2 = Math.hypot(tp2.x - ox2, tp2.z - oz2);

        if (i === 0 && push1 > 0.04) straightBlocked = true;

        const penalty = (push1 > 0.03 ? 6.0 + push1 * 14 : 0) + (push2 > 0.04 ? 1.8 + push2 * 4 : 0);
        const sideSign = ang > 0.05 ? 1 : ang < -0.05 ? -1 : 0;
        const biasBonus = sideSign !== 0 && sideSign === steerBiasRef.current ? 0.38 : 0;
        const score = Math.cos(ang) * 1.15 + biasBonus - penalty;
        if (score > bestScore) {
          bestScore = score;
          moveYaw = candYaw;
        }
      }

      if (straightBlocked) {
        const chosenDiff = wrapAngleDiff(moveYaw, baseYaw);
        if (Math.abs(chosenDiff) > 0.2 && steerBiasTimerRef.current <= 0) {
          steerBiasRef.current = chosenDiff >= 0 ? 1 : -1;
          steerBiasTimerRef.current = 1.25;
        }
      }

      // Check progress; if cornered by a pool/rockery, flip steer bias cleanly
      stuckSampleRef.current.timer += dt;
      if (stuckSampleRef.current.timer > 0.55) {
        const moved = Math.hypot(pos.x - stuckSampleRef.current.x, pos.z - stuckSampleRef.current.z);
        if (moved < 0.14 && gd > 0.5) {
          steerBiasRef.current = steerBiasRef.current === 1 ? -1 : 1;
          steerBiasTimerRef.current = 1.4;
        }
        stuckSampleRef.current.x = pos.x;
        stuckSampleRef.current.z = pos.z;
        stuckSampleRef.current.timer = 0;
      }

      pos.x += -Math.sin(moveYaw) * currentSpeed * dt;
      pos.z += -Math.cos(moveYaw) * currentSpeed * dt;
      const groundAt = getGroundHeight(pos.x, pos.z);
      const savedY = pos.y;
      pos.y = groundAt;
      resolveCharacterCollisions(pos, LUCKY_RADIUS, colliders);
      const tgY = getGroundHeight(pos.x, pos.z);
      const yRate = tgY > savedY ? 26 : 16;
      pos.y = THREE.MathUtils.lerp(savedY, tgY, 1 - Math.exp(-yRate * dt));
      yawRef.current += wrapAngleDiff(moveYaw, yawRef.current) * (1 - Math.exp(-10 * dt));
      return gd;
    };

    if (jumpTimerRef.current > 0) {
      jumpTimerRef.current = Math.max(0, jumpTimerRef.current - dt);
      targetLeapY = Math.sin(Math.min(1, jumpTimerRef.current / 0.72) * Math.PI) * 0.34;
    }

    const shouldHoldSit = command === 'sit' && !isDriving;
    const isPoolPlayActive = Boolean(
      activePoolRef.current && seatedSeat && poolPlayStage && !isDriving && !shouldHoldSit
    );

    if (butterflyCatchCooldownRef.current > 0) {
      butterflyCatchCooldownRef.current = Math.max(0, butterflyCatchCooldownRef.current - dt);
    }
    if (poolReactCooldownRef.current > 0) {
      poolReactCooldownRef.current = Math.max(0, poolReactCooldownRef.current - dt);
    }

    if (isPoolPlayActive && activePoolRef.current && seatedSeat && poolPlayStage) {
      const pond = activePoolRef.current;
      const frontX = poolPlayStage.x;
      const frontZ = poolPlayStage.z;

      const poolSpot = computePoolWatchPoint(
        pond,
        frontX,
        frontZ,
        colliders,
        LUCKY_RADIUS
      );

      poolPhaseTimerRef.current -= dt;
      const phase = poolPhaseRef.current;

      // Prioritize live butterflies fluttering in the foreground play zone (ids 0..6 or closest to playStage)
      let targetBf: (typeof wildlifeRegistry.butterflies)[number] | null = null;
      let bestBfScore = Infinity;
      for (let i = 0; i < wildlifeRegistry.butterflies.length; i++) {
        const bf = wildlifeRegistry.butterflies[i];
        const dPlay = Math.hypot(bf.x - frontX, bf.z - frontZ);
        if (chasedButterflyIdRef.current === bf.id && dPlay < 6.5) {
          targetBf = bf;
          break;
        }
        const priorityBias = bf.id < 7 ? -3.0 : 0;
        const score = dPlay + priorityBias;
        if (score < bestBfScore) {
          bestBfScore = score;
          targetBf = bf;
        }
      }

      if (phase === 'FRONT_PLAY_BOW') {
        const d = steerMoveToward(frontX, frontZ, 4.4, 0.3);
        if (d < 0.36) {
          const faceOwner = Math.atan2(-(owner.x - pos.x), -(owner.z - pos.z));
          yawRef.current += wrapAngleDiff(faceOwner, yawRef.current) * (1 - Math.exp(-7 * dt));
          desiredAnim = jumpTimerRef.current > 0 ? 'jump' : varsRef.current.happyTimer > 0 ? 'pet' : 'play_bow';
        } else {
          desiredAnim = currentSpeed > 3.0 ? 'run' : 'walk';
        }
        if (poolPhaseTimerRef.current <= 0) {
          poolPhaseRef.current = 'CHASE_BUTTERFLY';
          poolPhaseTimerRef.current = 5.4;
          butterflyRoundCountRef.current = 0;
          chasedButterflyIdRef.current = targetBf ? targetBf.id : -1;
        }
      } else if (phase === 'CHASE_BUTTERFLY') {
        let bx = frontX + Math.sin(t * 1.6) * 0.95;
        let bz = frontZ + Math.cos(t * 1.9) * 0.95;
        let targetOnWaterBlocked = false;
        if (targetBf) {
          // Keep chase target cleanly outside pool & bench colliders so Lucky never hits a wall!
          const bfSafe = _probeVec.set(targetBf.x, 0, targetBf.z);
          resolveCharacterCollisions(bfSafe, LUCKY_RADIUS + 0.2, colliders);
          targetOnWaterBlocked = Math.hypot(bfSafe.x - targetBf.x, bfSafe.z - targetBf.z) > 0.25;
          bx = bfSafe.x;
          bz = bfSafe.z;
        }
        const d = steerMoveToward(bx, bz, 5.0, 0.28);
        desiredAnim = currentSpeed > 2.8 ? 'run' : 'walk';

        const realDistToBf = targetBf ? Math.hypot(targetBf.x - pos.x, targetBf.z - pos.z) : d;
        // Spring & catch cleanly if close to butterfly OR if butterfly hovers just inside pool edge!
        const readyToPounce =
          (realDistToBf < 1.35 || d < 0.45 || (targetOnWaterBlocked && d < 0.72 && realDistToBf < 2.25)) &&
          butterflyCatchCooldownRef.current <= 0;

        if (readyToPounce) {
          poolPhaseRef.current = 'POUNCE_BUTTERFLY';
          poolPhaseTimerRef.current = 1.45;
          butterflyCatchCooldownRef.current = 1.85;
          if (targetBf) triggerButterflyFlutter(targetBf.id, t);
          spatialAudio.playPuppyHappyChirp();
          visitorSync.sendLuckyAction('jump');
        } else if (poolPhaseTimerRef.current <= 0) {
          poolPhaseRef.current = 'GO_TO_POOL';
          poolPhaseTimerRef.current = 5.0;
        }
      } else if (phase === 'POUNCE_BUTTERFLY') {
        currentSpeed = THREE.MathUtils.lerp(speedRef.current, 0, 1 - Math.exp(-12 * dt));
        if (targetBf) {
          const faceBf = Math.atan2(-(targetBf.x - pos.x), -(targetBf.z - pos.z));
          yawRef.current += wrapAngleDiff(faceBf, yawRef.current) * (1 - Math.exp(-12 * dt));
        }
        // Two springy vertical butterfly-swat leaps in world space!
        const pounceProgress = THREE.MathUtils.clamp(1 - poolPhaseTimerRef.current / 1.45, 0, 1);
        targetLeapY = Math.abs(Math.sin(pounceProgress * Math.PI * 2)) * 0.36;
        desiredAnim = 'butterfly_catch';
        if (poolPhaseTimerRef.current <= 0) {
          butterflyRoundCountRef.current += 1;
          if (butterflyRoundCountRef.current < 2) {
            // Pick a fresh nearby butterfly for a joyful second chase!
            const prevId = chasedButterflyIdRef.current;
            let nextBfId = -1;
            let bestNext = Infinity;
            for (let i = 0; i < wildlifeRegistry.butterflies.length; i++) {
              const bf = wildlifeRegistry.butterflies[i];
              if (bf.id === prevId) continue;
              const sc = Math.hypot(bf.x - frontX, bf.z - frontZ) + (bf.id < 7 ? -3.0 : 0);
              if (sc < bestNext) {
                bestNext = sc;
                nextBfId = bf.id;
              }
            }
            chasedButterflyIdRef.current = nextBfId;
            poolPhaseRef.current = 'CHASE_BUTTERFLY';
            poolPhaseTimerRef.current = 4.6;
          } else {
            butterflyRoundCountRef.current = 0;
            poolPhaseRef.current = 'GO_TO_POOL';
            poolPhaseTimerRef.current = 5.5;
          }
        }
      } else if (phase === 'GO_TO_POOL') {
        const d = steerMoveToward(poolSpot.x, poolSpot.z, 3.8, 0.3);
        desiredAnim = currentSpeed > 2.8 ? 'run' : 'walk';
        if (d < 0.38 || poolPhaseTimerRef.current <= 0) {
          poolPhaseRef.current = 'WATCH_POOL';
          poolPhaseTimerRef.current = 6.2;
        }
      } else if (phase === 'WATCH_POOL') {
        currentSpeed = THREE.MathUtils.lerp(speedRef.current, 0, 1 - Math.exp(-12 * dt));
        // Track closest live Koi fish in this Reflecting Pool!
        let watchX = pond.centerX;
        let watchZ = pond.centerZ;
        let fishJumping = false;
        let minFishD = Infinity;
        for (let i = 0; i < wildlifeRegistry.fish.length; i++) {
          const f = wildlifeRegistry.fish[i];
          if (f.pondId !== pond.id) continue;
          const d = Math.hypot(f.x - pos.x, f.z - pos.z);
          if (d < minFishD) {
            minFishD = d;
            watchX = f.x;
            watchZ = f.z;
            fishJumping = f.jumping;
          }
        }
        const facePoolYaw = Math.atan2(-(watchX - pos.x), -(watchZ - pos.z));
        yawRef.current += wrapAngleDiff(facePoolYaw, yawRef.current) * (1 - Math.exp(-5.5 * dt));

        // Subtle head track toward moving Koi
        ownerLookYaw = THREE.MathUtils.clamp(wrapAngleDiff(facePoolYaw, yawRef.current), -0.5, 0.5);
        ownerLookPitch = 0.2;

        if (fishJumping && poolReactCooldownRef.current <= 0) {
          poolReactCooldownRef.current = 4.0;
          jumpTimerRef.current = 0.65;
          if (spatialAudio.isEnabled()) {
            spatialAudio.playPuppyBark(0);
            localBarkNonceRef.current += 1;
            visitorSync.sendLuckyAction('bark');
          }
        }

        if (jumpTimerRef.current > 0) {
          desiredAnim = 'jump';
        } else if (varsRef.current.happyTimer > 0) {
          desiredAnim = 'pet';
        } else if (poolPhaseTimerRef.current < 1.65) {
          desiredAnim = 'drink';
        } else {
          desiredAnim = 'pool_watch';
        }

        if (poolPhaseTimerRef.current <= 0) {
          poolPhaseRef.current = 'CHECK_OWNER';
          poolPhaseTimerRef.current = 2.6;
        }
      } else {
        // CHECK_OWNER: trot back to the front of the bench to say hi before next butterfly adventure!
        const d = steerMoveToward(frontX, frontZ, 3.6, 0.3);
        if (d < 0.36) {
          const faceOwner = Math.atan2(-(owner.x - pos.x), -(owner.z - pos.z));
          yawRef.current += wrapAngleDiff(faceOwner, yawRef.current) * (1 - Math.exp(-7 * dt));
          desiredAnim = varsRef.current.happyTimer > 0 ? 'pet' : 'sit';
        } else {
          desiredAnim = currentSpeed > 2.8 ? 'run' : 'walk';
        }
        if (poolPhaseTimerRef.current <= 0) {
          poolPhaseRef.current = 'CHASE_BUTTERFLY';
          poolPhaseTimerRef.current = 5.4;
          chasedButterflyIdRef.current = -1;
        }
      }
    } else if (onBench && distToTarget < 0.78) {
      // Hop neatly onto indoor or non-pool bench beside visitor
      pos.x = THREE.MathUtils.lerp(pos.x, targetX, 1 - Math.exp(-8 * dt));
      pos.z = THREE.MathUtils.lerp(pos.z, targetZ, 1 - Math.exp(-8 * dt));
      pos.y = THREE.MathUtils.lerp(pos.y, targetY, 1 - Math.exp(-10 * dt));
      yawRef.current += wrapAngleDiff(seatedSeat!.facingYaw, yawRef.current) * (1 - Math.exp(-8 * dt));
      desiredAnim = varsRef.current.happyTimer > 0 ? 'pet' : 'bench_sit';
    } else if (shouldHoldSit && distToOwner < 18) {
      // Stay sitting right where commanded, watching owner warmly
      pos.y = THREE.MathUtils.lerp(pos.y, getGroundHeight(pos.x, pos.z), 1 - Math.exp(-10 * dt));
      const faceYaw = Math.atan2(-(owner.x - pos.x), -(owner.z - pos.z));
      yawRef.current += wrapAngleDiff(faceYaw, yawRef.current) * (1 - Math.exp(-4.5 * dt));
      desiredAnim = varsRef.current.happyTimer > 0 ? 'pet' : ownerIdleTimeRef.current > 24 ? 'sleep' : 'sit';
    } else if (distToTarget > (animStateRef.current === 'walk' || animStateRef.current === 'run' ? 0.42 : isDriving ? 0.9 : STOP_DIST - FOLLOW_DIST_TARGET + 0.55)) {
      // Active following with smooth obstacle-avoidance feelers
      idleTimeRef.current = 0;
      behaviorTimerRef.current = 0;
      if (ownerFarAwayRef.current && distToOwner < 2.2) {
        ownerFarAwayRef.current = false;
        jumpTimerRef.current = 0.65;
        varsRef.current.happyTimer = 1.6;
        spatialAudio.playPuppyHappyChirp();
        visitorSync.sendLuckyAction('jump');
      }

      const maxSpeed = isDriving
        ? 9.2
        : distToTarget > SPRINT_DIST
          ? 8.8
          : distToTarget > RUN_DIST
            ? 5.6
            : 2.55;
      steerMoveToward(targetX, targetZ, maxSpeed, 0.25);
      desiredAnim = currentSpeed > 3.1 ? 'run' : 'walk';
    } else {
      // Stopped near owner — look affectionately, sit after 2.4s, occasionally sniff/look, sleep after 22s
      currentSpeed = THREE.MathUtils.lerp(speedRef.current, 0, 1 - Math.exp(-10 * dt));
      pos.y = THREE.MathUtils.lerp(pos.y, getGroundHeight(pos.x, pos.z), 1 - Math.exp(-10 * dt));
      const faceYaw = Math.atan2(-dxToOwner, -dzToOwner);
      yawRef.current += wrapAngleDiff(faceYaw, yawRef.current) * (1 - Math.exp(-6.5 * dt));

      // Check if Lucky is in the appropriate moment to dance:
      // 1) Owner is dancing anywhere, OR
      // 2) Live DJ music is playing and Lucky/owner are on or near the Festival dance floor or stage
      const danceDx = owner.x - FESTIVAL_DANCE_FLOOR.cx;
      const danceDz = owner.z - FESTIVAL_DANCE_FLOOR.cz;
      const nearDanceFloor =
        Math.hypot(danceDx, danceDz) <= FESTIVAL_DANCE_FLOOR.radius + 3.0;
      const onOrNearStage =
        owner.x >= FESTIVAL_STAGE.minX - 1.5 &&
        owner.x <= FESTIVAL_STAGE.maxX + 1.5 &&
        owner.z >= FESTIVAL_STAGE.minZ - 1.0 &&
        owner.z <= FESTIVAL_STAGE.steps.startZ + 1.5;
      const shouldDance = !isDriving && (isDancing || (djIsPlaying && (nearDanceFloor || onOrNearStage)));

      if (shouldDance) {
        idleTimeRef.current = 0;
        ownerIdleTimeRef.current = 0;
      }

      idleTimeRef.current += dt;
      if (jumpTimerRef.current > 0) {
        desiredAnim = 'jump';
      } else if (varsRef.current.happyTimer > 0) {
        desiredAnim = 'pet';
      } else if (shouldDance) {
        desiredAnim = 'dance';
      } else if (ownerIdleTimeRef.current > 22 && idleTimeRef.current > 12) {
        desiredAnim = 'sleep';
      } else if (behaviorTimerRef.current > 0) {
        behaviorTimerRef.current = Math.max(0, behaviorTimerRef.current - dt);
        desiredAnim = animStateRef.current === 'sniff' ? 'sniff' : 'look';
      } else if (idleTimeRef.current > 2.4) {
        nextFlavorTimerRef.current -= dt;
        if (nextFlavorTimerRef.current <= 0) {
          behaviorTimerRef.current = 2.6 + Math.random() * 1.6;
          nextFlavorTimerRef.current = 8 + Math.random() * 7;
          desiredAnim = Math.random() < 0.55 ? 'sniff' : 'look';
        } else {
          desiredAnim = 'sit';
        }
      } else {
        desiredAnim = 'idle';
      }
    }

    // Subtle warm eye contact tilt toward owner when close and awake (skip when tracking pool/butterfly!)
    if (!isPoolPlayActive && desiredAnim !== 'sleep' && desiredAnim !== 'sniff' && distToOwner < 4.2 && distToOwner > 0.2) {
      const toOwnerYaw = Math.atan2(-dxToOwner, -dzToOwner);
      ownerLookYaw = THREE.MathUtils.clamp(wrapAngleDiff(toOwnerYaw, yawRef.current), -0.45, 0.45);
      ownerLookPitch = -0.14;
    }

    // Occasional soft gentle bark when awake (never noisy/spammy)
    if (enabled && desiredAnim !== 'sleep' && !isDriving) {
      nextBarkTimerRef.current -= dt;
      if (nextBarkTimerRef.current <= 0) {
        nextBarkTimerRef.current = 32 + Math.random() * 20;
        if (distToOwner < 6.5 && spatialAudio.isEnabled()) {
          spatialAudio.playPuppyBark(0);
          localBarkNonceRef.current += 1;
          visitorSync.sendLuckyAction('bark');
        }
      }
    }

    leapOffsetRef.current = THREE.MathUtils.damp(leapOffsetRef.current, targetLeapY, 18, dt);

    speedRef.current = currentSpeed;
    animStateRef.current = desiredAnim;

    const renderY = pos.y + leapOffsetRef.current;

    if (rootRef.current) {
      rootRef.current.position.set(pos.x, renderY, pos.z);
      rootRef.current.rotation.y = yawRef.current;
    }

    animateLuckyRig(rig, desiredAnim, currentSpeed, t, dt, varsRef.current, ownerLookYaw, ownerLookPitch);

    // Sync Lucky cleanly to multiplayer clients at ~10Hz
    visitorSync.sendLuckyUpdate({
      x: pos.x,
      y: renderY,
      z: pos.z,
      yaw: yawRef.current,
      speed: currentSpeed,
      animState: desiredAnim,
      mode: command,
      petNonce: localPetNonceRef.current,
      barkNonce: localBarkNonceRef.current,
    });
  });

  return (
    <LuckyPuppyMesh
      rig={rig}
      showLabel={showNameplate}
      labelText="Lucky"
      onClick={(e) => {
        e.stopPropagation();
        triggerPet(true);
      }}
      castShadow
    />
  );
}
