import * as THREE from 'three';

function hash2(x: number, y: number): number {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}

function finalizeTex(
  canvas: HTMLCanvasElement,
  repeatX = 1,
  repeatY = 1,
  isColor = true,
  anisotropy = 8
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = anisotropy;
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export interface CampusSurfacePBR {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  normalMap?: THREE.CanvasTexture;
  dispose: () => void;
}

/**
 * Generates a seamless tangent-space normal map from a 2D grayscale height array (0..255).
 */
function buildNormalMapFromHeight(
  heights: Float32Array,
  w: number,
  h: number,
  strength: number,
  anisotropy: number
): THREE.CanvasTexture {
  const [nc, nctx] = makeCanvas(w, h);
  const out = nctx.createImageData(w, h);
  for (let y = 0; y < h; y++) {
    const y0 = (y - 1 + h) % h;
    const y1 = (y + 1) % h;
    for (let x = 0; x < w; x++) {
      const x0 = (x - 1 + w) % w;
      const x1 = (x + 1) % w;
      const dx = (heights[y * w + x1] - heights[y * w + x0]) * strength;
      const dy = (heights[y1 * w + x] - heights[y0 * w + x]) * strength;
      const invLen = 1 / Math.sqrt(dx * dx + dy * dy + 1);
      const nx = -dx * invLen;
      const ny = -dy * invLen;
      const nz = invLen;
      const i = (y * w + x) * 4;
      out.data[i] = Math.round((nx * 0.5 + 0.5) * 255);
      out.data[i + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      out.data[i + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      out.data[i + 3] = 255;
    }
  }
  nctx.putImageData(out, 0, 0);
  return finalizeTex(nc, 1, 1, false, Math.min(4, anisotropy));
}

/**
 * High-resolution fine-aggregate asphalt PBR (color + roughness + normal map)
 * with wheel-track polish, subtle tar cracks, gutter AO darkening, and lane stripes.
 * U = across road width (0..1), V = along road length (tiled).
 */
export function createRoadAsphaltPBR(anisotropy = 8): CampusSurfacePBR {
  const w = 1024;
  const h = 1024;
  const [c, ctx] = makeCanvas(w, h);
  const [r, rctx] = makeCanvas(w, h);

  const img = ctx.createImageData(w, h);
  const rimg = rctx.createImageData(w, h);
  const heights = new Float32Array(w * h);

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      // Multi-octave mineral asphalt grain & macro patchiness
      const fine = hash2(x * 0.92, y * 0.92) - 0.5;
      const med = hash2(Math.floor(x * 0.25), Math.floor(y * 0.25)) - 0.5;
      const macro =
        Math.sin(x * 0.014 + Math.cos(y * 0.011) * 1.4) *
        Math.cos(y * 0.013 + Math.sin(x * 0.009) * 1.2);

      // Subtle tire-track polishing & darkening down both lane centers
      const u = x / w;
      const laneWear =
        Math.exp(-Math.pow((u - 0.27) / 0.085, 2)) +
        Math.exp(-Math.pow((u - 0.73) / 0.085, 2));

      // Edge gutter AO darkening next to concrete curbs
      const edgeDist = Math.min(u, 1 - u);
      const gutterAO = Math.max(0, 1 - edgeDist / 0.075);

      // Occasional sealed longitudinal tar crack line
      const crackWave = Math.sin(y * 0.018) * 14 + Math.sin(y * 0.053) * 4;
      const crackDist = Math.abs(x - (w * 0.61 + crackWave));
      const inCrack = crackDist < 2.1 && y > 140 && y < 860 ? 1 - crackDist / 2.1 : 0;

      const i = (y * w + x) * 4;
      const base =
        39 + fine * 19 + med * 10 + macro * 5 - laneWear * 6 - gutterAO * 10 - inCrack * 16;

      img.data[i] = Math.max(15, Math.min(88, base));
      img.data[i + 1] = Math.max(15, Math.min(90, base + 1));
      img.data[i + 2] = Math.max(17, Math.min(94, base + 3));
      img.data[i + 3] = 255;

      // Roughness: tire tracks slightly smoother (specular dusk gleam), aggregate rougher, tar seam glossy
      const rv =
        214 + fine * 28 + med * 14 - laneWear * 42 + gutterAO * 14 - inCrack * 115;
      const clampedR = Math.max(78, Math.min(246, rv));
      rimg.data[i] = clampedR;
      rimg.data[i + 1] = clampedR;
      rimg.data[i + 2] = clampedR;
      rimg.data[i + 3] = 255;

      // Height field for crisp micro-grain normal map
      heights[y * w + x] = 0.5 + fine * 0.36 + med * 0.14 - inCrack * 0.25;
    }
  }
  ctx.putImageData(img, 0, 0);
  rctx.putImageData(rimg, 0, 0);

  // Subtle weathered rectangular patch on right lane edge for realism
  ctx.fillStyle = 'rgba(28, 30, 34, 0.42)';
  ctx.fillRect(w * 0.68, h * 0.28, w * 0.16, h * 0.11);
  ctx.strokeStyle = 'rgba(14, 14, 16, 0.7)';
  ctx.lineWidth = 4;
  ctx.strokeRect(w * 0.68, h * 0.28, w * 0.16, h * 0.11);

  // Crisp solid warm-ivory shoulder edge lines (with subtle wear specks)
  ctx.fillStyle = 'rgba(220, 214, 200, 0.92)';
  ctx.fillRect(34, 0, 18, h);
  ctx.fillRect(w - 52, 0, 18, h);

  // Refined warm champagne-amber dashed center divider
  ctx.fillStyle = 'rgba(208, 168, 108, 0.92)';
  ctx.fillRect(w / 2 - 7, 72, 14, 340);
  ctx.fillRect(w / 2 - 7, 584, 14, 340);

  // Painted paint markings stay moderately matte
  rctx.fillStyle = '#B8B8B8';
  rctx.fillRect(34, 0, 18, h);
  rctx.fillRect(w - 52, 0, 18, h);
  rctx.fillRect(w / 2 - 7, 72, 14, 340);
  rctx.fillRect(w / 2 - 7, 584, 14, 340);

  const map = finalizeTex(c, 1, 1, true, anisotropy);
  const roughnessMap = finalizeTex(r, 1, 1, false, Math.min(4, anisotropy));
  const normalMap = buildNormalMapFromHeight(heights, w, h, 1.85, anisotropy);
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
 * Plain dark parking-lot asphalt texture (without center divider lines), with micro-grain normal map.
 */
export function createParkingAsphaltPBR(anisotropy = 8): CampusSurfacePBR {
  const s = 512;
  const [c, ctx] = makeCanvas(s, s);
  const [r, rctx] = makeCanvas(s, s);
  const img = ctx.createImageData(s, s);
  const rimg = rctx.createImageData(s, s);
  const heights = new Float32Array(s * s);
  for (let y = 0; y < s; y++) {
    for (let x = 0; x < s; x++) {
      const fine = hash2(x * 1.05, y * 1.05) - 0.5;
      const med = hash2(Math.floor(x * 0.2), Math.floor(y * 0.2)) - 0.5;
      const i = (y * s + x) * 4;
      const v = Math.max(18, Math.min(72, 37 + fine * 18 + med * 9));
      img.data[i] = v;
      img.data[i + 1] = v + 1;
      img.data[i + 2] = v + 3;
      img.data[i + 3] = 255;
      const rv = Math.max(138, Math.min(242, 214 + fine * 28));
      rimg.data[i] = rv;
      rimg.data[i + 1] = rv;
      rimg.data[i + 2] = rv;
      rimg.data[i + 3] = 255;
      heights[y * s + x] = 0.5 + fine * 0.34 + med * 0.12;
    }
  }
  ctx.putImageData(img, 0, 0);
  rctx.putImageData(rimg, 0, 0);
  const map = finalizeTex(c, 8, 4, true, anisotropy);
  const roughnessMap = finalizeTex(r, 8, 4, false, Math.min(4, anisotropy));
  const normalMap = buildNormalMapFromHeight(heights, s, s, 1.5, anisotropy);
  normalMap.repeat.set(8, 4);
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
 * Large-format honed warm-travertine stone plaza pavers.
 */
export function createPlazaStonePBR(repeatX = 10, repeatY = 8, anisotropy = 8): CampusSurfacePBR {
  const s = 512;
  const [c, ctx] = makeCanvas(s, s);
  const [r, rctx] = makeCanvas(s, s);

  ctx.fillStyle = '#3B3630';
  ctx.fillRect(0, 0, s, s);
  rctx.fillStyle = '#BFBFBF';
  rctx.fillRect(0, 0, s, s);

  const cols = 4;
  const rows = 4;
  const cw = s / cols;
  const rh = s / rows;

  for (let row = 0; row < rows; row++) {
    const xOffset = (row % 2) * (cw * 0.5);
    for (let col = -1; col <= cols; col++) {
      const tone = Math.round(52 + hash2(col * 3.1 + row, row * 7.4) * 18);
      const px = col * cw + xOffset;
      const py = row * rh;
      ctx.fillStyle = `rgb(${tone + 6}, ${tone + 2}, ${tone - 3})`;
      ctx.fillRect(px + 2, py + 2, cw - 4, rh - 4);

      const rt = Math.round(145 + hash2(col * 5.2, row * 2.3) * 45);
      rctx.fillStyle = `rgb(${rt}, ${rt}, ${rt})`;
      rctx.fillRect(px + 2, py + 2, cw - 4, rh - 4);
    }
  }

  // Subtle joint darkening
  ctx.strokeStyle = 'rgba(15, 13, 11, 0.65)';
  ctx.lineWidth = 3;
  for (let row = 0; row <= rows; row++) {
    ctx.beginPath();
    ctx.moveTo(0, row * rh);
    ctx.lineTo(s, row * rh);
    ctx.stroke();
  }

  const map = finalizeTex(c, repeatX, repeatY, true, anisotropy);
  const roughnessMap = finalizeTex(r, repeatX, repeatY, false, Math.min(4, anisotropy));
  return {
    map,
    roughnessMap,
    dispose: () => {
      map.dispose();
      roughnessMap.dispose();
    },
  };
}

/**
 * Rich multi-layered natural parkland meadow lawn texture (fescue tufts, clover patches, warm soil undertone).
 */
export function createParkGrassTexture(repeatX = 32, repeatY = 32): THREE.CanvasTexture {
  const s = 512;
  const [c, ctx] = makeCanvas(s, s);
  const img = ctx.createImageData(s, s);
  for (let y = 0; y < s; y++) {
    for (let x = 0; x < s; x++) {
      const fine = hash2(x * 0.92, y * 0.92);
      const blade = hash2(Math.floor(x * 0.45), Math.floor(y * 0.25));
      const macro =
        Math.sin(x * 0.022 + Math.cos(y * 0.018) * 1.6) *
        Math.cos(y * 0.021 + Math.sin(x * 0.017) * 1.5);
      const drySpeck = hash2(Math.floor(x * 0.35), Math.floor(y * 0.35)) > 0.91 ? 1 : 0;

      const i = (y * s + x) * 4;
      const r = 24 + fine * 12 + blade * 10 + macro * 6 + drySpeck * 11;
      const g = 40 + fine * 18 + blade * 14 + macro * 9 + drySpeck * 4;
      const b = 22 + fine * 9 + blade * 7 + macro * 4;

      img.data[i] = Math.min(78, Math.max(12, Math.round(r)));
      img.data[i + 1] = Math.min(96, Math.max(18, Math.round(g)));
      img.data[i + 2] = Math.min(64, Math.max(10, Math.round(b)));
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return finalizeTex(c, repeatX, repeatY, true, 6);
}

/**
 * Architectural signage plaque texture for exterior museum fascia, ticket kiosk, and road signs.
 */
export function createCampusSignTexture(
  kicker: string,
  headline: string,
  accent = '#D4A373',
  bg = '#151311',
  textColor = '#F5F1E8'
): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(1024, 256);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, c.width, c.height);

  // Fine hairline champagne inner border
  ctx.strokeStyle = 'rgba(212, 163, 115, 0.5)';
  ctx.lineWidth = 4;
  ctx.strokeRect(18, 18, c.width - 36, c.height - 36);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  ctx.fillStyle = accent;
  ctx.font = '500 28px "JetBrains Mono", ui-monospace, monospace';
  ctx.fillText(kicker.toUpperCase(), c.width / 2, 76);

  ctx.fillStyle = textColor;
  ctx.font = '500 78px "Cormorant Garamond", Georgia, serif';
  ctx.fillText(headline, c.width / 2, 160);

  const tex = new THREE.CanvasTexture(c);
  tex.anisotropy = 8;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Directional campus road sign texture.
 */
export function createRoadSignTexture(line1: string, line2: string, arrow: string): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 224);
  ctx.fillStyle = '#171614';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.strokeStyle = '#C8A16B';
  ctx.lineWidth = 6;
  ctx.strokeRect(12, 12, c.width - 24, c.height - 24);

  ctx.fillStyle = '#D4A373';
  ctx.font = '600 58px sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(arrow, 36, 112);

  ctx.fillStyle = '#F5F1E8';
  ctx.font = '600 42px sans-serif';
  ctx.fillText(line1, 118, 86);

  ctx.fillStyle = '#B8AE9E';
  ctx.font = '400 28px "JetBrains Mono", monospace';
  ctx.fillText(line2, 118, 144);

  const tex = new THREE.CanvasTexture(c);
  tex.anisotropy = 8;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Procedural twilight horizon sky dome canvas gradient (crisp deep indigo -> warm amber horizon band).
 */
export function createTwilightSkyTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(32, 512);
  const grad = ctx.createLinearGradient(0, 0, 0, 512);
  // Keep both poles in the same twilight family. The previous near-black
  // lower stop made the inside of the sky sphere read as a giant black disc
  // whenever the camera turned upward near the park.
  grad.addColorStop(0.0, '#142443');
  grad.addColorStop(0.32, '#1F3658');
  grad.addColorStop(0.47, '#425873');
  grad.addColorStop(0.51, '#A1744E'); // warm architectural evening horizon glow
  grad.addColorStop(0.56, '#342D31');
  grad.addColorStop(1.0, '#17243A');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 32, 512);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Crisp realistic roadside traffic sign texture (SPEED 25, SLOW BUMP, PED CROSSING).
 */
export function createTrafficSignTexture(kind: 'speed_25' | 'bump' | 'ped_xing'): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 256);
  ctx.clearRect(0, 0, 256, 256);

  if (kind === 'speed_25') {
    ctx.fillStyle = '#ECE7DC';
    ctx.fillRect(16, 8, 224, 240);
    ctx.strokeStyle = '#181818';
    ctx.lineWidth = 10;
    ctx.strokeRect(24, 16, 208, 224);

    ctx.fillStyle = '#181818';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '700 30px sans-serif';
    ctx.fillText('SPEED', 128, 62);
    ctx.fillText('LIMIT', 128, 98);
    ctx.font = '800 92px sans-serif';
    ctx.fillText('25', 128, 178);
  } else {
    // High-visibility amber warning diamond panel
    ctx.fillStyle = '#D99E2B';
    ctx.beginPath();
    ctx.moveTo(128, 12);
    ctx.lineTo(244, 128);
    ctx.lineTo(128, 244);
    ctx.lineTo(12, 128);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#171512';
    ctx.lineWidth = 10;
    ctx.stroke();

    ctx.fillStyle = '#171512';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (kind === 'bump') {
      // Speed bump profile icon
      ctx.beginPath();
      ctx.moveTo(56, 152);
      ctx.lineTo(86, 152);
      ctx.quadraticCurveTo(128, 94, 170, 152);
      ctx.lineTo(200, 152);
      ctx.lineTo(200, 166);
      ctx.lineTo(56, 166);
      ctx.closePath();
      ctx.fill();
      ctx.font = '800 24px sans-serif';
      ctx.fillText('BUMP', 128, 194);
    } else {
      // Pedestrian crosswalk stripes + simple clean figure silhouette
      for (let i = 0; i < 4; i++) {
        ctx.fillRect(72 + i * 32, 168, 18, 12);
      }
      ctx.beginPath();
      ctx.arc(128, 86, 14, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillRect(117, 104, 22, 34);
      ctx.lineWidth = 10;
      ctx.strokeStyle = '#171512';
      ctx.beginPath();
      ctx.moveTo(122, 134);
      ctx.lineTo(104, 164);
      ctx.moveTo(134, 134);
      ctx.lineTo(152, 164);
      ctx.stroke();
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.anisotropy = 8;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Heavy cast-iron roadside stormwater drain grate texture.
 */
export function createDrainGrateTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 128);
  ctx.fillStyle = '#1A1C1E';
  ctx.fillRect(0, 0, 256, 128);
  ctx.strokeStyle = '#3B3F45';
  ctx.lineWidth = 12;
  ctx.strokeRect(6, 6, 244, 116);

  // Dark recessed drainage slots
  ctx.fillStyle = '#070809';
  for (let x = 24; x < 232; x += 26) {
    ctx.fillRect(x, 18, 14, 92);
  }
  // Center cast-iron cross rib
  ctx.fillStyle = '#30343A';
  ctx.fillRect(16, 58, 224, 12);

  const tex = new THREE.CanvasTexture(c);
  tex.anisotropy = 4;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Rich damp composted garden soil & shredded cedar mulch PBR for flower beds and borders.
 */
export function createSoilMulchPBR(anisotropy = 8): CampusSurfacePBR {
  const s = 512;
  const [c, ctx] = makeCanvas(s, s);
  const [r, rctx] = makeCanvas(s, s);
  const img = ctx.createImageData(s, s);
  const rimg = rctx.createImageData(s, s);
  const heights = new Float32Array(s * s);

  for (let y = 0; y < s; y++) {
    for (let x = 0; x < s; x++) {
      const fine = hash2(x * 0.85, y * 0.85);
      const crumb = hash2(Math.floor(x * 0.28), Math.floor(y * 0.28));
      const twig = hash2(Math.floor(x * 0.12), Math.floor(y * 0.65)) > 0.88 ? 1 : 0;
      const damp = Math.sin(x * 0.025 + Math.cos(y * 0.021)) * 0.5 + 0.5;
      const hVal = fine * 0.45 + crumb * 0.4 + twig * 0.35;
      heights[y * s + x] = hVal;

      const i = (y * s + x) * 4;
      const baseR = 30 + fine * 16 + crumb * 14 + twig * 18 - damp * 6;
      const baseG = 22 + fine * 12 + crumb * 10 + twig * 12 - damp * 5;
      const baseB = 16 + fine * 9 + crumb * 7 + twig * 7 - damp * 3;
      img.data[i] = Math.min(72, Math.max(12, Math.round(baseR)));
      img.data[i + 1] = Math.min(58, Math.max(9, Math.round(baseG)));
      img.data[i + 2] = Math.min(44, Math.max(7, Math.round(baseB)));
      img.data[i + 3] = 255;

      const rv = Math.min(248, Math.max(165, Math.round(225 - damp * 32 + fine * 22)));
      rimg.data[i] = rv;
      rimg.data[i + 1] = rv;
      rimg.data[i + 2] = rv;
      rimg.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  rctx.putImageData(rimg, 0, 0);

  const map = finalizeTex(c, 3, 3, true, anisotropy);
  const roughnessMap = finalizeTex(r, 3, 3, false, Math.min(4, anisotropy));
  const normalMap = buildNormalMapFromHeight(heights, s, s, 2.3, anisotropy);
  normalMap.repeat.set(3, 3);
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
 * Architectural natural bluestone / limestone garden flagstone pathway PBR.
 */
export function createFlagstonePBR(anisotropy = 8): CampusSurfacePBR {
  const s = 512;
  const [c, ctx] = makeCanvas(s, s);
  const [r, rctx] = makeCanvas(s, s);
  const [hCanv, hCtx] = makeCanvas(s, s);

  // Mossy crushed-granite grout bed between flagstones
  ctx.fillStyle = '#292722';
  ctx.fillRect(0, 0, s, s);
  rctx.fillStyle = '#E8E8E8';
  rctx.fillRect(0, 0, s, s);
  hCtx.fillStyle = '#383838';
  hCtx.fillRect(0, 0, s, s);

  const rows = 4;
  const cols = 3;
  const rowH = s / rows;
  const colW = s / cols;

  for (let row = 0; row < rows; row++) {
    const shift = (row % 2) * (colW * 0.45);
    for (let col = -1; col <= cols; col++) {
      const seed = row * 11 + col * 7;
      const jitterW = (hash2(seed, 1.3) - 0.5) * 14;
      const px = col * colW + shift + 8;
      const py = row * rowH + 8;
      const pw = colW - 16 + jitterW;
      const ph = rowH - 16;

      const tone = Math.round(68 + hash2(col * 3.1, row * 5.7) * 24);
      const warm = Math.round(hash2(row * 2.3, col * 8.1) * 10);
      ctx.fillStyle = `rgb(${tone + warm + 4}, ${tone + 2}, ${tone - 5})`;
      ctx.beginPath();
      ctx.roundRect(px, py, pw, ph, 10);
      ctx.fill();

      const roughV = Math.round(150 + hash2(col * 4.4, row * 2.9) * 48);
      rctx.fillStyle = `rgb(${roughV}, ${roughV}, ${roughV})`;
      rctx.beginPath();
      rctx.roundRect(px, py, pw, ph, 10);
      rctx.fill();

      hCtx.fillStyle = '#B8B8B8';
      hCtx.beginPath();
      hCtx.roundRect(px, py, pw, ph, 10);
      hCtx.fill();
    }
  }

  // Subtle surface grain on flagstones
  const img = ctx.getImageData(0, 0, s, s);
  const hImg = hCtx.getImageData(0, 0, s, s);
  const heights = new Float32Array(s * s);
  for (let y = 0; y < s; y++) {
    for (let x = 0; x < s; x++) {
      const n = (hash2(x * 0.75, y * 0.75) - 0.5) * 14;
      const i = (y * s + x) * 4;
      img.data[i] = Math.min(132, Math.max(18, img.data[i] + n));
      img.data[i + 1] = Math.min(128, Math.max(18, img.data[i + 1] + n));
      img.data[i + 2] = Math.min(122, Math.max(16, img.data[i + 2] + n));
      heights[y * s + x] = hImg.data[i] / 255 + n * 0.008;
    }
  }
  ctx.putImageData(img, 0, 0);

  const map = finalizeTex(c, 1, 1, true, anisotropy);
  const roughnessMap = finalizeTex(r, 1, 1, false, Math.min(4, anisotropy));
  const normalMap = buildNormalMapFromHeight(heights, s, s, 2.0, anisotropy);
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
 * Weathered natural granite rock PBR with mineral quartz flecks & sage lichen accents.
 */
export function createGraniteRockPBR(anisotropy = 8): CampusSurfacePBR {
  const s = 512;
  const [c, ctx] = makeCanvas(s, s);
  const [r, rctx] = makeCanvas(s, s);
  const img = ctx.createImageData(s, s);
  const rimg = rctx.createImageData(s, s);
  const heights = new Float32Array(s * s);

  for (let y = 0; y < s; y++) {
    for (let x = 0; x < s; x++) {
      const fine = hash2(x * 0.9, y * 0.9);
      const crystal = hash2(Math.floor(x * 0.35), Math.floor(y * 0.35));
      const strata =
        Math.sin(y * 0.04 + Math.cos(x * 0.03) * 2.2) * 0.5 + 0.5;
      const moss =
        strata > 0.72 && crystal > 0.62 ? Math.min(1, (strata - 0.72) * 3.4) : 0;

      const hVal = fine * 0.35 + crystal * 0.35 + strata * 0.3;
      heights[y * s + x] = hVal;

      const base = 52 + crystal * 34 + fine * 18 + strata * 16;
      const i = (y * s + x) * 4;
      img.data[i] = Math.min(145, Math.round(base * (1 - moss * 0.35) + moss * 34));
      img.data[i + 1] = Math.min(148, Math.round((base + 2) * (1 - moss * 0.15) + moss * 52));
      img.data[i + 2] = Math.min(142, Math.round((base + 4) * (1 - moss * 0.45) + moss * 26));
      img.data[i + 3] = 255;

      const rv = Math.min(248, Math.max(145, Math.round(215 - crystal * 38 + moss * 24)));
      rimg.data[i] = rv;
      rimg.data[i + 1] = rv;
      rimg.data[i + 2] = rv;
      rimg.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  rctx.putImageData(rimg, 0, 0);

  const map = finalizeTex(c, 2, 2, true, anisotropy);
  const roughnessMap = finalizeTex(r, 2, 2, false, Math.min(4, anisotropy));
  const normalMap = buildNormalMapFromHeight(heights, s, s, 2.5, anisotropy);
  normalMap.repeat.set(2, 2);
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
 * Dark submerged river-pebble & slate fountain/pool bed texture visible beneath clear water.
 */
export function createPoolBedPBR(anisotropy = 8): CampusSurfacePBR {
  const s = 512;
  const [c, ctx] = makeCanvas(s, s);
  const [r, rctx] = makeCanvas(s, s);
  ctx.fillStyle = '#121518';
  ctx.fillRect(0, 0, s, s);
  rctx.fillStyle = '#888888';
  rctx.fillRect(0, 0, s, s);

  const heights = new Float32Array(s * s);
  for (let i = 0; i < 420; i++) {
    const px = hash2(i * 1.7, 2.3) * s;
    const py = hash2(4.1, i * 2.9) * s;
    const rx = 8 + hash2(i, 9.1) * 14;
    const ry = 6 + hash2(i, 5.7) * 11;
    const ang = hash2(i, 3.3) * Math.PI;
    const shade = Math.round(24 + hash2(i, 7.2) * 38);
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(ang);
    ctx.fillStyle = `rgb(${shade}, ${shade + 4}, ${shade + 8})`;
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  const img = ctx.getImageData(0, 0, s, s);
  for (let y = 0; y < s; y++) {
    for (let x = 0; x < s; x++) {
      const idx = (y * s + x) * 4;
      heights[y * s + x] = img.data[idx] / 72;
    }
  }

  const map = finalizeTex(c, 3, 3, true, anisotropy);
  const roughnessMap = finalizeTex(r, 3, 3, false, Math.min(4, anisotropy));
  const normalMap = buildNormalMapFromHeight(heights, s, s, 1.8, anisotropy);
  normalMap.repeat.set(3, 3);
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
 * Seamless multi-directional gentle water ripple tangent-space normal map.
 */
export function createWaterNormalTexture(size = 256): THREE.CanvasTexture {
  const heights = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x / size) * Math.PI * 2;
      const v = (y / size) * Math.PI * 2;
      const w1 = Math.sin(u * 3 + v * 2) * 0.35;
      const w2 = Math.cos(u * 5 - v * 4) * 0.25;
      const w3 = Math.sin(u * 8 + v * 7) * 0.16;
      const w4 = Math.cos(u * 13 - v * 11) * 0.08;
      heights[y * size + x] = 0.5 + (w1 + w2 + w3 + w4) * 0.45;
    }
  }
  const tex = buildNormalMapFromHeight(heights, size, size, 1.55, 8);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}


