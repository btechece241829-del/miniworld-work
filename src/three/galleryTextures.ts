import * as THREE from 'three';
import { Artwork } from '../types/museum';

/**
 * Generates an architectural herringbone oak parquet floor albedo + roughness texture pair.
 */
export function createParquetTextures(
  evening: boolean,
  maxAnisotropy: number
): { map: THREE.CanvasTexture; roughnessMap: THREE.CanvasTexture } {
  const size = 512;
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const c = colorCanvas.getContext('2d')!;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const r = roughCanvas.getContext('2d')!;

  // Base fill
  c.fillStyle = evening ? '#3A2E23' : '#C9B190';
  c.fillRect(0, 0, size, size);
  r.fillStyle = '#B8B8B8';
  r.fillRect(0, 0, size, size);

  const plankW = 64;
  const plankH = 128;
  const seed = (n: number) => {
    const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
    return x - Math.floor(x);
  };

  let idx = 0;
  for (let y = -plankH; y < size + plankH; y += plankH / 2) {
    for (let x = -plankW; x < size + plankW; x += plankW) {
      idx++;
      const s = seed(idx);
      const toneShift = (s - 0.5) * (evening ? 18 : 26);

      const baseR = (evening ? 62 : 204) + toneShift;
      const baseG = (evening ? 48 : 179) + toneShift * 0.85;
      const baseB = (evening ? 36 : 144) + toneShift * 0.7;

      const offsetX = Math.floor((y / (plankH / 2)) % 2) === 0 ? 0 : plankW / 2;
      const px = x + offsetX;

      c.fillStyle = `rgb(${Math.round(baseR)},${Math.round(baseG)},${Math.round(baseB)})`;
      c.fillRect(px + 1, y + 1, plankW - 2, plankH / 2 - 2);

      // Subtle wood grain fibers
      c.strokeStyle = evening ? 'rgba(20,14,10,0.22)' : 'rgba(130,98,62,0.16)';
      c.lineWidth = 1;
      for (let g = 0; g < 6; g++) {
        const gy = y + 4 + seed(idx * 17 + g) * (plankH / 2 - 8);
        c.beginPath();
        c.moveTo(px + 2, gy);
        c.bezierCurveTo(
          px + plankW * 0.35,
          gy + (seed(idx + g) - 0.5) * 4,
          px + plankW * 0.7,
          gy - (seed(idx + g * 2) - 0.5) * 4,
          px + plankW - 2,
          gy
        );
        c.stroke();
      }

      // Seam line
      c.strokeStyle = evening ? 'rgba(12,9,6,0.55)' : 'rgba(120,92,58,0.26)';
      c.lineWidth = 1.5;
      c.strokeRect(px + 0.5, y + 0.5, plankW - 1, plankH / 2 - 1);

      // Roughness variation per plank
      const roughVal = Math.round(145 + (s - 0.5) * 55);
      r.fillStyle = `rgb(${roughVal},${roughVal},${roughVal})`;
      r.fillRect(px + 1, y + 1, plankW - 2, plankH / 2 - 2);
      r.strokeStyle = 'rgb(220,220,220)';
      r.strokeRect(px + 0.5, y + 0.5, plankW - 1, plankH / 2 - 1);
    }
  }

  const map = new THREE.CanvasTexture(colorCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = maxAnisotropy;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.anisotropy = maxAnisotropy;

  return { map, roughnessMap };
}

/**
 * Generates subtle limestone / Venetian plaster texture for gallery walls.
 */
export function createPlasterTexture(
  evening: boolean,
  maxAnisotropy: number
): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = evening ? '#25221E' : '#EFEAE0';
  ctx.fillRect(0, 0, size, size);

  const seed = (n: number) => {
    const x = Math.sin(n * 91.7 + 193.3) * 29431.71;
    return x - Math.floor(x);
  };

  // Soft cloudy lime plaster washes
  for (let i = 0; i < 420; i++) {
    const x = seed(i * 3) * size;
    const y = seed(i * 3 + 1) * size;
    const radius = 18 + seed(i * 3 + 2) * 56;
    const light = seed(i * 7) > 0.5;
    ctx.fillStyle = evening
      ? light
        ? 'rgba(72, 66, 58, 0.055)'
        : 'rgba(12, 11, 9, 0.065)'
      : light
      ? 'rgba(255, 252, 245, 0.14)'
      : 'rgba(186, 175, 158, 0.08)';
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fill();
  }

  // Fine mineral specks
  for (let i = 0; i < 1600; i++) {
    const x = seed(i * 11 + 500) * size;
    const y = seed(i * 11 + 501) * size;
    ctx.fillStyle = evening ? 'rgba(255,248,235,0.025)' : 'rgba(120,108,92,0.045)';
    ctx.fillRect(x, y, 1.5, 1.5);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = maxAnisotropy;
  return texture;
}

/**
 * Generates a soft radial contact shadow plane texture for grounded furniture.
 */
export function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(
    size / 2,
    size / 2,
    size * 0.1,
    size / 2,
    size / 2,
    size * 0.48
  );
  grad.addColorStop(0, 'rgba(0,0,0,0.48)');
  grad.addColorStop(0.55, 'rgba(0,0,0,0.18)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  return tex;
}

/**
 * Generates a crisp museum wall plaque texture mounted beside each 3D frame.
 */
export function createPlaqueTexture(
  artwork: Artwork,
  evening: boolean,
  maxAnisotropy: number
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 384;
  canvas.height = 240;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = evening ? '#1B1814' : '#FAF7F1';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.strokeStyle = evening ? 'rgba(245,241,232,0.18)' : 'rgba(28,25,23,0.16)';
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, canvas.width - 4, canvas.height - 4);

  // Accession code
  ctx.fillStyle = evening ? '#D4A373' : '#78350F';
  ctx.font = '500 18px "IBM Plex Mono", monospace';
  ctx.fillText(artwork.accessionNumber, 28, 48);

  // Title (wrap max 2 lines)
  ctx.fillStyle = evening ? '#F5F1E8' : '#1C1917';
  ctx.font = '500 32px Georgia, serif';
  const words = artwork.title.split(' ');
  let line = '';
  let y = 96;
  let linesDrawn = 0;
  for (let i = 0; i < words.length; i++) {
    const test = line ? `${line} ${words[i]}` : words[i];
    if (ctx.measureText(test).width > canvas.width - 56 && line) {
      ctx.fillText(line, 28, y);
      line = words[i];
      y += 38;
      linesDrawn++;
      if (linesDrawn >= 2) break;
    } else {
      line = test;
    }
  }
  if (linesDrawn < 2 && line) {
    ctx.fillText(line, 28, y);
  }

  // Year / credit
  ctx.fillStyle = evening ? '#B3AA9C' : '#5C554C';
  ctx.font = '400 21px sans-serif';
  ctx.fillText(`${artwork.photographer} · ${artwork.year}`, 28, 198);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

/**
 * Generates an architectural end-wall exhibition title graphic.
 */
export function createTitleWallTexture(
  museumName: string,
  subtitle: string,
  evening: boolean,
  maxAnisotropy: number
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  ctx.clearRect(0, 0, canvas.width, canvas.height);

  // Subtle decorative hairline above
  ctx.fillStyle = evening ? 'rgba(212,163,115,0.65)' : 'rgba(120,53,15,0.65)';
  ctx.fillRect(canvas.width / 2 - 48, 130, 96, 3);

  ctx.textAlign = 'center';
  ctx.fillStyle = evening ? '#F5F1E8' : '#1C1917';
  ctx.font = '400 108px Georgia, serif';
  ctx.fillText(museumName, canvas.width / 2, 260);

  ctx.fillStyle = evening ? '#B3AA9C' : '#5C554C';
  ctx.font = '400 30px sans-serif';
  ctx.fillText(subtitle, canvas.width / 2, 330);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}
