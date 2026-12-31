import * as THREE from 'three';

export type BirdSpeciesId = 'robin' | 'bluetit' | 'blackbird' | 'dove';
export type ButterflySpeciesId = 'monarch' | 'swallowtail' | 'morpho' | 'admiral';
export type KoiVarietyId = 'kohaku' | 'sanke' | 'yamabuki' | 'asagi';

export interface BirdSpeciesPalette {
  id: BirdSpeciesId;
  name: string;
  scale: number;
  backColor: string;
  breastColor: string;
  headColor: string;
  wingAccent: string;
  beakColor: string;
  legColor: string;
  flapRateHz: number;
  canForageGround: boolean;
}

export const BIRD_SPECIES: Record<BirdSpeciesId, BirdSpeciesPalette> = {
  robin: {
    id: 'robin',
    name: 'European Robin',
    scale: 1.0,
    backColor: '#5B4D3E',
    breastColor: '#C95A2B',
    headColor: '#554738',
    wingAccent: '#70604E',
    beakColor: '#24211E',
    legColor: '#695649',
    flapRateHz: 11.5,
    canForageGround: true,
  },
  bluetit: {
    id: 'bluetit',
    name: 'Blue Tit',
    scale: 0.88,
    backColor: '#53734A',
    breastColor: '#D6B74A',
    headColor: '#2E5C94',
    wingAccent: '#3D6EA8',
    beakColor: '#202226',
    legColor: '#4F5A66',
    flapRateHz: 13.5,
    canForageGround: false,
  },
  blackbird: {
    id: 'blackbird',
    name: 'Garden Blackbird',
    scale: 1.28,
    backColor: '#201F22',
    breastColor: '#29282B',
    headColor: '#19181B',
    wingAccent: '#302E33',
    beakColor: '#E39A28',
    legColor: '#3A322C',
    flapRateHz: 9.2,
    canForageGround: true,
  },
  dove: {
    id: 'dove',
    name: 'Collared Dove',
    scale: 1.48,
    backColor: '#A99C8E',
    breastColor: '#C5B8AA',
    headColor: '#B5A89A',
    wingAccent: '#6C645C',
    beakColor: '#2C2826',
    legColor: '#9C5C62',
    flapRateHz: 7.4,
    canForageGround: true,
  },
};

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
 * Helper to loft an anatomical cross-section mesh cleanly along a spine axis.
 * Each station specifies (z, centerY, rx, ry, bottomFlatness) in local meters (+Z = nose, -Z = tail).
 */
function buildLoftedBody(
  stations: { z: number; y: number; rx: number; ry: number; keel?: number }[],
  radialSegs: number,
  colorAt?: (stationFrac: number, angle: number) => THREE.Color
): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  for (let s = 0; s < stations.length; s++) {
    const st = stations[s];
    const vFrac = s / (stations.length - 1);
    for (let j = 0; j <= radialSegs; j++) {
      const uFrac = j / radialSegs;
      const phi = uFrac * Math.PI * 2; // 0 = top (+Y), PI/2 = right (+X), PI = belly (-Y)
      const sinP = Math.sin(phi);
      const cosP = Math.cos(phi);
      const keelLift = st.keel && cosP < 0 ? Math.abs(cosP) * st.keel : 0;

      const x = sinP * st.rx;
      const y = st.y + cosP * st.ry + keelLift;
      const z = st.z;

      positions.push(x, y, z);
      normals.push(sinP, cosP, 0);
      uvs.push(uFrac, vFrac);

      if (colorAt) {
        const c = colorAt(vFrac, phi);
        colors.push(c.r, c.g, c.b);
      }
    }
  }

  const stride = radialSegs + 1;
  for (let s = 0; s < stations.length - 1; s++) {
    for (let j = 0; j < radialSegs; j++) {
      const a = s * stride + j;
      const b = a + 1;
      const c = (s + 1) * stride + j;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  if (colorAt) {
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  }
  geo.setIndex(indices);
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

// ============================================================================
// 1. ANATOMICAL BIRD GEOMETRIES & FEATHER TEXTURES
// ============================================================================

export function createFeatherTexture(
  palette: BirdSpeciesPalette,
  anisotropy = 8
): { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture } {
  const s = 256;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d')!;

  const bCan = document.createElement('canvas');
  bCan.width = s;
  bCan.height = s;
  const bCtx = bCan.getContext('2d')!;

  ctx.fillStyle = palette.backColor;
  ctx.fillRect(0, 0, s, s);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, s, s);

  // Overlapping natural feather barbules & soft shaft striations
  const rng = mulberry32(palette.id.charCodeAt(0) * 911 + 37);
  const colBack = new THREE.Color(palette.backColor);
  const colAccent = new THREE.Color(palette.wingAccent);
  const tmp = new THREE.Color();

  for (let row = 0; row < 28; row++) {
    const y = (row / 28) * s;
    const cols = 18;
    for (let col = 0; col < cols; col++) {
      const x = ((col + (row % 2) * 0.5) / cols) * s;
      const t = rng();
      tmp.copy(colBack).lerp(colAccent, t * 0.72);
      tmp.offsetHSL(0, 0, (rng() - 0.5) * 0.08);

      ctx.fillStyle = `#${tmp.getHexString()}`;
      ctx.beginPath();
      ctx.ellipse(x, y, 10, 14, (rng() - 0.5) * 0.14, 0, Math.PI * 2);
      ctx.fill();

      // Delicate central feather rachis highlight
      ctx.strokeStyle = `rgba(255,255,255,${0.06 + rng() * 0.08})`;
      ctx.lineWidth = 1.0;
      ctx.beginPath();
      ctx.moveTo(x, y - 9);
      ctx.lineTo(x, y + 9);
      ctx.stroke();

      const bv = Math.round(108 + t * 48);
      bCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
      bCtx.beginPath();
      bCtx.ellipse(x, y, 9, 13, 0, 0, Math.PI * 2);
      bCtx.fill();
    }
  }

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = anisotropy;

  const bumpMap = new THREE.CanvasTexture(bCan);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  return { map, bumpMap };
}

export interface BirdGeometrySet {
  torsoGeo: THREE.BufferGeometry;
  headGeo: THREE.BufferGeometry;
  beakUpperGeo: THREE.BufferGeometry;
  beakLowerGeo: THREE.BufferGeometry;
  wingInnerGeo: THREE.BufferGeometry;
  wingOuterGeo: THREE.BufferGeometry;
  tailGeo: THREE.BufferGeometry;
  legGeo: THREE.BufferGeometry;
  eyeGeo: THREE.BufferGeometry;
}

export function createBirdGeometrySet(): BirdGeometrySet {
  // Streamlined teardrop bird torso (station z=+0.055 neck -> z=-0.095 rump; length ~0.15m before tail)
  const tmpColor = new THREE.Color();
  const torsoGeo = buildLoftedBody(
    [
      { z: 0.058, y: 0.015, rx: 0.004, ry: 0.004 },
      { z: 0.048, y: 0.011, rx: 0.024, ry: 0.024 },
      { z: 0.026, y: 0.002, rx: 0.036, ry: 0.034 },
      { z: 0.0, y: 0.0, rx: 0.038, ry: 0.035 },
      { z: -0.032, y: 0.001, rx: 0.031, ry: 0.028 },
      { z: -0.064, y: 0.004, rx: 0.018, ry: 0.016 },
      { z: -0.092, y: 0.007, rx: 0.006, ry: 0.006 },
    ],
    14,
    (vFrac, phi) => {
      // Vertex shading mask: 1.0 on breast/belly front, darker tone on mantle/back
      const backness = (Math.cos(phi) + 1) * 0.5;
      const breastWeight = (1 - vFrac) * (1 - backness);
      const v = 0.72 + breastWeight * 0.34;
      tmpColor.setRGB(v, v, v);
      return tmpColor;
    }
  );

  // Sculpted anatomical bird head + cheek curve (centered around neck socket)
  const headGeo = buildLoftedBody(
    [
      { z: 0.026, y: -0.002, rx: 0.003, ry: 0.003 }, // lores
      { z: 0.014, y: 0.003, rx: 0.016, ry: 0.015 },
      { z: 0.0, y: 0.005, rx: 0.021, ry: 0.019 },     // crown & cheeks
      { z: -0.015, y: 0.001, rx: 0.019, ry: 0.018 },  // nape
      { z: -0.024, y: -0.006, rx: 0.012, ry: 0.012 }, // neck base
    ],
    12
  );

  // Tapered upper & lower beak mandibles
  const beakUpperGeo = new THREE.ConeGeometry(0.0058, 0.026, 7);
  beakUpperGeo.rotateX(Math.PI / 2);
  beakUpperGeo.translate(0, 0.0015, 0.012);

  const beakLowerGeo = new THREE.ConeGeometry(0.0044, 0.021, 6);
  beakLowerGeo.rotateX(Math.PI / 2);
  beakLowerGeo.translate(0, -0.0015, 0.01);

  // Sculpted inner airfoil wing (right wing extends +X; mirror scale.x=-1 for left!)
  const innerShape = new THREE.Shape();
  innerShape.moveTo(0, 0.024);
  innerShape.quadraticCurveTo(0.042, 0.028, 0.082, 0.012);
  innerShape.lineTo(0.078, -0.042);
  innerShape.quadraticCurveTo(0.036, -0.048, 0, -0.034);
  innerShape.closePath();

  const wingInnerGeo = new THREE.ExtrudeGeometry(innerShape, {
    depth: 0.006,
    bevelEnabled: true,
    bevelThickness: 0.0025,
    bevelSize: 0.002,
    bevelSegments: 2,
    curveSegments: 8,
  });
  wingInnerGeo.rotateX(-Math.PI / 2);
  wingInnerGeo.translate(0, 0.003, 0);
  wingInnerGeo.computeVertexNormals();

  // Outer wingtip with stepped serrated primary feather silhouette (+X from outer elbow joint)
  const outerShape = new THREE.Shape();
  outerShape.moveTo(0, 0.014);
  outerShape.quadraticCurveTo(0.055, 0.006, 0.105, -0.018);
  outerShape.lineTo(0.088, -0.03);
  outerShape.lineTo(0.092, -0.036);
  outerShape.lineTo(0.068, -0.042);
  outerShape.lineTo(0.04, -0.048);
  outerShape.lineTo(0, -0.042);
  outerShape.closePath();

  const wingOuterGeo = new THREE.ExtrudeGeometry(outerShape, {
    depth: 0.004,
    bevelEnabled: true,
    bevelThickness: 0.0018,
    bevelSize: 0.0015,
    bevelSegments: 1,
    curveSegments: 8,
  });
  wingOuterGeo.rotateX(-Math.PI / 2);
  wingOuterGeo.translate(0, 0.002, 0);
  wingOuterGeo.computeVertexNormals();

  // Sculpted fanned tail rectrices (-Z)
  const tailShape = new THREE.Shape();
  tailShape.moveTo(-0.01, 0);
  tailShape.lineTo(-0.025, -0.092);
  tailShape.quadraticCurveTo(0, -0.099, 0.025, -0.092);
  tailShape.lineTo(0.01, 0);
  tailShape.closePath();
  const tailGeo = new THREE.ExtrudeGeometry(tailShape, {
    depth: 0.004,
    bevelEnabled: true,
    bevelThickness: 0.0015,
    bevelSize: 0.001,
    bevelSegments: 1,
  });
  tailGeo.rotateX(-Math.PI / 2);
  tailGeo.computeVertexNormals();

  // Slender tarsus + 3 forward toes + hallux claw (pivot at top hip, ground at y = -0.052)
  const legGeo = new THREE.CylinderGeometry(0.0024, 0.0018, 0.048, 6);
  legGeo.translate(0, -0.024, 0);

  const eyeGeo = new THREE.SphereGeometry(0.0038, 10, 8);

  return {
    torsoGeo,
    headGeo,
    beakUpperGeo,
    beakLowerGeo,
    wingInnerGeo,
    wingOuterGeo,
    tailGeo,
    legGeo,
    eyeGeo,
  };
}

// ============================================================================
// 2. ANATOMICAL BUTTERFLY WING TEXTURES & GEOMETRY
// ============================================================================

export function createButterflyWingTexture(
  species: ButterflySpeciesId,
  anisotropy = 8
): THREE.CanvasTexture {
  const s = 512;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, s, s);

  const fillPalette = () => {
    const grad = ctx.createLinearGradient(0, 60, s * 0.92, s * 0.88);
    if (species === 'monarch') {
      grad.addColorStop(0, '#B94A12');
      grad.addColorStop(0.5, '#E47D1E');
      grad.addColorStop(1, '#F1A332');
    } else if (species === 'swallowtail') {
      grad.addColorStop(0, '#DFCF74');
      grad.addColorStop(0.55, '#F2E799');
      grad.addColorStop(1, '#CBB65A');
    } else if (species === 'morpho') {
      grad.addColorStop(0, '#143E78');
      grad.addColorStop(0.45, '#2E86DE');
      grad.addColorStop(1, '#68B9F6');
    } else {
      // Red Admiral
      grad.addColorStop(0, '#1D1B1F');
      grad.addColorStop(0.6, '#2B272D');
      grad.addColorStop(1, '#363038');
    }
    return grad;
  };

  // Paint right wing shape in UV space (u=0 inner body attach, u=1 outer tip; v=1 forewing top, v=0 hindwing bottom)
  ctx.save();
  // Forewing cell
  ctx.beginPath();
  ctx.moveTo(16, 210);
  ctx.bezierCurveTo(130, 56, 360, 18, 492, 68);
  ctx.bezierCurveTo(494, 155, 430, 232, 310, 265);
  ctx.lineTo(16, 240);
  ctx.closePath();

  // Hindwing cell
  ctx.moveTo(16, 242);
  ctx.lineTo(310, 265);
  ctx.bezierCurveTo(390, 325, 362, 428, 250, 472);
  if (species === 'swallowtail') {
    ctx.lineTo(232, 505);
    ctx.lineTo(205, 466);
  }
  ctx.bezierCurveTo(118, 475, 42, 410, 16, 300);
  ctx.closePath();

  ctx.fillStyle = fillPalette();
  ctx.fill();
  ctx.clip();

  // Species-specific markings
  if (species === 'admiral') {
    ctx.fillStyle = '#CC3428';
    ctx.beginPath();
    ctx.ellipse(245, 160, 145, 30, 0.58, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(225, 405, 105, 22, -0.32, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#F5F2EB';
    for (const [wx, wy, r] of [[370, 92, 16], [420, 118, 12], [448, 86, 10], [390, 145, 9]]) {
      ctx.beginPath();
      ctx.arc(wx, wy, r, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (species === 'swallowtail') {
    // Blue lunules + red anal eyespot on hindwing
    ctx.fillStyle = '#1E1D1B';
    ctx.fillRect(365, 20, 140, 470);
    ctx.fillStyle = '#4B78B8';
    for (let y = 290; y < 445; y += 36) {
      ctx.beginPath();
      ctx.arc(312, y, 12, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = '#C93E2B';
    ctx.beginPath();
    ctx.arc(135, 435, 16, 0, Math.PI * 2);
    ctx.fill();
  }

  // Dark wingtip/outer border + crisp venation network
  ctx.strokeStyle = species === 'morpho' ? '#121923' : '#181412';
  ctx.lineWidth = species === 'monarch' ? 18 : 13;
  ctx.strokeRect(0, 0, s, s);

  ctx.lineWidth = species === 'monarch' ? 7 : 4.5;
  const veins: [number, number, number, number, number, number][] = [
    [16, 220, 190, 140, 480, 74],
    [16, 224, 210, 165, 465, 138],
    [16, 228, 225, 195, 432, 198],
    [16, 232, 200, 230, 340, 250],
    [16, 255, 175, 290, 346, 330],
    [16, 265, 155, 335, 315, 405],
    [16, 275, 120, 375, 225, 462],
  ];
  for (const [x0, y0, cx, cy, x1, y1] of veins) {
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.quadraticCurveTo(cx, cy, x1, y1);
    ctx.stroke();
  }

  // Delicate white pearl marginal spots along dark borders
  ctx.fillStyle = '#F7F3EA';
  const dots: [number, number][] = [
    [468, 86], [462, 122], [442, 162], [412, 202],
    [340, 318], [332, 362], [308, 404], [268, 438],
  ];
  for (const [dx, dy] of dots) {
    ctx.beginPath();
    ctx.arc(dx, dy, 5.5, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  dilateAlphaEdges(ctx, s, s);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}

export interface ButterflyGeometrySet {
  bodyGeo: THREE.BufferGeometry;
  rightWingGeo: THREE.BufferGeometry;
  leftWingGeo: THREE.BufferGeometry;
  antennaeGeo: THREE.BufferGeometry;
}

export function createButterflyGeometrySet(): ButterflyGeometrySet {
  // Slender chitinous head -> thorax -> abdomen (local +Z = head, -Z = tail)
  const bodyGeo = buildLoftedBody(
    [
      { z: 0.017, y: 0.001, rx: 0.0032, ry: 0.0032 }, // head
      { z: 0.011, y: 0.001, rx: 0.0042, ry: 0.0042 }, // thorax front
      { z: 0.003, y: 0.0, rx: 0.0048, ry: 0.0048 },   // thorax mid
      { z: -0.006, y: -0.001, rx: 0.0028, ry: 0.0028 }, // waist
      { z: -0.018, y: -0.0015, rx: 0.0036, ry: 0.0034 }, // abdomen
      { z: -0.032, y: -0.002, rx: 0.0022, ry: 0.0022 },
      { z: -0.038, y: -0.002, rx: 0.0005, ry: 0.0005 },
    ],
    8
  );

  // Curved cambered wing mesh anchored along X=0 hinge extending +X (forewing/hindwing span ~0.056m)
  const buildWingPlane = (mirrorX: boolean) => {
    const segU = 6;
    const segV = 8;
    const w = 0.056;
    const l = 0.058;
    const pos: number[] = [];
    const norm: number[] = [];
    const uvs: number[] = [];
    const idx: number[] = [];

    for (let iv = 0; iv <= segV; iv++) {
      const v = iv / segV; // 0 = rear (-Z), 1 = front (+Z)
      for (let iu = 0; iu <= segU; iu++) {
        const u = iu / segU; // 0 = hinge (x=0), 1 = outer tip
        const x = (mirrorX ? -1 : 1) * u * w;
        const z = (v - 0.56) * l;
        // Slight aerodynamic camber arch
        const y = Math.sin(u * Math.PI) * 0.0022 + Math.sin(v * Math.PI) * 0.0012;
        pos.push(x, y, z);
        norm.push(0, 1, 0);
        uvs.push(u, v);
      }
    }
    const stride = segU + 1;
    for (let iv = 0; iv < segV; iv++) {
      for (let iu = 0; iu < segU; iu++) {
        const a = iv * stride + iu;
        const b = a + 1;
        const c = (iv + 1) * stride + iu;
        const d = c + 1;
        if (mirrorX) idx.push(a, c, b, b, c, d);
        else idx.push(a, b, c, b, d, c);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  };

  // Delicate curved paired antennae
  const antCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.006, 0.008, 0.03),
    new THREE.Vector3(-0.003, 0.005, 0.023),
    new THREE.Vector3(-0.001, 0.002, 0.017),
    new THREE.Vector3(0.001, 0.002, 0.017),
    new THREE.Vector3(0.003, 0.005, 0.023),
    new THREE.Vector3(0.006, 0.008, 0.03),
  ]);
  const antennaeGeo = new THREE.TubeGeometry(antCurve, 12, 0.0007, 4, false);

  return {
    bodyGeo,
    rightWingGeo: buildWingPlane(false),
    leftWingGeo: buildWingPlane(true),
    antennaeGeo,
  };
}

// ============================================================================
// 3. ANATOMICAL KOI & ORNAMENTAL POND FISH GEOMETRIES + SHADER + TEXTURES
// ============================================================================

export function createKoiTexture(
  variety: KoiVarietyId,
  anisotropy = 8
): { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture } {
  const s = 512;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d')!;

  const bCan = document.createElement('canvas');
  bCan.width = s;
  bCan.height = s;
  const bCtx = bCan.getContext('2d')!;

  // Base pearl / gold / indigo body coat (u = radial around body, v = tail 0 -> snout 1)
  if (variety === 'yamabuki') {
    const g = ctx.createLinearGradient(0, 0, s, 0);
    g.addColorStop(0, '#E8BE48');
    g.addColorStop(0.5, '#C88D22');
    g.addColorStop(1, '#E8BE48');
    ctx.fillStyle = g;
  } else if (variety === 'asagi') {
    const g = ctx.createLinearGradient(0, 0, s, 0);
    g.addColorStop(0, '#E27A3A');
    g.addColorStop(0.25, '#4A688A');
    g.addColorStop(0.5, '#2E4764');
    g.addColorStop(0.75, '#4A688A');
    g.addColorStop(1, '#E27A3A');
    ctx.fillStyle = g;
  } else {
    ctx.fillStyle = '#EFECE4';
  }
  ctx.fillRect(0, 0, s, s);

  // Koi saddle markings (centered along dorsal u = 0 & u = 1 seam, extending along v)
  const rng = mulberry32(variety.charCodeAt(0) * 613 + 91);
  if (variety === 'kohaku' || variety === 'sanke') {
    const spots = [
      { cx: 0, cy: 0.84, rx: 145, ry: 55 },
      { cx: s, cy: 0.84, rx: 145, ry: 55 },
      { cx: 0, cy: 0.56, rx: 170, ry: 74 },
      { cx: s, cy: 0.56, rx: 170, ry: 74 },
      { cx: 0, cy: 0.28, rx: 115, ry: 48 },
      { cx: s, cy: 0.28, rx: 115, ry: 48 },
    ];
    ctx.fillStyle = '#C9381D';
    for (const sp of spots) {
      ctx.beginPath();
      ctx.ellipse(sp.cx, sp.cy * s, sp.rx, sp.ry, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    if (variety === 'sanke') {
      ctx.fillStyle = '#1B1C20';
      for (const [bx, by, r] of [[75, 0.72, 26], [s - 75, 0.44, 30], [35, 0.36, 22], [s - 35, 0.65, 24]]) {
        ctx.beginPath();
        ctx.ellipse(bx, by * s, r * 1.4, r, 0.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } else if (variety === 'asagi') {
    // Flame orange pectoral/ventral blush
    ctx.fillStyle = 'rgba(219, 92, 34, 0.85)';
    ctx.beginPath();
    ctx.ellipse(s * 0.5, s * 0.68, 95, 65, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Fine overlapping diamond fish scales across skin + scale relief bump map
  bCtx.fillStyle = '#7A7A7A';
  bCtx.fillRect(0, 0, s, s);
  const rows = 36;
  const cols = 32;
  for (let r = 0; r < rows; r++) {
    const y = (r / rows) * s;
    for (let col = 0; col <= cols; col++) {
      const x = ((col + (r % 2) * 0.5) / cols) * s;
      ctx.strokeStyle = 'rgba(40, 34, 28, 0.16)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(x, y, 8.5, 0, Math.PI);
      ctx.stroke();

      const shade = Math.round(135 + rng() * 35);
      bCtx.fillStyle = `rgb(${shade},${shade},${shade})`;
      bCtx.beginPath();
      bCtx.arc(x, y, 7.5, 0, Math.PI * 2);
      bCtx.fill();
    }
  }

  // Soft gill operculum curve near snout (y ~ 0.82 * s)
  ctx.strokeStyle = 'rgba(30, 26, 22, 0.35)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(s * 0.22, s * 0.81, 32, -0.6, 0.8);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(s * 0.78, s * 0.81, 32, Math.PI - 0.8, Math.PI + 0.6);
  ctx.stroke();

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.anisotropy = anisotropy;

  const bumpMap = new THREE.CanvasTexture(bCan);
  bumpMap.wrapS = THREE.RepeatWrapping;
  return { map, bumpMap };
}

export interface FishGeometrySet {
  bodyGeo: THREE.BufferGeometry;
  caudalFinGeo: THREE.BufferGeometry;
  dorsalFinGeo: THREE.BufferGeometry;
  pectoralFinGeo: THREE.BufferGeometry;
  eyeGeo: THREE.BufferGeometry;
}

/**
 * Creates anatomically sculpted koi fish parts in normalized unit length (~0.46m long, facing +Z).
 * Caudal tail, dorsal fin, and pectoral fins share the same Z coordinate frame so the GPU
 * spine-undulation vertex shader bends the entire fish seamlessly as one continuous creature!
 */
export function createFishGeometrySet(): FishGeometrySet {
  // Fusiform koi profile from rounded snout (+0.23) -> broad shoulders -> slender caudal peduncle (-0.21)
  const bodyGeo = buildLoftedBody(
    [
      { z: 0.23, y: -0.002, rx: 0.005, ry: 0.005 },
      { z: 0.21, y: 0.001, rx: 0.021, ry: 0.02 },
      { z: 0.165, y: 0.005, rx: 0.036, ry: 0.034 },
      { z: 0.1, y: 0.006, rx: 0.044, ry: 0.043 },
      { z: 0.02, y: 0.004, rx: 0.042, ry: 0.044 },
      { z: -0.06, y: 0.002, rx: 0.031, ry: 0.035 },
      { z: -0.14, y: 0.001, rx: 0.017, ry: 0.022 },
      { z: -0.205, y: 0.0, rx: 0.008, ry: 0.013 },
    ],
    16
  );

  // Flowing forked koi caudal tail extending backward from z=-0.20 to z=-0.34
  const tailShape = new THREE.Shape();
  tailShape.moveTo(-0.20, 0.012);
  tailShape.quadraticCurveTo(-0.26, 0.036, -0.34, 0.056);
  tailShape.quadraticCurveTo(-0.30, 0.012, -0.295, 0.0);
  tailShape.quadraticCurveTo(-0.30, -0.012, -0.34, -0.056);
  tailShape.quadraticCurveTo(-0.26, -0.036, -0.20, -0.012);
  tailShape.closePath();

  const caudalFinGeo = new THREE.ExtrudeGeometry(tailShape, {
    depth: 0.003,
    bevelEnabled: false,
    curveSegments: 10,
  });
  // Extrude is in XY -> rotate Y by PI/2 maps X -> -Z so tip aligns cleanly along Z axis!
  caudalFinGeo.translate(0, 0, -0.0015);
  caudalFinGeo.rotateY(Math.PI / 2);
  //Wait: rotateY(PI/2) maps (x, y, z) -> (z, y, -x), so negative X becomes positive Z!
  // Let's rotateY(-Math.PI / 2): maps (x, y, z) -> (-z, y, x), so negative x (-0.34) stays negative z (-0.34)!
  caudalFinGeo.rotateY(Math.PI);
  caudalFinGeo.computeVertexNormals();

  // Flowing dorsal fin ridge along top spine (z=+0.07 -> -0.09)
  const dorsalShape = new THREE.Shape();
  dorsalShape.moveTo(0.075, 0.04);
  dorsalShape.quadraticCurveTo(0.03, 0.088, -0.065, 0.072);
  dorsalShape.quadraticCurveTo(-0.085, 0.055, -0.09, 0.026);
  dorsalShape.lineTo(0.075, 0.04);
  const dorsalFinGeo = new THREE.ExtrudeGeometry(dorsalShape, {
    depth: 0.0028,
    bevelEnabled: false,
    curveSegments: 8,
  });
  dorsalFinGeo.translate(0, 0, -0.0014);
  dorsalFinGeo.rotateY(-Math.PI / 2);
  dorsalFinGeo.computeVertexNormals();

  // Broad sweeping pectoral fan fin (pivots at shoulder socket, spreads outward/back)
  const pecShape = new THREE.Shape();
  pecShape.moveTo(0, 0);
  pecShape.quadraticCurveTo(0.042, 0.015, 0.065, -0.018);
  pecShape.quadraticCurveTo(0.048, -0.054, 0.008, -0.042);
  pecShape.closePath();
  const pectoralFinGeo = new THREE.ExtrudeGeometry(pecShape, {
    depth: 0.0024,
    bevelEnabled: false,
    curveSegments: 8,
  });
  pectoralFinGeo.rotateX(-Math.PI / 2);
  pectoralFinGeo.computeVertexNormals();

  const eyeGeo = new THREE.SphereGeometry(0.0068, 10, 8);

  return {
    bodyGeo,
    caudalFinGeo,
    dorsalFinGeo,
    pectoralFinGeo,
    eyeGeo,
  };
}

/**
 * Injects real-time GPU spine-undulation and airborne C-curl deformation into koi fish PBR materials.
 * Uses local Z coordinate (nose=+0.23, tail=-0.34) so head stays steady while body & tail wave smoothly!
 */
export function applyFishSwimShader(
  mat: THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial,
  uniforms: { uSwimPhase: { value: number }; uAmp: { value: number }; uJumpCurl: { value: number } },
  cacheKey: string
): void {
  mat.customProgramCacheKey = () => cacheKey;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uSwimPhase = uniforms.uSwimPhase;
    shader.uniforms.uAmp = uniforms.uAmp;
    shader.uniforms.uJumpCurl = uniforms.uJumpCurl;
    shader.vertexShader =
      `uniform float uSwimPhase;\nuniform float uAmp;\nuniform float uJumpCurl;\n` +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
        #include <begin_vertex>
        // tBack = 0 near snout (z >= 0.16), rises smoothly toward 1.0 at tail tip (z = -0.34)
        float tBack = clamp((0.18 - position.z) / 0.52, 0.0, 1.0);
        float tCurve = tBack * (0.35 + 0.65 * tBack);
        float wave = sin(uSwimPhase - tBack * 4.4) * (0.012 + tCurve * 0.072) * uAmp;
        // Natural airborne banana C-arch along longitudinal spine during jumps
        float jumpArch = sin(tBack * 3.14159265) * uJumpCurl * 0.052;
        transformed.x += wave + jumpArch;
        transformed.y += sin(tBack * 3.14159265) * abs(uJumpCurl) * 0.018;
        `
      );
  };
}
