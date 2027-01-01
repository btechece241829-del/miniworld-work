import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import type { LuckyAnimState } from '../types/visitor';
import { djAudio } from '../lib/djAudio';
import { createContactShadowMap } from './textures';

export const LUCKY_COLORS = {
  furGolden: '#C88A4B',
  furDeep: '#A66A33',
  furEar: '#8E5629',
  furCream: '#F6EFE2',
  nose: '#1F1916',
  eye: '#120E0B',
  tongue: '#DE7F88',
  collar: '#6B272D',
  tag: '#CFA668',
  heart: '#E88B96',
} as const;

export interface LuckyRigRefs {
  rootRef: React.RefObject<THREE.Group | null>;
  bodyRef: React.RefObject<THREE.Group | null>;
  chestRef: React.RefObject<THREE.Group | null>;
  neckRef: React.RefObject<THREE.Group | null>;
  headRef: React.RefObject<THREE.Group | null>;
  leftEarRef: React.RefObject<THREE.Group | null>;
  rightEarRef: React.RefObject<THREE.Group | null>;
  leftLidRef: React.RefObject<THREE.Mesh | null>;
  rightLidRef: React.RefObject<THREE.Mesh | null>;
  tongueRef: React.RefObject<THREE.Mesh | null>;
  tailRef: React.RefObject<THREE.Group | null>;
  tailTipRef: React.RefObject<THREE.Group | null>;
  flLegRef: React.RefObject<THREE.Group | null>;
  frLegRef: React.RefObject<THREE.Group | null>;
  blLegRef: React.RefObject<THREE.Group | null>;
  brLegRef: React.RefObject<THREE.Group | null>;
  heartsRef: React.RefObject<THREE.Group | null>;
}

export interface LuckyAnimVars {
  gaitPhase: number;
  wagPhase: number;
  nextBlink: number;
  blinkTimer: number;
  hopProgress: number; // 0..1 when jumping
  happyTimer: number; // >0 while petted/greeting
}

export function createLuckyAnimVars(): LuckyAnimVars {
  return {
    gaitPhase: Math.random() * Math.PI * 2,
    wagPhase: Math.random() * Math.PI * 2,
    nextBlink: 2.2 + Math.random() * 2.8,
    blinkTimer: 0,
    hopProgress: 0,
    happyTimer: 0,
  };
}

/**
 * Shared procedural animation kernel used identically by both the local Lucky
 * companion and remote visitors' Lucky companions (zero physics overhead).
 */
export function animateLuckyRig(
  rig: LuckyRigRefs,
  animState: LuckyAnimState,
  speed: number,
  t: number,
  dt: number,
  vars: LuckyAnimVars,
  ownerLookYaw = 0,
  ownerLookPitch = 0
): void {
  const isMoving = animState === 'walk' || animState === 'run';
  const isRun = animState === 'run' || speed > 3.2;
  const isSit = animState === 'sit' || animState === 'bench_sit';
  const isSleep = animState === 'sleep';
  const isSniff = animState === 'sniff';
  const isLook = animState === 'look';
  const isPet = animState === 'pet' || vars.happyTimer > 0;
  const isJump = animState === 'jump';
  const isDance = animState === 'dance';
  const isPlayBow = animState === 'play_bow';
  const isCatch = animState === 'butterfly_catch';
  const isPoolWatch = animState === 'pool_watch';
  const isDrink = animState === 'drink';

  if (vars.happyTimer > 0) {
    vars.happyTimer = Math.max(0, vars.happyTimer - dt);
  }

  // Gait phase locked smoothly to movement speed
  if (isMoving) {
    vars.gaitPhase += dt * (isRun ? 13.5 : 8.5) * Math.max(0.55, Math.min(1.5, speed / (isRun ? 5.2 : 2.3)));
  }

  // Tail wag speed reflects mood
  const wagFreq = isPet || isCatch ? 21 : isPlayBow ? 19 : isDance ? 18.5 : isJump ? 18 : isRun ? 15 : isPoolWatch ? 10.5 : isDrink ? 7.5 : animState === 'walk' ? 11.5 : isSleep ? 1.4 : isSit ? 6.8 : 8.2;
  const wagAmp = isPet || isCatch ? 0.64 : isPlayBow ? 0.58 : isDance ? 0.6 : isJump ? 0.56 : isRun ? 0.48 : isPoolWatch ? 0.42 : animState === 'walk' ? 0.36 : isSleep ? 0.05 : isSit ? 0.25 : 0.32;
  vars.wagPhase += dt * wagFreq;

  // Compute target body posture
  let bodyY = 0.255;
  let bodyPitch = 0;
  let bodyRoll = 0;
  let neckPitch = 0;
  let headPitch = ownerLookPitch;
  let headYaw = ownerLookYaw;
  let headRoll = 0;
  let flX = 0;
  let frX = 0;
  let blX = 0;
  let brX = 0;
  let earSplay = 0;
  let earBounce = 0;
  let tongueOut = 0.0;
  let tailBasePitch = 0.42;

  const breathe = Math.sin(t * (isSleep ? 1.45 : 2.6));

  if (isMoving) {
    const p = vars.gaitPhase;
    const stride = isRun ? 0.68 : 0.44;
    if (isRun) {
      // Lively puppy bound/gallop
      flX = Math.sin(p) * stride;
      frX = Math.sin(p + 0.32) * stride;
      blX = Math.sin(p + Math.PI) * stride * 0.92;
      brX = Math.sin(p + Math.PI + 0.32) * stride * 0.92;
      bodyY = 0.258 + Math.abs(Math.sin(p)) * 0.048;
      bodyPitch = Math.sin(p) * 0.14;
      earBounce = Math.abs(Math.sin(p)) * 0.28;
      tongueOut = 0.85;
      tailBasePitch = 0.68;
    } else {
      // Natural diagonal trot
      flX = Math.sin(p) * stride;
      brX = Math.sin(p) * stride;
      frX = -Math.sin(p) * stride;
      blX = -Math.sin(p) * stride;
      bodyY = 0.255 + Math.abs(Math.sin(p * 2)) * 0.016;
      bodyPitch = Math.sin(p * 2) * 0.025;
      bodyRoll = Math.sin(p) * 0.032;
      earBounce = Math.abs(Math.sin(p * 2)) * 0.11;
      tongueOut = 0.35;
      tailBasePitch = 0.52;
    }
    headPitch = THREE.MathUtils.clamp(ownerLookPitch + 0.05, -0.35, 0.35);
  } else if (isSit) {
    bodyY = 0.205;
    bodyPitch = 0.46; // Nose/chest up, haunches resting down
    flX = -0.38;
    frX = -0.38;
    blX = -1.18;
    brX = -1.18;
    neckPitch = -0.28;
    headPitch = THREE.MathUtils.clamp(ownerLookPitch - 0.16, -0.5, 0.35);
    headRoll = Math.sin(t * 0.9) * 0.06;
    tailBasePitch = 0.14;
    tongueOut = isPet ? 1.0 : 0.42;
  } else if (isSleep) {
    bodyY = 0.125 + breathe * 0.005;
    bodyPitch = 0.03;
    bodyRoll = 0.08;
    flX = -1.25;
    frX = -1.15;
    blX = 1.28;
    brX = 1.22;
    neckPitch = 0.22;
    headPitch = 0.24 + breathe * 0.02;
    headYaw = 0.36;
    headRoll = 0.16;
    earSplay = 0.16;
    tailBasePitch = -0.18;
    tongueOut = 0;
  } else if (isSniff) {
    bodyY = 0.238;
    bodyPitch = -0.22;
    neckPitch = 0.42;
    headPitch = 0.36 + Math.sin(t * 9.5) * 0.07;
    headYaw = Math.sin(t * 3.1) * 0.22;
    flX = -0.18;
    frX = -0.18;
    blX = 0.08;
    brX = 0.08;
    earBounce = 0.18;
    tailBasePitch = 0.56;
  } else if (isLook) {
    bodyY = 0.255 + breathe * 0.004;
    headYaw = Math.sin(t * 1.4) * 0.52;
    headRoll = Math.sin(t * 1.4) * 0.18;
    headPitch = -0.06 + Math.sin(t * 2.1) * 0.08;
    earSplay = -0.12;
  } else if (isJump) {
    const hop = Math.abs(Math.sin(t * 8.2));
    bodyY = 0.255 + hop * 0.24;
    bodyPitch = Math.sin(t * 8.2) * 0.26;
    flX = -0.58 * hop;
    frX = -0.58 * hop;
    blX = 0.58 * hop;
    brX = 0.58 * hop;
    earBounce = 0.42 * hop;
    tongueOut = 1.0;
    tailBasePitch = 0.78;
    headPitch = -0.2;
  } else if (isDance) {
    // Joyful puppy groove synced to live DJ beat intensity (or cheerful rhythm fallback)
    const live = djAudio.getAudioIntensity();
    const beatBoost = Math.max(0.25, live.bass);
    const bounce = Math.abs(Math.sin(t * 6.5));
    const sway = Math.sin(t * 3.25);
    bodyY = 0.258 + bounce * (0.048 + beatBoost * 0.048);
    bodyPitch = Math.sin(t * 6.5) * 0.14;
    bodyRoll = sway * (0.14 + beatBoost * 0.06);
    // Playful alternating tippy-tap paw prance
    flX = -0.34 - Math.max(0, Math.sin(t * 6.5)) * 0.52;
    frX = -0.34 - Math.max(0, -Math.sin(t * 6.5)) * 0.52;
    blX = Math.sin(t * 6.5) * 0.24;
    brX = -Math.sin(t * 6.5) * 0.24;
    neckPitch = -0.14 + Math.sin(t * 6.5) * 0.08;
    headPitch = -0.18 + Math.sin(t * 6.5) * 0.12;
    headYaw = sway * 0.28;
    headRoll = -sway * 0.24;
    earSplay = -0.1;
    earBounce = bounce * (0.28 + beatBoost * 0.2);
    tailBasePitch = 0.72 + bounce * 0.12;
    tongueOut = 0.95;
  } else if (isPlayBow) {
    // Classic playful puppy invite: chest dropped low on front elbows, rump high & wagging
    const wiggle = Math.sin(t * 7.5);
    bodyY = 0.195 + Math.abs(Math.sin(t * 3.8)) * 0.015;
    bodyPitch = -0.44;
    bodyRoll = wiggle * 0.06;
    flX = -1.08;
    frX = -1.08;
    blX = 0.24;
    brX = 0.24;
    neckPitch = 0.38;
    headPitch = 0.12 + Math.sin(t * 4.5) * 0.06;
    headYaw = ownerLookYaw + wiggle * 0.14;
    headRoll = wiggle * 0.16;
    earSplay = -0.14;
    earBounce = 0.15;
    tailBasePitch = 0.85;
    tongueOut = 1.0;
  } else if (isCatch) {
    // Exciting butterfly pounce! Springs up onto hind legs swatting front paws playfully
    const leap = Math.abs(Math.sin(t * 5.6));
    const bat = Math.sin(t * 14.0);
    bodyY = 0.275 + leap * 0.26;
    bodyPitch = 0.48 + leap * 0.22;
    bodyRoll = Math.sin(t * 4.2) * 0.08;
    flX = -0.95 + bat * 0.45;
    frX = -0.95 - bat * 0.45;
    blX = 0.52 * leap;
    brX = 0.52 * leap;
    neckPitch = -0.22;
    headPitch = -0.34 + Math.sin(t * 7.0) * 0.12;
    headYaw = THREE.MathUtils.clamp(ownerLookYaw, -0.55, 0.55);
    headRoll = bat * 0.15;
    earSplay = -0.16;
    earBounce = 0.35 + leap * 0.22;
    tailBasePitch = 0.78;
    tongueOut = 1.0;
  } else if (isPoolWatch) {
    // Curious leaned-forward stance peering over the reflecting pool coping to watch Koi fish
    const scan = Math.sin(t * 1.65);
    bodyY = 0.245 + Math.abs(Math.sin(t * 2.2)) * 0.008;
    bodyPitch = -0.14;
    flX = -0.22;
    frX = -0.22;
    blX = 0.14;
    brX = 0.14;
    neckPitch = 0.34;
    headPitch = THREE.MathUtils.clamp(0.42 + ownerLookPitch * 0.4 + Math.sin(t * 2.8) * 0.05, 0.12, 0.65);
    headYaw = THREE.MathUtils.clamp(ownerLookYaw + scan * 0.28, -0.65, 0.65);
    headRoll = scan * 0.22; // Adorable curious puppy head-tilt while tracking fish!
    earSplay = -0.12;
    earBounce = 0.08;
    tailBasePitch = 0.62;
    tongueOut = 0.45;
  } else if (isDrink) {
    // Gentle water-edge sip with rhythmic lapping bob
    const lap = Math.sin(t * 10.5);
    bodyY = 0.22;
    bodyPitch = -0.26;
    flX = -0.32;
    frX = -0.32;
    blX = 0.16;
    brX = 0.16;
    neckPitch = 0.54;
    headPitch = 0.44 + lap * 0.09;
    headYaw = Math.sin(t * 1.5) * 0.08;
    earSplay = 0.08;
    earBounce = Math.abs(lap) * 0.06;
    tailBasePitch = 0.45;
    tongueOut = lap > 0 ? 0.85 : 0.2;
  } else {
    // Calm idle stance watching owner
    bodyY = 0.255 + breathe * 0.004;
    headPitch = ownerLookPitch + Math.sin(t * 1.2) * 0.03;
    headYaw = ownerLookYaw + Math.sin(t * 0.7) * 0.08;
    headRoll = Math.sin(t * 0.55) * 0.05;
    tongueOut = 0.25;
  }

  // Happy pet reaction layers smoothly on top of sit/idle
  if (isPet) {
    bodyY += Math.abs(Math.sin(t * 11.5)) * (isSit ? 0.018 : 0.052);
    headRoll = Math.sin(t * 5.2) * 0.24;
    headPitch -= 0.12;
    tongueOut = 1.0;
    earSplay = -0.14;
    earBounce = Math.abs(Math.sin(t * 11.5)) * 0.22;
    tailBasePitch = Math.max(tailBasePitch, 0.72);
  }

  const dampRate = isJump ? 18 : 11;
  if (rig.bodyRef.current) {
    rig.bodyRef.current.position.y = THREE.MathUtils.damp(rig.bodyRef.current.position.y, bodyY, dampRate, dt);
    rig.bodyRef.current.rotation.x = THREE.MathUtils.damp(rig.bodyRef.current.rotation.x, bodyPitch, dampRate, dt);
    rig.bodyRef.current.rotation.z = THREE.MathUtils.damp(rig.bodyRef.current.rotation.z, bodyRoll, dampRate, dt);
  }

  if (rig.chestRef.current) {
    const chestScale = 1 + breathe * (isSleep ? 0.032 : 0.016);
    rig.chestRef.current.scale.set(chestScale, chestScale, 1);
  }

  if (rig.neckRef.current) {
    rig.neckRef.current.rotation.x = THREE.MathUtils.damp(rig.neckRef.current.rotation.x, neckPitch, 10, dt);
  }

  if (rig.headRef.current) {
    rig.headRef.current.rotation.x = THREE.MathUtils.damp(rig.headRef.current.rotation.x, headPitch, 11, dt);
    rig.headRef.current.rotation.y = THREE.MathUtils.damp(rig.headRef.current.rotation.y, headYaw, 10, dt);
    rig.headRef.current.rotation.z = THREE.MathUtils.damp(rig.headRef.current.rotation.z, headRoll, 10, dt);
  }

  if (rig.flLegRef.current) rig.flLegRef.current.rotation.x = THREE.MathUtils.damp(rig.flLegRef.current.rotation.x, flX, dampRate, dt);
  if (rig.frLegRef.current) rig.frLegRef.current.rotation.x = THREE.MathUtils.damp(rig.frLegRef.current.rotation.x, frX, dampRate, dt);
  if (rig.blLegRef.current) rig.blLegRef.current.rotation.x = THREE.MathUtils.damp(rig.blLegRef.current.rotation.x, blX, dampRate, dt);
  if (rig.brLegRef.current) rig.brLegRef.current.rotation.x = THREE.MathUtils.damp(rig.brLegRef.current.rotation.x, brX, dampRate, dt);

  if (rig.leftEarRef.current) {
    rig.leftEarRef.current.rotation.z = THREE.MathUtils.damp(rig.leftEarRef.current.rotation.z, 0.28 + earSplay + earBounce, 12, dt);
    rig.leftEarRef.current.rotation.x = THREE.MathUtils.damp(rig.leftEarRef.current.rotation.x, isMoving ? 0.22 : 0.08, 12, dt);
  }
  if (rig.rightEarRef.current) {
    rig.rightEarRef.current.rotation.z = THREE.MathUtils.damp(rig.rightEarRef.current.rotation.z, -(0.28 + earSplay + earBounce), 12, dt);
    rig.rightEarRef.current.rotation.x = THREE.MathUtils.damp(rig.rightEarRef.current.rotation.x, isMoving ? 0.22 : 0.08, 12, dt);
  }

  if (rig.tailRef.current) {
    rig.tailRef.current.rotation.x = THREE.MathUtils.damp(rig.tailRef.current.rotation.x, tailBasePitch, 10, dt);
    rig.tailRef.current.rotation.y = Math.sin(vars.wagPhase) * wagAmp;
  }
  if (rig.tailTipRef.current) {
    rig.tailTipRef.current.rotation.y = Math.sin(vars.wagPhase - 0.65) * wagAmp * 0.72;
  }

  // Organic blinking / sleepy closed lids
  let blinkClose = 0;
  if (isSleep) {
    blinkClose = 1;
  } else if (vars.blinkTimer > 0) {
    vars.blinkTimer = Math.max(0, vars.blinkTimer - dt);
    blinkClose = Math.sin((1 - vars.blinkTimer / 0.14) * Math.PI);
  } else if (t >= vars.nextBlink) {
    vars.blinkTimer = 0.14;
    vars.nextBlink = t + 2.6 + Math.random() * 2.8;
  }
  const lidScaleY = 0.12 + blinkClose * 0.92;
  if (rig.leftLidRef.current) rig.leftLidRef.current.scale.y = lidScaleY;
  if (rig.rightLidRef.current) rig.rightLidRef.current.scale.y = lidScaleY;

  if (rig.tongueRef.current) {
    const pant = tongueOut > 0.2 ? Math.sin(t * 14) * 0.008 : 0;
    rig.tongueRef.current.visible = tongueOut > 0.12;
    rig.tongueRef.current.scale.set(1, 0.55 + tongueOut * 0.65, 1);
    rig.tongueRef.current.position.y = -0.029 - pant;
  }

  // Floating happy hearts when petted, greeting, dancing, or chasing butterflies
  if (rig.heartsRef.current) {
    const showHearts = isPet || isJump || isDance || isCatch || isPlayBow;
    rig.heartsRef.current.visible = showHearts;
    if (showHearts) {
      const children = rig.heartsRef.current.children;
      for (let i = 0; i < children.length; i++) {
        const phase = (t * 1.4 + i * 0.34) % 1;
        const c = children[i];
        c.position.set(
          Math.sin(t * 2.6 + i * 2.1) * 0.12 + (i - 1) * 0.08,
          0.08 + phase * 0.34,
          Math.cos(t * 2.2 + i * 1.7) * 0.08
        );
        const s = Math.sin(phase * Math.PI) * 1.1;
        c.scale.setScalar(Math.max(0.01, s));
      }
    }
  }
}

export interface NameBadgeTextureResult {
  texture: THREE.CanvasTexture;
  aspect: number;
}

/**
 * Generates a crisp high-DPI 3D sprite texture for floating name tags
 * (avoids @react-three/drei <Html> createRoot/unmount race conditions in React 19
 * and removes per-frame DOM transform overhead on GT 730 & mobile devices).
 */
export function createNameBadgeTexture(
  text: string,
  options?: {
    borderColor?: string;
    textColor?: string;
    bgColor?: string;
    dotColor?: string;
    letterSpacing?: number;
  }
): NameBadgeTextureResult {
  const borderColor = options?.borderColor ?? 'rgba(212, 163, 115, 0.72)';
  const textColor = options?.textColor ?? '#F7E8D2';
  const bgColor = options?.bgColor ?? 'rgba(18, 16, 14, 0.84)';
  const dotColor = options?.dotColor;

  const fontSize = 31;
  const height = 62;
  const padX = 21;
  const dotRadius = dotColor ? 7 : 0;
  const dotGap = dotColor ? 12 : 0;

  const measureCanvas = document.createElement('canvas');
  const mctx = measureCanvas.getContext('2d');
  const font = `600 ${fontSize}px "Cormorant Garamond", Georgia, "Times New Roman", serif`;
  if (mctx) {
    mctx.font = font;
  }
  const textWidth = mctx ? Math.ceil(mctx.measureText(text).width) : text.length * 20;
  const width = Math.max(128, Math.ceil(textWidth + padX * 2 + (dotColor ? dotRadius * 2 + dotGap : 0)));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, width, height);
    const radius = 18;
    ctx.beginPath();
    ctx.roundRect(1, 1, width - 2, height - 2, radius);
    ctx.shadowColor = 'rgba(0, 0, 0, 0.38)';
    ctx.shadowBlur = 8;
    ctx.shadowOffsetY = 3;
    const fill = ctx.createLinearGradient(0, 0, width, height);
    fill.addColorStop(0, bgColor);
    fill.addColorStop(1, 'rgba(10, 9, 8, 0.72)');
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.strokeStyle = borderColor;
    ctx.lineWidth = 1.8;
    ctx.stroke();

    let cursorX = padX;
    if (dotColor) {
      ctx.fillStyle = dotColor;
      ctx.beginPath();
      ctx.arc(cursorX + dotRadius, height / 2, dotRadius, 0, Math.PI * 2);
      ctx.fill();
      cursorX += dotRadius * 2 + dotGap;
    }

    ctx.font = font;
    ctx.fillStyle = textColor;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillText(text, cursorX, height / 2 + 1);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;

  return { texture, aspect: width / height };
}

interface LuckyPuppyMeshProps {
  rig: LuckyRigRefs;
  showLabel?: boolean;
  labelRef?: React.RefObject<THREE.Sprite | null>;
  labelText?: string;
  onClick?: (e: { stopPropagation: () => void }) => void;
  castShadow?: boolean;
}

/**
 * Lightweight, adorable 3D golden-and-white puppy companion mesh (Lucky).
 * Designed for smooth performance on NVIDIA GT 730 & mobile devices:
 * zero fur simulation, clean shared geometries & materials, smooth face sculpt.
 */
export function LuckyPuppyMesh({
  rig,
  showLabel = true,
  labelRef,
  labelText = 'LUCKY',
  onClick,
  castShadow = true,
}: LuckyPuppyMeshProps) {
  const shadowTex = useMemo(() => createContactShadowMap(), []);
  const badge = useMemo(
    () =>
      createNameBadgeTexture(labelText, {
        borderColor: 'rgba(212, 163, 115, 0.78)',
        textColor: '#F7E8D2',
        bgColor: 'rgba(18, 16, 14, 0.84)',
        dotColor: '#D4A373',
      }),
    [labelText]
  );

  useEffect(() => {
    return () => {
      badge.texture.dispose();
    };
  }, [badge]);

  const mats = useMemo(() => {
    const golden = new THREE.MeshStandardMaterial({
      color: LUCKY_COLORS.furGolden,
      roughness: 0.82,
      metalness: 0.0,
    });
    const deep = new THREE.MeshStandardMaterial({
      color: LUCKY_COLORS.furDeep,
      roughness: 0.84,
      metalness: 0.0,
    });
    const ear = new THREE.MeshStandardMaterial({
      color: LUCKY_COLORS.furEar,
      roughness: 0.86,
      metalness: 0.0,
    });
    const cream = new THREE.MeshStandardMaterial({
      color: LUCKY_COLORS.furCream,
      roughness: 0.8,
      metalness: 0.0,
    });
    const nose = new THREE.MeshStandardMaterial({
      color: LUCKY_COLORS.nose,
      roughness: 0.25,
      metalness: 0.06,
    });
    const eye = new THREE.MeshStandardMaterial({
      color: LUCKY_COLORS.eye,
      roughness: 0.08,
      metalness: 0.12,
    });
    const catchlight = new THREE.MeshBasicMaterial({ color: '#FFFFFF' });
    const tongue = new THREE.MeshStandardMaterial({
      color: LUCKY_COLORS.tongue,
      roughness: 0.35,
      metalness: 0.0,
    });
    const collar = new THREE.MeshStandardMaterial({
      color: LUCKY_COLORS.collar,
      roughness: 0.48,
      metalness: 0.08,
    });
    const tag = new THREE.MeshStandardMaterial({
      color: LUCKY_COLORS.tag,
      roughness: 0.28,
      metalness: 0.82,
    });
    const heart = new THREE.MeshBasicMaterial({ color: LUCKY_COLORS.heart });
    return { golden, deep, ear, cream, nose, eye, catchlight, tongue, collar, tag, heart };
  }, []);

  useEffect(() => {
    return () => {
      shadowTex.dispose();
      Object.values(mats).forEach((m) => m.dispose());
    };
  }, [shadowTex, mats]);

  const handlePointerOver = () => {
    if (onClick) document.body.style.cursor = 'pointer';
  };
  const handlePointerOut = () => {
    if (onClick) document.body.style.cursor = 'auto';
  };

  return (
    <group
      ref={rig.rootRef}
      name="lucky-puppy"
      onClick={onClick}
      onPointerOver={handlePointerOver}
      onPointerOut={handlePointerOut}
    >
      {/* Soft contact shadow on ground */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.012, 0]}>
        <planeGeometry args={[0.72, 0.82]} />
        <meshBasicMaterial map={shadowTex} transparent opacity={0.58} depthWrite={false} />
      </mesh>

      {/* Main articulated body group (faces -Z at yaw=0) */}
      <group ref={rig.bodyRef} position={[0, 0.255, 0]}>
        {/* Torso / ribcage */}
        <group ref={rig.chestRef}>
          <mesh material={mats.golden} castShadow={castShadow} receiveShadow rotation={[Math.PI / 2, 0, 0]} scale={[1.0, 1.0, 0.94]}>
            <capsuleGeometry args={[0.108, 0.22, 8, 14]} />
          </mesh>
          {/* Soft cream belly patch */}
          <mesh material={mats.cream} position={[0, -0.056, -0.01]} rotation={[Math.PI / 2, 0, 0]} scale={[0.72, 0.85, 0.56]}>
            <capsuleGeometry args={[0.095, 0.19, 6, 10]} />
          </mesh>
          {/* Fluffy cream chest ruff / bib */}
          <mesh material={mats.cream} position={[0, -0.015, -0.15]} scale={[0.88, 1.0, 0.72]}>
            <sphereGeometry args={[0.096, 12, 10]} />
          </mesh>
          {/* Subtle darker saddle shading on back */}
          <mesh material={mats.deep} position={[0, 0.062, 0.02]} rotation={[Math.PI / 2, 0, 0]} scale={[0.82, 0.92, 0.45]}>
            <capsuleGeometry args={[0.088, 0.17, 6, 10]} />
          </mesh>
        </group>

        {/* Neck & leather collar with brass ID charm */}
        <group ref={rig.neckRef} position={[0, 0.072, -0.145]}>
          <mesh material={mats.golden} castShadow={castShadow} rotation={[0.42, 0, 0]} position={[0, 0.04, -0.02]}>
            <cylinderGeometry args={[0.076, 0.09, 0.11, 12]} />
          </mesh>
          {/* Collar ring */}
          <mesh material={mats.collar} position={[0, 0.036, -0.022]} rotation={[Math.PI / 2 + 0.4, 0, 0]}>
            <torusGeometry args={[0.082, 0.013, 8, 18]} />
          </mesh>
          {/* Brass name charm */}
          <mesh material={mats.tag} position={[0, -0.008, -0.1]} rotation={[0.35, 0, 0]}>
            <cylinderGeometry args={[0.019, 0.019, 0.006, 12]} />
          </mesh>

          {/* Expressive smooth rounded head */}
          <group ref={rig.headRef} position={[0, 0.125, -0.052]}>
            {/* Clean sculpted single cranium (zero blotchy bumps!) */}
            <mesh material={mats.golden} castShadow={castShadow} scale={[1.04, 0.94, 1.02]}>
              <sphereGeometry args={[0.108, 16, 14]} />
            </mesh>

            {/* Cream forehead blaze */}
            <mesh material={mats.cream} position={[0, 0.036, -0.089]} scale={[0.42, 0.72, 0.35]}>
              <sphereGeometry args={[0.064, 10, 8]} />
            </mesh>

            {/* Soft rounded cream muzzle */}
            <mesh material={mats.cream} castShadow={castShadow} position={[0, -0.02, -0.098]} scale={[0.92, 0.74, 0.95]}>
              <sphereGeometry args={[0.062, 14, 12]} />
            </mesh>

            {/* Soft chin cushion */}
            <mesh material={mats.cream} position={[0, -0.052, -0.095]} scale={[0.65, 0.45, 0.7]}>
              <sphereGeometry args={[0.044, 10, 8]} />
            </mesh>

            {/* Glossy button nose */}
            <mesh material={mats.nose} position={[0, -0.004, -0.152]} scale={[1.18, 0.88, 0.82]}>
              <sphereGeometry args={[0.022, 12, 10]} />
            </mesh>

            {/* Playful pink tongue peek */}
            <mesh ref={rig.tongueRef} material={mats.tongue} position={[0, -0.032, -0.146]} rotation={[0.48, 0, 0]} scale={[1, 1, 0.48]}>
              <capsuleGeometry args={[0.014, 0.022, 4, 8]} />
            </mesh>

            {/* Left eye + catchlight + blinking eyelid */}
            <group position={[-0.048, 0.024, -0.088]}>
              <mesh material={mats.eye}>
                <sphereGeometry args={[0.0195, 10, 8]} />
              </mesh>
              <mesh material={mats.catchlight} position={[-0.005, 0.007, -0.017]}>
                <sphereGeometry args={[0.0052, 6, 6]} />
              </mesh>
              <mesh material={mats.catchlight} position={[0.006, -0.004, -0.0175]}>
                <sphereGeometry args={[0.0026, 6, 6]} />
              </mesh>
              <mesh ref={rig.leftLidRef} material={mats.golden} position={[0, 0.011, -0.004]} scale={[1.18, 0.14, 1.12]}>
                <sphereGeometry args={[0.0195, 8, 6]} />
              </mesh>
            </group>

            {/* Right eye + catchlight + blinking eyelid */}
            <group position={[0.048, 0.024, -0.088]}>
              <mesh material={mats.eye}>
                <sphereGeometry args={[0.0195, 10, 8]} />
              </mesh>
              <mesh material={mats.catchlight} position={[-0.005, 0.007, -0.017]}>
                <sphereGeometry args={[0.0052, 6, 6]} />
              </mesh>
              <mesh material={mats.catchlight} position={[0.006, -0.004, -0.0175]}>
                <sphereGeometry args={[0.0026, 6, 6]} />
              </mesh>
              <mesh ref={rig.rightLidRef} material={mats.golden} position={[0, 0.011, -0.004]} scale={[1.18, 0.14, 1.12]}>
                <sphereGeometry args={[0.0195, 8, 6]} />
              </mesh>
            </group>

            {/* Expressive tiny cream puppy eyebrow spots */}
            <mesh material={mats.cream} position={[-0.046, 0.056, -0.082]} rotation={[0, 0, -0.22]} scale={[1.3, 0.65, 0.6]}>
              <sphereGeometry args={[0.012, 8, 6]} />
            </mesh>
            <mesh material={mats.cream} position={[0.046, 0.056, -0.082]} rotation={[0, 0, 0.22]} scale={[1.3, 0.65, 0.6]}>
              <sphereGeometry args={[0.012, 8, 6]} />
            </mesh>

            {/* Left floppy articulated ear */}
            <group ref={rig.leftEarRef} position={[-0.095, 0.045, 0.005]} rotation={[0.08, 0, 0.28]}>
              <mesh material={mats.ear} castShadow={castShadow} position={[-0.016, -0.072, 0]} scale={[0.46, 1.15, 0.85]}>
                <capsuleGeometry args={[0.036, 0.068, 6, 10]} />
              </mesh>
            </group>

            {/* Right floppy articulated ear */}
            <group ref={rig.rightEarRef} position={[0.095, 0.045, 0.005]} rotation={[0.08, 0, -0.28]}>
              <mesh material={mats.ear} castShadow={castShadow} position={[0.016, -0.072, 0]} scale={[0.46, 1.15, 0.85]}>
                <capsuleGeometry args={[0.036, 0.068, 6, 10]} />
              </mesh>
            </group>

            {/* Happy heart sparkle burst when petted / greeting */}
            <group ref={rig.heartsRef} position={[0, 0.14, 0]} visible={false}>
              <mesh material={mats.heart} rotation={[0, 0, Math.PI / 4]}>
                <boxGeometry args={[0.032, 0.032, 0.012]} />
              </mesh>
              <mesh material={mats.heart} rotation={[0, 0.4, Math.PI / 4]}>
                <boxGeometry args={[0.026, 0.026, 0.01]} />
              </mesh>
              <mesh material={mats.tag} rotation={[0, -0.3, Math.PI / 4]}>
                <boxGeometry args={[0.022, 0.022, 0.01]} />
              </mesh>
            </group>
          </group>
        </group>

        {/* Fluffy wagging tail with cream tip */}
        <group ref={rig.tailRef} position={[0, 0.055, 0.195]} rotation={[0.42, 0, 0]}>
          <mesh material={mats.golden} castShadow={castShadow} position={[0, 0.068, 0.012]}>
            <capsuleGeometry args={[0.026, 0.095, 6, 10]} />
          </mesh>
          <group ref={rig.tailTipRef} position={[0, 0.125, 0.02]}>
            <mesh material={mats.cream} position={[0, 0.042, 0.018]} rotation={[0.35, 0, 0]}>
              <capsuleGeometry args={[0.024, 0.058, 6, 10]} />
            </mesh>
          </group>
        </group>

        {/* Four articulated legs with cream paw socks */}
        {/* Front Left */}
        <group ref={rig.flLegRef} position={[-0.072, -0.052, -0.125]}>
          <mesh material={mats.golden} castShadow={castShadow} position={[0, -0.088, 0]}>
            <capsuleGeometry args={[0.033, 0.112, 6, 10]} />
          </mesh>
          <mesh material={mats.cream} position={[0, -0.17, -0.012]} scale={[1.05, 0.72, 1.32]}>
            <sphereGeometry args={[0.032, 10, 8]} />
          </mesh>
        </group>
        {/* Front Right */}
        <group ref={rig.frLegRef} position={[0.072, -0.052, -0.125]}>
          <mesh material={mats.golden} castShadow={castShadow} position={[0, -0.088, 0]}>
            <capsuleGeometry args={[0.033, 0.112, 6, 10]} />
          </mesh>
          <mesh material={mats.cream} position={[0, -0.17, -0.012]} scale={[1.05, 0.72, 1.32]}>
            <sphereGeometry args={[0.032, 10, 8]} />
          </mesh>
        </group>
        {/* Back Left */}
        <group ref={rig.blLegRef} position={[-0.078, -0.042, 0.125]}>
          <mesh material={mats.deep} castShadow={castShadow} position={[0, -0.07, 0.008]} scale={[1.05, 1.0, 1.2]}>
            <sphereGeometry args={[0.054, 10, 8]} />
          </mesh>
          <mesh material={mats.golden} castShadow={castShadow} position={[0, -0.115, 0]}>
            <capsuleGeometry args={[0.031, 0.105, 6, 10]} />
          </mesh>
          <mesh material={mats.cream} position={[0, -0.18, -0.012]} scale={[1.05, 0.72, 1.32]}>
            <sphereGeometry args={[0.031, 10, 8]} />
          </mesh>
        </group>
        {/* Back Right */}
        <group ref={rig.brLegRef} position={[0.078, -0.042, 0.125]}>
          <mesh material={mats.deep} castShadow={castShadow} position={[0, -0.07, 0.008]} scale={[1.05, 1.0, 1.2]}>
            <sphereGeometry args={[0.054, 10, 8]} />
          </mesh>
          <mesh material={mats.golden} castShadow={castShadow} position={[0, -0.115, 0]}>
            <capsuleGeometry args={[0.031, 0.105, 6, 10]} />
          </mesh>
          <mesh material={mats.cream} position={[0, -0.18, -0.012]} scale={[1.05, 0.72, 1.32]}>
            <sphereGeometry args={[0.031, 10, 8]} />
          </mesh>
        </group>
      </group>

      {/* Crisp floating LUCKY name sprite (zero React portal root / zero DOM overhead) */}
      <sprite
        ref={labelRef}
        position={[0, 0.68, 0]}
        scale={[0.165 * badge.aspect, 0.165, 1]}
        visible={showLabel}
      >
        <spriteMaterial
          map={badge.texture}
          transparent
          depthWrite={false}
          sizeAttenuation
        />
      </sprite>
    </group>
  );
}
