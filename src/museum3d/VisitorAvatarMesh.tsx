import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import {
  DEFAULT_MALE_APPEARANCE,
  resolveAppearanceParts,
  VisitorAppearance,
} from '../types/visitor';

export const AVATAR_HIP_Y_REST = 0.9;
export const AVATAR_HIP_OFFSET_X = 0.095;
export const AVATAR_THIGH_LEN = 0.42;
export const AVATAR_SHIN_LEN = 0.405;
export const AVATAR_ANKLE_TO_SOLE = 0.075;
export const AVATAR_SPINE_Y = 0.06;
export const AVATAR_SHOULDER_Y = 0.415;
export const AVATAR_UPPER_ARM_LEN = 0.285;
export const AVATAR_FOREARM_LEN = 0.238;
export const AVATAR_PALM_LEN = 0.078;
export const AVATAR_NECK_Y = 0.505;
export const AVATAR_HEAD_OFFSET_Y = 0.068;

export interface AvatarRigRefs {
  pelvisRef?: React.RefObject<THREE.Group | null>;
  spineRef?: React.RefObject<THREE.Group | null>;
  neckRef?: React.RefObject<THREE.Group | null>;
  headRef?: React.RefObject<THREE.Group | null>;
  leftClavicleRef?: React.RefObject<THREE.Group | null>;
  rightClavicleRef?: React.RefObject<THREE.Group | null>;
  leftArmRef?: React.RefObject<THREE.Group | null>;
  leftForearmRef?: React.RefObject<THREE.Group | null>;
  leftWristRef?: React.RefObject<THREE.Group | null>;
  leftFingersRef?: React.RefObject<THREE.Group | null>;
  leftThumbRef?: React.RefObject<THREE.Group | null>;
  rightArmRef?: React.RefObject<THREE.Group | null>;
  rightForearmRef?: React.RefObject<THREE.Group | null>;
  rightWristRef?: React.RefObject<THREE.Group | null>;
  rightFingersRef?: React.RefObject<THREE.Group | null>;
  rightThumbRef?: React.RefObject<THREE.Group | null>;
  leftHipRef?: React.RefObject<THREE.Group | null>;
  leftKneeRef?: React.RefObject<THREE.Group | null>;
  leftAnkleRef?: React.RefObject<THREE.Group | null>;
  rightHipRef?: React.RefObject<THREE.Group | null>;
  rightKneeRef?: React.RefObject<THREE.Group | null>;
  rightAnkleRef?: React.RefObject<THREE.Group | null>;
  leftLidRef?: React.RefObject<THREE.Mesh | null>;
  rightLidRef?: React.RefObject<THREE.Mesh | null>;
  leftBrowRef?: React.RefObject<THREE.Mesh | null>;
  rightBrowRef?: React.RefObject<THREE.Mesh | null>;
  mouthRef?: React.RefObject<THREE.Group | null>;
  satchelRef?: React.RefObject<THREE.Group | null>;
  scarfTailRef?: React.RefObject<THREE.Group | null>;
}

interface VisitorAvatarMeshProps {
  appearance?: VisitorAppearance;
  rig?: AvatarRigRefs;
  castShadow?: boolean;
}

/**
 * Lightens a hex color slightly for natural hair highlights / warm cheek undertones.
 */
function tintHex(hex: string, factor: number, warmShift = 0): string {
  const c = new THREE.Color(hex);
  c.r = Math.min(1, Math.max(0, c.r * factor + warmShift));
  c.g = Math.min(1, Math.max(0, c.g * factor + warmShift * 0.45));
  c.b = Math.min(1, Math.max(0, c.b * factor + warmShift * 0.2));
  return `#${c.getHexString()}`;
}

const HEAD_CENTER_Y = 0.168;
const HEAD_CENTER_LOCAL_Y = HEAD_CENTER_Y - AVATAR_HEAD_OFFSET_Y;

function sculptHeadPoint(
  nx: number,
  ny: number,
  nz: number,
  isFemale: boolean
): [number, number, number] {
  const rx = isFemale ? 0.097 : 0.103;
  const ry = isFemale ? 0.119 : 0.123;
  const rz = isFemale ? 0.108 : 0.112;

  // Smooth C-infinity jaw taper toward the chin (zero seams, zero overlapping spheres)
  const jawT = Math.max(0, Math.min(1, (-ny - 0.08) / 0.92));
  const jawNarrow = jawT * jawT * (isFemale ? 0.34 : 0.26);
  const frontMask = Math.max(0, Math.min(1, -nz * 1.15));

  // Subtle cheekbone fullness near mid-face (gentle organic contour)
  const cheekBand = Math.exp(-Math.pow((ny + 0.08) / 0.32, 2));
  const cheekSide = Math.sin(Math.min(1, Math.abs(nx)) * Math.PI * 0.85);
  const cheekBoost = 1 + cheekBand * cheekSide * frontMask * 0.035;

  // Gently fuller upper cranium / occipital curve behind the ears
  const backBoost = nz > 0 ? 1 + nz * 0.045 * Math.max(0, ny + 0.35) : 1;

  // Subtle smooth chin projection along lower midline
  const chinProj =
    Math.exp(-Math.pow((ny + 0.78) / 0.26, 2)) *
    Math.exp(-Math.pow(nx / 0.36, 2)) *
    frontMask *
    (isFemale ? 0.045 : 0.065);

  const sx = nx * rx * (1 - jawNarrow) * cheekBoost;
  const sy = ny * ry;
  const sz = nz * rz * backBoost - chinProj * rz;
  return [sx, sy, sz];
}

function buildSculptedHeadGeometry(isFemale: boolean): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(1, 44, 34);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const nx = pos.getX(i);
    const ny = pos.getY(i);
    const nz = pos.getZ(i);
    const [sx, sy, sz] = sculptHeadPoint(nx, ny, nz, isFemale);
    pos.setXYZ(i, sx, sy, sz);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

/**
 * Returns the exact sculpted front-surface Z coordinate in headRef local space
 * for a given local (x, yOffsetFromHeadCenter) so features hug the skin seamlessly.
 */
function getHeadSurfaceZ(x: number, yOffset: number, isFemale: boolean): number {
  const rx = isFemale ? 0.097 : 0.103;
  const ry = isFemale ? 0.119 : 0.123;
  const ny = Math.max(-0.98, Math.min(0.98, yOffset / ry));
  const jawT = Math.max(0, Math.min(1, (-ny - 0.08) / 0.92));
  const jawNarrow = jawT * jawT * (isFemale ? 0.34 : 0.26);
  const effRx = rx * (1 - jawNarrow);
  const nx = Math.max(-0.96, Math.min(0.96, x / effRx));
  const nz = -Math.sqrt(Math.max(0.02, 1 - nx * nx - ny * ny));
  return sculptHeadPoint(nx, ny, nz, isFemale)[2];
}

/**
 * Sculpted anatomical palm, thumb, and naturally curved fingers oriented with
 * palm normal facing inward (+/-X), thumb forward (-Z), and fingers extending downward (-Y).
 */
function HandMesh({
  side,
  skinMat,
  isFemale,
  wristRef,
  fingersRef,
  thumbRef,
}: {
  side: 'left' | 'right';
  skinMat: THREE.MeshStandardMaterial;
  isFemale: boolean;
  wristRef?: React.RefObject<THREE.Group | null>;
  fingersRef?: React.RefObject<THREE.Group | null>;
  thumbRef?: React.RefObject<THREE.Group | null>;
}) {
  const isLeft = side === 'left';
  const sign = isLeft ? 1 : -1;
  const palmW = isFemale ? 0.021 : 0.024;
  const palmH = isFemale ? 0.064 : 0.07;
  const palmD = isFemale ? 0.052 : 0.059;
  const fingerLen = isFemale ? 0.055 : 0.061;
  const fingerR = isFemale ? 0.0058 : 0.0068;

  return (
    <group ref={wristRef} position={[0, -AVATAR_FOREARM_LEN, 0]}>
      {/* Tapered wrist bridge */}
      <mesh position={[0, -0.005, -0.002]} scale={[0.78, 0.72, 0.96]} material={skinMat}>
        <sphereGeometry args={[isFemale ? 0.021 : 0.024, 12, 10]} />
      </mesh>

      {/* Rounded sculpted palm (replaces flat boxy paddle) */}
      <mesh
        position={[0, -palmH * 0.52, -0.004]}
        scale={[palmW / 0.028, 1.0, palmD / 0.052]}
        material={skinMat}
      >
        <capsuleGeometry args={[0.026, palmH * 0.34, 8, 12]} />
      </mesh>

      {/* Subtle dorsal tendon & knuckle ridge */}
      <mesh
        position={[0, -palmH * 0.92, -0.004]}
        rotation={[Math.PI / 2, 0, 0]}
        scale={[palmW / 0.024, 1, 0.78]}
        material={skinMat}
      >
        <capsuleGeometry args={[0.0105, palmD * 0.62, 6, 10]} />
      </mesh>

      {/* Thenar thumb mound */}
      <mesh
        position={[sign * 0.005, -0.032, -palmD * 0.28]}
        scale={[0.72, 1.15, 0.78]}
        material={skinMat}
      >
        <sphereGeometry args={[0.013, 10, 8]} />
      </mesh>

      {/* Articulated thumb (2-part natural taper) */}
      <group
        ref={thumbRef}
        position={[sign * 0.006, -0.028, -palmD * 0.42]}
        rotation={[0.42, 0, sign * 0.18]}
      >
        <mesh position={[0, -0.015, -0.006]} rotation={[0.15, 0, 0]} material={skinMat}>
          <capsuleGeometry args={[fingerR * 1.1, 0.02, 6, 10]} />
        </mesh>
        <mesh position={[0, -0.034, -0.013]} rotation={[0.28, 0, 0]} material={skinMat}>
          <capsuleGeometry args={[fingerR * 0.94, 0.014, 6, 8]} />
        </mesh>
      </group>

      {/* Four subtly curled tapered fingers pivoting cleanly at knuckles */}
      <group ref={fingersRef} position={[0, -palmH * 0.94, -0.004]}>
        {[-0.019, -0.0065, 0.0065, 0.0185].map((fz, fi) => {
          const lenScale = fi === 1 ? 1.07 : fi === 3 ? 0.8 : fi === 0 ? 0.94 : 0.99;
          const segLen = fingerLen * lenScale;
          const r = fingerR * (fi === 3 ? 0.86 : 1);
          const spreadZ = (fi - 1.5) * 0.03;
          return (
            <group
              key={fi}
              position={[0, 0, fz * (isFemale ? 0.9 : 1.0)]}
              rotation={[spreadZ, 0, sign * -0.09]}
            >
              <mesh position={[0, -segLen * 0.28, 0]} material={skinMat}>
                <capsuleGeometry args={[r, segLen * 0.38, 6, 8]} />
              </mesh>
              <mesh
                position={[sign * 0.0035, -segLen * 0.68, 0]}
                rotation={[0, 0, sign * -0.14]}
                material={skinMat}
              >
                <capsuleGeometry args={[r * 0.84, segLen * 0.34, 6, 8]} />
              </mesh>
            </group>
          );
        })}
      </group>
    </group>
  );
}

/**
 * Refined, realistic articulated Male & Female human visitor mesh supporting
 * distinct body builds, 6 natural skin tones, 8 layered hairstyles,
 * sculpted facial features (iris/pupil/catchlight, nose bridge/tip, arched brows,
 * contoured ears & jawline), natural trapezius/shoulder integration, tapered limbs,
 * and 8 tailored contemporary museum outfits. Faces -Z local forward.
 */
export function VisitorAvatarMesh({
  appearance = DEFAULT_MALE_APPEARANCE,
  rig = {},
  castShadow = true,
}: VisitorAvatarMeshProps) {
  const { preset, skin, hair, outfit, hairColor } = useMemo(
    () => resolveAppearanceParts(appearance),
    [appearance]
  );

  const isFemale = appearance.gender === 'female';
  const shoulderX = (isFemale ? 0.178 : 0.208) * preset.shoulderScale;
  const clavicleBaseX = isFemale ? 0.058 : 0.066;
  const hipOffsetX = (isFemale ? 0.098 : AVATAR_HIP_OFFSET_X) * preset.hipScale;
  const torsoTopR = (isFemale ? 0.148 : 0.17) * preset.shoulderScale;
  const torsoBotR = (isFemale ? 0.116 : 0.138) * preset.waistScale;
  const neckRadius = isFemale ? 0.041 : 0.047;
  const earOffset = isFemale ? 0.096 : 0.102;
  const upperArmR = isFemale ? 0.043 : 0.051;
  const forearmR = isFemale ? 0.036 : 0.043;
  const thighTopR = isFemale ? 0.076 : 0.08;

  const headGeo = useMemo(() => buildSculptedHeadGeometry(isFemale), [isFemale]);
  useEffect(() => () => headGeo.dispose(), [headGeo]);

  // Exact surface Z coordinates relative to headRef local origin so zero skin clips through eyes, brows, nose, or lips
  const eyeYOffset = 0.014;
  const browYOffset = 0.203 - HEAD_CENTER_Y;
  const eyeX = isFemale ? 0.033 : 0.035;
  const eyeSurfaceZ = getHeadSurfaceZ(eyeX, eyeYOffset, isFemale);
  const browSurfaceZ = getHeadSurfaceZ(eyeX, browYOffset, isFemale);
  const noseBridgeYOffset = 0.002;
  const noseTipYOffset = -0.022;
  const noseBridgeZ = getHeadSurfaceZ(0, noseBridgeYOffset, isFemale);
  const noseTipZ = getHeadSurfaceZ(0, noseTipYOffset, isFemale);
  const mouthYOffset = -0.056;
  const mouthSurfaceZ = getHeadSurfaceZ(0, mouthYOffset, isFemale);

  const mats = useMemo(() => {
    const coat = new THREE.MeshStandardMaterial({
      color: outfit.coat,
      roughness: 0.82,
      metalness: 0.02,
    });
    const coatDouble = new THREE.MeshStandardMaterial({
      color: outfit.coat,
      roughness: 0.82,
      metalness: 0.02,
      side: THREE.DoubleSide,
    });
    const coatTrim = new THREE.MeshStandardMaterial({
      color: tintHex(outfit.coat, 0.78),
      roughness: 0.86,
      metalness: 0.02,
    });
    const trousers = new THREE.MeshStandardMaterial({
      color: outfit.trousers,
      roughness: 0.86,
      metalness: 0.02,
    });
    const lapel = new THREE.MeshStandardMaterial({
      color: outfit.lapel,
      roughness: 0.8,
      metalness: 0.03,
    });
    const lapelDouble = new THREE.MeshStandardMaterial({
      color: outfit.lapel,
      roughness: 0.8,
      metalness: 0.03,
      side: THREE.DoubleSide,
    });
    const innerTop = new THREE.MeshStandardMaterial({
      color: outfit.innerTop,
      roughness: 0.88,
      metalness: 0.01,
    });
    const scarf = new THREE.MeshStandardMaterial({
      color: outfit.scarf ?? outfit.coat,
      roughness: 0.9,
      metalness: 0.01,
    });
    const belt = new THREE.MeshStandardMaterial({
      color: outfit.belt,
      roughness: 0.38,
      metalness: 0.08,
    });
    const satchel = new THREE.MeshPhysicalMaterial({
      color: outfit.satchelColor,
      roughness: 0.42,
      metalness: 0.05,
      clearcoat: 0.28,
      clearcoatRoughness: 0.4,
    });
    const shoe = new THREE.MeshPhysicalMaterial({
      color: outfit.shoe,
      roughness: 0.26,
      clearcoat: 0.55,
      clearcoatRoughness: 0.22,
    });
    const sole = new THREE.MeshStandardMaterial({ color: '#141210', roughness: 0.74 });
    const welt = new THREE.MeshStandardMaterial({ color: '#2B221A', roughness: 0.62 });
    const brass = new THREE.MeshStandardMaterial({
      color: '#C89E5E',
      roughness: 0.22,
      metalness: 0.94,
    });
    const buttonMat = new THREE.MeshStandardMaterial({
      color: '#191613',
      roughness: 0.3,
      metalness: 0.28,
    });
    const skinMat = new THREE.MeshStandardMaterial({
      color: skin.skin,
      roughness: 0.58,
      metalness: 0.01,
    });
    const earMat = new THREE.MeshStandardMaterial({ color: tintHex(skin.skin, 0.96), roughness: 0.6 });
    const earInnerMat = new THREE.MeshStandardMaterial({
      color: tintHex(skin.skin, 0.8),
      roughness: 0.68,
    });
    const noseMat = new THREE.MeshStandardMaterial({ color: tintHex(skin.skin, 0.985, 0.008), roughness: 0.56 });
    const lipMat = new THREE.MeshStandardMaterial({
      color: skin.lip,
      roughness: isFemale ? 0.42 : 0.52,
    });
    const scleraMat = new THREE.MeshStandardMaterial({ color: '#F3EFEA', roughness: 0.18 });
    const irisMat = new THREE.MeshStandardMaterial({
      color: tintHex(hairColor, 1.45, 0.06),
      roughness: 0.22,
      metalness: 0.08,
    });
    const pupilMat = new THREE.MeshStandardMaterial({ color: '#120F0D', roughness: 0.1 });
    const catchlightMat = new THREE.MeshBasicMaterial({ color: '#FFFFFF' });
    const lashMat = new THREE.MeshStandardMaterial({ color: '#171310', roughness: 0.75 });
    const hairMat = new THREE.MeshStandardMaterial({
      color: hairColor,
      roughness: 0.62,
      metalness: 0.08,
    });
    const hairHighlightMat = new THREE.MeshStandardMaterial({
      color: tintHex(hairColor, 1.32, 0.02),
      roughness: 0.52,
      metalness: 0.12,
    });
    const browMat = new THREE.MeshStandardMaterial({
      color: tintHex(hairColor, 0.9),
      roughness: 0.82,
    });

    return {
      coat,
      coatDouble,
      coatTrim,
      trousers,
      lapel,
      lapelDouble,
      innerTop,
      scarf,
      belt,
      satchel,
      shoe,
      sole,
      welt,
      brass,
      buttonMat,
      skinMat,
      earMat,
      earInnerMat,
      noseMat,
      lipMat,
      scleraMat,
      irisMat,
      pupilMat,
      catchlightMat,
      lashMat,
      hairMat,
      hairHighlightMat,
      browMat,
    };
  }, [outfit, skin, hairColor, isFemale]);

  useEffect(() => {
    return () => {
      Object.values(mats).forEach((m) => m.dispose());
    };
  }, [mats]);

  return (
    <group scale={[1, preset.heightScale, 1]}>
      {/* PELVIS ROOT (sole contact rests flush at y = 0.000) */}
      <group ref={rig.pelvisRef} position={[0, AVATAR_HIP_Y_REST, 0]}>
        {/* Sculpted pelvis / tailored upper trouser seat */}
        <mesh
          position={[0, 0.032, 0]}
          scale={[(isFemale ? 1.16 : 1.09) * preset.hipScale, 0.74, 0.84]}
          castShadow={castShadow}
          receiveShadow
          material={mats.trousers}
        >
          <sphereGeometry args={[0.145, 22, 16]} />
        </mesh>

        {/* Tailored overcoat skirt hem vs cropped blazer tail with soft hem band */}
        <group>
          <mesh
            position={[0, outfit.isLongCoat ? -0.145 : -0.025, 0.01]}
            scale={[(isFemale ? 1.12 : 1.09) * preset.hipScale, 1, 0.82]}
            castShadow={castShadow}
            receiveShadow
            material={mats.coatDouble}
          >
            <cylinderGeometry
              args={[
                outfit.isLongCoat ? (isFemale ? 0.136 : 0.149) : 0.142,
                outfit.isLongCoat ? (isFemale ? 0.186 : 0.18) : 0.16,
                outfit.isLongCoat ? 0.37 : 0.18,
                26,
                1,
                true,
              ]}
            />
          </mesh>
          {/* Tailored bottom hem welt rim for realistic fabric thickness */}
          <mesh
            position={[0, outfit.isLongCoat ? -0.328 : -0.114, 0.01]}
            rotation={[Math.PI / 2, 0, 0]}
            scale={[(isFemale ? 1.12 : 1.09) * preset.hipScale, 0.82, 1]}
            material={mats.coatTrim}
          >
            <torusGeometry
              args={[outfit.isLongCoat ? (isFemale ? 0.184 : 0.178) : 0.158, 0.0085, 8, 26]}
            />
          </mesh>
          {/* Subtle front welt pocket flaps */}
          {[-0.095, 0.095].map((px) => (
            <mesh
              key={px}
              position={[
                px * preset.hipScale,
                outfit.isLongCoat ? -0.02 : 0.02,
                isFemale ? -0.116 : -0.123,
              ]}
              rotation={[0.08, Math.sign(px) * -0.22, 0]}
              material={mats.coatTrim}
            >
              <boxGeometry args={[0.072, 0.022, 0.012]} />
            </mesh>
          ))}
        </group>

        {/* Leather waist belt, belt loops & brushed brass buckle */}
        <mesh position={[0, 0.092, 0]} scale={[1.07 * preset.waistScale, 1, 0.8]} material={mats.belt}>
          <cylinderGeometry args={[0.146, 0.146, 0.032, 24]} />
        </mesh>
        {[-0.1, -0.04, 0.04, 0.1].map((lx) => (
          <mesh
            key={lx}
            position={[lx * preset.waistScale, 0.092, -0.116 * (isFemale ? 0.94 : 0.98)]}
            rotation={[0, Math.sign(lx) * -0.35, 0]}
            material={mats.coatTrim}
          >
            <boxGeometry args={[0.012, 0.04, 0.01]} />
          </mesh>
        ))}
        <mesh position={[0, 0.092, -0.12 * (isFemale ? 0.96 : 1)]} material={mats.brass}>
          <boxGeometry args={[0.04, 0.034, 0.012]} />
        </mesh>

        {/* Optional crossbody cognac leather satchel */}
        {outfit.hasSatchel && (
          <group
            ref={rig.satchelRef}
            position={[-(isFemale ? 0.196 : 0.212) * preset.hipScale, -0.02, 0.02]}
            rotation={[0, 0.08, 0.11]}
          >
            <mesh castShadow={castShadow} receiveShadow material={mats.satchel}>
              <boxGeometry args={[isFemale ? 0.07 : 0.086, isFemale ? 0.172 : 0.2, isFemale ? 0.172 : 0.192]} />
            </mesh>
            <mesh position={[-0.008, isFemale ? 0.046 : 0.056, 0]} material={mats.belt}>
              <boxGeometry args={[isFemale ? 0.074 : 0.09, isFemale ? 0.088 : 0.1, isFemale ? 0.178 : 0.2]} />
            </mesh>
            <mesh position={[isFemale ? -0.044 : -0.054, 0.012, 0]} material={mats.brass}>
              <boxGeometry args={[0.01, 0.024, 0.032]} />
            </mesh>
          </group>
        )}

        {/* SPINE & UPPER TORSO */}
        <group ref={rig.spineRef} position={[0, AVATAR_SPINE_Y, 0]}>
          {/* Tailored chest & waist with smoother rounded oval volume */}
          <mesh
            position={[0, 0.22, 0]}
            scale={[isFemale ? 1.12 : 1.16, 1, isFemale ? 0.72 : 0.74]}
            castShadow={castShadow}
            receiveShadow
            material={mats.coat}
          >
            <cylinderGeometry args={[torsoTopR, torsoBotR, 0.44, 26]} />
          </mesh>

          {/* Upper ribcage softness rounding shoulders naturally into the torso */}
          <mesh
            position={[0, 0.365, 0.004]}
            scale={[isFemale ? 1.24 : 1.28, 0.56, isFemale ? 0.76 : 0.78]}
            material={mats.coat}
          >
            <sphereGeometry args={[torsoTopR * 0.96, 22, 14]} />
          </mesh>

          {/* Subtle upper back scapular depth */}
          <mesh
            position={[0, 0.31, 0.068]}
            scale={[isFemale ? 1.12 : 1.18, 0.95, 0.42]}
            material={mats.coat}
          >
            <sphereGeometry args={[0.105, 16, 12]} />
          </mesh>

          {/* Subtle natural chest contour for female presets */}
          {isFemale && (
            <mesh position={[0, 0.295, -0.064]} scale={[1.16, 0.78, 0.66]} material={mats.coat}>
              <sphereGeometry args={[0.09, 18, 14]} />
            </mesh>
          )}

          {/* Anatomical trapezius slopes joining neck smoothly to shoulders */}
          {[-1, 1].map((sideSign) => (
            <mesh
              key={sideSign}
              position={[sideSign * (isFemale ? 0.092 : 0.106), 0.432, 0.006]}
              rotation={[0, 0, sideSign * -1.18]}
              scale={[0.85, 1.0, 0.92]}
              material={mats.coat}
            >
              <capsuleGeometry args={[isFemale ? 0.036 : 0.042, isFemale ? 0.09 : 0.108, 6, 12]} />
            </mesh>
          ))}

          {/* Crossbody strap across torso when carrying satchel */}
          {outfit.hasSatchel && (
            <mesh position={[0.012, 0.2, 0]} rotation={[0, 0, 0.56]} material={mats.belt}>
              <boxGeometry args={[0.022, 0.56, isFemale ? 0.22 : 0.244]} />
            </mesh>
          )}

          {/* Tailored lapel V-front trim with notched upper peak */}
          {[-1, 1].map((s) => (
            <group key={s} position={[s * 0.036, 0.34, isFemale ? -0.104 : -0.118]}>
              <mesh rotation={[0, s * -0.18, s * -0.22]} material={mats.lapel}>
                <boxGeometry args={[0.038, 0.22, 0.016]} />
              </mesh>
              <mesh
                position={[s * 0.028, 0.085, 0.004]}
                rotation={[0, s * -0.24, s * -0.68]}
                material={mats.lapel}
              >
                <boxGeometry args={[0.036, 0.048, 0.014]} />
              </mesh>
            </group>
          ))}

          {/* Structured coat collar sitting flush around neck */}
          <mesh position={[0, 0.468, 0.012]} rotation={[0.09, 0, 0]} material={mats.lapelDouble}>
            <cylinderGeometry args={[isFemale ? 0.072 : 0.082, isFemale ? 0.098 : 0.11, 0.078, 22, 1, true]} />
          </mesh>

          {/* Inner turtleneck / silk blouse neckline */}
          <mesh position={[0, 0.466, -0.008]} material={mats.innerTop}>
            <cylinderGeometry args={[isFemale ? 0.056 : 0.064, isFemale ? 0.068 : 0.076, 0.082, 18]} />
          </mesh>

          {/* Optional cashmere scarf with draped collar fold & animated tail */}
          {outfit.scarf && (
            <>
              <mesh
                position={[0, 0.436, -0.024]}
                rotation={[Math.PI / 2 + 0.14, 0, 0]}
                scale={[1.04, 0.92, 1.0]}
                material={mats.scarf}
              >
                <torusGeometry args={[isFemale ? 0.072 : 0.082, 0.024, 14, 24]} />
              </mesh>
              <group ref={rig.scarfTailRef} position={[0.044, 0.418, -0.098]}>
                <mesh position={[0, -0.145, -0.018]} rotation={[0.06, -0.08, 0]} material={mats.scarf}>
                  <capsuleGeometry args={[0.028, 0.21, 6, 12]} />
                </mesh>
                <mesh position={[0, -0.268, -0.024]} material={mats.coatTrim}>
                  <boxGeometry args={[0.054, 0.016, 0.018]} />
                </mesh>
              </group>
            </>
          )}

          {/* Horn buttons on front placket */}
          {[0.275, 0.195, 0.12].map((by) => (
            <mesh
              key={by}
              position={[-0.022, by, isFemale ? -0.106 : -0.118]}
              rotation={[Math.PI / 2, 0, 0]}
              material={mats.buttonMat}
            >
              <cylinderGeometry args={[0.009, 0.009, 0.0085, 12]} />
            </mesh>
          ))}

          {/* ARTICULATED CERVICAL NECK & SCULPTED HEAD */}
          <group ref={rig.neckRef} position={[0, AVATAR_NECK_Y, 0]}>
            {/* Anatomical neck column (subtle taper + sternocleidomastoid depth) */}
            <mesh position={[0, 0.036, 0.004]} material={mats.skinMat}>
              <cylinderGeometry args={[neckRadius, neckRadius + 0.009, 0.1, 18]} />
            </mesh>
            <mesh position={[0, 0.005, 0.008]} scale={[1.15, 0.48, 0.95]} material={mats.skinMat}>
              <sphereGeometry args={[neckRadius + 0.016, 14, 10]} />
            </mesh>

            {/* Cranial Atlas Pivot */}
            <group ref={rig.headRef} position={[0, AVATAR_HEAD_OFFSET_Y, 0]}>
              {/* Single seamless vertex-sculpted head mesh (smooth skin, zero intersecting cheek/jaw/blush spheres) */}
              <mesh
                position={[0, HEAD_CENTER_LOCAL_Y, 0]}
                geometry={headGeo}
                castShadow={castShadow}
                material={mats.skinMat}
              />

              {/* Ears with soft inner recess & optional stud earrings */}
              {[-earOffset, earOffset].map((ex) => {
                const s = Math.sign(ex);
                return (
                  <group key={ex} position={[ex, HEAD_CENTER_LOCAL_Y - 0.008, 0.008]}>
                    <mesh
                      rotation={[0, s * -0.18, s * -0.1]}
                      scale={[0.36, 0.94, 0.62]}
                      material={mats.earMat}
                    >
                      <sphereGeometry args={[0.024, 14, 12]} />
                    </mesh>
                    <mesh
                      position={[s * 0.003, 0.001, -0.002]}
                      rotation={[0, s * -0.18, 0]}
                      scale={[0.24, 0.56, 0.36]}
                      material={mats.earInnerMat}
                    >
                      <sphereGeometry args={[0.016, 10, 8]} />
                    </mesh>
                    {outfit.hasEarrings && (
                      <mesh position={[s * 0.005, -0.02, -0.002]} material={mats.brass}>
                        <sphereGeometry args={[0.0068, 10, 10]} />
                      </mesh>
                    )}
                  </group>
                );
              })}

              {/* Minimal, smooth continuous sculpted nose (bridge + soft rounded tip, zero blotchy nostril balls) */}
              <group position={[0, HEAD_CENTER_LOCAL_Y, 0]}>
                <mesh
                  position={[0, noseBridgeYOffset, noseBridgeZ - 0.003]}
                  rotation={[0.28, 0, 0]}
                  scale={[isFemale ? 0.64 : 0.74, 1.0, 0.66]}
                  material={mats.noseMat}
                >
                  <capsuleGeometry args={[0.0085, 0.028, 8, 12]} />
                </mesh>
                <mesh
                  position={[0, noseTipYOffset, noseTipZ - 0.011]}
                  scale={[isFemale ? 0.88 : 1.0, 0.72, 0.82]}
                  material={mats.noseMat}
                >
                  <sphereGeometry args={[0.0108, 16, 12]} />
                </mesh>
              </group>

              {/* Smooth natural lips seated cleanly outside the exact chin/mouth face contour */}
              <group ref={rig.mouthRef} position={[0, HEAD_CENTER_LOCAL_Y + mouthYOffset, mouthSurfaceZ - 0.001]}>
                <mesh
                  position={[0, 0.0026, -0.001]}
                  rotation={[0, 0, Math.PI / 2]}
                  scale={[0.42, 1.0, 0.45]}
                  material={mats.lipMat}
                >
                  <capsuleGeometry args={[isFemale ? 0.0052 : 0.0042, isFemale ? 0.024 : 0.026, 6, 12]} />
                </mesh>
                <mesh
                  position={[0, -0.0028, -0.001]}
                  rotation={[0, 0, Math.PI / 2]}
                  scale={[0.46, 1.0, 0.48]}
                  material={mats.lipMat}
                >
                  <capsuleGeometry args={[isFemale ? 0.0054 : 0.0044, isFemale ? 0.022 : 0.024, 6, 12]} />
                </mesh>
              </group>

              {/* Natural arched eyebrows hugging the forehead curve */}
              {[-eyeX, eyeX].map((bx, idx) => {
                const s = Math.sign(bx);
                return (
                  <mesh
                    key={bx}
                    ref={idx === 0 ? rig.leftBrowRef : rig.rightBrowRef}
                    position={[bx, HEAD_CENTER_LOCAL_Y + browYOffset, browSurfaceZ - 0.0032]}
                    rotation={[0.04, s * -0.22, Math.PI / 2 + s * (isFemale ? -0.1 : -0.04)]}
                    scale={[isFemale ? 0.56 : 0.8, 1.0, 0.52]}
                    material={mats.browMat}
                  >
                    <capsuleGeometry args={[0.0042, isFemale ? 0.024 : 0.027, 6, 10]} />
                  </mesh>
                );
              })}

              {/* Expressive layered eyes seated cleanly proud of the sculpted face surface */}
              {[-eyeX, eyeX].map((ex, idx) => {
                const s = Math.sign(ex);
                return (
                  <group
                    key={idx}
                    position={[ex, HEAD_CENTER_LOCAL_Y + eyeYOffset, eyeSurfaceZ - 0.002]}
                    rotation={[0, s * -0.24, 0]}
                  >
                    {/* Smooth sclera oval */}
                    <mesh scale={[1.14, 0.82, 0.36]} material={mats.scleraMat}>
                      <sphereGeometry args={[0.013, 18, 14]} />
                    </mesh>
                    {/* Rich iris */}
                    <mesh position={[0, 0, -0.0049]} rotation={[0, Math.PI, 0]} material={mats.irisMat}>
                      <circleGeometry args={[0.0074, 18]} />
                    </mesh>
                    {/* Deep pupil */}
                    <mesh position={[0, 0, -0.0052]} rotation={[0, Math.PI, 0]} material={mats.pupilMat}>
                      <circleGeometry args={[0.0041, 16]} />
                    </mesh>
                    {/* Subtle specular catchlight */}
                    <mesh
                      position={[0.0025, 0.0025, -0.0055]}
                      rotation={[0, Math.PI, 0]}
                      material={mats.catchlightMat}
                    >
                      <circleGeometry args={[0.0017, 10]} />
                    </mesh>
                    {/* Sleek curved upper lash line */}
                    <mesh
                      position={[0, 0.0082, -0.0051]}
                      rotation={[0, 0, Math.PI / 2 + s * -0.06]}
                      scale={[isFemale ? 0.82 : 0.56, 1.0, 0.36]}
                      material={mats.lashMat}
                    >
                      <capsuleGeometry args={[0.002, 0.02, 4, 10]} />
                    </mesh>
                    {/* Smooth animated upper eyelid (skin-matched, hides cleanly at upper rim when open) */}
                    <mesh
                      ref={idx === 0 ? rig.leftLidRef : rig.rightLidRef}
                      position={[0, 0.0068, -0.0062]}
                      scale={[1.08, 0.14, 0.4]}
                      material={mats.skinMat}
                    >
                      <capsuleGeometry args={[0.011, 0.006, 6, 10]} />
                    </mesh>
                  </group>
                );
              })}

              {/* SCULPTED LAYERED HAIRSTYLES (4 Male + 4 Female) */}
              <group position={[0, -AVATAR_HEAD_OFFSET_Y, 0]}>
                <HairGeometry
                  hairId={hair.id}
                  hairMat={mats.hairMat}
                  highlightMat={mats.hairHighlightMat}
                  brassMat={mats.brass}
                  castShadow={castShadow}
                />
              </group>
            </group>
          </group>

          {/* LEFT CLAVICLE + DELTOID + ARTICULATED ARM + WRIST + HAND */}
          <group ref={rig.leftClavicleRef} position={[-clavicleBaseX, AVATAR_SHOULDER_Y, 0]}>
            <group ref={rig.leftArmRef} position={[-(shoulderX - clavicleBaseX), 0, 0]}>
              {/* Tailored shoulder cap integrated smoothly into torso */}
              <mesh
                position={[0.014, -0.014, 0]}
                scale={[1.12, 0.96, 1.0]}
                material={mats.coat}
              >
                <sphereGeometry args={[upperArmR * 1.32, 16, 12]} />
              </mesh>
              <mesh position={[0, -0.142, 0]} castShadow={castShadow} material={mats.coat}>
                <capsuleGeometry args={[upperArmR, 0.205, 8, 16]} />
              </mesh>
              <group ref={rig.leftForearmRef} position={[0, -AVATAR_UPPER_ARM_LEN, 0]}>
                <mesh position={[0, -0.11, 0]} material={mats.coat}>
                  <capsuleGeometry args={[forearmR, 0.165, 8, 16]} />
                </mesh>
                {/* Tailored sleeve cuff + tiny brass cuff button */}
                <mesh position={[0, -0.214, 0]} material={mats.lapel}>
                  <cylinderGeometry args={[forearmR + 0.002, forearmR - 0.002, 0.036, 16]} />
                </mesh>
                <mesh position={[-forearmR - 0.001, -0.214, 0.012]} rotation={[0, 0, Math.PI / 2]} material={mats.buttonMat}>
                  <cylinderGeometry args={[0.0055, 0.0055, 0.006, 10]} />
                </mesh>
                <HandMesh
                  side="left"
                  skinMat={mats.skinMat}
                  isFemale={isFemale}
                  wristRef={rig.leftWristRef}
                  fingersRef={rig.leftFingersRef}
                  thumbRef={rig.leftThumbRef}
                />
              </group>
            </group>
          </group>

          {/* RIGHT CLAVICLE + DELTOID + ARTICULATED ARM + WRIST + HAND */}
          <group ref={rig.rightClavicleRef} position={[clavicleBaseX, AVATAR_SHOULDER_Y, 0]}>
            <group ref={rig.rightArmRef} position={[shoulderX - clavicleBaseX, 0, 0]}>
              <mesh
                position={[-0.014, -0.014, 0]}
                scale={[1.12, 0.96, 1.0]}
                material={mats.coat}
              >
                <sphereGeometry args={[upperArmR * 1.32, 16, 12]} />
              </mesh>
              <mesh position={[0, -0.142, 0]} castShadow={castShadow} material={mats.coat}>
                <capsuleGeometry args={[upperArmR, 0.205, 8, 16]} />
              </mesh>
              <group ref={rig.rightForearmRef} position={[0, -AVATAR_UPPER_ARM_LEN, 0]}>
                <mesh position={[0, -0.11, 0]} material={mats.coat}>
                  <capsuleGeometry args={[forearmR, 0.165, 8, 16]} />
                </mesh>
                <mesh position={[0, -0.214, 0]} material={mats.lapel}>
                  <cylinderGeometry args={[forearmR + 0.002, forearmR - 0.002, 0.036, 16]} />
                </mesh>
                <mesh position={[forearmR + 0.001, -0.214, 0.012]} rotation={[0, 0, Math.PI / 2]} material={mats.buttonMat}>
                  <cylinderGeometry args={[0.0055, 0.0055, 0.006, 10]} />
                </mesh>
                <HandMesh
                  side="right"
                  skinMat={mats.skinMat}
                  isFemale={isFemale}
                  wristRef={rig.rightWristRef}
                  fingersRef={rig.rightFingersRef}
                  thumbRef={rig.rightThumbRef}
                />
              </group>
            </group>
          </group>
        </group>

        {/* LEFT 2-BONE ARTICULATED LEG (sculpted thigh, knee, calf & tailored cuff) */}
        <group ref={rig.leftHipRef} position={[-hipOffsetX, 0, 0]}>
          <mesh position={[0, -AVATAR_THIGH_LEN / 2, 0]} castShadow={castShadow} receiveShadow material={mats.trousers}>
            <cylinderGeometry args={[thighTopR, isFemale ? 0.056 : 0.062, AVATAR_THIGH_LEN, 20]} />
          </mesh>
          <group ref={rig.leftKneeRef} position={[0, -AVATAR_THIGH_LEN, 0]}>
            <mesh material={mats.trousers}>
              <sphereGeometry args={[isFemale ? 0.056 : 0.061, 14, 12]} />
            </mesh>
            {/* Subtle calf muscle taper */}
            <mesh
              position={[0, -AVATAR_SHIN_LEN * 0.34, 0.012]}
              scale={[0.92, 1.38, 0.96]}
              material={mats.trousers}
            >
              <sphereGeometry args={[isFemale ? 0.052 : 0.057, 14, 12]} />
            </mesh>
            <mesh position={[0, -AVATAR_SHIN_LEN / 2, 0]} castShadow={castShadow} receiveShadow material={mats.trousers}>
              <cylinderGeometry args={[isFemale ? 0.053 : 0.058, isFemale ? 0.041 : 0.045, AVATAR_SHIN_LEN, 20]} />
            </mesh>
            {/* Subtle trouser hem turn-up */}
            <mesh position={[0, -AVATAR_SHIN_LEN + 0.016, 0]} material={mats.trousers}>
              <cylinderGeometry args={[isFemale ? 0.046 : 0.05, isFemale ? 0.045 : 0.049, 0.026, 18]} />
            </mesh>
            <group ref={rig.leftAnkleRef} position={[0, -AVATAR_SHIN_LEN, 0]}>
              <BootMesh
                shoeMat={mats.shoe}
                soleMat={mats.sole}
                weltMat={mats.welt}
                isFemale={isFemale}
                castShadow={castShadow}
              />
            </group>
          </group>
        </group>

        {/* RIGHT 2-BONE ARTICULATED LEG */}
        <group ref={rig.rightHipRef} position={[hipOffsetX, 0, 0]}>
          <mesh position={[0, -AVATAR_THIGH_LEN / 2, 0]} castShadow={castShadow} receiveShadow material={mats.trousers}>
            <cylinderGeometry args={[thighTopR, isFemale ? 0.056 : 0.062, AVATAR_THIGH_LEN, 20]} />
          </mesh>
          <group ref={rig.rightKneeRef} position={[0, -AVATAR_THIGH_LEN, 0]}>
            <mesh material={mats.trousers}>
              <sphereGeometry args={[isFemale ? 0.056 : 0.061, 14, 12]} />
            </mesh>
            <mesh
              position={[0, -AVATAR_SHIN_LEN * 0.34, 0.012]}
              scale={[0.92, 1.38, 0.96]}
              material={mats.trousers}
            >
              <sphereGeometry args={[isFemale ? 0.052 : 0.057, 14, 12]} />
            </mesh>
            <mesh position={[0, -AVATAR_SHIN_LEN / 2, 0]} castShadow={castShadow} receiveShadow material={mats.trousers}>
              <cylinderGeometry args={[isFemale ? 0.053 : 0.058, isFemale ? 0.041 : 0.045, AVATAR_SHIN_LEN, 20]} />
            </mesh>
            <mesh position={[0, -AVATAR_SHIN_LEN + 0.016, 0]} material={mats.trousers}>
              <cylinderGeometry args={[isFemale ? 0.046 : 0.05, isFemale ? 0.045 : 0.049, 0.026, 18]} />
            </mesh>
            <group ref={rig.rightAnkleRef} position={[0, -AVATAR_SHIN_LEN, 0]}>
              <BootMesh
                shoeMat={mats.shoe}
                soleMat={mats.sole}
                weltMat={mats.welt}
                isFemale={isFemale}
                castShadow={castShadow}
              />
            </group>
          </group>
        </group>
      </group>
    </group>
  );
}

function BootMesh({
  shoeMat,
  soleMat,
  weltMat,
  isFemale,
  castShadow,
}: {
  shoeMat: THREE.MeshPhysicalMaterial;
  soleMat: THREE.MeshStandardMaterial;
  weltMat: THREE.MeshStandardMaterial;
  isFemale: boolean;
  castShadow: boolean;
}) {
  return (
    <>
      {/* Ankle collar & heel counter */}
      <mesh position={[0, 0.002, 0.004]} material={shoeMat}>
        <cylinderGeometry args={[isFemale ? 0.039 : 0.043, isFemale ? 0.043 : 0.048, 0.08, 18]} />
      </mesh>
      {/* Sleek sculpted vamp & almond toe */}
      <mesh
        position={[0, -0.032, -0.058]}
        rotation={[Math.PI / 2, 0, 0]}
        scale={[isFemale ? 0.96 : 1.0, 1.0, 0.88]}
        material={shoeMat}
      >
        <capsuleGeometry args={[isFemale ? 0.035 : 0.04, isFemale ? 0.104 : 0.114, 8, 16]} />
      </mesh>
      {/* Low subtle stacked heel */}
      <mesh position={[0, -0.062, 0.022]} material={soleMat}>
        <boxGeometry args={[isFemale ? 0.064 : 0.078, 0.026, 0.062]} />
      </mesh>
      {/* Stitched leather welt trim */}
      <mesh position={[0, -0.056, -0.052]} material={weltMat}>
        <boxGeometry args={[isFemale ? 0.074 : 0.086, 0.007, isFemale ? 0.19 : 0.21]} />
      </mesh>
      {/* Flat stacked sole resting EXACTLY at y = -0.075 */}
      <mesh position={[0, -0.067, -0.056]} material={soleMat}>
        <boxGeometry args={[isFemale ? 0.07 : 0.082, 0.016, isFemale ? 0.184 : 0.204]} />
      </mesh>
    </>
  );
}

function HairGeometry({
  hairId,
  hairMat,
  highlightMat,
  brassMat,
  castShadow,
}: {
  hairId: string;
  hairMat: THREE.MeshStandardMaterial;
  highlightMat: THREE.MeshStandardMaterial;
  brassMat: THREE.MeshStandardMaterial;
  castShadow: boolean;
}) {
  // Subtle shared temple side-locks so hair blends naturally into cheekbones/ears
  const sideburns = (
    <>
      {[-0.098, 0.098].map((sx) => (
        <mesh
          key={sx}
          position={[sx, 0.168, 0.01]}
          scale={[0.32, 0.9, 0.62]}
          material={hairMat}
        >
          <capsuleGeometry args={[0.026, 0.056, 4, 8]} />
        </mesh>
      ))}
    </>
  );

  switch (hairId) {
    case 'm_sidepart':
      return (
        <group>
          <mesh position={[0, 0.202, 0.016]} scale={[0.99, 0.98, 1.06]} material={hairMat}>
            <sphereGeometry args={[0.12, 24, 18, 0, Math.PI * 2, 0, Math.PI * 0.62]} />
          </mesh>
          <mesh position={[0.024, 0.264, -0.022]} rotation={[-0.24, -0.22, -0.16]} scale={[1.08, 0.45, 0.92]} material={hairMat}>
            <sphereGeometry args={[0.095, 18, 12]} />
          </mesh>
          <mesh position={[0.032, 0.28, -0.012]} rotation={[-0.22, -0.22, -0.15]} scale={[0.9, 0.22, 0.72]} material={highlightMat}>
            <sphereGeometry args={[0.086, 14, 10]} />
          </mesh>
          <mesh position={[-0.062, 0.236, -0.048]} rotation={[0.1, 0.35, 0.24]} scale={[0.62, 0.46, 0.72]} material={hairMat}>
            <sphereGeometry args={[0.068, 14, 10]} />
          </mesh>
          {/* Tapered nape volume */}
          <mesh position={[0, 0.145, 0.088]} scale={[0.95, 0.68, 0.56]} material={hairMat}>
            <sphereGeometry args={[0.086, 14, 10]} />
          </mesh>
          {sideburns}
        </group>
      );

    case 'm_textured':
      return (
        <group>
          <mesh position={[0, 0.2, 0.014]} scale={[0.98, 0.96, 1.05]} material={hairMat}>
            <sphereGeometry args={[0.119, 24, 18, 0, Math.PI * 2, 0, Math.PI * 0.58]} />
          </mesh>
          <mesh position={[0, 0.268, -0.022]} scale={[0.98, 0.36, 0.8]} material={hairMat}>
            <sphereGeometry args={[0.104, 16, 12]} />
          </mesh>
          <mesh position={[0.01, 0.284, -0.015]} scale={[0.82, 0.2, 0.62]} material={highlightMat}>
            <sphereGeometry args={[0.09, 12, 8]} />
          </mesh>
          <mesh position={[0, 0.148, 0.086]} scale={[0.94, 0.64, 0.55]} material={hairMat}>
            <sphereGeometry args={[0.084, 14, 10]} />
          </mesh>
          {sideburns}
        </group>
      );

    case 'm_curls':
      return (
        <group>
          <mesh position={[0, 0.202, 0.016]} scale={[1.0, 0.98, 1.06]} material={hairMat}>
            <sphereGeometry args={[0.12, 22, 16, 0, Math.PI * 2, 0, Math.PI * 0.62]} />
          </mesh>
          {[
            [-0.064, 0.258, -0.032],
            [0, 0.275, -0.04],
            [0.062, 0.258, -0.028],
            [-0.08, 0.236, 0.024],
            [0.08, 0.236, 0.02],
            [-0.034, 0.276, 0.034],
            [0.036, 0.272, 0.036],
            [0, 0.25, 0.078],
          ].map((p, idx) => (
            <mesh
              key={idx}
              position={p as [number, number, number]}
              material={idx % 3 === 1 ? highlightMat : hairMat}
            >
              <sphereGeometry args={[0.046, 12, 10]} />
            </mesh>
          ))}
          {sideburns}
        </group>
      );

    case 'f_layered':
      return (
        <group>
          <mesh position={[0, 0.202, 0.016]} scale={[0.98, 1.0, 1.05]} material={hairMat}>
            <sphereGeometry args={[0.12, 24, 18, 0, Math.PI * 2, 0, Math.PI * 0.64]} />
          </mesh>
          {/* Long flowing back sheet draping naturally behind shoulders */}
          <mesh position={[0, 0.06, 0.09]} scale={[1.1, 1, 0.5]} material={hairMat}>
            <cylinderGeometry args={[0.098, 0.122, 0.35, 20]} />
          </mesh>
          {/* Soft crown sheen layer */}
          <mesh position={[0.01, 0.276, -0.01]} rotation={[-0.18, 0.06, 0]} scale={[0.88, 0.26, 0.72]} material={highlightMat}>
            <sphereGeometry args={[0.096, 14, 10]} />
          </mesh>
          {/* Side curtain framing layers */}
          {[-0.098, 0.098].map((hx) => (
            <mesh
              key={hx}
              position={[hx, 0.095, 0.016]}
              rotation={[0.06, 0, Math.sign(hx) * -0.1]}
              scale={[0.4, 1.06, 0.72]}
              material={hairMat}
            >
              <capsuleGeometry args={[0.058, 0.195, 8, 12]} />
            </mesh>
          ))}
          <mesh position={[0.012, 0.262, -0.025]} rotation={[-0.2, 0.08, 0]} scale={[0.98, 0.42, 0.84]} material={hairMat}>
            <sphereGeometry args={[0.092, 16, 12]} />
          </mesh>
        </group>
      );

    case 'f_bun':
      return (
        <group>
          <mesh position={[0, 0.2, 0.015]} scale={[0.97, 0.98, 1.04]} material={hairMat}>
            <sphereGeometry args={[0.118, 24, 18, 0, Math.PI * 2, 0, Math.PI * 0.65]} />
          </mesh>
          <mesh position={[0, 0.272, -0.008]} scale={[0.84, 0.24, 0.7]} material={highlightMat}>
            <sphereGeometry args={[0.092, 14, 10]} />
          </mesh>
          {/* Classic sleek low chignon bun at nape */}
          <mesh position={[0, 0.145, 0.128]} scale={[1.06, 0.94, 0.92]} material={hairMat}>
            <sphereGeometry args={[0.06, 18, 14]} />
          </mesh>
          <mesh position={[0, 0.145, 0.106]} rotation={[Math.PI / 2, 0, 0]} material={brassMat}>
            <torusGeometry args={[0.038, 0.008, 8, 18]} />
          </mesh>
          {sideburns}
        </group>
      );

    case 'f_bob':
      return (
        <group>
          <mesh position={[0, 0.202, 0.016]} scale={[0.99, 1.0, 1.05]} material={hairMat}>
            <sphereGeometry args={[0.12, 24, 18, 0, Math.PI * 2, 0, Math.PI * 0.66]} />
          </mesh>
          <mesh position={[0, 0.276, -0.008]} scale={[0.86, 0.24, 0.7]} material={highlightMat}>
            <sphereGeometry args={[0.096, 14, 10]} />
          </mesh>
          <mesh position={[0, 0.125, 0.064]} scale={[1.08, 0.96, 0.7]} material={hairMat}>
            <cylinderGeometry args={[0.108, 0.096, 0.165, 20]} />
          </mesh>
          {[-0.101, 0.101].map((hx) => (
            <mesh key={hx} position={[hx, 0.135, 0.006]} scale={[0.4, 0.94, 0.8]} material={hairMat}>
              <capsuleGeometry args={[0.056, 0.105, 8, 12]} />
            </mesh>
          ))}
        </group>
      );

    case 'f_waves':
      return (
        <group>
          <mesh position={[0, 0.202, 0.018]} scale={[1.0, 1.0, 1.06]} material={hairMat}>
            <sphereGeometry args={[0.121, 24, 18, 0, Math.PI * 2, 0, Math.PI * 0.65]} />
          </mesh>
          <mesh position={[0, 0.276, -0.008]} scale={[0.88, 0.24, 0.72]} material={highlightMat}>
            <sphereGeometry args={[0.098, 14, 10]} />
          </mesh>
          <mesh position={[0, 0.05, 0.094]} scale={[1.16, 1, 0.56]} material={hairMat}>
            <cylinderGeometry args={[0.102, 0.136, 0.36, 22]} />
          </mesh>
          {[-0.102, 0.102].map((hx) => (
            <group key={hx}>
              <mesh
                position={[hx, 0.115, 0.022]}
                rotation={[0.08, 0, Math.sign(hx) * -0.14]}
                scale={[0.46, 0.96, 0.76]}
                material={hairMat}
              >
                <capsuleGeometry args={[0.058, 0.155, 8, 12]} />
              </mesh>
              <mesh position={[hx * 1.12, 0.02, 0.046]} scale={[0.44, 0.82, 0.66]} material={hairMat}>
                <sphereGeometry args={[0.068, 12, 10]} />
              </mesh>
            </group>
          ))}
        </group>
      );

    case 'm_swept':
    default:
      return (
        <group>
          <mesh position={[0, 0.202, 0.018]} scale={[1.0, 0.98, 1.07]} material={hairMat}>
            <sphereGeometry args={[0.12, 24, 18, 0, Math.PI * 2, 0, Math.PI * 0.64]} />
          </mesh>
          <mesh position={[0, 0.264, -0.022]} rotation={[-0.32, 0.08, 0]} scale={[1.02, 0.52, 0.88]} material={hairMat}>
            <sphereGeometry args={[0.098, 18, 12]} />
          </mesh>
          <mesh position={[0.008, 0.282, -0.008]} rotation={[-0.28, 0.08, 0]} scale={[0.84, 0.22, 0.68]} material={highlightMat}>
            <sphereGeometry args={[0.09, 14, 10]} />
          </mesh>
          <mesh position={[0, 0.148, 0.088]} scale={[0.96, 0.66, 0.56]} material={hairMat}>
            <sphereGeometry args={[0.086, 14, 10]} />
          </mesh>
          {sideburns}
        </group>
      );
  }
}
