import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { SECURITY_GUARD_POS, TICKET_EMPLOYEE_POS } from './campusLayout';
import { createContactShadowMap } from './textures';
import { ScanOutcome } from '../types/campus';

export interface MuseumNPCsProps {
  playerPosRef: React.MutableRefObject<{ x: number; z: number; yaw: number }>;
  ticketOwned: boolean;
  ticketModalOpen: boolean;
  ticketHandoverNonce: number;
  scannerModalOpen: boolean;
  lastScanOutcome: ScanOutcome;
  gateOpen: boolean;
  onEmployeeGreeting?: () => void;
  onGuardGreeting?: () => void;
}

function wrapAngle(a: number): number {
  let out = a;
  while (out > Math.PI) out -= Math.PI * 2;
  while (out < -Math.PI) out += Math.PI * 2;
  return out;
}

/**
 * Generates crisp miniature uniform badge texture (name tag or security shield).
 */
function createBadgeTexture(label: string, accent: string, bg: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 192;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 192, 64);
  ctx.strokeStyle = accent;
  ctx.lineWidth = 4;
  ctx.strokeRect(4, 4, 184, 56);
  ctx.fillStyle = accent;
  ctx.font = '700 24px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, 96, 33);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Shared blinking + natural gaze state updater for articulated human NPCs.
 */
function useBlinkState(seedOffset: number) {
  const nextBlinkRef = useRef(2.2 + seedOffset);
  const blinkTimerRef = useRef(0);
  const doubleBlinkRef = useRef(false);

  return (t: number, dt: number): number => {
    if (blinkTimerRef.current > 0) {
      blinkTimerRef.current = Math.max(0, blinkTimerRef.current - dt);
      const prog = 1 - blinkTimerRef.current / 0.16;
      return Math.sin(prog * Math.PI); // smooth 0 -> 1 (closed) -> 0
    }
    if (t >= nextBlinkRef.current) {
      blinkTimerRef.current = 0.16;
      if (doubleBlinkRef.current) {
        doubleBlinkRef.current = false;
        nextBlinkRef.current = t + 3.2 + ((Math.sin(t * 17.3 + seedOffset) + 1) * 1.4);
      } else {
        const isDouble = Math.sin(t * 9.7 + seedOffset) > 0.65;
        doubleBlinkRef.current = isDouble;
        nextBlinkRef.current = isDouble
          ? t + 0.28
          : t + 2.8 + ((Math.sin(t * 13.1 + seedOffset) + 1) * 1.5);
      }
    }
    return 0;
  };
}

/**
 * Detailed articulated Ticket Counter Concierge NPC standing behind the Ticket Pavilion desk.
 * Faces +Z (south toward arriving visitors). Tracks approaching visitors, greets with natural
 * hand gestures, talks while checkout is open, and performs a ticket handover animation with
 * a visible golden pass card upon purchase confirmation.
 */
function TicketEmployeeNPC({
  playerPosRef,
  ticketModalOpen,
  ticketHandoverNonce,
  shadowTex,
  onGreeting,
}: {
  playerPosRef: React.MutableRefObject<{ x: number; z: number; yaw: number }>;
  ticketModalOpen: boolean;
  ticketHandoverNonce: number;
  shadowTex: THREE.CanvasTexture;
  onGreeting?: () => void;
}) {
  const rootRef = useRef<THREE.Group>(null);
  const spineRef = useRef<THREE.Group>(null);
  const headRef = useRef<THREE.Group>(null);
  const leftLidRef = useRef<THREE.Mesh>(null);
  const rightLidRef = useRef<THREE.Mesh>(null);
  const mouthRef = useRef<THREE.Mesh>(null);

  const lArmRef = useRef<THREE.Group>(null);
  const lForearmRef = useRef<THREE.Group>(null);
  const rArmRef = useRef<THREE.Group>(null);
  const rForearmRef = useRef<THREE.Group>(null);
  const ticketCardRef = useRef<THREE.Mesh>(null);

  const badgeTex = useMemo(() => createBadgeTexture('E. CHEN', '#D4A373', '#161412'), []);
  useEffect(() => () => badgeTex.dispose(), [badgeTex]);

  const blink = useBlinkState(0.7);
  const handoverTimerRef = useRef(0);
  const lastNonceRef = useRef(ticketHandoverNonce);
  const torsoYawRef = useRef(0);
  const headYawRef = useRef(0);
  const headPitchRef = useRef(0);
  const greetFiredRef = useRef(false);
  const greetWaveTimerRef = useRef(0);

  useFrame((state, rawDt) => {
    const dt = Math.min(0.05, Math.max(0.001, rawDt));
    const t = state.clock.elapsedTime;

    // Trigger handover animation when purchase completes
    if (ticketHandoverNonce !== lastNonceRef.current) {
      lastNonceRef.current = ticketHandoverNonce;
      if (ticketHandoverNonce > 0) {
        handoverTimerRef.current = 2.8;
      }
    }
    if (handoverTimerRef.current > 0) {
      handoverTimerRef.current = Math.max(0, handoverTimerRef.current - dt);
    }

    const px = playerPosRef.current.x;
    const pz = playerPosRef.current.z;
    const dx = px - TICKET_EMPLOYEE_POS[0];
    const dz = pz - TICKET_EMPLOYEE_POS[2];
    const dist = Math.hypot(dx, dz);
    if (dist > 44 && handoverTimerRef.current === 0 && greetWaveTimerRef.current === 0) return;
    const visitorNear = dist < 6.8 && dz > -0.5;

    // Fire welcoming greeting wave once per visitor approach
    if (visitorNear && !greetFiredRef.current) {
      greetFiredRef.current = true;
      greetWaveTimerRef.current = 1.65;
      onGreeting?.();
    } else if (dist > 9.5) {
      greetFiredRef.current = false;
    }
    if (greetWaveTimerRef.current > 0) {
      greetWaveTimerRef.current = Math.max(0, greetWaveTimerRef.current - dt);
    }

    // Smooth gaze & torso tracking toward approaching visitor
    const desiredYaw = visitorNear
      ? THREE.MathUtils.clamp(Math.atan2(dx, dz), -0.95, 0.95)
      : Math.sin(t * 0.35) * 0.16;
    const desiredPitch = visitorNear ? 0.04 : Math.sin(t * 0.28) * 0.03;

    torsoYawRef.current = THREE.MathUtils.damp(torsoYawRef.current, desiredYaw * 0.45, 4.5, dt);
    headYawRef.current = THREE.MathUtils.damp(headYawRef.current, desiredYaw * 0.55, 6.0, dt);
    headPitchRef.current = THREE.MathUtils.damp(headPitchRef.current, desiredPitch, 5.5, dt);

    const breathe = Math.sin(t * 1.9);
    const sway = Math.sin(t * 0.65) * 0.012;
    const isHandingOver = handoverTimerRef.current > 0;
    const isGreeting = greetWaveTimerRef.current > 0;
    const isTalking = ticketModalOpen || isGreeting || isHandingOver;

    if (spineRef.current) {
      spineRef.current.rotation.set(
        breathe * 0.012 + (isHandingOver ? 0.12 : 0),
        torsoYawRef.current,
        sway
      );
      spineRef.current.position.y = 0.93 + breathe * 0.008;
    }

    if (headRef.current) {
      const talkNod = isTalking ? Math.sin(t * 4.8) * 0.04 : 0;
      headRef.current.rotation.set(
        headPitchRef.current + talkNod,
        headYawRef.current,
        Math.sin(t * 1.3) * 0.025
      );
    }

    // Organic eye blinking
    const lidClose = blink(t, dt);
    if (leftLidRef.current) leftLidRef.current.scale.y = 0.15 + lidClose * 0.95;
    if (rightLidRef.current) rightLidRef.current.scale.y = 0.15 + lidClose * 0.95;

    // Subtle talking jaw/mouth animation
    if (mouthRef.current) {
      const openAmt = isTalking ? Math.abs(Math.sin(t * 9.5)) * 0.75 + 0.15 : 0.08;
      mouthRef.current.scale.y = 0.4 + openAmt;
    }

    // Expressive arm pose blending: idle resting -> wave greeting -> talking gestures -> ticket handover
    let lArmX = 0.14;
    let lArmZ = -0.14;
    let lElbX = -0.42;
    let rArmX = 0.14;
    let rArmZ = 0.14;
    let rElbX = -0.42;

    if (isHandingOver) {
      // Right arm gracefully extends forward holding the newly issued digital ticket pass
      rArmX = -1.18;
      rArmZ = -0.06;
      rElbX = -0.25;
      lArmX = -0.42;
      lElbX = -0.95;
    } else if (isGreeting) {
      // Warm friendly greeting wave with right hand
      rArmX = -1.45;
      rArmZ = -0.42 + Math.sin(t * 7.8) * 0.22;
      rElbX = -0.95 + Math.sin(t * 7.8) * 0.16;
      lArmX = 0.08;
      lElbX = -0.52;
    } else if (ticketModalOpen) {
      // Natural conversational gestures while visitor browses admission tiers
      lArmX = -0.58 + Math.sin(t * 2.6) * 0.14;
      lArmZ = -0.18;
      lElbX = -1.05 + Math.cos(t * 3.1) * 0.12;
      rArmX = -0.52 + Math.cos(t * 2.3) * 0.15;
      rArmZ = 0.18;
      rElbX = -1.1 + Math.sin(t * 2.9) * 0.12;
    } else {
      // Relaxed poised counter posture
      lArmX = -0.26 + breathe * 0.02;
      lElbX = -0.82;
      rArmX = -0.24 - breathe * 0.02;
      rElbX = -0.85;
    }

    const dampK = 7.0;
    if (lArmRef.current) {
      lArmRef.current.rotation.x = THREE.MathUtils.damp(lArmRef.current.rotation.x, lArmX, dampK, dt);
      lArmRef.current.rotation.z = THREE.MathUtils.damp(lArmRef.current.rotation.z, lArmZ, dampK, dt);
    }
    if (lForearmRef.current) {
      lForearmRef.current.rotation.x = THREE.MathUtils.damp(lForearmRef.current.rotation.x, lElbX, dampK, dt);
    }
    if (rArmRef.current) {
      rArmRef.current.rotation.x = THREE.MathUtils.damp(rArmRef.current.rotation.x, rArmX, dampK, dt);
      rArmRef.current.rotation.z = THREE.MathUtils.damp(rArmRef.current.rotation.z, rArmZ, dampK, dt);
    }
    if (rForearmRef.current) {
      rForearmRef.current.rotation.x = THREE.MathUtils.damp(rForearmRef.current.rotation.x, rElbX, dampK, dt);
    }

    if (ticketCardRef.current) {
      ticketCardRef.current.visible = isHandingOver;
    }

    if (rootRef.current) {
      rootRef.current.position.set(
        TICKET_EMPLOYEE_POS[0],
        TICKET_EMPLOYEE_POS[1],
        TICKET_EMPLOYEE_POS[2]
      );
      rootRef.current.rotation.y = wrapAngle(0);
    }
  });

  return (
    <group ref={rootRef} position={TICKET_EMPLOYEE_POS}>
      {/* Ground contact shadow */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.008, 0]}>
        <planeGeometry args={[0.92, 0.92]} />
        <meshBasicMaterial map={shadowTex} transparent opacity={0.62} depthWrite={false} />
      </mesh>

      {/* Grounded Legs & Polished Shoes */}
      {[-0.095, 0.095].map((lx, i) => (
        <group key={i} position={[lx, 0, 0]}>
          <mesh position={[0, 0.48, 0]} castShadow>
            <cylinderGeometry args={[0.072, 0.056, 0.86, 14]} />
            <meshStandardMaterial color="#1E2126" roughness={0.86} metalness={0.02} />
          </mesh>
          <mesh position={[0, 0.04, 0.04]} castShadow>
            <boxGeometry args={[0.09, 0.075, 0.21]} />
            <meshStandardMaterial color="#161412" roughness={0.34} />
          </mesh>
        </group>
      ))}

      {/* Articulated Upper Torso / Concierge Blazer */}
      <group ref={spineRef} position={[0, 0.93, 0]}>
        {/* Lower waist & hips */}
        <mesh position={[0, 0.02, 0]} scale={[1.15, 0.72, 0.76]} castShadow>
          <cylinderGeometry args={[0.148, 0.142, 0.24, 18]} />
          <meshStandardMaterial color="#232830" roughness={0.84} metalness={0.02} />
        </mesh>
        {/* Tailored blazer chest */}
        <mesh position={[0, 0.28, 0]} scale={[1.18, 1.0, 0.78]} castShadow>
          <cylinderGeometry args={[0.172, 0.146, 0.42, 20]} />
          <meshStandardMaterial color="#262B34" roughness={0.82} metalness={0.02} />
        </mesh>
        {/* Crisp ivory dress shirt V-insert */}
        <mesh position={[0, 0.34, 0.118]}>
          <boxGeometry args={[0.11, 0.22, 0.035]} />
          <meshStandardMaterial color="#ECE6DC" roughness={0.78} />
        </mesh>
        {/* Champagne silk neck tie / concierge scarf accent */}
        <mesh position={[0, 0.31, 0.138]}>
          <boxGeometry args={[0.036, 0.18, 0.015]} />
          <meshStandardMaterial color="#C89E5E" roughness={0.45} metalness={0.28} />
        </mesh>
        {/* Brass Employee Name Badge */}
        <mesh position={[0.095, 0.355, 0.136]}>
          <planeGeometry args={[0.072, 0.024]} />
          <meshStandardMaterial map={badgeTex} roughness={0.32} metalness={0.5} />
        </mesh>

        {/* Sculpted Head & Animated Face (facing +Z) */}
        <group ref={headRef} position={[0, 0.51, 0]}>
          {/* Neck */}
          <mesh position={[0, 0.035, 0]}>
            <cylinderGeometry args={[0.045, 0.052, 0.09, 14]} />
            <meshStandardMaterial color="#D5AD90" roughness={0.62} />
          </mesh>
          {/* Cranium / Face */}
          <mesh position={[0, 0.165, 0.004]} scale={[0.9, 1.06, 0.96]} castShadow>
            <sphereGeometry args={[0.112, 24, 20]} />
            <meshStandardMaterial color="#D5AD90" roughness={0.56} />
          </mesh>
          {/* Sculpted nose bridge */}
          <mesh position={[0, 0.155, 0.105]} scale={[0.45, 0.9, 0.55]}>
            <coneGeometry args={[0.022, 0.046, 10]} />
            <meshStandardMaterial color="#C89D80" roughness={0.58} />
          </mesh>
          {/* Ears */}
          {[-0.102, 0.102].map((ex) => (
            <mesh key={ex} position={[ex, 0.165, -0.006]} scale={[0.36, 0.85, 0.6]}>
              <sphereGeometry args={[0.025, 10, 10]} />
              <meshStandardMaterial color="#C89D80" roughness={0.6} />
            </mesh>
          ))}
          {/* Brows */}
          {[-0.037, 0.037].map((bx) => (
            <mesh key={bx} position={[bx, 0.205, 0.094]}>
              <boxGeometry args={[0.034, 0.008, 0.012]} />
              <meshStandardMaterial color="#241C16" roughness={0.85} />
            </mesh>
          ))}
          {/* Eyes (sclera + dark iris + animated skin eyelids) */}
          {[-0.037, 0.037].map((ex, idx) => (
            <group key={idx} position={[ex, 0.184, 0.092]}>
              <mesh scale={[1.1, 0.85, 0.6]}>
                <sphereGeometry args={[0.014, 12, 10]} />
                <meshStandardMaterial color="#F2EFEA" roughness={0.22} />
              </mesh>
              <mesh position={[0, 0, 0.007]}>
                <circleGeometry args={[0.007, 10]} />
                <meshStandardMaterial color="#201914" roughness={0.18} />
              </mesh>
              <mesh
                ref={idx === 0 ? leftLidRef : rightLidRef}
                position={[0, 0.006, 0.009]}
                scale={[1.15, 0.15, 0.5]}
              >
                <boxGeometry args={[0.028, 0.024, 0.012]} />
                <meshStandardMaterial color="#CE9F82" roughness={0.6} />
              </mesh>
            </group>
          ))}
          {/* Subtle animated mouth / smile */}
          <mesh ref={mouthRef} position={[0, 0.122, 0.097]} scale={[1.0, 0.48, 0.5]}>
            <boxGeometry args={[0.042, 0.014, 0.012]} />
            <meshStandardMaterial color="#9E6258" roughness={0.62} />
          </mesh>
          {/* Neat dark sculpted hair */}
          <mesh position={[0, 0.205, -0.018]} scale={[0.98, 0.94, 1.05]}>
            <sphereGeometry args={[0.115, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.62]} />
            <meshStandardMaterial color="#1A1512" roughness={0.76} />
          </mesh>
          <mesh position={[0, 0.16, -0.095]} scale={[0.9, 0.72, 0.42]}>
            <sphereGeometry args={[0.072, 12, 10]} />
            <meshStandardMaterial color="#1A1512" roughness={0.78} />
          </mesh>
        </group>

        {/* Left Arm */}
        <group ref={lArmRef} position={[-0.22, 0.42, 0]}>
          <mesh position={[0, -0.14, 0]} castShadow>
            <capsuleGeometry args={[0.046, 0.20, 8, 12]} />
            <meshStandardMaterial color="#262B34" roughness={0.82} metalness={0.02} />
          </mesh>
          <group ref={lForearmRef} position={[0, -0.275, 0]}>
            <mesh position={[0, -0.12, 0]}>
              <capsuleGeometry args={[0.039, 0.17, 8, 12]} />
              <meshStandardMaterial color="#262B34" roughness={0.84} metalness={0.02} />
            </mesh>
            <mesh position={[0, -0.24, 0.01]} scale={[0.72, 1.05, 0.56]}>
              <sphereGeometry args={[0.036, 12, 10]} />
              <meshStandardMaterial color="#D5AD90" roughness={0.56} />
            </mesh>
          </group>
        </group>

        {/* Right Arm (greets & hands over digital admission pass card) */}
        <group ref={rArmRef} position={[0.22, 0.42, 0]}>
          <mesh position={[0, -0.14, 0]} castShadow>
            <capsuleGeometry args={[0.046, 0.20, 8, 12]} />
            <meshStandardMaterial color="#262B34" roughness={0.82} metalness={0.02} />
          </mesh>
          <group ref={rForearmRef} position={[0, -0.275, 0]}>
            <mesh position={[0, -0.12, 0]}>
              <capsuleGeometry args={[0.039, 0.17, 8, 12]} />
              <meshStandardMaterial color="#262B34" roughness={0.84} metalness={0.02} />
            </mesh>
            <mesh position={[0, -0.24, 0.01]} scale={[0.72, 1.05, 0.56]}>
              <sphereGeometry args={[0.036, 12, 10]} />
              <meshStandardMaterial color="#D5AD90" roughness={0.56} />
            </mesh>
            {/* Cream-and-champagne physical ticket card held during handover */}
            <mesh
              ref={ticketCardRef}
              visible={false}
              position={[0, -0.26, 0.095]}
              rotation={[-0.65, 0, 0]}
            >
              <boxGeometry args={[0.095, 0.008, 0.145]} />
              <meshStandardMaterial
                color="#F5EDE0"
                emissive="#D4A373"
                emissiveIntensity={0.42}
                roughness={0.35}
              />
            </mesh>
          </group>
        </group>
      </group>
    </group>
  );
}

/**
 * Detailed articulated Security Guard NPC stationed beside the entrance gates & digital scanner.
 * Observes visitors, blinks & tracks gaze naturally, holds a handheld optical QR scanner,
 * sweeps to verify passes, gestures warmly toward the museum doors on approval, or performs
 * a polite rejection gesture when entry is denied.
 */
function SecurityGuardNPC({
  playerPosRef,
  scannerModalOpen,
  lastScanOutcome,
  gateOpen,
  shadowTex,
  onGreeting,
}: {
  playerPosRef: React.MutableRefObject<{ x: number; z: number; yaw: number }>;
  scannerModalOpen: boolean;
  lastScanOutcome: ScanOutcome;
  gateOpen: boolean;
  shadowTex: THREE.CanvasTexture;
  onGreeting?: () => void;
}) {
  const rootRef = useRef<THREE.Group>(null);
  const spineRef = useRef<THREE.Group>(null);
  const headRef = useRef<THREE.Group>(null);
  const leftLidRef = useRef<THREE.Mesh>(null);
  const rightLidRef = useRef<THREE.Mesh>(null);
  const mouthRef = useRef<THREE.Mesh>(null);
  const lArmRef = useRef<THREE.Group>(null);
  const lForearmRef = useRef<THREE.Group>(null);
  const rArmRef = useRef<THREE.Group>(null);
  const rForearmRef = useRef<THREE.Group>(null);
  const scannerLedRef = useRef<THREE.MeshStandardMaterial>(null);

  const badgeTex = useMemo(() => createBadgeTexture('M. REID', '#E0B96B', '#141923'), []);
  useEffect(() => () => badgeTex.dispose(), [badgeTex]);

  const blink = useBlinkState(2.9);
  const torsoYawRef = useRef(0);
  const headYawRef = useRef(0);
  const headPitchRef = useRef(0);
  const greetFiredRef = useRef(false);
  const gestureTimerRef = useRef(0);
  const gestureKindRef = useRef<'none' | 'greet' | 'approved' | 'denied'>('none');
  const prevOutcomeRef = useRef<ScanOutcome>(lastScanOutcome);

  useFrame((state, rawDt) => {
    const dt = Math.min(0.05, Math.max(0.001, rawDt));
    const t = state.clock.elapsedTime;

    // Trigger gesture animation on new verification outcome
    if (lastScanOutcome !== prevOutcomeRef.current) {
      prevOutcomeRef.current = lastScanOutcome;
      if (lastScanOutcome === 'approved') {
        gestureKindRef.current = 'approved';
        gestureTimerRef.current = 3.2;
      } else if (lastScanOutcome === 'missing' || lastScanOutcome === 'already_used') {
        gestureKindRef.current = 'denied';
        gestureTimerRef.current = 2.6;
      }
    }
    if (gestureTimerRef.current > 0) {
      gestureTimerRef.current = Math.max(0, gestureTimerRef.current - dt);
      if (gestureTimerRef.current === 0) gestureKindRef.current = 'none';
    }

    const px = playerPosRef.current.x;
    const pz = playerPosRef.current.z;
    const dx = px - SECURITY_GUARD_POS[0];
    const dz = pz - SECURITY_GUARD_POS[2];
    const dist = Math.hypot(dx, dz);
    if (dist > 44 && gestureTimerRef.current === 0 && gestureKindRef.current === 'none') return;
    const visitorNear = dist < 7.8 && dz > -1.0;

    if (visitorNear && !greetFiredRef.current) {
      greetFiredRef.current = true;
      if (gestureKindRef.current === 'none') {
        gestureKindRef.current = 'greet';
        gestureTimerRef.current = 1.4;
      }
      onGreeting?.();
    } else if (dist > 11.5) {
      greetFiredRef.current = false;
    }

    const desiredYaw = visitorNear
      ? THREE.MathUtils.clamp(Math.atan2(dx, dz), -1.05, 1.05)
      : Math.sin(t * 0.28) * 0.34;
    const desiredPitch = visitorNear ? 0.03 : 0.02 + Math.sin(t * 0.22) * 0.02;

    torsoYawRef.current = THREE.MathUtils.damp(torsoYawRef.current, desiredYaw * 0.42, 4.2, dt);
    headYawRef.current = THREE.MathUtils.damp(headYawRef.current, desiredYaw * 0.58, 5.5, dt);
    headPitchRef.current = THREE.MathUtils.damp(headPitchRef.current, desiredPitch, 5.0, dt);

    const breathe = Math.sin(t * 1.75);
    const gk = gestureKindRef.current;

    if (spineRef.current) {
      spineRef.current.rotation.set(breathe * 0.011, torsoYawRef.current, Math.sin(t * 0.55) * 0.01);
      spineRef.current.position.y = 0.94 + breathe * 0.008;
    }

    // Head animation: subtle polite shake when denied, welcoming nod when approved
    let extraYaw = 0;
    let extraPitch = 0;
    if (gk === 'denied') {
      extraYaw = Math.sin(t * 9.2) * 0.22;
    } else if (gk === 'approved') {
      extraPitch = Math.sin(t * 5.2) * 0.06;
    }
    if (headRef.current) {
      headRef.current.rotation.set(
        headPitchRef.current + extraPitch,
        headYawRef.current + extraYaw,
        0
      );
    }

    const lidClose = blink(t, dt);
    if (leftLidRef.current) leftLidRef.current.scale.y = 0.15 + lidClose * 0.95;
    if (rightLidRef.current) rightLidRef.current.scale.y = 0.15 + lidClose * 0.95;

    if (mouthRef.current) {
      const talking = scannerModalOpen || gk === 'greet' || gk === 'approved' || gk === 'denied';
      mouthRef.current.scale.y = talking ? 0.52 + Math.abs(Math.sin(t * 8.4)) * 0.55 : 0.42;
    }

    // Expressive guard arm poses
    let lArmX = 0.1;
    let lArmZ = -0.14;
    let lElbX = -0.3;
    let rArmX = 0.1;
    let rArmZ = 0.14;
    let rElbX = -0.35;

    if (gk === 'approved' || (gateOpen && scannerModalOpen)) {
      // Sweeping open-arm gesture inviting visitor through the opening glass gates
      lArmX = -1.05;
      lArmZ = -0.45 + Math.sin(t * 3.5) * 0.08;
      lElbX = -0.35;
      rArmX = -0.35;
      rElbX = -0.75;
    } else if (gk === 'denied') {
      // Polite raised open-palm stop gesture
      lArmX = -1.18;
      lArmZ = -0.15 + Math.sin(t * 6.5) * 0.12;
      lElbX = -0.62;
      rArmX = -0.18;
      rElbX = -0.65;
    } else if (scannerModalOpen) {
      // Realistic handheld optical scanner raise & horizontal scan sweep
      rArmX = -1.25;
      rArmZ = 0.08 + Math.sin(t * 4.4) * 0.24;
      rElbX = -0.32;
      lArmX = -0.25;
      lElbX = -0.82;
    } else if (gk === 'greet') {
      rArmX = -0.95;
      rArmZ = 0.24;
      rElbX = -0.88;
      lArmX = 0.08;
      lElbX = -0.35;
    } else {
      // Alert clasped/relaxed security stance
      lArmX = 0.06;
      lElbX = -0.46;
      rArmX = -0.12;
      rElbX = -0.62;
    }

    const dampK = 6.8;
    if (lArmRef.current) {
      lArmRef.current.rotation.x = THREE.MathUtils.damp(lArmRef.current.rotation.x, lArmX, dampK, dt);
      lArmRef.current.rotation.z = THREE.MathUtils.damp(lArmRef.current.rotation.z, lArmZ, dampK, dt);
    }
    if (lForearmRef.current) {
      lForearmRef.current.rotation.x = THREE.MathUtils.damp(lForearmRef.current.rotation.x, lElbX, dampK, dt);
    }
    if (rArmRef.current) {
      rArmRef.current.rotation.x = THREE.MathUtils.damp(rArmRef.current.rotation.x, rArmX, dampK, dt);
      rArmRef.current.rotation.z = THREE.MathUtils.damp(rArmRef.current.rotation.z, rArmZ, dampK, dt);
    }
    if (rForearmRef.current) {
      rForearmRef.current.rotation.x = THREE.MathUtils.damp(rForearmRef.current.rotation.x, rElbX, dampK, dt);
    }

    // Handheld optical scanner status LED
    if (scannerLedRef.current) {
      if (gk === 'approved' || gateOpen) {
        scannerLedRef.current.color.set('#34D399');
        scannerLedRef.current.emissive.set('#34D399');
        scannerLedRef.current.emissiveIntensity = 1.9;
      } else if (gk === 'denied') {
        scannerLedRef.current.color.set('#EF4444');
        scannerLedRef.current.emissive.set('#EF4444');
        scannerLedRef.current.emissiveIntensity = 2.0;
      } else {
        scannerLedRef.current.color.set('#D4A373');
        scannerLedRef.current.emissive.set('#D4A373');
        scannerLedRef.current.emissiveIntensity = scannerModalOpen ? 2.2 : 1.0;
      }
    }

    if (rootRef.current) {
      rootRef.current.position.set(
        SECURITY_GUARD_POS[0],
        SECURITY_GUARD_POS[1],
        SECURITY_GUARD_POS[2]
      );
      rootRef.current.rotation.y = 0;
    }
  });

  return (
    <group ref={rootRef} position={SECURITY_GUARD_POS}>
      {/* Grounded contact shadow */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.008, 0]}>
        <planeGeometry args={[0.96, 0.96]} />
        <meshBasicMaterial map={shadowTex} transparent opacity={0.68} depthWrite={false} />
      </mesh>

      {/* Uniform Trousers & Duty Boots */}
      {[-0.1, 0.1].map((lx, i) => (
        <group key={i} position={[lx, 0, 0]}>
          <mesh position={[0, 0.49, 0]} castShadow>
            <cylinderGeometry args={[0.076, 0.06, 0.88, 14]} />
            <meshStandardMaterial color="#151922" roughness={0.86} metalness={0.02} />
          </mesh>
          <mesh position={[0, 0.042, 0.045]} castShadow>
            <boxGeometry args={[0.095, 0.082, 0.22]} />
            <meshStandardMaterial color="#111214" roughness={0.28} metalness={0.18} />
          </mesh>
        </group>
      ))}

      {/* Upper Body / Security Uniform Jacket */}
      <group ref={spineRef} position={[0, 0.94, 0]}>
        {/* Duty belt + brushed brass buckle */}
        <mesh position={[0, 0.045, 0]} scale={[1.18, 1.0, 0.8]}>
          <cylinderGeometry args={[0.155, 0.155, 0.055, 18]} />
          <meshStandardMaterial color="#111214" roughness={0.42} metalness={0.25} />
        </mesh>
        <mesh position={[0, 0.045, 0.128]}>
          <boxGeometry args={[0.06, 0.046, 0.022]} />
          <meshStandardMaterial color="#C89E5E" roughness={0.28} metalness={0.92} />
        </mesh>

        {/* Torso / Security Tunic */}
        <mesh position={[0, 0.28, 0]} scale={[1.22, 1.02, 0.8]} castShadow>
          <cylinderGeometry args={[0.18, 0.152, 0.44, 20]} />
          <meshStandardMaterial color="#1A2230" roughness={0.8} metalness={0.02} />
        </mesh>

        {/* Shoulder Epaulettes */}
        {[-0.175, 0.175].map((sx) => (
          <mesh key={sx} position={[sx, 0.47, 0]}>
            <boxGeometry args={[0.11, 0.022, 0.065]} />
            <meshStandardMaterial color="#2C384D" roughness={0.62} />
          </mesh>
        ))}

        {/* Shoulder Radio Mic Clip */}
        <mesh position={[-0.135, 0.425, 0.11]}>
          <boxGeometry args={[0.036, 0.055, 0.028]} />
          <meshStandardMaterial color="#101214" roughness={0.45} />
        </mesh>

        {/* Gold Security Shield Badge */}
        <mesh position={[-0.088, 0.36, 0.144]}>
          <cylinderGeometry args={[0.026, 0.018, 0.012, 6]} />
          <meshStandardMaterial color="#D4A373" roughness={0.24} metalness={0.95} />
        </mesh>

        {/* Security Name Plate */}
        <mesh position={[0.095, 0.36, 0.146]}>
          <planeGeometry args={[0.072, 0.024]} />
          <meshStandardMaterial map={badgeTex} roughness={0.3} metalness={0.5} />
        </mesh>

        {/* Tie & Collar */}
        <mesh position={[0, 0.36, 0.132]}>
          <boxGeometry args={[0.08, 0.16, 0.03]} />
          <meshStandardMaterial color="#D6DBE2" roughness={0.78} />
        </mesh>
        <mesh position={[0, 0.32, 0.148]}>
          <boxGeometry args={[0.032, 0.19, 0.014]} />
          <meshStandardMaterial color="#141820" roughness={0.72} />
        </mesh>

        {/* Head & Peaked Security Cap */}
        <group ref={headRef} position={[0, 0.52, 0]}>
          <mesh position={[0, 0.035, 0]}>
            <cylinderGeometry args={[0.048, 0.055, 0.092, 14]} />
            <meshStandardMaterial color="#B98768" roughness={0.62} />
          </mesh>
          <mesh position={[0, 0.168, 0.004]} scale={[0.92, 1.06, 0.98]} castShadow>
            <sphereGeometry args={[0.114, 24, 20]} />
            <meshStandardMaterial color="#B98768" roughness={0.58} />
          </mesh>
          {/* Nose */}
          <mesh position={[0, 0.156, 0.107]} scale={[0.48, 0.9, 0.58]}>
            <coneGeometry args={[0.023, 0.048, 10]} />
            <meshStandardMaterial color="#AA7859" roughness={0.58} />
          </mesh>
          {/* Ears */}
          {[-0.106, 0.106].map((ex) => (
            <mesh key={ex} position={[ex, 0.168, -0.006]} scale={[0.36, 0.85, 0.6]}>
              <sphereGeometry args={[0.025, 10, 10]} />
              <meshStandardMaterial color="#AA7859" roughness={0.62} />
            </mesh>
          ))}
          {/* Brows */}
          {[-0.038, 0.038].map((bx) => (
            <mesh key={bx} position={[bx, 0.208, 0.096]}>
              <boxGeometry args={[0.036, 0.009, 0.012]} />
              <meshStandardMaterial color="#181310" roughness={0.85} />
            </mesh>
          ))}
          {/* Blinking Eyes */}
          {[-0.038, 0.038].map((ex, idx) => (
            <group key={idx} position={[ex, 0.186, 0.094]}>
              <mesh scale={[1.1, 0.85, 0.6]}>
                <sphereGeometry args={[0.014, 12, 10]} />
                <meshStandardMaterial color="#F2EFEA" roughness={0.22} />
              </mesh>
              <mesh position={[0, 0, 0.007]}>
                <circleGeometry args={[0.007, 10]} />
                <meshStandardMaterial color="#1C1510" roughness={0.18} />
              </mesh>
              <mesh
                ref={idx === 0 ? leftLidRef : rightLidRef}
                position={[0, 0.006, 0.009]}
                scale={[1.15, 0.15, 0.5]}
              >
                <boxGeometry args={[0.028, 0.024, 0.012]} />
                <meshStandardMaterial color="#AD7D60" roughness={0.6} />
              </mesh>
            </group>
          ))}
          {/* Animated Mouth */}
          <mesh ref={mouthRef} position={[0, 0.123, 0.099]} scale={[1.0, 0.44, 0.5]}>
            <boxGeometry args={[0.044, 0.014, 0.012]} />
            <meshStandardMaterial color="#804E42" roughness={0.64} />
          </mesh>

          {/* Peaked Security Officer Cap + Glossy Visor + Gold Emblem */}
          <mesh position={[0, 0.245, 0]}>
            <cylinderGeometry args={[0.126, 0.112, 0.075, 18]} />
            <meshStandardMaterial color="#151B26" roughness={0.72} />
          </mesh>
          <mesh position={[0, 0.214, 0.105]} rotation={[0.18, 0, 0]} scale={[1.1, 0.2, 0.8]}>
            <sphereGeometry args={[0.095, 14, 10, 0, Math.PI]} />
            <meshStandardMaterial color="#0D0E10" roughness={0.18} metalness={0.35} />
          </mesh>
          <mesh position={[0, 0.252, 0.12]}>
            <circleGeometry args={[0.016, 8]} />
            <meshStandardMaterial color="#D4A373" roughness={0.22} metalness={0.95} />
          </mesh>
        </group>

        {/* Left Arm (open-arm welcome gesture / stop gesture) */}
        <group ref={lArmRef} position={[-0.232, 0.425, 0]}>
          <mesh position={[0, -0.142, 0]} castShadow>
            <capsuleGeometry args={[0.049, 0.21, 8, 12]} />
            <meshStandardMaterial color="#1A2230" roughness={0.8} metalness={0.02} />
          </mesh>
          <group ref={lForearmRef} position={[0, -0.28, 0]}>
            <mesh position={[0, -0.125, 0]}>
              <capsuleGeometry args={[0.042, 0.175, 8, 12]} />
              <meshStandardMaterial color="#1A2230" roughness={0.82} metalness={0.02} />
            </mesh>
            <mesh position={[0, -0.246, 0.01]} scale={[0.74, 1.08, 0.56]}>
              <sphereGeometry args={[0.038, 12, 10]} />
              <meshStandardMaterial color="#B98768" roughness={0.58} />
            </mesh>
          </group>
        </group>

        {/* Right Arm (holds handheld optical ticket scanner) */}
        <group ref={rArmRef} position={[0.232, 0.425, 0]}>
          <mesh position={[0, -0.142, 0]} castShadow>
            <capsuleGeometry args={[0.049, 0.21, 8, 12]} />
            <meshStandardMaterial color="#1A2230" roughness={0.8} metalness={0.02} />
          </mesh>
          <group ref={rForearmRef} position={[0, -0.28, 0]}>
            <mesh position={[0, -0.125, 0]}>
              <capsuleGeometry args={[0.042, 0.175, 8, 12]} />
              <meshStandardMaterial color="#1A2230" roughness={0.82} metalness={0.02} />
            </mesh>
            <mesh position={[0, -0.246, 0.01]} scale={[0.74, 1.08, 0.56]}>
              <sphereGeometry args={[0.038, 12, 10]} />
              <meshStandardMaterial color="#B98768" roughness={0.58} />
            </mesh>
            {/* Handheld Optical QR Scanner */}
            <group position={[0, -0.275, 0.068]} rotation={[0.45, 0, 0]}>
              <mesh>
                <boxGeometry args={[0.056, 0.14, 0.036]} />
                <meshStandardMaterial color="#18191B" roughness={0.38} metalness={0.62} />
              </mesh>
              <mesh position={[0, 0.072, 0.012]}>
                <boxGeometry args={[0.044, 0.014, 0.022]} />
                <meshStandardMaterial
                  ref={scannerLedRef}
                  color="#D4A373"
                  emissive="#D4A373"
                  emissiveIntensity={1.0}
                  toneMapped={false}
                />
              </mesh>
            </group>
          </group>
        </group>
      </group>
    </group>
  );
}

/**
 * Mounts both fully articulated museum campus NPCs sharing a single contact shadow texture.
 */
export function MuseumNPCs({
  playerPosRef,
  ticketModalOpen,
  ticketHandoverNonce,
  scannerModalOpen,
  lastScanOutcome,
  gateOpen,
  onEmployeeGreeting,
  onGuardGreeting,
}: MuseumNPCsProps) {
  const shadowTex = useMemo(() => createContactShadowMap(), []);
  useEffect(() => () => shadowTex.dispose(), [shadowTex]);

  return (
    <group>
      <TicketEmployeeNPC
        playerPosRef={playerPosRef}
        ticketModalOpen={ticketModalOpen}
        ticketHandoverNonce={ticketHandoverNonce}
        shadowTex={shadowTex}
        onGreeting={onEmployeeGreeting}
      />
      <SecurityGuardNPC
        playerPosRef={playerPosRef}
        scannerModalOpen={scannerModalOpen}
        lastScanOutcome={lastScanOutcome}
        gateOpen={gateOpen}
        shadowTex={shadowTex}
        onGreeting={onGuardGreeting}
      />
    </group>
  );
}
