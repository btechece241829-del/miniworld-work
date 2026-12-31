import { memo, useCallback, useEffect, useRef, useState } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import {
  BirdPerchPoint,
  BROADLEAF_TREES,
  CYPRESS_TREES,
  SHRUB_INSTANCES,
  TreeInstanceData,
} from './campusLayout';

interface CampusTreesProps {
  anisotropy?: number;
  lodSplitDist?: number;
  onProgress?: (ratio: number) => void;
  onReady?: () => void;
}

const DEFAULT_LOD_SPLIT_DIST = 42;
const CAMERA_REBUCKET_THRESHOLD = 4.0;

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

function hash2(x: number, y: number): number {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

/**
 * Dilates non-transparent RGB into adjacent transparent pixels so bilinear / mipmap filtering
 * never produces gray or pale halos around alpha-tested leaf edges.
 */
function dilateAlphaEdges(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  const img = ctx.getImageData(0, 0, w, h);
  const src = img.data;
  const dst = new Uint8ClampedArray(src);
  const offsets = [
    [-1, 0],
    [1, 0],
    [0, -1],
    [0, 1],
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ];

  for (let pass = 0; pass < 3; pass++) {
    const readBuf = pass === 0 ? src : new Uint8ClampedArray(dst);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const idx = (y * w + x) * 4;
        if (readBuf[idx + 3] > 28) continue;
        let rSum = 0;
        let gSum = 0;
        let bSum = 0;
        let count = 0;
        for (let k = 0; k < offsets.length; k++) {
          const nx = x + offsets[k][0];
          const ny = y + offsets[k][1];
          if (nx < 0 || nx >= w || ny < 0 || ny >= h) continue;
          const nIdx = (ny * w + nx) * 4;
          if (readBuf[nIdx + 3] > 28) {
            rSum += readBuf[nIdx];
            gSum += readBuf[nIdx + 1];
            bSum += readBuf[nIdx + 2];
            count++;
          }
        }
        if (count > 0) {
          dst[idx] = Math.round(rSum / count);
          dst[idx + 1] = Math.round(gSum / count);
          dst[idx + 2] = Math.round(bSum / count);
        }
      }
    }
  }
  img.data.set(dst);
  ctx.putImageData(img, 0, 0);
}

/**
 * High-detail deeply furrowed tree bark PBR textures (albedo + tangent-space normal + roughness).
 */
function createBarkPBR(anisotropy: number, style: 'furrowed' | 'birch' = 'furrowed') {
  const s = 512;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d')!;

  const rC = document.createElement('canvas');
  rC.width = s;
  rC.height = s;
  const rCtx = rC.getContext('2d')!;

  const nC = document.createElement('canvas');
  nC.width = s;
  nC.height = s;
  const nCtx = nC.getContext('2d')!;

  const img = ctx.createImageData(s, s);
  const rImg = rCtx.createImageData(s, s);
  const heights = new Float32Array(s * s);

  for (let y = 0; y < s; y++) {
    for (let x = 0; x < s; x++) {
      const u = x / s;
      const v = y / s;
      const micro = hash2(x * 0.65, y * 0.35);

      if (style === 'birch') {
        // Horizontal papery birch / hornbeam bark bands with dark corky lenticel streaks
        const band = Math.sin(v * Math.PI * 18 + Math.sin(u * Math.PI * 4) * 0.6) * 0.5 + 0.5;
        const lenticel =
          hash2(Math.floor(x * 0.06), Math.floor(y * 0.55)) > 0.82 &&
          Math.abs(Math.sin(u * Math.PI * 7 + y * 0.14)) > 0.45
            ? 1
            : 0;
        const hVal = 0.65 + band * 0.2 - lenticel * 0.45 + micro * 0.1;
        heights[y * s + x] = hVal;

        const baseR = lenticel ? 46 + micro * 16 : 112 + band * 26 + micro * 12;
        const baseG = lenticel ? 40 + micro * 14 : 104 + band * 24 + micro * 12;
        const baseB = lenticel ? 34 + micro * 12 : 92 + band * 20 + micro * 10;

        const i = (y * s + x) * 4;
        img.data[i] = Math.min(165, Math.max(24, baseR));
        img.data[i + 1] = Math.min(155, Math.max(20, baseG));
        img.data[i + 2] = Math.min(142, Math.max(18, baseB));
        img.data[i + 3] = 255;

        const rough = Math.min(248, Math.max(175, Math.round(215 - band * 25 + lenticel * 25)));
        rImg.data[i] = rough;
        rImg.data[i + 1] = rough;
        rImg.data[i + 2] = rough;
        rImg.data[i + 3] = 255;
      } else {
        // Braided vertical bark fissures + subtle pale sage lichen flecks
        const warp = Math.sin(v * Math.PI * 6 + u * Math.PI * 4) * 0.035;
        const ridge1 = Math.sin((u + warp) * Math.PI * 24) * 0.5 + 0.5;
        const ridge2 = Math.sin((u - warp * 0.7) * Math.PI * 46 + v * 6.0) * 0.5 + 0.5;
        const flake = hash2(Math.floor(x * 0.25), Math.floor(y * 0.08));
        const height =
          Math.pow(ridge1 * 0.65 + ridge2 * 0.35, 1.35) * 0.75 + micro * 0.17 + flake * 0.08;
        heights[y * s + x] = height;

        const lichen = flake > 0.87 && height > 0.65 ? (flake - 0.87) * 5.0 : 0;
        const baseR = 44 + height * 46 + micro * 10 + lichen * 18;
        const baseG = 35 + height * 38 + micro * 8 + lichen * 28;
        const baseB = 28 + height * 30 + micro * 7 + lichen * 14;

        const i = (y * s + x) * 4;
        img.data[i] = Math.min(130, Math.max(16, baseR));
        img.data[i + 1] = Math.min(120, Math.max(14, baseG));
        img.data[i + 2] = Math.min(105, Math.max(12, baseB));
        img.data[i + 3] = 255;

        const rough = Math.min(250, Math.max(195, Math.round(245 - height * 34 + micro * 16)));
        rImg.data[i] = rough;
        rImg.data[i + 1] = rough;
        rImg.data[i + 2] = rough;
        rImg.data[i + 3] = 255;
      }
    }
  }

  ctx.putImageData(img, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  // Tangent-space normal map from bark ridge heights
  const nOut = nCtx.createImageData(s, s);
  const strength = style === 'birch' ? 1.8 : 2.6;
  for (let y = 0; y < s; y++) {
    const y0 = (y - 1 + s) % s;
    const y1 = (y + 1) % s;
    for (let x = 0; x < s; x++) {
      const x0 = (x - 1 + s) % s;
      const x1 = (x + 1) % s;
      const dx = (heights[y * s + x1] - heights[y * s + x0]) * strength;
      const dy = (heights[y1 * s + x] - heights[y0 * s + x]) * strength;
      const invLen = 1 / Math.sqrt(dx * dx + dy * dy + 1);
      const i = (y * s + x) * 4;
      nOut.data[i] = Math.round((-dx * invLen * 0.5 + 0.5) * 255);
      nOut.data[i + 1] = Math.round((-dy * invLen * 0.5 + 0.5) * 255);
      nOut.data[i + 2] = Math.round((invLen * 0.5 + 0.5) * 255);
      nOut.data[i + 3] = 255;
    }
  }
  nCtx.putImageData(nOut, 0, 0);

  const map = new THREE.CanvasTexture(c);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = Math.min(8, anisotropy);
  map.needsUpdate = true;

  const roughnessMap = new THREE.CanvasTexture(rC);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.anisotropy = Math.min(4, anisotropy);
  roughnessMap.needsUpdate = true;

  const normalMap = new THREE.CanvasTexture(nC);
  normalMap.wrapS = THREE.RepeatWrapping;
  normalMap.wrapT = THREE.RepeatWrapping;
  normalMap.anisotropy = Math.min(4, anisotropy);
  normalMap.needsUpdate = true;

  return { map, roughnessMap, normalMap };
}

/**
 * Draws a single detailed botanical leaf (oak-lobed, linden-cordate, birch-serrated, or laurel-ovate)
 * with central midrib and veins.
 */
function drawBotanicalLeaf(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  angle: number,
  length: number,
  width: number,
  species: 'oak' | 'linden' | 'birch' | 'laurel',
  tone: number
) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);

  // Natural muted chlorophyll variation (deep olive, forest sage, warm sunlit moss)
  const rBase =
    species === 'birch'
      ? Math.round(104 + tone * 38)
      : Math.round(88 + tone * 34);
  const gBase =
    species === 'birch'
      ? Math.round(138 + tone * 38)
      : Math.round(132 + tone * 38);
  const bBase =
    species === 'birch'
      ? Math.round(70 + tone * 20)
      : Math.round(74 + tone * 22);
  const rTip = Math.min(220, rBase + 26);
  const gTip = Math.min(235, gBase + 28);
  const bTip = Math.min(185, bBase + 16);

  const grad = ctx.createLinearGradient(0, 0, 0, -length);
  grad.addColorStop(
    0,
    `rgb(${Math.round(rBase * 0.78)}, ${Math.round(gBase * 0.8)}, ${Math.round(bBase * 0.78)})`
  );
  grad.addColorStop(0.55, `rgb(${rBase}, ${gBase}, ${bBase})`);
  grad.addColorStop(1, `rgb(${rTip}, ${gTip}, ${bTip})`);

  // Fine woody petiole stem
  ctx.strokeStyle = 'rgba(84, 72, 48, 0.95)';
  ctx.lineWidth = Math.max(1.5, width * 0.08);
  ctx.beginPath();
  ctx.moveTo(0, length * 0.14);
  ctx.lineTo(0, 0);
  ctx.stroke();

  ctx.fillStyle = grad;
  ctx.beginPath();
  if (species === 'oak') {
    // Lobed white oak silhouette
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(-width * 0.25, -length * 0.12, -width * 0.56, -length * 0.2, -width * 0.44, -length * 0.34);
    ctx.bezierCurveTo(-width * 0.28, -length * 0.41, -width * 0.68, -length * 0.48, -width * 0.56, -length * 0.64);
    ctx.bezierCurveTo(-width * 0.34, -length * 0.72, -width * 0.52, -length * 0.82, -width * 0.26, -length * 0.92);
    ctx.quadraticCurveTo(0, -length * 1.04, width * 0.26, -length * 0.92);
    ctx.bezierCurveTo(width * 0.52, -length * 0.82, width * 0.34, -length * 0.72, width * 0.56, -length * 0.64);
    ctx.bezierCurveTo(width * 0.68, -length * 0.48, width * 0.28, -length * 0.41, width * 0.44, -length * 0.34);
    ctx.bezierCurveTo(width * 0.56, -length * 0.2, width * 0.25, -length * 0.12, 0, 0);
  } else if (species === 'linden') {
    // Cordate / serrated linden silhouette
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(-width * 0.62, length * 0.04, -width * 0.68, -length * 0.42, -width * 0.32, -length * 0.76);
    ctx.quadraticCurveTo(-width * 0.1, -length * 0.94, 0, -length);
    ctx.quadraticCurveTo(width * 0.1, -length * 0.94, width * 0.32, -length * 0.76);
    ctx.bezierCurveTo(width * 0.68, -length * 0.42, width * 0.62, length * 0.04, 0, 0);
  } else if (species === 'birch') {
    // Tapered triangular-ovate birch/hornbeam leaf with crisp acuminate tip
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(-width * 0.66, -length * 0.08, -width * 0.48, -length * 0.48, -width * 0.2, -length * 0.76);
    ctx.lineTo(0, -length);
    ctx.lineTo(width * 0.2, -length * 0.76);
    ctx.bezierCurveTo(width * 0.48, -length * 0.48, width * 0.66, -length * 0.08, 0, 0);
  } else {
    // Glossy ovate boxwood / laurel leaf
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(-width * 0.58, -length * 0.2, -width * 0.54, -length * 0.72, 0, -length);
    ctx.bezierCurveTo(width * 0.54, -length * 0.72, width * 0.58, -length * 0.2, 0, 0);
  }
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = 'rgba(26, 42, 20, 0.42)';
  ctx.lineWidth = 1.2;
  ctx.stroke();

  ctx.strokeStyle = 'rgba(195, 215, 165, 0.34)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(0, -length * 0.04);
  ctx.lineTo(0, -length * 0.9);
  for (let v = 1; v <= 4; v++) {
    const vy = -length * (v * 0.19);
    const vw = width * (species === 'oak' ? 0.34 : 0.28) * (1 - v * 0.12);
    ctx.moveTo(0, vy);
    ctx.lineTo(-vw, vy - length * 0.1);
    ctx.moveTo(0, vy);
    ctx.lineTo(vw, vy - length * 0.1);
  }
  ctx.stroke();
  ctx.restore();
}

/**
 * Generates an alpha-tested multi-leaf twiglet cluster texture (zero opaque box look, rich silhouette).
 */
function createBroadleafSprigTexture(
  species: 'oak' | 'linden' | 'birch' | 'laurel',
  anisotropy: number
): THREE.CanvasTexture {
  const s = 512;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, s, s);

  const rng = mulberry32(
    species === 'oak' ? 1041 : species === 'linden' ? 2089 : species === 'birch' ? 4093 : 3077
  );

  // Woody central twig & forked side branchlets
  ctx.strokeStyle = species === 'birch' ? '#584B3E' : '#4B3A2A';
  ctx.lineCap = 'round';
  ctx.lineWidth = species === 'birch' ? 5 : 7;
  ctx.beginPath();
  ctx.moveTo(s * 0.5, s * 0.97);
  ctx.quadraticCurveTo(s * 0.48, s * 0.62, s * 0.51, s * 0.24);
  ctx.stroke();

  const subBranches = [
    [s * 0.49, s * 0.72, s * 0.24, s * 0.48],
    [s * 0.49, s * 0.64, s * 0.76, s * 0.42],
    [s * 0.50, s * 0.44, s * 0.28, s * 0.24],
    [s * 0.50, s * 0.40, s * 0.73, s * 0.21],
  ];
  ctx.lineWidth = 3.5;
  for (const [x0, y0, x1, y1] of subBranches) {
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
  }

  // Paint individual leaves around the twiglet forks so perimeter breaks up organically
  const leafCount = species === 'laurel' ? 36 : species === 'birch' ? 30 : 26;
  const leafScale = species === 'laurel' ? 0.72 : species === 'birch' ? 0.86 : 1.0;

  interface LeafSpec {
    x: number;
    y: number;
    angle: number;
    len: number;
    wid: number;
    tone: number;
  }
  const leaves: LeafSpec[] = [];
  for (let i = 0; i < leafCount; i++) {
    const t = i / (leafCount - 1);
    const branchPick = i % 5;
    let bx = s * 0.5;
    let by = s * (0.85 - t * 0.68);
    let baseAng = (i % 2 === 0 ? -1 : 1) * (0.35 + rng() * 0.65);

    if (branchPick === 1 || branchPick === 3) {
      const k = rng();
      bx = s * (0.5 - k * 0.29);
      by = s * (0.76 - t * 0.52);
      baseAng = -0.55 - rng() * 0.72;
    } else if (branchPick === 2 || branchPick === 4) {
      const k = rng();
      bx = s * (0.5 + k * 0.29);
      by = s * (0.76 - t * 0.52);
      baseAng = 0.55 + rng() * 0.72;
    } else if (t > 0.75) {
      baseAng = (rng() - 0.5) * 0.45;
    }

    leaves.push({
      x: bx + (rng() - 0.5) * 28,
      y: by + (rng() - 0.5) * 24,
      angle: baseAng,
      len: (98 + rng() * 44) * leafScale * (1.06 - t * 0.24),
      wid: (64 + rng() * 28) * leafScale * (1.04 - t * 0.2),
      tone: 0.2 + rng() * 0.8 * (0.55 + t * 0.45),
    });
  }

  // Sort darker interior leaves first, sunlit tips on top
  leaves.sort((a, b) => a.tone - b.tone);
  for (const lf of leaves) {
    drawBotanicalLeaf(ctx, lf.x, lf.y, lf.angle, lf.len, lf.wid, species, lf.tone);
  }

  dilateAlphaEdges(ctx, s, s);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, anisotropy);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates feathery ascending Mediterranean cypress foliage scale-spray texture.
 */
function createCypressFoliageTexture(anisotropy: number): THREE.CanvasTexture {
  const s = 512;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, s, s);

  const rng = mulberry32(7731);

  ctx.strokeStyle = '#3C2D20';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(s * 0.5, s * 0.96);
  ctx.lineTo(s * 0.5, s * 0.14);
  ctx.stroke();

  for (let i = 0; i < 150; i++) {
    const t = i / 149;
    const spread = (1 - t * 0.55) * s * 0.32;
    const cx = s * 0.5 + (rng() - 0.5) * spread * 1.45;
    const cy = s * (0.9 - t * 0.78);
    const angle = ((cx - s * 0.5) / (s * 0.32)) * 0.52 + (rng() - 0.5) * 0.3;
    const len = 32 + rng() * 34;
    const wid = 8 + rng() * 6;

    const shade = 0.32 + t * 0.5 + rng() * 0.28;
    const r = Math.round(52 + shade * 42);
    const g = Math.round(84 + shade * 58);
    const b = Math.round(50 + shade * 32);

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(angle);
    ctx.fillStyle = `rgb(${r}, ${g}, ${b})`;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(-wid, -len * 0.45, 0, -len);
    ctx.quadraticCurveTo(wid, -len * 0.45, 0, 0);
    ctx.fill();
    ctx.restore();
  }

  dilateAlphaEdges(ctx, s, s);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, anisotropy);
  tex.needsUpdate = true;
  return tex;
}

interface BranchTipAnchor {
  pos: THREE.Vector3;
  dir: THREE.Vector3;
  scale: number;
}

/**
 * Helper: appends a smoothly tapered, curved cylindrical branch along a 3D spline into raw typed arrays.
 */
function appendCurvedTube(
  positions: number[],
  normals: number[],
  uvs: number[],
  indices: number[],
  curve: THREE.CatmullRomCurve3,
  radiusStart: number,
  radiusEnd: number,
  tubularSegs: number,
  radialSegs: number,
  rootFluting = false,
  uvVScale = 2.0
) {
  const baseVertex = positions.length / 3;
  const frames = curve.computeFrenetFrames(tubularSegs, false);
  const p = new THREE.Vector3();
  const n = new THREE.Vector3();
  const b = new THREE.Vector3();
  const vPos = new THREE.Vector3();
  const vNorm = new THREE.Vector3();

  for (let i = 0; i <= tubularSegs; i++) {
    const t = i / tubularSegs;
    curve.getPointAt(t, p);
    n.copy(frames.normals[i]);
    b.copy(frames.binormals[i]);

    const radius = THREE.MathUtils.lerp(radiusStart, radiusEnd, Math.pow(t, 0.85));
    const rootFlare = rootFluting ? Math.exp(-t * 9.5) * radiusStart * 0.58 : 0;

    for (let j = 0; j <= radialSegs; j++) {
      const phi = (j / radialSegs) * Math.PI * 2;
      const flute = rootFluting
        ? Math.sin(phi * 5 + 0.6) * Math.exp(-t * 8.0) * radiusStart * 0.22
        : 0;
      const rLocal = radius + rootFlare + flute;
      const cosP = Math.cos(phi);
      const sinP = Math.sin(phi);

      vNorm.set(0, 0, 0).addScaledVector(n, cosP).addScaledVector(b, sinP).normalize();
      vPos.copy(p).addScaledVector(vNorm, rLocal);

      positions.push(vPos.x, vPos.y, vPos.z);
      normals.push(vNorm.x, vNorm.y, vNorm.z);
      uvs.push(j / radialSegs, t * uvVScale);
    }
  }

  const stride = radialSegs + 1;
  for (let i = 0; i < tubularSegs; i++) {
    for (let j = 0; j < radialSegs; j++) {
      const a = baseVertex + i * stride + j;
      const c = baseVertex + (i + 1) * stride + j;
      const d = baseVertex + (i + 1) * stride + (j + 1);
      const e = baseVertex + i * stride + (j + 1);
      indices.push(a, e, c, e, d, c);
    }
  }
}

/**
 * Generates an organic multi-branch tree wood skeleton (root flare -> curved trunk -> scaffold limbs -> twigs)
 * and outputs terminal branch tip anchors for exact botanical foliage attachment.
 */
function buildSpeciesArchetype(
  species: 'oak' | 'linden' | 'birch' | 'cypress' | 'shrub',
  lod: 'lod0' | 'lod1'
): { woodGeo: THREE.BufferGeometry; foliageGeo: THREE.BufferGeometry; perchLocals: THREE.Vector3[] } {
  const rng = mulberry32(
    species === 'oak'
      ? 5011
      : species === 'linden'
        ? 6029
        : species === 'birch'
          ? 6577
          : species === 'cypress'
            ? 7043
            : 8081
  );

  const woodPos: number[] = [];
  const woodNorm: number[] = [];
  const woodUv: number[] = [];
  const woodIdx: number[] = [];
  const tipAnchors: BranchTipAnchor[] = [];
  const perchLocals: THREE.Vector3[] = [];

  if (species === 'cypress') {
    const trunkH = 6.6;
    const trunkCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, -0.08, 0),
      new THREE.Vector3(0.03, trunkH * 0.25, -0.02),
      new THREE.Vector3(-0.02, trunkH * 0.58, 0.03),
      new THREE.Vector3(0.01, trunkH * 0.92, 0),
    ]);
    appendCurvedTube(
      woodPos,
      woodNorm,
      woodUv,
      woodIdx,
      trunkCurve,
      0.16,
      0.03,
      7,
      lod === 'lod0' ? 9 : 6,
      true,
      3.2
    );

    const rings = lod === 'lod0' ? 16 : 9;
    for (let r = 0; r < rings; r++) {
      const t = r / (rings - 1);
      const y = 1.15 + t * 5.65;
      const profile = Math.sin(Math.pow(t, 0.65) * Math.PI * 0.94) * (1 - t * 0.52);
      const ringR = Math.max(0.14, 0.16 + profile * 0.72);
      const spokes = t > 0.85 ? 2 : lod === 'lod0' ? 4 : 3;
      for (let k = 0; k < spokes; k++) {
        const ang = (k / spokes) * Math.PI * 2 + r * 0.92 + (rng() - 0.5) * 0.25;
        const px = Math.cos(ang) * ringR * 0.72;
        const pz = Math.sin(ang) * ringR * 0.72;
        const dir = new THREE.Vector3(Math.cos(ang) * 0.35, 0.94, Math.sin(ang) * 0.35).normalize();
        tipAnchors.push({
          pos: new THREE.Vector3(px, y, pz),
          dir,
          scale: (0.65 + profile * 0.65) * (1.0 - t * 0.28),
        });
      }
    }
    tipAnchors.push({
      pos: new THREE.Vector3(0, 6.95, 0),
      dir: new THREE.Vector3(0, 1, 0),
      scale: 0.62,
    });
  } else if (species === 'birch') {
    // Graceful multi-stemmed Silver Birch / Ornamental Hornbeam grove cluster
    const stems = lod === 'lod0' ? 3 : 2;
    for (let st = 0; st < stems; st++) {
      const baseAz = (st / stems) * Math.PI * 2 + 0.45;
      const offsetR = 0.14 + st * 0.04;
      const stemH = 5.4 + rng() * 1.1;
      const swayX = Math.cos(baseAz) * (0.75 + rng() * 0.35);
      const swayZ = Math.sin(baseAz) * (0.75 + rng() * 0.35);

      const stemCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(Math.cos(baseAz) * offsetR, -0.08, Math.sin(baseAz) * offsetR),
        new THREE.Vector3(swayX * 0.38, stemH * 0.34, swayZ * 0.38),
        new THREE.Vector3(swayX * 0.72, stemH * 0.7, swayZ * 0.72),
        new THREE.Vector3(swayX, stemH, swayZ),
      ]);
      appendCurvedTube(
        woodPos,
        woodNorm,
        woodUv,
        woodIdx,
        stemCurve,
        0.135,
        0.032,
        lod === 'lod0' ? 8 : 5,
        lod === 'lod0' ? 8 : 5,
        true,
        3.0
      );

      tipAnchors.push({
        pos: new THREE.Vector3(swayX, stemH + 0.2, swayZ),
        dir: new THREE.Vector3(0.15, 1, 0.15).normalize(),
        scale: 1.18,
      });

      const subCount = lod === 'lod0' ? 4 : 2;
      for (let b = 0; b < subCount; b++) {
        const bt = 0.45 + (b / subCount) * 0.46;
        const origin = stemCurve.getPointAt(bt);
        const bAz = baseAz + (b % 2 === 0 ? 1 : -1) * (0.55 + rng() * 0.65);
        const reach = 1.05 + rng() * 0.65;
        const endPt = new THREE.Vector3(
          origin.x + Math.cos(bAz) * reach,
          origin.y + 0.75 + rng() * 0.65,
          origin.z + Math.sin(bAz) * reach
        );
        if (lod === 'lod0') {
          const brCurve = new THREE.CatmullRomCurve3([
            origin,
            origin.clone().lerp(endPt, 0.5).add(new THREE.Vector3(0, 0.18, 0)),
            endPt,
          ]);
          appendCurvedTube(woodPos, woodNorm, woodUv, woodIdx, brCurve, 0.058, 0.015, 3, 5, false, 1.2);
        }
        tipAnchors.push({
          pos: endPt,
          dir: endPt.clone().sub(origin).normalize(),
          scale: 1.12 + rng() * 0.24,
        });
        if (lod === 'lod0' && b % 2 === 0) {
          perchLocals.push(new THREE.Vector3(endPt.x, endPt.y + 0.016, endPt.z));
        }
      }
    }
  } else if (species === 'shrub') {
    const stems = lod === 'lod0' ? 5 : 3;
    for (let s = 0; s < stems; s++) {
      const a = (s / stems) * Math.PI * 2 + rng() * 0.4;
      const lean = 0.24 + rng() * 0.18;
      const c = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, -0.05, 0),
        new THREE.Vector3(Math.cos(a) * lean * 0.5, 0.22, Math.sin(a) * lean * 0.5),
        new THREE.Vector3(Math.cos(a) * lean, 0.46 + rng() * 0.12, Math.sin(a) * lean),
      ]);
      appendCurvedTube(woodPos, woodNorm, woodUv, woodIdx, c, 0.032, 0.014, 3, 5, false, 0.8);
      tipAnchors.push({
        pos: new THREE.Vector3(Math.cos(a) * lean * 1.15, 0.48 + rng() * 0.1, Math.sin(a) * lean * 1.15),
        dir: new THREE.Vector3(Math.cos(a) * 0.6, 0.8, Math.sin(a) * 0.6).normalize(),
        scale: 0.54 + rng() * 0.14,
      });
    }
    const extraCount = lod === 'lod0' ? 7 : 4;
    for (let i = 0; i < extraCount; i++) {
      const a = (i / extraCount) * Math.PI * 2 + 0.3;
      const r = i === 0 ? 0.04 : 0.24 + rng() * 0.18;
      const y = i === 0 ? 0.64 : 0.34 + rng() * 0.24;
      tipAnchors.push({
        pos: new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r),
        dir: new THREE.Vector3(Math.cos(a) * 0.5, 0.86, Math.sin(a) * 0.5).normalize(),
        scale: 0.48 + rng() * 0.16,
      });
    }
  } else {
    // Broadleaf Heritage Oak vs Upright Silver Linden
    const isOak = species === 'oak';
    const trunkH = isOak ? 3.55 : 4.1;
    const baseR = isOak ? 0.29 : 0.25;
    const forkR = isOak ? 0.16 : 0.14;

    const trunkLeanX = (rng() - 0.5) * 0.24;
    const trunkLeanZ = (rng() - 0.5) * 0.24;
    const trunkCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, -0.1, 0),
      new THREE.Vector3(trunkLeanX * 0.35, trunkH * 0.32, trunkLeanZ * 0.35),
      new THREE.Vector3(trunkLeanX * 0.72, trunkH * 0.68, trunkLeanZ * 0.72),
      new THREE.Vector3(trunkLeanX, trunkH, trunkLeanZ),
    ]);

    appendCurvedTube(
      woodPos,
      woodNorm,
      woodUv,
      woodIdx,
      trunkCurve,
      baseR,
      forkR,
      lod === 'lod0' ? 9 : 6,
      lod === 'lod0' ? 11 : 7,
      true,
      2.6
    );

    const boughCount = lod === 'lod0' ? (isOak ? 5 : 6) : 3;
    for (let b = 0; b < boughCount; b++) {
      const startT = 0.58 + (b / Math.max(1, boughCount - 1)) * 0.38;
      const startPt = trunkCurve.getPointAt(Math.min(0.98, startT));
      const az = (b / boughCount) * Math.PI * 2 + (rng() - 0.5) * 0.42;
      const spread = (isOak ? 2.15 : 1.75) * (0.82 + rng() * 0.34);
      const lift = (isOak ? 1.85 : 2.35) * (0.8 + rng() * 0.35);

      const midPt = new THREE.Vector3(
        startPt.x + Math.cos(az) * spread * 0.52,
        startPt.y + lift * 0.56,
        startPt.z + Math.sin(az) * spread * 0.52
      );
      const endPt = new THREE.Vector3(
        startPt.x + Math.cos(az) * spread,
        startPt.y + lift,
        startPt.z + Math.sin(az) * spread
      );

      const boughCurve = new THREE.CatmullRomCurve3([startPt, midPt, endPt]);
      const r0 = forkR * (0.72 - (startT - 0.58) * 0.25);
      appendCurvedTube(
        woodPos,
        woodNorm,
        woodUv,
        woodIdx,
        boughCurve,
        r0,
        r0 * 0.26,
        lod === 'lod0' ? 6 : 4,
        lod === 'lod0' ? 7 : 5,
        false,
        1.5
      );

      const limbDir = endPt.clone().sub(midPt).normalize();
      tipAnchors.push({
        pos: endPt.clone(),
        dir: limbDir,
        scale: isOak ? 1.55 : 1.4,
      });
      if (lod === 'lod0') {
        const boughPerch = boughCurve.getPointAt(0.76);
        perchLocals.push(new THREE.Vector3(boughPerch.x, boughPerch.y + r0 * 0.45, boughPerch.z));
      }

      const subCount = lod === 'lod0' ? 3 : 1;
      for (let s = 0; s < subCount; s++) {
        const subT = 0.45 + s * 0.22;
        const subOrigin = boughCurve.getPointAt(Math.min(0.92, subT));
        const sideSign = s % 2 === 0 ? 1 : -1;
        const subAz = az + sideSign * (0.48 + rng() * 0.45);
        const subReach = 0.85 + rng() * 0.65;
        const subLift = 0.62 + rng() * 0.65;
        const subEnd = new THREE.Vector3(
          subOrigin.x + Math.cos(subAz) * subReach,
          subOrigin.y + subLift,
          subOrigin.z + Math.sin(subAz) * subReach
        );

        if (lod === 'lod0') {
          const subCurve = new THREE.CatmullRomCurve3([
            subOrigin,
            subOrigin.clone().lerp(subEnd, 0.5).add(new THREE.Vector3(0, 0.14, 0)),
            subEnd,
          ]);
          appendCurvedTube(woodPos, woodNorm, woodUv, woodIdx, subCurve, r0 * 0.46, r0 * 0.14, 3, 5, false, 1.0);
        }

        tipAnchors.push({
          pos: subEnd,
          dir: subEnd.clone().sub(subOrigin).normalize(),
          scale: isOak ? 1.32 + rng() * 0.25 : 1.2 + rng() * 0.25,
        });
      }
    }

    const apexPt = new THREE.Vector3(trunkLeanX * 1.15, trunkH + (isOak ? 2.15 : 2.65), trunkLeanZ * 1.15);
    const crownLeader = new THREE.CatmullRomCurve3([
      trunkCurve.getPointAt(0.95),
      new THREE.Vector3(trunkLeanX * 1.05, trunkH + 1.0, trunkLeanZ * 1.05),
      apexPt,
    ]);
    appendCurvedTube(woodPos, woodNorm, woodUv, woodIdx, crownLeader, forkR * 0.68, 0.025, 4, 6, false, 1.2);
    tipAnchors.push({
      pos: apexPt,
      dir: new THREE.Vector3(0, 1, 0),
      scale: isOak ? 1.48 : 1.38,
    });
    if (lod === 'lod0') {
      perchLocals.push(new THREE.Vector3(apexPt.x, apexPt.y + 0.025, apexPt.z));
    }
    tipAnchors.push({
      pos: crownLeader.getPointAt(0.55),
      dir: new THREE.Vector3(0.25, 0.95, -0.15).normalize(),
      scale: isOak ? 1.38 : 1.3,
    });
  }

  const woodGeo = new THREE.BufferGeometry();
  woodGeo.setAttribute('position', new THREE.Float32BufferAttribute(woodPos, 3));
  woodGeo.setAttribute('normal', new THREE.Float32BufferAttribute(woodNorm, 3));
  woodGeo.setAttribute('uv', new THREE.Float32BufferAttribute(woodUv, 2));
  woodGeo.setIndex(woodIdx);
  woodGeo.computeBoundingSphere();

  const folPos: number[] = [];
  const folNorm: number[] = [];
  const folUv: number[] = [];
  const folCol: number[] = [];
  const folIdx: number[] = [];

  const domeCenter = new THREE.Vector3(
    0,
    species === 'cypress'
      ? 3.9
      : species === 'shrub'
        ? 0.36
        : species === 'birch'
          ? 4.6
          : species === 'oak'
            ? 4.8
            : 5.3,
    0
  );

  const cardsPerAnchor =
    species === 'cypress'
      ? lod === 'lod0'
        ? 2
        : 1
      : species === 'shrub'
        ? lod === 'lod0'
          ? 3
          : 2
        : lod === 'lod0'
          ? 3
          : 2;

  const quat = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const pLocal = new THREE.Vector3();
  const pWorld = new THREE.Vector3();
  const nWorld = new THREE.Vector3();
  const crownOut = new THREE.Vector3();

  for (let a = 0; a < tipAnchors.length; a++) {
    const anchor = tipAnchors[a];
    for (let c = 0; c < cardsPerAnchor; c++) {
      const cardScale = anchor.scale * (0.88 + rng() * 0.28);
      const cardW =
        (species === 'cypress' ? 0.72 : species === 'shrub' ? 0.78 : species === 'birch' ? 1.28 : 1.48) * cardScale;
      const cardH =
        (species === 'cypress' ? 1.12 : species === 'shrub' ? 0.72 : species === 'birch' ? 1.24 : 1.42) * cardScale;

      const yaw = (c / cardsPerAnchor) * Math.PI + rng() * 0.75;
      const pitch =
        species === 'cypress'
          ? 0.22 + (rng() - 0.5) * 0.38
          : 0.42 + (rng() - 0.5) * 0.85;
      const roll = (rng() - 0.5) * 0.65;
      euler.set(pitch, yaw, roll, 'YXZ');
      quat.setFromEuler(euler);

      const jitter = new THREE.Vector3(
        (rng() - 0.5) * 0.34 * cardScale,
        (rng() - 0.42) * 0.26 * cardScale,
        (rng() - 0.5) * 0.34 * cardScale
      );
      const cardOrigin = anchor.pos.clone().add(jitter);

      const cols = 2;
      const rows = 2;
      const baseV = folPos.length / 3;
      const leafShade = 0.84 + rng() * 0.26;

      for (let iy = 0; iy <= rows; iy++) {
        const v = iy / rows;
        for (let ix = 0; ix <= cols; ix++) {
          const u = ix / cols;
          const lx = (u - 0.5) * cardW;
          const ly = (v - 0.15) * cardH;
          const archZ =
            -Math.pow(Math.abs(u - 0.5) * 2, 1.8) * cardW * 0.16 + Math.sin(v * Math.PI) * cardH * 0.12;
          pLocal.set(lx, ly, archZ).applyQuaternion(quat).add(cardOrigin);

          crownOut.copy(pLocal).sub(domeCenter);
          crownOut.y *= 1.15;
          if (crownOut.lengthSq() < 1e-4) crownOut.set(0, 1, 0);
          else crownOut.normalize();

          nWorld.set(0, 0.25, 1).applyQuaternion(quat).normalize();
          nWorld.lerp(crownOut, 0.72).normalize();

          pWorld.copy(pLocal);
          folPos.push(pWorld.x, pWorld.y, pWorld.z);
          folNorm.push(nWorld.x, nWorld.y, nWorld.z);
          folUv.push(u, v);

          const distFromCenter = pWorld.distanceTo(domeCenter);
          const radialAO = THREE.MathUtils.clamp(0.58 + distFromCenter * 0.22 + v * 0.18, 0.54, 1.08);
          const lum = radialAO * leafShade;
          folCol.push(lum, lum, lum);
        }
      }

      const stride = cols + 1;
      for (let iy = 0; iy < rows; iy++) {
        for (let ix = 0; ix < cols; ix++) {
          const v0 = baseV + iy * stride + ix;
          const v1 = v0 + 1;
          const v2 = v0 + stride;
          const v3 = v2 + 1;
          folIdx.push(v0, v1, v2, v1, v3, v2);
        }
      }
    }
  }

  const foliageGeo = new THREE.BufferGeometry();
  foliageGeo.setAttribute('position', new THREE.Float32BufferAttribute(folPos, 3));
  foliageGeo.setAttribute('normal', new THREE.Float32BufferAttribute(folNorm, 3));
  foliageGeo.setAttribute('uv', new THREE.Float32BufferAttribute(folUv, 2));
  foliageGeo.setAttribute('color', new THREE.Float32BufferAttribute(folCol, 3));
  foliageGeo.setIndex(folIdx);
  foliageGeo.computeBoundingSphere();

  return { woodGeo, foliageGeo, perchLocals };
}

/**
 * Attaches smooth GPU wind displacement & dappled warm backlit foliage translucency onto
 * standard PBR materials while preserving real shadows, reflections, and vertex/instance colors.
 */
function createWindFoliageMaterial(
  map: THREE.Texture,
  windUniform: { value: number },
  roughness: number,
  swayScale = 1.0,
  alphaTest = 0.42
): { material: THREE.MeshStandardMaterial; depthMaterial: THREE.MeshDepthMaterial } {
  const applyWindShader = (
    shader: { vertexShader: string; fragmentShader?: string; uniforms: Record<string, { value: unknown }> },
    isDepth: boolean
  ) => {
    shader.uniforms.uWindTime = windUniform;
    shader.uniforms.uSwayScale = { value: swayScale };

    shader.vertexShader =
      `uniform float uWindTime;\nuniform float uSwayScale;\n${isDepth ? '' : 'varying float vCrownSun;\n'}` +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
        #include <begin_vertex>
        vec3 instOrigin = vec3(0.0);
        #ifdef USE_INSTANCING
          instOrigin = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
        #endif
        float phase = instOrigin.x * 0.27 + instOrigin.z * 0.31;
        float hMask = clamp((transformed.y - 0.3) * 0.22, 0.0, 1.35);
        float tipMask = clamp(uv.y, 0.0, 1.0);
        float slowGust = sin(uWindTime * 1.15 + phase) * 0.065 * hMask * uSwayScale;
        float leafFlutter = sin(uWindTime * 3.1 + phase * 1.7 + transformed.x * 2.4 + transformed.z * 2.1) * 0.032 * tipMask * uSwayScale;
        transformed.x += slowGust + leafFlutter;
        transformed.z += slowGust * 0.58 - leafFlutter * 0.72;
        transformed.y += cos(uWindTime * 2.6 + phase + transformed.x * 1.8) * 0.014 * tipMask * uSwayScale;
        ${isDepth ? '' : 'vCrownSun = clamp(normal.y * 0.5 + 0.5, 0.0, 1.0) * clamp(transformed.y * 0.18 + 0.35, 0.2, 1.0);'}
        `
      );

    if (!isDepth && shader.fragmentShader) {
      shader.fragmentShader =
        `varying float vCrownSun;\n` +
        shader.fragmentShader.replace(
          '#include <emissivemap_fragment>',
          `
          #include <emissivemap_fragment>
          totalEmissiveRadiance += diffuseColor.rgb * vec3(0.095, 0.115, 0.055) * vCrownSun;
          `
        );
    }
  };

  const material = new THREE.MeshStandardMaterial({
    map,
    alphaTest,
    side: THREE.DoubleSide,
    roughness,
    metalness: 0.02,
    vertexColors: true,
    envMapIntensity: 0.68,
  });
  material.customProgramCacheKey = () => `campus-foliage-pbr-${swayScale.toFixed(2)}`;
  material.onBeforeCompile = (shader) => applyWindShader(shader, false);

  const depthMaterial = new THREE.MeshDepthMaterial({
    depthPacking: THREE.RGBADepthPacking,
    map,
    alphaTest,
    side: THREE.DoubleSide,
  });
  depthMaterial.customProgramCacheKey = () => `campus-foliage-depth-${swayScale.toFixed(2)}`;
  depthMaterial.onBeforeCompile = (shader) => applyWindShader(shader, true);

  return { material, depthMaterial };
}

function createWindWoodMaterial(
  bark: { map: THREE.Texture; roughnessMap: THREE.Texture; normalMap: THREE.Texture },
  windUniform: { value: number },
  swayScale = 1.0,
  tint = '#D8CFC2'
): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    map: bark.map,
    roughnessMap: bark.roughnessMap,
    normalMap: bark.normalMap,
    normalScale: new THREE.Vector2(1.15, 1.15),
    roughness: 0.92,
    metalness: 0.01,
    color: tint,
  });
  mat.customProgramCacheKey = () => `campus-bark-pbr-${swayScale.toFixed(2)}`;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = windUniform;
    shader.uniforms.uSwayScale = { value: swayScale };
    shader.vertexShader =
      `uniform float uWindTime;\nuniform float uSwayScale;\n` +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
        #include <begin_vertex>
        vec3 instOrigin = vec3(0.0);
        #ifdef USE_INSTANCING
          instOrigin = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
        #endif
        float phase = instOrigin.x * 0.27 + instOrigin.z * 0.31;
        float hMask = clamp((transformed.y - 0.8) * 0.2, 0.0, 1.15);
        float sway = sin(uWindTime * 1.15 + phase) * 0.055 * hMask * hMask * uSwayScale;
        transformed.x += sway;
        transformed.z += sway * 0.58;
        `
      );
  };
  return mat;
}

/**
 * Splits broadleaf trees deterministically into 3 distinct botanical species:
 * Heritage White Oak, Upright Silver Linden, and Multi-Stem Silver Birch / Hornbeam.
 */
const OAK_TREES: TreeInstanceData[] = BROADLEAF_TREES.filter((_, idx) => idx % 3 === 0);
const LINDEN_TREES: TreeInstanceData[] = BROADLEAF_TREES.filter((_, idx) => idx % 3 === 1);
const BIRCH_TREES: TreeInstanceData[] = BROADLEAF_TREES.filter((_, idx) => idx % 3 === 2);

const _dummy = new THREE.Object3D();
const _color = new THREE.Color();

let cachedTreePerches: BirdPerchPoint[] | null = null;

/**
 * Computes exact world-space tree branch perch coordinates from near-campus trees
 * using identical skeleton points and instanced transforms as CampusTrees.
 */
export function getCampusTreePerches(): BirdPerchPoint[] {
  if (cachedTreePerches) return cachedTreePerches;
  const oakLocals = buildSpeciesArchetype('oak', 'lod0').perchLocals;
  const lindenLocals = buildSpeciesArchetype('linden', 'lod0').perchLocals;
  const birchLocals = buildSpeciesArchetype('birch', 'lod0').perchLocals;

  const out: BirdPerchPoint[] = [];
  const obj = new THREE.Object3D();
  const v = new THREE.Vector3();

  const collect = (list: TreeInstanceData[], locals: THREE.Vector3[]) => {
    for (let i = 0; i < list.length; i++) {
      const tr = list[i];
      if (Math.abs(tr.x) > 36 || tr.z < 10 || tr.z > 98) continue;
      const s = tr.scale;
      const widthMod = 0.88 + ((tr.rotY * 1.73) % 0.26);
      const leanX = Math.sin(tr.rotY * 3.1) * 0.032;
      const leanZ = Math.cos(tr.rotY * 2.3) * 0.032;
      obj.position.set(tr.x, 0, tr.z);
      obj.rotation.set(leanX, tr.rotY, leanZ);
      obj.scale.set(s * widthMod, s, s * (1.96 - widthMod));
      obj.updateMatrix();
      for (let j = 0; j < locals.length; j += 2) {
        v.copy(locals[j]).applyMatrix4(obj.matrix);
        out.push({
          x: v.x,
          y: v.y,
          z: v.z,
          yaw: tr.rotY + j * 1.1,
          kind: 'tree',
        });
      }
    }
  };

  collect(OAK_TREES, oakLocals);
  collect(LINDEN_TREES, lindenLocals);
  collect(BIRCH_TREES, birchLocals);

  // Add manicured Cypress upper crown perches flanking the Entrance Plaza & Sculpture Garden
  for (let i = 0; i < CYPRESS_TREES.length; i++) {
    const cyp = CYPRESS_TREES[i];
    if (Math.abs(cyp.x) > 28 || cyp.z < 10 || cyp.z > 90) continue;
    out.push({
      x: cyp.x,
      y: 6.95 * cyp.scale,
      z: cyp.z,
      yaw: cyp.rotY,
      kind: 'tree',
    });
  }

  cachedTreePerches = out;
  return out;
}

export const CampusTrees = memo(function CampusTrees({
  anisotropy = 8,
  lodSplitDist = DEFAULT_LOD_SPLIT_DIST,
  onProgress,
  onReady,
}: CampusTreesProps) {
  const initAnisotropyRef = useRef(anisotropy);
  const lockedAnisotropy = initAnisotropyRef.current;
  const onProgressRef = useRef(onProgress);
  const onReadyRef = useRef(onReady);
  onProgressRef.current = onProgress;
  onReadyRef.current = onReady;
  const { camera } = useThree();
  const windTimeRef = useRef({ value: 0 });
  const lastCamUpdateRef = useRef(new THREE.Vector3(9999, 9999, 9999));

  const oakWood0 = useRef<THREE.InstancedMesh>(null);
  const oakFol0 = useRef<THREE.InstancedMesh>(null);
  const oakWood1 = useRef<THREE.InstancedMesh>(null);
  const oakFol1 = useRef<THREE.InstancedMesh>(null);

  const lindenWood0 = useRef<THREE.InstancedMesh>(null);
  const lindenFol0 = useRef<THREE.InstancedMesh>(null);
  const lindenWood1 = useRef<THREE.InstancedMesh>(null);
  const lindenFol1 = useRef<THREE.InstancedMesh>(null);

  const birchWood0 = useRef<THREE.InstancedMesh>(null);
  const birchFol0 = useRef<THREE.InstancedMesh>(null);
  const birchWood1 = useRef<THREE.InstancedMesh>(null);
  const birchFol1 = useRef<THREE.InstancedMesh>(null);

  const cypWood0 = useRef<THREE.InstancedMesh>(null);
  const cypFol0 = useRef<THREE.InstancedMesh>(null);
  const cypWood1 = useRef<THREE.InstancedMesh>(null);
  const cypFol1 = useRef<THREE.InstancedMesh>(null);

  const shrubWood0 = useRef<THREE.InstancedMesh>(null);
  const shrubFol0 = useRef<THREE.InstancedMesh>(null);

  type SpeciesAsset = {
    leaf: THREE.CanvasTexture;
    lod0: ReturnType<typeof buildSpeciesArchetype>;
    lod1: ReturnType<typeof buildSpeciesArchetype>;
    folMat: ReturnType<typeof createWindFoliageMaterial>;
  };
  type ShrubAsset = {
    leaf: THREE.CanvasTexture;
    lod0: ReturnType<typeof buildSpeciesArchetype>;
    folMat: ReturnType<typeof createWindFoliageMaterial>;
  };
  type StagedTreeAssets = {
    woodMat?: ReturnType<typeof createWindWoodMaterial>;
    birchWoodMat?: ReturnType<typeof createWindWoodMaterial>;
    shrubWoodMat?: ReturnType<typeof createWindWoodMaterial>;
    oak?: SpeciesAsset;
    linden?: SpeciesAsset;
    birch?: SpeciesAsset;
    cypress?: SpeciesAsset;
    shrub?: ShrubAsset;
  };

  const [assets, setAssets] = useState<StagedTreeAssets>({});

  // Build procedural bark textures and each tree species archetype across separate yielded frames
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
        const bark = createBarkPBR(lockedAnisotropy, 'furrowed');
        const birchBark = createBarkPBR(lockedAnisotropy, 'birch');
        track(bark.map);
        track(bark.roughnessMap);
        track(bark.normalMap);
        track(birchBark.map);
        track(birchBark.roughnessMap);
        track(birchBark.normalMap);
        const woodMat = track(createWindWoodMaterial(bark, windTimeRef.current, 1.0));
        const birchWoodMat = track(createWindWoodMaterial(birchBark, windTimeRef.current, 1.05, '#E4DDD2'));
        const shrubWoodMat = track(createWindWoodMaterial(bark, windTimeRef.current, 0.35));
        setAssets((prev) => ({ ...prev, woodMat, birchWoodMat, shrubWoodMat }));
        onProgressRef.current?.(0.16);
      },
      () => {
        const leaf = track(createBroadleafSprigTexture('oak', lockedAnisotropy));
        const lod0 = buildSpeciesArchetype('oak', 'lod0');
        const lod1 = buildSpeciesArchetype('oak', 'lod1');
        track(lod0.woodGeo);
        track(lod0.foliageGeo);
        track(lod1.woodGeo);
        track(lod1.foliageGeo);
        const folMat = createWindFoliageMaterial(leaf, windTimeRef.current, 0.68, 1.0, 0.42);
        track(folMat.material);
        track(folMat.depthMaterial);
        setAssets((prev) => ({ ...prev, oak: { leaf, lod0, lod1, folMat } }));
        onProgressRef.current?.(0.34);
      },
      () => {
        const leaf = track(createBroadleafSprigTexture('linden', lockedAnisotropy));
        const lod0 = buildSpeciesArchetype('linden', 'lod0');
        const lod1 = buildSpeciesArchetype('linden', 'lod1');
        track(lod0.woodGeo);
        track(lod0.foliageGeo);
        track(lod1.woodGeo);
        track(lod1.foliageGeo);
        const folMat = createWindFoliageMaterial(leaf, windTimeRef.current, 0.64, 1.05, 0.42);
        track(folMat.material);
        track(folMat.depthMaterial);
        setAssets((prev) => ({ ...prev, linden: { leaf, lod0, lod1, folMat } }));
        onProgressRef.current?.(0.52);
      },
      () => {
        const leaf = track(createBroadleafSprigTexture('birch', lockedAnisotropy));
        const lod0 = buildSpeciesArchetype('birch', 'lod0');
        const lod1 = buildSpeciesArchetype('birch', 'lod1');
        track(lod0.woodGeo);
        track(lod0.foliageGeo);
        track(lod1.woodGeo);
        track(lod1.foliageGeo);
        const folMat = createWindFoliageMaterial(leaf, windTimeRef.current, 0.62, 1.15, 0.42);
        track(folMat.material);
        track(folMat.depthMaterial);
        setAssets((prev) => ({ ...prev, birch: { leaf, lod0, lod1, folMat } }));
        onProgressRef.current?.(0.7);
      },
      () => {
        const leaf = track(createCypressFoliageTexture(lockedAnisotropy));
        const lod0 = buildSpeciesArchetype('cypress', 'lod0');
        const lod1 = buildSpeciesArchetype('cypress', 'lod1');
        track(lod0.woodGeo);
        track(lod0.foliageGeo);
        track(lod1.woodGeo);
        track(lod1.foliageGeo);
        const folMat = createWindFoliageMaterial(leaf, windTimeRef.current, 0.72, 0.8, 0.38);
        track(folMat.material);
        track(folMat.depthMaterial);
        setAssets((prev) => ({ ...prev, cypress: { leaf, lod0, lod1, folMat } }));
        onProgressRef.current?.(0.86);
      },
      () => {
        const leaf = track(createBroadleafSprigTexture('laurel', lockedAnisotropy));
        const lod0 = buildSpeciesArchetype('shrub', 'lod0');
        track(lod0.woodGeo);
        track(lod0.foliageGeo);
        const folMat = createWindFoliageMaterial(leaf, windTimeRef.current, 0.54, 0.42, 0.42);
        track(folMat.material);
        track(folMat.depthMaterial);
        setAssets((prev) => ({ ...prev, shrub: { leaf, lod0, folMat } }));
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
  }, [lockedAnisotropy]);

  // Populate static shrub matrices & natural leaf tints once the shrub chunk mounts
  useEffect(() => {
    if (!assets.shrub || !shrubWood0.current || !shrubFol0.current) return;
    SHRUB_INSTANCES.forEach((sh, i) => {
      const s = sh.scale;
      const sx = s * (0.94 + sh.tint * 0.24);
      const sy = s * (0.88 + (1 - sh.tint) * 0.22);
      _dummy.position.set(sh.x, 0, sh.z);
      _dummy.rotation.set(0, sh.rotY, 0);
      _dummy.scale.set(sx, sy, sx);
      _dummy.updateMatrix();
      shrubWood0.current!.setMatrixAt(i, _dummy.matrix);
      shrubFol0.current!.setMatrixAt(i, _dummy.matrix);

      _color.setRGB(0.68 + sh.tint * 0.22, 0.8 + sh.tint * 0.22, 0.64 + sh.tint * 0.16);
      shrubFol0.current!.setColorAt(i, _color);
    });
    shrubWood0.current.instanceMatrix.needsUpdate = true;
    shrubWood0.current.computeBoundingSphere();
    shrubFol0.current.instanceMatrix.needsUpdate = true;
    shrubFol0.current.computeBoundingSphere();
    if (shrubFol0.current.instanceColor) shrubFol0.current.instanceColor.needsUpdate = true;
  }, [assets.shrub]);

  const updateLOD = useCallback(
    (camX: number, camZ: number) => {
      const bucketSpecies = (
        list: TreeInstanceData[],
        woodNear: THREE.InstancedMesh | null,
        folNear: THREE.InstancedMesh | null,
        woodFar: THREE.InstancedMesh | null,
        folFar: THREE.InstancedMesh | null,
        speciesTint: 'oak' | 'linden' | 'birch' | 'cypress'
      ) => {
        if (!woodNear || !folNear || !woodFar || !folFar) return;
        let nearN = 0;
        let farN = 0;

        for (let i = 0; i < list.length; i++) {
          const tr = list[i];
          const dist = Math.hypot(tr.x - camX, tr.z - camZ);
          const s = tr.scale;
          const widthMod = 0.88 + ((tr.rotY * 1.73) % 0.26);
          const leanX = Math.sin(tr.rotY * 3.1) * 0.032;
          const leanZ = Math.cos(tr.rotY * 2.3) * 0.032;

          _dummy.position.set(tr.x, 0, tr.z);
          _dummy.rotation.set(leanX, tr.rotY, leanZ);
          _dummy.scale.set(s * widthMod, s, s * (1.96 - widthMod));
          _dummy.updateMatrix();

          if (speciesTint === 'oak') {
            _color.setRGB(0.76 + tr.tint * 0.28, 0.84 + tr.tint * 0.24, 0.68 + tr.tint * 0.18);
          } else if (speciesTint === 'linden') {
            _color.setRGB(0.78 + tr.tint * 0.24, 0.88 + tr.tint * 0.22, 0.72 + tr.tint * 0.16);
          } else if (speciesTint === 'birch') {
            _color.setRGB(0.84 + tr.tint * 0.22, 0.88 + tr.tint * 0.2, 0.68 + tr.tint * 0.16);
          } else {
            _color.setRGB(0.68 + tr.tint * 0.22, 0.79 + tr.tint * 0.22, 0.66 + tr.tint * 0.16);
          }

          if (dist <= lodSplitDist) {
            woodNear.setMatrixAt(nearN, _dummy.matrix);
            folNear.setMatrixAt(nearN, _dummy.matrix);
            folNear.setColorAt(nearN, _color);
            nearN++;
          } else {
            woodFar.setMatrixAt(farN, _dummy.matrix);
            folFar.setMatrixAt(farN, _dummy.matrix);
            folFar.setColorAt(farN, _color);
            farN++;
          }
        }

        woodNear.count = nearN;
        folNear.count = nearN;
        woodFar.count = farN;
        folFar.count = farN;

        woodNear.visible = nearN > 0;
        folNear.visible = nearN > 0;
        woodFar.visible = farN > 0;
        folFar.visible = farN > 0;

        woodNear.instanceMatrix.needsUpdate = true;
        folNear.instanceMatrix.needsUpdate = true;
        if (folNear.instanceColor) folNear.instanceColor.needsUpdate = true;
        woodFar.instanceMatrix.needsUpdate = true;
        folFar.instanceMatrix.needsUpdate = true;
        if (folFar.instanceColor) folFar.instanceColor.needsUpdate = true;

        if (nearN > 0) {
          woodNear.computeBoundingSphere();
          folNear.computeBoundingSphere();
        }
        if (farN > 0) {
          woodFar.computeBoundingSphere();
          folFar.computeBoundingSphere();
        }
      };

      bucketSpecies(OAK_TREES, oakWood0.current, oakFol0.current, oakWood1.current, oakFol1.current, 'oak');
      bucketSpecies(
        LINDEN_TREES,
        lindenWood0.current,
        lindenFol0.current,
        lindenWood1.current,
        lindenFol1.current,
        'linden'
      );
      bucketSpecies(
        BIRCH_TREES,
        birchWood0.current,
        birchFol0.current,
        birchWood1.current,
        birchFol1.current,
        'birch'
      );
      bucketSpecies(CYPRESS_TREES, cypWood0.current, cypFol0.current, cypWood1.current, cypFol1.current, 'cypress');
    },
    [lodSplitDist]
  );

  // Re-bucket LODs incrementally as each species chunk arrives or lodSplitDist changes
  useEffect(() => {
    updateLOD(camera.position.x, camera.position.z);
  }, [assets.oak, assets.linden, assets.birch, assets.cypress, updateLOD, camera]);

  useFrame((state) => {
    windTimeRef.current.value = state.clock.elapsedTime;
    const dx = camera.position.x - lastCamUpdateRef.current.x;
    const dz = camera.position.z - lastCamUpdateRef.current.z;
    if (dx * dx + dz * dz >= CAMERA_REBUCKET_THRESHOLD * CAMERA_REBUCKET_THRESHOLD) {
      lastCamUpdateRef.current.set(camera.position.x, 0, camera.position.z);
      updateLOD(camera.position.x, camera.position.z);
    }
  });

  return (
    <group>
      {/* Heritage White Oak Trees — LOD0 + LOD1 */}
      {assets.oak && assets.woodMat && (
        <>
          <instancedMesh
            ref={oakWood0}
            args={[assets.oak.lod0.woodGeo, assets.woodMat, OAK_TREES.length]}
            castShadow
            receiveShadow
            frustumCulled={true}
          />
          <instancedMesh
            ref={oakFol0}
            args={[assets.oak.lod0.foliageGeo, assets.oak.folMat.material, OAK_TREES.length]}
            customDepthMaterial={assets.oak.folMat.depthMaterial}
            castShadow
            receiveShadow
            frustumCulled={true}
          />
          <instancedMesh
            ref={oakWood1}
            args={[assets.oak.lod1.woodGeo, assets.woodMat, OAK_TREES.length]}
            frustumCulled={true}
          />
          <instancedMesh
            ref={oakFol1}
            args={[assets.oak.lod1.foliageGeo, assets.oak.folMat.material, OAK_TREES.length]}
            frustumCulled={true}
          />
        </>
      )}

      {/* Upright Silver Linden / Plane Trees — LOD0 + LOD1 */}
      {assets.linden && assets.woodMat && (
        <>
          <instancedMesh
            ref={lindenWood0}
            args={[assets.linden.lod0.woodGeo, assets.woodMat, LINDEN_TREES.length]}
            castShadow
            receiveShadow
            frustumCulled={true}
          />
          <instancedMesh
            ref={lindenFol0}
            args={[assets.linden.lod0.foliageGeo, assets.linden.folMat.material, LINDEN_TREES.length]}
            customDepthMaterial={assets.linden.folMat.depthMaterial}
            castShadow
            receiveShadow
            frustumCulled={true}
          />
          <instancedMesh
            ref={lindenWood1}
            args={[assets.linden.lod1.woodGeo, assets.woodMat, LINDEN_TREES.length]}
            frustumCulled={true}
          />
          <instancedMesh
            ref={lindenFol1}
            args={[assets.linden.lod1.foliageGeo, assets.linden.folMat.material, LINDEN_TREES.length]}
            frustumCulled={true}
          />
        </>
      )}

      {/* Multi-Stem Silver Birch / Ornamental Hornbeam Trees — LOD0 + LOD1 */}
      {assets.birch && assets.birchWoodMat && (
        <>
          <instancedMesh
            ref={birchWood0}
            args={[assets.birch.lod0.woodGeo, assets.birchWoodMat, BIRCH_TREES.length]}
            castShadow
            receiveShadow
            frustumCulled={true}
          />
          <instancedMesh
            ref={birchFol0}
            args={[assets.birch.lod0.foliageGeo, assets.birch.folMat.material, BIRCH_TREES.length]}
            customDepthMaterial={assets.birch.folMat.depthMaterial}
            castShadow
            receiveShadow
            frustumCulled={true}
          />
          <instancedMesh
            ref={birchWood1}
            args={[assets.birch.lod1.woodGeo, assets.birchWoodMat, BIRCH_TREES.length]}
            frustumCulled={true}
          />
          <instancedMesh
            ref={birchFol1}
            args={[assets.birch.lod1.foliageGeo, assets.birch.folMat.material, BIRCH_TREES.length]}
            frustumCulled={true}
          />
        </>
      )}

      {/* Italian Cypress Colonnades — LOD0 + LOD1 */}
      {assets.cypress && assets.woodMat && (
        <>
          <instancedMesh
            ref={cypWood0}
            args={[assets.cypress.lod0.woodGeo, assets.woodMat, CYPRESS_TREES.length]}
            castShadow
            receiveShadow
            frustumCulled={true}
          />
          <instancedMesh
            ref={cypFol0}
            args={[assets.cypress.lod0.foliageGeo, assets.cypress.folMat.material, CYPRESS_TREES.length]}
            customDepthMaterial={assets.cypress.folMat.depthMaterial}
            castShadow
            receiveShadow
            frustumCulled={true}
          />
          <instancedMesh
            ref={cypWood1}
            args={[assets.cypress.lod1.woodGeo, assets.woodMat, CYPRESS_TREES.length]}
            frustumCulled={true}
          />
          <instancedMesh
            ref={cypFol1}
            args={[assets.cypress.lod1.foliageGeo, assets.cypress.folMat.material, CYPRESS_TREES.length]}
            frustumCulled={true}
          />
        </>
      )}

      {/* Multi-stem Boxwood / Laurel Courtyard Shrubs */}
      {assets.shrub && assets.shrubWoodMat && (
        <>
          <instancedMesh
            ref={shrubWood0}
            args={[assets.shrub.lod0.woodGeo, assets.shrubWoodMat, SHRUB_INSTANCES.length]}
            castShadow
            receiveShadow
            frustumCulled={true}
          />
          <instancedMesh
            ref={shrubFol0}
            args={[assets.shrub.lod0.foliageGeo, assets.shrub.folMat.material, SHRUB_INSTANCES.length]}
            customDepthMaterial={assets.shrub.folMat.depthMaterial}
            castShadow
            receiveShadow
            frustumCulled={true}
          />
        </>
      )}
    </group>
  );
});
