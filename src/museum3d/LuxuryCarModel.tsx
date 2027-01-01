import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { createContactShadowMap } from './textures';

export const CAR_WHEEL_RADIUS = 0.345;
export const CAR_WHEEL_FRONT_Z = -1.42;
export const CAR_WHEEL_REAR_Z = 1.40;
export const CAR_WHEEL_TRACK_HALF = 0.875;

export interface CarLightRefs {
  brakeMatRef?: React.RefObject<THREE.MeshStandardMaterial | null>;
  revMatRef?: React.RefObject<THREE.MeshStandardMaterial | null>;
}

/**
 * Generates crisp procedural canvas license plate texture (zero external image URLs).
 */
function createPlateTexture(text: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const ctx = c.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#EAE6DC';
    ctx.fillRect(0, 0, 256, 64);
    ctx.fillStyle = '#193564';
    ctx.fillRect(0, 0, 28, 64);
    ctx.strokeStyle = '#1F1E1C';
    ctx.lineWidth = 4;
    ctx.strokeRect(2, 2, 252, 60);
    ctx.fillStyle = '#1A1A1A';
    ctx.font = 'bold 28px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 142, 34);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Creates a rounded performance tire cross-section via LatheGeometry (aligned so axle = X).
 */
function buildTireGeometry(): THREE.LatheGeometry {
  const R = CAR_WHEEL_RADIUS;
  const rimR = 0.242;
  const halfW = 0.132;
  const pts: THREE.Vector2[] = [
    new THREE.Vector2(rimR, -halfW + 0.014),
    new THREE.Vector2(rimR + 0.025, -halfW),
    new THREE.Vector2(R - 0.026, -halfW - 0.004),
    new THREE.Vector2(R - 0.004, -halfW + 0.022),
    new THREE.Vector2(R, -halfW + 0.048),
    new THREE.Vector2(R, halfW - 0.048),
    new THREE.Vector2(R - 0.004, halfW - 0.022),
    new THREE.Vector2(R - 0.026, halfW + 0.004),
    new THREE.Vector2(rimR + 0.025, halfW),
    new THREE.Vector2(rimR, halfW - 0.014),
    new THREE.Vector2(rimR, -halfW + 0.014),
  ];
  const geo = new THREE.LatheGeometry(pts, 32);
  // Rotate so Lathe Y-axis aligns with wheel axle X-axis
  geo.rotateZ(Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Creates a deep-dish forged alloy barrel rim via LatheGeometry (axle = X).
 */
function buildRimBarrelGeometry(): THREE.LatheGeometry {
  const pts: THREE.Vector2[] = [
    new THREE.Vector2(0.19, -0.105),
    new THREE.Vector2(0.244, -0.12),
    new THREE.Vector2(0.246, -0.10),
    new THREE.Vector2(0.228, -0.075),
    new THREE.Vector2(0.228, 0.095),
    new THREE.Vector2(0.246, 0.118),
    new THREE.Vector2(0.244, 0.124),
    new THREE.Vector2(0.215, 0.116),
    new THREE.Vector2(0.19, -0.105),
  ];
  const geo = new THREE.LatheGeometry(pts, 32);
  geo.rotateZ(Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Sculpted lower luxury coupe body profile with semicircular wheel-arch cutouts,
 * low aerodynamic nose, subtle beltline rise, and integrated ducktail lip.
 */
function buildLowerBodyGeometry(): THREE.ExtrudeGeometry {
  // Shape coords: +X = front (-Z in world), +Y = height
  const fAxle = -CAR_WHEEL_FRONT_Z; // +1.42
  const rAxle = -CAR_WHEEL_REAR_Z;  // -1.40
  const archR = 0.405;

  const s = new THREE.Shape();
  s.moveTo(-2.22, 0.25); // rear diffuser bottom edge
  // Rear wheel arch cutout (sweep clockwise from back to front of rear wheel)
  s.lineTo(rAxle - archR, 0.22);
  s.absarc(rAxle, CAR_WHEEL_RADIUS + 0.015, archR, Math.PI, 0, true);
  // Low side sill between axles
  s.lineTo(fAxle - archR, 0.21);
  // Front wheel arch cutout
  s.absarc(fAxle, CAR_WHEEL_RADIUS + 0.015, archR, Math.PI, 0, true);
  // Front chin splitter leading edge
  s.lineTo(2.26, 0.23);
  s.quadraticCurveTo(2.36, 0.34, 2.34, 0.50);
  // Front nose & rounded bumper crown
  s.quadraticCurveTo(2.31, 0.66, 2.08, 0.75);
  // Long sculpted grand-tourer hood line rising gently toward cowl
  s.bezierCurveTo(1.70, 0.84, 1.24, 0.88, 0.86, 0.90);
  // Smooth waist / beltline across doors rising gently toward rear haunches
  s.bezierCurveTo(0.20, 0.915, -0.55, 0.935, -1.25, 0.96);
  // Subtle muscular rear deck & ducktail spoiler
  s.quadraticCurveTo(-1.82, 0.965, -2.18, 0.92);
  s.quadraticCurveTo(-2.31, 0.88, -2.30, 0.76);
  // Carved rear bumper face down to diffuser
  s.bezierCurveTo(-2.33, 0.58, -2.32, 0.38, -2.22, 0.25);
  s.closePath();

  const geo = new THREE.ExtrudeGeometry(s, {
    depth: 1.72,
    steps: 1,
    curveSegments: 24,
    bevelEnabled: true,
    bevelThickness: 0.115,
    bevelSize: 0.06,
    bevelSegments: 5,
  });
  geo.translate(0, 0, -0.86);
  geo.rotateY(Math.PI / 2); // shape +X -> world -Z (forward)
  geo.computeVertexNormals();
  return geo;
}

/**
 * Raised muscular fender flare arch lips framing each tire realistically.
 */
function buildFenderFlareGeometry(): THREE.TorusGeometry {
  const geo = new THREE.TorusGeometry(0.415, 0.036, 10, 28, Math.PI * 1.04);
  geo.rotateY(Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Tapered sculpted fastback greenhouse (wider at beltline, narrower at roof)
 * built cleanly as an indexed lofted cabin so it looks like a real car, never a box.
 */
function buildGreenhouseGeometry(): THREE.BufferGeometry {
  // Slices along Z (front=-Z, rear=+Z): [z, bottomY, topY, bottomHalfW, topHalfW]
  const slices: [number, number, number, number, number][] = [
    [-0.96, 0.86, 0.90, 0.78, 0.72], // base of windshield
    [-0.58, 0.88, 1.18, 0.82, 0.65], // mid A-pillar
    [-0.22, 0.89, 1.32, 0.83, 0.61], // roof front crest
    [0.24, 0.90, 1.33, 0.83, 0.60],  // roof crown
    [0.72, 0.92, 1.24, 0.82, 0.59],  // fastback mid
    [1.18, 0.93, 1.07, 0.79, 0.63],  // fastback rear
    [1.64, 0.92, 0.94, 0.73, 0.68],  // rear glass deck merge
  ];

  // Ring per slice: 6 verts around cross-section (CCW looking from +Z toward -Z):
  // 0: bottom-left, 1: top-left, 2: roof-mid-left, 3: roof-mid-right, 4: top-right, 5: bottom-right
  const positions: number[] = [];
  const indices: number[] = [];
  const ringLen = 6;

  for (const [z, by, ty, bw, tw] of slices) {
    const crown = (ty - by) * 0.08;
    positions.push(
      -bw, by, z,
      -tw, ty, z,
      -tw * 0.42, ty + crown, z,
      tw * 0.42, ty + crown, z,
      tw, ty, z,
      bw, by, z
    );
  }

  for (let i = 0; i < slices.length - 1; i++) {
    const a = i * ringLen;
    const b = (i + 1) * ringLen;
    for (let j = 0; j < ringLen - 1; j++) {
      // Outward normals for left/top/right greenhouse faces
      indices.push(a + j, b + j, a + j + 1);
      indices.push(a + j + 1, b + j, b + j + 1);
    }
  }

  // Front windshield closing quad
  indices.push(0, 1, 5, 1, 4, 5, 1, 2, 4, 2, 3, 4);
  // Rear closing quad
  const last = (slices.length - 1) * ringLen;
  indices.push(last + 0, last + 5, last + 1, last + 1, last + 5, last + 4);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Painted sculpted metal roof cap resting seamlessly atop the fastback greenhouse.
 */
function buildRoofCapGeometry(): THREE.ExtrudeGeometry {
  const s = new THREE.Shape();
  s.moveTo(-1.12, 1.07);
  s.quadraticCurveTo(-0.55, 1.32, 0.25, 1.345);
  s.quadraticCurveTo(0.46, 1.34, 0.56, 1.24);
  s.lineTo(0.45, 1.22);
  s.quadraticCurveTo(0.20, 1.30, -0.50, 1.27);
  s.quadraticCurveTo(-0.85, 1.20, -1.16, 1.03);
  s.closePath();

  const geo = new THREE.ExtrudeGeometry(s, {
    depth: 1.16,
    curveSegments: 16,
    bevelEnabled: true,
    bevelThickness: 0.04,
    bevelSize: 0.015,
    bevelSegments: 3,
  });
  geo.translate(0, 0, -0.58);
  geo.rotateY(Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Sculpted hood power-dome surface ridge catching specular evening light cleanly.
 */
function buildHoodSculptGeometry(): THREE.ExtrudeGeometry {
  const s = new THREE.Shape();
  s.moveTo(0.95, 0.90);
  s.bezierCurveTo(1.38, 0.875, 1.78, 0.815, 2.08, 0.745);
  s.lineTo(2.05, 0.71);
  s.bezierCurveTo(1.75, 0.77, 1.35, 0.83, 0.95, 0.85);
  s.closePath();

  const geo = new THREE.ExtrudeGeometry(s, {
    depth: 1.08,
    curveSegments: 16,
    bevelEnabled: true,
    bevelThickness: 0.055,
    bevelSize: 0.018,
    bevelSegments: 3,
  });
  geo.translate(0, 0, -0.54);
  geo.rotateY(Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

interface SharedCarAssets {
  lowerBody: THREE.ExtrudeGeometry;
  fenderFlare: THREE.TorusGeometry;
  greenhouse: THREE.BufferGeometry;
  roofCap: THREE.ExtrudeGeometry;
  hoodSculpt: THREE.ExtrudeGeometry;
  tire: THREE.LatheGeometry;
  rimBarrel: THREE.LatheGeometry;
  caliperGeo: THREE.BoxGeometry;
  rotorGeo: THREE.CylinderGeometry;
  wheelBackGeo: THREE.CylinderGeometry;
  wheelHubGeo: THREE.CylinderGeometry;
  wheelCapGeo: THREE.CylinderGeometry;
  spokeGeo: THREE.BoxGeometry;
  lugGeo: THREE.CylinderGeometry;
  tireMat: THREE.MeshStandardMaterial;
  rimBarrelMat: THREE.MeshStandardMaterial;
  rotorMat: THREE.MeshStandardMaterial;
  wheelBackMat: THREE.MeshStandardMaterial;
  wheelHubMat: THREE.MeshStandardMaterial;
  wheelCapMat: THREE.MeshStandardMaterial;
  spokeMat: THREE.MeshStandardMaterial;
  lugMat: THREE.MeshStandardMaterial;
  shadowTex: THREE.CanvasTexture;
  plateTex: THREE.CanvasTexture;
}

let cachedAssets: SharedCarAssets | null = null;
let assetRefCount = 0;

function acquireSharedCarAssets(): SharedCarAssets {
  if (!cachedAssets) {
    cachedAssets = {
      lowerBody: buildLowerBodyGeometry(),
      fenderFlare: buildFenderFlareGeometry(),
      greenhouse: buildGreenhouseGeometry(),
      roofCap: buildRoofCapGeometry(),
      hoodSculpt: buildHoodSculptGeometry(),
      tire: buildTireGeometry(),
      rimBarrel: buildRimBarrelGeometry(),
      caliperGeo: new THREE.BoxGeometry(0.075, 0.135, 0.068),
      rotorGeo: new THREE.CylinderGeometry(0.175, 0.175, 0.026, 28),
      wheelBackGeo: new THREE.CylinderGeometry(0.185, 0.185, 0.15, 24),
      wheelHubGeo: new THREE.CylinderGeometry(0.056, 0.066, 0.05, 18),
      wheelCapGeo: new THREE.CylinderGeometry(0.026, 0.026, 0.012, 16),
      spokeGeo: new THREE.BoxGeometry(0.022, 0.17, 0.024),
      lugGeo: new THREE.CylinderGeometry(0.008, 0.008, 0.022, 8),
      tireMat: new THREE.MeshStandardMaterial({ color: '#141416', roughness: 0.9, metalness: 0.04 }),
      rimBarrelMat: new THREE.MeshStandardMaterial({ color: '#C6CAD0', roughness: 0.22, metalness: 0.94 }),
      rotorMat: new THREE.MeshStandardMaterial({ color: '#6D7279', roughness: 0.34, metalness: 0.86 }),
      wheelBackMat: new THREE.MeshStandardMaterial({ color: '#101113', roughness: 0.78, metalness: 0.2 }),
      wheelHubMat: new THREE.MeshStandardMaterial({ color: '#23262B', roughness: 0.32, metalness: 0.88 }),
      wheelCapMat: new THREE.MeshStandardMaterial({ color: '#C8A068', roughness: 0.26, metalness: 0.94 }),
      spokeMat: new THREE.MeshStandardMaterial({ color: '#D4D8DF', roughness: 0.2, metalness: 0.95 }),
      lugMat: new THREE.MeshStandardMaterial({ color: '#D8DCE2', roughness: 0.2, metalness: 0.96 }),
      shadowTex: createContactShadowMap(),
      plateTex: createPlateTexture('GLR·026'),
    };
  }
  assetRefCount++;
  return cachedAssets;
}

function releaseSharedCarAssets() {
  assetRefCount = Math.max(0, assetRefCount - 1);
  if (assetRefCount === 0 && cachedAssets) {
    cachedAssets.lowerBody.dispose();
    cachedAssets.fenderFlare.dispose();
    cachedAssets.greenhouse.dispose();
    cachedAssets.roofCap.dispose();
    cachedAssets.hoodSculpt.dispose();
    cachedAssets.tire.dispose();
    cachedAssets.rimBarrel.dispose();
    cachedAssets.caliperGeo.dispose();
    cachedAssets.rotorGeo.dispose();
    cachedAssets.wheelBackGeo.dispose();
    cachedAssets.wheelHubGeo.dispose();
    cachedAssets.wheelCapGeo.dispose();
    cachedAssets.spokeGeo.dispose();
    cachedAssets.lugGeo.dispose();
    cachedAssets.tireMat.dispose();
    cachedAssets.rimBarrelMat.dispose();
    cachedAssets.rotorMat.dispose();
    cachedAssets.wheelBackMat.dispose();
    cachedAssets.wheelHubMat.dispose();
    cachedAssets.wheelCapMat.dispose();
    cachedAssets.spokeMat.dispose();
    cachedAssets.lugMat.dispose();
    cachedAssets.shadowTex.dispose();
    cachedAssets.plateTex.dispose();
    cachedAssets = null;
  }
}

export function useSharedCarAssets(): SharedCarAssets {
  const assets = useMemo(() => acquireSharedCarAssets(), []);
  useEffect(() => () => releaseSharedCarAssets(), []);
  return assets;
}

/**
 * High-detail 10-spoke Y-split forged alloy wheel with ventilated brake rotor & painted caliper.
 */
export function DetailedWheel({
  isLeft,
  caliperColor = '#B68A4A',
  assets,
  wheelRef,
}: {
  isLeft: boolean;
  caliperColor?: string;
  assets: SharedCarAssets;
  wheelRef?: (el: THREE.Group | null) => void;
}) {
  const faceSign = isLeft ? -1 : 1;

  return (
    <group>
      {/* Stationary brake caliper mounted inside barrel on steering knuckle */}
      <mesh
        geometry={assets.caliperGeo}
        position={[faceSign * 0.04, 0.04, 0.145]}
        rotation={[0.25, 0, 0]}
      >
        <meshStandardMaterial color={caliperColor} roughness={0.28} metalness={0.78} />
      </mesh>

      {/* Spinning tire, machined alloy barrel, 10 spokes & drilled rotor */}
      <group ref={wheelRef}>
        <mesh geometry={assets.tire} material={assets.tireMat} castShadow receiveShadow />

        {/* Brushed machined alloy outer barrel */}
        <mesh geometry={assets.rimBarrel} material={assets.rimBarrelMat} />

        {/* Ventilated steel brake rotor disc */}
        <mesh
          geometry={assets.rotorGeo}
          material={assets.rotorMat}
          position={[faceSign * 0.025, 0, 0]}
          rotation={[0, 0, Math.PI / 2]}
        />

        {/* Dark wheel inner barrel backing */}
        <mesh
          geometry={assets.wheelBackGeo}
          material={assets.wheelBackMat}
          position={[-faceSign * 0.02, 0, 0]}
          rotation={[0, 0, Math.PI / 2]}
        />

        {/* Sculpted center hub & brushed emblem cap */}
        <mesh
          geometry={assets.wheelHubGeo}
          material={assets.wheelHubMat}
          position={[faceSign * 0.088, 0, 0]}
          rotation={[0, 0, Math.PI / 2]}
        />
        <mesh
          geometry={assets.wheelCapGeo}
          material={assets.wheelCapMat}
          position={[faceSign * 0.114, 0, 0]}
          rotation={[0, 0, Math.PI / 2]}
        />

        {/* 10 Y-split sculpted forged alloy spokes */}
        {[0, 1, 2, 3, 4].map((sp) => {
          const baseA = (sp * Math.PI * 2) / 5;
          return (
            <group key={sp} rotation={[baseA, 0, 0]}>
              <mesh
                geometry={assets.spokeGeo}
                material={assets.spokeMat}
                position={[faceSign * 0.1, 0.105, -0.028]}
                rotation={[0.24, 0, 0]}
              />
              <mesh
                geometry={assets.spokeGeo}
                material={assets.spokeMat}
                position={[faceSign * 0.1, 0.105, 0.028]}
                rotation={[-0.24, 0, 0]}
              />
            </group>
          );
        })}

        {/* Five chrome lug nuts */}
        {[0, 1, 2, 3, 4].map((lug) => {
          const a = (lug * Math.PI * 2) / 5 + Math.PI / 5;
          return (
            <mesh
              key={lug}
              geometry={assets.lugGeo}
              material={assets.lugMat}
              position={[faceSign * 0.105, Math.cos(a) * 0.044, Math.sin(a) * 0.044]}
              rotation={[0, 0, Math.PI / 2]}
            />
          );
        })}
      </group>
    </group>
  );
}

/**
 * Shared photorealistic luxury grand tourer chassis, greenhouse, interior silhouette,
 * lighting signatures, chrome trim, mirrors, grille, diffuser, and exhaust tips.
 * Local forward = -Z, grounded at y = 0.
 */
export function LuxuryCarBody({
  paintColor = '#1E232A',
  caliperColor = '#B68A4A',
  headlightsOn = true,
  isDriving = false,
  lightRefs,
  assets,
}: {
  paintColor?: string;
  caliperColor?: string;
  headlightsOn?: boolean;
  isDriving?: boolean;
  lightRefs?: CarLightRefs;
  assets: SharedCarAssets;
}) {
  const drlIntensity = isDriving ? 3.2 : headlightsOn ? 1.8 : 0.3;
  const paintMat = useMemo(
    () =>
      new THREE.MeshPhysicalMaterial({
        color: paintColor,
        roughness: 0.18,
        metalness: 0.78,
        clearcoat: 1.0,
        clearcoatRoughness: 0.05,
      }),
    [paintColor]
  );

  useEffect(() => {
    return () => {
      paintMat.dispose();
    };
  }, [paintMat]);

  return (
    <group>
      {/* Primary sculpted clearcoat metallic body shell with real wheel arches */}
      <mesh geometry={assets.lowerBody} material={paintMat} castShadow receiveShadow />

      {/* Sculpted hood power-dome contour */}
      <mesh geometry={assets.hoodSculpt} material={paintMat} castShadow receiveShadow />

      {/* Flared fender arch lips around all four wheel wells */}
      {[
        [-0.96, CAR_WHEEL_RADIUS + 0.015, CAR_WHEEL_FRONT_Z],
        [0.96, CAR_WHEEL_RADIUS + 0.015, CAR_WHEEL_FRONT_Z],
        [-0.96, CAR_WHEEL_RADIUS + 0.015, CAR_WHEEL_REAR_Z],
        [0.96, CAR_WHEEL_RADIUS + 0.015, CAR_WHEEL_REAR_Z],
      ].map(([ax, ay, az], idx) => (
        <mesh key={idx} position={[ax, ay, az]} geometry={assets.fenderFlare} material={paintMat} castShadow />
      ))}

      {/* Deep matte-black wheel-well inner liners (prevents seeing through body behind tires) */}
      {[
        [-0.78, CAR_WHEEL_RADIUS + 0.02, CAR_WHEEL_FRONT_Z],
        [0.78, CAR_WHEEL_RADIUS + 0.02, CAR_WHEEL_FRONT_Z],
        [-0.78, CAR_WHEEL_RADIUS + 0.02, CAR_WHEEL_REAR_Z],
        [0.78, CAR_WHEEL_RADIUS + 0.02, CAR_WHEEL_REAR_Z],
      ].map(([wx, wy, wz], idx) => (
        <mesh key={idx} position={[wx, wy, wz]} rotation={[0, 0, Math.PI / 2]}>
          <cylinderGeometry args={[0.39, 0.39, 0.34, 22]} />
          <meshStandardMaterial color="#0A0B0D" roughness={0.95} metalness={0.05} />
        </mesh>
      ))}

      {/* Underbody matte dark pan closing lower silhouette cleanly */}
      <mesh position={[0, 0.215, 0]}>
        <boxGeometry args={[1.64, 0.05, 4.18]} />
        <meshStandardMaterial color="#0E0F12" roughness={0.86} metalness={0.18} />
      </mesh>

      {/* Dark visible cabin interior silhouette behind tinted laminated glass */}
      <group position={[0, 0.86, 0.1]}>
        {/* Dashboard cowl */}
        <mesh position={[0, 0.08, -0.78]}>
          <boxGeometry args={[1.42, 0.22, 0.42]} />
          <meshStandardMaterial color="#181615" roughness={0.82} />
        </mesh>
        {/* Steering wheel rim (left-hand drive) */}
        <mesh position={[-0.36, 0.16, -0.58]} rotation={[0.35, 0, 0]}>
          <torusGeometry args={[0.145, 0.018, 8, 20]} />
          <meshStandardMaterial color="#111010" roughness={0.65} />
        </mesh>
        {/* Twin sculpted leather front seats with headrests */}
        {[-0.36, 0.36].map((sx, i) => (
          <group key={i} position={[sx, 0.02, -0.14]}>
            <mesh position={[0, 0.14, 0.12]} rotation={[-0.22, 0, 0]}>
              <boxGeometry args={[0.42, 0.48, 0.12]} />
              <meshStandardMaterial color="#241E1A" roughness={0.78} />
            </mesh>
            <mesh position={[0, 0.44, 0.18]} rotation={[-0.14, 0, 0]}>
              <boxGeometry args={[0.2, 0.18, 0.1]} />
              <meshStandardMaterial color="#241E1A" roughness={0.78} />
            </mesh>
          </group>
        ))}
        {/* Center console armrest */}
        <mesh position={[0, 0.04, -0.25]}>
          <boxGeometry args={[0.24, 0.16, 1.05]} />
          <meshStandardMaterial color="#1C1917" roughness={0.72} />
        </mesh>
      </group>

      {/* Tapered sculpted tinted panoramic greenhouse glazing */}
      <mesh geometry={assets.greenhouse}>
        <meshPhysicalMaterial
          color="#0C131C"
          roughness={0.05}
          metalness={0.28}
          transparent
          opacity={0.78}
          clearcoat={1.0}
          clearcoatRoughness={0.03}
          ior={1.52}
        />
      </mesh>

      {/* Body-colored sculpted metal fastback roof panel */}
      <mesh geometry={assets.roofCap} material={paintMat} castShadow receiveShadow />

      {/* Gloss piano-black B-pillar divider & side window beltline trim */}
      {[-1, 1].map((side) => (
        <group key={side}>
          {/* Slim B-pillar inside greenhouse */}
          <mesh position={[side * 0.72, 1.11, 0.12]} rotation={[0.06, 0, side * 0.45]}>
            <boxGeometry args={[0.03, 0.42, 0.09]} />
            <meshStandardMaterial color="#111214" roughness={0.2} metalness={0.6} />
          </mesh>
          {/* Satin chrome lower window sill beltline trim */}
          <mesh position={[side * 0.85, 0.905, 0.18]} rotation={[0.035, 0, 0]}>
            <boxGeometry args={[0.024, 0.022, 2.28]} />
            <meshStandardMaterial color="#C8CDD4" roughness={0.22} metalness={0.95} />
          </mesh>
          {/* Flush recessed chrome door handle */}
          <mesh position={[side * 0.985, 0.78, 0.28]}>
            <boxGeometry args={[0.026, 0.032, 0.20]} />
            <meshStandardMaterial color="#BFC4CB" roughness={0.22} metalness={0.94} />
          </mesh>
          {/* Subtle vertical door shutline seam */}
          <mesh position={[side * 0.978, 0.57, -0.62]}>
            <boxGeometry args={[0.008, 0.62, 0.01]} />
            <meshStandardMaterial color="#0A0B0D" roughness={0.85} />
          </mesh>
          {/* Rear door / quarter panel shutline */}
          <mesh position={[side * 0.978, 0.59, 0.58]}>
            <boxGeometry args={[0.008, 0.62, 0.01]} />
            <meshStandardMaterial color="#0A0B0D" roughness={0.85} />
          </mesh>
          {/* Front fender aero gill vent accent */}
          <mesh position={[side * 0.982, 0.61, -0.92]}>
            <boxGeometry args={[0.024, 0.16, 0.09]} />
            <meshStandardMaterial color="#111214" roughness={0.45} metalness={0.6} />
          </mesh>
          {/* Sculpted lower carbon rocker side skirt */}
          <mesh position={[side * 0.95, 0.225, 0]}>
            <boxGeometry args={[0.10, 0.068, 2.02]} />
            <meshStandardMaterial color="#141518" roughness={0.5} metalness={0.42} />
          </mesh>
          {/* Aerodynamic wing mirror stalk, painted cap & LED indicator strip */}
          <group position={[side * 0.935, 0.92, -0.68]}>
            <mesh position={[side * 0.05, -0.02, 0]} rotation={[0, 0, -side * 0.35]}>
              <boxGeometry args={[0.13, 0.032, 0.08]} />
              <meshStandardMaterial color="#151618" roughness={0.45} metalness={0.55} />
            </mesh>
            <mesh position={[side * 0.13, 0.015, 0.01]} rotation={[0, -side * 0.14, 0]} material={paintMat}>
              <boxGeometry args={[0.19, 0.095, 0.14]} />
            </mesh>
            {/* Mirror turn signal indicator */}
            <mesh position={[side * 0.14, 0.012, -0.062]} rotation={[0, -side * 0.14, 0]}>
              <boxGeometry args={[0.13, 0.014, 0.012]} />
              <meshStandardMaterial color="#FFE7C2" emissive="#FFA940" emissiveIntensity={0.9} toneMapped={false} />
            </mesh>
          </group>
        </group>
      ))}

      {/* === FRONT FASCIA (outer nose bevel reaches z ≈ -2.40) === */}
      {/* Carbon front aerodynamic splitter */}
      <mesh position={[0, 0.20, -2.35]}>
        <boxGeometry args={[1.88, 0.048, 0.26]} />
        <meshStandardMaterial color="#111214" roughness={0.48} metalness={0.45} />
      </mesh>
      {/* Wide recessed luxury radiator grille */}
      <mesh position={[0, 0.47, -2.395]}>
        <boxGeometry args={[1.20, 0.29, 0.06]} />
        <meshStandardMaterial color="#0A0B0D" roughness={0.58} metalness={0.65} />
      </mesh>
      {/* Satin-chrome horizontal grille louvers & surround frame */}
      <mesh position={[0, 0.62, -2.415]}>
        <boxGeometry args={[1.24, 0.022, 0.032]} />
        <meshStandardMaterial color="#C8CDD4" roughness={0.22} metalness={0.95} />
      </mesh>
      <mesh position={[0, 0.32, -2.415]}>
        <boxGeometry args={[1.18, 0.02, 0.032]} />
        <meshStandardMaterial color="#C8CDD4" roughness={0.22} metalness={0.95} />
      </mesh>
      {[-0.08, 0, 0.08].map((gy, i) => (
        <mesh key={i} position={[0, 0.47 + gy, -2.42]}>
          <boxGeometry args={[1.14, 0.012, 0.024]} />
          <meshStandardMaterial color="#8E949E" roughness={0.3} metalness={0.92} />
        </mesh>
      ))}
      {/* Central hood emblem badge */}
      <mesh position={[0, 0.49, -2.432]} rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[0.044, 0.044, 0.016, 20]} />
        <meshStandardMaterial color="#D4D8DF" roughness={0.18} metalness={0.96} />
      </mesh>
      {/* Side bumper intake ducts */}
      {[-0.78, 0.78].map((ix, i) => (
        <group key={i} position={[ix, 0.37, -2.35]} rotation={[0, i === 0 ? 0.14 : -0.14, 0]}>
          <mesh>
            <boxGeometry args={[0.34, 0.19, 0.08]} />
            <meshStandardMaterial color="#0A0B0D" roughness={0.62} metalness={0.45} />
          </mesh>
          <mesh position={[0, 0, -0.044]}>
            <boxGeometry args={[0.30, 0.018, 0.02]} />
            <meshStandardMaterial color="#9096A0" roughness={0.3} metalness={0.9} />
          </mesh>
        </group>
      ))}
      {/* Front recessed LED projector headlights + swept DRL blades */}
      {[-0.68, 0.68].map((hx, i) => {
        const s = i === 0 ? -1 : 1;
        return (
          <group key={i} position={[hx, 0.675, -2.26]} rotation={[0.08, -s * 0.22, -s * 0.05]}>
            {/* Smoked headlamp housing */}
            <mesh>
              <boxGeometry args={[0.42, 0.115, 0.16]} />
              <meshStandardMaterial color="#0F1115" roughness={0.15} metalness={0.85} />
            </mesh>
            {/* Dual projector optics */}
            <mesh position={[-s * 0.08, 0.005, -0.078]}>
              <sphereGeometry args={[0.036, 12, 10]} />
              <meshStandardMaterial
                color="#FFFFFF"
                emissive="#FFF6E5"
                emissiveIntensity={drlIntensity}
                toneMapped={false}
              />
            </mesh>
            <mesh position={[s * 0.07, 0.005, -0.078]}>
              <sphereGeometry args={[0.03, 12, 10]} />
              <meshStandardMaterial
                color="#FFFFFF"
                emissive="#FFF6E5"
                emissiveIntensity={drlIntensity * 0.9}
                toneMapped={false}
              />
            </mesh>
            {/* Crisp horizontal signature LED DRL strip */}
            <mesh position={[0, -0.036, -0.082]}>
              <boxGeometry args={[0.38, 0.018, 0.02]} />
              <meshStandardMaterial
                color="#FFFFFF"
                emissive="#FFF3DA"
                emissiveIntensity={drlIntensity * 1.1}
                toneMapped={false}
              />
            </mesh>
          </group>
        );
      })}
      {/* Front license plate */}
      <mesh position={[0, 0.31, -2.442]} rotation={[0, Math.PI, 0]}>
        <planeGeometry args={[0.44, 0.11]} />
        <meshStandardMaterial map={assets.plateTex} roughness={0.55} />
      </mesh>

      {/* === REAR FASCIA (outer rear bevel reaches z ≈ +2.39) === */}
      {/* Full-width smoked 3D LED taillight bar */}
      <mesh position={[0, 0.78, 2.365]}>
        <boxGeometry args={[1.68, 0.086, 0.07]} />
        <meshStandardMaterial color="#19080A" roughness={0.14} metalness={0.65} />
      </mesh>
      <mesh position={[0, 0.78, 2.404]}>
        <boxGeometry args={[1.62, 0.044, 0.02]} />
        <meshStandardMaterial
          ref={lightRefs?.brakeMatRef}
          color="#7A0B0B"
          emissive="#FF1E1E"
          emissiveIntensity={isDriving ? 1.55 : 0.9}
          toneMapped={false}
        />
      </mesh>
      {/* Crisp white reverse lamp segments */}
      {[-0.46, 0.46].map((rx, i) => (
        <mesh key={i} position={[rx, 0.62, 2.402]}>
          <boxGeometry args={[0.18, 0.042, 0.02]} />
          <meshStandardMaterial
            ref={i === 0 ? lightRefs?.revMatRef : undefined}
            color="#D8DCE2"
            emissive="#FFFFFF"
            emissiveIntensity={0}
            toneMapped={false}
          />
        </mesh>
      ))}
      {/* Rear license plate */}
      <mesh position={[0, 0.54, 2.412]}>
        <planeGeometry args={[0.44, 0.11]} />
        <meshStandardMaterial map={assets.plateTex} roughness={0.55} />
      </mesh>
      {/* Sculpted carbon rear diffuser + vertical aero fins */}
      <mesh position={[0, 0.29, 2.33]}>
        <boxGeometry args={[1.60, 0.17, 0.16]} />
        <meshStandardMaterial color="#101113" roughness={0.52} metalness={0.42} />
      </mesh>
      {[-0.32, -0.1, 0.1, 0.32].map((fx, i) => (
        <mesh key={i} position={[fx, 0.27, 2.405]}>
          <boxGeometry args={[0.022, 0.14, 0.085]} />
          <meshStandardMaterial color="#18191C" roughness={0.46} metalness={0.5} />
        </mesh>
      ))}
      {/* Quad brushed-titanium bevel-cut exhaust tips with hollow dark bores */}
      {[-0.62, -0.49, 0.49, 0.62].map((ex, i) => (
        <group key={i} position={[ex, 0.265, 2.41]} rotation={[Math.PI / 2, 0, 0]}>
          <mesh>
            <cylinderGeometry args={[0.036, 0.036, 0.14, 16]} />
            <meshStandardMaterial color="#C6CAD0" roughness={0.22} metalness={0.95} />
          </mesh>
          <mesh position={[0, 0.066, 0]}>
            <cylinderGeometry args={[0.027, 0.027, 0.02, 14]} />
            <meshStandardMaterial color="#09090B" roughness={0.95} />
          </mesh>
        </group>
      ))}
    </group>
  );
}
