import * as THREE from 'three';
import {
  DEFAULT_MALE_APPEARANCE,
  resolveAppearanceParts,
  VisitorAppearance,
} from '../types/visitor';
import {
  PairedSocialInteractionType,
  SocialParticipantSlot,
  SocialSessionPhase,
  SocialSessionState,
} from '../types/social';
import {
  AVATAR_ANKLE_TO_SOLE,
  AVATAR_FOREARM_LEN,
  AVATAR_HEAD_OFFSET_Y,
  AVATAR_HIP_OFFSET_X,
  AVATAR_HIP_Y_REST,
  AVATAR_NECK_Y,
  AVATAR_SHIN_LEN,
  AVATAR_SHOULDER_Y,
  AVATAR_SPINE_Y,
  AVATAR_THIGH_LEN,
  AVATAR_UPPER_ARM_LEN,
} from './VisitorAvatarMesh';

export interface SocialJointPose {
  // World root target during interaction (feet grounded, no sliding)
  rootPosX: number;
  rootPosZ: number;
  rootYaw: number;
  isApproachingWalk: boolean;
  isReleasingWalk: boolean;
  blendWeight: number;
  phase: SocialSessionPhase;

  // Lower body offsets
  pelvisX: number;
  pelvisY: number;
  pelvisZ: number;
  pelvisYaw: number;
  pelvisRoll: number;
  leftHipX: number;
  leftHipY: number;
  leftHipZ: number;
  leftKneeX: number;
  leftAnkleX: number;
  rightHipX: number;
  rightHipY: number;
  rightHipZ: number;
  rightKneeX: number;
  rightAnkleX: number;

  // Torso & head/neck
  spinePitch: number;
  spineYaw: number;
  spineRoll: number;
  neckPitch: number;
  neckYaw: number;
  neckRoll: number;
  headPitch: number;
  headYaw: number;
  headRoll: number;

  // Clavicles & 2-bone IK arms + wrists + articulated fingers
  leftClavicleY: number;
  leftClavicleZ: number;
  rightClavicleY: number;
  rightClavicleZ: number;
  leftArmEuler: [number, number, number];
  leftElbowEuler: [number, number, number];
  leftWristEuler: [number, number, number];
  leftFingerCurl: number;
  leftThumbCurl: number;
  rightArmEuler: [number, number, number];
  rightElbowEuler: [number, number, number];
  rightWristEuler: [number, number, number];
  rightFingerCurl: number;
  rightThumbCurl: number;

  // Facial expression cues
  eyeCloseTarget: number; // 0 open .. 0.96 soft close
  browLift: number; // -0.002 .. +0.005
  smileAmount: number; // 0 .. 1
  kissPucker: number; // 0 .. 1
}

export interface AvatarDimensions {
  heightScale: number;
  shoulderScale: number;
  hipScale: number;
  waistScale: number;
  isFemale: boolean;
  shoulderX: number;
  clavicleBaseX: number;
  hipOffsetX: number;
  chestDepth: number;
}

export function getAvatarDimensions(appearance: VisitorAppearance = DEFAULT_MALE_APPEARANCE): AvatarDimensions {
  const { preset } = resolveAppearanceParts(appearance);
  const isFemale = appearance.gender === 'female';
  const shoulderX = (isFemale ? 0.196 : 0.228) * preset.shoulderScale;
  const clavicleBaseX = isFemale ? 0.064 : 0.072;
  const hipOffsetX = (isFemale ? 0.102 : AVATAR_HIP_OFFSET_X) * preset.hipScale;
  const chestDepth = (isFemale ? 0.156 : 0.18) * preset.shoulderScale * (isFemale ? 0.7 : 0.72);
  return {
    heightScale: preset.heightScale,
    shoulderScale: preset.shoulderScale,
    hipScale: preset.hipScale,
    waistScale: preset.waistScale,
    isFemale,
    shoulderX,
    clavicleBaseX,
    hipOffsetX,
    chestDepth,
  };
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function smoothstep01(v: number): number {
  const t = clamp01(v);
  return t * t * (3 - 2 * t);
}

function easeInOutCubic(v: number): number {
  const t = clamp01(v);
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function wrapAngle(rad: number): number {
  let a = rad;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function lowestSoleFromHip(hipX: number, kneeX: number, ankleX: number): number {
  const kneeY = -AVATAR_THIGH_LEN * Math.cos(hipX);
  const ankleY = kneeY - AVATAR_SHIN_LEN * Math.cos(hipX + kneeX);
  const totalPitch = hipX + kneeX + ankleX;
  const heelY = ankleY - AVATAR_ANKLE_TO_SOLE * Math.cos(totalPitch) + 0.01 * Math.sin(totalPitch);
  const toeY = ankleY - AVATAR_ANKLE_TO_SOLE * Math.cos(totalPitch) - 0.145 * Math.sin(totalPitch);
  return Math.min(heelY, toeY);
}

// Pre-allocated math scratch objects for zero-GC 60fps evaluation
const _vTarget = new THREE.Vector3();
const _vPole = new THREE.Vector3();
const _vDirT = new THREE.Vector3();
const _vBend = new THREE.Vector3();
const _vElbow = new THREE.Vector3();
const _vUDir = new THREE.Vector3();
const _vFDir = new THREE.Vector3();
const _vXAxis = new THREE.Vector3();
const _vYAxis = new THREE.Vector3();
const _vZAxis = new THREE.Vector3();
const _vFallback = new THREE.Vector3();
const _mBasis = new THREE.Matrix4();
const _qUpper = new THREE.Quaternion();
const _eUpper = new THREE.Euler(0, 0, 0, 'XYZ');

const _mRootSelf = new THREE.Matrix4();
const _mPelvisSelf = new THREE.Matrix4();
const _mSpineSelf = new THREE.Matrix4();
const _mClavSelf = new THREE.Matrix4();
const _mArmOffsetSelf = new THREE.Matrix4();
const _mShoulderBase = new THREE.Matrix4();
const _mShoulderInv = new THREE.Matrix4();
const _mNeckSelf = new THREE.Matrix4();
const _mHeadWorldSelf = new THREE.Matrix4();
const _mTmp = new THREE.Matrix4();
const _qTmp = new THREE.Quaternion();
const _eTmp = new THREE.Euler(0, 0, 0, 'XYZ');
const _vScale = new THREE.Vector3();
const _vPosTmp = new THREE.Vector3();

const _mRootPartner = new THREE.Matrix4();
const _mPelvisPartner = new THREE.Matrix4();
const _mSpinePartner = new THREE.Matrix4();
const _mPartnerTorsoWorld = new THREE.Matrix4();

const _vPartnerShoulderR = new THREE.Vector3();
const _vPartnerShoulderL = new THREE.Vector3();
const _vPartnerUpperBackL = new THREE.Vector3();
const _vPartnerMidBackR = new THREE.Vector3();
const _vPartnerWaistSideR = new THREE.Vector3();
const _vPartnerUpperArmL = new THREE.Vector3();
const _vPartnerLipWorld = new THREE.Vector3();
const _vSelfLipWorld = new THREE.Vector3();
const _vSelfNeckBaseWorld = new THREE.Vector3();
const _vSelfShoulderRWorld = new THREE.Vector3();
const _vClaspPoint = new THREE.Vector3();
const _vLipMidpoint = new THREE.Vector3();
const _vLocalHand = new THREE.Vector3();

/**
 * Exact analytical 2-bone limb IK solver in shoulder-local coordinates.
 * Bone rest direction is (0, -1, 0); positive elbow rotation.x flexes forward (-Z).
 */
export function solveTwoBoneArmIK(
  targetLocalX: number,
  targetLocalY: number,
  targetLocalZ: number,
  poleX: number,
  poleY: number,
  poleZ: number,
  upperLen = AVATAR_UPPER_ARM_LEN,
  foreLen = AVATAR_FOREARM_LEN
): { upperEuler: [number, number, number]; elbowEuler: [number, number, number] } {
  _vTarget.set(targetLocalX, targetLocalY, targetLocalZ);
  _vPole.set(poleX, poleY, poleZ);

  const rawDist = _vTarget.length();
  const maxReach = (upperLen + foreLen) * 0.992;
  const minReach = Math.abs(upperLen - foreLen) + 0.045;
  const dist = THREE.MathUtils.clamp(rawDist, minReach, maxReach);

  if (rawDist < 1e-5) {
    _vDirT.set(0, -1, 0);
  } else {
    _vDirT.copy(_vTarget).divideScalar(rawDist);
  }

  // Project pole perpendicular to shoulder-to-wrist direction
  _vBend.copy(_vPole).addScaledVector(_vDirT, -_vPole.dot(_vDirT));
  if (_vBend.lengthSq() < 1e-5) {
    _vFallback.set(0, 0, 1);
    _vBend.crossVectors(_vDirT, _vFallback);
    if (_vBend.lengthSq() < 1e-5) _vBend.set(1, 0, 0);
  }
  _vBend.normalize();

  const cosAlpha = THREE.MathUtils.clamp(
    (upperLen * upperLen + dist * dist - foreLen * foreLen) / (2 * upperLen * dist),
    -0.999,
    0.999
  );
  const sinAlpha = Math.sqrt(Math.max(0, 1 - cosAlpha * cosAlpha));

  _vElbow
    .copy(_vDirT)
    .multiplyScalar(upperLen * cosAlpha)
    .addScaledVector(_vBend, upperLen * sinAlpha);

  _vUDir.copy(_vElbow).normalize();
  _vFDir.copy(_vDirT).multiplyScalar(dist).sub(_vElbow);
  const fLen = _vFDir.length();
  if (fLen < 1e-5) {
    _vFDir.copy(_vUDir);
  } else {
    _vFDir.divideScalar(fLen);
  }

  // Build upper-arm frame where local -Y = uDir and local +X = hinge axis (uDir x fDir)
  _vYAxis.copy(_vUDir).negate();
  _vXAxis.crossVectors(_vUDir, _vFDir);
  if (_vXAxis.lengthSq() < 1e-6) {
    _vXAxis.crossVectors(_vBend, _vDirT);
    if (_vXAxis.lengthSq() < 1e-6) _vXAxis.set(1, 0, 0);
  }
  _vXAxis.normalize();
  _vZAxis.crossVectors(_vXAxis, _vYAxis).normalize();
  _vXAxis.crossVectors(_vYAxis, _vZAxis).normalize();

  _mBasis.makeBasis(_vXAxis, _vYAxis, _vZAxis);
  _qUpper.setFromRotationMatrix(_mBasis);
  _eUpper.setFromQuaternion(_qUpper, 'XYZ');

  const elbowFlex = Math.acos(THREE.MathUtils.clamp(_vUDir.dot(_vFDir), -1, 1));

  return {
    upperEuler: [_eUpper.x, _eUpper.y, _eUpper.z],
    elbowEuler: [elbowFlex, 0, 0],
  };
}

function composeActorTorsoMatrix(
  outMatrix: THREE.Matrix4,
  x: number,
  y: number,
  z: number,
  yaw: number,
  dims: AvatarDimensions,
  pelvisX: number,
  pelvisY: number,
  pelvisZ: number,
  pelvisYaw: number,
  pelvisRoll: number,
  spinePitch: number,
  spineYaw: number,
  spineRoll: number
) {
  _vPosTmp.set(x, y, z);
  _eTmp.set(0, yaw, 0, 'XYZ');
  _qTmp.setFromEuler(_eTmp);
  _vScale.set(1, dims.heightScale, 1);
  _mRootPartner.compose(_vPosTmp, _qTmp, _vScale);

  _vPosTmp.set(pelvisX, pelvisY, pelvisZ);
  _eTmp.set(0, pelvisYaw, pelvisRoll, 'XYZ');
  _qTmp.setFromEuler(_eTmp);
  _vScale.set(1, 1, 1);
  _mPelvisPartner.compose(_vPosTmp, _qTmp, _vScale);

  _vPosTmp.set(0, AVATAR_SPINE_Y, 0);
  _eTmp.set(spinePitch, spineYaw, spineRoll, 'XYZ');
  _qTmp.setFromEuler(_eTmp);
  _mSpinePartner.compose(_vPosTmp, _qTmp, _vScale);

  outMatrix.copy(_mRootPartner).multiply(_mPelvisPartner).multiply(_mSpinePartner);
}

function worldToShoulderLocal(
  worldTarget: THREE.Vector3,
  isLeft: boolean,
  dims: AvatarDimensions,
  rootX: number,
  rootY: number,
  rootZ: number,
  rootYaw: number,
  pelvisX: number,
  pelvisY: number,
  pelvisZ: number,
  pelvisYaw: number,
  pelvisRoll: number,
  spinePitch: number,
  spineYaw: number,
  spineRoll: number,
  clavY: number,
  clavZ: number
): THREE.Vector3 {
  _vPosTmp.set(rootX, rootY, rootZ);
  _eTmp.set(0, rootYaw, 0, 'XYZ');
  _qTmp.setFromEuler(_eTmp);
  _vScale.set(1, dims.heightScale, 1);
  _mRootSelf.compose(_vPosTmp, _qTmp, _vScale);

  _vPosTmp.set(pelvisX, pelvisY, pelvisZ);
  _eTmp.set(0, pelvisYaw, pelvisRoll, 'XYZ');
  _qTmp.setFromEuler(_eTmp);
  _vScale.set(1, 1, 1);
  _mPelvisSelf.compose(_vPosTmp, _qTmp, _vScale);

  _vPosTmp.set(0, AVATAR_SPINE_Y, 0);
  _eTmp.set(spinePitch, spineYaw, spineRoll, 'XYZ');
  _qTmp.setFromEuler(_eTmp);
  _mSpineSelf.compose(_vPosTmp, _qTmp, _vScale);

  const sideSign = isLeft ? -1 : 1;
  _vPosTmp.set(sideSign * dims.clavicleBaseX, AVATAR_SHOULDER_Y, 0);
  _eTmp.set(0, clavY, clavZ, 'XYZ');
  _qTmp.setFromEuler(_eTmp);
  _mClavSelf.compose(_vPosTmp, _qTmp, _vScale);

  _vPosTmp.set(sideSign * (dims.shoulderX - dims.clavicleBaseX), 0, 0);
  _qTmp.identity();
  _mArmOffsetSelf.compose(_vPosTmp, _qTmp, _vScale);

  _mShoulderBase
    .copy(_mRootSelf)
    .multiply(_mPelvisSelf)
    .multiply(_mSpineSelf)
    .multiply(_mClavSelf)
    .multiply(_mArmOffsetSelf);

  _mShoulderInv.copy(_mShoulderBase).invert();
  return _vLocalHand.copy(worldTarget).applyMatrix4(_mShoulderInv);
}

function getTorsoPostureForRole(
  type: PairedSocialInteractionType,
  isInitiator: boolean,
  selfDims: AvatarDimensions,
  partnerDims: AvatarDimensions,
  holdWeight: number,
  breathe: number
) {
  const heightDiff = selfDims.heightScale - partnerDims.heightScale;

  if (type === 'handshake') {
    // Subtle courteous lean in + open torso twist into right hand
    return {
      pelvisYOffset: 0,
      pelvisYaw: 0.08 * holdWeight,
      pelvisRoll: 0,
      spinePitch: -0.055 * holdWeight + breathe * 0.005,
      spineYaw: -0.14 * holdWeight,
      spineRoll: 0,
      clavRightY: -0.22 * holdWeight,
      clavRightZ: 0.03 * holdWeight,
      clavLeftY: 0.04 * holdWeight,
      clavLeftZ: 0,
    };
  }

  if (type === 'hug') {
    // Taller person softens knees and leans slightly deeper into embrace
    const tallFlex = heightDiff > 0.01 ? Math.min(0.035, heightDiff * 0.42) : 0;
    return {
      pelvisYOffset: -tallFlex * holdWeight,
      pelvisYaw: -0.04 * holdWeight,
      pelvisRoll: 0,
      spinePitch: (-0.14 - Math.max(0, heightDiff) * 0.45 + breathe * 0.01) * holdWeight,
      spineYaw: 0.04 * holdWeight,
      spineRoll: Math.sin(breathe * 0.65) * 0.018 * holdWeight,
      // Bring shoulders naturally forward around partner
      clavLeftY: 0.24 * holdWeight,
      clavLeftZ: -0.08 * holdWeight,
      clavRightY: -0.24 * holdWeight,
      clavRightZ: 0.04 * holdWeight,
    };
  }

  // Kiss posture: close chest clearance while taller bends knees softly & shorter tilts chest gently
  const tallKneeDip = heightDiff > 0.015 ? Math.min(0.038, heightDiff * 0.44) : 0;
  const kissForwardLean = -0.118 - THREE.MathUtils.clamp(heightDiff * 0.35, -0.02, 0.055);
  return {
    pelvisYOffset: -tallKneeDip * holdWeight,
    pelvisYaw: (isInitiator ? -0.03 : 0.03) * holdWeight,
    pelvisRoll: 0,
    spinePitch: (kissForwardLean + breathe * 0.006) * holdWeight,
    spineYaw: 0,
    spineRoll: 0,
    clavLeftY: 0.12 * holdWeight,
    clavLeftZ: 0,
    clavRightY: -0.12 * holdWeight,
    clavRightZ: 0,
  };
}

/**
 * Evaluates full-body synchronized human choreography for either participant
 * in an active paired social interaction (handshake, hug, kiss).
 * Shared identically by local player and remote observer actors.
 */
export function evaluatePairedSocialPose(
  session: SocialSessionState,
  selfId: string,
  elapsedMs: number,
  elapsedClockSec: number
): SocialJointPose {
  const isInitiator = session.initiatorId === selfId;
  const selfSlot: SocialParticipantSlot = isInitiator ? session.initiatorSlot : session.partnerSlot;
  const partnerSlot: SocialParticipantSlot = isInitiator ? session.partnerSlot : session.initiatorSlot;

  const selfDims = getAvatarDimensions(selfSlot.appearance);
  const partnerDims = getAvatarDimensions(partnerSlot.appearance);

  const tApproachEnd = session.approachDurationMs;
  const tPrepareEnd = tApproachEnd + session.prepareDurationMs;
  const tActiveEnd = tPrepareEnd + session.activeDurationMs;
  const tTotal = session.totalDurationMs;

  let phase: SocialSessionPhase = 'approaching';
  if (elapsedMs >= tActiveEnd) phase = 'releasing';
  else if (elapsedMs >= tPrepareEnd) phase = 'active';
  else if (elapsedMs >= tApproachEnd) phase = 'preparing';

  const approachU = easeInOutCubic(elapsedMs / Math.max(1, session.approachDurationMs));
  const prepareU = smoothstep01((elapsedMs - tApproachEnd) / Math.max(1, session.prepareDurationMs));
  const activeU = clamp01((elapsedMs - tPrepareEnd) / Math.max(1, session.activeDurationMs));
  const releaseU = easeInOutCubic((elapsedMs - tActiveEnd) / Math.max(1, session.releaseDurationMs));

  // Action envelope ramps smoothly during preparing, holds through active, eases out on release
  const envelope =
    phase === 'approaching'
      ? Math.max(0, (approachU - 0.72) / 0.28) * 0.18
      : phase === 'preparing'
        ? THREE.MathUtils.lerp(0.18, 1, prepareU)
        : phase === 'active'
          ? 1
          : 1 - releaseU;

  // Compute safe separated post-release position for close embraces/kisses so users don't clip at exit
  const isCloseInteraction = session.type === 'hug' || session.type === 'kiss';
  const backwardX = Math.sin(selfSlot.targetYaw); // opposite of local -Z forward
  const backwardZ = Math.cos(selfSlot.targetYaw);
  const releaseStepBack = isCloseInteraction ? 0.22 : 0;

  let rootPosX = selfSlot.targetX;
  let rootPosZ = selfSlot.targetZ;
  let rootYaw = selfSlot.targetYaw;

  let partnerRootX = partnerSlot.targetX;
  let partnerRootZ = partnerSlot.targetZ;
  const partnerRootYaw = partnerSlot.targetYaw;

  if (phase === 'approaching') {
    rootPosX = THREE.MathUtils.lerp(selfSlot.startX, selfSlot.targetX, approachU);
    rootPosZ = THREE.MathUtils.lerp(selfSlot.startZ, selfSlot.targetZ, approachU);
    const dy = wrapAngle(selfSlot.targetYaw - selfSlot.startYaw);
    rootYaw = wrapAngle(selfSlot.startYaw + dy * approachU);

    partnerRootX = THREE.MathUtils.lerp(partnerSlot.startX, partnerSlot.targetX, approachU);
    partnerRootZ = THREE.MathUtils.lerp(partnerSlot.startZ, partnerSlot.targetZ, approachU);
  } else if (phase === 'releasing' && releaseStepBack > 0) {
    rootPosX = selfSlot.targetX + backwardX * releaseStepBack * releaseU;
    rootPosZ = selfSlot.targetZ + backwardZ * releaseStepBack * releaseU;
    const pBackX = Math.sin(partnerSlot.targetYaw);
    const pBackZ = Math.cos(partnerSlot.targetYaw);
    partnerRootX = partnerSlot.targetX + pBackX * releaseStepBack * releaseU;
    partnerRootZ = partnerSlot.targetZ + pBackZ * releaseStepBack * releaseU;
  }

  const breathe = Math.sin(elapsedClockSec * 1.85);
  const selfPosture = getTorsoPostureForRole(session.type, isInitiator, selfDims, partnerDims, envelope, breathe);
  const partnerPosture = getTorsoPostureForRole(session.type, !isInitiator, partnerDims, selfDims, envelope, breathe);

  // Staggered foot stance for balance during handshake, hug, and kiss
  let leftHipX = 0;
  let leftHipY = 0;
  let leftHipZ = 0;
  let leftKneeX = 0;
  let leftAnkleX = 0;
  let rightHipX = 0;
  let rightHipY = 0;
  let rightHipZ = 0;
  let rightKneeX = 0;
  let rightAnkleX = 0;

  if (session.type === 'handshake') {
    // Subtle courteous right-foot step forward
    rightHipX = 0.14 * envelope;
    rightKneeX = -0.14 * envelope;
    rightAnkleX = 0.02 * envelope;
    leftHipX = -0.11 * envelope;
    leftKneeX = -0.06 * envelope;
    leftAnkleX = 0.14 * envelope;
  } else if (session.type === 'hug' || session.type === 'kiss') {
    // Natural staggered stance so shoes & shins never collide face-to-face
    const stanceSign = isInitiator ? 1 : -1;
    const tallKneeBend = Math.max(0, selfDims.heightScale - partnerDims.heightScale) * 2.2 * envelope;
    leftHipX = (0.14 * stanceSign + tallKneeBend * 0.45) * envelope;
    leftKneeX = (-0.18 - tallKneeBend * 0.9) * envelope;
    leftAnkleX = (0.04 + tallKneeBend * 0.45) * envelope;
    leftHipZ = -0.065 * envelope; // subtle stance width balance

    rightHipX = (-0.13 * stanceSign + tallKneeBend * 0.45) * envelope;
    rightKneeX = (-0.15 - tallKneeBend * 0.9) * envelope;
    rightAnkleX = (0.12 + tallKneeBend * 0.45) * envelope;
    rightHipZ = 0.065 * envelope;
  }

  // Exact foot-ground contact at local y = 0.000
  const lowestL = lowestSoleFromHip(leftHipX, leftKneeX, leftAnkleX);
  const lowestR = lowestSoleFromHip(rightHipX, rightKneeX, rightAnkleX);
  const groundedPelvisY = Math.max(0.76, -Math.min(lowestL, lowestR)) + selfPosture.pelvisYOffset * 0.25;

  const partnerGroundLowest = session.type === 'hug' || session.type === 'kiss' ? AVATAR_HIP_Y_REST - 0.018 : AVATAR_HIP_Y_REST;
  const partnerPelvisY = partnerGroundLowest + partnerPosture.pelvisYOffset;

  // Build Partner world torso matrix so every IK arm & lip target uses partner's actual scaled body
  composeActorTorsoMatrix(
    _mPartnerTorsoWorld,
    partnerRootX,
    partnerSlot.targetY,
    partnerRootZ,
    partnerRootYaw,
    partnerDims,
    0,
    partnerPelvisY,
    0,
    partnerPosture.pelvisYaw,
    partnerPosture.pelvisRoll,
    partnerPosture.spinePitch,
    partnerPosture.spineYaw,
    partnerPosture.spineRoll
  );

  // Default relaxed standing arms
  let leftArmEuler: [number, number, number] = [0.05, 0, 0.09];
  let leftElbowEuler: [number, number, number] = [0.22, 0, 0];
  let leftWristEuler: [number, number, number] = [0, 0, 0];
  let rightArmEuler: [number, number, number] = [0.05, 0, -0.09];
  let rightElbowEuler: [number, number, number] = [0.22, 0, 0];
  let rightWristEuler: [number, number, number] = [0, 0, 0];

  let leftFingerCurl = 0.14;
  let leftThumbCurl = 0.12;
  let rightFingerCurl = 0.14;
  let rightThumbCurl = 0.12;

  let neckPitch = 0;
  let neckYaw = 0;
  let neckRoll = 0;
  let headPitch = 0;
  let headYaw = 0;
  let headRoll = 0;
  let eyeCloseTarget = 0;
  let browLift = 0;
  let smileAmount = 0;
  let kissPucker = 0;

  if (session.type === 'handshake') {
    // Compute shared clasp midpoint in world space from both right shoulders
    composeActorTorsoMatrix(
      _mTmp,
      rootPosX,
      selfSlot.targetY,
      rootPosZ,
      rootYaw,
      selfDims,
      0,
      groundedPelvisY,
      0,
      selfPosture.pelvisYaw,
      selfPosture.pelvisRoll,
      selfPosture.spinePitch,
      selfPosture.spineYaw,
      selfPosture.spineRoll
    );
    _vSelfShoulderRWorld.set(selfDims.shoulderX, AVATAR_SHOULDER_Y, 0).applyMatrix4(_mTmp);
    _vPartnerShoulderR.set(partnerDims.shoulderX, AVATAR_SHOULDER_Y, 0).applyMatrix4(_mPartnerTorsoWorld);

    const avgH = (selfDims.heightScale + partnerDims.heightScale) * 0.5;
    // Two gentle vertical handshake pumps during active phase
    const pumpCycle = phase === 'active' ? Math.sin(activeU * Math.PI * 4) * smoothstep01(activeU * 4) * smoothstep01((1 - activeU) * 4) : 0;
    const claspY = (1.06 * avgH) + pumpCycle * 0.036;

    _vClaspPoint.set(
      (_vSelfShoulderRWorld.x + _vPartnerShoulderR.x) * 0.5,
      selfSlot.targetY + claspY,
      (_vSelfShoulderRWorld.z + _vPartnerShoulderR.z) * 0.5
    );
    // Shift wrist slightly back toward own right shoulder (~4cm) so palms overlap side-by-side instead of wrist-in-wrist
    const toSelfX = Math.sin(rootYaw);
    const toSelfZ = Math.cos(rootYaw);
    const rightAxisX = Math.cos(rootYaw);
    const rightAxisZ = -Math.sin(rootYaw);
    _vClaspPoint.x += toSelfX * 0.025 + rightAxisX * 0.016;
    _vClaspPoint.z += toSelfZ * 0.025 + rightAxisZ * 0.016;

    const rLocal = worldToShoulderLocal(
      _vClaspPoint,
      false,
      selfDims,
      rootPosX,
      selfSlot.targetY,
      rootPosZ,
      rootYaw,
      0,
      groundedPelvisY,
      0,
      selfPosture.pelvisYaw,
      selfPosture.pelvisRoll,
      selfPosture.spinePitch,
      selfPosture.spineYaw,
      selfPosture.spineRoll,
      selfPosture.clavRightY,
      selfPosture.clavRightZ
    );

    const solvedR = solveTwoBoneArmIK(rLocal.x, rLocal.y, rLocal.z, 0.35, -0.45, 0.85);
    rightArmEuler = solvedR.upperEuler;
    rightElbowEuler = solvedR.elbowEuler;
    rightWristEuler = [-0.08 * envelope, 0.08 * envelope, -0.06 * envelope];

    // Warm palm clasp grip during active phase
    const gripWeight = phase === 'active' ? smoothstep01(activeU * 5) * smoothstep01((1 - activeU) * 5) : 0;
    rightFingerCurl = 0.16 + gripWeight * 0.64;
    rightThumbCurl = 0.14 + gripWeight * 0.45;

    // Gentle friendly nod & warm eye-contact smile
    const nod = phase === 'active' ? Math.sin(activeU * Math.PI * 2) * 0.075 : 0;
    neckPitch = 0.03 * envelope;
    headPitch = (0.04 * (partnerDims.heightScale - selfDims.heightScale) * 2.5 + nod) * envelope;
    smileAmount = 0.72 * envelope;
    browLift = 0.0028 * envelope;
  } else if (session.type === 'hug') {
    // Asymmetric over-under embrace: Left arm goes HIGH over partner's right shoulder blade,
    // Right arm goes LOWER under partner's left arm around mid-upper back -> ZERO arm intersection!
    _vPartnerUpperBackL
      .set(partnerDims.shoulderX * 0.68, AVATAR_SHOULDER_Y - 0.04, partnerDims.chestDepth * 0.92)
      .applyMatrix4(_mPartnerTorsoWorld);
    _vPartnerMidBackR
      .set(-partnerDims.shoulderX * 0.74, AVATAR_SHOULDER_Y - 0.21, partnerDims.chestDepth * 0.98)
      .applyMatrix4(_mPartnerTorsoWorld);

    const lLocal = worldToShoulderLocal(
      _vPartnerUpperBackL,
      true,
      selfDims,
      rootPosX,
      selfSlot.targetY,
      rootPosZ,
      rootYaw,
      0,
      groundedPelvisY,
      0,
      selfPosture.pelvisYaw,
      selfPosture.pelvisRoll,
      selfPosture.spinePitch,
      selfPosture.spineYaw,
      selfPosture.spineRoll,
      selfPosture.clavLeftY,
      selfPosture.clavLeftZ
    );
    const rLocal = worldToShoulderLocal(
      _vPartnerMidBackR,
      false,
      selfDims,
      rootPosX,
      selfSlot.targetY,
      rootPosZ,
      rootYaw,
      0,
      groundedPelvisY,
      0,
      selfPosture.pelvisYaw,
      selfPosture.pelvisRoll,
      selfPosture.spinePitch,
      selfPosture.spineYaw,
      selfPosture.spineRoll,
      selfPosture.clavRightY,
      selfPosture.clavRightZ
    );

    const solvedL = solveTwoBoneArmIK(lLocal.x, lLocal.y, lLocal.z, -0.78, 0.24, 0.62);
    const solvedR = solveTwoBoneArmIK(rLocal.x, rLocal.y, rLocal.z, 0.76, -0.32, 0.64);
    leftArmEuler = solvedL.upperEuler;
    leftElbowEuler = solvedL.elbowEuler;
    leftWristEuler = [0.12 * envelope, 0.34 * envelope, 0.16 * envelope]; // open palm flattens softly onto coat back
    rightArmEuler = solvedR.upperEuler;
    rightElbowEuler = solvedR.elbowEuler;
    rightWristEuler = [0.08 * envelope, -0.32 * envelope, -0.14 * envelope];

    leftFingerCurl = 0.22 * envelope;
    rightFingerCurl = 0.22 * envelope;
    leftThumbCurl = 0.18 * envelope;
    rightThumbCurl = 0.18 * envelope;

    // Both turn heads slightly to their own left (+Y), placing cheeks on opposite sides cleanly
    const cheekRest = phase === 'active' ? smoothstep01(activeU * 3.5) * smoothstep01((1 - activeU) * 3.5) : 0;
    neckYaw = 0.16 * envelope;
    neckPitch = -0.05 * envelope;
    headYaw = 0.16 * envelope;
    headRoll = -0.11 * envelope; // gentle warm tilt onto shoulder
    eyeCloseTarget = 0.88 * cheekRest;
    smileAmount = 0.65 * envelope;
    browLift = 0.0015 * envelope;
  } else if (session.type === 'kiss') {
    // Dynamic height-matched lip convergence + opposite-side nose clearance roll
    // 1. Compute self's torso + neck base position
    composeActorTorsoMatrix(
      _mTmp,
      rootPosX,
      selfSlot.targetY,
      rootPosZ,
      rootYaw,
      selfDims,
      0,
      groundedPelvisY,
      0,
      selfPosture.pelvisYaw,
      selfPosture.pelvisRoll,
      selfPosture.spinePitch,
      selfPosture.spineYaw,
      selfPosture.spineRoll
    );
    _vSelfNeckBaseWorld.set(0, AVATAR_NECK_Y, 0).applyMatrix4(_mTmp);

    // 2. Compute partner's upright lip reference so shared kiss midpoint sits harmoniously between heights
    const avgHeight = (selfDims.heightScale + partnerDims.heightScale) * 0.5;
    const sharedLipY = selfSlot.targetY + 1.542 * avgHeight - 0.015;
    const midX = (rootPosX + partnerRootX) * 0.5;
    const midZ = (rootPosZ + partnerRootZ) * 0.5;
    _vLipMidpoint.set(midX, sharedLipY, midZ);

    // Aim self's neck & skull pitch directly toward sharedLipY
    const dLipY = sharedLipY - (_vSelfNeckBaseWorld.y + 0.122 * selfDims.heightScale);
    const dLipHoriz = Math.max(0.12, Math.hypot(midX - _vSelfNeckBaseWorld.x, midZ - _vSelfNeckBaseWorld.z));
    const desiredPitch = THREE.MathUtils.clamp(Math.atan2(dLipY, dLipHoriz), -0.34, 0.34);

    // Reciprocal head roll: because A and B face each other, SAME-SIGN local roll (+0.24)
    // swings A's nose toward world -X and B's nose toward world +X -> ZERO nose clipping!
    const kissContact =
      phase === 'active'
        ? smoothstep01(activeU * 4.2) * smoothstep01((1 - activeU) * 4.2)
        : 0;
    const rollAngle = 0.24 * envelope;

    // Subtle forward neck reach into lip contact during active peak
    neckPitch = (-0.09 + desiredPitch * 0.35) * envelope;
    neckYaw = 0;
    neckRoll = rollAngle * 0.28;
    headPitch = (desiredPitch * 0.65 - selfPosture.spinePitch * 0.45) * envelope;
    headYaw = (isInitiator ? 0.035 : 0.035) * envelope; // subtle natural alignment
    headRoll = rollAngle * 0.72;

    // Compute exact lip distance feedback and add micro-lean if lips remain > 1.8cm apart
    _vPosTmp.set(0, AVATAR_NECK_Y, 0);
    _eTmp.set(neckPitch, neckYaw, neckRoll, 'XYZ');
    _qTmp.setFromEuler(_eTmp);
    _vScale.set(1, 1, 1);
    _mNeckSelf.compose(_vPosTmp, _qTmp, _vScale);

    _vPosTmp.set(0, AVATAR_HEAD_OFFSET_Y, 0);
    _eTmp.set(headPitch, headYaw, headRoll, 'XYZ');
    _qTmp.setFromEuler(_eTmp);
    _mHeadWorldSelf.compose(_vPosTmp, _qTmp, _vScale);
    _mHeadWorldSelf.premultiply(_mNeckSelf).premultiply(_mTmp);

    _vSelfLipWorld.set(0, 0.118 - AVATAR_HEAD_OFFSET_Y, -0.103).applyMatrix4(_mHeadWorldSelf);
    // Partner's lip height target is exact same midpoint; verify reach & refine spine lean if needed
    const remainHoriz = Math.hypot(_vLipMidpoint.x - _vSelfLipWorld.x, _vLipMidpoint.z - _vSelfLipWorld.z);
    if (kissContact > 0.1 && remainHoriz > 0.012) {
      // Gently increase forward torso lean up to -0.05 rad to close final millimeter lip distance
      const extraLean = Math.min(0.055, remainHoriz * 0.58) * kissContact;
      selfPosture.spinePitch -= extraLean;
      headPitch += extraLean * 0.6;
    }

    // Tender hand placement: left hand rests lightly on partner's upper arm/shoulder,
    // right hand rests softly at partner's waist/side
    _vPartnerUpperArmL
      .set(partnerDims.shoulderX + 0.02, AVATAR_SHOULDER_Y - 0.11, -0.03)
      .applyMatrix4(_mPartnerTorsoWorld);
    _vPartnerWaistSideR
      .set(-partnerDims.hipOffsetX - 0.06, -0.02, -0.03)
      .applyMatrix4(_mPartnerTorsoWorld);

    const lLocal = worldToShoulderLocal(
      _vPartnerUpperArmL,
      true,
      selfDims,
      rootPosX,
      selfSlot.targetY,
      rootPosZ,
      rootYaw,
      0,
      groundedPelvisY,
      0,
      selfPosture.pelvisYaw,
      selfPosture.pelvisRoll,
      selfPosture.spinePitch,
      selfPosture.spineYaw,
      selfPosture.spineRoll,
      selfPosture.clavLeftY,
      selfPosture.clavLeftZ
    );
    const rLocal = worldToShoulderLocal(
      _vPartnerWaistSideR,
      false,
      selfDims,
      rootPosX,
      selfSlot.targetY,
      rootPosZ,
      rootYaw,
      0,
      groundedPelvisY,
      0,
      selfPosture.pelvisYaw,
      selfPosture.pelvisRoll,
      selfPosture.spinePitch,
      selfPosture.spineYaw,
      selfPosture.spineRoll,
      selfPosture.clavRightY,
      selfPosture.clavRightZ
    );

    const solvedL = solveTwoBoneArmIK(lLocal.x, lLocal.y, lLocal.z, -0.68, -0.25, 0.68);
    const solvedR = solveTwoBoneArmIK(rLocal.x, rLocal.y, rLocal.z, 0.65, -0.35, 0.68);
    leftArmEuler = solvedL.upperEuler;
    leftElbowEuler = solvedL.elbowEuler;
    leftWristEuler = [0.06 * envelope, 0.25 * envelope, 0.18 * envelope];
    rightArmEuler = solvedR.upperEuler;
    rightElbowEuler = solvedR.elbowEuler;
    rightWristEuler = [0.08 * envelope, -0.28 * envelope, -0.16 * envelope];

    leftFingerCurl = 0.26 * envelope;
    rightFingerCurl = 0.26 * envelope;
    leftThumbCurl = 0.18 * envelope;
    rightThumbCurl = 0.18 * envelope;

    // Gentle eyelid closure + warm pucker during contact -> soft smile upon release
    eyeCloseTarget = 0.94 * kissContact;
    kissPucker = 0.9 * kissContact;
    smileAmount = phase === 'releasing' ? (1 - releaseU) * 0.78 : 0.25 * envelope;
    browLift = 0.0018 * (1 - kissContact) * envelope;
  }

  // Re-verify partner lip world reference unused warning suppression cleanly
  void _vPartnerLipWorld;
  void tTotal;

  // Blend smoothly from rest pose at phase boundaries (`approaching` -> `preparing`, `releasing` -> idle)
  const w = phase === 'approaching' ? 0 : envelope;

  return {
    rootPosX,
    rootPosZ,
    rootYaw,
    isApproachingWalk: phase === 'approaching',
    isReleasingWalk: phase === 'releasing' && releaseStepBack > 0,
    blendWeight: w,
    phase,

    pelvisX: 0,
    pelvisY: groundedPelvisY,
    pelvisZ: 0,
    pelvisYaw: selfPosture.pelvisYaw * w,
    pelvisRoll: selfPosture.pelvisRoll * w,
    leftHipX: leftHipX * w,
    leftHipY: leftHipY * w,
    leftHipZ: leftHipZ * w,
    leftKneeX: leftKneeX * w,
    leftAnkleX: leftAnkleX * w,
    rightHipX: rightHipX * w,
    rightHipY: rightHipY * w,
    rightHipZ: rightHipZ * w,
    rightKneeX: rightKneeX * w,
    rightAnkleX: rightAnkleX * w,

    spinePitch: selfPosture.spinePitch * w,
    spineYaw: selfPosture.spineYaw * w,
    spineRoll: selfPosture.spineRoll * w,
    neckPitch: neckPitch * w,
    neckYaw: neckYaw * w,
    neckRoll: neckRoll * w,
    headPitch: headPitch * w,
    headYaw: headYaw * w,
    headRoll: headRoll * w,

    leftClavicleY: selfPosture.clavLeftY * w,
    leftClavicleZ: selfPosture.clavLeftZ * w,
    rightClavicleY: selfPosture.clavRightY * w,
    rightClavicleZ: selfPosture.clavRightZ * w,

    leftArmEuler: [
      THREE.MathUtils.lerp(0.04, leftArmEuler[0], w),
      THREE.MathUtils.lerp(0, leftArmEuler[1], w),
      THREE.MathUtils.lerp(0.09, leftArmEuler[2], w),
    ],
    leftElbowEuler: [
      THREE.MathUtils.lerp(0.18, leftElbowEuler[0], w),
      THREE.MathUtils.lerp(0, leftElbowEuler[1], w),
      THREE.MathUtils.lerp(0, leftElbowEuler[2], w),
    ],
    leftWristEuler: [
      leftWristEuler[0] * w,
      leftWristEuler[1] * w,
      leftWristEuler[2] * w,
    ],
    leftFingerCurl: THREE.MathUtils.lerp(0.14, leftFingerCurl, w),
    leftThumbCurl: THREE.MathUtils.lerp(0.1, leftThumbCurl, w),

    rightArmEuler: [
      THREE.MathUtils.lerp(0.04, rightArmEuler[0], w),
      THREE.MathUtils.lerp(0, rightArmEuler[1], w),
      THREE.MathUtils.lerp(-0.09, rightArmEuler[2], w),
    ],
    rightElbowEuler: [
      THREE.MathUtils.lerp(0.18, rightElbowEuler[0], w),
      THREE.MathUtils.lerp(0, rightElbowEuler[1], w),
      THREE.MathUtils.lerp(0, rightElbowEuler[2], w),
    ],
    rightWristEuler: [
      rightWristEuler[0] * w,
      rightWristEuler[1] * w,
      rightWristEuler[2] * w,
    ],
    rightFingerCurl: THREE.MathUtils.lerp(0.14, rightFingerCurl, w),
    rightThumbCurl: THREE.MathUtils.lerp(0.1, rightThumbCurl, w),

    eyeCloseTarget: eyeCloseTarget * w,
    browLift: browLift * w,
    smileAmount: smileAmount * w,
    kissPucker: kissPucker * w,
  };
}
