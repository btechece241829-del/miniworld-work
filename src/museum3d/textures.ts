import * as THREE from 'three';
import { Artwork } from '../types/museum';

const seeded = (n: number): number => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return x - Math.floor(x);
};

function hash2(ix: number, iy: number): number {
  const n = Math.sin(ix * 127.1 + iy * 311.7) * 43758.5453;
  return n - Math.floor(n);
}

function valueNoise(x: number, y: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy);
  const b = hash2(ix + 1, iy);
  const c = hash2(ix, iy + 1);
  const d = hash2(ix + 1, iy + 1);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

function fbm(x: number, y: number, octaves = 4): number {
  let v = 0;
  let amp = 0.5;
  let freq = 1;
  for (let i = 0; i < octaves; i++) {
    v += amp * valueNoise(x * freq, y * freq);
    freq *= 2.02;
    amp *= 0.5;
  }
  return v;
}

/**
 * Computes a tangent-space normal map DataTexture from a grayscale heightfield.
 */
function buildNormalMapFromHeight(
  heightData: Float32Array,
  size: number,
  strength: number,
  repeatX: number,
  repeatY: number,
  anisotropy = 8
): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  const idx = (x: number, y: number) => ((y + size) % size) * size + ((x + size) % size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const tl = heightData[idx(x - 1, y - 1)];
      const t = heightData[idx(x, y - 1)];
      const tr = heightData[idx(x + 1, y - 1)];
      const l = heightData[idx(x - 1, y)];
      const r = heightData[idx(x + 1, y)];
      const bl = heightData[idx(x - 1, y + 1)];
      const b = heightData[idx(x, y + 1)];
      const br = heightData[idx(x + 1, y + 1)];

      const dX = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength;
      const dY = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength;
      const nx = -dX;
      const ny = dY;
      const nz = 1.0;
      const len = Math.hypot(nx, ny, nz) || 1;

      const out = (y * size + x) * 4;
      data[out] = Math.round(((nx / len) * 0.5 + 0.5) * 255);
      data[out + 1] = Math.round(((ny / len) * 0.5 + 0.5) * 255);
      data[out + 2] = Math.round(((nz / len) * 0.5 + 0.5) * 255);
      data[out + 3] = 255;
    }
  }

  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}

export interface PBRTextureSet {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  normalMap: THREE.DataTexture;
  aoMap?: THREE.CanvasTexture;
  dispose: () => void;
}

function finalizeColorTex(
  canvas: HTMLCanvasElement,
  repeatX: number,
  repeatY: number,
  anisotropy = 12
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = anisotropy;
  return tex;
}

function finalizeDataTex(
  canvas: HTMLCanvasElement,
  repeatX: number,
  repeatY: number,
  anisotropy = 8
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = anisotropy;
  return tex;
}

/**
 * Natural polished Calacatta / ivory cream marble large-format slab PBR set
 * with organic warm-beige & soft taupe-grey diagonal veining and razor-thin hairline joints.
 */
export function createCalacattaMarblePBR(
  repeatX = 4,
  repeatY = 4,
  size = 512,
  anisotropy = 12
): PBRTextureSet {
  const col = document.createElement('canvas');
  col.width = size;
  col.height = size;
  const cCtx = col.getContext('2d')!;
  const cImg = cCtx.createImageData(size, size);

  const rgh = document.createElement('canvas');
  rgh.width = size;
  rgh.height = size;
  const rCtx = rgh.getContext('2d')!;
  const rImg = rCtx.createImageData(size, size);

  const height = new Float32Array(size * size);

  const tiles = 2;
  const tileSize = size / tiles;
  const resScale = size / 512;
  const invScale = 512 / size;
  const groutHalf = 1.4 * resScale;
  const bevel = 4.2 * resScale;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const tx = Math.floor(x / tileSize);
      const ty = Math.floor(y / tileSize);
      const lx = x - tx * tileSize;
      const ly = y - ty * tileSize;
      const tileId = ty * tiles + tx + 1;

      const edgeDist = Math.min(lx, tileSize - 1 - lx, ly, tileSize - 1 - ly);
      const isGrout = edgeDist < groutHalf;
      const bevelFactor = THREE.MathUtils.clamp((edgeDist - groutHalf) / bevel, 0, 1);

      const ox = seeded(tileId * 13.7) * 28;
      const oy = seeded(tileId * 29.3) * 28;
      const tileWarmth = (seeded(tileId * 7.1) - 0.5) * 6;

      // Diagonal natural Roman/Nero marble vein flow (resolution-independent)
      const sx = lx * invScale;
      const sy = ly * invScale;
      const warp = fbm(sx * 0.011 + ox, sy * 0.011 + oy, 4);
      const secondaryWarp = fbm(sx * 0.022 + oy, sy * 0.022 + ox, 3);
      const diagCoord = (sx * 0.0085 + sy * 0.0065) + warp * 1.45;
      const primaryVein = Math.pow(Math.max(0, 1 - Math.abs(Math.sin(diagCoord * Math.PI * 2.1))), 12);
      const softDrift = Math.pow(Math.max(0, 1 - Math.abs(Math.sin((diagCoord + 0.35 + secondaryWarp * 0.5) * Math.PI * 1.6))), 4.5);
      const goldWhisper = Math.pow(Math.max(0, 1 - Math.abs(Math.sin((diagCoord * 1.4 + secondaryWarp * 0.7) * Math.PI * 2.4))), 22);

      const i4 = (y * size + x) * 4;
      if (isGrout) {
        cImg.data[i4] = 15;
        cImg.data[i4 + 1] = 13;
        cImg.data[i4 + 2] = 11;
        cImg.data[i4 + 3] = 255;

        rImg.data[i4] = 225;
        rImg.data[i4 + 1] = 225;
        rImg.data[i4 + 2] = 225;
        rImg.data[i4 + 3] = 255;

        height[y * size + x] = 0.14;
      } else {
        // Dark honed Nero/Roman smoked marble base with warm taupe & subtle antique-gold veins
        let r = 38 + tileWarmth * 0.8 + softDrift * 16 + primaryVein * 28;
        let g = 35 + tileWarmth * 0.7 + softDrift * 14 + primaryVein * 24;
        let b = 31 + tileWarmth * 0.6 + softDrift * 11 + primaryVein * 19;

        // Delicate warm brushed-brass mineral vein whisper
        r += goldWhisper * 46;
        g += goldWhisper * 32;
        b += goldWhisper * 14;

        cImg.data[i4] = THREE.MathUtils.clamp(Math.round(r), 0, 255);
        cImg.data[i4 + 1] = THREE.MathUtils.clamp(Math.round(g), 0, 255);
        cImg.data[i4 + 2] = THREE.MathUtils.clamp(Math.round(b), 0, 255);
        cImg.data[i4 + 3] = 255;

        // Mirror-honed stone polish with subtle mineral vein variation
        const rv = THREE.MathUtils.clamp(
          Math.round(46 + secondaryWarp * 26 + primaryVein * 16 + (1 - bevelFactor) * 42),
          30,
          148
        );
        rImg.data[i4] = rv;
        rImg.data[i4 + 1] = rv;
        rImg.data[i4 + 2] = rv;
        rImg.data[i4 + 3] = 255;

        height[y * size + x] = 0.6 + bevelFactor * 0.34 - primaryVein * 0.04;
      }
    }
  }

  cCtx.putImageData(cImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  const map = finalizeColorTex(col, repeatX, repeatY, anisotropy);
  const roughnessMap = finalizeDataTex(rgh, repeatX, repeatY, Math.max(1, anisotropy));
  const normalMap = buildNormalMapFromHeight(height, size, 1.4, repeatX, repeatY, Math.max(1, anisotropy));

  return {
    map,
    roughnessMap,
    normalMap,
    dispose: () => {
      map.dispose();
      roughnessMap.dispose();
      normalMap.dispose();
    },
  };
}

/**
 * Large-format honed warm beige architectural limestone / Roman travertine slab PBR set
 * for exhibition wings.
 */
export function createWarmLimestonePBR(
  repeatX = 4,
  repeatY = 4,
  size = 512,
  anisotropy = 12
): PBRTextureSet {
  const col = document.createElement('canvas');
  col.width = size;
  col.height = size;
  const cCtx = col.getContext('2d')!;
  const cImg = cCtx.createImageData(size, size);

  const rgh = document.createElement('canvas');
  rgh.width = size;
  rgh.height = size;
  const rCtx = rgh.getContext('2d')!;
  const rImg = rCtx.createImageData(size, size);

  const height = new Float32Array(size * size);

  const tiles = 2;
  const tileSize = size / tiles;
  const resScale = size / 512;
  const invScale = 512 / size;
  const groutHalf = 1.6 * resScale;
  const bevel = 4.5 * resScale;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const tx = Math.floor(x / tileSize);
      const ty = Math.floor(y / tileSize);
      const lx = x - tx * tileSize;
      const ly = y - ty * tileSize;
      const tileId = ty * tiles + tx + 1;

      const edgeDist = Math.min(lx, tileSize - 1 - lx, ly, tileSize - 1 - ly);
      const isGrout = edgeDist < groutHalf;
      const bevelFactor = THREE.MathUtils.clamp((edgeDist - groutHalf) / bevel, 0, 1);

      const ox = seeded(tileId * 19.1) * 20;
      const oy = seeded(tileId * 37.3) * 20;
      const tone = (seeded(tileId * 11.3) - 0.5) * 9;

      const sx = lx * invScale;
      const sy = ly * invScale;
      const warp = fbm(sx * 0.012 + ox, sy * 0.016 + oy, 3);
      const strata = fbm(sx * 0.008 + ox + warp * 0.8, sy * 0.048 + oy + warp * 0.5, 4);
      const pore = fbm(sx * 0.14 + ox, sy * 0.14 + oy, 2);
      const microDip = pore < 0.25 ? (0.25 - pore) * 1.4 : 0;

      const i4 = (y * size + x) * 4;
      if (isGrout) {
        cImg.data[i4] = 16;
        cImg.data[i4 + 1] = 14;
        cImg.data[i4 + 2] = 12;
        cImg.data[i4 + 3] = 255;

        rImg.data[i4] = 225;
        rImg.data[i4 + 1] = 225;
        rImg.data[i4 + 2] = 225;
        rImg.data[i4 + 3] = 255;

        height[y * size + x] = 0.12;
      } else {
        // Rich dark smoked basalt-travertine limestone slabs
        const r = 49 + tone * 0.7 + (strata - 0.5) * 14 - microDip * 12;
        const g = 44 + tone * 0.65 + (strata - 0.5) * 12 - microDip * 11;
        const b = 38 + tone * 0.6 + (strata - 0.5) * 10 - microDip * 10;

        cImg.data[i4] = THREE.MathUtils.clamp(Math.round(r), 0, 255);
        cImg.data[i4 + 1] = THREE.MathUtils.clamp(Math.round(g), 0, 255);
        cImg.data[i4 + 2] = THREE.MathUtils.clamp(Math.round(b), 0, 255);
        cImg.data[i4 + 3] = 255;

        const rv = THREE.MathUtils.clamp(
          Math.round(80 + (1 - strata) * 32 + microDip * 82 + (1 - bevelFactor) * 46),
          52,
          208
        );
        rImg.data[i4] = rv;
        rImg.data[i4 + 1] = rv;
        rImg.data[i4 + 2] = rv;
        rImg.data[i4 + 3] = 255;

        height[y * size + x] = 0.58 + bevelFactor * 0.34 + strata * 0.04 - microDip * 0.12;
      }
    }
  }

  cCtx.putImageData(cImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  const map = finalizeColorTex(col, repeatX, repeatY, anisotropy);
  const roughnessMap = finalizeDataTex(rgh, repeatX, repeatY, Math.max(1, anisotropy));
  const normalMap = buildNormalMapFromHeight(height, size, 1.5, repeatX, repeatY, Math.max(1, anisotropy));

  return {
    map,
    roughnessMap,
    normalMap,
    dispose: () => {
      map.dispose();
      roughnessMap.dispose();
      normalMap.dispose();
    },
  };
}

/**
 * Smooth museum-grade warm gallery white plaster PBR set
 * (clean, serene, uniform architectural finish with subtle micro-mineral tooth, zero blotchy clouds).
 */
export function createWhitePlasterPBR(
  repeatX = 2.5,
  repeatY = 1.5,
  size = 256,
  anisotropy = 8
): PBRTextureSet {
  const col = document.createElement('canvas');
  col.width = size;
  col.height = size;
  const cCtx = col.getContext('2d')!;
  const cImg = cCtx.createImageData(size, size);

  const rgh = document.createElement('canvas');
  rgh.width = size;
  rgh.height = size;
  const rCtx = rgh.getContext('2d')!;
  const rImg = rCtx.createImageData(size, size);

  const height = new Float32Array(size * size);
  const invScale = 256 / size;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const micro = fbm(x * 0.09 * invScale, y * 0.09 * invScale, 2);
      const grit = hash2(x * 0.9 * invScale, y * 0.9 * invScale);
      const lum = 48 + (micro - 0.5) * 3.5 + (grit - 0.5) * 2.5;

      const i4 = (y * size + x) * 4;
      cImg.data[i4] = THREE.MathUtils.clamp(Math.round(lum + 4), 0, 255);
      cImg.data[i4 + 1] = THREE.MathUtils.clamp(Math.round(lum + 1), 0, 255);
      cImg.data[i4 + 2] = THREE.MathUtils.clamp(Math.round(lum - 3), 0, 255);
      cImg.data[i4 + 3] = 255;

      const rv = THREE.MathUtils.clamp(Math.round(224 + (micro - 0.5) * 14 + (grit - 0.5) * 10), 198, 248);
      rImg.data[i4] = rv;
      rImg.data[i4 + 1] = rv;
      rImg.data[i4 + 2] = rv;
      rImg.data[i4 + 3] = 255;

      height[y * size + x] = 0.5 + (micro - 0.5) * 0.08 + (grit - 0.5) * 0.05;
    }
  }

  cCtx.putImageData(cImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  const map = finalizeColorTex(col, repeatX, repeatY, anisotropy);
  const roughnessMap = finalizeDataTex(rgh, repeatX, repeatY, Math.max(1, Math.min(8, anisotropy)));
  const normalMap = buildNormalMapFromHeight(height, size, 0.45, repeatX, repeatY, Math.max(1, Math.min(8, anisotropy)));

  return {
    map,
    roughnessMap,
    normalMap,
    dispose: () => {
      map.dispose();
      roughnessMap.dispose();
      normalMap.dispose();
    },
  };
}

/**
 * Refined linear anisotropic brushed champagne metal PBR set
 * (pale warm luxury champagne-gold rather than heavy yellow brass).
 */
export function createChampagneMetalPBR(
  repeatX = 1,
  repeatY = 1,
  size = 256,
  anisotropy = 8
): PBRTextureSet {
  const col = document.createElement('canvas');
  col.width = size;
  col.height = size;
  const cCtx = col.getContext('2d')!;
  const cImg = cCtx.createImageData(size, size);

  const rgh = document.createElement('canvas');
  rgh.width = size;
  rgh.height = size;
  const rCtx = rgh.getContext('2d')!;
  const rImg = rCtx.createImageData(size, size);

  const height = new Float32Array(size * size);
  const invScale = 256 / size;

  for (let y = 0; y < size; y++) {
    const rowStreak = hash2(y * 1.7 * invScale, 3.1) - 0.5;
    for (let x = 0; x < size; x++) {
      const fine = valueNoise(x * 0.04 * invScale, y * 1.8 * invScale) - 0.5;
      const micro = hash2(x * 0.2 * invScale, y * 2.5 * invScale) - 0.5;
      const brush = rowStreak * 0.5 + fine * 0.35 + micro * 0.15;

      const i4 = (y * size + x) * 4;
      cImg.data[i4] = THREE.MathUtils.clamp(Math.round(196 + brush * 22), 140, 235);
      cImg.data[i4 + 1] = THREE.MathUtils.clamp(Math.round(158 + brush * 20), 110, 200);
      cImg.data[i4 + 2] = THREE.MathUtils.clamp(Math.round(92 + brush * 14), 60, 140);
      cImg.data[i4 + 3] = 255;

      const rv = THREE.MathUtils.clamp(Math.round(68 + brush * 30), 40, 118);
      rImg.data[i4] = rv;
      rImg.data[i4 + 1] = rv;
      rImg.data[i4 + 2] = rv;
      rImg.data[i4 + 3] = 255;

      height[y * size + x] = 0.5 + brush * 0.3;
    }
  }

  cCtx.putImageData(cImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  const map = finalizeColorTex(col, repeatX, repeatY, anisotropy);
  const roughnessMap = finalizeDataTex(rgh, repeatX, repeatY, Math.max(1, Math.min(8, anisotropy)));
  const normalMap = buildNormalMapFromHeight(height, size, 0.55, repeatX, repeatY, Math.max(1, Math.min(8, anisotropy)));

  return {
    map,
    roughnessMap,
    normalMap,
    dispose: () => {
      map.dispose();
      roughnessMap.dispose();
      normalMap.dispose();
    },
  };
}

/**
 * Refined warm champagne white-oak wood PBR set for frames, handrails & gallery details.
 */
export function createWarmOakPBR(
  repeatX = 1,
  repeatY = 1,
  size = 256,
  anisotropy = 8
): PBRTextureSet {
  const col = document.createElement('canvas');
  col.width = size;
  col.height = size;
  const cCtx = col.getContext('2d')!;
  const cImg = cCtx.createImageData(size, size);

  const rgh = document.createElement('canvas');
  rgh.width = size;
  rgh.height = size;
  const rCtx = rgh.getContext('2d')!;
  const rImg = rCtx.createImageData(size, size);

  const height = new Float32Array(size * size);
  const invScale = 256 / size;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const warp = fbm(x * 0.015 * invScale, y * 0.008 * invScale, 3);
      const ring = Math.sin((x * 0.14 * invScale + warp * 5.0) * Math.PI) * 0.5 + 0.5;
      const pore = fbm(x * 0.35 * invScale, y * 0.04 * invScale, 2);
      const tone = ring * 0.62 + pore * 0.38;

      const i4 = (y * size + x) * 4;
      cImg.data[i4] = THREE.MathUtils.clamp(Math.round(42 + tone * 34), 20, 96);
      cImg.data[i4 + 1] = THREE.MathUtils.clamp(Math.round(28 + tone * 24), 12, 72);
      cImg.data[i4 + 2] = THREE.MathUtils.clamp(Math.round(19 + tone * 16), 8, 52);
      cImg.data[i4 + 3] = 255;

      const rv = THREE.MathUtils.clamp(Math.round(118 + (1 - tone) * 44), 84, 185);
      rImg.data[i4] = rv;
      rImg.data[i4 + 1] = rv;
      rImg.data[i4 + 2] = rv;
      rImg.data[i4 + 3] = 255;

      height[y * size + x] = 0.5 + tone * 0.28;
    }
  }

  cCtx.putImageData(cImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  const map = finalizeColorTex(col, repeatX, repeatY, anisotropy);
  const roughnessMap = finalizeDataTex(rgh, repeatX, repeatY, Math.max(1, Math.min(8, anisotropy)));
  const normalMap = buildNormalMapFromHeight(height, size, 0.8, repeatX, repeatY, Math.max(1, Math.min(8, anisotropy)));

  return {
    map,
    roughnessMap,
    normalMap,
    dispose: () => {
      map.dispose();
      roughnessMap.dispose();
      normalMap.dispose();
    },
  };
}

/**
 * Full-grain Italian espresso-cognac aniline leather PBR set
 * with organic hide pull-up patina, delicate pebbled grain & subtle micro-creasing.
 */
export function createAnilineLeatherPBR(
  repeatX = 2,
  repeatY = 2,
  size = 256,
  anisotropy = 8
): PBRTextureSet {
  const col = document.createElement('canvas');
  col.width = size;
  col.height = size;
  const cCtx = col.getContext('2d')!;
  const cImg = cCtx.createImageData(size, size);

  const rgh = document.createElement('canvas');
  rgh.width = size;
  rgh.height = size;
  const rCtx = rgh.getContext('2d')!;
  const rImg = rCtx.createImageData(size, size);

  const height = new Float32Array(size * size);
  const invScale = 256 / size;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const sx = x * invScale;
      const sy = y * invScale;

      // Soft organic hide mottling / pull-up warmth
      const patina = fbm(sx * 0.024, sy * 0.024, 3);
      // Medium leather grain pebble cells
      const pebbleA = Math.sin(sx * 0.62 + fbm(sx * 0.14, sy * 0.14, 2) * 3.1);
      const pebbleB = Math.sin(sy * 0.62 + fbm(sx * 0.14 + 7.4, sy * 0.14 + 3.2, 2) * 3.1);
      const pebble = (pebbleA * pebbleB) * 0.5 + 0.5;
      const fine = fbm(sx * 0.28 + 11.2, sy * 0.28 + 4.7, 2);
      // Subtle organic leather micro-crease valleys
      const creaseWave = Math.abs(Math.sin((sx * 0.05 + sy * 0.04 + patina * 2.2) * Math.PI));
      const crease = creaseWave < 0.08 ? (0.08 - creaseWave) / 0.08 : 0;

      const h = THREE.MathUtils.clamp(
        0.5 + pebble * 0.24 + fine * 0.12 - crease * 0.26,
        0,
        1
      );
      height[y * size + x] = h;

      // Rich cognac-espresso aniline dye (brighter warm amber on raised grain & patina)
      const lift = (patina - 0.5) * 26 + (pebble - 0.5) * 14 - crease * 18;
      const r = 74 + lift * 1.15;
      const g = 43 + lift * 0.72;
      const b = 27 + lift * 0.48;

      const i4 = (y * size + x) * 4;
      cImg.data[i4] = THREE.MathUtils.clamp(Math.round(r), 22, 128);
      cImg.data[i4 + 1] = THREE.MathUtils.clamp(Math.round(g), 12, 82);
      cImg.data[i4 + 2] = THREE.MathUtils.clamp(Math.round(b), 8, 56);
      cImg.data[i4 + 3] = 255;

      // Supple satin sheen on raised pebbles, slightly matte in crevices/creases
      const rv = THREE.MathUtils.clamp(
        Math.round(112 + (1 - pebble) * 38 + crease * 54 + (0.5 - patina) * 16),
        78,
        196
      );
      rImg.data[i4] = rv;
      rImg.data[i4 + 1] = rv;
      rImg.data[i4 + 2] = rv;
      rImg.data[i4 + 3] = 255;
    }
  }

  cCtx.putImageData(cImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  const map = finalizeColorTex(col, repeatX, repeatY, anisotropy);
  const roughnessMap = finalizeDataTex(rgh, repeatX, repeatY, Math.max(1, Math.min(8, anisotropy)));
  const normalMap = buildNormalMapFromHeight(height, size, 1.35, repeatX, repeatY, Math.max(1, Math.min(8, anisotropy)));

  return {
    map,
    roughnessMap,
    normalMap,
    dispose: () => {
      map.dispose();
      roughnessMap.dispose();
      normalMap.dispose();
    },
  };
}

/**
 * Subtle baked vertical ambient occlusion gradient strip for floor-wall & ceiling-wall corners.
 */
export function createVerticalAOStrip(): THREE.CanvasTexture {
  const w = 16;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, h, 0, 0);
  grad.addColorStop(0.0, 'rgba(0,0,0,0.62)');
  grad.addColorStop(0.25, 'rgba(0,0,0,0.3)');
  grad.addColorStop(0.6, 'rgba(0,0,0,0.08)');
  grad.addColorStop(1.0, 'rgba(0,0,0,0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);
  return new THREE.CanvasTexture(canvas);
}

/**
 * Generates a soft double-falloff contact shadow radial gradient disc for grounded furniture.
 */
export function createContactShadowMap(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(
    size / 2,
    size / 2,
    size * 0.05,
    size / 2,
    size / 2,
    size * 0.49
  );
  grad.addColorStop(0, 'rgba(0,0,0,0.68)');
  grad.addColorStop(0.32, 'rgba(0,0,0,0.36)');
  grad.addColorStop(0.68, 'rgba(0,0,0,0.11)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  return new THREE.CanvasTexture(canvas);
}

/**
 * Generates high-DPI warm ivory & champagne doorway header signage plaque texture.
 */
export function createArchSignTexture(code: string, title: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 240;
  const ctx = canvas.getContext('2d')!;

  const bg = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
  bg.addColorStop(0, '#181512');
  bg.addColorStop(0.5, '#211D19');
  bg.addColorStop(1, '#15120F');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.strokeStyle = 'rgba(206, 166, 102, 0.55)';
  ctx.lineWidth = 3;
  ctx.strokeRect(10, 10, canvas.width - 20, canvas.height - 20);
  ctx.strokeStyle = 'rgba(206, 166, 102, 0.22)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(20, 20, canvas.width - 40, canvas.height - 40);

  ctx.textAlign = 'center';
  ctx.fillStyle = '#D4A86A';
  ctx.font = '500 24px "IBM Plex Mono", monospace';
  ctx.fillText(code.toUpperCase().split('').join(' '), canvas.width / 2, 82);

  ctx.fillStyle = '#F5EFE4';
  ctx.font = '400 84px "Cormorant Garamond", Georgia, serif';
  ctx.fillText(title, canvas.width / 2, 174);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 12;
  return tex;
}

/**
 * Generates crisp archival dark bronze & brass engraved wall plaque texture mounted beside each frame.
 */
export function createExhibitPlaqueTexture(artwork: Artwork): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 320;
  const ctx = canvas.getContext('2d')!;

  const bg = ctx.createLinearGradient(0, 0, 512, 320);
  bg.addColorStop(0, '#1B1814');
  bg.addColorStop(1, '#13110E');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.strokeStyle = 'rgba(212, 168, 106, 0.34)';
  ctx.lineWidth = 3;
  ctx.strokeRect(8, 8, canvas.width - 16, canvas.height - 16);

  ctx.fillStyle = '#D4A86A';
  ctx.font = '500 22px "IBM Plex Mono", monospace';
  ctx.fillText(artwork.accessionNumber, 36, 62);

  ctx.fillStyle = '#F6F1E8';
  ctx.font = '500 42px "Cormorant Garamond", Georgia, serif';
  const words = artwork.title.split(' ');
  let line = '';
  let y = 128;
  let drawn = 0;
  for (let i = 0; i < words.length; i++) {
    const candidate = line ? `${line} ${words[i]}` : words[i];
    if (ctx.measureText(candidate).width > canvas.width - 72 && line) {
      ctx.fillText(line, 36, y);
      line = words[i];
      y += 48;
      drawn++;
      if (drawn >= 2) break;
    } else {
      line = candidate;
    }
  }
  if (drawn < 2 && line) ctx.fillText(line, 36, y);

  ctx.fillStyle = 'rgba(212, 168, 106, 0.38)';
  ctx.fillRect(36, 224, 64, 2);

  ctx.fillStyle = '#BDB2A1';
  ctx.font = '400 25px "DM Sans", sans-serif';
  ctx.fillText(`${artwork.photographer}  ·  ${artwork.year}`, 36, 272);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/**
 * Generates brushed dark bronze sculpture pedestal title plaque texture.
 */
export function createSculpturePlaqueTexture(title: string, subtitle: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 192;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#181512';
  ctx.fillRect(0, 0, 512, 192);
  ctx.strokeStyle = 'rgba(212, 168, 106, 0.55)';
  ctx.lineWidth = 4;
  ctx.strokeRect(8, 8, 496, 176);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#F5EFE4';
  ctx.font = '500 44px "Cormorant Garamond", Georgia, serif';
  ctx.fillText(title, 256, 94);
  ctx.fillStyle = '#C9A063';
  ctx.font = '500 22px "IBM Plex Mono", monospace';
  ctx.fillText(subtitle.toUpperCase(), 256, 142);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}
