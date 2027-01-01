import { useEffect, useMemo, useRef, type MutableRefObject } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { FESTIVAL_ORIGIN } from '../types/festivalLayout';
import {
  ColliderBox,
  getGroundHeight,
  getGroundSlopeZ,
  getRoomAtPosition,
  resolveCharacterCollisions,
  RoomZone,
  SEAT_SPOTS,
  SeatSpot,
} from './floorplan';
import {
  CAMPUS_SPAWN_POS,
  CAMPUS_SPAWN_YAW,
  CAMPUS_STATIC_COLLIDERS,
  GARDEN_BENCH_SEAT_SPOTS,
  GATE_Z,
  getCampusZoneLabel,
  SCANNER_INTERACT_RADIUS,
  SCANNER_POS,
  SECURITY_GATE_COLLIDER,
  TICKET_COUNTER_POS,
  TICKET_INTERACT_RADIUS,
  VEHICLE_INTERACT_RADIUS,
} from './campusLayout';
import { NearbyCampusTarget } from '../types/campus';
import {
  DEFAULT_MALE_APPEARANCE,
  VehicleSeatRole,
  VisitorAnimState,
  VisitorAppearance,
} from '../types/visitor';
import { visitorSync } from '../lib/visitorSync';
import { createContactShadowMap } from './textures';
import {
  AVATAR_FOREARM_LEN,
  AVATAR_HEAD_OFFSET_Y,
  AVATAR_HIP_Y_REST,
  AVATAR_SHIN_LEN,
  AVATAR_SPINE_Y,
  AVATAR_THIGH_LEN,
  AVATAR_UPPER_ARM_LEN,
  VisitorAvatarMesh,
} from './VisitorAvatarMesh';
import { evaluatePairedSocialPose, SocialJointPose } from './socialMotion';
import { aimTwoBoneLimb, type BikeRiderMotion } from './superbikeRiderAttachments';
import { SOCIAL_PROXIMITY_RADIUS, SocialPreferences } from '../types/social';
import {
  cabinSeatPosition,
  FERRIS_WHEEL,
  WheelRideSeat,
  WHEEL_BOARD_POINT,
  WHEEL_COLLIDERS,
  WHEEL_TICKET_POINT,
  wheelAngle,
} from './ferrisWheelLayout';
import {
  CAMERA_WORLD_COLLIDERS,
  type ThirdPersonCameraRigState,
} from './ThirdPersonCameraController';

export interface NearbyVisitorTarget {
  id: string;
  displayName: string;
  distance: number;
  socialPrefs?: SocialPreferences;
}

export interface PlacedExhibitInfo {
  artworkId: string;
  title: string;
  worldPos: THREE.Vector3;
  frameCollider?: ColliderBox;
}

export interface TouchInputState {
  forward: boolean;
  backward: boolean;
  left: boolean;
  right: boolean;
  run: boolean;
  jumpQueued: boolean;
}

interface VisitorCharacterProps {
  enabled: boolean;
  cameraRigRef: MutableRefObject<ThirdPersonCameraRigState>;
  appearance?: VisitorAppearance;
  isDriving?: boolean;
  isBikeDriving?: boolean;
  bikeSeatAnchorRef?: React.RefObject<THREE.Group | null>;
  bikeRiderAttachmentPointsRef?: React.RefObject<THREE.Group | null>;
  bikeRiderMotionRef?: React.MutableRefObject<BikeRiderMotion>;
  wheelRide?: WheelRideSeat | null;
  vehicleRole?: VehicleSeatRole;
  remoteDriverPresent?: boolean;
  remotePassengerPresent?: boolean;
  waveNonce?: number;
  gateOpen?: boolean;
  ticketOwned?: boolean;
  vehiclePosRef?: React.MutableRefObject<{ x: number; z: number; yaw: number }>;
  bikePosRef?: React.MutableRefObject<{ x: number; z: number; yaw: number }>;
  remoteBikeDriverPresent?: boolean;
  remoteBikePassengerPresent?: boolean;
  exitVehicleEvent?: { pos: [number, number, number]; yaw: number; nonce: number } | null;
  teleportTarget: { pos: [number, number, number]; yaw: number; nonce: number } | null;
  requestedSeat?: { seat: SeatSpot; nonce: number } | null;
  standUpNonce?: number;
  exhibits: PlacedExhibitInfo[];
  touchInputRef: React.MutableRefObject<TouchInputState>;
  onRoomChange: (room: RoomZone) => void;
  onCampusZoneChange?: (zone: { code: string; title: string } | null) => void;
  onNearbyArtworkChange: (artworkId: string | null) => void;
  onNearbySeatChange?: (seat: SeatSpot | null) => void;
  onNearbyCampusChange?: (target: NearbyCampusTarget) => void;
  onNearbyVisitorChange?: (visitor: NearbyVisitorTarget | null) => void;
  onCampusInteract?: (kind: NonNullable<NearbyCampusTarget>['kind']) => void;
  onSeatedChange?: (seat: SeatSpot | null) => void;
  onInteract: (artworkId: string) => void;
  onPlayerPositionUpdate?: (x: number, z: number, yaw: number) => void;
  onTriggerWave?: () => void;
  isDancing?: boolean;
}

type SeatPhase = 'standing' | 'sitting_down' | 'seated' | 'standing_up';

const SIT_DOWN_DURATION = 0.52;
const STAND_UP_DURATION = 0.46;
const SEAT_INTERACT_RADIUS = 1.95;
const ALL_SEAT_SPOTS: SeatSpot[] = [...SEAT_SPOTS, ...GARDEN_BENCH_SEAT_SPOTS];

function easeInOutCubic(x: number): number {
  const t = THREE.MathUtils.clamp(x, 0, 1);
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

/**
 * Computes exact seated knee and ankle angles for a given pelvis height and thigh angle
 * so the boot sole sits flush at y = 0.000 on the floor with zero hover or sinking.
 */
function solveSeatedLeg(pelvisY: number, hipX: number): { kneeX: number; ankleX: number } {
  const kneeY = pelvisY - THIGH_LEN * Math.cos(hipX);
  const cosLeg = THREE.MathUtils.clamp((kneeY - ANKLE_TO_SOLE) / SHIN_LEN, -0.99, 0.998);
  const legPitch = Math.acos(cosLeg); // slight positive forward shin lean keeps foot flat on marble
  return {
    kneeX: legPitch - hipX,
    ankleX: -legPitch,
  };
}

// Anatomical dimensions (meters) for ~1.76m (~7.5 head-tall) human visitor
const HIP_Y_REST = 0.9;
const HIP_OFFSET_X = 0.095;
const THIGH_LEN = 0.42;
const SHIN_LEN = 0.405;
const ANKLE_TO_SOLE = 0.075;
// Contact offsets relative to ankle joint along local Z (character faces -Z)
const HEEL_Z = 0.055;
const TOE_Z = -0.155;

// Realistic indoor museum locomotion constants
const WALK_SPEED = 2.45;
const RUN_SPEED = 5.45;
const WALK_ACCEL = 8.4;
const RUN_ACCEL = 11.0;
const DECEL_RATE = 9.8;
const PIVOT_BRAKE = 14.8;
const AIR_ACCEL = 3.2;
const JUMP_VELOCITY = 4.65;
const GRAVITY = 13.8;
const WALK_STRIDE_LEN = 1.48; // full L+R cycle (0.74m/step)
const RUN_STRIDE_LEN = 2.45;  // full L+R cycle (1.225m/step)
const CHARACTER_RADIUS = 0.36;

const TELEPORT_SETTLE_DURATION = 0.62;

// Pre-allocated math helpers (zero per-frame GC allocations)
const _camForward = new THREE.Vector3();
const _camRight = new THREE.Vector3();
const _inputDir = new THREE.Vector3();
const _idealCamPos = new THREE.Vector3();
const _bikeHipWorld = new THREE.Vector3();
const _bikeHipLocal = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);

function wrapAngle(a: number): number {
  let out = a;
  while (out > Math.PI) out -= Math.PI * 2;
  while (out < -Math.PI) out += Math.PI * 2;
  return out;
}

function smoothstep01(x: number): number {
  const t = THREE.MathUtils.clamp(x, 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * Critically damped scalar spring-damper (Game Programming Gems 4 / Unity SmoothDamp).
 * Produces smooth cinematic acceleration & settling with zero overshoot or jitter.
 */
function smoothDampScalar(
  current: number,
  target: number,
  velObj: { v: number },
  smoothTime: number,
  dt: number
): number {
  const st = Math.max(0.0001, smoothTime);
  const omega = 2 / st;
  const x = omega * dt;
  const exp = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
  const change = current - target;
  const temp = (velObj.v + omega * change) * dt;
  velObj.v = (velObj.v - omega * temp) * exp;
  return target + (change + temp) * exp;
}

/**
 * Computes lowest vertical offset of a leg's boot sole (heel or ball-of-foot) relative to hip pivot.
 * Guarantees exact foot-ground contact with zero floating or floor sinking.
 */
function getLowestSoleOffsetFromHip(
  hipX: number,
  kneeX: number,
  ankleX: number
): number {
  const kneeY = -THIGH_LEN * Math.cos(hipX);
  const legPitch = hipX + kneeX;
  const ankleY = kneeY - SHIN_LEN * Math.cos(legPitch);
  const footPitch = legPitch + ankleX;
  const cosF = Math.cos(footPitch);
  const sinF = Math.sin(footPitch);
  const heelY = ankleY + (-ANKLE_TO_SOLE * cosF - HEEL_Z * sinF);
  const toeY = ankleY + (-ANKLE_TO_SOLE * cosF - TOE_Z * sinF);
  return Math.min(heelY, toeY);
}

/**
 * Procedural biomechanical leg pose for a given gait phase `p` (radians).
 * p = 0: heel strike forward; p = PI/2: mid-stance pass; p = PI: toe-off behind; p = 3PI/2: swing pass.
 */
function sampleLegGait(
  p: number,
  runBlend: number,
  gaitWeight: number
): { hipX: number; kneeX: number; ankleX: number } {
  const sinP = Math.sin(p);
  const cosP = Math.cos(p);

  // Hip flexion/extension: forward swing (+), push-off back (-)
  const walkHip = cosP * 0.41 + 0.04;
  const runHip = cosP * 0.72 + 0.14;
  const hipX = THREE.MathUtils.lerp(walkHip, runHip, runBlend) * gaitWeight;

  // Knee flexion (ALWAYS <= 0 so knee only bends anatomically backward):
  // Peak 1: deep tuck during swing phase (sinP < 0) to clear ground cleanly
  // Peak 2: gentle shock-absorbing yield just after heel strike (p ~ 0.35)
  const swingBell = Math.pow(Math.max(0, -sinP), 1.35);
  const heelYield = Math.pow(Math.max(0, Math.sin(p + 0.42)), 4.0) * Math.max(0, cosP + 0.25);

  const walkKnee = -(swingBell * 0.86 + heelYield * 0.22 + 0.035);
  const runKnee = -(swingBell * 1.48 + heelYield * 0.36 + 0.08);
  const kneeX = THREE.MathUtils.lerp(walkKnee, runKnee, runBlend) * gaitWeight - 0.025 * (1 - gaitWeight);

  // Ankle rocker: dorsiflex (+) at heel strike, plantarflex (-) pushing off toe, neutral in swing
  const heelStrike = Math.pow(Math.max(0, cosP), 2.2) * (sinP >= -0.25 ? 1 : 0);
  const toeOff = Math.pow(Math.max(0, -cosP), 1.8) * Math.max(0, -sinP * 0.5 + 0.65);
  const walkAnkle = heelStrike * 0.21 - toeOff * 0.34 - Math.sin(p) * 0.04;
  const runAnkle = heelStrike * 0.16 - toeOff * 0.48 + swingBell * 0.14;
  const ankleX = THREE.MathUtils.lerp(walkAnkle, runAnkle, runBlend) * gaitWeight;

  return { hipX, kneeX, ankleX };
}

export function VisitorCharacter({
  enabled,
  appearance = DEFAULT_MALE_APPEARANCE,
  isDriving = false,
  wheelRide = null,
  vehicleRole = 'none',
  remoteDriverPresent = false,
  remotePassengerPresent = false,
  waveNonce = 0,
  gateOpen = false,
  ticketOwned = false,
  vehiclePosRef,
  bikePosRef,
  remoteBikeDriverPresent = false,
  remoteBikePassengerPresent = false,
  exitVehicleEvent = null,
  teleportTarget,
  requestedSeat = null,
  standUpNonce = 0,
  exhibits,
  touchInputRef,
  onRoomChange,
  onCampusZoneChange,
  onNearbyArtworkChange,
  onNearbySeatChange,
  onNearbyCampusChange,
  onNearbyVisitorChange,
  onCampusInteract,
  onSeatedChange,
  onInteract,
  onPlayerPositionUpdate,
  onTriggerWave,
  isDancing = false,
  isBikeDriving = false,
  bikeSeatAnchorRef,
  bikeRiderAttachmentPointsRef,
  bikeRiderMotionRef,
  cameraRigRef,
}: VisitorCharacterProps) {
  const { scene } = useThree();

  // Hierarchical articulated skeletal groups
  const rootRef = useRef<THREE.Group>(null);
  const contactShadowRef = useRef<THREE.Mesh>(null);
  const pelvisRef = useRef<THREE.Group>(null);
  const spineRef = useRef<THREE.Group>(null);
  const neckRef = useRef<THREE.Group>(null);
  const headRef = useRef<THREE.Group>(null);
  const leftLidRef = useRef<THREE.Mesh>(null);
  const rightLidRef = useRef<THREE.Mesh>(null);
  const leftBrowRef = useRef<THREE.Mesh>(null);
  const rightBrowRef = useRef<THREE.Mesh>(null);
  const mouthRef = useRef<THREE.Group>(null);
  const nextBlinkRef = useRef(2.6);
  const blinkTimerRef = useRef(0);
  const scarfTailRef = useRef<THREE.Group>(null);
  const satchelRef = useRef<THREE.Group>(null);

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

  // Locomotion physics state (starts outdoors in Ticket Plaza for full arrival journey)
  const posRef = useRef(new THREE.Vector3(...CAMPUS_SPAWN_POS));
  const velRef = useRef({ x: 0, y: 0, z: 0 });
  const prevSpeedRef = useRef(0);
  const groundedRef = useRef(true);
  const landingDipRef = useRef(0);
  const landingVelRef = useRef({ v: 0 });
  const airTimeRef = useRef(0);

  const charYawRef = useRef(CAMPUS_SPAWN_YAW); // 0 = facing -Z
  const yawVelRef = useRef(0);
  const turnStepRef = useRef(0);

  // Displacement-locked gait phase & smoothing states
  const stridePhaseRef = useRef(0);
  const actualSpeedRef = useRef(0);
  const gaitWeightRef = useRef(0);
  const runBlendRef = useRef(0);
  const spinePitchRef = useRef(0);
  const spineRollRef = useRef(0);
  const headYawRef = useRef(0);
  const headPitchRef = useRef(0);

  // Camera intent is shared with the single scene-level third-person controller.
  const camYawRef = useRef(CAMPUS_SPAWN_YAW);
  const camPitchRef = useRef(0.18);
  const camDistCurrentRef = useRef(5);
  const teleportTransitionRef = useRef(0); // 1 -> 0 smooth elevated dolly settle after room teleport

  // Input & telemetry
  const keysRef = useRef<Record<string, boolean>>({});
  const lastRoomIdRef = useRef<string>('atrium');
  const nearbyIdRef = useRef<string | null>(null);
  const nearbySeatRef = useRef<SeatSpot | null>(null);
  const lastTelemetryRef = useRef(0);

  // Seating state machine refs
  const seatPhaseRef = useRef<SeatPhase>('standing');
  const activeSeatRef = useRef<SeatSpot | null>(null);
  const seatProgressRef = useRef(0); // 0..1 transition progress
  const sitStartPosRef = useRef(new THREE.Vector3());
  const sitStartYawRef = useRef(0);
  const seatBlendRef = useRef(0);    // 0 = standing pose, 1 = full seated pose
  const wasOnWheelRef = useRef(false);
  const bikeRiderTargetsRef = useRef<{
    hip: THREE.Group | null;
    leftHand: THREE.Group | null;
    rightHand: THREE.Group | null;
    leftFoot: THREE.Group | null;
    rightFoot: THREE.Group | null;
  }>({ hip: null, leftHand: null, rightHand: null, leftFoot: null, rightFoot: null });

  const exhibitsRef = useRef(exhibits);
  exhibitsRef.current = exhibits;
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;
  const isDrivingRef = useRef(isDriving);
  isDrivingRef.current = isDriving;
  const isBikeDrivingRef = useRef(isBikeDriving);
  isBikeDrivingRef.current = isBikeDriving;
  const vehicleRoleRef = useRef<VehicleSeatRole>(vehicleRole);
  vehicleRoleRef.current = vehicleRole;
  const remoteDriverPresentRef = useRef(remoteDriverPresent);
  remoteDriverPresentRef.current = remoteDriverPresent;
  const remoteBikeDriverPresentRef = useRef(remoteBikeDriverPresent);
  remoteBikeDriverPresentRef.current = remoteBikeDriverPresent;
  const remoteBikePassengerPresentRef = useRef(remoteBikePassengerPresent);
  remoteBikePassengerPresentRef.current = remoteBikePassengerPresent;

  useEffect(() => {
    const character = rootRef.current;
    if (!character) return;
    const anchor = bikeSeatAnchorRef?.current;
    const points = bikeRiderAttachmentPointsRef?.current;
    const getGroup = (name: string) => {
      const object = points?.getObjectByName(name);
      return object instanceof THREE.Group ? object : null;
    };
    bikeRiderTargetsRef.current = {
      hip: getGroup('riderHipAnchor'),
      leftHand: getGroup('leftHandAnchor'),
      rightHand: getGroup('rightHandAnchor'),
      leftFoot: getGroup('leftFootAnchor'),
      rightFoot: getGroup('rightFootAnchor'),
    };
    if (isBikeDriving && anchor) {
      if (character.parent !== anchor) anchor.add(character);
      character.position.set(0, -0.87, 0);
      character.rotation.set(0, 0, 0);
    } else if (character.parent !== scene) {
      scene.attach(character);
    }

    return () => {
      if (character.parent && character.parent !== scene) scene.attach(character);
    };
  }, [bikeRiderAttachmentPointsRef, bikeSeatAnchorRef, isBikeDriving, scene]);
  const remotePassengerPresentRef = useRef(remotePassengerPresent);
  remotePassengerPresentRef.current = remotePassengerPresent;
  const waveTimerRef = useRef(0);
  const lastWaveNonceRef = useRef(waveNonce);
  const gateOpenRef = useRef(gateOpen);
  gateOpenRef.current = gateOpen;
  const ticketOwnedRef = useRef(ticketOwned);
  ticketOwnedRef.current = ticketOwned;
  const nearbyCampusRef = useRef<NearbyCampusTarget>(null);
  const nearbyVisitorKeyRef = useRef<string | null>(null);
  const lastCampusZoneRef = useRef<string | null>(null);
  const socialBlendRef = useRef(0);
  const socialWaveBlendRef = useRef(0);
  const socialMoveCancelHoldRef = useRef(0);
  const lastSocialPoseRef = useRef<SocialJointPose | null>(null);
  const onNearbySeatChangeRef = useRef(onNearbySeatChange);
  onNearbySeatChangeRef.current = onNearbySeatChange;
  const onSeatedChangeRef = useRef(onSeatedChange);
  onSeatedChangeRef.current = onSeatedChange;
  const onNearbyCampusChangeRef = useRef(onNearbyCampusChange);
  onNearbyCampusChangeRef.current = onNearbyCampusChange;
  const onNearbyVisitorChangeRef = useRef(onNearbyVisitorChange);
  onNearbyVisitorChangeRef.current = onNearbyVisitorChange;
  const onCampusInteractRef = useRef(onCampusInteract);
  onCampusInteractRef.current = onCampusInteract;
  const onCampusZoneChangeRef = useRef(onCampusZoneChange);
  onCampusZoneChangeRef.current = onCampusZoneChange;
  const onTriggerWaveRef = useRef(onTriggerWave);
  onTriggerWaveRef.current = onTriggerWave;
  const isDancingPropRef = useRef(isDancing);
  isDancingPropRef.current = isDancing;
  const danceBlendRef = useRef(0);

  const beginSit = (seat: SeatSpot) => {
    if (isDrivingRef.current) return;
    if (visitorSync.isSeatOccupied(seat.id)) return;
    const seatInside = seat.seatPos[2] < GATE_Z;
    const playerInside = posRef.current.z < GATE_Z - 0.5;
    if (!gateOpenRef.current && (seatInside || seatInside !== playerInside)) {
      return;
    }
    if (seatPhaseRef.current === 'sitting_down' || seatPhaseRef.current === 'seated') {
      if (activeSeatRef.current?.id === seat.id) {
        // Clicking the same seat again stands up gracefully
        seatPhaseRef.current = 'standing_up';
        seatProgressRef.current = 0;
        sitStartPosRef.current.copy(posRef.current);
        sitStartYawRef.current = charYawRef.current;
        visitorSync.sendSeatExit();
        return;
      }
    }
    activeSeatRef.current = seat;
    seatPhaseRef.current = 'sitting_down';
    seatProgressRef.current = 0;
    sitStartPosRef.current.copy(posRef.current);
    sitStartYawRef.current = charYawRef.current;
    velRef.current.x = 0;
    velRef.current.y = 0;
    velRef.current.z = 0;
    actualSpeedRef.current = 0;
    groundedRef.current = true;
    visitorSync.sendSeatEnter(seat.id);
    onSeatedChangeRef.current?.(seat);
  };

  const beginStand = () => {
    if (seatPhaseRef.current === 'standing' || seatPhaseRef.current === 'standing_up') return;
    visitorSync.sendSeatExit();
    if (!activeSeatRef.current) {
      seatPhaseRef.current = 'standing';
      seatBlendRef.current = 0;
      onSeatedChangeRef.current?.(null);
      return;
    }
    seatPhaseRef.current = 'standing_up';
    seatProgressRef.current = 0;
    sitStartPosRef.current.copy(posRef.current);
    sitStartYawRef.current = charYawRef.current;
  };
  const beginSitRef = useRef(beginSit);
  beginSitRef.current = beginSit;
  const beginStandRef = useRef(beginStand);
  beginStandRef.current = beginStand;

  // Respond to external click-to-sit requests (clicking bench/chair in 3D or HUD button)
  useEffect(() => {
    if (!requestedSeat || !enabledRef.current) return;
    beginSitRef.current(requestedSeat.seat);
  }, [requestedSeat]);

  // Respond to HUD Stand Up button
  useEffect(() => {
    if (standUpNonce <= 0) return;
    beginStandRef.current();
  }, [standUpNonce]);

  // Dynamic collider list for mounted artwork frames + outdoor campus + live security gate lock
  const frameColliders = useMemo<ColliderBox[]>(() => {
    const out: ColliderBox[] = [...CAMPUS_STATIC_COLLIDERS];
    if (!gateOpen) {
      out.push(SECURITY_GATE_COLLIDER);
    }
    for (const ex of exhibits) {
      if (ex.frameCollider) out.push(ex.frameCollider);
    }
    return out;
  }, [exhibits, gateOpen]);
  const frameCollidersRef = useRef(frameColliders);
  frameCollidersRef.current = frameColliders;
  const cameraColliders = useMemo(
    () => [
      ...CAMERA_WORLD_COLLIDERS,
      ...frameColliders.filter(
        (box) => !CAMPUS_STATIC_COLLIDERS.includes(box) && !WHEEL_COLLIDERS.includes(box)
      ),
    ],
    [frameColliders]
  );
  const cameraCollidersRef = useRef(cameraColliders);
  cameraCollidersRef.current = cameraColliders;

  // Sync player beside driver door cleanly upon exiting vehicle
  useEffect(() => {
    if (!exitVehicleEvent) return;
    posRef.current.set(...exitVehicleEvent.pos);
    resolveCharacterCollisions(posRef.current, CHARACTER_RADIUS, frameCollidersRef.current);
    charYawRef.current = exitVehicleEvent.yaw;
    yawVelRef.current = 0;
    velRef.current.x = 0;
    velRef.current.y = 0;
    velRef.current.z = 0;
    prevSpeedRef.current = 0;
    actualSpeedRef.current = 0;
    gaitWeightRef.current = 0;
    runBlendRef.current = 0;
    seatBlendRef.current = 0;
    groundedRef.current = true;
    pelvisRef.current?.position.set(0, AVATAR_HIP_Y_REST, 0);
    pelvisRef.current?.rotation.set(0, 0, 0);
    spineRef.current?.position.set(0, AVATAR_SPINE_Y, 0);
    spineRef.current?.rotation.set(0, 0, 0);
    neckRef.current?.rotation.set(0, 0, 0);
    headRef.current?.rotation.set(0, 0, 0);
    leftClavicleRef.current?.rotation.set(0, 0, 0);
    rightClavicleRef.current?.rotation.set(0, 0, 0);
    leftArmRef.current?.rotation.set(0, 0, 0);
    rightArmRef.current?.rotation.set(0, 0, 0);
    leftForearmRef.current?.rotation.set(0, 0, 0);
    rightForearmRef.current?.rotation.set(0, 0, 0);
    leftWristRef.current?.rotation.set(0, 0, 0);
    rightWristRef.current?.rotation.set(0, 0, 0);
    leftFingersRef.current?.rotation.set(0, 0, 0);
    rightFingersRef.current?.rotation.set(0, 0, 0);
    leftThumbRef.current?.rotation.set(0, 0, 0);
    rightThumbRef.current?.rotation.set(0, 0, 0);
    leftHipRef.current?.rotation.set(0, 0, 0);
    rightHipRef.current?.rotation.set(0, 0, 0);
    leftKneeRef.current?.rotation.set(0, 0, 0);
    rightKneeRef.current?.rotation.set(0, 0, 0);
    leftAnkleRef.current?.rotation.set(0, 0, 0);
    rightAnkleRef.current?.rotation.set(0, 0, 0);
    if (rootRef.current) {
      rootRef.current.visible = true;
      rootRef.current.position.copy(posRef.current);
      rootRef.current.rotation.y = charYawRef.current;
    }
  }, [exitVehicleEvent]);

  useEffect(() => {
    keysRef.current = {};
    if (isDriving) {
      touchInputRef.current.forward = false;
      touchInputRef.current.backward = false;
      touchInputRef.current.left = false;
      touchInputRef.current.right = false;
      touchInputRef.current.run = false;
      touchInputRef.current.jumpQueued = false;
      velRef.current.x = 0;
      velRef.current.y = 0;
      velRef.current.z = 0;
      if (seatPhaseRef.current !== 'standing') {
        visitorSync.sendSeatExit();
        seatPhaseRef.current = 'standing';
        activeSeatRef.current = null;
        seatBlendRef.current = 0;
        onSeatedChangeRef.current?.(null);
      }
    }
  }, [isDriving, touchInputRef]);

  const shadowTex = useMemo(() => createContactShadowMap(), []);
  useEffect(() => () => shadowTex.dispose(), [shadowTex]);

  // Clean teleport with instant camera reset (prevents flying through walls between wings)
  useEffect(() => {
    if (!teleportTarget) return;
    posRef.current.set(...teleportTarget.pos);
    velRef.current.x = 0;
    velRef.current.y = 0;
    velRef.current.z = 0;
    prevSpeedRef.current = 0;
    actualSpeedRef.current = 0;
    gaitWeightRef.current = 0;
    runBlendRef.current = 0;
    groundedRef.current = true;
    landingDipRef.current = 0;
    landingVelRef.current.v = 0;
    charYawRef.current = teleportTarget.yaw;
    yawVelRef.current = 0;
    camYawRef.current = teleportTarget.yaw;
    camPitchRef.current = 0.19;
    cameraRigRef.current.mode = 'walking';
    cameraRigRef.current.followYaw = teleportTarget.yaw;
    cameraRigRef.current.orbitYawOffset = 0;
    cameraRigRef.current.pitch = 0.19;
    teleportTransitionRef.current = 1;

    // Reset any seated state cleanly on teleport
    if (seatPhaseRef.current !== 'standing') {
      seatPhaseRef.current = 'standing';
      activeSeatRef.current = null;
      seatBlendRef.current = 0;
      onSeatedChangeRef.current?.(null);
    }

    if (rootRef.current) {
      rootRef.current.position.copy(posRef.current);
      rootRef.current.rotation.y = charYawRef.current;
    }
  }, [teleportTarget]);

  // Walking and interaction keys are independent of the shared camera input.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        (e.target as HTMLElement)?.isContentEditable ||
        Boolean((e.target as HTMLElement)?.closest('button, a, [role="button"], [role="textbox"], [data-no-game-input]'))
      ) return;
      if (!enabledRef.current || isDrivingRef.current) return;
      keysRef.current[e.code] = true;

      if (enabledRef.current && !isDrivingRef.current && e.code === 'KeyG') {
        e.preventDefault();
        waveTimerRef.current = 2.4;
        visitorSync.sendWave();
        onTriggerWaveRef.current?.();
        return;
      }

      if (e.code === 'KeyW' || e.code === 'KeyA' || e.code === 'KeyS' || e.code === 'KeyD' || e.code.startsWith('Arrow')) {
      }

      if (enabledRef.current && !isDrivingRef.current && e.code === 'Space') {
        if (seatPhaseRef.current === 'seated' || seatPhaseRef.current === 'sitting_down') {
          e.preventDefault();
          beginStandRef.current();
        } else if (groundedRef.current && seatPhaseRef.current === 'standing') {
          e.preventDefault();
          velRef.current.y = JUMP_VELOCITY;
          groundedRef.current = false;
          airTimeRef.current = 0;
        }
      }

      if (enabledRef.current && !isDrivingRef.current && e.code === 'KeyE') {
        if (seatPhaseRef.current === 'seated' || seatPhaseRef.current === 'sitting_down') {
          e.preventDefault();
          beginStandRef.current();
          return;
        }
        // Check outdoor campus interactables first (Ticket Counter, Vehicle, Security Scanner)
        const campusTarget = nearbyCampusRef.current;
        if (campusTarget) {
          e.preventDefault();
          onCampusInteractRef.current?.(campusTarget.kind);
          return;
        }
        const seat = nearbySeatRef.current;
        const artId = nearbyIdRef.current;
        if (seat && !artId) {
          e.preventDefault();
          beginSitRef.current(seat);
          return;
        }
        if (seat && artId) {
          const ex = exhibitsRef.current.find((item) => item.artworkId === artId);
          const seatD = Math.hypot(
            seat.seatPos[0] - posRef.current.x,
            seat.seatPos[2] - posRef.current.z
          );
          const artD = ex
            ? Math.hypot(ex.worldPos.x - posRef.current.x, ex.worldPos.z - posRef.current.z)
            : Infinity;
          if (seatD < Math.min(SEAT_INTERACT_RADIUS, artD * 0.72)) {
            e.preventDefault();
            beginSitRef.current(seat);
            return;
          }
        }
        if (artId) {
          e.preventDefault();
          onInteract(artId);
        }
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      keysRef.current[e.code] = false;
    };

    const onBlur = () => {
      keysRef.current = {};
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [onInteract]);

  useEffect(() => {
    if (!wasOnWheelRef.current && wheelRide != null) {
      camYawRef.current = -Math.PI / 2;
      camPitchRef.current = 0;
      cameraRigRef.current.mode = 'wheel';
      cameraRigRef.current.followYaw = -Math.PI / 2;
      cameraRigRef.current.orbitYawOffset = 0;
      cameraRigRef.current.pitch = 0;
    }
    if (wasOnWheelRef.current && wheelRide == null) {
      seatBlendRef.current = 0;
    }
    wasOnWheelRef.current = wheelRide != null;
  }, [cameraRigRef, wheelRide]);

  useFrame((state, rawDelta) => {
    const dt = Math.min(0.05, Math.max(0.001, rawDelta));
    // Pause foot locomotion & yield camera seamlessly while driving or riding as passenger
    if (isDrivingRef.current) {
      const bikeRider = isBikeDrivingRef.current;
      if (rootRef.current) {
        rootRef.current.visible = bikeRider;
        if (bikeRider) {
          contactShadowRef.current && (contactShadowRef.current.visible = false);
          const anchor = bikeSeatAnchorRef?.current;
          if (rootRef.current.parent === anchor) {
            rootRef.current.position.set(0, -0.87, 0);
            rootRef.current.rotation.set(0, 0, 0);
          } else if (bikePosRef?.current) {
            rootRef.current.position.set(bikePosRef.current.x, 0, bikePosRef.current.z);
            rootRef.current.rotation.y = bikePosRef.current.yaw;
          }

          const driverPose = vehicleRoleRef.current === 'driver';
          const bikeMotion = bikeRiderMotionRef?.current;
          const speedRatio = Math.min(1, Math.abs(bikeMotion?.speed ?? 0) / 16);
          const bodyPitch = bikeMotion?.braking
            ? -0.66
            : -0.72 - speedRatio * 0.07;
          const bodyRoll = (bikeMotion?.steering ?? 0) * speedRatio * 0.12;
          const targets = bikeRiderTargetsRef.current;
          if (pelvisRef.current?.parent && targets.hip) {
            pelvisRef.current.parent.updateWorldMatrix(true, false);
            targets.hip.updateWorldMatrix(true, false);
            _bikeHipWorld.copy(targets.hip.getWorldPosition(_bikeHipWorld));
            _bikeHipLocal.copy(pelvisRef.current.parent.worldToLocal(_bikeHipWorld));
            pelvisRef.current.position.copy(_bikeHipLocal);
          } else {
            pelvisRef.current?.position.set(0, 0.87, 0);
          }
          pelvisRef.current?.rotation.set(0, 0, bodyRoll * 0.35);
          spineRef.current?.position.set(0, 0.06, 0);
          spineRef.current?.rotation.set(bodyPitch, 0, bodyRoll);
          neckRef.current?.rotation.set(0.16, 0, -bodyRoll * 0.25);
          headRef.current?.rotation.set(0, 0, 0);
          leftHipRef.current?.rotation.set(0.58, 0, 0);
          rightHipRef.current?.rotation.set(0.58, 0, 0);
          leftKneeRef.current && (leftKneeRef.current.rotation.x = -1.82);
          rightKneeRef.current && (rightKneeRef.current.rotation.x = -1.82);
          leftAnkleRef.current && (leftAnkleRef.current.rotation.x = 0.08);
          rightAnkleRef.current && (rightAnkleRef.current.rotation.x = 0.08);
          leftClavicleRef.current?.rotation.set(0, -0.02, 0.04);
          rightClavicleRef.current?.rotation.set(0, 0.02, -0.04);
          leftArmRef.current?.rotation.set(driverPose ? 0.92 : 0.68, 0, 0.08);
          rightArmRef.current?.rotation.set(driverPose ? 0.92 : 0.68, 0, -0.08);
          leftForearmRef.current?.rotation.set(driverPose ? 0.4 : 0.68, 0, -0.08);
          rightForearmRef.current?.rotation.set(driverPose ? 0.4 : 0.68, 0, 0.08);
          leftWristRef.current?.rotation.set(0, 0, 0);
          rightWristRef.current?.rotation.set(0, 0, 0);
          if (leftFingersRef.current) leftFingersRef.current.rotation.z = driverPose ? 0.58 : 0.16;
          if (rightFingersRef.current) rightFingersRef.current.rotation.z = driverPose ? -0.58 : -0.16;
          if (leftThumbRef.current) leftThumbRef.current.rotation.z = 0.38;
          if (rightThumbRef.current) rightThumbRef.current.rotation.z = -0.38;
          rootRef.current.updateWorldMatrix(true, true);
          const blend = 1 - Math.exp(-18 * dt);
          if (driverPose) {
            if (leftArmRef.current && leftForearmRef.current && targets.leftHand) {
              aimTwoBoneLimb(
                leftArmRef.current,
                leftForearmRef.current,
                targets.leftHand,
                AVATAR_UPPER_ARM_LEN,
                AVATAR_FOREARM_LEN,
                -1,
                blend
              );
            }
            if (rightArmRef.current && rightForearmRef.current && targets.rightHand) {
              aimTwoBoneLimb(
                rightArmRef.current,
                rightForearmRef.current,
                targets.rightHand,
                AVATAR_UPPER_ARM_LEN,
                AVATAR_FOREARM_LEN,
                1,
                blend
              );
            }
          }
          if (leftHipRef.current && leftKneeRef.current && targets.leftFoot) {
            aimTwoBoneLimb(
              leftHipRef.current,
              leftKneeRef.current,
              targets.leftFoot,
              AVATAR_THIGH_LEN,
              AVATAR_SHIN_LEN,
              -1,
              blend
            );
          }
          if (rightHipRef.current && rightKneeRef.current && targets.rightFoot) {
            aimTwoBoneLimb(
              rightHipRef.current,
              rightKneeRef.current,
              targets.rightFoot,
              AVATAR_THIGH_LEN,
              AVATAR_SHIN_LEN,
              1,
              blend
            );
          }
        }
      }
      if (!bikeRider && contactShadowRef.current) contactShadowRef.current.visible = true;
      if (vehiclePosRef?.current) {
        const vp = vehiclePosRef.current;
        visitorSync.sendMove({
          x: vp.x,
          y: 0,
          z: vp.z,
          yaw: vp.yaw,
          speed: 0,
          animState: vehicleRoleRef.current === 'passenger' ? 'passenger' : 'driving',
          vehicleRole: vehicleRoleRef.current,
        });
        if (state.clock.elapsedTime - lastTelemetryRef.current > 0.14) {
          lastTelemetryRef.current = state.clock.elapsedTime;
          const zone = getCampusZoneLabel(vp.x, vp.z);
          const zKey = zone ? `${zone.code}:${zone.title}` : null;
          if (zKey !== lastCampusZoneRef.current) {
            lastCampusZoneRef.current = zKey;
            onCampusZoneChangeRef.current?.(zone);
          }
          if (nearbyCampusRef.current !== null) {
            nearbyCampusRef.current = null;
            onNearbyCampusChangeRef.current?.(null);
          }
        }
      }
      return;
    }
    if (rootRef.current) rootRef.current.visible = wheelRide == null;
    if (contactShadowRef.current) contactShadowRef.current.visible = true;

    const t = state.clock.elapsedTime;
    if (waveNonce !== lastWaveNonceRef.current) {
      lastWaveNonceRef.current = waveNonce;
      if (waveNonce > 0) waveTimerRef.current = 2.4;
    }
    if (waveTimerRef.current > 0) {
      waveTimerRef.current = Math.max(0, waveTimerRef.current - dt);
    }
    const pos = posRef.current;
    const vel = velRef.current;
    const keys = keysRef.current;
    const touch = touchInputRef.current;
    const fColliders = frameCollidersRef.current;
    const cameraRig = cameraRigRef.current;
    cameraRig.mode = wheelRide == null ? 'walking' : 'wheel';
    if (wheelRide == null) {
      camYawRef.current = wrapAngle(charYawRef.current + cameraRig.orbitYawOffset);
      cameraRig.pitch = THREE.MathUtils.clamp(cameraRig.pitch, -0.62, 0.82);
      camPitchRef.current = cameraRig.pitch;
    }

    if (touch.jumpQueued && groundedRef.current && enabledRef.current) {
      vel.y = JUMP_VELOCITY;
      groundedRef.current = false;
      airTimeRef.current = 0;
      touch.jumpQueued = false;
    }

    // 1. Camera-relative horizontal movement input
    _camForward.set(-Math.sin(camYawRef.current), 0, -Math.cos(camYawRef.current)).normalize();
    _camRight.crossVectors(_camForward, _up).normalize();
    _inputDir.set(0, 0, 0);

    if (enabledRef.current) {
      if (keys['KeyW'] || keys['ArrowUp'] || touch.forward) _inputDir.add(_camForward);
      if (keys['KeyS'] || keys['ArrowDown'] || touch.backward) _inputDir.sub(_camForward);
      if (keys['KeyD'] || keys['ArrowRight'] || touch.right) _inputDir.add(_camRight);
      if (keys['KeyA'] || keys['ArrowLeft'] || touch.left) _inputDir.sub(_camRight);
    }

    const hasInput = _inputDir.lengthSq() > 0.001;
    if (hasInput) _inputDir.normalize();
    const wantsRun = Boolean(keys['ShiftLeft'] || keys['ShiftRight'] || touch.run);
    const seatPhase = seatPhaseRef.current;

    // Allow natural stand-up when pressing movement keys or touch jump while seated
    if (seatPhase === 'seated' && enabledRef.current && (hasInput || touch.jumpQueued)) {
      touch.jumpQueued = false;
      beginStandRef.current();
    }

    // Handle active paired social interaction (handshake, hug, kiss) vs seating vs standing locomotion
    let disp = 0;
    let actualDx = 0;
    let actualDz = 0;
    let yawDiff = 0;
    let linearAccel = 0;
    let sitTransitionMidBend = 0;

    const selfId = visitorSync.getSelfId();
    const activeSocialSession =
      selfId && seatPhaseRef.current === 'standing' ? visitorSync.getSessionForVisitor(selfId) : null;
    let socialPose: SocialJointPose | null = null;
    if (activeSocialSession && selfId) {
      const elapsedMs = Math.max(0, visitorSync.getServerNowMs() - activeSocialSession.startedAt);
      if (elapsedMs <= activeSocialSession.totalDurationMs + 160) {
        socialPose = evaluatePairedSocialPose(activeSocialSession, selfId, elapsedMs, t);
        lastSocialPoseRef.current = socialPose;
      }
    }

    if (wheelRide != null) {
      const p = cabinSeatPosition(wheelRide, wheelAngle(visitorSync.getServerNowMs()));
      pos.set(p.x, p.y, p.z);
      charYawRef.current = -Math.PI / 2;
      vel.x = 0;
      vel.y = 0;
      vel.z = 0;
      actualSpeedRef.current = 0;
      prevSpeedRef.current = 0;
      groundedRef.current = true;
      seatBlendRef.current = 1;
      if (rootRef.current) {
        rootRef.current.position.copy(pos);
        rootRef.current.rotation.y = charYawRef.current;
      }
    } else if (socialPose) {
      // Cancel cleanly if user intentionally pushes movement keys continuously
      if (enabledRef.current && hasInput && socialPose.phase !== 'approaching') {
        socialMoveCancelHoldRef.current += dt;
        if (socialMoveCancelHoldRef.current > 0.32) {
          visitorSync.cancelActiveSocial();
          socialMoveCancelHoldRef.current = 0;
        }
      } else {
        socialMoveCancelHoldRef.current = 0;
      }

      const prevX = pos.x;
      const prevZ = pos.z;
      const alpha = 1 - Math.exp(-14 * dt);
      pos.x = THREE.MathUtils.lerp(pos.x, socialPose.rootPosX, alpha);
      pos.z = THREE.MathUtils.lerp(pos.z, socialPose.rootPosZ, alpha);
      pos.y = getGroundHeight(pos.x, pos.z);
      resolveCharacterCollisions(pos, CHARACTER_RADIUS * 0.85, fColliders);

      actualDx = pos.x - prevX;
      actualDz = pos.z - prevZ;
      disp = Math.hypot(actualDx, actualDz);
      actualSpeedRef.current = THREE.MathUtils.damp(actualSpeedRef.current, disp / dt, 12, dt);
      prevSpeedRef.current = actualSpeedRef.current;

      yawDiff = wrapAngle(socialPose.rootYaw - charYawRef.current);
      charYawRef.current = wrapAngle(charYawRef.current + yawDiff * (1 - Math.exp(-13 * dt)));
      yawVelRef.current = 0;
      vel.x = 0;
      vel.y = 0;
      vel.z = 0;
      groundedRef.current = true;
      waveTimerRef.current = 0;

      if (rootRef.current) {
        rootRef.current.position.set(pos.x, pos.y, pos.z);
        rootRef.current.rotation.y = charYawRef.current;
      }
    } else if (seatPhaseRef.current !== 'standing' && activeSeatRef.current) {
      const seat = activeSeatRef.current;
      vel.x = 0;
      vel.y = 0;
      vel.z = 0;
      actualSpeedRef.current = 0;
      prevSpeedRef.current = 0;
      groundedRef.current = true;
      yawVelRef.current = 0;

      if (seatPhaseRef.current === 'sitting_down') {
        seatProgressRef.current = Math.min(1, seatProgressRef.current + dt / SIT_DOWN_DURATION);
        const u = easeInOutCubic(seatProgressRef.current);
        pos.x = THREE.MathUtils.lerp(sitStartPosRef.current.x, seat.seatPos[0], u);
        pos.z = THREE.MathUtils.lerp(sitStartPosRef.current.z, seat.seatPos[2], u);
        pos.y = getGroundHeight(seat.seatPos[0], seat.seatPos[2]);
        const dYaw = wrapAngle(seat.facingYaw - sitStartYawRef.current);
        charYawRef.current = wrapAngle(sitStartYawRef.current + dYaw * u);
        seatBlendRef.current = u;
        sitTransitionMidBend = Math.sin(u * Math.PI); // natural forward bend as hips lower
        if (seatProgressRef.current >= 1) {
          seatPhaseRef.current = 'seated';
        }
      } else if (seatPhaseRef.current === 'seated') {
        pos.x = seat.seatPos[0];
        pos.z = seat.seatPos[2];
        pos.y = getGroundHeight(seat.seatPos[0], seat.seatPos[2]);
        charYawRef.current = seat.facingYaw;
        seatBlendRef.current = 1;
      } else if (seatPhaseRef.current === 'standing_up') {
        seatProgressRef.current = Math.min(1, seatProgressRef.current + dt / STAND_UP_DURATION);
        const u = easeInOutCubic(seatProgressRef.current);
        pos.x = THREE.MathUtils.lerp(sitStartPosRef.current.x, seat.standExitPos[0], u);
        pos.z = THREE.MathUtils.lerp(sitStartPosRef.current.z, seat.standExitPos[2], u);
        pos.y = getGroundHeight(seat.standExitPos[0], seat.standExitPos[2]);
        seatBlendRef.current = 1 - u;
        sitTransitionMidBend = Math.sin(u * Math.PI) * 0.9; // lean forward over knees to rise
        if (seatProgressRef.current >= 1) {
          resolveCharacterCollisions(pos, CHARACTER_RADIUS, fColliders);
          seatPhaseRef.current = 'standing';
          activeSeatRef.current = null;
          seatBlendRef.current = 0;
          onSeatedChangeRef.current?.(null);
        }
      }

      if (rootRef.current) {
        rootRef.current.position.set(pos.x, pos.y, pos.z);
        rootRef.current.rotation.y = charYawRef.current;
      }
    } else {
      socialMoveCancelHoldRef.current = 0;

    // 2. Realistic horizontal velocity with momentum, acceleration, deceleration & reversal pivot braking
    const targetSpeed = hasInput ? (wantsRun ? RUN_SPEED : WALK_SPEED) : 0;
    const targetVx = hasInput ? _inputDir.x * targetSpeed : 0;
    const targetVz = hasInput ? _inputDir.z * targetSpeed : 0;

    const currentHorizSpeed = Math.hypot(vel.x, vel.z);
    let accelRate = DECEL_RATE;
    if (!groundedRef.current) {
      accelRate = AIR_ACCEL;
    } else if (hasInput) {
      if (currentHorizSpeed > 0.4) {
        const dot = (vel.x * _inputDir.x + vel.z * _inputDir.z) / currentHorizSpeed;
        accelRate = dot < -0.25 ? PIVOT_BRAKE : wantsRun ? RUN_ACCEL : WALK_ACCEL;
      } else {
        accelRate = wantsRun ? RUN_ACCEL : WALK_ACCEL;
      }
    }

    // Exponentially-smoothed vector acceleration (real weight on start/stop & direction changes)
    const dvx = targetVx - vel.x;
    const dvz = targetVz - vel.z;
    const dvLen = Math.hypot(dvx, dvz);
    const maxStep = accelRate * dt;
    if (dvLen <= maxStep) {
      vel.x = targetVx;
      vel.z = targetVz;
    } else {
      const inv = maxStep / dvLen;
      vel.x += dvx * inv;
      vel.z += dvz * inv;
    }

    // Kill tiny drift residue cleanly when stopped
    if (!hasInput && Math.hypot(vel.x, vel.z) < 0.04) {
      vel.x = 0;
      vel.z = 0;
    }

    const prevX = pos.x;
    const prevZ = pos.z;

    // 3. Collision detection against walls, furniture, dais, AND mounted artwork frames.
    // Sub-step fast movement so a run cannot tunnel through a thin wall or gate
    // between rendered frames on lower-refresh displays.
    const moveX = vel.x * dt;
    const moveZ = vel.z * dt;
    const moveDistance = Math.hypot(moveX, moveZ);
    const moveSteps = Math.min(4, Math.max(1, Math.ceil(moveDistance / 0.16)));
    for (let step = 0; step < moveSteps; step += 1) {
      pos.x += moveX / moveSteps;
      pos.z += moveZ / moveSteps;
      resolveCharacterCollisions(pos, CHARACTER_RADIUS, fColliders);
    }

    // Cancel velocity component pushing into a wall so the character doesn't jitter or slide feet
    actualDx = pos.x - prevX;
    actualDz = pos.z - prevZ;
    disp = Math.hypot(actualDx, actualDz);
    if (Math.hypot(vel.x, vel.z) > 0.05 && disp < Math.hypot(vel.x, vel.z) * dt * 0.92) {
      const measVx = actualDx / dt;
      const measVz = actualDz / dt;
      vel.x = THREE.MathUtils.damp(vel.x, measVx, 14, dt);
      vel.z = THREE.MathUtils.damp(vel.z, measVz, 14, dt);
    }

    const rawActualSpeed = disp / dt;
    actualSpeedRef.current = THREE.MathUtils.damp(actualSpeedRef.current, rawActualSpeed, 14, dt);
    linearAccel = THREE.MathUtils.clamp((actualSpeedRef.current - prevSpeedRef.current) / dt, -8, 8);
    prevSpeedRef.current = actualSpeedRef.current;

    // 4. Smooth speed-adaptive character turning & turn angular velocity tracking
    let targetYaw = charYawRef.current;
    if (hasInput) {
      targetYaw = Math.atan2(-_inputDir.x, -_inputDir.z);
    } else if (actualSpeedRef.current > 0.2) {
      targetYaw = Math.atan2(-actualDx, -actualDz);
    }
    yawDiff = wrapAngle(targetYaw - charYawRef.current);
    const turnResponsiveness =
      actualSpeedRef.current > 3.2 ? 7.6 : hasInput ? 9.8 : 6.0;
    const prevYaw = charYawRef.current;
    const yawStep = yawDiff * (1 - Math.exp(-turnResponsiveness * dt));
    charYawRef.current = wrapAngle(charYawRef.current + yawStep);
    const instantYawVel = wrapAngle(charYawRef.current - prevYaw) / dt;
    yawVelRef.current = THREE.MathUtils.damp(yawVelRef.current, instantYawVel, 10, dt);

    // 5. Vertical gravity, ramp traversal & weighted landing compression
    const groundY = getGroundHeight(pos.x, pos.z);
    if (!groundedRef.current) {
      airTimeRef.current += dt;
      vel.y -= GRAVITY * dt;
      pos.y += vel.y * dt;
      if (pos.y <= groundY) {
        const impactSpeed = Math.abs(vel.y);
        pos.y = groundY;
        vel.y = 0;
        groundedRef.current = true;
        // Weighted landing knee-cushion dip proportional to fall speed
        landingDipRef.current = Math.min(0.11, impactSpeed * 0.017);
        landingVelRef.current.v = 0;
      }
    } else {
      if (groundY < pos.y - 0.34) {
        groundedRef.current = false;
        airTimeRef.current = 0;
      } else {
        pos.y = THREE.MathUtils.damp(pos.y, groundY, 24, dt);
      }
    }

    // Spring-recover landing knee compression
    landingDipRef.current = smoothDampScalar(
      landingDipRef.current,
      0,
      landingVelRef.current,
      0.16,
      dt
    );

    if (rootRef.current) {
      rootRef.current.position.set(pos.x, pos.y, pos.z);
      rootRef.current.rotation.y = charYawRef.current;
    }
    } // end standing locomotion block

    // 6. Displacement-locked human gait cycle (ZERO sliding feet!)
    const targetGaitWeight =
      groundedRef.current ? smoothstep01((actualSpeedRef.current - 0.08) / 0.55) : 0;
    gaitWeightRef.current = THREE.MathUtils.damp(
      gaitWeightRef.current,
      targetGaitWeight,
      targetGaitWeight > gaitWeightRef.current ? 12 : 9,
      dt
    );

    const targetRunBlend = smoothstep01((actualSpeedRef.current - 2.65) / 2.25);
    runBlendRef.current = THREE.MathUtils.damp(runBlendRef.current, targetRunBlend, 8.5, dt);

    const gw = gaitWeightRef.current;
    const rb = runBlendRef.current;
    const strideLen = THREE.MathUtils.lerp(WALK_STRIDE_LEN, RUN_STRIDE_LEN, rb);

    if (groundedRef.current && disp > 1e-5) {
      // Exact arc-length advancement locked to post-collision travel distance
      stridePhaseRef.current = (stridePhaseRef.current + (disp / strideLen) * Math.PI * 2) % (Math.PI * 2);
    }

    const pL = stridePhaseRef.current;
    const pR = pL + Math.PI;

    // Sample left & right biomechanical leg joints
    const leftGait = sampleLegGait(pL, rb, gw);
    const rightGait = sampleLegGait(pR, rb, gw);

    // Subtle pivot turn-in-place stepping when rotating significantly while stationary
    let turnStepL = 0;
    let turnStepR = 0;
    if (groundedRef.current && gw < 0.2 && Math.abs(yawVelRef.current) > 0.55) {
      turnStepRef.current += Math.abs(yawVelRef.current) * dt * 2.4;
      const lift = Math.sin(turnStepRef.current) * Math.min(1, Math.abs(yawVelRef.current) / 2.5);
      turnStepL = Math.max(0, lift) * 0.16;
      turnStepR = Math.max(0, -lift) * 0.16;
    }

    // Idle relaxed contrapposto micro-pose when standing still
    const idleWeight = 1 - gw;
    const breath = Math.sin(t * 1.65);

    let lHipX = leftGait.hipX + turnStepL * 0.45;
    let lKneeX = leftGait.kneeX - turnStepL * 0.9;
    let lAnkleX = leftGait.ankleX + turnStepL * 0.35;

    let rHipX = rightGait.hipX + turnStepR * 0.45 - 0.03 * idleWeight;
    let rKneeX = rightGait.kneeX - turnStepR * 0.9 - 0.035 * idleWeight;
    let rAnkleX = rightGait.ankleX + turnStepR * 0.35;

    // Airborne jump / fall pose (graceful asymmetric athletic tuck)
    if (!groundedRef.current) {
      const airBlend = smoothstep01(airTimeRef.current / 0.12);
      const rising = vel.y > 0;
      lHipX = THREE.MathUtils.lerp(lHipX, rising ? 0.42 : 0.18, airBlend);
      lKneeX = THREE.MathUtils.lerp(lKneeX, rising ? -0.78 : -0.42, airBlend);
      lAnkleX = THREE.MathUtils.lerp(lAnkleX, rising ? -0.25 : 0.08, airBlend);
      rHipX = THREE.MathUtils.lerp(rHipX, rising ? -0.18 : 0.32, airBlend);
      rKneeX = THREE.MathUtils.lerp(rKneeX, rising ? -0.45 : -0.62, airBlend);
      rAnkleX = THREE.MathUtils.lerp(rAnkleX, rising ? -0.18 : 0.05, airBlend);
    }

    // Landing knee compression absorbs shock naturally
    if (landingDipRef.current > 0.004 && groundedRef.current) {
      const dip = landingDipRef.current * 4.2;
      lHipX += dip * 0.42;
      lKneeX -= dip * 0.88;
      lAnkleX += dip * 0.46;
      rHipX += dip * 0.42;
      rKneeX -= dip * 0.88;
      rAnkleX += dip * 0.46;
    }

    // Tilt planted feet flush with the North Dais ramp slope when climbing/descending
    const slopeZ = getGroundSlopeZ(pos.x, pos.z);
    if (groundedRef.current && Math.abs(slopeZ) > 0.001) {
      const facingNegZ = Math.cos(charYawRef.current); // +1 facing up ramp (-Z), -1 down (+Z)
      const rampPitch = Math.atan(slopeZ * facingNegZ);
      lAnkleX += rampPitch * 0.72;
      rAnkleX += rampPitch * 0.72;
    }

    // Pelvis counter-twist, lateral weight shift & hip drop (left hip forward = negative Y rotation)
    const pelvisYaw = -Math.cos(pL) * THREE.MathUtils.lerp(0.085, 0.135, rb) * gw;
    const pelvisRoll =
      -Math.sin(pL) * THREE.MathUtils.lerp(0.028, 0.042, rb) * gw +
      0.018 * idleWeight; // gentle gallery contrapposto hip tilt
    const pelvisShiftX =
      -Math.sin(pL) * THREE.MathUtils.lerp(0.018, 0.024, rb) * gw -
      0.016 * idleWeight;

    // EXACT foot-ground contact solver: keep the lowest planted boot sole flush at y = 0.000
    const leftLowestY =
      getLowestSoleOffsetFromHip(lHipX, lKneeX, lAnkleX) - HIP_OFFSET_X * Math.sin(pelvisRoll);
    const rightLowestY =
      getLowestSoleOffsetFromHip(rHipX, rKneeX, rAnkleX) + HIP_OFFSET_X * Math.sin(pelvisRoll);
    const lowestSoleFromHip = Math.min(leftLowestY, rightLowestY);

    const seatW = seatBlendRef.current;
    const isChair = activeSeatRef.current?.kind === 'chair';
    const seatedHipY = (activeSeatRef.current?.seatPos[1] ?? 0.44) + 0.068;

    let pelvisY = groundedRef.current
      ? Math.max(0.72, -lowestSoleFromHip)
      : HIP_Y_REST;
    // Slight soft pelvis breathing settle when totally idle
    if (groundedRef.current && gw < 0.05) {
      pelvisY = Math.max(0.72, -lowestSoleFromHip) - landingDipRef.current * 0.25;
    }

    let finalPelvisX = pelvisShiftX * (1 - seatW);
    let finalPelvisY = THREE.MathUtils.lerp(pelvisY, seatedHipY, seatW);
    let finalPelvisYaw = pelvisYaw * (1 - seatW);
    let finalPelvisRoll = pelvisRoll * (1 - seatW);

    // Blend legs seamlessly into exact floor-grounded seated pose
    if (seatW > 0.001) {
      const sHipL = isChair ? 1.44 : 1.49;
      const sHipR = isChair ? 1.4 : 1.45; // subtle human asymmetry
      const legL = solveSeatedLeg(seatedHipY, sHipL);
      const legR = solveSeatedLeg(seatedHipY, sHipR);

      lHipX = THREE.MathUtils.lerp(lHipX, sHipL, seatW);
      lKneeX = THREE.MathUtils.lerp(lKneeX, legL.kneeX, seatW);
      lAnkleX = THREE.MathUtils.lerp(lAnkleX, legL.ankleX, seatW);

      rHipX = THREE.MathUtils.lerp(rHipX, sHipR, seatW);
      rKneeX = THREE.MathUtils.lerp(rKneeX, legR.kneeX, seatW);
      rAnkleX = THREE.MathUtils.lerp(rAnkleX, legR.ankleX, seatW);
    }

    const dancingActive =
      isDancingPropRef.current &&
      seatW < 0.1 &&
      groundedRef.current &&
      actualSpeedRef.current < 0.25 &&
      !isDrivingRef.current;
    danceBlendRef.current = THREE.MathUtils.damp(danceBlendRef.current, dancingActive ? 1 : 0, 10, dt);
    const danceW = danceBlendRef.current;

    if (danceW > 0.002 && seatW < 0.1) {
      finalPelvisY = THREE.MathUtils.lerp(finalPelvisY, HIP_Y_REST - 0.038 - Math.abs(Math.sin(t * 6.5)) * 0.035, danceW);
      finalPelvisRoll = THREE.MathUtils.lerp(finalPelvisRoll, Math.sin(t * 3.25) * 0.07, danceW);
      finalPelvisYaw = THREE.MathUtils.lerp(finalPelvisYaw, Math.cos(t * 3.25) * 0.09, danceW);
      lHipX = THREE.MathUtils.lerp(lHipX, 0.14 + Math.sin(t * 6.5) * 0.12, danceW);
      rHipX = THREE.MathUtils.lerp(rHipX, 0.14 - Math.sin(t * 6.5) * 0.12, danceW);
      lKneeX = THREE.MathUtils.lerp(lKneeX, -0.22 - Math.max(0, Math.sin(t * 6.5)) * 0.22, danceW);
      rKneeX = THREE.MathUtils.lerp(rKneeX, -0.22 - Math.max(0, -Math.sin(t * 6.5)) * 0.22, danceW);
    }

    // Smoothly blend social interaction weight so limbs never snap on start/cancel/release
    const targetSocialWeight = socialPose ? socialPose.blendWeight : 0;
    socialBlendRef.current = THREE.MathUtils.damp(socialBlendRef.current, targetSocialWeight, 11, dt);
    const sw = socialBlendRef.current;
    const activeSP = socialPose ?? lastSocialPoseRef.current;

    if (sw > 0.002 && activeSP) {
      finalPelvisY = THREE.MathUtils.lerp(finalPelvisY, activeSP.pelvisY, sw);
      finalPelvisYaw = THREE.MathUtils.lerp(finalPelvisYaw, activeSP.pelvisYaw, sw);
      finalPelvisRoll = THREE.MathUtils.lerp(finalPelvisRoll, activeSP.pelvisRoll, sw);
      lHipX = THREE.MathUtils.lerp(lHipX, activeSP.leftHipX, sw);
      lKneeX = THREE.MathUtils.lerp(lKneeX, activeSP.leftKneeX, sw);
      lAnkleX = THREE.MathUtils.lerp(lAnkleX, activeSP.leftAnkleX, sw);
      rHipX = THREE.MathUtils.lerp(rHipX, activeSP.rightHipX, sw);
      rKneeX = THREE.MathUtils.lerp(rKneeX, activeSP.rightKneeX, sw);
      rAnkleX = THREE.MathUtils.lerp(rAnkleX, activeSP.rightAnkleX, sw);
    }

    if (pelvisRef.current) {
      pelvisRef.current.position.set(finalPelvisX, finalPelvisY, 0);
      pelvisRef.current.rotation.set(0, finalPelvisYaw, finalPelvisRoll);
    }

    if (leftHipRef.current) {
      const lHipZ = sw > 0.002 && activeSP ? THREE.MathUtils.lerp(-0.025 * seatW, activeSP.leftHipZ, sw) : -0.025 * seatW;
      leftHipRef.current.rotation.set(lHipX, 0.06 * seatW, lHipZ);
    }
    if (leftKneeRef.current) leftKneeRef.current.rotation.x = lKneeX;
    if (leftAnkleRef.current) leftAnkleRef.current.rotation.x = lAnkleX;
    if (rightHipRef.current) {
      const rHipZ = sw > 0.002 && activeSP ? THREE.MathUtils.lerp(0.025 * seatW, activeSP.rightHipZ, sw) : 0.025 * seatW;
      rightHipRef.current.rotation.set(rHipX, -0.06 * seatW, rHipZ);
    }
    if (rightKneeRef.current) rightKneeRef.current.rotation.x = rKneeX;
    if (rightAnkleRef.current) rightAnkleRef.current.rotation.x = rAnkleX;

    // Upper body spine: forward dynamic lean, turn banking, acceleration pitch, counter-rotation
    // + reclined backrest lean on chairs, poised upright lean on benches, or intimate partner lean
    const seatedSpinePitch = (isChair ? 0.16 : 0.03) + breath * 0.011;
    const standingSpinePitch =
      (THREE.MathUtils.lerp(-0.035, -0.155, rb) * gw) -
      THREE.MathUtils.clamp(linearAccel * 0.011, -0.055, 0.065) -
      landingDipRef.current * 0.75 +
      breath * 0.008 * idleWeight;
    const desiredSpinePitch =
      THREE.MathUtils.lerp(standingSpinePitch, seatedSpinePitch, seatW) -
      sitTransitionMidBend * 0.34;
    let desiredSpineRoll =
      (THREE.MathUtils.clamp(yawVelRef.current * Math.min(1, actualSpeedRef.current / 2.2) * 0.032, -0.11, 0.11) -
        pelvisRoll * 0.55) *
      (1 - seatW);
    const spineYaw = -pelvisYaw * 1.48 * (1 - seatW); // classic human arm/shoulder counter-twist

    let finalDesiredPitch = desiredSpinePitch;
    if (danceW > 0.002 && seatW < 0.1) {
      finalDesiredPitch = THREE.MathUtils.lerp(desiredSpinePitch, -0.06 + Math.sin(t * 6.5) * 0.05, danceW);
      desiredSpineRoll = THREE.MathUtils.lerp(desiredSpineRoll, Math.sin(t * 3.25) * 0.06, danceW);
    }

    spinePitchRef.current = THREE.MathUtils.damp(spinePitchRef.current, finalDesiredPitch, 10, dt);
    spineRollRef.current = THREE.MathUtils.damp(spineRollRef.current, desiredSpineRoll, 9, dt);

    const outSpinePitch =
      sw > 0.002 && activeSP ? THREE.MathUtils.lerp(spinePitchRef.current, activeSP.spinePitch, sw) : spinePitchRef.current;
    const outSpineYaw =
      sw > 0.002 && activeSP ? THREE.MathUtils.lerp(spineYaw, activeSP.spineYaw, sw) : spineYaw;
    const outSpineRoll =
      sw > 0.002 && activeSP ? THREE.MathUtils.lerp(spineRollRef.current, activeSP.spineRoll, sw) : spineRollRef.current;

    if (spineRef.current) {
      spineRef.current.position.y = 0.06 + breath * 0.007 * (idleWeight + seatW * 0.6);
      spineRef.current.rotation.set(outSpinePitch, outSpineYaw, outSpineRoll);
    }

    // Articulated arms, clavicles, wrists & fingers
    const armAmp = THREE.MathUtils.lerp(0.32, 0.78, rb) * gw;
    const standLeftArmX = -Math.cos(pL) * armAmp + 0.04 * idleWeight;
    const standRightArmX = -Math.cos(pR) * armAmp + 0.04 * idleWeight;

    const baseElbow = THREE.MathUtils.lerp(0.18, THREE.MathUtils.lerp(0.46, 1.38, rb), gw);
    const standLeftElbowX = baseElbow + Math.max(0, standLeftArmX) * (0.28 + 0.2 * rb);
    const standRightElbowX = baseElbow + Math.max(0, standRightArmX) * (0.28 + 0.2 * rb);

    const seatArmX = isChair ? 0.36 : 0.42;
    const seatElbowX = isChair ? 1.05 : 1.0;

    const wavingActive = waveTimerRef.current > 0 && seatW < 0.25 && groundedRef.current && sw < 0.25;
    socialWaveBlendRef.current = THREE.MathUtils.damp(
      socialWaveBlendRef.current,
      wavingActive ? 1 : 0,
      10,
      dt
    );
    const waveW = socialWaveBlendRef.current;

    let finalLeftArmX = THREE.MathUtils.lerp(groundedRef.current ? standLeftArmX : -0.35, seatArmX, seatW);
    let finalLeftArmY = THREE.MathUtils.lerp(0, -0.14, seatW);
    let finalLeftArmZ = THREE.MathUtils.lerp(0.09 + rb * 0.06, 0.14, seatW);
    let finalLeftElbowX = THREE.MathUtils.lerp(groundedRef.current ? standLeftElbowX : 0.75, seatElbowX, seatW);
    let finalLeftElbowY = 0;
    let finalLeftElbowZ = THREE.MathUtils.lerp(0, -0.18, seatW);

    const baseRightArmX = THREE.MathUtils.lerp(groundedRef.current ? standRightArmX : -0.25, seatArmX, seatW);
    const baseRightElbowX = THREE.MathUtils.lerp(groundedRef.current ? standRightElbowX : 0.65, seatElbowX, seatW);
    const baseRightArmZ = THREE.MathUtils.lerp(-(0.09 + rb * 0.06), -0.14, seatW);

    let finalRightArmX = THREE.MathUtils.lerp(baseRightArmX, 2.04, waveW);
    let finalRightArmY = THREE.MathUtils.lerp(THREE.MathUtils.lerp(0, 0.14, seatW), -0.16, waveW);
    let finalRightArmZ = THREE.MathUtils.lerp(baseRightArmZ, 0.42 + Math.sin(t * 8.4) * 0.2, waveW);
    let finalRightElbowX = THREE.MathUtils.lerp(baseRightElbowX, 0.74 + Math.sin(t * 8.4) * 0.15, waveW);
    let finalRightElbowY = 0;
    let finalRightElbowZ = THREE.MathUtils.lerp(0, 0.18, seatW * (1 - waveW));

    if (danceW > 0.002 && seatW < 0.25) {
      finalLeftArmX = THREE.MathUtils.lerp(finalLeftArmX, 1.35 + Math.sin(t * 6.5) * 0.32, danceW);
      finalLeftArmZ = THREE.MathUtils.lerp(finalLeftArmZ, 0.42 + Math.cos(t * 3.25) * 0.15, danceW);
      finalLeftElbowX = THREE.MathUtils.lerp(finalLeftElbowX, 1.25 + Math.sin(t * 6.5 + 0.4) * 0.28, danceW);
      finalRightArmX = THREE.MathUtils.lerp(finalRightArmX, 1.35 - Math.sin(t * 6.5) * 0.32, danceW * (1 - waveW));
      finalRightArmZ = THREE.MathUtils.lerp(finalRightArmZ, -0.42 - Math.cos(t * 3.25) * 0.15, danceW * (1 - waveW));
      finalRightElbowX = THREE.MathUtils.lerp(finalRightElbowX, 1.25 - Math.sin(t * 6.5 + 0.4) * 0.28, danceW * (1 - waveW));
    }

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
      finalLeftArmX = THREE.MathUtils.lerp(finalLeftArmX, activeSP.leftArmEuler[0], sw);
      finalLeftArmY = THREE.MathUtils.lerp(finalLeftArmY, activeSP.leftArmEuler[1], sw);
      finalLeftArmZ = THREE.MathUtils.lerp(finalLeftArmZ, activeSP.leftArmEuler[2], sw);
      finalLeftElbowX = THREE.MathUtils.lerp(finalLeftElbowX, activeSP.leftElbowEuler[0], sw);
      finalLeftElbowY = THREE.MathUtils.lerp(finalLeftElbowY, activeSP.leftElbowEuler[1], sw);
      finalLeftElbowZ = THREE.MathUtils.lerp(finalLeftElbowZ, activeSP.leftElbowEuler[2], sw);

      finalRightArmX = THREE.MathUtils.lerp(finalRightArmX, activeSP.rightArmEuler[0], sw);
      finalRightArmY = THREE.MathUtils.lerp(finalRightArmY, activeSP.rightArmEuler[1], sw);
      finalRightArmZ = THREE.MathUtils.lerp(finalRightArmZ, activeSP.rightArmEuler[2], sw);
      finalRightElbowX = THREE.MathUtils.lerp(finalRightElbowX, activeSP.rightElbowEuler[0], sw);
      finalRightElbowY = THREE.MathUtils.lerp(finalRightElbowY, activeSP.rightElbowEuler[1], sw);
      finalRightElbowZ = THREE.MathUtils.lerp(finalRightElbowZ, activeSP.rightElbowEuler[2], sw);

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

    if (leftArmRef.current) leftArmRef.current.rotation.set(finalLeftArmX, finalLeftArmY, finalLeftArmZ);
    if (leftForearmRef.current) leftForearmRef.current.rotation.set(finalLeftElbowX, finalLeftElbowY, finalLeftElbowZ);
    if (leftWristRef.current) leftWristRef.current.rotation.set(lWristX, lWristY, lWristZ);
    if (leftFingersRef.current) leftFingersRef.current.rotation.z = lFingerCurl;
    if (leftThumbRef.current) leftThumbRef.current.rotation.z = 0.22 + lThumbCurl * 0.42;

    if (rightArmRef.current) rightArmRef.current.rotation.set(finalRightArmX, finalRightArmY, finalRightArmZ);
    if (rightForearmRef.current) rightForearmRef.current.rotation.set(finalRightElbowX, finalRightElbowY, finalRightElbowZ);
    if (rightWristRef.current) rightWristRef.current.rotation.set(rWristX, rWristY, rWristZ);
    if (rightFingersRef.current) rightFingersRef.current.rotation.z = -rFingerCurl;
    if (rightThumbRef.current) rightThumbRef.current.rotation.z = -(0.22 + rThumbCurl * 0.42);

    // Secondary motion on cashmere scarf tail & crossbody satchel
    if (scarfTailRef.current) {
      const wind = Math.min(0.45, actualSpeedRef.current * 0.065) + Math.sin(pL * 2) * 0.04 * gw;
      scarfTailRef.current.rotation.x = 0.08 + wind + Math.max(0, -vel.y * 0.04) - seatW * 0.1;
      scarfTailRef.current.rotation.z = -0.06 - outSpineRoll * 0.6;
    }
    if (satchelRef.current) {
      satchelRef.current.rotation.x = Math.sin(pL) * 0.08 * gw + actualSpeedRef.current * 0.015;
      satchelRef.current.rotation.z = THREE.MathUtils.lerp(0.12 - Math.abs(yawVelRef.current) * 0.04, 0.24, seatW);
    }

    // Neck & head gaze + social face articulation
    let targetHeadYaw = THREE.MathUtils.clamp(yawDiff * 0.42, -0.36, 0.36);
    let targetHeadPitch = -spinePitchRef.current * 0.55;
    if (waveW > 0.15) {
      targetHeadYaw = THREE.MathUtils.lerp(targetHeadYaw, -0.1, waveW);
      targetHeadPitch = THREE.MathUtils.lerp(targetHeadPitch, 0.05, waveW);
    } else if ((gw < 0.12 || seatW > 0.5) && nearbyIdRef.current && sw < 0.1) {
      const nearbyEx = exhibitsRef.current.find((e) => e.artworkId === nearbyIdRef.current);
      if (nearbyEx) {
        const toArtYaw = Math.atan2(-(nearbyEx.worldPos.x - pos.x), -(nearbyEx.worldPos.z - pos.z));
        const rel = wrapAngle(toArtYaw - charYawRef.current);
        if (Math.abs(rel) < 1.35) {
          targetHeadYaw = THREE.MathUtils.clamp(rel * 0.72, -0.62, 0.62);
          targetHeadPitch = seatW > 0.5 ? 0.11 : 0.09; // gentle upward gallery gaze
        }
      }
    } else if (gw < 0.12 || seatW > 0.5) {
      targetHeadYaw = Math.sin(t * 0.42) * (seatW > 0.5 ? 0.22 : 0.14);
      targetHeadPitch = Math.sin(t * 0.28) * 0.03 + (seatW > 0.5 ? 0.02 : 0);
    }
    if (danceW > 0.002 && seatW < 0.25) {
      targetHeadPitch = THREE.MathUtils.lerp(targetHeadPitch, 0.08 + Math.sin(t * 6.5) * 0.08, danceW);
      targetHeadYaw = THREE.MathUtils.lerp(targetHeadYaw, -Math.sin(t * 3.25) * 0.07, danceW);
    }
    headYawRef.current = THREE.MathUtils.damp(headYawRef.current, targetHeadYaw, 5.5, dt);
    headPitchRef.current = THREE.MathUtils.damp(headPitchRef.current, targetHeadPitch, 5.0, dt);

    const neckPitch = sw > 0.002 && activeSP ? activeSP.neckPitch * sw : 0;
    const neckYaw = sw > 0.002 && activeSP ? activeSP.neckYaw * sw : 0;
    const neckRoll = sw > 0.002 && activeSP ? activeSP.neckRoll * sw : 0;
    if (neckRef.current) {
      neckRef.current.rotation.set(neckPitch, neckYaw, neckRoll);
    }

    const outHeadPitch =
      sw > 0.002 && activeSP ? THREE.MathUtils.lerp(headPitchRef.current, activeSP.headPitch, sw) : headPitchRef.current;
    const outHeadYaw =
      sw > 0.002 && activeSP
        ? THREE.MathUtils.lerp(headYawRef.current - outSpineYaw * 0.55, activeSP.headYaw, sw)
        : headYawRef.current - outSpineYaw * 0.55;
    const outHeadRoll =
      sw > 0.002 && activeSP
        ? THREE.MathUtils.lerp(-outSpineRoll * 0.45 - 0.05 * waveW, activeSP.headRoll, sw)
        : -outSpineRoll * 0.45 - 0.05 * waveW;

    if (headRef.current) {
      headRef.current.rotation.set(outHeadPitch, outHeadYaw, outHeadRoll);
    }

    // Organic eye blinking + gentle eyelid soften/close on embrace/kiss + subtle smile/pucker
    let lidClose = 0;
    if (blinkTimerRef.current > 0) {
      blinkTimerRef.current = Math.max(0, blinkTimerRef.current - dt);
      lidClose = Math.sin((1 - blinkTimerRef.current / 0.15) * Math.PI);
    } else if (t >= nextBlinkRef.current) {
      blinkTimerRef.current = 0.15;
      nextBlinkRef.current = t + 3.0 + (Math.sin(t * 11.7) + 1) * 1.4;
    }
    const finalLidClose =
      sw > 0.002 && activeSP ? Math.max(lidClose, activeSP.eyeCloseTarget * sw) : lidClose;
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
    }

    const nowSec = performance.now() * 0.001;
    if (wheelRide != null) {
      cameraRig.fixedPose = true;
      cameraRig.pivot.set(pos.x + 0.72, pos.y + 1.23, pos.z);
      cameraRig.desiredPosition.copy(cameraRig.pivot);
      cameraRig.lookTarget.set(
        cameraRig.pivot.x - Math.sin(camYawRef.current) * 8,
        cameraRig.pivot.y - Math.sin(camPitchRef.current) * 8,
        cameraRig.pivot.z - Math.cos(camYawRef.current) * 8
      );
      cameraRig.fov = 60;
    } else {
      cameraRig.fixedPose = false;
      if (socialPose && socialPose.phase !== 'approaching' && nowSec - cameraRig.lastManualLookTime > 1.2) {
        const sideViewYaw = wrapAngle(charYawRef.current + 0.82);
        const diff = wrapAngle(sideViewYaw - camYawRef.current);
        camYawRef.current = wrapAngle(camYawRef.current + diff * (1 - Math.exp(-3.2 * dt)));
      } else if (enabledRef.current && actualSpeedRef.current > 0.7 && nowSec - cameraRig.lastManualLookTime > 1.7) {
        const alignDiff = wrapAngle(charYawRef.current - camYawRef.current);
        if (Math.abs(alignDiff) < 1.65) {
          camYawRef.current = wrapAngle(camYawRef.current + alignDiff * (1 - Math.exp(-0.95 * dt)));
        }
      }

      const socialCamDistBoost = socialPose && socialPose.phase !== 'approaching' ? -0.95 : 0;
      const targetDist = THREE.MathUtils.clamp(
        cameraRig.zoom.walking + rb * 0.45 - idleWeight * 0.16 - seatW * 0.42 + socialCamDistBoost,
        2.5,
        9
      );
      camDistCurrentRef.current = THREE.MathUtils.damp(camDistCurrentRef.current, targetDist, 5.5, dt);

      const camRightX = Math.cos(camYawRef.current);
      const camRightZ = -Math.sin(camYawRef.current);
      const shoulderOffset = 0.32 * Math.min(1, camDistCurrentRef.current / 2.6) * (socialPose ? 0.25 : 1);
      const camHeadBob = Math.abs(Math.sin(pL)) * THREE.MathUtils.lerp(0.011, 0.022, rb) * gw * (1 - seatW);
      const basePivotHeight = THREE.MathUtils.lerp(1.48, 1.15, seatW);

      cameraRig.pivot.set(
        pos.x + camRightX * shoulderOffset + vel.x * 0.055,
        pos.y + basePivotHeight - landingDipRef.current * 0.45 + camHeadBob,
        pos.z + camRightZ * shoulderOffset + vel.z * 0.055
      );

      let teleportDollyOffset = 0;
      let teleportLiftOffset = 0;
      if (teleportTransitionRef.current > 0.001) {
        teleportTransitionRef.current = Math.max(
          0,
          teleportTransitionRef.current - dt / TELEPORT_SETTLE_DURATION
        );
        const settle = easeInOutCubic(teleportTransitionRef.current);
        teleportDollyOffset = settle * 1.15;
        teleportLiftOffset = settle * 0.42;
      }

      const cosPitch = Math.cos(camPitchRef.current);
      const sinPitch = Math.sin(camPitchRef.current);
      const lookUpFactor = THREE.MathUtils.clamp(Math.max(0, -camPitchRef.current) / 0.62, 0, 1);
      const armDist = camDistCurrentRef.current + teleportDollyOffset;
      _idealCamPos.set(
        cameraRig.pivot.x + Math.sin(camYawRef.current) * cosPitch * armDist,
        cameraRig.pivot.y + sinPitch * armDist * 0.92 + 0.14 - lookUpFactor * 0.22 + teleportLiftOffset,
        cameraRig.pivot.z + Math.cos(camYawRef.current) * cosPitch * armDist
      );
      cameraRig.desiredPosition.copy(_idealCamPos);
      cameraRig.lookTarget.set(
        cameraRig.pivot.x - Math.sin(camYawRef.current) * 0.45,
        cameraRig.pivot.y + 0.04 + lookUpFactor * 0.18,
        cameraRig.pivot.z - Math.cos(camYawRef.current) * 0.45
      );
      cameraRig.followYaw = charYawRef.current;
      cameraRig.orbitYawOffset = wrapAngle(camYawRef.current - charYawRef.current);
      cameraRig.colliders = cameraCollidersRef.current;
      cameraRig.fov = THREE.MathUtils.lerp(50, 56, rb * gw);
    }
    cameraRig.ready = true;
    // 8. Room change & nearby artwork telemetry (throttled ~8Hz)
    if (t - lastTelemetryRef.current > 0.12) {
      lastTelemetryRef.current = t;

      const room = getRoomAtPosition(pos.x, pos.z);
      if (room.id !== lastRoomIdRef.current) {
        lastRoomIdRef.current = room.id;
        onRoomChange(room);
      }

      if (onPlayerPositionUpdate) {
        onPlayerPositionUpdate(pos.x, pos.z, charYawRef.current);
      }

      let closestId: string | null = null;
      let closestDist = 4.1;
      for (const ex of exhibitsRef.current) {
        const d = Math.hypot(ex.worldPos.x - pos.x, ex.worldPos.z - pos.z);
        if (d < closestDist) {
          closestDist = d;
          closestId = ex.artworkId;
        }
      }
      if (closestId !== nearbyIdRef.current) {
        nearbyIdRef.current = closestId;
        onNearbyArtworkChange(closestId);
      }

      // Detect nearest sittable bench seat or lounge/reception chair when standing
      let closestSeat: SeatSpot | null = null;
      if (seatPhaseRef.current === 'standing') {
        let bestSeatDist = SEAT_INTERACT_RADIUS;
        const playerOutside = pos.z >= GATE_Z - 0.5;
        for (const s of ALL_SEAT_SPOTS) {
          if (!gateOpenRef.current && playerOutside && s.seatPos[2] < GATE_Z) {
            continue;
          }
          if (visitorSync.isSeatOccupied(s.id)) {
            continue;
          }
          const d = Math.hypot(s.seatPos[0] - pos.x, s.seatPos[2] - pos.z);
          if (d < bestSeatDist) {
            bestSeatDist = d;
            closestSeat = s;
          }
        }
      }
      if (closestSeat?.id !== nearbySeatRef.current?.id) {
        nearbySeatRef.current = closestSeat;
        onNearbySeatChangeRef.current?.(closestSeat);
      }

      // Report outdoor campus zone (null inside existing museum rooms)
      const cZone = getCampusZoneLabel(pos.x, pos.z);
      const cKey = cZone ? `${cZone.code}:${cZone.title}` : null;
      if (cKey !== lastCampusZoneRef.current) {
        lastCampusZoneRef.current = cKey;
        onCampusZoneChangeRef.current?.(cZone);
      }

      // Detect nearest outdoor campus interactive target (Ticket Counter, Car, Security Scanner, DJ Festival Booth)
      let nextCampus: NearbyCampusTarget = null;
      if (wheelRide != null) {
        nextCampus = { kind: 'ferris_wheel', label: 'Observation Wheel · Exit at platform' };
      } else if (Math.hypot(pos.x - WHEEL_TICKET_POINT.x, pos.z - WHEEL_TICKET_POINT.z) < 1.7) {
        nextCampus = { kind: 'wheel_ticket', label: 'Observation Wheel · Ride tickets' };
      } else if (Math.hypot(pos.x - WHEEL_BOARD_POINT.x, pos.z - WHEEL_BOARD_POINT.z) < 1.7) {
        nextCampus = { kind: 'ferris_wheel', label: 'Observation Wheel · Board cabin' };
      } else if (Math.hypot(pos.x - FESTIVAL_ORIGIN.x, pos.z - (FESTIVAL_ORIGIN.z + 1)) < 3.8) {
        nextCampus = {
          kind: 'dj_booth',
          label: 'Festival DJ Console · Open Mixer (E)',
        };
      } else if (Math.hypot(pos.x - TICKET_COUNTER_POS[0], pos.z - TICKET_COUNTER_POS[2]) < TICKET_INTERACT_RADIUS) {
        nextCampus = {
          kind: 'ticket_counter',
          label: ticketOwnedRef.current ? 'View Admission Pass' : 'Ticket Counter · Purchase Pass',
        };
      } else if (Math.hypot(pos.x - SCANNER_POS[0], pos.z - SCANNER_POS[2]) < SCANNER_INTERACT_RADIUS) {
        nextCampus = {
          kind: 'scanner',
          label: gateOpenRef.current ? 'Security Gate Open' : 'Digital Ticket Scanner',
        };
      } else if (bikePosRef?.current && Math.hypot(pos.x - bikePosRef.current.x, pos.z - bikePosRef.current.z) < VEHICLE_INTERACT_RADIUS) {
        if (remoteBikeDriverPresentRef.current) {
          if (!remoteBikePassengerPresentRef.current) nextCampus = { kind: 'bike_passenger', label: 'Superbike · Ride Passenger' };
        } else {
          nextCampus = { kind: 'bike', label: 'Superbike · Ride' };
        }
      } else if (vehiclePosRef?.current) {
        const vd = Math.hypot(pos.x - vehiclePosRef.current.x, pos.z - vehiclePosRef.current.z);
        if (vd < VEHICLE_INTERACT_RADIUS) {
          if (remoteDriverPresentRef.current) {
            if (!remotePassengerPresentRef.current) {
              nextCampus = {
                kind: 'vehicle_passenger',
                label: 'Grand Tourer GT · Ride Passenger',
              };
            }
          } else {
            nextCampus = {
              kind: 'vehicle',
              label: 'Grand Tourer GT · Drive',
            };
          }
        }
      }
      if (nextCampus?.kind !== nearbyCampusRef.current?.kind || nextCampus?.label !== nearbyCampusRef.current?.label) {
        nearbyCampusRef.current = nextCampus;
        onNearbyCampusChangeRef.current?.(nextCampus);
      }

      // Detect nearest genuine connected remote visitor for social interaction prompt
      let closestVisitor: NearbyVisitorTarget | null = null;
      if (seatPhaseRef.current === 'standing' && !isDrivingRef.current) {
        let bestVDist = SOCIAL_PROXIMITY_RADIUS;
        for (const rv of visitorSync.remoteVisitors.values()) {
          if (rv.vehicleRole !== 'none' || rv.animState === 'sit') continue;
          if (Math.abs(rv.y - pos.y) > 0.55) continue;
          const vd = Math.hypot(rv.x - pos.x, rv.z - pos.z);
          if (vd < bestVDist) {
            bestVDist = vd;
            closestVisitor = {
              id: rv.id,
              displayName: rv.displayName,
              distance: vd,
              socialPrefs: rv.socialPrefs,
            };
          }
        }
      }
      const nextVisitorKey = closestVisitor
        ? `${closestVisitor.id}:${closestVisitor.displayName}:${closestVisitor.socialPrefs?.dnd ? 1 : 0}:${closestVisitor.socialPrefs?.allowRomantic !== false ? 1 : 0}`
        : null;
      if (nextVisitorKey !== nearbyVisitorKeyRef.current) {
        nearbyVisitorKeyRef.current = nextVisitorKey;
        onNearbyVisitorChangeRef.current?.(closestVisitor);
      }

      // Broadcast live position & pose to real connected visitors (~13Hz rate-limited inside visitorSync)
      let animState: VisitorAnimState = 'idle';
      if (wheelRide != null) animState = 'sit';
      else if (waveTimerRef.current > 0) animState = 'wave';
      else if (seatPhaseRef.current === 'seated' || seatPhaseRef.current === 'sitting_down') animState = 'sit';
      else if (!groundedRef.current) animState = 'jump';
      else if (actualSpeedRef.current > 3.6) animState = 'run';
      else if (actualSpeedRef.current > 0.25) animState = 'walk';
      else if (dancingActive || danceW > 0.4) animState = 'dance';
      visitorSync.sendMove({
        x: pos.x,
        y: pos.y,
        z: pos.z,
        yaw: charYawRef.current,
        speed: actualSpeedRef.current,
        animState,
        vehicleRole: 'none',
      });
    }
  });

  return (
    <group ref={rootRef}>
      {/* Soft architectural contact shadow grounded flush beneath both feet */}
      <mesh ref={contactShadowRef} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.011, 0]}>
        <planeGeometry args={[1.05, 1.05]} />
        <meshBasicMaterial
          map={shadowTex}
          transparent
          opacity={0.72}
          depthWrite={false}
        />
      </mesh>

      <VisitorAvatarMesh
        appearance={appearance}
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
    </group>
  );
}
