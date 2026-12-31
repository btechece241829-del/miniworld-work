import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { BENCH_SEAT_HEIGHT, SEAT_SPOTS, SeatSpot } from './floorplan';
import { PBRTextureSet } from './textures';

// Reusable normalScale vectors (no per-render allocations)
const NS_LEATHER = new THREE.Vector2(0.55, 0.55);
const NS_LEATHER_SOFT = new THREE.Vector2(0.38, 0.38);
const NS_MARBLE_LEG = new THREE.Vector2(0.38, 0.38);
const NS_WALNUT = new THREE.Vector2(0.34, 0.34);

function buildBenchGeometries() {
  // 1. Chamfered architectural marble monolith pier (tapered inward toward floor)
  const pierShape = new THREE.Shape();
  pierShape.moveTo(-0.26, 0.036);
  pierShape.lineTo(0.26, 0.036);
  pierShape.lineTo(0.33, 0.312);
  pierShape.lineTo(-0.33, 0.312);
  pierShape.closePath();

  const pierGeo = new THREE.ExtrudeGeometry(pierShape, {
    depth: 0.088,
    bevelEnabled: true,
    bevelThickness: 0.011,
    bevelSize: 0.011,
    bevelSegments: 3,
    curveSegments: 8,
  });
  pierGeo.translate(0, 0, -0.044);
  pierGeo.computeVertexNormals();

  // 2. Sculpted beveled walnut apron tray (chamfered underside so bench appears to float)
  const trayShape = new THREE.Shape();
  trayShape.moveTo(-0.33, 0);
  trayShape.lineTo(0.33, 0);
  trayShape.lineTo(0.375, 0.042);
  trayShape.lineTo(-0.375, 0.042);
  trayShape.closePath();

  const trayGeo = new THREE.ExtrudeGeometry(trayShape, {
    depth: 2.38,
    bevelEnabled: true,
    bevelThickness: 0.008,
    bevelSize: 0.008,
    bevelSegments: 2,
  });
  trayGeo.translate(0, 0, -1.19);
  trayGeo.computeVertexNormals();

  // 3. Soft pillowed tufted leather biscuit panel (top flat-crowned at +0.044 -> world 0.440m)
  const panelGeo = new RoundedBoxGeometry(0.364, 0.088, 0.464, 4, 0.026);

  // 4. Recessed dark leather stitch-bed plinth directly beneath individual panels
  const bedGeo = new RoundedBoxGeometry(0.742, 0.046, 2.36, 3, 0.012);

  // 5. Brushed champagne-brass knife-edge reveal band wrapping tray
  const revealGeo = new RoundedBoxGeometry(0.774, 0.016, 2.412, 2, 0.006);

  // 6. Tailored saddle-leather perimeter welt piping (TubeGeometry around cushion skirt)
  const hx = 0.374;
  const hz = 1.185;
  const r = 0.045;
  const pipingPts = [
    new THREE.Vector3(-hx + r, 0, -hz),
    new THREE.Vector3(hx - r, 0, -hz),
    new THREE.Vector3(hx, 0, -hz + r),
    new THREE.Vector3(hx, 0, hz - r),
    new THREE.Vector3(hx - r, 0, hz),
    new THREE.Vector3(-hx + r, 0, hz),
    new THREE.Vector3(-hx, 0, hz - r),
    new THREE.Vector3(-hx, 0, -hz + r),
  ];
  const pipingCurve = new THREE.CatmullRomCurve3(pipingPts, true, 'centripetal', 0.2);
  const pipingGeo = new THREE.TubeGeometry(pipingCurve, 84, 0.0075, 10, true);

  // 7. Tuft button (turned leather dome + thin brass eyelet ring)
  const buttonPts = [
    new THREE.Vector2(0, 0.009),
    new THREE.Vector2(0.008, 0.008),
    new THREE.Vector2(0.014, 0.004),
    new THREE.Vector2(0.015, 0),
    new THREE.Vector2(0, 0),
  ];
  const buttonGeo = new THREE.LatheGeometry(buttonPts, 16);
  buttonGeo.computeVertexNormals();

  const eyeletGeo = new THREE.TorusGeometry(0.0155, 0.0024, 8, 18);
  eyeletGeo.rotateX(Math.PI / 2);

  // 8. Brushed brass base collar wrapping marble monoliths
  const collarGeo = new RoundedBoxGeometry(0.555, 0.022, 0.122, 2, 0.004);

  // 9. Recessed shadow floor glide
  const glideGeo = new RoundedBoxGeometry(0.52, 0.036, 0.095, 2, 0.006);

  // 10. Sculpted arched tie beam connecting marble monoliths
  const beamShape = new THREE.Shape();
  beamShape.moveTo(-0.79, 0.132);
  beamShape.quadraticCurveTo(0, 0.168, 0.79, 0.132);
  beamShape.lineTo(0.79, 0.188);
  beamShape.lineTo(-0.79, 0.188);
  beamShape.closePath();

  const beamGeo = new THREE.ExtrudeGeometry(beamShape, {
    depth: 0.056,
    bevelEnabled: true,
    bevelThickness: 0.006,
    bevelSize: 0.006,
    bevelSegments: 2,
    curveSegments: 16,
  });
  beamGeo.translate(0, 0, -0.028);
  beamGeo.rotateY(Math.PI / 2);
  beamGeo.computeVertexNormals();

  return {
    pierGeo,
    trayGeo,
    panelGeo,
    bedGeo,
    revealGeo,
    pipingGeo,
    buttonGeo,
    eyeletGeo,
    collarGeo,
    glideGeo,
    beamGeo,
  };
}

function buildChairGeometries() {
  // 1. Curved bentwood walnut seat cradle shell (cupped smoothly along X)
  const cradleShape = new THREE.Shape();
  cradleShape.moveTo(-0.315, 0.068);
  cradleShape.quadraticCurveTo(-0.27, 0.0, -0.17, -0.012);
  cradleShape.lineTo(0.17, -0.012);
  cradleShape.quadraticCurveTo(0.27, 0.0, 0.315, 0.068);
  cradleShape.lineTo(0.296, 0.075);
  cradleShape.quadraticCurveTo(0.252, 0.02, 0.165, 0.011);
  cradleShape.lineTo(-0.165, 0.011);
  cradleShape.quadraticCurveTo(-0.252, 0.02, -0.296, 0.075);
  cradleShape.closePath();

  const seatShellGeo = new THREE.ExtrudeGeometry(cradleShape, {
    depth: 0.51,
    bevelEnabled: true,
    bevelThickness: 0.011,
    bevelSize: 0.008,
    bevelSegments: 3,
    curveSegments: 14,
  });
  seatShellGeo.translate(0, 0, -0.255);
  seatShellGeo.computeVertexNormals();

  // 2. Barrel-curved wraparound walnut backrest shell (arc embracing sitter)
  const arcOuterR = 0.42;
  const arcInnerR = 0.398;
  const halfAng = 0.78;
  const backShape = new THREE.Shape();
  const segs = 24;
  for (let i = 0; i <= segs; i++) {
    const a = -halfAng + (halfAng * 2 * i) / segs;
    const px = Math.sin(a) * arcOuterR;
    const py = Math.cos(a) * arcOuterR - 0.18;
    if (i === 0) backShape.moveTo(px, py);
    else backShape.lineTo(px, py);
  }
  for (let i = segs; i >= 0; i--) {
    const a = -halfAng + (halfAng * 2 * i) / segs;
    const px = Math.sin(a) * arcInnerR;
    const py = Math.cos(a) * arcInnerR - 0.18;
    backShape.lineTo(px, py);
  }
  backShape.closePath();

  const backShellGeo = new THREE.ExtrudeGeometry(backShape, {
    depth: 0.44,
    bevelEnabled: true,
    bevelThickness: 0.012,
    bevelSize: 0.008,
    bevelSegments: 3,
    curveSegments: 12,
  });
  backShellGeo.rotateX(Math.PI / 2);
  backShellGeo.translate(0, 0.22, 0);
  backShellGeo.computeVertexNormals();

  // 3. Sculpted twin spine bridge connecting seat shell rear to curved backrest
  const spineShape = new THREE.Shape();
  spineShape.moveTo(0, -0.02);
  spineShape.quadraticCurveTo(0.08, -0.02, 0.125, 0.09);
  spineShape.lineTo(0.145, 0.28);
  spineShape.lineTo(0.115, 0.288);
  spineShape.lineTo(0.092, 0.105);
  spineShape.quadraticCurveTo(0.055, 0.016, 0, 0.016);
  spineShape.closePath();

  const spineGeo = new THREE.ExtrudeGeometry(spineShape, {
    depth: 0.032,
    bevelEnabled: true,
    bevelThickness: 0.005,
    bevelSize: 0.005,
    bevelSegments: 2,
    curveSegments: 12,
  });
  spineGeo.translate(0, 0, -0.016);
  spineGeo.rotateY(-Math.PI / 2);
  spineGeo.computeVertexNormals();

  // 4. Plush tufted seat cushion (main rounded pillow + subtle waterfall front)
  const seatCushionGeo = new RoundedBoxGeometry(0.555, 0.074, 0.505, 4, 0.024);

  // 5. Recessed channel seat cushion overlay strips (creates real quilted depth)
  const seatHalfGeo = new RoundedBoxGeometry(0.268, 0.026, 0.236, 4, 0.011);

  // 6. Seat cushion perimeter welt piping
  const shx = 0.278;
  const shz = 0.253;
  const sr = 0.04;
  const seatPipeCurve = new THREE.CatmullRomCurve3(
    [
      new THREE.Vector3(-shx + sr, 0, -shz),
      new THREE.Vector3(shx - sr, 0, -shz),
      new THREE.Vector3(shx, 0, -shz + sr),
      new THREE.Vector3(shx, 0, shz - sr),
      new THREE.Vector3(shx - sr, 0, shz),
      new THREE.Vector3(-shx + sr, 0, shz),
      new THREE.Vector3(-shx, 0, shz - sr),
      new THREE.Vector3(-shx, 0, -shz + sr),
    ],
    true,
    'centripetal',
    0.2
  );
  const seatPipingGeo = new THREE.TubeGeometry(seatPipeCurve, 56, 0.006, 8, true);

  // 7. Curved plush backrest leather pillows (lower lumbar + upper headrest bolster)
  const backLowerGeo = new RoundedBoxGeometry(0.51, 0.195, 0.068, 4, 0.026);
  const backUpperGeo = new RoundedBoxGeometry(0.495, 0.215, 0.074, 4, 0.028);

  // 8. Soft suede camel-cognac lumbar accent cushion (for atrium lounge chairs)
  const lumbarGeo = new RoundedBoxGeometry(0.39, 0.145, 0.064, 4, 0.028);

  // 9. Sculpted curved walnut armrest blade + padded leather top
  const armBladeGeo = new RoundedBoxGeometry(0.056, 0.024, 0.41, 3, 0.01);
  const armPadGeo = new RoundedBoxGeometry(0.05, 0.018, 0.31, 3, 0.008);

  // 10. Sculpted 4-star die-cast swivel blade leg (Reception Chair)
  const bladeShape = new THREE.Shape();
  bladeShape.moveTo(0.02, 0.028);
  bladeShape.quadraticCurveTo(0.16, 0.022, 0.33, 0.018);
  bladeShape.lineTo(0.34, 0.036);
  bladeShape.quadraticCurveTo(0.16, 0.056, 0.02, 0.088);
  bladeShape.closePath();

  const bladeLegGeo = new THREE.ExtrudeGeometry(bladeShape, {
    depth: 0.028,
    bevelEnabled: true,
    bevelThickness: 0.005,
    bevelSize: 0.005,
    bevelSegments: 2,
    curveSegments: 12,
  });
  bladeLegGeo.translate(0, 0, -0.014);
  bladeLegGeo.computeVertexNormals();

  // 11. Turned tuft button & brass eyelet
  const buttonPts = [
    new THREE.Vector2(0, 0.008),
    new THREE.Vector2(0.0075, 0.007),
    new THREE.Vector2(0.013, 0.003),
    new THREE.Vector2(0.014, 0),
    new THREE.Vector2(0, 0),
  ];
  const buttonGeo = new THREE.LatheGeometry(buttonPts, 14);
  buttonGeo.computeVertexNormals();

  const eyeletGeo = new THREE.TorusGeometry(0.0145, 0.0022, 8, 16);
  eyeletGeo.rotateX(Math.PI / 2);

  // 12. Sweeping die-cast armrest stanchion strut
  const strutCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, -0.01, -0.03),
    new THREE.Vector3(0.036, 0.04, -0.02),
    new THREE.Vector3(0.036, 0.145, 0.0),
  ]);
  const armStrutGeo = new THREE.TubeGeometry(strutCurve, 14, 0.01, 10, false);

  return {
    seatShellGeo,
    backShellGeo,
    spineGeo,
    seatCushionGeo,
    seatHalfGeo,
    seatPipingGeo,
    backLowerGeo,
    backUpperGeo,
    lumbarGeo,
    armBladeGeo,
    armPadGeo,
    bladeLegGeo,
    buttonGeo,
    eyeletGeo,
    armStrutGeo,
  };
}

/**
 * Museum-grade luxury gallery viewing banquette ("sitout"):
 * 10-panel hand-tufted full-grain Italian aniline leather cushion deck with French seams,
 * recessed leather tuft buttons ringed in brushed champagne brass, continuous welt piping,
 * chamfered American walnut floating apron with subtle warm cove reveal,
 * and tapered Nero marble architectural monolith piers on matte-bronze shadow glides.
 * Top cushion surface sits EXACTLY at BENCH_SEAT_HEIGHT (0.440m).
 */
export function ViewingBench({
  benchIndex,
  x,
  z,
  rotY,
  shadowTex,
  marblePbr,
  oakPbr,
  leatherPbr,
  champagnePbr,
  onSelectSeat,
}: {
  benchIndex: number;
  x: number;
  z: number;
  rotY: number;
  shadowTex: THREE.CanvasTexture;
  marblePbr: PBRTextureSet;
  oakPbr: PBRTextureSet;
  leatherPbr: PBRTextureSet;
  champagnePbr: PBRTextureSet;
  onSelectSeat?: (seat: SeatSpot) => void;
}) {
  const geo = useMemo(() => buildBenchGeometries(), []);
  const cushionMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        map: leatherPbr.map,
        normalMap: leatherPbr.normalMap,
        normalScale: NS_LEATHER,
        roughnessMap: leatherPbr.roughnessMap,
        color: '#7C4F36',
        roughness: 0.5,
        metalness: 0.04,
      }),
    [leatherPbr]
  );

  useEffect(() => {
    return () => {
      Object.values(geo).forEach((g) => g.dispose());
      cushionMat.dispose();
    };
  }, [geo, cushionMat]);

  // Cushion deck math: top surface EXACTLY BENCH_SEAT_HEIGHT (0.440m)
  const panelHeight = 0.088;
  const panelCenterY = BENCH_SEAT_HEIGHT - panelHeight / 2; // 0.396m
  const zRows = [-0.952, -0.476, 0, 0.476, 0.952];
  const xCols = [-0.188, 0.188];
  const seamZ = [-0.714, -0.238, 0.238, 0.714];

  const handleClick = (e: { stopPropagation: () => void; point: THREE.Vector3 }) => {
    if (!onSelectSeat) return;
    e.stopPropagation();
    const candidates = SEAT_SPOTS.filter((s) => s.id.startsWith(`bench-${benchIndex}-`));
    if (candidates.length === 0) return;
    let best = candidates[0];
    let bestD = Infinity;
    for (const c of candidates) {
      const d = Math.hypot(c.seatPos[0] - e.point.x, c.seatPos[2] - e.point.z);
      if (d < bestD) {
        bestD = d;
        best = c;
      }
    }
    onSelectSeat(best);
  };

  return (
    <group
      position={[x, 0, z]}
      rotation={[0, rotY, 0]}
      onClick={handleClick}
      onPointerOver={(e) => {
        e.stopPropagation();
        document.body.style.cursor = 'pointer';
      }}
      onPointerOut={() => {
        document.body.style.cursor = 'grab';
      }}
    >
      {/* Ground soft double-falloff contact shadow */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.011, 0]}>
        <planeGeometry args={[1.76, 3.36]} />
        <meshBasicMaterial map={shadowTex} transparent opacity={0.6} depthWrite={false} />
      </mesh>

      {/* Recessed dark leather stitch bed beneath individual biscuit panels */}
      <mesh
        geometry={geo.bedGeo}
        position={[0, BENCH_SEAT_HEIGHT - 0.068, 0]}
        castShadow
        receiveShadow
      >
        <meshStandardMaterial color="#23140C" roughness={0.78} metalness={0.02} />
      </mesh>

      {/* 10 hand-tufted full-grain Italian aniline leather cushion panels (bed casts main shadow) */}
      {zRows.map((cz) =>
        xCols.map((cx) => (
          <mesh
            key={`${cx}-${cz}`}
            geometry={geo.panelGeo}
            material={cushionMat}
            position={[cx, panelCenterY, cz]}
            receiveShadow
          />
        ))
      )}

      {/* Tailored continuous saddle-leather perimeter welt piping */}
      <mesh geometry={geo.pipingGeo} position={[0, BENCH_SEAT_HEIGHT - 0.064, 0]}>
        <meshStandardMaterial color="#341E12" roughness={0.48} metalness={0.06} />
      </mesh>

      {/* Hand-tufted buttons with brushed champagne-brass eyelets at panel intersections */}
      {seamZ.map((sz) => (
        <group key={sz} position={[0, BENCH_SEAT_HEIGHT - 0.013, sz]}>
          <mesh geometry={geo.buttonGeo}>
            <meshStandardMaterial color="#2A170E" roughness={0.34} metalness={0.08} />
          </mesh>
          <mesh geometry={geo.eyeletGeo} position={[0, 0.001, 0]}>
            <meshStandardMaterial
              map={champagnePbr.map}
              roughnessMap={champagnePbr.roughnessMap}
              metalness={0.95}
              roughness={0.26}
            />
          </mesh>
        </group>
      ))}

      {/* Subtle warm amber saddle-stitch accents along outer leather trim edges */}
      {[-0.36, 0.36].map((sx) => (
        <mesh key={sx} position={[sx, BENCH_SEAT_HEIGHT - 0.052, 0]}>
          <boxGeometry args={[0.004, 0.004, 2.34]} />
          <meshStandardMaterial color="#A87B4C" roughness={0.58} metalness={0.18} />
        </mesh>
      ))}

      {/* Thin brushed champagne-brass knife-edge reveal frame */}
      <mesh geometry={geo.revealGeo} position={[0, BENCH_SEAT_HEIGHT - 0.092, 0]}>
        <meshStandardMaterial
          map={champagnePbr.map}
          roughnessMap={champagnePbr.roughnessMap}
          metalness={0.96}
          roughness={0.26}
        />
      </mesh>

      {/* Chamfered dark American walnut floating apron tray */}
      <mesh geometry={geo.trayGeo} position={[0, 0.312, 0]} castShadow receiveShadow>
        <meshStandardMaterial
          map={oakPbr.map}
          normalMap={oakPbr.normalMap}
          normalScale={NS_WALNUT}
          roughnessMap={oakPbr.roughnessMap}
          color="#8A6E56"
          roughness={0.36}
          metalness={0.04}
        />
      </mesh>

      {/* Whisper-soft recessed warm architectural LED cove strip beneath walnut apron */}
      <mesh position={[0, 0.309, 0]}>
        <boxGeometry args={[0.42, 0.008, 1.48]} />
        <meshStandardMaterial
          color="#FFD8A3"
          emissive="#D99B52"
          emissiveIntensity={0.55}
          toneMapped={false}
        />
      </mesh>

      {/* Twin sculpted chamfered Nero marble architectural monolith piers */}
      {[-0.84, 0.84].map((oz) => (
        <group key={oz} position={[0, 0, oz]}>
          {/* Tapered beveled marble monolith */}
          <mesh geometry={geo.pierGeo} castShadow receiveShadow>
            <meshStandardMaterial
              map={marblePbr.map}
              normalMap={marblePbr.normalMap}
              normalScale={NS_MARBLE_LEG}
              roughnessMap={marblePbr.roughnessMap}
              roughness={0.22}
              metalness={0.12}
            />
          </mesh>

          {/* Inlaid brushed champagne-brass vertical flute trims flanking each monolith */}
          {[-0.292, 0.292].map((fx) => (
            <mesh
              key={fx}
              position={[fx, 0.175, 0]}
              rotation={[0, 0, fx > 0 ? -0.24 : 0.24]}
            >
              <boxGeometry args={[0.01, 0.268, 0.108]} />
              <meshStandardMaterial
                map={champagnePbr.map}
                roughnessMap={champagnePbr.roughnessMap}
                metalness={0.96}
                roughness={0.24}
              />
            </mesh>
          ))}

          {/* Chamfered brushed champagne-brass base collar ring */}
          <mesh geometry={geo.collarGeo} position={[0, 0.044, 0]}>
            <meshStandardMaterial
              map={champagnePbr.map}
              roughnessMap={champagnePbr.roughnessMap}
              metalness={0.96}
              roughness={0.24}
            />
          </mesh>

          {/* Recessed matte-bronze shadow floor glide (flush at y = 0.00m) */}
          <mesh geometry={geo.glideGeo} position={[0, 0.018, 0]}>
            <meshStandardMaterial color="#181614" roughness={0.38} metalness={0.82} />
          </mesh>

          {/* Twin brass mounting collar flanges joining arched tie beam */}
          <mesh position={[0, 0.16, oz > 0 ? -0.056 : 0.056]}>
            <boxGeometry args={[0.082, 0.072, 0.022]} />
            <meshStandardMaterial
              map={champagnePbr.map}
              roughnessMap={champagnePbr.roughnessMap}
              metalness={0.95}
              roughness={0.28}
            />
          </mesh>
        </group>
      ))}

      {/* Sculpted arched matte-bronze tie beam connecting both marble monoliths */}
      <mesh geometry={geo.beamGeo} castShadow receiveShadow>
        <meshStandardMaterial color="#1D1A18" roughness={0.36} metalness={0.82} />
      </mesh>
    </group>
  );
}

/**
 * Museum-grade sculptural lounge & curator's reception chair:
 * Wraparound barrel-curved American walnut bentwood shells,
 * brushed champagne die-cast spine bridge, hand-tufted full-grain aniline leather cushions
 * with welt piping & brass-ringed tuft buttons, swept leather-topped armrests,
 * and either a 4-star architectural swivel pedestal (Reception Chair)
 * or splayed walnut legs with brass cruciform spider frame (Atrium Lounge Chairs).
 */
export function GalleryChair({
  id,
  x,
  z,
  rotY,
  seatHeight,
  shadowTex,
  oakPbr,
  leatherPbr,
  champagnePbr,
  onSelectSeat,
}: {
  id: string;
  x: number;
  z: number;
  rotY: number;
  seatHeight: number;
  shadowTex: THREE.CanvasTexture;
  oakPbr: PBRTextureSet;
  leatherPbr: PBRTextureSet;
  champagnePbr: PBRTextureSet;
  onSelectSeat?: (seat: SeatSpot) => void;
}) {
  const geo = useMemo(() => buildChairGeometries(), []);
  const isReception = id === 'chair-reception';

  useEffect(() => {
    return () => {
      Object.values(geo).forEach((g) => g.dispose());
    };
  }, [geo]);

  // Cushion deck math: top surface EXACTLY seatHeight
  const seatCushionCenterY = seatHeight - 0.037;
  const shellBaseY = seatHeight - 0.086;

  const handleClick = (e: { stopPropagation: () => void }) => {
    if (!onSelectSeat) return;
    e.stopPropagation();
    const spot = SEAT_SPOTS.find((s) => s.id === id);
    if (spot) onSelectSeat(spot);
  };

  return (
    <group
      position={[x, 0, z]}
      rotation={[0, rotY, 0]}
      onClick={handleClick}
      onPointerOver={(e) => {
        e.stopPropagation();
        document.body.style.cursor = 'pointer';
      }}
      onPointerOut={() => {
        document.body.style.cursor = 'grab';
      }}
    >
      {/* Ground soft double-falloff contact shadow */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.011, 0]}>
        <planeGeometry args={[1.44, 1.44]} />
        <meshBasicMaterial map={shadowTex} transparent opacity={0.6} depthWrite={false} />
      </mesh>

      {/* Architectural Base: 4-star swivel pedestal (Reception) OR splayed walnut & brass frame (Lounge) */}
      {isReception ? (
        <group>
          {/* Turned fluted matte-bronze central pedestal column */}
          <mesh position={[0, shellBaseY * 0.56, 0]} castShadow receiveShadow>
            <cylinderGeometry args={[0.036, 0.044, shellBaseY * 0.9, 20]} />
            <meshStandardMaterial color="#1A1816" roughness={0.34} metalness={0.86} />
          </mesh>
          {/* Brushed champagne upper & lower collar rings */}
          <mesh position={[0, shellBaseY - 0.025, 0]}>
            <cylinderGeometry args={[0.056, 0.044, 0.028, 20]} />
            <meshStandardMaterial
              map={champagnePbr.map}
              roughnessMap={champagnePbr.roughnessMap}
              metalness={0.96}
              roughness={0.22}
            />
          </mesh>
          <mesh position={[0, 0.068, 0]}>
            <cylinderGeometry args={[0.062, 0.068, 0.032, 20]} />
            <meshStandardMaterial
              map={champagnePbr.map}
              roughnessMap={champagnePbr.roughnessMap}
              metalness={0.96}
              roughness={0.22}
            />
          </mesh>
          {/* Four swept cast blade legs with brushed brass foot glides */}
          {[0, 1, 2, 3].map((i) => (
            <group key={i} rotation={[0, Math.PI * 0.25 + (i * Math.PI) / 2, 0]}>
              <mesh geometry={geo.bladeLegGeo} castShadow receiveShadow>
                <meshStandardMaterial color="#1B1917" roughness={0.32} metalness={0.86} />
              </mesh>
              {/* Satin brass spine highlight inlaid along top of leg blade */}
              <mesh position={[0.18, 0.056, 0]} rotation={[0, 0, -0.15]}>
                <boxGeometry args={[0.28, 0.008, 0.012]} />
                <meshStandardMaterial
                  map={champagnePbr.map}
                  roughnessMap={champagnePbr.roughnessMap}
                  metalness={0.96}
                  roughness={0.24}
                />
              </mesh>
              {/* Self-leveling machined brass glide disc (flush at y = 0.00m) */}
              <mesh position={[0.325, 0.01, 0]}>
                <cylinderGeometry args={[0.022, 0.025, 0.02, 16]} />
                <meshStandardMaterial
                  map={champagnePbr.map}
                  roughnessMap={champagnePbr.roughnessMap}
                  metalness={0.96}
                  roughness={0.24}
                />
              </mesh>
            </group>
          ))}
        </group>
      ) : (
        <group>
          {/* Cruciform brushed champagne-brass under-seat spider cradle */}
          {[Math.PI * 0.25, -Math.PI * 0.25].map((ang) => (
            <mesh key={ang} position={[0, shellBaseY - 0.022, 0]} rotation={[0, ang, 0]}>
              <boxGeometry args={[0.64, 0.018, 0.028]} />
              <meshStandardMaterial
                map={champagnePbr.map}
                roughnessMap={champagnePbr.roughnessMap}
                metalness={0.96}
                roughness={0.25}
              />
            </mesh>
          ))}
          <mesh position={[0, shellBaseY - 0.026, 0]}>
            <cylinderGeometry args={[0.055, 0.048, 0.026, 18]} />
            <meshStandardMaterial color="#1A1816" roughness={0.34} metalness={0.85} />
          </mesh>

          {/* Four splayed tapered solid American walnut legs with flared brass ferrules */}
          {[
            [-0.24, -0.21, -0.09, 0.09],
            [0.24, -0.21, -0.09, -0.09],
            [-0.23, 0.21, 0.11, 0.09],
            [0.23, 0.21, 0.11, -0.09],
          ].map(([lx, lz, tiltX, tiltZ], i) => (
            <group key={i} position={[lx, shellBaseY * 0.48, lz]} rotation={[tiltX, 0, tiltZ]}>
              <mesh receiveShadow>
                <cylinderGeometry args={[0.025, 0.016, shellBaseY * 0.96, 14]} />
                <meshStandardMaterial
                  map={oakPbr.map}
                  normalMap={oakPbr.normalMap}
                  normalScale={NS_WALNUT}
                  roughnessMap={oakPbr.roughnessMap}
                  color="#8C6F57"
                  roughness={0.36}
                  metalness={0.04}
                />
              </mesh>
              {/* Flared satin champagne-brass ferrule & foot glide */}
              <mesh position={[0, -shellBaseY * 0.41, 0]}>
                <cylinderGeometry args={[0.0185, 0.0155, 0.072, 16]} />
                <meshStandardMaterial
                  map={champagnePbr.map}
                  roughnessMap={champagnePbr.roughnessMap}
                  metalness={0.96}
                  roughness={0.22}
                />
              </mesh>
              <mesh position={[0, -shellBaseY * 0.46, 0]}>
                <cylinderGeometry args={[0.019, 0.021, 0.014, 16]} />
                <meshStandardMaterial color="#191715" roughness={0.45} metalness={0.78} />
              </mesh>
            </group>
          ))}
        </group>
      )}

      {/* Sculpted curved bentwood American walnut under-seat cradle shell */}
      <mesh geometry={geo.seatShellGeo} position={[0, shellBaseY, -0.005]} castShadow receiveShadow>
        <meshStandardMaterial
          map={oakPbr.map}
          normalMap={oakPbr.normalMap}
          normalScale={NS_WALNUT}
          roughnessMap={oakPbr.roughnessMap}
          color="#8E725A"
          roughness={0.34}
          metalness={0.04}
        />
      </mesh>

      {/* Die-cast brushed champagne-brass spine bridge linking seat cradle to backrest */}
      {[-0.105, 0.105].map((sx) => (
        <mesh
          key={sx}
          geometry={geo.spineGeo}
          position={[sx, shellBaseY + 0.005, 0.155]}
        >
          <meshStandardMaterial
            map={champagnePbr.map}
            roughnessMap={champagnePbr.roughnessMap}
            metalness={0.95}
            roughness={0.24}
          />
        </mesh>
      ))}

      {/* Main plush seat cushion (top surface flush at seatHeight) */}
      <mesh
        geometry={geo.seatCushionGeo}
        position={[0, seatCushionCenterY - 0.008, -0.012]}
        receiveShadow
      >
        <meshStandardMaterial
          map={leatherPbr.map}
          normalMap={leatherPbr.normalMap}
          normalScale={NS_LEATHER_SOFT}
          roughnessMap={leatherPbr.roughnessMap}
          color="#724830"
          roughness={0.52}
          metalness={0.04}
        />
      </mesh>

      {/* 4 quilted pillow crown pads creating deep bespoke Eames-style seat tufting */}
      {[
        [-0.138, -0.13],
        [0.138, -0.13],
        [-0.138, 0.11],
        [0.138, 0.11],
      ].map(([qx, qz], qi) => (
        <mesh
          key={qi}
          geometry={geo.seatHalfGeo}
          position={[qx, seatHeight - 0.013, qz]}
          receiveShadow
        >
          <meshStandardMaterial
            map={leatherPbr.map}
            normalMap={leatherPbr.normalMap}
            normalScale={NS_LEATHER}
            roughnessMap={leatherPbr.roughnessMap}
            color="#805239"
            roughness={0.48}
            metalness={0.04}
          />
        </mesh>
      ))}

      {/* Seat cushion perimeter welt piping */}
      <mesh geometry={geo.seatPipingGeo} position={[0, seatHeight - 0.056, -0.012]}>
        <meshStandardMaterial color="#311C10" roughness={0.46} metalness={0.06} />
      </mesh>

      {/* Center tufted seat button + brass eyelet */}
      <group position={[0, seatHeight - 0.008, -0.01]}>
        <mesh geometry={geo.buttonGeo}>
          <meshStandardMaterial color="#2A170E" roughness={0.34} metalness={0.08} />
        </mesh>
        <mesh geometry={geo.eyeletGeo} position={[0, 0.001, 0]}>
          <meshStandardMaterial
            map={champagnePbr.map}
            roughnessMap={champagnePbr.roughnessMap}
            metalness={0.96}
            roughness={0.24}
          />
        </mesh>
      </group>

      {/* Reclined wraparound curved walnut backrest shell & tufted dual pillows */}
      <group position={[0, seatHeight + 0.21, 0.21]} rotation={[0.17, 0, 0]}>
        {/* Barrel-curved American walnut veneer outer shell */}
        <mesh
          geometry={geo.backShellGeo}
          position={[0, 0, -0.155]}
          castShadow
          receiveShadow
        >
          <meshStandardMaterial
            map={oakPbr.map}
            normalMap={oakPbr.normalMap}
            normalScale={NS_WALNUT}
            roughnessMap={oakPbr.roughnessMap}
            color="#8E725A"
            roughness={0.34}
            metalness={0.04}
          />
        </mesh>

        {/* Discreet engraved brushed-champagne maker's badge on outer rear shell */}
        <mesh position={[0, 0.13, 0.097]}>
          <boxGeometry args={[0.078, 0.022, 0.005]} />
          <meshStandardMaterial
            map={champagnePbr.map}
            roughnessMap={champagnePbr.roughnessMap}
            metalness={0.96}
            roughness={0.26}
          />
        </mesh>

        {/* Lower ergonomic tufted leather back cushion */}
        <mesh geometry={geo.backLowerGeo} position={[0, -0.095, 0.026]} receiveShadow>
          <meshStandardMaterial
            map={leatherPbr.map}
            normalMap={leatherPbr.normalMap}
            normalScale={NS_LEATHER}
            roughnessMap={leatherPbr.roughnessMap}
            color="#7E5138"
            roughness={0.48}
            metalness={0.03}
          />
        </mesh>

        {/* Upper headrest/shoulder tufted leather cushion */}
        <mesh geometry={geo.backUpperGeo} position={[0, 0.112, 0.022]} receiveShadow>
          <meshStandardMaterial
            map={leatherPbr.map}
            normalMap={leatherPbr.normalMap}
            normalScale={NS_LEATHER}
            roughnessMap={leatherPbr.roughnessMap}
            color="#82543A"
            roughness={0.46}
            metalness={0.03}
          />
        </mesh>

        {/* 4 recessed leather tuft buttons with hairline brass eyelets */}
        {[
          [-0.125, -0.092, -0.009],
          [0.125, -0.092, -0.009],
          [-0.12, 0.118, -0.015],
          [0.12, 0.118, -0.015],
        ].map(([bx, by, bz], bi) => (
          <group key={bi} position={[bx, by, bz]} rotation={[-Math.PI / 2, 0, 0]}>
            <mesh geometry={geo.buttonGeo}>
              <meshStandardMaterial color="#2A170E" roughness={0.34} metalness={0.08} />
            </mesh>
            <mesh geometry={geo.eyeletGeo} position={[0, 0.001, 0]}>
              <meshStandardMaterial
                map={champagnePbr.map}
                roughnessMap={champagnePbr.roughnessMap}
                metalness={0.96}
                roughness={0.24}
              />
            </mesh>
          </group>
        ))}

        {/* Bespoke warm camel-cognac suede lumbar accent pillow on atrium lounge chairs */}
        {!isReception && (
          <mesh
            geometry={geo.lumbarGeo}
            position={[0, -0.145, -0.044]}
            rotation={[-0.18, 0, 0]}
            receiveShadow
          >
            <meshStandardMaterial
              color="#6B442A"
              roughness={0.82}
              metalness={0.01}
            />
          </mesh>
        )}
      </group>

      {/* Sculpted curved walnut armrests with padded aniline leather caps & brass arch struts */}
      {[-1, 1].map((side) => (
        <group key={side} position={[side * 0.282, shellBaseY + 0.055, 0.005]}>
          {/* Swept brushed champagne-brass front & rear arch struts */}
          <group position={[0, 0, -0.1]} scale={[side, 1, 1]}>
            <mesh geometry={geo.armStrutGeo}>
              <meshStandardMaterial
                map={champagnePbr.map}
                roughnessMap={champagnePbr.roughnessMap}
                metalness={0.96}
                roughness={0.24}
              />
            </mesh>
          </group>
          <group position={[0, 0, 0.14]} scale={[side, 1, -1]}>
            <mesh geometry={geo.armStrutGeo}>
              <meshStandardMaterial
                map={champagnePbr.map}
                roughnessMap={champagnePbr.roughnessMap}
                metalness={0.96}
                roughness={0.24}
              />
            </mesh>
          </group>

          {/* Curved American walnut armrest blade */}
          <mesh
            geometry={geo.armBladeGeo}
            position={[side * 0.036, 0.155, 0.02]}
            receiveShadow
          >
            <meshStandardMaterial
              map={oakPbr.map}
              normalMap={oakPbr.normalMap}
              normalScale={NS_WALNUT}
              roughnessMap={oakPbr.roughnessMap}
              color="#8E725A"
              roughness={0.34}
              metalness={0.04}
            />
          </mesh>

          {/* Hand-wrapped padded aniline leather armrest cap */}
          <mesh
            geometry={geo.armPadGeo}
            position={[side * 0.036, 0.172, 0.0]}
          >
            <meshStandardMaterial
              map={leatherPbr.map}
              normalMap={leatherPbr.normalMap}
              normalScale={NS_LEATHER_SOFT}
              roughnessMap={leatherPbr.roughnessMap}
              color="#764B32"
              roughness={0.44}
              metalness={0.03}
            />
          </mesh>
        </group>
      ))}
    </group>
  );
}
