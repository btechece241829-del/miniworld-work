import { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { visitorSync } from '../lib/visitorSync';
import { spatialAudio } from '../lib/spatialAudio';
import { resolveAppearanceParts } from '../types/visitor';
import type { LuckyAnimState, RemoteVisitorState } from '../types/visitor';
import { getGroundHeight } from './floorplan';
import { createContactShadowMap } from './textures';
import { evaluatePairedSocialPose, SocialJointPose } from './socialMotion';
import {
  animateLuckyRig,
  createLuckyAnimVars,
  createNameBadgeTexture,
  LuckyPuppyMesh,
  type LuckyRigRefs,
} from './LuckyPuppyMesh';
import {
  AVATAR_ANKLE_TO_SOLE,
  AVATAR_FOREARM_LEN,
  AVATAR_HEAD_OFFSET_Y,
  AVATAR_HIP_Y_REST,
  AVATAR_SHIN_LEN,
  AVATAR_THIGH_LEN,
  AVATAR_UPPER_ARM_LEN,
  VisitorAvatarMesh,
} from './VisitorAvatarMesh';
import {
  aimTwoBoneLimb,
  bikeLocalPointToWorld,
  SUPERBIKE_RIDER_POINTS,
} from './superbikeRiderAttachments';

interface RemoteVisitorsProps {
  vehiclePosRef: React.MutableRefObject<{ x: number; z: number; yaw: number }>;
  bikePosRef?: React.MutableRefObject<{ x: number; z: number; yaw: number }>;
  showNameplates?: boolean;
}

function wrapAngleDiff(target: number, current: number): number {
  let d = target - current;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

function solveSeatedLeg(pelvisY: number, hipX: number): { kneeX: number; ankleX: number } {
  const kneeY = pelvisY - AVATAR_THIGH_LEN * Math.cos(hipX);
  const cosLeg = THREE.MathUtils.clamp((kneeY - AVATAR_ANKLE_TO_SOLE) / AVATAR_SHIN_LEN, -0.99, 0.998);
  const legPitch = Math.acos(cosLeg);
  return { kneeX: legPitch - hipX, ankleX: -legPitch };
}

/**
 * Renders every genuinely connected remote visitor in the shared virtual museum.
 * Zero fake bots — only active WebSocket sessions appear, and disconnect cleanup is automatic.
 */
export function RemoteVisitors({ vehiclePosRef, bikePosRef, showNameplates = true }: RemoteVisitorsProps) {
  const [visitorIds, setVisitorIds] = useState<string[]>(() =>
    Array.from(visitorSync.remoteVisitors.keys())
  );

  const shadowTex = useMemo(() => createContactShadowMap(), []);
  useEffect(() => () => shadowTex.dispose(), [shadowTex]);

  useEffect(() => {
    const syncList = () => {
      setVisitorIds(Array.from(visitorSync.remoteVisitors.keys()));
    };
    syncList();
    return visitorSync.subscribe((ev) => {
      if (ev.type === 'count' || ev.type === 'disconnected') {
        syncList();
      }
    });
  }, []);

  return (
    <group name="remote-visitors">
      {visitorIds.map((id) => {
        const snapshot = visitorSync.remoteVisitors.get(id);
        if (!snapshot) return null;
        return (
          <group key={id}>
            <RemoteVisitorActor
              key={`${id}:${snapshot.appearance.gender}:${snapshot.appearance.presetId}:${snapshot.appearance.hairId}:${snapshot.appearance.hairColor}:${snapshot.appearance.skinId}:${snapshot.appearance.outfitId}:${snapshot.displayName}`}
              visitorId={id}
              initial={snapshot}
              shadowTex={shadowTex}
              vehiclePosRef={vehiclePosRef}
              bikePosRef={bikePosRef}
              showNameplate={showNameplates}
            />
          </group>
        );
      })}
    </group>
  );
}

/**
 * Renders the single synchronized Lucky companion belonging to a remote visitor.
 * Strictly keyed by owner visitorId so duplicate puppies can never appear, and
 * uses distance-based frame skipping & label culling for GT 730 / mobile speed.
 */
export function SharedLuckyActor({ showNameplate = true }: { showNameplate?: boolean }) {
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

  const initial = visitorSync.sharedLucky;
  const initX = initial?.x ?? 0;
  const initZ = initial?.z ?? 96;
  const initY = initial?.y ?? getGroundHeight(initX, initZ);
  const smoothPosRef = useRef(new THREE.Vector3(initX, initY, initZ));
  const smoothYawRef = useRef(initial?.yaw ?? 0);
  const varsRef = useRef(createLuckyAnimVars());
  const frameCountRef = useRef(0);
  const jumpTimerRef = useRef(0);
  const camPosRef = useRef(new THREE.Vector3());
  const labelRef = useRef<THREE.Sprite>(null);

  useEffect(() => {
    return visitorSync.subscribe((ev) => {
      if (ev.type !== 'lucky:action' || ev.id !== visitorSync.luckyControllerId) return;
      if (ev.action === 'pet') {
        varsRef.current.happyTimer = 2.2;
      } else if (ev.action === 'jump') {
        jumpTimerRef.current = 0.72;
      } else if (ev.action === 'bark') {
        const dist = smoothPosRef.current.distanceTo(camPosRef.current);
        if (dist < 20) spatialAudio.playPuppyBark(dist);
      }
    });
  }, []);

  useFrame((state, rawDt) => {
    const dt = Math.min(0.05, Math.max(0.001, rawDt));
    const lucky = visitorSync.sharedLucky;
    const remote = visitorSync.remoteVisitors.get(visitorSync.luckyControllerId ?? '');
    if ((!remote && !lucky) || !rootRef.current) return;

    camPosRef.current.copy(state.camera.position);
    const dist = smoothPosRef.current.distanceTo(camPosRef.current);

    // Distance-based LOD label culling & update frequency throttling (zero React re-renders)
    if (labelRef.current) {
      labelRef.current.visible = showNameplate && dist < 38;
    }

    frameCountRef.current += 1;
    const stride = dist > 38 ? 4 : dist > 18 ? 2 : 1;
    if (frameCountRef.current % stride !== 0) return;

    const effDt = Math.min(0.12, dt * stride);
    let tx = remote ? remote.x + Math.cos(remote.yaw) * 1.05 + Math.sin(remote.yaw) * 0.85 : initX;
    let tz = remote ? remote.z - Math.sin(remote.yaw) * 1.05 + Math.cos(remote.yaw) * 0.85 : initZ;
    let ty = getGroundHeight(tx, tz);
    let tyaw = remote?.yaw ?? 0;
    let speed = remote?.speed ?? 0;
    let anim: LuckyAnimState = speed > 3.2 ? 'run' : speed > 0.25 ? 'walk' : 'sit';

    if (lucky) {
      tx = lucky.x;
      ty = lucky.y;
      tz = lucky.z;
      tyaw = lucky.yaw;
      speed = lucky.speed;
      anim = lucky.animState;
    }

    if (jumpTimerRef.current > 0) {
      jumpTimerRef.current = Math.max(0, jumpTimerRef.current - effDt);
      anim = 'jump';
    }

    const alpha = 1 - Math.exp(-10 * effDt);
    smoothPosRef.current.x = THREE.MathUtils.lerp(smoothPosRef.current.x, tx, alpha);
    smoothPosRef.current.y = THREE.MathUtils.lerp(smoothPosRef.current.y, ty, alpha);
    smoothPosRef.current.z = THREE.MathUtils.lerp(smoothPosRef.current.z, tz, alpha);
    smoothYawRef.current += wrapAngleDiff(tyaw, smoothYawRef.current) * alpha;

    rootRef.current.position.copy(smoothPosRef.current);
    rootRef.current.rotation.y = smoothYawRef.current;

    animateLuckyRig(rig, anim, speed, state.clock.elapsedTime, effDt, varsRef.current);
  });

  return <LuckyPuppyMesh rig={rig} labelRef={labelRef} showLabel={showNameplate} labelText="Lucky" castShadow={false}
    onClick={(event) => { event.stopPropagation(); visitorSync.sendLuckyCommand('pet'); }} />;
}

function RemoteVisitorActor({
  visitorId,
  initial,
  shadowTex,
  vehiclePosRef,
  bikePosRef,
  showNameplate,
}: {
  visitorId: string;
  initial: RemoteVisitorState;
  shadowTex: THREE.CanvasTexture;
  vehiclePosRef: React.MutableRefObject<{ x: number; z: number; yaw: number }>;
  bikePosRef?: React.MutableRefObject<{ x: number; z: number; yaw: number }>;
  showNameplate: boolean;
}) {
  const rootRef = useRef<THREE.Group>(null);
  const bikeHandTargetsRef = useRef<THREE.Group>(null);
  const bikeLeftHandAnchorRef = useRef<THREE.Group>(null);
  const bikeRightHandAnchorRef = useRef<THREE.Group>(null);
  const bikeLeftFootAnchorRef = useRef<THREE.Group>(null);
  const bikeRightFootAnchorRef = useRef<THREE.Group>(null);
  const avatarHeightScale = useMemo(
    () => resolveAppearanceParts(initial.appearance).preset.heightScale,
    [initial.appearance]
  );
  const pelvisRef = useRef<THREE.Group>(null);
  const spineRef = useRef<THREE.Group>(null);
  const neckRef = useRef<THREE.Group>(null);
  const headRef = useRef<THREE.Group>(null);
  const leftClavicleRef = useRef<THREE.Group>(null);
  const rightClavicleRef = useRef<THREE.Group>(null);
  const leftArmRef = useRef<THREE.Group>(null);
  const leftForearmRef = useRef<THREE.Group>(null);
  const leftWristRef = useRef<THREE.Group>(null);
  const leftFingersRef = useRef<THREE.Group>(null);
  const leftThumbRef = useRef<THREE.Group>(null);
  const rightArmRef = useRef<THREE.Group>(null);
  const rightForearmRef = useRef<THREE.Group>(null);
  const rightWristRef = useRef<THREE.Group>(null);
  const rightFingersRef = useRef<THREE.Group>(null);
  const rightThumbRef = useRef<THREE.Group>(null);
  const leftHipRef = useRef<THREE.Group>(null);
  const leftKneeRef = useRef<THREE.Group>(null);
  const leftAnkleRef = useRef<THREE.Group>(null);
  const rightHipRef = useRef<THREE.Group>(null);
  const rightKneeRef = useRef<THREE.Group>(null);
  const rightAnkleRef = useRef<THREE.Group>(null);
  const leftLidRef = useRef<THREE.Mesh>(null);
  const rightLidRef = useRef<THREE.Mesh>(null);
  const leftBrowRef = useRef<THREE.Mesh>(null);
  const rightBrowRef = useRef<THREE.Mesh>(null);
  const mouthRef = useRef<THREE.Group>(null);
  const satchelRef = useRef<THREE.Group>(null);
  const scarfTailRef = useRef<THREE.Group>(null);

  const smoothPosRef = useRef(new THREE.Vector3(initial.x, initial.y, initial.z));
  const prevPosRef = useRef(new THREE.Vector2(initial.x, initial.z));
  const smoothYawRef = useRef(initial.yaw);
  const phaseRef = useRef(Math.random() * Math.PI * 2);
  const lastWaveNonceRef = useRef(initial.waveNonce);
  const waveTimerRef = useRef(0);
  const waveBlendRef = useRef(0);
  const danceBlendRef = useRef(0);
  const socialBlendRef = useRef(0);
  const lastSocialPoseRef = useRef<SocialJointPose | null>(null);
  const nextBlinkRef = useRef(2.4 + Math.random() * 2.5);
  const blinkTimerRef = useRef(0);
  const labelSpriteRef = useRef<THREE.Sprite>(null);
  const labelMatRef = useRef<THREE.SpriteMaterial>(null);
  const dndActiveRef = useRef(Boolean(initial.socialPrefs?.dnd));

  const nameBadges = useMemo(
    () => ({
      normal: createNameBadgeTexture(initial.displayName, {
        borderColor: 'rgba(245, 241, 232, 0.34)',
        textColor: '#F5F1E8',
        bgColor: 'rgba(18, 16, 14, 0.8)',
      }),
      busy: createNameBadgeTexture(`${initial.displayName} · Busy`, {
        borderColor: 'rgba(212, 163, 115, 0.52)',
        textColor: '#F7E8D2',
        bgColor: 'rgba(18, 16, 14, 0.84)',
      }),
    }),
    [initial.displayName]
  );

  useEffect(() => {
    return () => {
      nameBadges.normal.texture.dispose();
      nameBadges.busy.texture.dispose();
    };
  }, [nameBadges]);

  useFrame((state, rawDt) => {
    const dt = Math.min(0.05, Math.max(0.001, rawDt));
    const t = state.clock.elapsedTime;
    const remote = visitorSync.remoteVisitors.get(visitorId);
    if (!remote || !rootRef.current) return;

    const remoteDnd = Boolean(remote.socialPrefs?.dnd);
    if (remoteDnd !== dndActiveRef.current) {
      dndActiveRef.current = remoteDnd;
      const activeBadge = remoteDnd ? nameBadges.busy : nameBadges.normal;
      if (labelMatRef.current) {
        labelMatRef.current.map = activeBadge.texture;
        labelMatRef.current.needsUpdate = true;
      }
      if (labelSpriteRef.current) {
        labelSpriteRef.current.scale.set(0.22 * activeBadge.aspect, 0.22, 1);
      }
    }

    // Trigger wave animation cleanly on new wave nonce
    if (remote.waveNonce !== lastWaveNonceRef.current) {
      lastWaveNonceRef.current = remote.waveNonce;
      waveTimerRef.current = 2.4;
    }
    if (waveTimerRef.current > 0) {
      waveTimerRef.current = Math.max(0, waveTimerRef.current - dt);
    }

    const inCar = remote.vehicleRole === 'driver' || remote.vehicleRole === 'passenger';
    const onBike = inCar && (
      visitorSync.bikeState.driverId === visitorId ||
      visitorSync.bikeState.passengerId === visitorId
    );

    // Check active authoritative paired social session (handshake, hug, kiss)
    const activeSocialSession =
      !inCar && remote.animState !== 'sit' ? visitorSync.getSessionForVisitor(visitorId) : null;
    let socialPose: SocialJointPose | null = null;
    if (activeSocialSession) {
      const elapsedMs = Math.max(0, visitorSync.getServerNowMs() - activeSocialSession.startedAt);
      if (elapsedMs <= activeSocialSession.totalDurationMs + 160) {
        socialPose = evaluatePairedSocialPose(activeSocialSession, visitorId, elapsedMs, t);
        lastSocialPoseRef.current = socialPose;
      }
    }

    if (inCar) {
      const vp = onBike && bikePosRef ? bikePosRef.current : vehiclePosRef.current;
      if (onBike && bikePosRef) {
        const seatPoint = remote.vehicleRole === 'driver'
          ? SUPERBIKE_RIDER_POINTS.driverSeat
          : SUPERBIKE_RIDER_POINTS.passengerSeat;
        const seat = bikeLocalPointToWorld(vp, seatPoint);
        smoothPosRef.current.set(seat.x, 0, seat.z);
        if (bikeHandTargetsRef.current) {
          bikeHandTargetsRef.current.rotation.y = visitorSync.bikeState.steer;
        }
      } else {
        const seatOffsetX = remote.vehicleRole === 'driver' ? -0.42 : 0.42;
        const cosY = Math.cos(vp.yaw);
        const sinY = Math.sin(vp.yaw);
        const wx = vp.x + seatOffsetX * cosY + 0.14 * sinY;
        const wz = vp.z - seatOffsetX * sinY + 0.14 * cosY;
        smoothPosRef.current.set(wx, -0.02, wz);
      }
      smoothYawRef.current = vp.yaw;
      rootRef.current.position.copy(smoothPosRef.current);
      rootRef.current.rotation.y = smoothYawRef.current;
    } else if (socialPose) {
      const alpha = 1 - Math.exp(-14 * dt);
      smoothPosRef.current.x = THREE.MathUtils.lerp(smoothPosRef.current.x, socialPose.rootPosX, alpha);
      smoothPosRef.current.z = THREE.MathUtils.lerp(smoothPosRef.current.z, socialPose.rootPosZ, alpha);
      smoothPosRef.current.y = getGroundHeight(smoothPosRef.current.x, smoothPosRef.current.z);
      smoothYawRef.current += wrapAngleDiff(socialPose.rootYaw, smoothYawRef.current) * alpha;
      rootRef.current.position.copy(smoothPosRef.current);
      rootRef.current.rotation.y = smoothYawRef.current;
      waveTimerRef.current = 0;
    } else {
      const alpha = 1 - Math.exp(-11 * dt);
      smoothPosRef.current.x = THREE.MathUtils.lerp(smoothPosRef.current.x, remote.x, alpha);
      smoothPosRef.current.y = THREE.MathUtils.lerp(smoothPosRef.current.y, remote.y, alpha);
      smoothPosRef.current.z = THREE.MathUtils.lerp(smoothPosRef.current.z, remote.z, alpha);
      smoothYawRef.current += wrapAngleDiff(remote.yaw, smoothYawRef.current) * alpha;
      rootRef.current.position.copy(smoothPosRef.current);
      rootRef.current.rotation.y = smoothYawRef.current;
    }

    const stepDisp = Math.hypot(
      smoothPosRef.current.x - prevPosRef.current.x,
      smoothPosRef.current.z - prevPosRef.current.y
    );
    prevPosRef.current.set(smoothPosRef.current.x, smoothPosRef.current.z);

    const isSeated = remote.animState === 'sit' || inCar;
    const approachWalking = Boolean(
      socialPose && (socialPose.isApproachingWalk || socialPose.isReleasingWalk)
    );
    const isMoving =
      !isSeated &&
      (approachWalking ||
        (!socialPose && (remote.animState === 'walk' || remote.animState === 'run' || remote.speed > 0.25)));
    const isRunning = !socialPose && (remote.animState === 'run' || remote.speed > 3.6);

    if (isMoving) {
      // Displacement-locked gait prevents foot skating during both free walk and paired approach/step-back
      if (stepDisp > 0.001) {
        const strideCycle = isRunning ? 2.18 : 1.48;
        phaseRef.current += (stepDisp / strideCycle) * Math.PI * 2;
      } else {
        phaseRef.current += dt * (isRunning ? 10.2 : 6.2);
      }
    }
    const p = phaseRef.current;
    const breathe = Math.sin(t * 1.9);

    const targetSocialWeight = socialPose ? socialPose.blendWeight : 0;
    socialBlendRef.current = THREE.MathUtils.damp(socialBlendRef.current, targetSocialWeight, 11, dt);
    const sw = socialBlendRef.current;
    const activeSP = socialPose ?? lastSocialPoseRef.current;

    const isDancing = remote.animState === 'dance' && !isSeated && sw < 0.25;
    danceBlendRef.current = THREE.MathUtils.damp(danceBlendRef.current, isDancing ? 1 : 0, 10, dt);
    const danceW = danceBlendRef.current;

    const wavingActive = waveTimerRef.current > 0 && !isSeated && sw < 0.25;
    waveBlendRef.current = THREE.MathUtils.damp(waveBlendRef.current, wavingActive ? 1 : 0, 10, dt);
    const waveW = waveBlendRef.current;

    // Pelvis & Lower Body
    let pelvisY = AVATAR_HIP_Y_REST + breathe * 0.004;
    let pelvisPitch = 0;
    let pelvisYaw = 0;
    let pelvisRoll = Math.sin(t * 0.7) * 0.008;

    if (inCar) {
      pelvisY = onBike ? 0.87 / avatarHeightScale : 0.44;
      pelvisPitch = onBike ? 0 : -0.08;
    } else if (remote.animState === 'sit') {
      pelvisY = 0.52;
      pelvisPitch = -0.06;
    } else if (isMoving) {
      const bob = Math.abs(Math.sin(p)) * (isRunning ? 0.042 : 0.022);
      pelvisY = AVATAR_HIP_Y_REST - bob;
      pelvisYaw = Math.sin(p) * 0.04;
      pelvisRoll = Math.cos(p) * 0.02;
    } else if (danceW > 0.002) {
      pelvisY = THREE.MathUtils.lerp(pelvisY, AVATAR_HIP_Y_REST - 0.038 - Math.abs(Math.sin(t * 6.5)) * 0.035, danceW);
      pelvisRoll = THREE.MathUtils.lerp(pelvisRoll, Math.sin(t * 3.25) * 0.07, danceW);
      pelvisYaw = THREE.MathUtils.lerp(pelvisYaw, Math.cos(t * 3.25) * 0.09, danceW);
    }

    const strideAmp = isMoving ? (isRunning ? 0.68 : approachWalking ? 0.36 : 0.42) : 0;
    let targetLHipX = isMoving ? Math.sin(p) * strideAmp : 0.02;
    let targetRHipX = isMoving ? -Math.sin(p) * strideAmp : -0.02;
    let targetLKneeX = isMoving ? -Math.max(0, -Math.cos(p)) * (isRunning ? 0.9 : 0.52) : -0.04;
    let targetRKneeX = isMoving ? -Math.max(0, Math.cos(p)) * (isRunning ? 0.9 : 0.52) : -0.04;
    let targetLAnkleX = 0;
    let targetRAnkleX = 0;
    let targetLHipZ = 0;
    let targetRHipZ = 0;

    if (isSeated) {
      if (onBike) {
        targetLHipX = 0.58;
        targetRHipX = 0.58;
        targetLKneeX = -1.82;
        targetRKneeX = -1.82;
        targetLAnkleX = 0.08;
        targetRAnkleX = 0.08;
      } else {
        const seatHipY = inCar ? 0.44 : 0.52;
        const hipX = inCar ? 1.38 : 1.48;
        const { kneeX, ankleX } = solveSeatedLeg(seatHipY, hipX);
        targetLHipX = hipX;
        targetRHipX = hipX;
        targetLKneeX = kneeX;
        targetRKneeX = kneeX;
        targetLAnkleX = ankleX;
        targetRAnkleX = ankleX;
      }
    } else if (danceW > 0.002) {
      targetLHipX = THREE.MathUtils.lerp(targetLHipX, 0.14 + Math.sin(t * 6.5) * 0.12, danceW);
      targetRHipX = THREE.MathUtils.lerp(targetRHipX, 0.14 - Math.sin(t * 6.5) * 0.12, danceW);
      targetLKneeX = THREE.MathUtils.lerp(targetLKneeX, -0.22 - Math.max(0, Math.sin(t * 6.5)) * 0.22, danceW);
      targetRKneeX = THREE.MathUtils.lerp(targetRKneeX, -0.22 - Math.max(0, -Math.sin(t * 6.5)) * 0.22, danceW);
    }

    if (sw > 0.002 && activeSP) {
      pelvisY = THREE.MathUtils.lerp(pelvisY, activeSP.pelvisY, sw);
      pelvisYaw = THREE.MathUtils.lerp(pelvisYaw, activeSP.pelvisYaw, sw);
      pelvisRoll = THREE.MathUtils.lerp(pelvisRoll, activeSP.pelvisRoll, sw);
      targetLHipX = THREE.MathUtils.lerp(targetLHipX, activeSP.leftHipX, sw);
      targetLKneeX = THREE.MathUtils.lerp(targetLKneeX, activeSP.leftKneeX, sw);
      targetLAnkleX = THREE.MathUtils.lerp(targetLAnkleX, activeSP.leftAnkleX, sw);
      targetRHipX = THREE.MathUtils.lerp(targetRHipX, activeSP.rightHipX, sw);
      targetRKneeX = THREE.MathUtils.lerp(targetRKneeX, activeSP.rightKneeX, sw);
      targetRAnkleX = THREE.MathUtils.lerp(targetRAnkleX, activeSP.rightAnkleX, sw);
      targetLHipZ = activeSP.leftHipZ * sw;
      targetRHipZ = activeSP.rightHipZ * sw;
    }

    if (pelvisRef.current) {
      pelvisRef.current.position.y = THREE.MathUtils.damp(pelvisRef.current.position.y, pelvisY, 12, dt);
      pelvisRef.current.rotation.set(pelvisPitch, pelvisYaw, pelvisRoll);
    }
    if (leftHipRef.current) {
      leftHipRef.current.rotation.x = THREE.MathUtils.damp(leftHipRef.current.rotation.x, targetLHipX, 12, dt);
      leftHipRef.current.rotation.z = THREE.MathUtils.damp(leftHipRef.current.rotation.z, targetLHipZ, 12, dt);
    }
    if (rightHipRef.current) {
      rightHipRef.current.rotation.x = THREE.MathUtils.damp(rightHipRef.current.rotation.x, targetRHipX, 12, dt);
      rightHipRef.current.rotation.z = THREE.MathUtils.damp(rightHipRef.current.rotation.z, targetRHipZ, 12, dt);
    }
    if (leftKneeRef.current) leftKneeRef.current.rotation.x = THREE.MathUtils.damp(leftKneeRef.current.rotation.x, targetLKneeX, 12, dt);
    if (rightKneeRef.current) rightKneeRef.current.rotation.x = THREE.MathUtils.damp(rightKneeRef.current.rotation.x, targetRKneeX, 12, dt);
    if (leftAnkleRef.current) leftAnkleRef.current.rotation.x = THREE.MathUtils.damp(leftAnkleRef.current.rotation.x, targetLAnkleX, 12, dt);
    if (rightAnkleRef.current) rightAnkleRef.current.rotation.x = THREE.MathUtils.damp(rightAnkleRef.current.rotation.x, targetRAnkleX, 12, dt);

    // Spine
    const bikeSpeedRatio = Math.min(1, Math.abs(visitorSync.bikeState.speed) / 16);
    const baseSpinePitch = onBike
      ? -0.72 - bikeSpeedRatio * 0.07
      : isSeated ? 0.06 : isRunning ? -0.13 : isMoving ? -0.045 : breathe * 0.01;
    const baseSpineYaw = isMoving ? -Math.sin(p) * 0.06 : 0;
    let outSpinePitch = sw > 0.002 && activeSP ? THREE.MathUtils.lerp(baseSpinePitch, activeSP.spinePitch, sw) : baseSpinePitch;
    if (danceW > 0.002 && !isSeated) {
      outSpinePitch = THREE.MathUtils.lerp(outSpinePitch, -0.06 + Math.sin(t * 6.5) * 0.05, danceW);
    }
    const outSpineYaw = sw > 0.002 && activeSP ? THREE.MathUtils.lerp(baseSpineYaw, activeSP.spineYaw, sw) : baseSpineYaw;
    let outSpineRoll = sw > 0.002 && activeSP ? activeSP.spineRoll * sw : 0;
    if (danceW > 0.002 && !isSeated) {
      outSpineRoll = THREE.MathUtils.lerp(outSpineRoll, Math.sin(t * 3.25) * 0.06, danceW);
    }

    if (spineRef.current) {
      spineRef.current.rotation.x = THREE.MathUtils.damp(spineRef.current.rotation.x, outSpinePitch, 11, dt);
      spineRef.current.rotation.y = THREE.MathUtils.damp(spineRef.current.rotation.y, outSpineYaw, 11, dt);
      spineRef.current.rotation.z = THREE.MathUtils.damp(spineRef.current.rotation.z, outSpineRoll, 11, dt);
    }

    // Neck & Head
    let baseHeadPitch = waveW > 0.15 ? 0.04 + Math.sin(t * 4) * 0.02 : Math.sin(t * 0.8) * 0.02;
    let baseHeadYaw = waveW > 0.15 ? -0.08 : Math.sin(t * 0.45 + visitorId.length) * 0.1;
    let baseHeadRoll = -0.05 * waveW;
    if (danceW > 0.002 && !isSeated) {
      baseHeadPitch = THREE.MathUtils.lerp(baseHeadPitch, 0.08 + Math.sin(t * 6.5) * 0.08, danceW);
      baseHeadRoll = THREE.MathUtils.lerp(baseHeadRoll, -Math.sin(t * 3.25) * 0.07, danceW);
    }

    if (neckRef.current) {
      const np = sw > 0.002 && activeSP ? activeSP.neckPitch * sw : 0;
      const ny = sw > 0.002 && activeSP ? activeSP.neckYaw * sw : 0;
      const nr = sw > 0.002 && activeSP ? activeSP.neckRoll * sw : 0;
      neckRef.current.rotation.x = THREE.MathUtils.damp(neckRef.current.rotation.x, np, 12, dt);
      neckRef.current.rotation.y = THREE.MathUtils.damp(neckRef.current.rotation.y, ny, 12, dt);
      neckRef.current.rotation.z = THREE.MathUtils.damp(neckRef.current.rotation.z, nr, 12, dt);
    }

    if (headRef.current) {
      const hp = sw > 0.002 && activeSP ? THREE.MathUtils.lerp(baseHeadPitch, activeSP.headPitch, sw) : baseHeadPitch;
      const hy = sw > 0.002 && activeSP ? THREE.MathUtils.lerp(baseHeadYaw, activeSP.headYaw, sw) : baseHeadYaw;
      const hr = sw > 0.002 && activeSP ? THREE.MathUtils.lerp(baseHeadRoll, activeSP.headRoll, sw) : baseHeadRoll;
      headRef.current.rotation.x = THREE.MathUtils.damp(headRef.current.rotation.x, hp, 12, dt);
      headRef.current.rotation.y = THREE.MathUtils.damp(headRef.current.rotation.y, hy, 12, dt);
      headRef.current.rotation.z = THREE.MathUtils.damp(headRef.current.rotation.z, hr, 12, dt);
    }

    // Arms, Clavicles, Wrists, Fingers & Thumbs
    let lArmX = Math.sin(p) * strideAmp * 0.72;
    let lArmY = 0;
    let lArmZ = 0.08;
    let lElbX = isMoving ? 0.35 : 0.16;
    let lElbY = 0;
    let lElbZ = 0;

    let rArmX = -Math.sin(p) * strideAmp * 0.72;
    let rArmY = 0;
    let rArmZ = -0.08;
    let rElbX = isMoving ? 0.35 : 0.16;
    let rElbY = 0;
    let rElbZ = 0;

    if (onBike && remote.vehicleRole === 'driver') {
      lArmX = 0.92;
      lElbX = 0.4;
      rArmX = 0.92;
      rElbX = 0.4;
    } else if (remote.vehicleRole === 'driver') {
      lArmX = 0.98;
      lElbX = 0.62;
      rArmX = 0.98;
      rElbX = 0.62;
    } else if (remote.vehicleRole === 'passenger' || remote.animState === 'sit') {
      lArmX = 0.42;
      lElbX = 0.98;
      rArmX = 0.42;
      rElbX = 0.98;
    } else if (danceW > 0.002) {
      lArmX = THREE.MathUtils.lerp(lArmX, 1.35 + Math.sin(t * 6.5) * 0.32, danceW);
      lArmZ = THREE.MathUtils.lerp(lArmZ, 0.42 + Math.cos(t * 3.25) * 0.15, danceW);
      lElbX = THREE.MathUtils.lerp(lElbX, 1.25 + Math.sin(t * 6.5 + 0.4) * 0.28, danceW);
      rArmX = THREE.MathUtils.lerp(rArmX, 1.35 - Math.sin(t * 6.5) * 0.32, danceW * (1 - waveW));
      rArmZ = THREE.MathUtils.lerp(rArmZ, -0.42 - Math.cos(t * 3.25) * 0.15, danceW * (1 - waveW));
      rElbX = THREE.MathUtils.lerp(rElbX, 1.25 - Math.sin(t * 6.5 + 0.4) * 0.28, danceW * (1 - waveW));
    }

    rArmX = THREE.MathUtils.lerp(rArmX, 2.04, waveW);
    rArmY = THREE.MathUtils.lerp(rArmY, -0.16, waveW);
    rArmZ = THREE.MathUtils.lerp(rArmZ, 0.42 + Math.sin(t * 8.4) * 0.2, waveW);
    rElbX = THREE.MathUtils.lerp(rElbX, 0.74 + Math.sin(t * 8.4) * 0.15, waveW);

    let lWristX = 0;
    let lWristY = 0;
    let lWristZ = 0;
    let rWristX = 0;
    let rWristY = THREE.MathUtils.lerp(0, 0.85, waveW);
    let rWristZ = THREE.MathUtils.lerp(0, Math.sin(t * 8.4 + 0.55) * 0.24, waveW);
    let lFingerCurl = danceW > 0.002 ? THREE.MathUtils.lerp(0.16, 0.45 + Math.sin(t * 6.5) * 0.2, danceW) : 0.16;
    let rFingerCurl = THREE.MathUtils.lerp(0.16, 0.06, waveW);
    if (danceW > 0.002 && waveW < 0.2) {
      rFingerCurl = THREE.MathUtils.lerp(0.16, 0.45 - Math.sin(t * 6.5) * 0.2, danceW);
    }
    let lThumbCurl = 0.1;
    let rThumbCurl = THREE.MathUtils.lerp(0.1, 0.05, waveW);
    let lClavY = 0;
    let lClavZ = 0;
    let rClavY = THREE.MathUtils.lerp(0, -0.06, waveW);
    let rClavZ = THREE.MathUtils.lerp(0, 0.05, waveW);

    if (sw > 0.002 && activeSP) {
      lArmX = THREE.MathUtils.lerp(lArmX, activeSP.leftArmEuler[0], sw);
      lArmY = THREE.MathUtils.lerp(lArmY, activeSP.leftArmEuler[1], sw);
      lArmZ = THREE.MathUtils.lerp(lArmZ, activeSP.leftArmEuler[2], sw);
      lElbX = THREE.MathUtils.lerp(lElbX, activeSP.leftElbowEuler[0], sw);
      lElbY = THREE.MathUtils.lerp(lElbY, activeSP.leftElbowEuler[1], sw);
      lElbZ = THREE.MathUtils.lerp(lElbZ, activeSP.leftElbowEuler[2], sw);

      rArmX = THREE.MathUtils.lerp(rArmX, activeSP.rightArmEuler[0], sw);
      rArmY = THREE.MathUtils.lerp(rArmY, activeSP.rightArmEuler[1], sw);
      rArmZ = THREE.MathUtils.lerp(rArmZ, activeSP.rightArmEuler[2], sw);
      rElbX = THREE.MathUtils.lerp(rElbX, activeSP.rightElbowEuler[0], sw);
      rElbY = THREE.MathUtils.lerp(rElbY, activeSP.rightElbowEuler[1], sw);
      rElbZ = THREE.MathUtils.lerp(rElbZ, activeSP.rightElbowEuler[2], sw);

      lWristX = THREE.MathUtils.lerp(lWristX, activeSP.leftWristEuler[0], sw);
      lWristY = THREE.MathUtils.lerp(lWristY, activeSP.leftWristEuler[1], sw);
      lWristZ = THREE.MathUtils.lerp(lWristZ, activeSP.leftWristEuler[2], sw);
      rWristX = THREE.MathUtils.lerp(rWristX, activeSP.rightWristEuler[0], sw);
      rWristY = THREE.MathUtils.lerp(rWristY, activeSP.rightWristEuler[1], sw);
      rWristZ = THREE.MathUtils.lerp(rWristZ, activeSP.rightWristEuler[2], sw);

      lFingerCurl = THREE.MathUtils.lerp(lFingerCurl, activeSP.leftFingerCurl, sw);
      rFingerCurl = THREE.MathUtils.lerp(rFingerCurl, activeSP.rightFingerCurl, sw);
      lThumbCurl = THREE.MathUtils.lerp(lThumbCurl, activeSP.leftThumbCurl, sw);
      rThumbCurl = THREE.MathUtils.lerp(rThumbCurl, activeSP.rightThumbCurl, sw);

      lClavY = THREE.MathUtils.lerp(lClavY, activeSP.leftClavicleY, sw);
      lClavZ = THREE.MathUtils.lerp(lClavZ, activeSP.leftClavicleZ, sw);
      rClavY = THREE.MathUtils.lerp(rClavY, activeSP.rightClavicleY, sw);
      rClavZ = THREE.MathUtils.lerp(rClavZ, activeSP.rightClavicleZ, sw);
    }

    if (leftClavicleRef.current) leftClavicleRef.current.rotation.set(0, lClavY, lClavZ);
    if (rightClavicleRef.current) rightClavicleRef.current.rotation.set(0, rClavY, rClavZ);

    if (leftArmRef.current) {
      leftArmRef.current.rotation.x = THREE.MathUtils.damp(leftArmRef.current.rotation.x, lArmX, 12, dt);
      leftArmRef.current.rotation.y = THREE.MathUtils.damp(leftArmRef.current.rotation.y, lArmY, 12, dt);
      leftArmRef.current.rotation.z = THREE.MathUtils.damp(leftArmRef.current.rotation.z, lArmZ, 12, dt);
    }
    if (leftForearmRef.current) {
      leftForearmRef.current.rotation.x = THREE.MathUtils.damp(leftForearmRef.current.rotation.x, lElbX, 12, dt);
      leftForearmRef.current.rotation.y = THREE.MathUtils.damp(leftForearmRef.current.rotation.y, lElbY, 12, dt);
      leftForearmRef.current.rotation.z = THREE.MathUtils.damp(leftForearmRef.current.rotation.z, lElbZ, 12, dt);
    }
    if (leftWristRef.current) leftWristRef.current.rotation.set(lWristX, lWristY, lWristZ);
    if (leftFingersRef.current) leftFingersRef.current.rotation.z = lFingerCurl;
    if (leftThumbRef.current) leftThumbRef.current.rotation.z = 0.22 + lThumbCurl * 0.42;

    if (rightArmRef.current) {
      rightArmRef.current.rotation.x = THREE.MathUtils.damp(rightArmRef.current.rotation.x, rArmX, 12, dt);
      rightArmRef.current.rotation.y = THREE.MathUtils.damp(rightArmRef.current.rotation.y, rArmY, 12, dt);
      rightArmRef.current.rotation.z = THREE.MathUtils.damp(rightArmRef.current.rotation.z, rArmZ, 12, dt);
    }
    if (rightForearmRef.current) {
      rightForearmRef.current.rotation.x = THREE.MathUtils.damp(rightForearmRef.current.rotation.x, rElbX, 12, dt);
      rightForearmRef.current.rotation.y = THREE.MathUtils.damp(rightForearmRef.current.rotation.y, rElbY, 12, dt);
      rightForearmRef.current.rotation.z = THREE.MathUtils.damp(rightForearmRef.current.rotation.z, rElbZ, 12, dt);
    }
    if (rightWristRef.current) rightWristRef.current.rotation.set(rWristX, rWristY, rWristZ);
    if (rightFingersRef.current) rightFingersRef.current.rotation.z = -rFingerCurl;
    if (rightThumbRef.current) rightThumbRef.current.rotation.z = -(0.22 + rThumbCurl * 0.42);

    // Organic blinking + subtle eyelid softening/closing during embrace/kiss + brows/mouth expression
    let blinkClose = 0;
    if (blinkTimerRef.current > 0) {
      blinkTimerRef.current = Math.max(0, blinkTimerRef.current - dt);
      blinkClose = Math.sin((1 - blinkTimerRef.current / 0.16) * Math.PI);
    } else if (t >= nextBlinkRef.current) {
      blinkTimerRef.current = 0.16;
      nextBlinkRef.current = t + 3.0 + Math.random() * 2.8;
    }
    const finalLidClose =
      sw > 0.002 && activeSP ? Math.max(blinkClose, activeSP.eyeCloseTarget * sw) : blinkClose;
    if (leftLidRef.current) leftLidRef.current.scale.y = 0.14 + finalLidClose * 0.96;
    if (rightLidRef.current) rightLidRef.current.scale.y = 0.14 + finalLidClose * 0.96;

    const browLift = sw > 0.002 && activeSP ? activeSP.browLift * sw : waveW * 0.003;
    const browBaseY = 0.203 - AVATAR_HEAD_OFFSET_Y;
    if (leftBrowRef.current) leftBrowRef.current.position.y = browBaseY + browLift;
    if (rightBrowRef.current) rightBrowRef.current.position.y = browBaseY + browLift;

    const smileAmt = sw > 0.002 && activeSP ? activeSP.smileAmount * sw : waveW * 0.7;
    const puckerAmt = sw > 0.002 && activeSP ? activeSP.kissPucker * sw : 0;
    if (mouthRef.current) {
      mouthRef.current.scale.set(
        1 + smileAmt * 0.14 - puckerAmt * 0.22,
        1 - smileAmt * 0.06 + puckerAmt * 0.24,
        1 + puckerAmt * 0.38
      );
      mouthRef.current.position.z = -0.095 - puckerAmt * 0.0045;
    }

    if (scarfTailRef.current) {
      scarfTailRef.current.rotation.x = isMoving ? 0.28 + Math.sin(p * 2) * 0.14 : Math.sin(t * 1.4) * 0.04;
    }
    if (satchelRef.current) {
      satchelRef.current.rotation.z = 0.12 + (isMoving ? Math.sin(p) * 0.06 : 0);
    }
    if (onBike && remote.vehicleRole === 'driver' && rootRef.current) {
      const bikeSteer = visitorSync.bikeState.steer;
      const lean = bikeSteer * bikeSpeedRatio * 0.12;
      if (pelvisRef.current) pelvisRef.current.rotation.z = lean * 0.35;
      if (spineRef.current) spineRef.current.rotation.z = lean;
      rootRef.current.updateWorldMatrix(true, true);
      const blend = 1 - Math.exp(-18 * dt);
      if (leftArmRef.current && leftForearmRef.current && bikeLeftHandAnchorRef.current) {
        aimTwoBoneLimb(
          leftArmRef.current,
          leftForearmRef.current,
          bikeLeftHandAnchorRef.current,
          AVATAR_UPPER_ARM_LEN,
          AVATAR_FOREARM_LEN,
          -1,
          blend
        );
      }
      if (rightArmRef.current && rightForearmRef.current && bikeRightHandAnchorRef.current) {
        aimTwoBoneLimb(
          rightArmRef.current,
          rightForearmRef.current,
          bikeRightHandAnchorRef.current,
          AVATAR_UPPER_ARM_LEN,
          AVATAR_FOREARM_LEN,
          1,
          blend
        );
      }
      if (leftHipRef.current && leftKneeRef.current && bikeLeftFootAnchorRef.current) {
        aimTwoBoneLimb(
          leftHipRef.current,
          leftKneeRef.current,
          bikeLeftFootAnchorRef.current,
          AVATAR_THIGH_LEN,
          AVATAR_SHIN_LEN,
          -1,
          blend
        );
      }
      if (rightHipRef.current && rightKneeRef.current && bikeRightFootAnchorRef.current) {
        aimTwoBoneLimb(
          rightHipRef.current,
          rightKneeRef.current,
          bikeRightFootAnchorRef.current,
          AVATAR_THIGH_LEN,
          AVATAR_SHIN_LEN,
          1,
          blend
        );
      }
    }
  });

  const hideInCarShadow = initial.vehicleRole === 'driver' || initial.vehicleRole === 'passenger';

  return (
    <group ref={rootRef} position={[initial.x, initial.y, initial.z]} rotation={[0, initial.yaw, 0]}>
      {!hideInCarShadow && (
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.015, 0]}>
          <planeGeometry args={[0.92, 0.92]} />
          <meshBasicMaterial map={shadowTex} transparent opacity={0.62} depthWrite={false} />
        </mesh>
      )}

      <VisitorAvatarMesh
        appearance={initial.appearance}
        rig={{
          pelvisRef,
          spineRef,
          neckRef,
          headRef,
          leftClavicleRef,
          rightClavicleRef,
          leftArmRef,
          leftForearmRef,
          leftWristRef,
          leftFingersRef,
          leftThumbRef,
          rightArmRef,
          rightForearmRef,
          rightWristRef,
          rightFingersRef,
          rightThumbRef,
          leftHipRef,
          leftKneeRef,
          leftAnkleRef,
          rightHipRef,
          rightKneeRef,
          rightAnkleRef,
          leftLidRef,
          rightLidRef,
          leftBrowRef,
          rightBrowRef,
          mouthRef,
          satchelRef,
          scarfTailRef,
        }}
      />
      <group
        ref={bikeHandTargetsRef}
        name="remoteBikeHandTargets"
        position={[
          SUPERBIKE_RIDER_POINTS.handlebar[0] - SUPERBIKE_RIDER_POINTS.driverSeat[0],
          SUPERBIKE_RIDER_POINTS.handlebar[1],
          SUPERBIKE_RIDER_POINTS.handlebar[2] - SUPERBIKE_RIDER_POINTS.driverSeat[2],
        ]}
      >
        <group ref={bikeLeftHandAnchorRef} name="remoteBikeLeftHandAnchor" position={SUPERBIKE_RIDER_POINTS.leftGrip} />
        <group ref={bikeRightHandAnchorRef} name="remoteBikeRightHandAnchor" position={SUPERBIKE_RIDER_POINTS.rightGrip} />
      </group>
      <group
        ref={bikeLeftFootAnchorRef}
        name="remoteBikeLeftFootAnchor"
        position={[
          SUPERBIKE_RIDER_POINTS.leftFootAnchor[0],
          SUPERBIKE_RIDER_POINTS.leftFootAnchor[1],
          SUPERBIKE_RIDER_POINTS.leftFootAnchor[2] - SUPERBIKE_RIDER_POINTS.driverSeat[2],
        ]}
      />
      <group
        ref={bikeRightFootAnchorRef}
        name="remoteBikeRightFootAnchor"
        position={[
          SUPERBIKE_RIDER_POINTS.rightFootAnchor[0],
          SUPERBIKE_RIDER_POINTS.rightFootAnchor[1],
          SUPERBIKE_RIDER_POINTS.rightFootAnchor[2] - SUPERBIKE_RIDER_POINTS.driverSeat[2],
        ]}
      />

      {/* Crisp floating display name sprite (zero React portal root / zero DOM overhead) */}
      <sprite
        ref={labelSpriteRef}
        visible={showNameplate}
        position={[0, 2.02, 0]}
        scale={[
          0.22 * (dndActiveRef.current ? nameBadges.busy.aspect : nameBadges.normal.aspect),
          0.22,
          1,
        ]}
      >
        <spriteMaterial
          ref={labelMatRef}
          map={dndActiveRef.current ? nameBadges.busy.texture : nameBadges.normal.texture}
          transparent
          depthWrite={false}
          sizeAttenuation
        />
      </sprite>
    </group>
  );
}

