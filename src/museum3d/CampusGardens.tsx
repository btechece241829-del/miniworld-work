import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import { isFestivalGround } from '../types/festivalLayout';
import { isNearParkPath, PARK_BINS, PARK_PATHS, PARK_SIGNS } from './parkLayout';
import { isWheelClearArea } from './ferrisWheelLayout';
import * as THREE from 'three';

const FLAG_NORMAL_SCALE = new THREE.Vector2(0.55, 0.55);
const SOIL_NORMAL_SCALE = new THREE.Vector2(0.75, 0.75);
import {
  AVENUE_CURVE,
  BROADLEAF_TREES,
  distanceToRoad,
  GARDEN_BENCH_SEAT_SPOTS,
  isInsideMuseumBuilding,
  OUTDOOR_BENCH_SPECS,
  ROAD_WIDTH,
  SIDEWALK_WIDTH,
} from './campusLayout';
import {
  createFlagstonePBR,
  createGraniteRockPBR,
  createSoilMulchPBR,
} from './campusTextures';
import { SeatSpot } from './floorplan';

interface CampusGardensProps {
  anisotropy?: number;
  onSelectSeatSpot?: (seat: SeatSpot) => void;
  onProgress?: (ratio: number) => void;
  onReady?: () => void;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Dilates RGB colors outward into transparent pixels (3 passes) so bilinear & mipmap
 * filtering never produces white/gray outlines on alpha-cutout flower/grass textures.
 */
function dilateAlphaEdges(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  const img = ctx.getImageData(0, 0, w, h);
  const src = img.data;
  const dst = new Uint8ClampedArray(src);
  const dirs = [
    [-1, 0], [1, 0], [0, -1], [0, 1],
    [-1, -1], [1, -1], [-1, 1], [1, 1],
  ];
  for (let pass = 0; pass < 3; pass++) {
    const readBuf = pass === 0 ? src : new Uint8ClampedArray(dst);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const idx = (y * w + x) * 4;
        if (readBuf[idx + 3] > 28) continue;
        let rS = 0;
        let gS = 0;
        let bS = 0;
        let c = 0;
        for (let k = 0; k < dirs.length; k++) {
          const nx = x + dirs[k][0];
          const ny = y + dirs[k][1];
          if (nx < 0 || nx >= w || ny < 0 || ny >= h) continue;
          const nIdx = (ny * w + nx) * 4;
          if (readBuf[nIdx + 3] > 28) {
            rS += readBuf[nIdx];
            gS += readBuf[nIdx + 1];
            bS += readBuf[nIdx + 2];
            c++;
          }
        }
        if (c > 0) {
          dst[idx] = Math.round(rS / c);
          dst[idx + 1] = Math.round(gS / c);
          dst[idx + 2] = Math.round(bS / c);
        }
      }
    }
  }
  img.data.set(dst);
  ctx.putImageData(img, 0, 0);
}

/**
 * Generates volumetric 3-plane star-rosette geometry anchored at y = 0 so flowers,
 * ferns, ornamental grasses, and meadow tufts read cleanly from every camera angle.
 */
function createStarRosetteGeo(w: number, h: number, tilt = 0.08): THREE.BufferGeometry {
  const planes = 3;
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i < planes; i++) {
    const yaw = (i / planes) * Math.PI;
    const cosY = Math.cos(yaw);
    const sinY = Math.sin(yaw);
    const hw = w * 0.5;
    const topLean = tilt * h;

    const verts: [number, number, number, number, number][] = [
      [-hw * cosY, 0, hw * sinY, 0, 0],
      [hw * cosY, 0, -hw * sinY, 1, 0],
      [hw * cosY + sinY * topLean, h, -hw * sinY + cosY * topLean, 1, 1],
      [-hw * cosY + sinY * topLean, h, hw * sinY + cosY * topLean, 0, 1],
    ];

    const base = i * 4;
    for (const [vx, vy, vz, u, v] of verts) {
      positions.push(vx, vy, vz);
      normals.push(0, 0.85, 0.4);
      uvs.push(u, v);
    }
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Generates high-detail 256x256 alpha-cutout botanical textures for flowers, ferns, and meadow grass.
 */
function createBotanicalCardTexture(
  kind: 'lavender' | 'hydrangea' | 'marigold' | 'crimson' | 'fern' | 'grass'
): THREE.CanvasTexture {
  const s = 256;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, s, s);

  const rng = mulberry32(kind.charCodeAt(0) * 997 + kind.length * 131);

  if (kind === 'grass') {
    for (let i = 0; i < 28; i++) {
      const bx = 46 + (i / 27) * 164 + (rng() - 0.5) * 8;
      const tipX = bx + (bx - 128) * 0.42 + (rng() - 0.5) * 24;
      const tipY = 24 + rng() * 92;
      const shade = Math.round(52 + rng() * 38);
      ctx.strokeStyle = `rgb(${Math.round(shade * 0.58)}, ${shade + 22}, ${Math.round(shade * 0.48)})`;
      ctx.lineWidth = 3.2 + rng() * 2.4;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(bx, 252);
      ctx.quadraticCurveTo((bx + tipX) * 0.5, (252 + tipY) * 0.52, tipX, tipY);
      ctx.stroke();
    }
  } else if (kind === 'fern') {
    for (let i = 0; i < 9; i++) {
      const ang = -0.95 + (i / 8) * 1.9;
      const len = 145 + rng() * 68;
      const ex = 128 + Math.sin(ang) * len;
      const ey = 248 - Math.cos(ang * 0.72) * len;
      ctx.strokeStyle = '#33592E';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(128, 250);
      ctx.quadraticCurveTo(128 + Math.sin(ang) * len * 0.42, 248 - len * 0.65, ex, ey);
      ctx.stroke();

      // Frond leaflets along stem
      for (let f = 0.22; f <= 0.96; f += 0.1) {
        const px = THREE.MathUtils.lerp(128, ex, f);
        const py = THREE.MathUtils.lerp(248, ey, Math.pow(f, 0.88));
        const leafW = (1 - f * 0.65) * 18;
        ctx.fillStyle = rng() > 0.5 ? '#3C6A36' : '#4C7C40';
        ctx.beginPath();
        ctx.ellipse(px - leafW * 0.7, py, leafW, 4.5, ang - 0.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.ellipse(px + leafW * 0.7, py, leafW, 4.5, ang + 0.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } else if (kind === 'lavender') {
    // Silver-sage stems & vertical violet flower spikes
    for (let i = 0; i < 13; i++) {
      const bx = 56 + (i / 12) * 144 + (rng() - 0.5) * 8;
      const tx = bx + (bx - 128) * 0.34;
      const ty = 26 + rng() * 56;
      ctx.strokeStyle = '#536D55';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.moveTo(128 + (bx - 128) * 0.35, 252);
      ctx.quadraticCurveTo(bx, 165, tx, ty);
      ctx.stroke();

      // Tiered lavender florets near top of spike
      for (let k = 0; k < 8; k++) {
        const u = k / 8;
        const fx = THREE.MathUtils.lerp(tx, bx, u * 0.28) + (rng() - 0.5) * 6;
        const fy = ty + u * 54;
        ctx.fillStyle = k % 2 === 0 ? '#7D67A8' : '#967EC4';
        ctx.beginPath();
        ctx.ellipse(fx, fy, 6.2 - u * 1.5, 4.4, rng() * 0.6, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } else {
    // Dense foliage mound + clustered flower heads (hydrangea / marigold / crimson dahlia)
    for (let i = 0; i < 34; i++) {
      const lx = 38 + rng() * 180;
      const ly = 96 + rng() * 146;
      ctx.fillStyle = rng() > 0.45 ? '#264927' : '#345D31';
      ctx.beginPath();
      ctx.ellipse(lx, ly, 16 + rng() * 10, 9 + rng() * 6, (rng() - 0.5) * 2.4, 0, Math.PI * 2);
      ctx.fill();
    }

    const palette =
      kind === 'hydrangea'
        ? ['#EFE6D8', '#E9C9CE', '#DFD3C3']
        : kind === 'marigold'
          ? ['#E49E2A', '#F2B83C', '#D67B1E']
          : ['#A82D3B', '#C6404E', '#8C1F2D'];

    const bloomCenters = [
      [82, 92], [134, 72], [176, 98], [104, 132], [156, 134], [64, 136], [192, 138],
    ];
    for (const [cx, cy] of bloomCenters) {
      const petalCount = kind === 'hydrangea' ? 11 : 8;
      for (let p = 0; p < petalCount; p++) {
        const px = cx + (rng() - 0.5) * 28;
        const py = cy + (rng() - 0.5) * 24;
        ctx.fillStyle = palette[p % palette.length];
        ctx.beginPath();
        ctx.arc(px, py, 7 + rng() * 5, 0, Math.PI * 2);
        ctx.fill();
      }
      if (kind !== 'hydrangea') {
        ctx.fillStyle = '#E8BE54';
        ctx.beginPath();
        ctx.arc(cx, cy, 4.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  dilateAlphaEdges(ctx, s, s);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates an organic flat-bottomed granite boulder geometry.
 */
function createBoulderGeo(seed: number, radius = 0.85): THREE.BufferGeometry {
  const geo = new THREE.IcosahedronGeometry(radius, 2);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const n =
      Math.sin(x * 2.9 + seed) * Math.cos(z * 2.7 - seed * 0.7) * 0.22 +
      Math.sin((x + y) * 5.2 + seed * 1.4) * 0.08;
    const scale = 1 + n;
    const ny = Math.max(-0.18 * radius, y * scale * 0.74);
    pos.setXYZ(i, x * scale, ny, z * scale);
  }
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Generates a curved UV-mapped flagstone pathway ribbon along waypoints.
 */
function buildFlagstonePathGeometry(
  points: [number, number][],
  width: number,
  segments = 36,
  yOffset = 0.022,
  lateralOffset = 0,
  pathId?: string
): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(
    points.map(([x, z]) => new THREE.Vector3(x, 0, z)),
    false,
    'catmullrom',
    0.45
  );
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
    const half = width * 0.5;

    positions.push(p.x + rx * (lateralOffset - half), yOffset, p.z + rz * (lateralOffset - half));
    positions.push(p.x + rx * (lateralOffset + half), yOffset, p.z + rz * (lateralOffset + half));
    normals.push(0, 1, 0, 0, 1, 0);

    const vCoord = (u * len) / 2.2;
    uvs.push(0, vCoord, 1, vCoord);

    if (i < segments && (!pathId || !isNearParkPath(p.x + rx * lateralOffset, p.z + rz * lateralOffset, 0.16, pathId))) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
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
 * Generates a natural rounded asymmetric soil/mulch flower bed ShapeGeometry with cobble border edge.
 */
function createOrganicBedGeo(rx: number, rz: number, seed: number): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  const steps = 28;
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    const wobble =
      1 +
      Math.sin(a * 3 + seed) * 0.11 +
      Math.cos(a * 5 - seed * 0.6) * 0.06;
    const x = Math.cos(a) * rx * wobble;
    const y = Math.sin(a) * rz * wobble;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.055,
    bevelEnabled: true,
    bevelThickness: 0.025,
    bevelSize: 0.04,
    bevelSegments: 2,
    curveSegments: 16,
  });
  geo.rotateX(-Math.PI / 2);
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

interface FlowerBedDef {
  id: string;
  x: number;
  z: number;
  rx: number;
  rz: number;
  rotY: number;
  seed: number;
  species: ('lavender' | 'hydrangea' | 'marigold' | 'crimson' | 'fern')[];
}

const FLOWER_BEDS: FlowerBedDef[] = [
  { id: 'cascade-bed', x: -10.2, z: 68.2, rx: 2.8, rz: 2.3, rotY: 0.3, seed: 1.2, species: ['fern', 'hydrangea', 'lavender'] },
  { id: 'south-east-bed', x: 8.8, z: 64.8, rx: 2.1, rz: 2.2, rotY: -0.4, seed: 2.7, species: ['lavender', 'hydrangea', 'marigold'] },
  { id: 'west-pool-bed', x: -13.6, z: 53.5, rx: 2.7, rz: 1.9, rotY: 0.25, seed: 3.9, species: ['fern', 'crimson', 'hydrangea'] },
  { id: 'sculpt-east-bed', x: 5.8, z: 53.5, rx: 2.3, rz: 2.5, rotY: -0.2, seed: 5.1, species: ['marigold', 'lavender', 'crimson'] },
  { id: 'west-court-bed', x: -29.2, z: 23.2, rx: 2.6, rz: 1.9, rotY: 0.15, seed: 6.4, species: ['hydrangea', 'lavender', 'fern'] },
  { id: 'east-court-bed', x: 29.2, z: 23.2, rx: 2.6, rz: 1.9, rotY: -0.15, seed: 7.3, species: ['lavender', 'marigold', 'hydrangea'] },
  { id: 'ticket-grove-bed', x: -15.6, z: 91.8, rx: 2.3, rz: 2.1, rotY: 0.45, seed: 8.8, species: ['hydrangea', 'crimson', 'lavender'] },
  { id: 'pavilion-bed', x: -4.2, z: 83.6, rx: 3.7, rz: 0.72, rotY: 0, seed: 9.5, species: ['lavender', 'marigold', 'hydrangea'] },
  { id: 'plaza-west-bed', x: -14.3, z: 12.6, rx: 4.5, rz: 0.74, rotY: 0, seed: 10.1, species: ['lavender', 'hydrangea'] },
  { id: 'plaza-east-bed', x: 14.3, z: 12.6, rx: 4.5, rz: 0.74, rotY: 0, seed: 11.4, species: ['lavender', 'hydrangea'] },
];

const GARDEN_PATH_LIGHTS: [number, number][] = ([
  [-8.5, 62.6], [-2.5, 64.6], [3.8, 67.2], [3.2, 73.2],
  [-3.2, 75.4], [-10.2, 74.6], [-11.6, 66.2],
  [-16.4, 57.2], [-10.8, 57.4],
  [-23.6, 17.6], [-27.8, 12.2],
  [23.6, 17.6], [27.8, 12.2],
  [-11.2, 89.8], [-14.2, 92.2],
  [1.9, 63.1], [-3.6, 62.2], [2.1, 67.3], [2.0, 73.1], [7.0, 77.6], [12.5, 73.4], [16.2, 69.4],
] as [number, number][]).filter(([x, z]) => !isNearParkPath(x, z, 0.18));

function ParkSign({ sign }: { sign: typeof PARK_SIGNS[number] }) {
  const face = useMemo(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 512; canvas.height = 192;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#242923'; ctx.fillRect(0, 0, 512, 192);
    ctx.strokeStyle = '#bc9c63'; ctx.lineWidth = 5; ctx.strokeRect(9, 9, 494, 174);
    ctx.fillStyle = '#f1e4c9'; ctx.font = 'bold 40px Georgia'; ctx.textAlign = 'center';
    ctx.fillText(sign.title, 256, 82, 465);
    ctx.fillStyle = '#cdbb96'; ctx.font = '23px Arial'; ctx.fillText(sign.subtitle, 256, 133, 460);
    const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
  }, [sign]);
  useEffect(() => () => face.dispose(), [face]);
  return <group position={[sign.x, 0, sign.z]} rotation={[0, sign.yaw, 0]}>
    <mesh position={[0, 0.045, 0]} receiveShadow><cylinderGeometry args={[0.22, 0.25, 0.09, 16]} /><meshStandardMaterial color="#49433b" /></mesh>
    <mesh position={[0, 0.8, 0]} castShadow><cylinderGeometry args={[0.045, 0.055, 1.6, 12]} /><meshStandardMaterial color="#34372f" metalness={0.65} roughness={0.4} /></mesh>
    <mesh position={[0, 1.45, 0]} castShadow><boxGeometry args={[1.25, 0.49, 0.09]} /><meshStandardMaterial color="#9c8053" metalness={0.65} roughness={0.4} /></mesh>
    <mesh position={[0, 1.45, 0.047]}><planeGeometry args={[1.19, 0.445]} /><meshStandardMaterial map={face} roughness={0.7} /></mesh>
    <mesh position={[0, 1.45, -0.047]} rotation={[0, Math.PI, 0]}><planeGeometry args={[1.19, 0.445]} /><meshStandardMaterial map={face} roughness={0.7} /></mesh>
  </group>;
}

function ParkBin({ x, z }: { x: number; z: number }) {
  return <group position={[x, 0, z]}>
    <mesh position={[0, 0.06, 0]} receiveShadow><cylinderGeometry args={[0.28, 0.3, 0.12, 20]} /><meshStandardMaterial color="#49443b" /></mesh>
    <mesh position={[0, 0.46, 0]} castShadow><cylinderGeometry args={[0.21, 0.2, 0.72, 20]} /><meshStandardMaterial color="#222820" metalness={0.45} roughness={0.5} /></mesh>
    {Array.from({ length: 12 }, (_, i) => {
      const a = i * Math.PI / 6;
      return <mesh key={i} position={[Math.cos(a) * 0.213, 0.46, Math.sin(a) * 0.213]} rotation={[0, -a, 0]}>
        <boxGeometry args={[0.035, 0.6, 0.075]} /><meshStandardMaterial color="#726044" metalness={0.5} roughness={0.55} />
      </mesh>;
    })}
    <mesh position={[0, 0.85, 0]}><cylinderGeometry args={[0.24, 0.24, 0.08, 20]} /><meshStandardMaterial color="#4e493b" metalness={0.6} /></mesh>
    <mesh position={[0, 0.893, 0]} rotation={[-Math.PI / 2, 0, 0]}><circleGeometry args={[0.13, 20]} /><meshStandardMaterial color="#101410" /></mesh>
  </group>;
}

/**
 * Interactive shaded outdoor teak & blackened-bronze garden bench matching OUTDOOR_BENCH_SPECS.
 */
function GardenTeakBench({
  x,
  z,
  rotY,
  seats,
  onSelectSeatSpot,
}: {
  x: number;
  z: number;
  rotY: number;
  seats: SeatSpot[];
  onSelectSeatSpot?: (seat: SeatSpot) => void;
}) {
  return (
    <group
      position={[x, 0, z]}
      rotation={[0, rotY, 0]}
      onClick={(e) => {
        if (!seats.length || !onSelectSeatSpot) return;
        e.stopPropagation();
        const localX = (e.point.x - x) * Math.cos(rotY) - (e.point.z - z) * Math.sin(rotY);
        onSelectSeatSpot(seats[localX < 0 ? 0 : 1] ?? seats[0]);
      }}
      onPointerOver={() => {
        if (seats.length && onSelectSeatSpot) document.body.style.cursor = 'pointer';
      }}
      onPointerOut={() => {
        if (seats.length && onSelectSeatSpot) document.body.style.cursor = 'auto';
      }}
    >
      {/* Grounded stone pad beneath bench legs */}
      <mesh position={[0, 0.015, 0]} receiveShadow>
        <boxGeometry args={[2.16, 0.03, 0.88]} />
        <meshStandardMaterial color="#38342F" roughness={0.84} />
      </mesh>

      {/* Blackened bronze side frames & armrests */}
      {[-0.86, 0, 0.86].map((lx, i) => (
        <mesh key={`leg-${i}`} position={[lx, 0.22, 0]}>
          <boxGeometry args={[0.055, 0.42, 0.56]} />
          <meshStandardMaterial color="#1D1C1A" roughness={0.38} metalness={0.84} />
        </mesh>
      ))}
      {[-0.9, 0.9].map((ax, i) => (
        <group key={`arm-${i}`} position={[ax, 0.54, 0.04]}>
          <mesh>
            <boxGeometry args={[0.065, 0.045, 0.56]} />
            <meshStandardMaterial color="#1D1C1A" roughness={0.36} metalness={0.84} />
          </mesh>
          <mesh position={[0, -0.18, -0.22]}>
            <boxGeometry args={[0.05, 0.34, 0.05]} />
            <meshStandardMaterial color="#1D1C1A" roughness={0.38} metalness={0.84} />
          </mesh>
        </group>
      ))}

      {/* 4 contoured oiled Burmese teak seat slats (top at y = 0.45m; outer slats cast main shadow) */}
      {[-0.19, -0.065, 0.065, 0.19].map((sz, i) => (
        <mesh key={`seat-${i}`} position={[0, 0.435, sz]} castShadow={i === 0 || i === 3} receiveShadow>
          <boxGeometry args={[1.82, 0.032, 0.1]} />
          <meshStandardMaterial color="#65462D" roughness={0.62} metalness={0.05} />
        </mesh>
      ))}

      {/* 3 gently reclined teak backrest slats along local +Z */}
      {[0.6, 0.72, 0.84].map((by, i) => (
        <mesh
          key={`back-${i}`}
          position={[0, by, 0.25 + i * 0.015]}
          rotation={[-0.14, 0, 0]}
          castShadow={i === 2}
        >
          <boxGeometry args={[1.82, 0.088, 0.028]} />
          <meshStandardMaterial color="#65462D" roughness={0.62} metalness={0.05} />
        </mesh>
      ))}
      {[-0.86, 0.86].map((px, i) => (
        <mesh key={`post-${i}`} position={[px, 0.65, 0.27]} rotation={[-0.14, 0, 0]}>
          <boxGeometry args={[0.05, 0.48, 0.05]} />
          <meshStandardMaterial color="#1D1C1A" roughness={0.38} metalness={0.84} />
        </mesh>
      ))}
    </group>
  );
}

export interface GardenFlowerAnchor {
  x: number;
  y: number;
  z: number;
  species: 'lavender' | 'hydrangea' | 'marigold' | 'crimson';
  bedId: string;
}

type BotanicalPlacementMap = Record<
  'lavender' | 'hydrangea' | 'marigold' | 'crimson' | 'fern' | 'grass',
  {
    x: number;
    y: number;
    z: number;
    scale: number;
    rotY: number;
    color: THREE.Color;
  }[]
>;

let cachedPlacements: { byKind: BotanicalPlacementMap; flowerAnchors: GardenFlowerAnchor[] } | null = null;

function computeGardenPlacementData() {
  if (cachedPlacements) return cachedPlacements;
  const rng = mulberry32(20261229);
  const byKind: BotanicalPlacementMap = {
    lavender: [],
    hydrangea: [],
    marigold: [],
    crimson: [],
    fern: [],
    grass: [],
  };
  const flowerAnchors: GardenFlowerAnchor[] = [];

  for (const bed of FLOWER_BEDS) {
    const count = Math.round(bed.rx * bed.rz * 6.4);
    const cosR = Math.cos(bed.rotY);
    const sinR = Math.sin(bed.rotY);
    for (let i = 0; i < count; i++) {
      const a = rng() * Math.PI * 2;
      const r = Math.sqrt(rng()) * 0.86;
      const lx = Math.cos(a) * bed.rx * r;
      const lz = Math.sin(a) * bed.rz * r;
      const wx = bed.x + lx * cosR - lz * sinR;
      const wz = bed.z + lx * sinR + lz * cosR;
      const species = bed.species[Math.floor(rng() * bed.species.length)];
      const shade = 0.84 + rng() * 0.3;
      const scale = 0.72 + rng() * 0.52;
      const rotY = rng() * Math.PI * 2;
      byKind[species].push({
        x: wx,
        y: 0.05,
        z: wz,
        scale,
        rotY,
        color: new THREE.Color(shade, shade, shade),
      });
      if (species !== 'fern') {
        flowerAnchors.push({
          x: wx + Math.cos(rotY) * 0.05 * scale,
          y: 0.05 + 0.33 * scale,
          z: wz + Math.sin(rotY) * 0.05 * scale,
          species,
          bedId: bed.id,
        });
      }
    }
  }

  for (const tree of BROADLEAF_TREES) {
    if (Math.abs(tree.x) > 48 || tree.z < -34 || tree.z > 108) continue;
    const tufts = 2 + Math.floor(rng() * 3);
    for (let k = 0; k < tufts; k++) {
      const a = rng() * Math.PI * 2;
      const dist = 0.9 + rng() * 1.4;
      const fx = tree.x + Math.cos(a) * dist;
      const fz = tree.z + Math.sin(a) * dist;
      if (isNearParkPath(fx, fz, 0.6)) continue;
      if (isFestivalGround(fx, fz, 0.8)) continue;
      if (distanceToRoad(fx, fz) < ROAD_WIDTH * 0.5 + SIDEWALK_WIDTH + 0.6) continue;
      byKind.fern.push({
        x: fx,
        y: 0,
        z: fz,
        scale: 0.68 + rng() * 0.45,
        rotY: rng() * Math.PI * 2,
        color: new THREE.Color(0.85 + rng() * 0.2, 0.9 + rng() * 0.2, 0.85),
      });
    }
  }

  const isClearTurf = (x: number, z: number): boolean => {
      if (isWheelClearArea(x, z, 0.4)) return false;
    if (isNearParkPath(x, z, 0.35)) return false;
    if (isFestivalGround(x, z, 0.8)) return false;
    if (isInsideMuseumBuilding(x, z)) return false;
    if (Math.abs(x) < 22.5 && z > 8.0 && z < 25.5) return false;
    if (Math.abs(x) < 16.0 && z >= 24.0 && z <= 34.5) return false;
    if (Math.abs(x) < 27.5 && z >= 78.5 && z <= 108.0) return false;
    if (Math.hypot(x - (-13.8), z - 56.8) < 2.9) return false;
    if (Math.hypot(x - (-29.0), z - 18.5) < 2.1) return false;
    if (x > 27.0 && x < 31.4 && z > 15.2 && z < 21.8) return false;
    if (x > -8.6 && x < 0.2 && z > 68.8 && z < 74.4) return false;
    if (Math.hypot(x - (-2.2), z - 56.5) < 3.8) return false;
    if (distanceToRoad(x, z) < ROAD_WIDTH * 0.5 + SIDEWALK_WIDTH + 0.65) return false;
    return true;
  };

  for (let attempt = 0; attempt < 3200 && byKind.grass.length < 1350; attempt++) {
    const focal = attempt < 950;
    const x = focal ? (rng() - 0.5) * 66 : (rng() - 0.5) * 105;
    const z = focal ? 10 + rng() * 82 : -28 + rng() * 136;
    if (!isClearTurf(x, z)) continue;
    if (rng() > 0.55 && Math.sin(x * 0.28 + Math.cos(z * 0.24) * 1.4) < -0.1) continue;
    const gTone = 0.72 + rng() * 0.42;
    byKind.grass.push({
      x,
      y: -0.02,
      z,
      scale: 0.7 + rng() * 0.75,
      rotY: rng() * Math.PI * 2,
      color: new THREE.Color(gTone * 0.9, gTone, gTone * 0.85),
    });
  }

  for (let i = 0; i < 180; i++) {
    const u = rng();
    const p = AVENUE_CURVE.getPointAt(u);
    const tan = AVENUE_CURVE.getTangentAt(u).normalize();
    const side = rng() > 0.5 ? 1 : -1;
    const dist = ROAD_WIDTH * 0.5 + SIDEWALK_WIDTH + 0.6 + rng() * 2.2;
    const gx = p.x + -tan.z * side * dist;
    const gz = p.z + tan.x * side * dist;
    if (!isClearTurf(gx, gz)) continue;
    const gTone = 0.76 + rng() * 0.36;
    byKind.grass.push({
      x: gx,
      y: -0.02,
      z: gz,
      scale: 0.75 + rng() * 0.65,
      rotY: rng() * Math.PI * 2,
      color: new THREE.Color(gTone * 0.92, gTone, gTone * 0.86),
    });
  }

  cachedPlacements = { byKind, flowerAnchors };
  return cachedPlacements;
}

export function getGardenFlowerAnchors(): GardenFlowerAnchor[] {
  return computeGardenPlacementData().flowerAnchors;
}

/**
 * Photorealistic outdoor gardens: meandering flagstone paths, sculpted soil & mulch flower beds,
 * wind-swaying seasonal blooms & 3D meadow grass tufts, mossy granite boulders,
 * interactive shaded teak benches, and warm architectural pathway lighting.
 */
export const CampusGardens = memo(function CampusGardens({
  anisotropy = 8,
  onSelectSeatSpot,
  onProgress,
  onReady,
}: CampusGardensProps) {
  const initAnisotropyRef = useRef(anisotropy);
  const lockedAnisotropy = initAnisotropyRef.current;
  const onProgressRef = useRef(onProgress);
  const onReadyRef = useRef(onReady);
  onProgressRef.current = onProgress;
  onReadyRef.current = onReady;
  const windUniforms = useMemo(() => ({ uTime: { value: 0 } }), []);

  type HardscapeAssets = {
    soilPbr: ReturnType<typeof createSoilMulchPBR>;
    flagPbr: ReturnType<typeof createFlagstonePBR>;
    rockPbr: ReturnType<typeof createGraniteRockPBR>;
    flagPaths: THREE.BufferGeometry[];
    flagEdges: THREE.BufferGeometry[];
    bedGeos: THREE.BufferGeometry[];
    boulderGeos: THREE.BufferGeometry[];
  };
  type BotanicalAssets = {
    flowerGeo: THREE.BufferGeometry;
    fernGeo: THREE.BufferGeometry;
    grassGeo: THREE.BufferGeometry;
    materials: {
      lavender: THREE.MeshStandardMaterial;
      hydrangea: THREE.MeshStandardMaterial;
      marigold: THREE.MeshStandardMaterial;
      crimson: THREE.MeshStandardMaterial;
      fern: THREE.MeshStandardMaterial;
      grass: THREE.MeshStandardMaterial;
    };
  };
  type PlacementsData = ReturnType<typeof computeGardenPlacementData>['byKind'];

  const [hardscape, setHardscape] = useState<HardscapeAssets | null>(null);
  const [botanical, setBotanical] = useState<BotanicalAssets | null>(null);
  const [placements, setPlacements] = useState<PlacementsData | null>(null);

  useEffect(() => {
    let cancelled = false;
    let rafId = 0;
    let timerId = 0;
    const disposables: { dispose: () => void }[] = [];
    const track = <T extends { dispose: () => void }>(item: T): T => {
      disposables.push(item);
      return item;
    };

    const scheduleNext = (fn: () => void) => {
      timerId = window.setTimeout(() => {
        rafId = window.requestAnimationFrame(() => {
          if (!cancelled) fn();
        });
      }, 0);
    };

    const steps: (() => void)[] = [
      () => {
        const soilPbr = track(createSoilMulchPBR(lockedAnisotropy));
        const flagPbr = track(createFlagstonePBR(lockedAnisotropy));
        const rockPbr = track(createGraniteRockPBR(lockedAnisotropy));
        const flagPaths = [
          ...PARK_PATHS.map((path, i) => buildFlagstonePathGeometry(path.points, path.width, 80, 0.022 + i * 0.002)),
          buildFlagstonePathGeometry(
            [[-18.8, 20.6], [-23.8, 18.0], [-26.2, 15.2], [-27.6, 12.8]],
            1.4,
            20
          ),
          buildFlagstonePathGeometry(
            [[18.8, 20.6], [23.8, 18.0], [26.2, 15.2], [27.5, 13.0]],
            1.4,
            20
          ),
          buildFlagstonePathGeometry(
            [[-7.6, 89.0], [-11.0, 89.4], [-14.2, 91.6]],
            1.45,
            16
          ),
        ].map(track);
        const flagEdges = PARK_PATHS.flatMap((path, i) => [-1, 1].map(side =>
          track(buildFlagstonePathGeometry(path.points, 0.08, 80, 0.029 + i * 0.002, side * (path.width / 2 - 0.04), path.id))
        ));
        const bedGeos = FLOWER_BEDS.map((b) => track(createOrganicBedGeo(b.rx, b.rz, b.seed)));
        const boulderGeos = [
          createBoulderGeo(1.1, 0.92),
          createBoulderGeo(2.8, 0.68),
          createBoulderGeo(4.4, 0.54),
          createBoulderGeo(6.9, 0.78),
        ].map(track);
        setHardscape({ soilPbr, flagPbr, rockPbr, flagPaths, flagEdges, bedGeos, boulderGeos });
        onProgressRef.current?.(0.36);
      },
      () => {
        const cardTextures = {
          lavender: track(createBotanicalCardTexture('lavender')),
          hydrangea: track(createBotanicalCardTexture('hydrangea')),
          marigold: track(createBotanicalCardTexture('marigold')),
          crimson: track(createBotanicalCardTexture('crimson')),
          fern: track(createBotanicalCardTexture('fern')),
          grass: track(createBotanicalCardTexture('grass')),
        };
        const flowerGeo = track(createStarRosetteGeo(0.56, 0.52, 0.07));
        const fernGeo = track(createStarRosetteGeo(0.76, 0.62, 0.12));
        const grassGeo = track(createStarRosetteGeo(0.54, 0.34, 0.09));

        const makeBotanicalMat = (tex: THREE.CanvasTexture, amp: number, key: string) => {
          const mat = new THREE.MeshStandardMaterial({
            map: tex,
            alphaTest: 0.34,
            side: THREE.DoubleSide,
            roughness: 0.82,
            metalness: 0.02,
          });
          mat.customProgramCacheKey = () => key;
          mat.onBeforeCompile = (shader) => {
            shader.uniforms.uTime = windUniforms.uTime;
            shader.vertexShader = shader.vertexShader
              .replace(
                '#include <common>',
                `#include <common>
                 uniform float uTime;`
              )
              .replace(
                '#include <begin_vertex>',
                `#include <begin_vertex>
                 vec4 wM = modelMatrix * instanceMatrix * vec4(transformed, 1.0);
                 float swayW = clamp(position.y * 1.9, 0.0, 1.0);
                 float breeze = sin(uTime * 1.55 + wM.x * 0.45 + wM.z * 0.38) * 0.65
                              + cos(uTime * 2.4 + wM.x * 0.85) * 0.35;
                 transformed.x += breeze * swayW * swayW * ${amp.toFixed(4)};
                 transformed.z += sin(uTime * 1.3 + wM.z * 0.52) * swayW * swayW * ${(amp * 0.7).toFixed(4)};`
              );
          };
          return track(mat);
        };

        const materials = {
          lavender: makeBotanicalMat(cardTextures.lavender, 0.075, 'galerie-flora-lav'),
          hydrangea: makeBotanicalMat(cardTextures.hydrangea, 0.048, 'galerie-flora-hyd'),
          marigold: makeBotanicalMat(cardTextures.marigold, 0.062, 'galerie-flora-mar'),
          crimson: makeBotanicalMat(cardTextures.crimson, 0.055, 'galerie-flora-cri'),
          fern: makeBotanicalMat(cardTextures.fern, 0.085, 'galerie-flora-fer'),
          grass: makeBotanicalMat(cardTextures.grass, 0.095, 'galerie-flora-gra'),
        };
        setBotanical({ flowerGeo, fernGeo, grassGeo, materials });
        onProgressRef.current?.(0.72);
      },
      () => {
        setPlacements(computeGardenPlacementData().byKind);
        onProgressRef.current?.(1.0);
        onReadyRef.current?.();
      },
    ];

    let idx = 0;
    const runNext = () => {
      if (cancelled || idx >= steps.length) return;
      steps[idx++]();
      if (idx < steps.length) {
        scheduleNext(runNext);
      }
    };
    scheduleNext(runNext);

    return () => {
      cancelled = true;
      window.clearTimeout(timerId);
      window.cancelAnimationFrame(rafId);
      for (const item of disposables) {
        item.dispose();
      }
    };
  }, [lockedAnisotropy, windUniforms]);

  const lavRef = useRef<THREE.InstancedMesh>(null);
  const hydRef = useRef<THREE.InstancedMesh>(null);
  const marRef = useRef<THREE.InstancedMesh>(null);
  const criRef = useRef<THREE.InstancedMesh>(null);
  const ferRef = useRef<THREE.InstancedMesh>(null);
  const graRef = useRef<THREE.InstancedMesh>(null);
  const lightPoleRef = useRef<THREE.InstancedMesh>(null);
  const lightCapRef = useRef<THREE.InstancedMesh>(null);
  const lightGlowRef = useRef<THREE.InstancedMesh>(null);

  useEffect(() => {
    const dummy = new THREE.Object3D();
    if (lightPoleRef.current && lightCapRef.current && lightGlowRef.current) {
      GARDEN_PATH_LIGHTS.forEach(([x, z], i) => {
        dummy.position.set(x, 0.28, z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        lightPoleRef.current!.setMatrixAt(i, dummy.matrix);

        dummy.position.set(x, 0.56, z);
        dummy.updateMatrix();
        lightCapRef.current!.setMatrixAt(i, dummy.matrix);

        dummy.position.set(x, 0.5, z);
        dummy.updateMatrix();
        lightGlowRef.current!.setMatrixAt(i, dummy.matrix);
      });
      lightPoleRef.current.instanceMatrix.needsUpdate = true;
      lightCapRef.current.instanceMatrix.needsUpdate = true;
      lightGlowRef.current.instanceMatrix.needsUpdate = true;
    }
  }, []);

  useEffect(() => {
    if (!placements || !botanical) return;
    const dummy = new THREE.Object3D();
    const fill = (
      mesh: THREE.InstancedMesh | null,
      items: typeof placements.lavender
    ) => {
      if (!mesh) return;
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        dummy.position.set(it.x, it.y, it.z);
        dummy.rotation.set(0, it.rotY, 0);
        dummy.scale.set(it.scale, it.scale, it.scale);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
        mesh.setColorAt(i, it.color);
      }
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.computeBoundingSphere();
    };

    fill(lavRef.current, placements.lavender);
    fill(hydRef.current, placements.hydrangea);
    fill(marRef.current, placements.marigold);
    fill(criRef.current, placements.crimson);
    fill(ferRef.current, placements.fern);
    fill(graRef.current, placements.grass);
  }, [placements, botanical]);

  useFrame((state) => {
    windUniforms.uTime.value = state.clock.elapsedTime;
  });

  // Decorative natural boulder formations around water features & garden bends
  const boulderGroups = [
    // Cascade upper rockery ([-10.5, 69.5])
    { x: -11.0, y: 0.1, z: 68.7, rot: 0.4, scale: 1.05, geoIdx: 0 },
    { x: -10.0, y: 0.08, z: 68.6, rot: 1.7, scale: 0.92, geoIdx: 1 },
    { x: -11.2, y: 0.06, z: 69.9, rot: 2.8, scale: 0.85, geoIdx: 3 },
    // Reflecting Pool East decorative rock cluster ([5.2, 69.5])
    { x: 5.2, y: 0.08, z: 69.5, rot: 0.9, scale: 1.02, geoIdx: 0 },
    { x: 4.4, y: 0.06, z: 69.1, rot: 2.2, scale: 0.78, geoIdx: 1 },
    { x: 5.8, y: 0.04, z: 70.1, rot: 4.0, scale: 0.7, geoIdx: 2 },
    // West Garden Circular Pool shore rock cluster ([-16.8, 53.5])
    { x: -16.8, y: 0.08, z: 53.5, rot: 1.3, scale: 0.98, geoIdx: 3 },
    { x: -16.1, y: 0.05, z: 54.1, rot: 3.1, scale: 0.76, geoIdx: 1 },
    { x: -17.3, y: 0.04, z: 52.9, rot: 5.0, scale: 0.68, geoIdx: 2 },
  ];

  return (
    <group>
      {/* Curved Natural Flagstone Garden Pathways, Soil Beds & Granite Boulders */}
      {hardscape && (
        <>
          {hardscape.flagPaths.map((geo, idx) => (
            <mesh key={`fp-${idx}`} geometry={geo} receiveShadow>
              <meshStandardMaterial
                map={hardscape.flagPbr.map}
                normalMap={hardscape.flagPbr.normalMap}
                roughnessMap={hardscape.flagPbr.roughnessMap}
                normalScale={FLAG_NORMAL_SCALE}
                roughness={0.82}
                metalness={0.04}
              />
            </mesh>
          ))}
          {hardscape.flagEdges.map((geo, idx) => <mesh key={`edge-${idx}`} geometry={geo} receiveShadow>
            <meshStandardMaterial color="#817969" roughness={0.85} />
          </mesh>)}

          {FLOWER_BEDS.map((bed, idx) => (
            <mesh
              key={bed.id}
              geometry={hardscape.bedGeos[idx]}
              position={[bed.x, 0, bed.z]}
              rotation={[0, bed.rotY, 0]}
              receiveShadow
            >
              <meshStandardMaterial
                map={hardscape.soilPbr.map}
                normalMap={hardscape.soilPbr.normalMap}
                roughnessMap={hardscape.soilPbr.roughnessMap}
                normalScale={SOIL_NORMAL_SCALE}
                roughness={0.94}
                metalness={0.0}
              />
            </mesh>
          ))}

          {boulderGroups.map((b, i) => (
            <mesh
              key={`bldr-${i}`}
              geometry={hardscape.boulderGeos[b.geoIdx]}
              position={[b.x, b.y, b.z]}
              rotation={[0, b.rot, 0]}
              scale={[b.scale, b.scale, b.scale]}
              castShadow
              receiveShadow
            >
              <meshStandardMaterial
                map={hardscape.rockPbr.map}
                normalMap={hardscape.rockPbr.normalMap}
                roughnessMap={hardscape.rockPbr.roughnessMap}
                roughness={0.84}
                metalness={0.04}
              />
            </mesh>
          ))}
        </>
      )}

      {/* Instanced Wind-Animated Seasonal Flowers, Ferns & 3D Meadow Grass Tufts */}
      {botanical && placements && (
        <>
          {placements.lavender.length > 0 && (
            <instancedMesh
              ref={lavRef}
              args={[botanical.flowerGeo, botanical.materials.lavender, placements.lavender.length]}
            />
          )}
          {placements.hydrangea.length > 0 && (
            <instancedMesh
              ref={hydRef}
              args={[botanical.flowerGeo, botanical.materials.hydrangea, placements.hydrangea.length]}
            />
          )}
          {placements.marigold.length > 0 && (
            <instancedMesh
              ref={marRef}
              args={[botanical.flowerGeo, botanical.materials.marigold, placements.marigold.length]}
            />
          )}
          {placements.crimson.length > 0 && (
            <instancedMesh
              ref={criRef}
              args={[botanical.flowerGeo, botanical.materials.crimson, placements.crimson.length]}
            />
          )}
          {placements.fern.length > 0 && (
            <instancedMesh
              ref={ferRef}
              args={[botanical.fernGeo, botanical.materials.fern, placements.fern.length]}
            />
          )}
          {placements.grass.length > 0 && (
            <instancedMesh
              ref={graRef}
              args={[botanical.grassGeo, botanical.materials.grass, placements.grass.length]}
            />
          )}
        </>
      )}

      {/* Interactive Shaded Outdoor Teak & Bronze Park Benches */}
      {PARK_SIGNS.map(sign => <ParkSign key={sign.title} sign={sign} />)}
      {PARK_BINS.map(bin => <ParkBin key={`${bin.x},${bin.z}`} {...bin} />)}
      {OUTDOOR_BENCH_SPECS.map((b) => {
        const seatSpots = GARDEN_BENCH_SEAT_SPOTS.filter(s => s.id === `${b.id}-left` || s.id === `${b.id}-right`);
        return (
          <GardenTeakBench
            key={b.id}
            x={b.x}
            z={b.z}
            rotY={b.rotY}
            seats={seatSpots}
            onSelectSeatSpot={onSelectSeatSpot}
          />
        );
      })}

      {/* Warm Hooded Architectural Garden Path Lights */}
      <instancedMesh ref={lightPoleRef} args={[undefined, undefined, GARDEN_PATH_LIGHTS.length]} castShadow>
        <cylinderGeometry args={[0.032, 0.04, 0.56, 8]} />
        <meshStandardMaterial color="#1D1B18" roughness={0.42} metalness={0.82} />
      </instancedMesh>
      <instancedMesh ref={lightCapRef} args={[undefined, undefined, GARDEN_PATH_LIGHTS.length]}>
        <coneGeometry args={[0.14, 0.08, 12]} />
        <meshStandardMaterial color="#25221E" roughness={0.38} metalness={0.85} />
      </instancedMesh>
      <instancedMesh ref={lightGlowRef} args={[undefined, undefined, GARDEN_PATH_LIGHTS.length]}>
        <cylinderGeometry args={[0.06, 0.06, 0.07, 10]} />
        <meshStandardMaterial color="#FFF4DC" emissive="#FFD28E" emissiveIntensity={1.55} toneMapped={false} />
      </instancedMesh>
    </group>
  );
});
