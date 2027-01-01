import { memo, useEffect, useMemo, useRef } from 'react';
import { MeshReflectorMaterial } from '@react-three/drei';
import * as THREE from 'three';
import {
  BENCH_PLACEMENTS,
  COLUMN_POSITIONS,
  CORRIDOR_ZONES,
  LOUNGE_CHAIR_PLACEMENTS,
  NORTH_DAIS,
  ROOM_ZONES,
  SCULPTURE_POSITIONS,
  SeatSpot,
  WALL_SEGMENTS,
} from './floorplan';
import {
  createAnilineLeatherPBR,
  createArchSignTexture,
  createCalacattaMarblePBR,
  createChampagneMetalPBR,
  createContactShadowMap,
  createSculpturePlaqueTexture,
  createVerticalAOStrip,
  createWarmLimestonePBR,
  createWarmOakPBR,
  createWhitePlasterPBR,
  PBRTextureSet,
} from './textures';
import { GalleryChair, ViewingBench } from './MuseumSeating';

import { GraphicsQualityConfig } from './graphicsQuality';

// Reusable normalScale vectors (avoid per-render allocations)
const NS_MARBLE_DESK = new THREE.Vector2(0.28, 0.28);
const NS_DAIS = new THREE.Vector2(0.32, 0.32);
const NS_MARBLE_REFLECTOR = new THREE.Vector2(0.42, 0.42);
const NS_MARBLE_PHYS = new THREE.Vector2(0.45, 0.45);
const NS_LIMESTONE = new THREE.Vector2(0.5, 0.5);
const NS_CORRIDOR = new THREE.Vector2(0.32, 0.32);
const NS_PLASTER = new THREE.Vector2(0.28, 0.28);
const NS_COLUMN = new THREE.Vector2(0.2, 0.2);

interface MuseumArchitectureProps {
  showSpotlights: boolean;
  museumName: string;
  isSoftwareGl: boolean;
  quality?: GraphicsQualityConfig;
  enableReflector?: boolean;
  onSelectSeatSpot?: (seat: SeatSpot) => void;
}

/**
 * Instanced architectural recessed plaster-in ceiling downlights across all rooms & corridors.
 * Clean matte-black baffle trim rings with warm 3000K recessed LED apertures.
 */
function RecessedCeilingLights({ showSpotlights }: { showSpotlights: boolean }) {
  const trimRef = useRef<THREE.InstancedMesh>(null);
  const lensRef = useRef<THREE.InstancedMesh>(null);

  const positions = useMemo(() => {
    const list: [number, number, number][] = [];
    // Grand Atrium (7.8m ceiling)
    [-5.2, -1.8, 1.8, 5.2].forEach((x) => {
      [-6.2, -2.2, 2.2, 6.2].forEach((z) => {
        // Skip interior skylight opening x[-4.4,4.4] z[-4.8,4.8]
        if (Math.abs(x) < 4.5 && Math.abs(z) < 4.9) return;
        list.push([x, 7.77, z]);
      });
    });
    // Wing I (6.0m ceiling)
    [-21.2, -17.5, -13.8].forEach((x) => {
      [-5.2, 0, 5.2].forEach((z) => list.push([x, 5.97, z]));
    });
    // Wing II (7.0m ceiling)
    [-7.2, -2.4, 2.4, 7.2].forEach((x) => {
      [-25.4, -16.6].forEach((z) => list.push([x, 6.97, z]));
    });
    [-7.2, 7.2].forEach((x) => list.push([x, 6.97, -21.0]));
    // Wing III (6.0m ceiling)
    [13.8, 17.5, 21.2].forEach((x) => {
      [-5.2, 0, 5.2].forEach((z) => list.push([x, 5.97, z]));
    });
    // Corridors
    list.push([-9.5, 4.57, 0], [9.5, 4.57, 0], [0, 4.97, -11.5]);
    return list;
  }, []);

  useEffect(() => {
    const trim = trimRef.current;
    const lens = lensRef.current;
    if (!trim || !lens) return;
    const dummy = new THREE.Object3D();
    positions.forEach((p, idx) => {
      dummy.position.set(p[0], p[1], p[2]);
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      trim.setMatrixAt(idx, dummy.matrix);

      dummy.position.set(p[0], p[1] - 0.015, p[2]);
      dummy.updateMatrix();
      lens.setMatrixAt(idx, dummy.matrix);
    });
    trim.instanceMatrix.needsUpdate = true;
    trim.computeBoundingSphere();
    lens.instanceMatrix.needsUpdate = true;
    lens.computeBoundingSphere();
  }, [positions]);

  return (
    <group>
      {/* Matte black recessed baffle trim housing */}
      <instancedMesh ref={trimRef} args={[undefined, undefined, positions.length]}>
        <cylinderGeometry args={[0.145, 0.145, 0.04, 20]} />
        <meshStandardMaterial color="#1B1A19" roughness={0.45} metalness={0.68} />
      </instancedMesh>
      {/* Warm 3000K recessed optical aperture */}
      <instancedMesh ref={lensRef} args={[undefined, undefined, positions.length]}>
        <cylinderGeometry args={[0.092, 0.092, 0.02, 18]} />
        <meshStandardMaterial
          color="#FFF7E8"
          emissive={showSpotlights ? '#FFE0B0' : '#262422'}
          emissiveIntensity={showSpotlights ? 1.95 : 0}
          toneMapped={false}
        />
      </instancedMesh>
    </group>
  );
}

/**
 * Clean architectural ceiling shadow-gap perimeter reveal & subtle linear expansion joints.
 */
function CeilingJoints({
  cx,
  cz,
  w,
  d,
  y,
  showSpotlights,
  baysX = 3,
}: {
  cx: number;
  cz: number;
  w: number;
  d: number;
  y: number;
  showSpotlights: boolean;
  baysX?: number;
}) {
  const jThick = 0.05;
  const inset = 0.24;
  return (
    <group position={[cx, y - 0.012, cz]}>
      {/* Perimeter matte-black shadow-gap reveal channel */}
      <mesh position={[0, 0, -d / 2 + inset]}>
        <boxGeometry args={[w - inset * 2, 0.03, jThick]} />
        <meshStandardMaterial color="#1A1918" roughness={0.8} />
      </mesh>
      <mesh position={[0, 0, d / 2 - inset]}>
        <boxGeometry args={[w - inset * 2, 0.03, jThick]} />
        <meshStandardMaterial color="#1A1918" roughness={0.8} />
      </mesh>
      <mesh position={[-w / 2 + inset, 0, 0]}>
        <boxGeometry args={[jThick, 0.03, d - inset * 2]} />
        <meshStandardMaterial color="#1A1918" roughness={0.8} />
      </mesh>
      <mesh position={[w / 2 - inset, 0, 0]}>
        <boxGeometry args={[jThick, 0.03, d - inset * 2]} />
        <meshStandardMaterial color="#1A1918" roughness={0.8} />
      </mesh>

      {/* Hairline champagne linear cove light recessed along perimeter reveal (permanently mounted) */}
      <mesh position={[0, -0.008, -d / 2 + inset + 0.04]}>
        <boxGeometry args={[w - inset * 2 - 0.08, 0.016, 0.025]} />
        <meshStandardMaterial
          color={showSpotlights ? '#FFF8EB' : '#2A2723'}
          emissive={showSpotlights ? '#FFE1B2' : '#000000'}
          emissiveIntensity={showSpotlights ? 1.6 : 0}
          toneMapped={false}
        />
      </mesh>
      <mesh position={[0, -0.008, d / 2 - inset - 0.04]}>
        <boxGeometry args={[w - inset * 2 - 0.08, 0.016, 0.025]} />
        <meshStandardMaterial
          color={showSpotlights ? '#FFF8EB' : '#2A2723'}
          emissive={showSpotlights ? '#FFE1B2' : '#000000'}
          emissiveIntensity={showSpotlights ? 1.6 : 0}
          toneMapped={false}
        />
      </mesh>

      {/* Subtle architectural ceiling panel expansion seam lines */}
      {Array.from({ length: baysX - 1 }).map((_, i) => {
        const lx = -w / 2 + ((i + 1) * w) / baysX;
        return (
          <mesh key={i} position={[lx, 0, 0]}>
            <boxGeometry args={[0.022, 0.02, d - inset * 2]} />
            <meshStandardMaterial color="#100E0C" roughness={0.88} />
          </mesh>
        );
      })}
    </group>
  );
}

/**
 * Monumental recessed skylight pavilion with smooth splayed white coffer,
 * slim matte-black steel mullions, champagne inner bead & reflective evening glazing.
 */
function ArchitecturalSkylight({
  x,
  y,
  z,
  w,
  d,
  cols,
  rows,
  champagnePbr,
  isSoftwareGl,
}: {
  x: number;
  y: number;
  z: number;
  w: number;
  d: number;
  cols: number;
  rows: number;
  champagnePbr: PBRTextureSet;
  isSoftwareGl: boolean;
}) {
  return (
    <group position={[x, y, z]}>
      {/* Deep cool-twilight exterior architectural sky backdrop */}
      <mesh position={[0, 0.24, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <planeGeometry args={[w, d]} />
        <meshStandardMaterial
          color="#1D2638"
          emissive="#25324A"
          emissiveIntensity={0.45}
          roughness={0.2}
        />
      </mesh>
      {/* Reflective laminated skylight glass pane */}
      <mesh position={[0, 0.14, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <planeGeometry args={[w, d]} />
        <meshStandardMaterial
          color="#DCE8F4"
          transparent
          opacity={isSoftwareGl ? 0.28 : 0.34}
          roughness={0.06}
          metalness={0.28}
          depthWrite={false}
        />
      </mesh>
      {/* Smooth dark coffer perimeter soffit frame */}
      {[
        { pos: [0, 0.04, -d / 2] as [number, number, number], size: [w + 0.42, 0.42, 0.24] as [number, number, number] },
        { pos: [0, 0.04, d / 2] as [number, number, number], size: [w + 0.42, 0.42, 0.24] as [number, number, number] },
        { pos: [-w / 2, 0.04, 0] as [number, number, number], size: [0.24, 0.42, d] as [number, number, number] },
        { pos: [w / 2, 0.04, 0] as [number, number, number], size: [0.24, 0.42, d] as [number, number, number] },
      ].map((beam, i) => (
        <mesh key={i} position={beam.pos}>
          <boxGeometry args={beam.size} />
          <meshStandardMaterial color="#1A1815" roughness={0.82} />
        </mesh>
      ))}
      {/* Razor-thin brushed champagne perimeter shadow reveal framing the skylight */}
      {[
        { pos: [0, -0.17, -d / 2 + 0.11] as [number, number, number], size: [w + 0.02, 0.028, 0.03] as [number, number, number] },
        { pos: [0, -0.17, d / 2 - 0.11] as [number, number, number], size: [w + 0.02, 0.028, 0.03] as [number, number, number] },
        { pos: [-w / 2 + 0.11, -0.17, 0] as [number, number, number], size: [0.03, 0.028, d + 0.02] as [number, number, number] },
        { pos: [w / 2 - 0.11, -0.17, 0] as [number, number, number], size: [0.03, 0.028, d + 0.02] as [number, number, number] },
      ].map((trim, i) => (
        <mesh key={`c-${i}`} position={trim.pos}>
          <boxGeometry args={trim.size} />
          <meshStandardMaterial
            map={champagnePbr.map}
            normalMap={champagnePbr.normalMap}
            roughnessMap={champagnePbr.roughnessMap}
            metalness={0.92}
            roughness={0.34}
          />
        </mesh>
      ))}
      {/* Ultra-slim matte-black anodized steel skylight mullions */}
      {Array.from({ length: cols - 1 }).map((_, i) => {
        const mx = -w / 2 + ((i + 1) * w) / cols;
        return (
          <mesh key={`cx-${i}`} position={[mx, 0.08, 0]}>
            <boxGeometry args={[0.075, 0.22, d]} />
            <meshStandardMaterial color="#1A1918" roughness={0.38} metalness={0.78} />
          </mesh>
        );
      })}
      {Array.from({ length: rows - 1 }).map((_, i) => {
        const mz = -d / 2 + ((i + 1) * d) / rows;
        return (
          <mesh key={`rz-${i}`} position={[0, 0.08, mz]}>
            <boxGeometry args={[w, 0.22, 0.075]} />
            <meshStandardMaterial color="#1A1918" roughness={0.38} metalness={0.78} />
          </mesh>
        );
      })}
    </group>
  );
}

/**
 * Large architectural floor-to-ceiling reflective glass panels framed in slim matte-black steel
 * & champagne glazing channels (mounted flush along the upper atrium galleries & portal flanks).
 */
function ArchitecturalGlassPanel({
  pos,
  rotY,
  width,
  height,
  isSoftwareGl,
  champagnePbr,
}: {
  pos: [number, number, number];
  rotY: number;
  width: number;
  height: number;
  isSoftwareGl: boolean;
  champagnePbr: PBRTextureSet;
}) {
  const frameT = 0.06;
  return (
    <group position={pos} rotation={[0, rotY, 0]}>
      {/* Dark recessed backing niche seen softly behind glass */}
      <mesh position={[0, 0, -0.05]}>
        <planeGeometry args={[width - frameT, height - frameT]} />
        <meshStandardMaterial color="#11151E" emissive="#182132" emissiveIntensity={0.35} roughness={0.4} />
      </mesh>
      {/* Reflective laminated smoked architectural glass */}
      <mesh position={[0, 0, 0.02]}>
        <planeGeometry args={[width - frameT, height - frameT]} />
        <meshPhysicalMaterial
          color="#96A8BA"
          transparent
          opacity={isSoftwareGl ? 0.22 : 0.26}
          roughness={0.04}
          metalness={0.18}
          clearcoat={1.0}
          clearcoatRoughness={0.03}
          envMapIntensity={1.55}
          depthWrite={false}
        />
      </mesh>
      {/* Subtle vertical matte-black anodized mullion frame */}
      <mesh position={[0, height / 2 - frameT / 2, 0.02]}>
        <boxGeometry args={[width, frameT, 0.09]} />
        <meshStandardMaterial color="#1C1B19" roughness={0.38} metalness={0.82} />
      </mesh>
      <mesh position={[0, -height / 2 + frameT / 2, 0.02]}>
        <boxGeometry args={[width, frameT, 0.09]} />
        <meshStandardMaterial color="#1C1B19" roughness={0.38} metalness={0.82} />
      </mesh>
      <mesh position={[-width / 2 + frameT / 2, 0, 0.02]}>
        <boxGeometry args={[frameT, height, 0.09]} />
        <meshStandardMaterial color="#1C1B19" roughness={0.38} metalness={0.82} />
      </mesh>
      <mesh position={[width / 2 - frameT / 2, 0, 0.02]}>
        <boxGeometry args={[frameT, height, 0.09]} />
        <meshStandardMaterial color="#1C1B19" roughness={0.38} metalness={0.82} />
      </mesh>
      {/* Delicate champagne center glazing divider */}
      <mesh position={[0, 0, 0.03]}>
        <boxGeometry args={[0.026, height - frameT * 2, 0.05]} />
        <meshStandardMaterial
          map={champagnePbr.map}
          roughnessMap={champagnePbr.roughnessMap}
          metalness={0.94}
          roughness={0.32}
        />
      </mesh>
    </group>
  );
}

/**
 * Sleek contemporary architectural door frame / portal casing with matte-black shadow reveal
 * and brushed champagne inner edge trim connecting every room & corridor seamlessly.
 */
function PortalDoorFrame({
  pos,
  rotY,
  width,
  height,
  depth = 0.52,
  champagnePbr,
}: {
  pos: [number, number, number];
  rotY: number;
  width: number;
  height: number;
  depth?: number;
  champagnePbr: PBRTextureSet;
}) {
  const jambW = 0.14;
  return (
    <group position={pos} rotation={[0, rotY, 0]}>
      {/* Dark bronze-walnut recessed portal reveal */}
      <mesh position={[-width / 2 + jambW / 2, height / 2, 0]} castShadow receiveShadow>
        <boxGeometry args={[jambW, height, depth]} />
        <meshStandardMaterial color="#2A241E" roughness={0.76} />
      </mesh>
      <mesh position={[width / 2 - jambW / 2, height / 2, 0]} castShadow receiveShadow>
        <boxGeometry args={[jambW, height, depth]} />
        <meshStandardMaterial color="#2A241E" roughness={0.76} />
      </mesh>
      <mesh position={[0, height - jambW / 2, 0]} castShadow receiveShadow>
        <boxGeometry args={[width, jambW, depth]} />
        <meshStandardMaterial color="#2A241E" roughness={0.76} />
      </mesh>
      {/* Matte black slim architectural outer shadow-line architrave on both faces */}
      {[-depth / 2 - 0.006, depth / 2 + 0.006].map((fz, i) => (
        <group key={i} position={[0, 0, fz]}>
          <mesh position={[-width / 2 + jambW * 0.25, height / 2, 0]}>
            <boxGeometry args={[0.042, height, 0.018]} />
            <meshStandardMaterial color="#1C1B19" roughness={0.42} metalness={0.72} />
          </mesh>
          <mesh position={[width / 2 - jambW * 0.25, height / 2, 0]}>
            <boxGeometry args={[0.042, height, 0.018]} />
            <meshStandardMaterial color="#1C1B19" roughness={0.42} metalness={0.72} />
          </mesh>
          <mesh position={[0, height - jambW * 0.25, 0]}>
            <boxGeometry args={[width, 0.042, 0.018]} />
            <meshStandardMaterial color="#1C1B19" roughness={0.42} metalness={0.72} />
          </mesh>
          {/* Razor-thin champagne inlay bead framing portal opening */}
          <mesh position={[-width / 2 + jambW, height / 2, 0]}>
            <boxGeometry args={[0.02, height - jambW, 0.016]} />
            <meshStandardMaterial
              map={champagnePbr.map}
              roughnessMap={champagnePbr.roughnessMap}
              metalness={0.94}
              roughness={0.3}
            />
          </mesh>
          <mesh position={[width / 2 - jambW, height / 2, 0]}>
            <boxGeometry args={[0.02, height - jambW, 0.016]} />
            <meshStandardMaterial
              map={champagnePbr.map}
              roughnessMap={champagnePbr.roughnessMap}
              metalness={0.94}
              roughness={0.3}
            />
          </mesh>
          <mesh position={[0, height - jambW, 0]}>
            <boxGeometry args={[width - jambW * 1.85, 0.02, 0.016]} />
            <meshStandardMaterial
              map={champagnePbr.map}
              roughnessMap={champagnePbr.roughnessMap}
              metalness={0.94}
              roughness={0.3}
            />
          </mesh>
        </group>
      ))}
    </group>
  );
}

/**
 * Architectural smoked-walnut fluted acoustic panels flanking the South grand entrance portal
 * (kept strictly outside x[-2.5, 2.5] so the doorway and entering camera sightline stay fully clear).
 */
function FlutedFeatureWall() {
  const slatsPerSide = 10;
  const panelWidth = 2.4;
  const panelCentersX = [-4.05, 4.05];
  const meshRef = useRef<THREE.InstancedMesh>(null);

  useEffect(() => {
    const inst = meshRef.current;
    if (!inst) return;
    const dummy = new THREE.Object3D();
    let idx = 0;
    for (const cx of panelCentersX) {
      for (let i = 0; i < slatsPerSide; i++) {
        const x = cx - panelWidth / 2 + (i / (slatsPerSide - 1)) * panelWidth;
        dummy.position.set(x, 3.25, 8.71);
        dummy.rotation.set(0, 0, 0);
        dummy.updateMatrix();
        inst.setMatrixAt(idx++, dummy.matrix);
      }
    }
    inst.instanceMatrix.needsUpdate = true;
    inst.computeBoundingSphere();
  }, []);

  return (
    <group>
      {/* Dark acoustic felt backing behind each flanking walnut-slat panel, facing inward (-Z) */}
      {panelCentersX.map((cx) => (
        <mesh key={cx} position={[cx, 3.25, 8.75]} rotation={[0, Math.PI, 0]}>
          <planeGeometry args={[panelWidth + 0.24, 6.2]} />
          <meshStandardMaterial color="#100E0C" roughness={0.96} />
        </mesh>
      ))}
      <instancedMesh
        ref={meshRef}
        args={[undefined, undefined, slatsPerSide * panelCentersX.length]}
        castShadow
        receiveShadow
      >
        <boxGeometry args={[0.105, 6.2, 0.07]} />
        <meshStandardMaterial color="#2C251F" roughness={0.78} metalness={0.04} />
      </instancedMesh>
    </group>
  );
}

/**
 * Minimalist contemporary luxury reception desk: honed Calacatta marble monolithic slab,
 * vertical champagne trim flutes, recessed matte-black floating plinth, linen books & lamp.
 */
function ReceptionDesk({
  shadowTex,
  marblePbr,
  champagnePbr,
  oakPbr,
  showSpotlights,
}: {
  shadowTex: THREE.CanvasTexture;
  marblePbr: PBRTextureSet;
  champagnePbr: PBRTextureSet;
  oakPbr: PBRTextureSet;
  showSpotlights: boolean;
}) {
  const fluteRef = useRef<THREE.InstancedMesh>(null);
  const count = 28;

  useEffect(() => {
    const inst = fluteRef.current;
    if (!inst) return;
    const dummy = new THREE.Object3D();
    for (let i = 0; i < count; i++) {
      const x = -1.96 + (i / (count - 1)) * 3.92;
      dummy.position.set(x, 0.56, -0.54);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
    }
    inst.instanceMatrix.needsUpdate = true;
    inst.computeBoundingSphere();
  }, []);

  const branchGeo = useMemo(() => {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0.03, 0.25, 0.02),
      new THREE.Vector3(-0.04, 0.5, -0.02),
      new THREE.Vector3(0.05, 0.72, 0.03),
    ]);
    return new THREE.TubeGeometry(curve, 16, 0.008, 6, false);
  }, []);
  useEffect(() => () => branchGeo.dispose(), [branchGeo]);

  return (
    <group position={[0, 0, 2.5]}>
      {/* Ground contact shadow */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.012, 0]}>
        <planeGeometry args={[5.8, 2.6]} />
        <meshBasicMaterial map={shadowTex} transparent opacity={0.62} depthWrite={false} />
      </mesh>
      {/* Recessed matte-black floating plinth base */}
      <mesh position={[0, 0.055, 0]} castShadow receiveShadow>
        <boxGeometry args={[4.1, 0.11, 0.94]} />
        <meshStandardMaterial color="#1C1B19" roughness={0.44} metalness={0.72} />
      </mesh>
      {/* Delicate warm under-desk LED reveal (permanently mounted) */}
      <mesh position={[0, 0.105, -0.5]}>
        <boxGeometry args={[4.02, 0.018, 0.025]} />
        <meshStandardMaterial
          color={showSpotlights ? '#FFF5E2' : '#2A2723'}
          emissive={showSpotlights ? '#FFDBA2' : '#000000'}
          emissiveIntensity={showSpotlights ? 1.65 : 0}
          toneMapped={false}
        />
      </mesh>
      {/* Monolithic honed Calacatta marble desk body */}
      <mesh position={[0, 0.56, 0]} castShadow receiveShadow>
        <boxGeometry args={[4.28, 0.9, 1.04]} />
        <meshPhysicalMaterial
          map={marblePbr.map}
          normalMap={marblePbr.normalMap}
          normalScale={NS_MARBLE_DESK}
          roughnessMap={marblePbr.roughnessMap}
          roughness={0.28}
          metalness={0.06}
          clearcoat={0.72}
          clearcoatRoughness={0.18}
        />
      </mesh>
      {/* Slim vertical brushed-champagne front accent flutes */}
      <instancedMesh ref={fluteRef} args={[undefined, undefined, count]}>
        <boxGeometry args={[0.016, 0.84, 0.024]} />
        <meshStandardMaterial
          map={champagnePbr.map}
          roughnessMap={champagnePbr.roughnessMap}
          metalness={0.94}
          roughness={0.32}
        />
      </instancedMesh>
      {/* Cantilevered honed Nero dark marble slab countertop */}
      <mesh position={[0, 1.045, 0.02]} castShadow receiveShadow>
        <boxGeometry args={[4.52, 0.08, 1.18]} />
        <meshPhysicalMaterial
          color="#231E1A"
          roughness={0.22}
          metalness={0.08}
          clearcoat={0.85}
          clearcoatRoughness={0.14}
        />
      </mesh>
      {/* Brass reveal strip beneath slab top */}
      <mesh position={[0, 0.99, -0.535]}>
        <boxGeometry args={[4.3, 0.02, 0.02]} />
        <meshStandardMaterial
          map={champagnePbr.map}
          roughnessMap={champagnePbr.roughnessMap}
          metalness={0.94}
          roughness={0.3}
        />
      </mesh>

      {/* Stacked linen exhibition monographs */}
      <group position={[-1.4, 1.088, 0.04]} rotation={[0, 0.14, 0]}>
        <mesh position={[0, 0.025, 0]} castShadow receiveShadow>
          <boxGeometry args={[0.42, 0.045, 0.31]} />
          <meshStandardMaterial color="#E6DFD3" roughness={0.92} />
        </mesh>
        <mesh position={[0.02, 0.068, -0.01]} rotation={[0, -0.09, 0]} castShadow>
          <boxGeometry args={[0.37, 0.04, 0.27]} />
          <meshStandardMaterial color="#232220" roughness={0.82} />
        </mesh>
        <mesh position={[0.02, 0.089, -0.01]} rotation={[0, -0.09, 0]}>
          <boxGeometry args={[0.24, 0.004, 0.04]} />
          <meshStandardMaterial color="#C89E5E" roughness={0.3} metalness={0.9} />
        </mesh>
      </group>

      {/* Matte stoneware dark ceramic sculptural vessel with branch */}
      <group position={[-0.72, 1.088, -0.14]}>
        <mesh position={[0, 0.16, 0]} castShadow receiveShadow>
          <cylinderGeometry args={[0.058, 0.11, 0.32, 20]} />
          <meshStandardMaterial color="#2E2924" roughness={0.88} metalness={0.04} />
        </mesh>
        <mesh position={[0, 0.32, 0]}>
          <torusGeometry args={[0.058, 0.01, 10, 20]} />
          <meshStandardMaterial color="#3A342E" roughness={0.84} />
        </mesh>
        <mesh geometry={branchGeo} position={[0, 0.24, 0]}>
          <meshStandardMaterial color="#6D543C" roughness={0.82} />
        </mesh>
      </group>

      {/* Open museum guest registry in pale oak tray */}
      <group position={[0.1, 1.09, 0.08]} rotation={[0, -0.06, 0]}>
        <mesh position={[0, 0.01, 0]} castShadow>
          <boxGeometry args={[0.52, 0.02, 0.34]} />
          <meshStandardMaterial
            map={oakPbr.map}
            normalMap={oakPbr.normalMap}
            roughnessMap={oakPbr.roughnessMap}
            roughness={0.62}
          />
        </mesh>
        <mesh position={[-0.125, 0.023, 0]}>
          <boxGeometry args={[0.23, 0.006, 0.3]} />
          <meshStandardMaterial color="#FAF8F4" roughness={0.94} />
        </mesh>
        <mesh position={[0.125, 0.023, 0]}>
          <boxGeometry args={[0.23, 0.006, 0.3]} />
          <meshStandardMaterial color="#FAF8F4" roughness={0.94} />
        </mesh>
        <mesh position={[0.32, 0.024, 0.06]} rotation={[0, 0.45, Math.PI / 2]}>
          <cylinderGeometry args={[0.006, 0.006, 0.16, 10]} />
          <meshStandardMaterial color="#D4BC94" roughness={0.24} metalness={0.94} />
        </mesh>
      </group>

      {/* Sculptural champagne mushroom desk lamp */}
      <group position={[1.48, 1.088, -0.1]}>
        <mesh position={[0, 0.025, 0]} castShadow>
          <cylinderGeometry args={[0.13, 0.155, 0.05, 24]} />
          <meshStandardMaterial
            map={champagnePbr.map}
            roughnessMap={champagnePbr.roughnessMap}
            metalness={0.94}
            roughness={0.3}
          />
        </mesh>
        <mesh position={[0, 0.23, 0]} castShadow>
          <cylinderGeometry args={[0.018, 0.024, 0.4, 16]} />
          <meshStandardMaterial
            map={champagnePbr.map}
            roughnessMap={champagnePbr.roughnessMap}
            metalness={0.94}
            roughness={0.3}
          />
        </mesh>
        <mesh position={[0, 0.42, 0]}>
          <sphereGeometry args={[0.18, 28, 16, 0, Math.PI * 2, 0, Math.PI * 0.56]} />
          <meshStandardMaterial
            map={champagnePbr.map}
            roughnessMap={champagnePbr.roughnessMap}
            metalness={0.92}
            roughness={0.28}
          />
        </mesh>
        <mesh position={[0, 0.37, 0]}>
          <sphereGeometry args={[0.085, 20, 14]} />
          <meshStandardMaterial
            color="#FFF7E6"
            emissive={showSpotlights ? '#FFE0AE' : '#2E2A24'}
            emissiveIntensity={showSpotlights ? 2.1 : 0}
            toneMapped={false}
          />
        </mesh>
      </group>
    </group>
  );
}



/**
 * Minimalist contemporary stone pedestal with recessed black shadow plinth,
 * ivory/champagne engraved title plaque & champagne-and-black architectural sculpture.
 */
function SculpturePedestal({
  x,
  z,
  title,
  subtitle,
  shadowTex,
  plasterPbr,
  champagnePbr,
}: {
  x: number;
  z: number;
  title: string;
  subtitle: string;
  shadowTex: THREE.CanvasTexture;
  plasterPbr: PBRTextureSet;
  champagnePbr: PBRTextureSet;
}) {
  const plaqueTex = useMemo(() => createSculpturePlaqueTexture(title, subtitle), [title, subtitle]);
  useEffect(() => () => plaqueTex.dispose(), [plaqueTex]);

  return (
    <group position={[x, 0, z]}>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.012, 0]}>
        <planeGeometry args={[1.9, 1.9]} />
        <meshBasicMaterial map={shadowTex} transparent opacity={0.56} depthWrite={false} />
      </mesh>
      {/* Recessed matte-black shadow base */}
      <mesh position={[0, 0.04, 0]} castShadow receiveShadow>
        <boxGeometry args={[0.92, 0.08, 0.92]} />
        <meshStandardMaterial color="#1B1A18" roughness={0.42} metalness={0.72} />
      </mesh>
      {/* Monolithic smooth warm-white architectural pedestal column */}
      <mesh position={[0, 0.59, 0]} castShadow receiveShadow>
        <boxGeometry args={[0.84, 1.02, 0.84]} />
        <meshStandardMaterial
          map={plasterPbr.map}
          normalMap={plasterPbr.normalMap}
          roughnessMap={plasterPbr.roughnessMap}
          roughness={0.86}
        />
      </mesh>
      {/* Minimalist champagne collar trim */}
      <mesh position={[0, 1.115, 0]}>
        <boxGeometry args={[0.855, 0.032, 0.855]} />
        <meshStandardMaterial
          map={champagnePbr.map}
          roughnessMap={champagnePbr.roughnessMap}
          metalness={0.94}
          roughness={0.3}
        />
      </mesh>
      {/* Engraved ivory & champagne pedestal title plaque */}
      <mesh position={[0, 0.88, 0.428]}>
        <boxGeometry args={[0.38, 0.145, 0.012]} />
        <meshStandardMaterial map={plaqueTex} roughness={0.58} metalness={0.12} />
      </mesh>
      {/* Contemporary brushed-champagne & matte-black sculpture */}
      <group position={[0, 1.58, 0]}>
        <mesh position={[0, -0.34, 0]} castShadow>
          <cylinderGeometry args={[0.032, 0.072, 0.24, 16]} />
          <meshStandardMaterial color="#1C1B19" roughness={0.36} metalness={0.84} />
        </mesh>
        <mesh rotation={[0.25, x < 0 ? 0.55 : -0.55, 0]} castShadow>
          <torusKnotGeometry args={[0.255, 0.064, 96, 18, 2, 3]} />
          <meshStandardMaterial
            map={champagnePbr.map}
            roughnessMap={champagnePbr.roughnessMap}
            color="#B88E50"
            roughness={0.2}
            metalness={0.96}
          />
        </mesh>
        <mesh rotation={[Math.PI * 0.42, 0.3, x < 0 ? 0.4 : -0.4]}>
          <torusGeometry args={[0.37, 0.013, 12, 42]} />
          <meshStandardMaterial color="#1E1D1B" roughness={0.32} metalness={0.88} />
        </mesh>
        <mesh position={[0, 0.02, 0]}>
          <sphereGeometry args={[0.09, 20, 16]} />
          <meshStandardMaterial color="#1B1A18" roughness={0.1} metalness={0.96} />
        </mesh>
      </group>
    </group>
  );
}

/**
 * Elevated Calacatta marble dais & walkable ramp with laminated glass balustrade
 * and slim champagne metal clamp posts + warm oak handrail.
 */
function NorthDaisAndRamp({
  marblePbr,
  champagnePbr,
  oakPbr,
  isSoftwareGl,
}: {
  marblePbr: PBRTextureSet;
  champagnePbr: PBRTextureSet;
  oakPbr: PBRTextureSet;
  isSoftwareGl: boolean;
}) {
  const { minX, maxX, minZ, maxZ, height, ramp } = NORTH_DAIS;
  const daisW = maxX - minX;
  const daisD = maxZ - minZ;
  const rampW = ramp.maxX - ramp.minX;
  const rampRun = ramp.startZ - ramp.endZ;
  const rampLen = Math.hypot(rampRun, height);
  const rampAngle = Math.atan2(height, rampRun);

  return (
    <group>
      {/* Main elevated Calacatta marble dais platform */}
      <mesh position={[(minX + maxX) / 2, height / 2, (minZ + maxZ) / 2]} receiveShadow castShadow>
        <boxGeometry args={[daisW, height, daisD]} />
        <meshStandardMaterial
          map={marblePbr.map}
          normalMap={marblePbr.normalMap}
          normalScale={NS_DAIS}
          roughnessMap={marblePbr.roughnessMap}
          roughness={0.26}
          metalness={0.12}
        />
      </mesh>
      {/* Crisp champagne nosing lip */}
      <mesh position={[(minX + maxX) / 2, height - 0.015, maxZ + 0.016]}>
        <boxGeometry args={[daisW + 0.03, 0.038, 0.04]} />
        <meshStandardMaterial
          map={champagnePbr.map}
          roughnessMap={champagnePbr.roughnessMap}
          metalness={0.94}
          roughness={0.3}
        />
      </mesh>
      {/* Matte-black recessed shadow riser reveal */}
      <mesh position={[(minX + maxX) / 2, 0.035, maxZ + 0.008]}>
        <boxGeometry args={[daisW, 0.07, 0.02]} />
        <meshStandardMaterial color="#1C1B19" roughness={0.52} metalness={0.68} />
      </mesh>
      {/* Walkable ramp */}
      <mesh
        position={[0, height / 2 - 0.04, (ramp.startZ + ramp.endZ) / 2]}
        rotation={[rampAngle, 0, 0]}
        receiveShadow
        castShadow
      >
        <boxGeometry args={[rampW, 0.08, rampLen + 0.08]} />
        <meshStandardMaterial
          map={marblePbr.map}
          normalMap={marblePbr.normalMap}
          roughnessMap={marblePbr.roughnessMap}
          roughness={0.28}
          metalness={0.1}
        />
      </mesh>
      {/* Glass balustrade + champagne posts + warm oak handrail */}
      {[-rampW / 2 - 0.04, rampW / 2 + 0.04].map((rx) => (
        <group key={rx}>
          {[0, 0.5, 1].map((t) => {
            const pz = THREE.MathUtils.lerp(ramp.startZ - 0.12, ramp.endZ + 0.12, t);
            const py = t * height;
            return (
              <group key={t} position={[rx, py, pz]}>
                <mesh position={[0, 0.018, 0]}>
                  <cylinderGeometry args={[0.044, 0.048, 0.036, 14]} />
                  <meshStandardMaterial color="#1C1B19" roughness={0.42} metalness={0.78} />
                </mesh>
                <mesh position={[0, 0.48, 0]} castShadow>
                  <cylinderGeometry args={[0.02, 0.02, 0.92, 12]} />
                  <meshStandardMaterial
                    map={champagnePbr.map}
                    roughnessMap={champagnePbr.roughnessMap}
                    metalness={0.94}
                    roughness={0.3}
                  />
                </mesh>
              </group>
            );
          })}
          {/* Crystal-clear laminated glass balustrade panel */}
          <mesh
            position={[rx, height / 2 + 0.48, (ramp.startZ + ramp.endZ) / 2]}
            rotation={[rampAngle, 0, 0]}
          >
            <boxGeometry args={[0.018, 0.68, rampLen - 0.25]} />
            <meshStandardMaterial
              color="#DDE7F0"
              transparent
              opacity={isSoftwareGl ? 0.22 : 0.28}
              roughness={0.05}
              metalness={0.28}
              depthWrite={false}
            />
          </mesh>
          {/* Warm champagne-oak cylindrical handrail */}
          <mesh
            position={[rx, height / 2 + 0.94, (ramp.startZ + ramp.endZ) / 2]}
            rotation={[Math.PI / 2 + rampAngle, 0, 0]}
            castShadow
          >
            <cylinderGeometry args={[0.026, 0.026, rampLen + 0.14, 14]} />
            <meshStandardMaterial
              map={oakPbr.map}
              normalMap={oakPbr.normalMap}
              roughnessMap={oakPbr.roughnessMap}
              roughness={0.5}
            />
          </mesh>
        </group>
      ))}
    </group>
  );
}

/**
 * Recessed matte-black shadow-gap skirting boards with razor-thin champagne reveal bead
 * and ultra-subtle floor/ceiling junction ambient occlusion strips along every room wall.
 */
function WallSkirtingAndAO({
  aoStrip,
  champagnePbr,
}: {
  aoStrip: THREE.CanvasTexture;
  champagnePbr: PBRTextureSet;
}) {
  const strips = useMemo(
    () => [
      // Atrium (7.8m) — south wall split around 5m grand entrance portal
      { pos: [-5.25, 0, 8.77] as [number, number, number], w: 5.5, h: 7.8, rotY: Math.PI },
      { pos: [5.25, 0, 8.77] as [number, number, number], w: 5.5, h: 7.8, rotY: Math.PI },
      { pos: [-5.3, 0, -8.77] as [number, number, number], w: 5.4, h: 7.8, rotY: 0 },
      { pos: [5.3, 0, -8.77] as [number, number, number], w: 5.4, h: 7.8, rotY: 0 },
      { pos: [-7.77, 0, -5.7] as [number, number, number], w: 6.6, h: 7.8, rotY: Math.PI / 2 },
      { pos: [-7.77, 0, 5.7] as [number, number, number], w: 6.6, h: 7.8, rotY: Math.PI / 2 },
      { pos: [7.77, 0, -5.7] as [number, number, number], w: 6.6, h: 7.8, rotY: -Math.PI / 2 },
      { pos: [7.77, 0, 5.7] as [number, number, number], w: 6.6, h: 7.8, rotY: -Math.PI / 2 },
      // Wing I (6.0m)
      { pos: [-23.77, 0, 0] as [number, number, number], w: 16, h: 6.0, rotY: Math.PI / 2 },
      { pos: [-17.5, 0, -7.77] as [number, number, number], w: 13, h: 6.0, rotY: 0 },
      { pos: [-17.5, 0, 7.77] as [number, number, number], w: 13, h: 6.0, rotY: Math.PI },
      // Wing II (7.0m)
      { pos: [0, 0, -27.77] as [number, number, number], w: 20, h: 7.0, rotY: 0 },
      { pos: [-9.77, 0, -21] as [number, number, number], w: 14, h: 7.0, rotY: Math.PI / 2 },
      { pos: [9.77, 0, -21] as [number, number, number], w: 14, h: 7.0, rotY: -Math.PI / 2 },
      // Wing III (6.0m)
      { pos: [23.77, 0, 0] as [number, number, number], w: 16, h: 6.0, rotY: -Math.PI / 2 },
      { pos: [17.5, 0, -7.77] as [number, number, number], w: 13, h: 6.0, rotY: 0 },
      { pos: [17.5, 0, 7.77] as [number, number, number], w: 13, h: 6.0, rotY: Math.PI },
    ],
    []
  );

  return (
    <group>
      {strips.map((s, i) => (
        <group key={i} position={s.pos} rotation={[0, s.rotY, 0]}>
          {/* Crisp 10cm matte-black anodized skirting board */}
          <mesh position={[0, 0.05, 0.015]}>
            <boxGeometry args={[s.w, 0.1, 0.028]} />
            <meshStandardMaterial color="#1C1B19" roughness={0.44} metalness={0.62} />
          </mesh>
          {/* Razor-thin brushed champagne shadow-reveal bead atop skirting */}
          <mesh position={[0, 0.106, 0.02]}>
            <boxGeometry args={[s.w, 0.012, 0.02]} />
            <meshStandardMaterial
              map={champagnePbr.map}
              roughnessMap={champagnePbr.roughnessMap}
              metalness={0.94}
              roughness={0.32}
            />
          </mesh>
          {/* Subtle floor junction AO gradient */}
          <mesh position={[0, 0.42, 0.012]}>
            <planeGeometry args={[s.w, 0.62]} />
            <meshBasicMaterial
              map={aoStrip}
              transparent
              opacity={0.42}
              depthWrite={false}
              polygonOffset
              polygonOffsetFactor={-1}
            />
          </mesh>
          {/* Subtle ceiling junction AO gradient */}
          <mesh position={[0, s.h - 0.42, 0.012]} rotation={[0, 0, Math.PI]}>
            <planeGeometry args={[s.w, 0.68]} />
            <meshBasicMaterial
              map={aoStrip}
              transparent
              opacity={0.36}
              depthWrite={false}
              polygonOffset
              polygonOffsetFactor={-1}
            />
          </mesh>
        </group>
      ))}
    </group>
  );
}

export const MuseumArchitecture = memo(function MuseumArchitecture({
  showSpotlights,
  museumName,
  isSoftwareGl,
  quality,
  enableReflector = true,
  onSelectSeatSpot,
}: MuseumArchitectureProps) {
  // Lock procedural PBR texture, reflector FBO sizes, and shader complexity for the session so tier switching never rebuilds shaders
  const sessionSizesRef = useRef({
    floorTexSize: quality?.floorTexSize ?? 512,
    detailTexSize: quality?.detailTexSize ?? 256,
    anisotropy: quality?.anisotropy ?? 8,
    reflectorRes: Math.max(256, quality?.reflectorRes ?? 512),
    useSimpleMaterials: Boolean(quality?.useSimpleMaterials || isSoftwareGl),
  });
  const { floorTexSize, detailTexSize, anisotropy, reflectorRes, useSimpleMaterials } =
    sessionSizesRef.current;
  const useReflector =
    !useSimpleMaterials && enableReflector && (quality ? quality.useReflector : !isSoftwareGl);

  const assets = useMemo(() => {
    const marble = createCalacattaMarblePBR(4, 4, floorTexSize, anisotropy);
    const marbleAtrium = createCalacattaMarblePBR(5, 5, floorTexSize, anisotropy);
    const limestone = createWarmLimestonePBR(4, 4, floorTexSize, anisotropy);
    const plaster = createWhitePlasterPBR(2.5, 1.5, detailTexSize, anisotropy);
    const champagne = createChampagneMetalPBR(1, 1, detailTexSize, anisotropy);
    const oak = createWarmOakPBR(1, 2, detailTexSize, anisotropy);
    const leather = createAnilineLeatherPBR(2, 2, detailTexSize, anisotropy);
    const shadow = createContactShadowMap();
    const aoStrip = createVerticalAOStrip();
    const signW = createArchSignTexture('Wing I', 'Light & Form');
    const signN = createArchSignTexture('Wing II', 'Quiet Horizons');
    const signE = createArchSignTexture('Wing III', 'Street & Memory');
    const signWelcome = createArchSignTexture('Private Museum', museumName);
    return {
      marble,
      marbleAtrium,
      limestone,
      plaster,
      champagne,
      oak,
      leather,
      shadow,
      aoStrip,
      signW,
      signN,
      signE,
      signWelcome,
    };
  }, [museumName, floorTexSize, detailTexSize, anisotropy]);

  useEffect(() => {
    return () => {
      assets.marble.dispose();
      assets.marbleAtrium.dispose();
      assets.limestone.dispose();
      assets.plaster.dispose();
      assets.champagne.dispose();
      assets.oak.dispose();
      assets.leather.dispose();
      assets.shadow.dispose();
      assets.aoStrip.dispose();
      assets.signW.dispose();
      assets.signN.dispose();
      assets.signE.dispose();
      assets.signWelcome.dispose();
    };
  }, [assets]);

  return (
    <group>
      {/* Natural Calacatta Marble & Honed Warm Beige Limestone Floors + High White Ceilings */}
      {ROOM_ZONES.map((room) => {
        const w = room.maxX - room.minX;
        const d = room.maxZ - room.minZ;
        const cx = (room.minX + room.maxX) / 2;
        const cz = (room.minZ + room.maxZ) / 2;
        const isMarble = room.floorType === 'marble';
        const pbr = isMarble ? assets.marbleAtrium : assets.limestone;

        return (
          <group key={room.id}>
            <mesh position={[cx, 0, cz]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
              <planeGeometry args={[w, d]} />
              {isMarble && useReflector ? (
                <MeshReflectorMaterial
                  blur={[260, 100]}
                  resolution={reflectorRes}
                  mixBlur={0.92}
                  mixStrength={0.58}
                  mirror={0.38}
                  depthScale={0.4}
                  minDepthThreshold={0.45}
                  maxDepthThreshold={1.4}
                  color="#C8C2B8"
                  map={pbr.map}
                  normalMap={pbr.normalMap}
                  normalScale={NS_MARBLE_REFLECTOR}
                  roughnessMap={pbr.roughnessMap}
                  roughness={0.82}
                  metalness={0.18}
                />
              ) : useSimpleMaterials ? (
                <meshStandardMaterial
                  map={pbr.map}
                  normalMap={pbr.normalMap}
                  normalScale={isMarble ? NS_MARBLE_PHYS : NS_LIMESTONE}
                  roughnessMap={pbr.roughnessMap}
                  roughness={isMarble ? 0.62 : 0.78}
                  metalness={isMarble ? 0.14 : 0.05}
                />
              ) : (
                <meshPhysicalMaterial
                  map={pbr.map}
                  normalMap={pbr.normalMap}
                  normalScale={isMarble ? NS_MARBLE_PHYS : NS_LIMESTONE}
                  roughnessMap={pbr.roughnessMap}
                  roughness={isMarble ? 0.68 : 0.78}
                  metalness={isMarble ? 0.14 : 0.05}
                  clearcoat={isMarble ? 0.36 : 0.24}
                  clearcoatRoughness={isMarble ? 0.3 : 0.4}
                />
              )}
            </mesh>

            {/* Acoustic Matte Dark Architectural Ceiling */}
            <mesh position={[cx, room.ceilingH, cz]} rotation={[Math.PI / 2, 0, 0]}>
              <planeGeometry args={[w, d]} />
              <meshStandardMaterial color="#181614" roughness={0.94} metalness={0.02} />
            </mesh>

            {/* Perimeter Shadow-Gap Joint, Cove Light & Architectural Panel Seams */}
            <CeilingJoints
              cx={cx}
              cz={cz}
              w={w}
              d={d}
              y={room.ceilingH}
              showSpotlights={showSpotlights}
              baysX={room.id === 'atrium' ? 4 : 3}
            />
          </group>
        );
      })}

      {/* Monumental Recessed Skylight Pavilions */}
      <ArchitecturalSkylight
        x={0}
        y={7.79}
        z={0}
        w={8.8}
        d={9.6}
        cols={3}
        rows={3}
        champagnePbr={assets.champagne}
        isSoftwareGl={isSoftwareGl}
      />
      <ArchitecturalSkylight
        x={0}
        y={6.99}
        z={-21}
        w={10.8}
        d={7.6}
        cols={4}
        rows={2}
        champagnePbr={assets.champagne}
        isSoftwareGl={isSoftwareGl}
      />

      {/* Carefully Designed Connecting Corridors */}
      {CORRIDOR_ZONES.map((cor, i) => {
        const w = cor.maxX - cor.minX;
        const d = cor.maxZ - cor.minZ;
        const cx = (cor.minX + cor.maxX) / 2;
        const cz = (cor.minZ + cor.maxZ) / 2;
        return (
          <group key={i}>
            <mesh position={[cx, 0.004, cz]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
              <planeGeometry args={[w, d]} />
              <meshPhysicalMaterial
                map={assets.marble.map}
                normalMap={assets.marble.normalMap}
                normalScale={NS_CORRIDOR}
                roughnessMap={assets.marble.roughnessMap}
                roughness={0.44}
                metalness={0.08}
                clearcoat={0.45}
                clearcoatRoughness={0.26}
              />
            </mesh>
            <mesh position={[cx, cor.ceilingH, cz]} rotation={[Math.PI / 2, 0, 0]}>
              <planeGeometry args={[w, d]} />
              <meshStandardMaterial color="#181513" roughness={0.94} />
            </mesh>
            {/* Slim recessed linear ceiling light in each connecting corridor (permanently mounted) */}
            <mesh position={[cx, cor.ceilingH - 0.015, cz]}>
              <boxGeometry args={[i === 2 ? 0.05 : w * 0.65, 0.018, i === 2 ? d * 0.65 : 0.05]} />
              <meshStandardMaterial
                color={showSpotlights ? '#FFF9EE' : '#2A2723'}
                emissive={showSpotlights ? '#FFE1B0' : '#000000'}
                emissiveIntensity={showSpotlights ? 1.65 : 0}
                toneMapped={false}
              />
            </mesh>
          </group>
        );
      })}

      {/* Flush Brushed-Champagne Threshold Divider Strips marking room transitions */}
      {[
        { pos: [-8, 0.01, 0] as [number, number, number], size: [0.08, 0.008, 4.8] as [number, number, number] },
        { pos: [8, 0.01, 0] as [number, number, number], size: [0.08, 0.008, 4.8] as [number, number, number] },
        { pos: [0, 0.01, -9] as [number, number, number], size: [5.2, 0.008, 0.08] as [number, number, number] },
        { pos: [0, 0.01, -14] as [number, number, number], size: [5.2, 0.008, 0.08] as [number, number, number] },
      ].map((strip, idx) => (
        <mesh key={idx} position={strip.pos}>
          <boxGeometry args={strip.size} />
          <meshStandardMaterial
            map={assets.champagne.map}
            roughnessMap={assets.champagne.roughnessMap}
            metalness={0.94}
            roughness={0.3}
          />
        </mesh>
      ))}

      {/* Smooth White Plaster Architectural Walls (matched 1:1 with collision solver) */}
      {WALL_SEGMENTS.map((wall) => (
        <mesh
          key={wall.id}
          position={[wall.x, (wall.baseY ?? 0) + wall.h / 2, wall.z]}
          castShadow
          receiveShadow
        >
          <boxGeometry args={[wall.w, wall.h, wall.d]} />
          <meshStandardMaterial
            map={assets.plaster.map}
            normalMap={assets.plaster.normalMap}
            normalScale={NS_PLASTER}
            roughnessMap={assets.plaster.roughnessMap}
            roughness={0.92}
            metalness={0.01}
          />
        </mesh>
      ))}

      {/* Matte-Black Skirting, Champagne Reveals & Subtle Corner AO */}
      <WallSkirtingAndAO aoStrip={assets.aoStrip} champagnePbr={assets.champagne} />

      {/* Consistent Slim Matte-Black & Champagne Architectural Door Frames */}
      <PortalDoorFrame pos={[-8, 0, 0]} rotY={Math.PI / 2} width={4.8} height={4.6} champagnePbr={assets.champagne} />
      <PortalDoorFrame pos={[-11, 0, 0]} rotY={Math.PI / 2} width={4.8} height={4.6} champagnePbr={assets.champagne} />
      <PortalDoorFrame pos={[8, 0, 0]} rotY={Math.PI / 2} width={4.8} height={4.6} champagnePbr={assets.champagne} />
      <PortalDoorFrame pos={[11, 0, 0]} rotY={Math.PI / 2} width={4.8} height={4.6} champagnePbr={assets.champagne} />
      <PortalDoorFrame pos={[0, 0, -9]} rotY={0} width={5.2} height={5.0} champagnePbr={assets.champagne} />
      <PortalDoorFrame pos={[0, 0, -14]} rotY={0} width={5.2} height={5.0} champagnePbr={assets.champagne} />
      <PortalDoorFrame pos={[0, 0, 9]} rotY={0} width={5.0} height={4.8} champagnePbr={assets.champagne} />

      {/* Large Reflective Architectural Glass Panels (Atrium upper gallery windows & east/west flanks) */}
      <ArchitecturalGlassPanel
        pos={[-5.3, 5.75, -8.74]}
        rotY={0}
        width={4.2}
        height={2.6}
        isSoftwareGl={isSoftwareGl}
        champagnePbr={assets.champagne}
      />
      <ArchitecturalGlassPanel
        pos={[5.3, 5.75, -8.74]}
        rotY={0}
        width={4.2}
        height={2.6}
        isSoftwareGl={isSoftwareGl}
        champagnePbr={assets.champagne}
      />
      <ArchitecturalGlassPanel
        pos={[-7.74, 3.3, -5.6]}
        rotY={Math.PI / 2}
        width={4.4}
        height={5.4}
        isSoftwareGl={isSoftwareGl}
        champagnePbr={assets.champagne}
      />
      <ArchitecturalGlassPanel
        pos={[7.74, 3.3, -5.6]}
        rotY={-Math.PI / 2}
        width={4.4}
        height={5.4}
        isSoftwareGl={isSoftwareGl}
        champagnePbr={assets.champagne}
      />

      {/* Warm-Beige Fluted Acoustic Feature Wall behind Reception */}
      <FlutedFeatureWall />

      {/* Minimalist Monolithic Atrium Columns (7.8m soaring white plaster + champagne collars + black reveal) */}
      {COLUMN_POSITIONS.map(([cx, cz], idx) => (
        <group key={idx} position={[cx, 0, cz]}>
          <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.012, 0]}>
            <planeGeometry args={[1.6, 1.6]} />
            <meshBasicMaterial map={assets.shadow} transparent opacity={0.48} depthWrite={false} />
          </mesh>
          {/* Recessed matte-black architectural shadow-gap base */}
          <mesh position={[0, 0.055, 0]} castShadow receiveShadow>
            <cylinderGeometry args={[0.375, 0.375, 0.11, 28]} />
            <meshStandardMaterial color="#1C1B19" roughness={0.42} metalness={0.72} />
          </mesh>
          {/* Brushed champagne bottom collar ring */}
          <mesh position={[0, 0.125, 0]} rotation={[Math.PI / 2, 0, 0]}>
            <torusGeometry args={[0.395, 0.016, 12, 32]} />
            <meshStandardMaterial
              map={assets.champagne.map}
              roughnessMap={assets.champagne.roughnessMap}
              metalness={0.94}
              roughness={0.3}
            />
          </mesh>
          {/* Minimalist full-height smooth warm-white cylindrical column shaft */}
          <mesh position={[0, 3.9, 0]} castShadow receiveShadow>
            <cylinderGeometry args={[0.39, 0.39, 7.56, 36]} />
            <meshStandardMaterial
              map={assets.plaster.map}
              normalMap={assets.plaster.normalMap}
              normalScale={NS_COLUMN}
              roughnessMap={assets.plaster.roughnessMap}
              roughness={0.86}
            />
          </mesh>
          {/* Brushed champagne top reveal ring */}
          <mesh position={[0, 7.675, 0]} rotation={[Math.PI / 2, 0, 0]}>
            <torusGeometry args={[0.395, 0.016, 12, 32]} />
            <meshStandardMaterial
              map={assets.champagne.map}
              roughnessMap={assets.champagne.roughnessMap}
              metalness={0.94}
              roughness={0.3}
            />
          </mesh>
          {/* Recessed ceiling shadow joint collar */}
          <mesh position={[0, 7.74, 0]}>
            <cylinderGeometry args={[0.375, 0.375, 0.1, 28]} />
            <meshStandardMaterial color="#1C1B19" roughness={0.5} metalness={0.68} />
          </mesh>
        </group>
      ))}

      {/* Ivory & Champagne Floating Doorway Header Signage Plaques */}
      {[
        { pos: [-7.73, 5.18, 0] as [number, number, number], rotY: Math.PI / 2, size: [2.95, 0.69] as [number, number], tex: assets.signW },
        { pos: [0, 5.65, -8.73] as [number, number, number], rotY: 0, size: [3.15, 0.74] as [number, number], tex: assets.signN },
        { pos: [7.73, 5.18, 0] as [number, number, number], rotY: -Math.PI / 2, size: [2.95, 0.69] as [number, number], tex: assets.signE },
        { pos: [0, 5.95, 8.63] as [number, number, number], rotY: Math.PI, size: [4.3, 1.0] as [number, number], tex: assets.signWelcome },
      ].map((sign, idx) => (
        <group key={idx} position={sign.pos} rotation={[0, sign.rotY, 0]}>
          {/* Slim matte-black mounting backer creating crisp shadow float */}
          <mesh position={[0, 0, -0.022]}>
            <boxGeometry args={[sign.size[0] + 0.04, sign.size[1] + 0.04, 0.018]} />
            <meshStandardMaterial color="#1C1B19" roughness={0.45} metalness={0.65} />
          </mesh>
          <mesh>
            <boxGeometry args={[sign.size[0], sign.size[1], 0.032]} />
            <meshStandardMaterial map={sign.tex} roughness={0.52} metalness={0.08} />
          </mesh>
        </group>
      ))}

      {/* Reception Desk */}
      <ReceptionDesk
        shadowTex={assets.shadow}
        marblePbr={assets.marble}
        champagnePbr={assets.champagne}
        oakPbr={assets.oak}
        showSpotlights={showSpotlights}
      />

      {/* Hand-Tufted Italian Aniline Leather & Marble Viewing Banquettes (clickable to sit) */}
      {BENCH_PLACEMENTS.map((b, i) => (
        <ViewingBench
          key={i}
          benchIndex={i}
          x={b.x}
          z={b.z}
          rotY={b.rotY}
          shadowTex={assets.shadow}
          marblePbr={assets.marble}
          oakPbr={assets.oak}
          leatherPbr={assets.leather}
          champagnePbr={assets.champagne}
          onSelectSeat={onSelectSeatSpot}
        />
      ))}

      {/* Sculptural Reception Swivel Chair & Atrium Lounge Chairs (clickable to sit) */}
      {LOUNGE_CHAIR_PLACEMENTS.map((chair) => (
        <GalleryChair
          key={chair.id}
          id={chair.id}
          x={chair.x}
          z={chair.z}
          rotY={chair.rotY}
          seatHeight={chair.seatHeight}
          shadowTex={assets.shadow}
          oakPbr={assets.oak}
          leatherPbr={assets.leather}
          champagnePbr={assets.champagne}
          onSelectSeat={onSelectSeatSpot}
        />
      ))}

      {/* Contemporary Champagne & Black Sculptures flanking North Corridor */}
      {SCULPTURE_POSITIONS.map(([sx, sz], i) => (
        <SculpturePedestal
          key={i}
          x={sx}
          z={sz}
          title={i === 0 ? 'Continuum IV' : 'Quiet Orbit'}
          subtitle={i === 0 ? 'Brushed Champagne · 2024' : 'Anodized Bronze · 2025'}
          shadowTex={assets.shadow}
          plasterPbr={assets.plaster}
          champagnePbr={assets.champagne}
        />
      ))}

      {/* Elevated Calacatta Marble Dais & Glass Balustrade Ramp */}
      <NorthDaisAndRamp
        marblePbr={assets.marble}
        champagnePbr={assets.champagne}
        oakPbr={assets.oak}
        isSoftwareGl={isSoftwareGl}
      />

      {/* Instanced Recessed Ceiling Lights */}
      <RecessedCeilingLights showSpotlights={showSpotlights} />

      {/* Warm Balanced Physical Inverse-Square Gallery Lights (permanently mounted — intensity toggles in place to avoid shader recompilation) */}
      <pointLight
        position={[0, 6.9, 0.5]}
        intensity={showSpotlights ? 52 : 0}
        distance={30}
        decay={2}
        color="#FFF0D8"
      />
      <spotLight
        position={[0, 7.1, 1.2]}
        intensity={showSpotlights ? 34 : 0}
        distance={18}
        angle={0.65}
        penumbra={0.92}
        decay={2}
        color="#FFF2DC"
      />
      <pointLight
        position={[-17.5, 5.2, 0]}
        intensity={showSpotlights ? 54 : 0}
        distance={30}
        decay={2}
        color="#FFF1DA"
      />
      <pointLight
        position={[0, 6.2, -21.2]}
        intensity={showSpotlights ? 62 : 0}
        distance={32}
        decay={2}
        color="#FFF2DE"
      />
      <pointLight
        position={[17.5, 5.2, 0]}
        intensity={showSpotlights ? 54 : 0}
        distance={30}
        decay={2}
        color="#FFF1DA"
      />
    </group>
  );
});
