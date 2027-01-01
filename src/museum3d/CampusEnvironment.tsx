import { memo, useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import {
  CAR_WHEEL_FRONT_Z,
  CAR_WHEEL_RADIUS,
  CAR_WHEEL_REAR_Z,
  CAR_WHEEL_TRACK_HALF,
  DetailedWheel,
  LuxuryCarBody,
  useSharedCarAssets,
} from './LuxuryCarModel';
import {
  AVENUE_CURVE,
  BOLLARD_PLACEMENTS,
  CROSSWALKS,
  DRAIN_GRATES,
  GATE_Z,
  PARKING_STALLS,
  RETURN_LOOP_CURVE,
  ROAD_PATCHES,
  ROAD_STUDS,
  ROAD_WIDTH,
  SCANNER_POS,
  SCULPTURE_RING_CENTER,
  SIDEWALK_WIDTH,
  SPEED_BREAKERS,
  STREETLIGHT_PLACEMENTS,
  TICKET_COUNTER_POS,
  TRAFFIC_SIGNS,
} from './campusLayout';
import { CampusTrees } from './CampusTrees';
import { CampusWater } from './CampusWater';
import { CampusGardens } from './CampusGardens';
import { ParkFerrisWheel } from './ParkFerrisWheel';
import { CampusWildlife } from './CampusWildlife';
import { FestivalVenue } from './FestivalVenue';
import { ResolvedGraphicsTier } from './graphicsQuality';
import { SeatSpot } from './floorplan';
import {
  createCampusSignTexture,
  createDrainGrateTexture,
  createParkGrassTexture,
  createParkingAsphaltPBR,
  createPlazaStonePBR,
  createRoadAsphaltPBR,
  createRoadSignTexture,
  createTrafficSignTexture,
  createTwilightSkyTexture,
} from './campusTextures';
import { createContactShadowMap } from './textures';
import { ScanOutcome } from '../types/campus';

interface CampusEnvironmentProps {
  museumName: string;
  gateOpen: boolean;
  ticketOwned: boolean;
  lastScanOutcome: ScanOutcome;
  currentTrackId: string;
  isPlayingDJ: boolean;
  controllerName: string | null;
  anisotropy?: number;
  qualityTier?: ResolvedGraphicsTier;
  treeLodSplitDist?: number;
  useSimpleWater?: boolean;
  showWater?: boolean;
  showTrees?: boolean;
  showGardens?: boolean;
  showBackgroundSystems?: boolean;
  waterEnvReady?: boolean;
  onWaterReady?: () => void;
  onWaterReflectionReady?: () => void;
  onTreesProgress?: (ratio: number) => void;
  onTreesReady?: () => void;
  onGardensProgress?: (ratio: number) => void;
  onGardensReady?: () => void;
  listenerPosRef?: React.MutableRefObject<{ x: number; z: number; yaw: number }>;
  onClickTicketCounter: () => void;
  onClickScanner: () => void;
  onSelectSeatSpot?: (seat: SeatSpot) => void;
  onInteractBooth: () => void;
}

const ROAD_NORMAL_SCALE = new THREE.Vector2(0.45, 0.45);
const RETURN_ROAD_NORMAL_SCALE = new THREE.Vector2(0.42, 0.42);
const APRON_NORMAL_SCALE = new THREE.Vector2(0.35, 0.35);

const TICKET_REAR_SLAT_XS = [
  -2.4, -2.1, -1.8, -1.5, -1.2, -0.9, -0.6, -0.3, 0, 0.3, 0.6, 0.9, 1.2, 1.5, 1.8, 2.1, 2.4,
];

function InstancedBoxes({
  positions,
  rotYs,
  size,
  color,
  roughness,
  metalness = 0,
  emissive,
  emissiveIntensity,
  toneMapped = true,
  castShadow = false,
  receiveShadow = false,
}: {
  positions: [number, number, number][];
  rotYs?: number[];
  size: [number, number, number];
  color: string;
  roughness: number;
  metalness?: number;
  emissive?: string;
  emissiveIntensity?: number;
  toneMapped?: boolean;
  castShadow?: boolean;
  receiveShadow?: boolean;
}) {
  const meshRef = useRef<THREE.InstancedMesh>(null);
  const geo = useMemo(() => new THREE.BoxGeometry(size[0], size[1], size[2]), [size[0], size[1], size[2]]);
  const mat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color,
        roughness,
        metalness,
        ...(emissive ? { emissive, emissiveIntensity: emissiveIntensity ?? 1 } : {}),
        toneMapped,
      }),
    [color, roughness, metalness, emissive, emissiveIntensity, toneMapped]
  );

  useEffect(() => {
    const mesh = meshRef.current;
    if (!mesh) return;
    const dummy = new THREE.Object3D();
    for (let i = 0; i < positions.length; i++) {
      const p = positions[i];
      dummy.position.set(p[0], p[1], p[2]);
      dummy.rotation.set(0, rotYs ? rotYs[i] : 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [positions, rotYs]);

  useEffect(() => {
    return () => {
      geo.dispose();
      mat.dispose();
    };
  }, [geo, mat]);

  return (
    <instancedMesh
      ref={meshRef}
      args={[geo, mat, positions.length]}
      castShadow={castShadow}
      receiveShadow={receiveShadow}
      frustumCulled={true}
    />
  );
}

function InstancedRoadDecals() {
  const crosswalkRef = useRef<THREE.InstancedMesh>(null);

  const crosswalkData = useMemo(() => {
    const items: { x: number; y: number; z: number; rotY: number; sx: number; sz: number }[] = [];
    for (const cw of CROSSWALKS) {
      const step = cw.width / cw.stripeCount;
      const cosR = Math.cos(cw.rotY);
      const sinR = Math.sin(cw.rotY);
      for (let si = 0; si < cw.stripeCount; si++) {
        const localX = -cw.width * 0.5 + step * (si + 0.5);
        items.push({
          x: cw.x + localX * cosR,
          y: 0.022,
          z: cw.z - localX * sinR,
          rotY: cw.rotY,
          sx: step * 0.54,
          sz: cw.depth,
        });
      }
    }
    return items;
  }, []);

  const studBasePositions = useMemo<[number, number, number][]>(
    () => ROAD_STUDS.map((st) => [st.x, 0.022, st.z]),
    []
  );
  const studTopPositions = useMemo<[number, number, number][]>(
    () => ROAD_STUDS.map((st) => [st.x, 0.034, st.z]),
    []
  );
  const studRotYs = useMemo(() => ROAD_STUDS.map((st) => st.rotY), []);
  const wheelStopPositions = useMemo<[number, number, number][]>(
    () => PARKING_STALLS.map((st) => [st.x, 0.095, st.z + 2.05]),
    []
  );

  useEffect(() => {
    const cwMesh = crosswalkRef.current;
    if (!cwMesh) return;
    const dummy = new THREE.Object3D();
    dummy.rotation.order = 'YXZ';
    for (let i = 0; i < crosswalkData.length; i++) {
      const item = crosswalkData[i];
      dummy.position.set(item.x, item.y, item.z);
      dummy.rotation.set(-Math.PI / 2, item.rotY, 0);
      dummy.scale.set(item.sx, item.sz, 1);
      dummy.updateMatrix();
      cwMesh.setMatrixAt(i, dummy.matrix);
    }
    cwMesh.instanceMatrix.needsUpdate = true;
    cwMesh.computeBoundingSphere();
  }, [crosswalkData]);

  const cwGeo = useMemo(() => new THREE.PlaneGeometry(1, 1), []);
  const cwMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: '#DDD6C7',
        roughness: 0.78,
        polygonOffset: true,
        polygonOffsetFactor: -1,
      }),
    []
  );

  useEffect(() => {
    return () => {
      cwGeo.dispose();
      cwMat.dispose();
    };
  }, [cwGeo, cwMat]);

  return (
    <>
      <instancedMesh
        ref={crosswalkRef}
        args={[cwGeo, cwMat, crosswalkData.length]}
        receiveShadow
        frustumCulled={true}
      />
      <InstancedBoxes
        positions={studBasePositions}
        rotYs={studRotYs}
        size={[0.14, 0.022, 0.14]}
        color="#232428"
        roughness={0.5}
        metalness={0.65}
        castShadow={false}
      />
      <InstancedBoxes
        positions={studTopPositions}
        rotYs={studRotYs}
        size={[0.1, 0.01, 0.04]}
        color="#FFD599"
        roughness={0.35}
        emissive="#FFA838"
        emissiveIntensity={1.15}
        toneMapped={false}
      />
      <InstancedBoxes
        positions={wheelStopPositions}
        size={[1.65, 0.13, 0.22]}
        color="#58544E"
        roughness={0.9}
        castShadow={false}
      />
    </>
  );
}

const TICKET_FRONT_SLAT_POSITIONS: [number, number, number][] = Array.from(
  { length: 23 },
  (_, i) => [-2.64 + i * 0.24, 0.6, 0.83] as [number, number, number]
);
const TICKET_REAR_SLAT_POSITIONS: [number, number, number][] = TICKET_REAR_SLAT_XS.map(
  (sx) => [sx, 1.72, -1.03] as [number, number, number]
);

function InstancedDrainGrates({ texture }: { texture: THREE.CanvasTexture }) {
  const meshRef = useRef<THREE.InstancedMesh>(null);
  const geo = useMemo(() => new THREE.PlaneGeometry(0.62, 1.15), []);
  const mat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        map: texture,
        roughness: 0.55,
        metalness: 0.72,
        polygonOffset: true,
        polygonOffsetFactor: -2,
      }),
    [texture]
  );

  useEffect(() => {
    const mesh = meshRef.current;
    if (!mesh) return;
    const dummy = new THREE.Object3D();
    for (let i = 0; i < DRAIN_GRATES.length; i++) {
      const dg = DRAIN_GRATES[i];
      dummy.position.set(dg.x, 0.024, dg.z);
      dummy.rotation.set(-Math.PI / 2, 0, dg.rotY);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, []);

  useEffect(() => {
    return () => {
      geo.dispose();
      mat.dispose();
    };
  }, [geo, mat]);

  return (
    <instancedMesh
      ref={meshRef}
      args={[geo, mat, DRAIN_GRATES.length]}
      receiveShadow
      frustumCulled={true}
    />
  );
}

/**
 * Generates a smooth UV-mapped ribbon BufferGeometry along a 3D CatmullRomCurve3.
 * V maps cleanly to physical world arc-length so road stripes never stretch around curves.
 */
function buildRoadRibbonGeometry(
  curve: THREE.CatmullRomCurve3,
  width: number,
  segments: number,
  yOffset: number,
  sideOffset = 0,
  tileLength = 10
): THREE.BufferGeometry {
  const len = curve.getLength();
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= segments; i++) {
    const u = i / segments;
    const p = curve.getPointAt(u);
    const tan = curve.getTangentAt(u).normalize();
    const rx = -tan.z;
    const rz = tan.x;
    const cx = p.x + rx * sideOffset;
    const cz = p.z + rz * sideOffset;
    const half = width * 0.5;

    positions.push(cx - rx * half, yOffset, cz - rz * half);
    positions.push(cx + rx * half, yOffset, cz + rz * half);
    normals.push(0, 1, 0, 0, 1, 0);

    const vCoord = (u * len) / tileLength;
    uvs.push(0, vCoord, 1, vCoord);

    if (i < segments) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      // Right-hand CCW winding pointing UP (+Y)
      indices.push(a, b, c, b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeBoundingSphere();
  return geo;
}


/**
 * Instanced architectural boulevard streetlights & low pedestrian walkway bollards.
 */
function CampusLightingFixtures() {
  const poleRef = useRef<THREE.InstancedMesh>(null);
  const armRef = useRef<THREE.InstancedMesh>(null);
  const lampRef = useRef<THREE.InstancedMesh>(null);
  const bollardBodyRef = useRef<THREE.InstancedMesh>(null);
  const bollardGlowRef = useRef<THREE.InstancedMesh>(null);

  useEffect(() => {
    const dummy = new THREE.Object3D();
    if (poleRef.current && armRef.current && lampRef.current) {
      STREETLIGHT_PLACEMENTS.forEach((l, i) => {
        dummy.position.set(l.x, 3.1, l.z);
        dummy.rotation.set(0, l.rotY, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        poleRef.current!.setMatrixAt(i, dummy.matrix);

        const fx = -Math.sin(l.rotY);
        const fz = -Math.cos(l.rotY);
        dummy.position.set(l.x + fx * 0.55, 6.12, l.z + fz * 0.55);
        dummy.updateMatrix();
        armRef.current!.setMatrixAt(i, dummy.matrix);

        dummy.position.set(l.x + fx * 0.92, 6.06, l.z + fz * 0.92);
        dummy.updateMatrix();
        lampRef.current!.setMatrixAt(i, dummy.matrix);
      });
      poleRef.current.instanceMatrix.needsUpdate = true;
      poleRef.current.computeBoundingSphere();
      armRef.current.instanceMatrix.needsUpdate = true;
      armRef.current.computeBoundingSphere();
      lampRef.current.instanceMatrix.needsUpdate = true;
      lampRef.current.computeBoundingSphere();
    }

    if (bollardBodyRef.current && bollardGlowRef.current) {
      BOLLARD_PLACEMENTS.forEach(([x, z], i) => {
        dummy.position.set(x, 0.36, z);
        dummy.rotation.set(0, 0, 0);
        dummy.updateMatrix();
        bollardBodyRef.current!.setMatrixAt(i, dummy.matrix);

        dummy.position.set(x, 0.64, z);
        dummy.updateMatrix();
        bollardGlowRef.current!.setMatrixAt(i, dummy.matrix);
      });
      bollardBodyRef.current.instanceMatrix.needsUpdate = true;
      bollardBodyRef.current.computeBoundingSphere();
      bollardGlowRef.current.instanceMatrix.needsUpdate = true;
      bollardGlowRef.current.computeBoundingSphere();
    }
  }, []);

  return (
    <group>
      <instancedMesh ref={poleRef} args={[undefined, undefined, STREETLIGHT_PLACEMENTS.length]} castShadow>
        <cylinderGeometry args={[0.06, 0.105, 6.2, 10]} />
        <meshStandardMaterial color="#1A1A1C" roughness={0.42} metalness={0.82} />
      </instancedMesh>
      <instancedMesh ref={armRef} args={[undefined, undefined, STREETLIGHT_PLACEMENTS.length]}>
        <boxGeometry args={[0.14, 0.08, 1.25]} />
        <meshStandardMaterial color="#1C1C1E" roughness={0.4} metalness={0.84} />
      </instancedMesh>
      <instancedMesh ref={lampRef} args={[undefined, undefined, STREETLIGHT_PLACEMENTS.length]}>
        <boxGeometry args={[0.24, 0.04, 0.56]} />
        <meshStandardMaterial color="#FFF6E5" emissive="#FFD599" emissiveIntensity={1.65} toneMapped={false} />
      </instancedMesh>

      <instancedMesh ref={bollardBodyRef} args={[undefined, undefined, BOLLARD_PLACEMENTS.length]}>
        <cylinderGeometry args={[0.075, 0.085, 0.72, 12]} />
        <meshStandardMaterial color="#1A1918" roughness={0.44} metalness={0.78} />
      </instancedMesh>
      <instancedMesh ref={bollardGlowRef} args={[undefined, undefined, BOLLARD_PLACEMENTS.length]}>
        <cylinderGeometry args={[0.072, 0.072, 0.09, 12]} />
        <meshStandardMaterial color="#FFF3DC" emissive="#FFCD85" emissiveIntensity={1.45} toneMapped={false} />
      </instancedMesh>

      {/* Strategic warm evening accent pools (minimal GPU cost, rich atmosphere) */}
      <pointLight position={[0.8, 4.6, 89.8]} intensity={44} distance={24} decay={2} color="#FFE2B8" />
      <pointLight position={[22.0, 5.6, 68.0]} intensity={42} distance={28} decay={2} color="#FFD8A2" />
      <pointLight position={[12.0, 5.6, 44.0]} intensity={42} distance={26} decay={2} color="#FFD8A2" />
      <pointLight position={[0, 4.8, 25.0]} intensity={48} distance={26} decay={2} color="#FFE5BE" />
      <pointLight position={[0, 4.2, 12.6]} intensity={34} distance={16} decay={2} color="#FFF0D6" />
    </group>
  );
}

/**
 * Photorealistic parked luxury grand tourer sharing cached geometry with the drivable coupe.
 */
function ParkedSedan({ x, z, rotY, color }: { x: number; z: number; rotY: number; color: string }) {
  const carAssets = useSharedCarAssets();
  return (
    <group position={[x, 0, z]} rotation={[0, rotY, 0]}>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.016, 0]}>
        <planeGeometry args={[2.95, 5.55]} />
        <meshBasicMaterial map={carAssets.shadowTex} transparent opacity={0.78} depthWrite={false} />
      </mesh>
      <LuxuryCarBody
        paintColor={color}
        caliperColor="#7A7F88"
        headlightsOn={false}
        isDriving={false}
        assets={carAssets}
      />
      <group position={[-CAR_WHEEL_TRACK_HALF, CAR_WHEEL_RADIUS, CAR_WHEEL_FRONT_Z]}>
        <DetailedWheel isLeft caliperColor="#7A7F88" assets={carAssets} />
      </group>
      <group position={[CAR_WHEEL_TRACK_HALF, CAR_WHEEL_RADIUS, CAR_WHEEL_FRONT_Z]}>
        <DetailedWheel isLeft={false} caliperColor="#7A7F88" assets={carAssets} />
      </group>
      <group position={[-CAR_WHEEL_TRACK_HALF, CAR_WHEEL_RADIUS, CAR_WHEEL_REAR_Z]}>
        <DetailedWheel isLeft caliperColor="#7A7F88" assets={carAssets} />
      </group>
      <group position={[CAR_WHEEL_TRACK_HALF, CAR_WHEEL_RADIUS, CAR_WHEEL_REAR_Z]}>
        <DetailedWheel isLeft={false} caliperColor="#7A7F88" assets={carAssets} />
      </group>
    </group>
  );
}

/**
 * Automatic Sliding Glass Security Gates + Digital Ticket Scanner Pedestal + Security Desk.
 */
function SecurityCheckpointStation({
  gateOpen,
  lastScanOutcome,
  onClickScanner,
}: {
  gateOpen: boolean;
  lastScanOutcome: ScanOutcome;
  onClickScanner: () => void;
}) {
  const leftLeafRef = useRef<THREE.Group>(null);
  const rightLeafRef = useRef<THREE.Group>(null);
  const scanBarRef = useRef<THREE.Mesh>(null);
  const slideRef = useRef(0); // 0 = closed, 1 = fully open

  useFrame((state, rawDt) => {
    const dt = Math.min(0.05, rawDt);
    const target = gateOpen ? 1 : 0;
    slideRef.current = THREE.MathUtils.damp(slideRef.current, target, 4.2, dt);
    const offset = slideRef.current * 2.22;
    if (leftLeafRef.current) leftLeafRef.current.position.x = -1.24 - offset;
    if (rightLeafRef.current) rightLeafRef.current.position.x = 1.24 + offset;

    if (scanBarRef.current) {
      scanBarRef.current.position.y = 1.18 + Math.sin(state.clock.elapsedTime * 3.1) * 0.08;
    }
  });

  const beaconColor = gateOpen
    ? '#34D399'
    : lastScanOutcome === 'missing' || lastScanOutcome === 'already_used'
      ? '#EF4444'
      : '#D4A373';

  return (
    <group>
      {/* Overhead brushed-champagne security gate track */}
      <mesh position={[0, 3.08, GATE_Z]} castShadow>
        <boxGeometry args={[5.4, 0.16, 0.24]} />
        <meshStandardMaterial color="#1C1B19" roughness={0.36} metalness={0.85} />
      </mesh>
      <mesh position={[0, 3.0, GATE_Z + 0.11]}>
        <boxGeometry args={[4.9, 0.025, 0.02]} />
        <meshStandardMaterial color={beaconColor} emissive={beaconColor} emissiveIntensity={1.6} toneMapped={false} />
      </mesh>

      {/* Left & right automatic sliding glass door leaves */}
      <group ref={leftLeafRef} position={[-1.24, 1.48, GATE_Z]}>
        <mesh>
          <boxGeometry args={[2.46, 2.94, 0.04]} />
          <meshStandardMaterial color="#B8CBE0" transparent opacity={0.32} roughness={0.08} metalness={0.28} />
        </mesh>
        {/* Slim dark frame */}
        <mesh position={[1.22, 0, 0]}>
          <boxGeometry args={[0.05, 2.96, 0.07]} />
          <meshStandardMaterial color="#191817" roughness={0.38} metalness={0.82} />
        </mesh>
        {/* Brushed champagne vertical pull bar */}
        <mesh position={[1.05, -0.1, 0.06]}>
          <cylinderGeometry args={[0.02, 0.02, 0.9, 10]} />
          <meshStandardMaterial color="#C89E5E" roughness={0.28} metalness={0.94} />
        </mesh>
      </group>

      <group ref={rightLeafRef} position={[1.24, 1.48, GATE_Z]}>
        <mesh>
          <boxGeometry args={[2.46, 2.94, 0.04]} />
          <meshStandardMaterial color="#B8CBE0" transparent opacity={0.32} roughness={0.08} metalness={0.28} />
        </mesh>
        <mesh position={[-1.22, 0, 0]}>
          <boxGeometry args={[0.05, 2.96, 0.07]} />
          <meshStandardMaterial color="#191817" roughness={0.38} metalness={0.82} />
        </mesh>
        <mesh position={[-1.05, -0.1, 0.06]}>
          <cylinderGeometry args={[0.02, 0.02, 0.9, 10]} />
          <meshStandardMaterial color="#C89E5E" roughness={0.28} metalness={0.94} />
        </mesh>
      </group>

      {/* Flanking solid architectural glass security balustrades (prevent bypassing gate) */}
      {[-5.4, 5.4].map((bx, i) => (
        <group key={i} position={[bx, 1.45, GATE_Z]}>
          <mesh>
            <boxGeometry args={[5.75, 2.86, 0.05]} />
            <meshStandardMaterial color="#9BB2CC" transparent opacity={0.26} roughness={0.09} metalness={0.28} />
          </mesh>
          <mesh position={[0, 1.46, 0]}>
            <boxGeometry args={[5.8, 0.08, 0.1]} />
            <meshStandardMaterial color="#1A1918" roughness={0.38} metalness={0.84} />
          </mesh>
          <mesh position={[0, -1.39, 0]}>
            <boxGeometry args={[5.8, 0.14, 0.12]} />
            <meshStandardMaterial color="#1A1918" roughness={0.42} metalness={0.78} />
          </mesh>
        </group>
      ))}

      {/* Security Desk (West side of vestibule) */}
      <group position={[-3.4, 0, 12.7]}>
        <mesh position={[0, 0.52, 0]} castShadow receiveShadow>
          <boxGeometry args={[1.5, 1.04, 0.84]} />
          <meshStandardMaterial color="#1D1B19" roughness={0.55} metalness={0.3} />
        </mesh>
        <mesh position={[0, 1.06, 0]}>
          <boxGeometry args={[1.56, 0.05, 0.9]} />
          <meshStandardMaterial color="#C9A26B" roughness={0.32} metalness={0.9} />
        </mesh>
        {/* Desk security monitor */}
        <mesh position={[0.15, 1.32, 0.08]} rotation={[-0.12, -0.25, 0]}>
          <boxGeometry args={[0.52, 0.34, 0.04]} />
          <meshStandardMaterial color="#14181F" emissive="#4B6A88" emissiveIntensity={0.6} roughness={0.2} />
        </mesh>
      </group>

      {/* Interactive Digital Ticket Scanner Pedestal (East side of vestibule) */}
      <group
        position={[SCANNER_POS[0], 0, SCANNER_POS[2]]}
        onClick={(e) => {
          e.stopPropagation();
          onClickScanner();
        }}
        onPointerOver={() => { document.body.style.cursor = 'pointer'; }}
        onPointerOut={() => { document.body.style.cursor = 'auto'; }}
      >
        <mesh position={[0, 0.62, 0]} castShadow receiveShadow>
          <boxGeometry args={[0.42, 1.24, 0.34]} />
          <meshStandardMaterial color="#191817" roughness={0.38} metalness={0.8} />
        </mesh>
        {/* Brushed champagne chamfer trim */}
        <mesh position={[0, 1.25, 0]}>
          <boxGeometry args={[0.46, 0.03, 0.38]} />
          <meshStandardMaterial color="#C89E5E" roughness={0.28} metalness={0.92} />
        </mesh>
        {/* Angled glowing QR scanner screen facing arriving visitor (+Z) */}
        <mesh position={[0, 1.18, 0.175]} rotation={[-0.22, 0, 0]}>
          <planeGeometry args={[0.3, 0.34]} />
          <meshStandardMaterial color="#111315" emissive={beaconColor} emissiveIntensity={0.55} roughness={0.18} />
        </mesh>
        {/* Animated horizontal optical scan beam */}
        <mesh ref={scanBarRef} position={[0, 1.18, 0.19]} rotation={[-0.22, 0, 0]}>
          <boxGeometry args={[0.25, 0.014, 0.008]} />
          <meshStandardMaterial color={beaconColor} emissive={beaconColor} emissiveIntensity={2.2} toneMapped={false} />
        </mesh>
        {/* Top status ring */}
        <mesh position={[0, 1.28, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[0.11, 0.014, 8, 24]} />
          <meshStandardMaterial color={beaconColor} emissive={beaconColor} emissiveIntensity={1.9} toneMapped={false} />
        </mesh>
      </group>
    </group>
  );
}

/**
 * Contemporary hollow glass-and-travertine Ticket Counter Pavilion at Campus South.
 * Built with real open-front architectural depth (separate rear wall, side return walls,
 * fluted front desk, crystal-clear flank glazing, and an unobstructed central handover window)
 * so the concierge NPC stands cleanly inside and is warmly illuminated from every front angle.
 */
function TicketCounterPavilion({
  signTex,
  ticketOwned,
  onClickCounter,
}: {
  signTex: THREE.CanvasTexture;
  ticketOwned: boolean;
  onClickCounter: () => void;
}) {
  return (
    <group
      position={[TICKET_COUNTER_POS[0], 0, TICKET_COUNTER_POS[2] - 0.8]}
      onClick={(e) => {
        e.stopPropagation();
        onClickCounter();
      }}
      onPointerOver={() => { document.body.style.cursor = 'pointer'; }}
      onPointerOut={() => { document.body.style.cursor = 'auto'; }}
    >
      {/* Raised honed travertine plinth + subtle step rim */}
      <mesh position={[0, 0.08, 0.55]} receiveShadow>
        <boxGeometry args={[7.8, 0.16, 5.2]} />
        <meshStandardMaterial color="#302C27" roughness={0.76} metalness={0.08} />
      </mesh>
      <mesh position={[0, 0.165, 3.13]}>
        <boxGeometry args={[7.8, 0.02, 0.05]} />
        <meshStandardMaterial color="#C89E5E" roughness={0.34} metalness={0.85} />
      </mesh>

      {/* Real hollow booth interior floor mat */}
      <mesh position={[0, 0.166, -0.35]} receiveShadow>
        <boxGeometry args={[5.9, 0.012, 1.85]} />
        <meshStandardMaterial color="#23201C" roughness={0.82} />
      </mesh>

      {/* Rear architectural stone wall (local z = -1.18, leaves generous hollow depth for concierge) */}
      <mesh position={[0, 1.72, -1.18]} castShadow receiveShadow>
        <boxGeometry args={[6.3, 3.12, 0.24]} />
        <meshStandardMaterial color="#25211D" roughness={0.82} metalness={0.06} />
      </mesh>
      {/* Warm architectural vertical walnut slats inside rear backdrop behind concierge (instanced) */}
      <InstancedBoxes
        positions={TICKET_REAR_SLAT_POSITIONS}
        size={[0.09, 2.75, 0.06]}
        color="#5C412B"
        roughness={0.68}
        metalness={0.08}
      />
      {/* Subtle warm recessed cove light strip grazing the wood slat backdrop */}
      <mesh position={[0, 3.04, -0.96]}>
        <boxGeometry args={[5.4, 0.03, 0.06]} />
        <meshStandardMaterial color="#FFF6E5" emissive="#FFCE8A" emissiveIntensity={1.5} toneMapped={false} />
      </mesh>
      {/* Finished exterior rear cladding accent & staff service door frame */}
      <mesh position={[1.7, 1.24, -1.32]}>
        <boxGeometry args={[1.05, 2.15, 0.06]} />
        <meshStandardMaterial color="#181614" roughness={0.5} metalness={0.45} />
      </mesh>
      <mesh position={[1.3, 1.15, -1.37]}>
        <cylinderGeometry args={[0.015, 0.015, 0.42, 8]} />
        <meshStandardMaterial color="#C89E5E" roughness={0.28} metalness={0.92} />
      </mesh>

      {/* Left & Right structural return walls */}
      {[-3.03, 3.03].map((wx) => (
        <group key={wx}>
          <mesh position={[wx, 1.72, -0.25]} castShadow receiveShadow>
            <boxGeometry args={[0.24, 3.12, 2.02]} />
            <meshStandardMaterial color="#25211D" roughness={0.8} metalness={0.08} />
          </mesh>
          {/* Champagne reveal vertical trim on front edge */}
          <mesh position={[wx, 1.72, 0.77]}>
            <boxGeometry args={[0.06, 3.06, 0.04]} />
            <meshStandardMaterial color="#C89E5E" roughness={0.32} metalness={0.9} />
          </mesh>
        </group>
      ))}

      {/* Front stone counter base with vertical fluted bronze slats (y: 0.16 -> 1.04) */}
      <mesh position={[0, 0.6, 0.54]} castShadow receiveShadow>
        <boxGeometry args={[5.84, 0.88, 0.56]} />
        <meshStandardMaterial color="#1B1917" roughness={0.58} metalness={0.38} />
      </mesh>
      <InstancedBoxes
        positions={TICKET_FRONT_SLAT_POSITIONS}
        size={[0.06, 0.8, 0.035]}
        color="#3A2F24"
        roughness={0.48}
        metalness={0.62}
      />
      {/* Recessed warm toe-kick LED beneath counter */}
      <mesh position={[0, 0.185, 0.82]}>
        <boxGeometry args={[5.6, 0.025, 0.02]} />
        <meshStandardMaterial color="#FFF3DC" emissive="#FFD08A" emissiveIntensity={1.2} toneMapped={false} />
      </mesh>

      {/* Overhanging honed stone & brushed-champagne service ledge */}
      <mesh position={[0, 1.07, 0.6]} castShadow receiveShadow>
        <boxGeometry args={[6.08, 0.08, 0.82]} />
        <meshStandardMaterial color="#D8CBB8" roughness={0.34} metalness={0.14} />
      </mesh>
      <mesh position={[0, 1.03, 1.0]}>
        <boxGeometry args={[6.08, 0.028, 0.03]} />
        <meshStandardMaterial color="#C89E5E" roughness={0.28} metalness={0.92} />
      </mesh>

      {/* Crystal-clear wing glass panels leaving the center wide open for unobstructed NPC visibility */}
      {[-2.05, 2.05].map((gx) => (
        <mesh key={gx} position={[gx, 2.1, 0.68]}>
          <boxGeometry args={[1.76, 1.98, 0.03]} />
          <meshStandardMaterial
            color="#D0E2F2"
            transparent
            opacity={0.16}
            roughness={0.06}
            metalness={0.25}
            depthWrite={false}
          />
        </mesh>
      ))}
      {/* Thin dark vertical mullions flanking the open central pass-through window */}
      {[-1.16, 1.16].map((mx) => (
        <mesh key={mx} position={[mx, 2.1, 0.68]}>
          <boxGeometry args={[0.045, 2.02, 0.06]} />
          <meshStandardMaterial color="#181716" roughness={0.36} metalness={0.85} />
        </mesh>
      ))}
      {/* Subtle overhead transom bar across window opening */}
      <mesh position={[0, 3.09, 0.68]}>
        <boxGeometry args={[5.88, 0.08, 0.1]} />
        <meshStandardMaterial color="#181716" roughness={0.38} metalness={0.84} />
      </mesh>

      {/* Countertop Point-of-Sale Terminal (left side, keeps concierge center completely clear) */}
      <group position={[-1.08, 1.11, 0.56]} rotation={[0, 0.25, 0]}>
        <mesh position={[0, 0.08, 0]}>
          <cylinderGeometry args={[0.03, 0.05, 0.16, 10]} />
          <meshStandardMaterial color="#18191B" roughness={0.42} metalness={0.78} />
        </mesh>
        <mesh position={[0, 0.22, -0.02]} rotation={[-0.22, 0, 0]}>
          <boxGeometry args={[0.42, 0.28, 0.026]} />
          <meshStandardMaterial color="#13171E" emissive="#4E7298" emissiveIntensity={0.65} roughness={0.2} />
        </mesh>
      </group>

      {/* Small brushed-brass ticket tray & card reader on right side of ledge */}
      <mesh position={[0.72, 1.118, 0.72]}>
        <boxGeometry args={[0.26, 0.016, 0.18]} />
        <meshStandardMaterial color="#C89E5E" roughness={0.28} metalness={0.92} />
      </mesh>
      <mesh position={[1.18, 1.155, 0.7]} rotation={[-0.35, -0.18, 0]}>
        <boxGeometry args={[0.11, 0.09, 0.16]} />
        <meshStandardMaterial color="#18191B" roughness={0.38} metalness={0.62} />
      </mesh>

      {/* Dedicated warm interior downlight illuminating the Ticket Concierge face & uniform */}
      <pointLight position={[0, 2.72, 0.02]} intensity={14} distance={7.5} decay={2} color="#FFE8C7" />

      {/* Cantilevered architectural roof canopy */}
      <mesh position={[0, 3.36, 0.42]} castShadow receiveShadow>
        <boxGeometry args={[8.1, 0.28, 5.1]} />
        <meshStandardMaterial color="#1B1917" roughness={0.44} metalness={0.68} />
      </mesh>
      {/* Thin champagne canopy reveal rim */}
      <mesh position={[0, 3.22, 2.98]}>
        <boxGeometry args={[8.1, 0.05, 0.04]} />
        <meshStandardMaterial color="#D4A373" roughness={0.28} metalness={0.94} />
      </mesh>
      {/* Under-canopy warm LED linear wash */}
      <mesh position={[0, 3.21, 1.45]}>
        <boxGeometry args={[5.9, 0.025, 0.08]} />
        <meshStandardMaterial
          color="#FFF7E8"
          emissive={ticketOwned ? '#6EE7B7' : '#FFD599'}
          emissiveIntensity={1.65}
          toneMapped={false}
        />
      </mesh>
      {/* Canopy steel support columns */}
      {[-3.55, 3.55].map((cx, idx) => (
        <mesh key={idx} position={[cx, 1.72, 2.45]} castShadow>
          <cylinderGeometry args={[0.075, 0.085, 3.16, 12]} />
          <meshStandardMaterial color="#181716" roughness={0.38} metalness={0.82} />
        </mesh>
      ))}
      {/* Crisp TICKETS fascia sign facing arriving visitors */}
      <mesh position={[0, 3.96, 2.52]}>
        <boxGeometry args={[4.5, 1.08, 0.1]} />
        <meshStandardMaterial map={signTex} roughness={0.44} metalness={0.14} />
      </mesh>
      {/* Exterior subtle brass queue stanchions on the south plinth apron */}
      {[-1.45, 1.45].map((qx) => (
        <group key={qx} position={[qx, 0.16, 2.15]}>
          <mesh position={[0, 0.44, 0]} castShadow>
            <cylinderGeometry args={[0.022, 0.026, 0.88, 10]} />
            <meshStandardMaterial color="#C89E5E" roughness={0.3} metalness={0.92} />
          </mesh>
          <mesh position={[0, 0.02, 0]}>
            <cylinderGeometry args={[0.14, 0.15, 0.04, 14]} />
            <meshStandardMaterial color="#1C1B19" roughness={0.42} metalness={0.8} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

/**
 * Complete seamless outdoor contemporary museum campus surrounding the existing museum.
 */
export const CampusEnvironment = memo(function CampusEnvironment({
  museumName,
  gateOpen,
  ticketOwned,
  lastScanOutcome,
  currentTrackId,
  isPlayingDJ,
  controllerName,
  anisotropy = 8,
  qualityTier = 'high',
  treeLodSplitDist = 42,
  useSimpleWater = false,
  showWater = true,
  showTrees = true,
  showGardens = true,
  showBackgroundSystems = true,
  waterEnvReady = true,
  onWaterReady,
  onWaterReflectionReady,
  onTreesProgress,
  onTreesReady,
  onGardensProgress,
  onGardensReady,
  listenerPosRef,
  onClickTicketCounter,
  onClickScanner,
  onSelectSeatSpot,
  onInteractBooth,
}: CampusEnvironmentProps) {
  const initAnisotropyRef = useRef(anisotropy);
  const lockedAnisotropy = initAnisotropyRef.current;
  const fallbackListenerRef = useRef({ x: 0, z: 24, yaw: 0 });
  const activeListenerRef = listenerPosRef ?? fallbackListenerRef;
  const assets = useMemo(() => {
    const roadPbr = createRoadAsphaltPBR(lockedAnisotropy);
    const parkPbr = createParkingAsphaltPBR(lockedAnisotropy);
    const plazaPbr = createPlazaStonePBR(10, 6, lockedAnisotropy);
    const grassTex = createParkGrassTexture(34, 34);
    const skyTex = createTwilightSkyTexture();
    const shadowTex = createContactShadowMap();

    const mainRoadGeo = buildRoadRibbonGeometry(AVENUE_CURVE, ROAD_WIDTH, 110, 0.015, 0, 11);
    const returnRoadGeo = buildRoadRibbonGeometry(RETURN_LOOP_CURVE, 7.6, 80, 0.012, 0, 11);

    const swOffset = ROAD_WIDTH * 0.5 + SIDEWALK_WIDTH * 0.5 + 0.12;
    const swLeftGeo = buildRoadRibbonGeometry(AVENUE_CURVE, SIDEWALK_WIDTH, 90, 0.075, -swOffset, 8);
    const swRightGeo = buildRoadRibbonGeometry(AVENUE_CURVE, SIDEWALK_WIDTH, 90, 0.075, swOffset, 8);

    const curbOffset = ROAD_WIDTH * 0.5 + 0.12;
    const curbLGeo = buildRoadRibbonGeometry(AVENUE_CURVE, 0.24, 90, 0.095, -curbOffset, 6);
    const curbRGeo = buildRoadRibbonGeometry(AVENUE_CURVE, 0.24, 90, 0.095, curbOffset, 6);

    const extMuseumSign = createCampusSignTexture('Contemporary Photography Museum', museumName);
    const ticketSign = createCampusSignTexture('Visitor Arrival', 'TICKETS & PASSES');
    const gateSign = createCampusSignTexture('Admission Verification', 'SECURITY ENTRY');
    const signToGallery = createRoadSignTexture('Museum Entry', 'Drop-Off · 60m', '↑');
    const signDropoff = createRoadSignTexture('Porte-Cochère', 'Park & Scan Ticket', '←');
    const signParking = createRoadSignTexture('Parking & Tickets', 'Visitor Arrival', '→');
    const drainTex = createDrainGrateTexture();
    const speed25Tex = createTrafficSignTexture('speed_25');
    const bumpSignTex = createTrafficSignTexture('bump');
    const pedXingTex = createTrafficSignTexture('ped_xing');

    // Extruded curved 3D speed-breaker profile (length 0.92m, height 0.088m)
    const bumpShape = new THREE.Shape();
    bumpShape.moveTo(-0.46, 0);
    bumpShape.quadraticCurveTo(0, 0.176, 0.46, 0);
    bumpShape.closePath();
    const bumpGeo = new THREE.ExtrudeGeometry(bumpShape, {
      depth: ROAD_WIDTH - 0.8,
      bevelEnabled: true,
      bevelThickness: 0.02,
      bevelSize: 0.015,
      bevelSegments: 2,
      curveSegments: 14,
    });
    bumpGeo.translate(0, 0, -(ROAD_WIDTH - 0.8) / 2);
    // Align profile length along Z (travel dir), width along X
    bumpGeo.rotateY(Math.PI / 2);
    bumpGeo.computeVertexNormals();
    bumpGeo.computeBoundingSphere();

    return {
      roadPbr,
      parkPbr,
      plazaPbr,
      grassTex,
      skyTex,
      shadowTex,
      mainRoadGeo,
      returnRoadGeo,
      swLeftGeo,
      swRightGeo,
      curbLGeo,
      curbRGeo,
      extMuseumSign,
      ticketSign,
      gateSign,
      signToGallery,
      signDropoff,
      signParking,
      drainTex,
      speed25Tex,
      bumpSignTex,
      pedXingTex,
      bumpGeo,
    };
  }, [museumName, lockedAnisotropy]);

  useEffect(() => {
    return () => {
      assets.roadPbr.dispose();
      assets.parkPbr.dispose();
      assets.plazaPbr.dispose();
      assets.grassTex.dispose();
      assets.skyTex.dispose();
      assets.shadowTex.dispose();
      assets.mainRoadGeo.dispose();
      assets.returnRoadGeo.dispose();
      assets.swLeftGeo.dispose();
      assets.swRightGeo.dispose();
      assets.curbLGeo.dispose();
      assets.curbRGeo.dispose();
      assets.extMuseumSign.dispose();
      assets.ticketSign.dispose();
      assets.gateSign.dispose();
      assets.signToGallery.dispose();
      assets.signDropoff.dispose();
      assets.signParking.dispose();
      assets.drainTex.dispose();
      assets.speed25Tex.dispose();
      assets.bumpSignTex.dispose();
      assets.pedXingTex.dispose();
      assets.bumpGeo.dispose();
    };
  }, [assets]);

  return (
    <group>
      {/* Evening Twilight Gradient Sky Dome (zero fog/cloud inside museum) */}
      <mesh position={[0, 0, 0]} frustumCulled={false}>
        {/* Oversized, depth-disabled dome prevents a curved near-surface edge from
            appearing as a black cloud when the camera is turned toward the wheel. */}
        <sphereGeometry args={[600, 32, 20]} />
        <meshBasicMaterial map={assets.skyTex} side={THREE.BackSide} depthWrite={false} depthTest={false} />
      </mesh>

      {/* Continuous Parkland Grounds (260m x 260m, eliminates floating void) */}
      <mesh position={[0, -0.025, 24]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[260, 260]} />
        <meshStandardMaterial map={assets.grassTex} roughness={0.96} metalness={0.0} />
      </mesh>

      {/* Continuous Sweeping Scenic Avenue + Return Loop (with PBR normal maps) */}
      <mesh geometry={assets.mainRoadGeo} receiveShadow>
        <meshStandardMaterial
          map={assets.roadPbr.map}
          roughnessMap={assets.roadPbr.roughnessMap}
          normalMap={assets.roadPbr.normalMap}
          normalScale={ROAD_NORMAL_SCALE}
          roughness={0.86}
          metalness={0.07}
        />
      </mesh>
      <mesh geometry={assets.returnRoadGeo} receiveShadow>
        <meshStandardMaterial
          map={assets.roadPbr.map}
          roughnessMap={assets.roadPbr.roughnessMap}
          normalMap={assets.roadPbr.normalMap}
          normalScale={RETURN_ROAD_NORMAL_SCALE}
          roughness={0.88}
          metalness={0.06}
        />
      </mesh>

      {/* Raised Pedestrian Sidewalks & Granite Curbs */}
      <mesh geometry={assets.swLeftGeo} receiveShadow>
        <meshStandardMaterial color="#38342F" roughness={0.86} />
      </mesh>
      <mesh geometry={assets.swRightGeo} receiveShadow>
        <meshStandardMaterial color="#38342F" roughness={0.86} />
      </mesh>
      <mesh geometry={assets.curbLGeo} receiveShadow>
        <meshStandardMaterial color="#58524A" roughness={0.78} />
      </mesh>
      <mesh geometry={assets.curbRGeo} receiveShadow>
        <meshStandardMaterial color="#58524A" roughness={0.78} />
      </mesh>

      {/* 3D Speed Breakers (raised curved rubber humps + amber reflective chevrons) */}
      {SPEED_BREAKERS.map((b) => (
        <group key={b.id} position={[b.x, 0.015, b.z]} rotation={[0, b.rotY, 0]}>
          <mesh geometry={assets.bumpGeo} castShadow receiveShadow>
            <meshStandardMaterial color="#18181A" roughness={0.86} metalness={0.06} />
          </mesh>
          {/* Alternating reflective amber hazard bars across the crest */}
          {[-3.0, -1.5, 0, 1.5, 3.0].map((sx, idx) => (
            <mesh key={idx} position={[sx, 0.088, 0]}>
              <boxGeometry args={[0.72, 0.014, 0.24]} />
              <meshStandardMaterial
                color="#D99E2B"
                emissive="#A66D12"
                emissiveIntensity={0.42}
                roughness={0.42}
              />
            </mesh>
          ))}
        </group>
      ))}

      {/* Instanced Pedestrian Crosswalks, Cat's-Eye Road Studs & Parking Wheel Stops */}
      <InstancedRoadDecals />

      {/* Roadside Cast-Iron Stormwater Drainage Grates (single instanced pass) */}
      <InstancedDrainGrates texture={assets.drainTex} />

      {/* Subtle Weathered Asphalt Repair Patches & Shallow Pothole Marks */}
      {ROAD_PATCHES.map((rp, idx) => (
        <mesh
          key={idx}
          position={[rp.x, 0.019, rp.z]}
          rotation={[-Math.PI / 2, 0, rp.rotY]}
          receiveShadow
        >
          {rp.isPothole ? (
            <circleGeometry args={[rp.w * 0.55, 12]} />
          ) : (
            <planeGeometry args={[rp.w, rp.l]} />
          )}
          <meshStandardMaterial
            color={rp.tone}
            roughness={rp.isPothole ? 0.96 : 0.72}
            metalness={0.04}
            polygonOffset
            polygonOffsetFactor={-1}
          />
        </mesh>
      ))}

      {/* Realistic Roadside Traffic Signs (Speed 25, Slow Bump, Pedestrian Crossing) */}
      {TRAFFIC_SIGNS.map((ts, idx) => {
        const tex =
          ts.kind === 'speed_25'
            ? assets.speed25Tex
            : ts.kind === 'bump'
              ? assets.bumpSignTex
              : assets.pedXingTex;
        return (
          <group key={idx} position={[ts.x, 0, ts.z]} rotation={[0, ts.rotY, 0]}>
            <mesh position={[0, 1.35, 0]} castShadow>
              <cylinderGeometry args={[0.042, 0.048, 2.7, 10]} />
              <meshStandardMaterial color="#222326" roughness={0.42} metalness={0.8} />
            </mesh>
            <mesh position={[0, 2.55, 0.05]} castShadow>
              <planeGeometry args={[0.76, 0.76]} />
              <meshStandardMaterial map={tex} transparent roughness={0.38} metalness={0.18} />
            </mesh>
            <mesh position={[0, 2.55, 0.04]} rotation={[0, Math.PI, 0]}>
              <planeGeometry args={[0.72, 0.72]} />
              <meshStandardMaterial color="#2B2D30" transparent={false} roughness={0.52} metalness={0.72} />
            </mesh>
          </group>
        );
      })}

      {/* Drop-Off Porte-Cochère Asphalt Apron (connects avenue smoothly at z=29) */}
      <mesh position={[0, 0.013, 29.0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[30, 8.8]} />
        <meshStandardMaterial
          map={assets.parkPbr.map}
          roughnessMap={assets.parkPbr.roughnessMap}
          normalMap={assets.parkPbr.normalMap}
          normalScale={APRON_NORMAL_SCALE}
          roughness={0.84}
          metalness={0.07}
        />
      </mesh>

      {/* Main South Parking Lot Apron */}
      <mesh position={[0, 0.01, 93.0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[52, 27]} />
        <meshStandardMaterial
          map={assets.parkPbr.map}
          roughnessMap={assets.parkPbr.roughnessMap}
          normalMap={assets.parkPbr.normalMap}
          normalScale={APRON_NORMAL_SCALE}
          roughness={0.86}
          metalness={0.06}
        />
      </mesh>

      {/* Painted Parking Stall Stripes & Parked Cars (wheel stops are instanced above) */}
      {PARKING_STALLS.map((st, idx) => (
        <group key={idx} position={[st.x, 0.02, st.z]}>
          {/* Left stall stripe */}
          <mesh position={[-1.95, 0, 0]} rotation={[-Math.PI / 2, 0, 0]}>
            <planeGeometry args={[0.1, 4.9]} />
            <meshStandardMaterial color="#DDD6C7" roughness={0.75} polygonOffset polygonOffsetFactor={-1} />
          </mesh>
          {/* Right stall stripe on final stall */}
          {idx === PARKING_STALLS.length - 1 && (
            <mesh position={[1.95, 0, 0]} rotation={[-Math.PI / 2, 0, 0]}>
              <planeGeometry args={[0.1, 4.9]} />
              <meshStandardMaterial color="#DDD6C7" roughness={0.75} polygonOffset polygonOffsetFactor={-1} />
            </mesh>
          )}
          {st.occupied && st.carColor && (
            <ParkedSedan x={0} z={-0.1} rotY={st.rotY} color={st.carColor} />
          )}
        </group>
      ))}

      {/* Permanent Luxury Valet Sedan parked outside the museum entrance drop-off curb */}
      <ParkedSedan x={11.4} z={26.8} rotY={Math.PI / 2} color="#76726A" />

      {/* Entrance Travertine Pedestrian Plaza (seamless threshold to Museum Atrium) */}
      <mesh position={[0, 0.018, 16.9]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[42, 15.8]} />
        <meshStandardMaterial
          map={assets.plazaPbr.map}
          roughnessMap={assets.plazaPbr.roughnessMap}
          roughness={0.72}
          metalness={0.08}
        />
      </mesh>

      {/* Photorealistic Fountains, Upgraded Twin Reflecting Pools & Stepped Cascade */}
      {showWater && (
        <CampusWater
          anisotropy={anisotropy}
          qualityTier={qualityTier}
          useSimpleWater={useSimpleWater}
          envReady={waterEnvReady}
          onReady={onWaterReady}
          onReflectionReady={onWaterReflectionReady}
        />
      )}

      {/* Museum Exterior Roof Parapets & Architectural Cladding Over Existing Building */}
      <group>
        {/* Grand Atrium exterior fascia & overhanging entrance canopy */}
        <mesh position={[0, 7.98, 0]} castShadow receiveShadow>
          <boxGeometry args={[17.2, 0.44, 19.2]} />
          <meshStandardMaterial color="#1B1917" roughness={0.5} metalness={0.55} />
        </mesh>
        {/* South Porte-Cochère Entrance Canopy spanning x[-9.2, 9.2], z[9, 15.6] */}
        <mesh position={[0, 5.15, 12.3]} castShadow receiveShadow>
          <boxGeometry args={[18.4, 0.42, 6.8]} />
          <meshStandardMaterial color="#1A1816" roughness={0.44} metalness={0.66} />
        </mesh>
        <mesh position={[0, 4.94, 15.72]}>
          <boxGeometry args={[18.4, 0.06, 0.05]} />
          <meshStandardMaterial color="#D4A373" roughness={0.28} metalness={0.94} />
        </mesh>
        {/* Recessed warm soffit LED bar under entrance canopy */}
        <mesh position={[0, 4.92, 12.6]}>
          <boxGeometry args={[11.0, 0.025, 0.14]} />
          <meshStandardMaterial color="#FFF6E5" emissive="#FFDBAA" emissiveIntensity={1.55} toneMapped={false} />
        </mesh>
        {/* Canopy architectural support columns */}
        {[-8.2, -4.6, 4.6, 8.2].map((cx, i) => (
          <mesh key={i} position={[cx, 2.5, 15.2]} castShadow receiveShadow>
            <boxGeometry args={[0.42, 5.0, 0.42]} />
            <meshStandardMaterial color="#211F1C" roughness={0.5} metalness={0.58} />
          </mesh>
        ))}

        {/* Wing roof slabs (keep exterior silhouettes crisp and architectural from road) */}
        <mesh position={[-17.5, 6.18, 0]} castShadow>
          <boxGeometry args={[13.9, 0.36, 17.0]} />
          <meshStandardMaterial color="#1A1816" roughness={0.54} metalness={0.48} />
        </mesh>
        <mesh position={[17.5, 6.18, 0]} castShadow>
          <boxGeometry args={[13.9, 0.36, 17.0]} />
          <meshStandardMaterial color="#1A1816" roughness={0.54} metalness={0.48} />
        </mesh>
        <mesh position={[0, 7.18, -21]} castShadow>
          <boxGeometry args={[21.0, 0.38, 15.0]} />
          <meshStandardMaterial color="#1A1816" roughness={0.54} metalness={0.48} />
        </mesh>

        {/* Exterior decorative facade fins along West & East museum wings facing South Plaza */}
        {[-22, -19.5, -17, -14.5, -12, 12, 14.5, 17, 19.5, 22].map((fx, i) => (
          <mesh key={i} position={[fx, 3.0, 8.32]}>
            <boxGeometry args={[0.22, 5.8, 0.38]} />
            <meshStandardMaterial color="#2C2722" roughness={0.48} metalness={0.55} />
          </mesh>
        ))}

        {/* Proud Exterior Museum Name Fascia Sign atop South Canopy */}
        <mesh position={[0, 6.08, 15.72]}>
          <boxGeometry args={[8.4, 1.9, 0.14]} />
          <meshStandardMaterial map={assets.extMuseumSign} roughness={0.42} metalness={0.18} />
        </mesh>
        {/* Smaller Security Entry header plaque above glass doors */}
        <mesh position={[0, 3.85, 10.75]}>
          <boxGeometry args={[4.4, 0.95, 0.08]} />
          <meshStandardMaterial map={assets.gateSign} roughness={0.44} metalness={0.15} />
        </mesh>
      </group>

      {/* Interactive Security Checkpoint + Automatic Sliding Glass Gates */}
      <SecurityCheckpointStation
        gateOpen={gateOpen}
        lastScanOutcome={lastScanOutcome}
        onClickScanner={onClickScanner}
      />

      {/* Interactive Ticket Counter Pavilion */}
      <TicketCounterPavilion
        signTex={assets.ticketSign}
        ticketOwned={ticketOwned}
        onClickCounter={onClickTicketCounter}
      />

      {/* Sculptural Outdoor Garden Centerpiece visible while driving the curved avenue */}
      <group position={[SCULPTURE_RING_CENTER.x, 0, SCULPTURE_RING_CENTER.z]}>
        <mesh position={[0, 0.45, 0]} castShadow receiveShadow>
          <cylinderGeometry args={[3.1, 3.4, 0.9, 32]} />
          <meshStandardMaterial color="#2B2723" roughness={0.72} />
        </mesh>
        <mesh position={[0, 3.1, 0]} rotation={[0.35, 0.6, 0.25]} castShadow>
          <torusGeometry args={[1.65, 0.18, 16, 48]} />
          <meshStandardMaterial color="#C8A068" roughness={0.28} metalness={0.92} />
        </mesh>
      </group>

      {/* Directional Architectural Campus Road Signs */}
      {[
        { pos: [19.8, 0, 77.5] as [number, number, number], rotY: -Math.PI * 0.18, tex: assets.signToGallery },
        { pos: [10.6, 0, 34.8] as [number, number, number], rotY: -Math.PI * 0.42, tex: assets.signDropoff },
        { pos: [11.5, 0, 84.5] as [number, number, number], rotY: 0, tex: assets.signParking },
      ].map((s, i) => (
        <group key={i} position={s.pos} rotation={[0, s.rotY, 0]}>
          <mesh position={[-0.9, 1.35, 0]}>
            <cylinderGeometry args={[0.045, 0.055, 2.7, 8]} />
            <meshStandardMaterial color="#1A1918" roughness={0.42} metalness={0.82} />
          </mesh>
          <mesh position={[0.9, 1.35, 0]}>
            <cylinderGeometry args={[0.045, 0.055, 2.7, 8]} />
            <meshStandardMaterial color="#1A1918" roughness={0.42} metalness={0.82} />
          </mesh>
          <mesh position={[0, 2.25, 0.04]} castShadow>
            <boxGeometry args={[2.35, 1.02, 0.08]} />
            <meshStandardMaterial map={s.tex} roughness={0.46} metalness={0.14} />
          </mesh>
        </group>
      ))}

      {/* Photorealistic Instanced Botanical Trees, Landscaped Gardens, Flowers, Benches & Lighting */}
      {showTrees && (
        <CampusTrees
          anisotropy={anisotropy}
          lodSplitDist={treeLodSplitDist}
          onProgress={onTreesProgress}
          onReady={onTreesReady}
        />
      )}
      {showGardens && (
        <CampusGardens
          anisotropy={anisotropy}
          onSelectSeatSpot={onSelectSeatSpot}
          onProgress={onGardensProgress}
          onReady={onGardensReady}
        />
      )}
      <CampusLightingFixtures />
      <ParkFerrisWheel />

      {/* Progressive secondary outdoor systems: mounted after frame 1 completes so initial entry never blocks */}
      {showBackgroundSystems && (
        <>
          {/* Living Outdoor Wildlife Ecosystem: Wild Birds, Butterflies & Jumping Underwater Koi */}
          <CampusWildlife
            listenerPosRef={activeListenerRef}
            qualityTier={qualityTier}
            anisotropy={anisotropy}
          />

          {/* Luxury Open-Air DJ Festival Venue */}
          <FestivalVenue
            currentTrackId={currentTrackId}
            isPlaying={isPlayingDJ}
            controllerName={controllerName}
            onInteractBooth={onInteractBooth}
            maxAnimRange={
              qualityTier === 'compatibility'
                ? 24
                : qualityTier === 'legacy'
                  ? 26
                  : qualityTier === 'performance'
                    ? 42
                    : qualityTier === 'balanced'
                      ? 58
                      : qualityTier === 'ultra'
                        ? 95
                        : 75
            }
          />
        </>
      )}
    </group>
  );
});
