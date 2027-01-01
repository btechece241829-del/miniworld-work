import * as THREE from 'three';
import { FESTIVAL_ORIGIN, FESTIVAL_STAGE, isFestivalGround } from '../types/festivalLayout';
import { ColliderBox, SeatSpot, resolveCharacterCollisions } from './floorplan';
import { isNearParkPath, PARK_BINS, PARK_SIGNS } from './parkLayout';
import { isWheelClearArea, WHEEL_COLLIDERS } from './ferrisWheelLayout';

/**
 * Outdoor Campus Master Layout (seamlessly extends the existing museum at z = +9 southward).
 * All coordinates share Y = 0 ground plane with zero disconnected scenes.
 *
 * Existing museum sits in: x[-24, 24], z[-28, 9]
 * Grand south entrance portal opening: x[-2.5, 2.5], z = 9 (h = 4.8m)
 * Security Checkpoint & Automatic Sliding Glass Gates: z = 10.6
 * Entrance Plaza & Reflecting Pools: z[9, 25]
 * Porte-Cochère Drop-Off Loop: z = 29
 * Scenic Curved Avenue (approx. 88m drivable span): z = 90 -> z = 29
 * Ticket Pavilion & Main Parking Lot: z[78, 108], x[-34, 34]
 */

export const CAMPUS_BOUNDS = {
  minX: -60,
  maxX: 60,
  minZ: -36,
  maxZ: 112,
};

// Spawn outdoors in the illuminated Ticket Plaza facing the Ticket Counter Pavilion
export const CAMPUS_SPAWN_POS: [number, number, number] = [-11.5, 0, 92.2];
export const CAMPUS_SPAWN_YAW = -Math.PI * 0.38; // facing NE toward Ticket Pavilion & parked car

// Interactive stations & grounded NPC anchor coordinates
export const TICKET_COUNTER_POS: [number, number, number] = [-4.2, 0, 87.2];
export const TICKET_EMPLOYEE_POS: [number, number, number] = [-4.2, 0.16, 86.24];
export const TICKET_INTERACT_RADIUS = 3.8;

export const VEHICLE_SPAWN_POS: [number, number, number] = [5.8, 0, 91.5];
export const VEHICLE_SPAWN_YAW = -Math.PI * 0.2; // angled NE toward the scenic boulevard entrance
export const VEHICLE_INTERACT_RADIUS = 3.6;

export const SCANNER_POS: [number, number, number] = [2.1, 0, 12.6];
export const SECURITY_GUARD_POS: [number, number, number] = [-1.62, 0, 13.05];
export const SCANNER_INTERACT_RADIUS = 2.9;

export const GATE_Z = 10.65;
export const GATE_HALF_WIDTH = 2.5;

// Gate closed solid collider (blocks players from slipping past closed glass gates)
export const SECURITY_GATE_COLLIDER: ColliderBox = {
  minX: -GATE_HALF_WIDTH - 0.1,
  maxX: GATE_HALF_WIDTH + 0.1,
  minZ: GATE_Z - 0.25,
  maxZ: GATE_Z + 0.25,
  maxY: 3.4,
};

// Drop-off target point near the Museum Porte-Cochère
export const DROPOFF_ZONE_CENTER = { x: 0, z: 29.0 };
export const DROPOFF_ZONE_RADIUS = 13.5;

// Road width & curb constants
export const ROAD_WIDTH = 9.0;
export const SIDEWALK_WIDTH = 2.4;

// Scenic sweeping avenue spline from Parking Lot Exit -> Museum Porte-Cochère Drop-Off
const ROAD_CONTROL_POINTS: THREE.Vector3[] = [
  new THREE.Vector3(16.5, 0, 91.5),  // merge out of main parking lot east lane
  new THREE.Vector3(24.0, 0, 82.0),  // graceful east sweep out of lot
  new THREE.Vector3(26.5, 0, 68.0),  // long scenic straight past cypress grove
  new THREE.Vector3(19.0, 0, 52.0),  // gentle S-curve past sculpture garden
  new THREE.Vector3(5.0, 0, 41.0),   // sweeping approach revealing lit museum facade
  new THREE.Vector3(0.0, 0, 31.5),   // align straight on center axis
  new THREE.Vector3(0.0, 0, 29.0),   // Museum Porte-Cochère Drop-Off
  new THREE.Vector3(-8.5, 0, 29.2),  // west exit apron along drop-off loop
  new THREE.Vector3(-22.5, 0, 36.0), // optional scenic west return arc
  new THREE.Vector3(-26.5, 0, 54.0),
  new THREE.Vector3(-22.0, 0, 74.0),
  new THREE.Vector3(-16.0, 0, 88.5), // wait — keeps clear of Ticket Pavilion at [-4.2, 87.2]
];

// Primary drive spline (Parking exit -> Porte-Cochère Drop-Off -> West Exit Courtyard Loop)
export const AVENUE_CURVE = new THREE.CatmullRomCurve3(
  ROAD_CONTROL_POINTS.slice(0, 7),
  false,
  'catmullrom',
  0.42
);

// Continuous sample points of the primary scenic avenue (cached at module load)
export const AVENUE_SAMPLES = AVENUE_CURVE.getSpacedPoints(120);

// West return loop curving gracefully around the west garden back toward the parking entrance
export const RETURN_LOOP_CURVE = new THREE.CatmullRomCurve3(
  [
    new THREE.Vector3(0.0, 0, 29.0),
    new THREE.Vector3(-10.5, 0, 29.0),
    new THREE.Vector3(-22.5, 0, 34.5),
    new THREE.Vector3(-28.0, 0, 52.0),
    new THREE.Vector3(-26.5, 0, 71.0),
    new THREE.Vector3(-18.5, 0, 81.0),
    new THREE.Vector3(0.0, 0, 81.5),
    new THREE.Vector3(16.5, 0, 84.5),
  ],
  false,
  'catmullrom',
  0.45
);

// Parking stalls (bay coordinates along South Lot)
export interface ParkingStall {
  x: number;
  z: number;
  rotY: number;
  occupied?: boolean;
  carColor?: string;
}

export const PARKING_STALLS: ParkingStall[] = [
  // North row of parking lot facing south
  { x: -19.5, z: 98.5, rotY: 0 },
  { x: -15.5, z: 98.5, rotY: 0, occupied: true, carColor: '#2B313B' },
  { x: -11.5, z: 98.5, rotY: 0 },
  { x: -7.5, z: 98.5, rotY: 0 },
  { x: -3.5, z: 98.5, rotY: 0, occupied: true, carColor: '#4A433B' },
  { x: 0.5, z: 98.5, rotY: 0 },
  { x: 4.5, z: 98.5, rotY: 0 },
  { x: 8.5, z: 98.5, rotY: 0, occupied: true, carColor: '#1E2124' },
  { x: 12.5, z: 98.5, rotY: 0 },
  { x: 16.5, z: 98.5, rotY: 0 },
  { x: 20.5, z: 98.5, rotY: 0 },
];

export interface OutdoorBenchSpec {
  id: string;
  label: string;
  x: number;
  z: number;
  rotY: number; // 0 = faces -Z
}

function yawToward(fromX: number, fromZ: number, toX: number, toZ: number): number {
  return Math.atan2(-(toX - fromX), -(toZ - fromZ));
}

// Curated shaded teak & blackened-bronze benches facing focal water features, sculpture & arrival pavilion
export const OUTDOOR_BENCH_SPECS: OutdoorBenchSpec[] = [
  { id: 'garden-bench-a', label: 'Sculpture Garden Bench', x: 2.8, z: 61.5, rotY: yawToward(2.8, 61.5, -2.2, 56.5) },
  { id: 'garden-bench-b', label: 'West Pool Garden Bench', x: -9.5, z: 59.5, rotY: yawToward(-9.5, 59.5, -13.8, 56.8) },
  { id: 'garden-bench-c', label: 'Reflecting Pool East Bench', x: 2.5, z: 71.8, rotY: yawToward(2.5, 71.8, -4.2, 71.5) },
  { id: 'garden-bench-d', label: 'Reflecting Pool West Bench', x: -12.8, z: 72.8, rotY: yawToward(-12.8, 72.8, -4.2, 71.5) },
  { id: 'west-courtyard-bench', label: 'West Fountain Bench', x: -27.2, z: 14.0, rotY: yawToward(-27.2, 14.0, -29.0, 18.5) },
  { id: 'east-courtyard-bench', label: 'East Garden Trough Bench', x: 27.4, z: 14.5, rotY: yawToward(27.4, 14.5, 29.2, 18.5) },
  { id: 'ticket-garden-bench', label: 'Arrival Grove Bench', x: -12.5, z: 89.2, rotY: yawToward(-12.5, 89.2, -4.2, 87.2) },
];

// Sound & proximity anchors for outdoor fountains, pools & stone cascades
export const WATER_FEATURE_AUDIO_SOURCES: { x: number; z: number; maxRadius: number; weight: number }[] = [
  { x: 0.0, z: 18.6, maxRadius: 22.0, weight: 1.0 },    // Main Entrance Tiered Fountain
  { x: -14.3, z: 17.5, maxRadius: 12.0, weight: 0.35 }, // West Plaza Reflecting Pool
  { x: 14.3, z: 17.5, maxRadius: 12.0, weight: 0.35 },  // East Plaza Reflecting Pool
  { x: -29.0, z: 18.5, maxRadius: 15.0, weight: 0.78 }, // West Courtyard Basin Fountain
  { x: 29.2, z: 18.5, maxRadius: 11.0, weight: 0.38 },  // East Courtyard Reflection Trough
  { x: -13.8, z: 56.8, maxRadius: 15.0, weight: 0.72 }, // West Garden Circular Bubbling Pool
  { x: -9.0, z: 70.2, maxRadius: 18.0, weight: 0.92 },  // Stepped Stone Cascade & Rockery
  { x: -4.2, z: 71.5, maxRadius: 16.0, weight: 0.65 },  // South Garden Botanical Reflecting Pool
];

export function getWaterProximity(x: number, z: number): number {
  let maxProx = 0;
  for (let i = 0; i < WATER_FEATURE_AUDIO_SOURCES.length; i++) {
    const src = WATER_FEATURE_AUDIO_SOURCES[i];
    const d = Math.hypot(x - src.x, z - src.z);
    if (d < src.maxRadius) {
      const p = Math.pow(1 - d / src.maxRadius, 1.45) * src.weight;
      if (p > maxProx) maxProx = p;
    }
  }
  return Math.min(1, maxProx);
}

function benchColliderBox(b: OutdoorBenchSpec): ColliderBox {
  const c = Math.abs(Math.cos(b.rotY));
  const s = Math.abs(Math.sin(b.rotY));
  const halfX = 0.98 * c + 0.38 * s;
  const halfZ = 0.98 * s + 0.38 * c;
  return {
    minX: b.x - halfX,
    maxX: b.x + halfX,
    minZ: b.z - halfZ,
    maxZ: b.z + halfZ,
    maxY: 0.95,
  };
}

// Solid colliders for all water features, stone cascades, boulders, sculpture plinth & outdoor benches
export const GARDEN_COLLIDERS: ColliderBox[] = [
  // Main Entrance Architectural Fountain (octagonal stone basin at [0, 18.6], r = 2.05m)
  { minX: -2.1, maxX: 2.1, minZ: 16.5, maxZ: 20.7, maxY: 2.2 },
  // South Garden Botanical Reflecting Pool ([-4.2, 71.5], outer coping 7.6m x 4.6m)
  { minX: -8.0, maxX: -0.4, minZ: 69.2, maxZ: 73.8, maxY: 0.68 },
  // Stepped Granite Cascade & Rockery ([-10.5, 69.5] -> [-7.8, 71.2])
  { minX: -12.0, maxX: -7.8, minZ: 68.0, maxZ: 71.6, maxY: 1.55 },
  // West Garden Circular Pool ([-13.8, 56.8], outer r = 2.45m; two overlapping boxes approximate octagon with zero phantom corners)
  { minX: -16.22, maxX: -11.38, minZ: 55.25, maxZ: 58.35, maxY: 0.72 },
  { minX: -15.35, maxX: -12.25, minZ: 54.38, maxZ: 59.22, maxY: 0.72 },
  // West Courtyard Tiered Basin Fountain ([-29.0, 18.5], outer r = 1.65m)
  { minX: -30.7, maxX: -27.3, minZ: 16.8, maxZ: 20.2, maxY: 1.9 },
  // East Courtyard Stone Reflection Trough ([29.2, 18.5], 3.1m x 5.3m)
  { minX: 27.6, maxX: 30.8, minZ: 15.8, maxZ: 21.2, maxY: 0.75 },
  // Central Bronze Sculpture Plinth ([-2.2, 56.5])
  { minX: -5.45, maxX: 1.05, minZ: 53.25, maxZ: 59.75, maxY: 1.15 },
  // Decorative Natural Granite Boulder Clusters
  { minX: 3.7, maxX: 6.7, minZ: 68.0, maxZ: 71.0, maxY: 1.25 },
  { minX: -18.3, maxX: -15.3, minZ: 52.0, maxZ: 55.0, maxY: 1.15 },
  // Interactive Shaded Garden Benches
  ...OUTDOOR_BENCH_SPECS.map(benchColliderBox),
  ...PARK_SIGNS.map(p => ({ minX: p.x - 0.18, maxX: p.x + 0.18, minZ: p.z - 0.18, maxZ: p.z + 0.18, maxY: 1.65 })),
  ...PARK_BINS.map(p => ({ minX: p.x - 0.25, maxX: p.x + 0.25, minZ: p.z - 0.25, maxZ: p.z + 0.25, maxY: 0.95 })),
];

export const GARDEN_BENCH_SEAT_SPOTS: SeatSpot[] = OUTDOOR_BENCH_SPECS.flatMap(b => {
  const cosR = Math.cos(b.rotY), sinR = Math.sin(b.rotY);
  return [-0.46, 0.46].map((lx, si) => {
    const wx = b.x + lx * cosR + 0.12 * sinR;
    const wz = b.z - lx * sinR + 0.12 * cosR;
    let exit = new THREE.Vector3(wx - sinR * 1.7, 0, wz - cosR * 1.7);
    // Some benches face water. Choose a clear, slightly sideways standing spot.
    let bestCost = Infinity;
    for (const forward of [1.7, 1.4, 2, 2.3]) for (const side of [0, -0.45, 0.45, -0.9, 0.9, -1.35, 1.35]) {
      const candidate = new THREE.Vector3(wx - sinR * forward + cosR * side, 0, wz - cosR * forward - sinR * side);
      const resolved = candidate.clone();
      resolveCharacterCollisions(resolved, 0.38, GARDEN_COLLIDERS);
      const cost = Math.abs(forward - 1.7) + Math.abs(side) + candidate.distanceTo(resolved) * 100;
      if (cost < bestCost) { bestCost = cost; exit = candidate; }
    }
    return {
      id: `${b.id}-${si === 0 ? 'left' : 'right'}`,
      label: `${b.label} (${si === 0 ? 'Left' : 'Right'} Seat)`,
      kind: 'bench' as const, roomId: 'campus-garden',
      seatPos: [wx, 0.45, wz] as [number, number, number], facingYaw: b.rotY,
      standExitPos: [exit.x, 0, exit.z] as [number, number, number],
    };
  });
});

// Solid colliders for all outdoor buildings, security flanks, reflecting pools, planters, gardens & parked cars
export const CAMPUS_STATIC_COLLIDERS: ColliderBox[] = [
  // Ticket Counter Pavilion building shell (rear wall, flanks & counter)
  { minX: -7.5, maxX: -0.9, minZ: 84.9, maxZ: 87.45, maxY: 4.2 },
  // Security Desk inside entrance vestibule
  { minX: -4.2, maxX: -2.6, minZ: 12.1, maxZ: 13.3, maxY: 1.15 },
  // Digital Ticket Scanner pedestal
  { minX: 1.75, maxX: 2.45, minZ: 12.3, maxZ: 12.9, maxY: 1.45 },
  // Security Glass Flanking Balustrades (prevents bypassing the automatic gate!)
  { minX: -8.3, maxX: -2.5, minZ: GATE_Z - 0.25, maxZ: GATE_Z + 0.25, maxY: 2.9 },
  { minX: 2.5, maxX: 8.3, minZ: GATE_Z - 0.25, maxZ: GATE_Z + 0.25, maxY: 2.9 },
  // Flanking Reflecting Pools on Entrance Plaza (low stone coping barrier)
  { minX: -19.2, maxX: -9.5, minZ: 13.2, maxZ: 21.8, maxY: 0.7 },
  { minX: 9.5, maxX: 19.2, minZ: 13.2, maxZ: 21.8, maxY: 0.7 },
  // Garden water features, stone cascades, boulders, sculpture & benches
  ...GARDEN_COLLIDERS,
  ...WHEEL_COLLIDERS,
  // Static parked background cars
  ...PARKING_STALLS.filter((s) => s.occupied).map((s) => ({
    minX: s.x - 1.15,
    maxX: s.x + 1.15,
    minZ: s.z - 2.35,
    maxZ: s.z + 2.35,
    maxY: 1.5,
  })),
  // Luxury valet sedan parked outside museum entrance drop-off curb
  { minX: 8.95, maxX: 13.85, minZ: 25.65, maxZ: 27.95, maxY: 1.5 },
  // DJ booth, speaker stacks and the back of the stage screen.
  { minX: FESTIVAL_ORIGIN.x - 1.4, maxX: FESTIVAL_ORIGIN.x + 1.4, minZ: FESTIVAL_ORIGIN.z - 0.85, maxZ: FESTIVAL_ORIGIN.z + 0.25, maxY: 1.75 },
  { minX: FESTIVAL_STAGE.minX, maxX: FESTIVAL_STAGE.minX + 1.4, minZ: FESTIVAL_ORIGIN.z - 1.7, maxZ: FESTIVAL_ORIGIN.z - 0.3, maxY: 3.8 },
  { minX: FESTIVAL_STAGE.maxX - 1.4, maxX: FESTIVAL_STAGE.maxX, minZ: FESTIVAL_ORIGIN.z - 1.7, maxZ: FESTIVAL_ORIGIN.z - 0.3, maxY: 3.8 },
  { minX: FESTIVAL_ORIGIN.x - 4.8, maxX: FESTIVAL_ORIGIN.x + 4.8, minZ: FESTIVAL_STAGE.minZ, maxZ: FESTIVAL_ORIGIN.z - 2.85, maxY: 5.4 },
];

// Vehicle-specific extra colliders (museum building shells & plaza bollards so cars stay strictly outside)
export const VEHICLE_EXTRA_COLLIDERS: ColliderBox[] = [
  // Exterior museum wing & atrium shells (keeps vehicles outside while letting walkers use real WALL_SEGMENTS & doors)
  { minX: -24.5, maxX: -10.5, minZ: -8.6, maxZ: 8.6, maxY: 6.4 },
  { minX: 10.5, maxX: 24.5, minZ: -8.6, maxZ: 8.6, maxY: 6.4 },
  { minX: -10.6, maxX: 10.6, minZ: -28.6, maxZ: -13.6, maxY: 7.4 },
  { minX: -11.2, maxX: -8.0, minZ: 2.2, maxZ: 9.4, maxY: 7.8 },
  { minX: 8.0, maxX: 11.2, minZ: 2.2, maxZ: 9.4, maxY: 7.8 },
  { minX: -9.0, maxX: 9.0, minZ: -9.5, maxZ: 10.6, maxY: 7.8 },
  // Plaza bollard row separating pedestrian plaza from drop-off drive lane
  { minX: -18.5, maxX: 18.5, minZ: 22.8, maxZ: 24.1, maxY: 1.0 },
  // Ticket pavilion bollards
  { minX: -7.8, maxX: -0.6, minZ: 88.6, maxZ: 89.2, maxY: 1.0 },
];

// Outdoor Streetlights placed along the scenic avenue & parking lot
export const STREETLIGHT_PLACEMENTS: { x: number; z: number; rotY: number }[] = (() => {
  const list: { x: number; z: number; rotY: number }[] = [];
  const sampleCount = 9;
  for (let i = 1; i < sampleCount; i++) {
    const t = i / sampleCount;
    const p = AVENUE_CURVE.getPoint(t);
    const tan = AVENUE_CURVE.getTangent(t);
    const nx = -tan.z;
    const nz = tan.x;
    const side = i % 2 === 0 ? 1 : -1;
    const offset = ROAD_WIDTH * 0.5 + SIDEWALK_WIDTH * 0.72;
    list.push({
      x: p.x + nx * side * offset,
      z: p.z + nz * side * offset,
      rotY: Math.atan2(-nx * side, -nz * side),
    });
  }
  // Return loop lamps
  for (let i = 2; i <= 6; i += 2) {
    const t = i / 8;
    const p = RETURN_LOOP_CURVE.getPoint(t);
    const tan = RETURN_LOOP_CURVE.getTangent(t);
    const nx = -tan.z;
    const nz = tan.x;
    const offset = ROAD_WIDTH * 0.5 + 1.4;
    list.push({
      x: p.x - nx * offset,
      z: p.z - nz * offset,
      rotY: Math.atan2(nx, nz),
    });
  }
  // Parking lot lamps
  list.push(
    { x: -16.5, z: 93.2, rotY: 0 },
    { x: 0.5, z: 93.2, rotY: 0 },
    { x: 16.5, z: 93.2, rotY: 0 },
    { x: -16.5, z: 103.8, rotY: Math.PI },
    { x: 6.5, z: 103.8, rotY: Math.PI }
  );
  // Museum drop-off plaza accents
  list.push(
    { x: -11.5, z: 24.4, rotY: 0 },
    { x: 11.5, z: 24.4, rotY: 0 }
  );
  return list;
})();

/**
 * Helper: minimum distance from (x, z) to either the primary scenic road or return loop.
 * Used to keep trees, shrubs, and boulders cleanly off drivable surfaces & sightlines.
 */
export function distanceToRoad(x: number, z: number): number {
  let minD = Infinity;
  for (let i = 0; i < AVENUE_SAMPLES.length; i++) {
    const p = AVENUE_SAMPLES[i];
    const d = Math.hypot(x - p.x, z - p.z);
    if (d < minD) minD = d;
  }
  for (let i = 0; i <= 40; i++) {
    const p = RETURN_LOOP_CURVE.getPoint(i / 40);
    const d = Math.hypot(x - p.x, z - p.z);
    if (d < minD) minD = d;
  }
  return minD;
}

export function isPointInClearCampusZone(x: number, z: number): boolean {
  if (isWheelClearArea(x, z, 2)) return true;
  // Keep the stage plaza free of trees and planting.
  if (isFestivalGround(x, z, 3)) return true;
  // Keep museum footprint + exterior plaza clear
  if (x > -28 && x < 28 && z > -32 && z < 26) return true;
  // Keep drop-off porte-cochère clear
  if (x > -18 && x < 18 && z >= 24 && z <= 35.5) return true;
  // Keep ticket pavilion & main parking lot clear
  if (x > -27 && x < 28 && z >= 77 && z <= 107) return true;
  // Keep roads + generous sidewalk buffer clear
  if (distanceToRoad(x, z) < ROAD_WIDTH * 0.5 + SIDEWALK_WIDTH + 2.4) return true;
  return false;
}

/**
 * Deterministic seeded RNG so outdoor campus foliage stays visually consistent every load.
 */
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

export interface TreeInstanceData {
  x: number;
  z: number;
  scale: number;
  rotY: number;
  tint: number; // 0..1 brightness tint
}

export const SCULPTURE_RING_CENTER = { x: -2.2, z: 56.5 } as const;

// Preserve the view from the garden bench through the ring and into its backdrop.
export function isSculptureViewClearance(x: number, z: number): boolean {
  const ring = SCULPTURE_RING_CENTER;
  const bench = { x: 2.8, z: 61.5 };
  const dx = ring.x - bench.x, dz = ring.z - bench.z;
  const t = Math.max(0, Math.min(1.8, ((x - bench.x) * dx + (z - bench.z) * dz) / (dx * dx + dz * dz)));
  const sightDistance = Math.hypot(x - (bench.x + t * dx), z - (bench.z + t * dz));
  return Math.hypot(x - ring.x, z - ring.z) < 5.5 || sightDistance < 3.8;
}

export const BROADLEAF_TREES: TreeInstanceData[] = (() => {
  const rng = mulberry32(20261227);
  const out: TreeInstanceData[] = [];
  // Curated park groves & outer horizon forest belt
  for (let attempt = 0; attempt < 900 && out.length < 110; attempt++) {
    const x = (rng() - 0.5) * 150;
    const z = -55 + rng() * 185;
    if (isPointInClearCampusZone(x, z)) continue;
    // Keep nice breathing room between trees
    let tooClose = false;
    for (let i = 0; i < out.length; i++) {
      if (Math.hypot(x - out[i].x, z - out[i].z) < 5.8) {
        tooClose = true;
        break;
      }
    }
    if (tooClose) continue;
    out.push({
      x,
      z,
      scale: 0.78 + rng() * 0.52,
      rotY: rng() * Math.PI * 2,
      tint: rng(),
    });
  }
  return out.filter(tree => !isSculptureViewClearance(tree.x, tree.z) && !isWheelClearArea(tree.x, tree.z, 3.5) && !isNearParkPath(tree.x, tree.z, 3.5));
})();

export const CYPRESS_TREES: TreeInstanceData[] = (() => {
  const rng = mulberry32(99117);
  const out: TreeInstanceData[] = [];
  // Elegant Italian cypress colonnades flanking the entrance plaza & central sculpture garden
  const flanks: [number, number][] = [
    [-21.2, 14.2], [-21.2, 17.5], [-21.2, 20.8],
    [21.2, 14.2], [21.2, 17.5], [21.2, 20.8],
    [-12.5, 48.0], [-9.2, 52.0], [-5.2, 55.5], [-1.0, 57.5], [3.5, 57.2],
    [-14.5, 62.5], [-10.0, 64.5], [-4.5, 66.0], [1.2, 65.8], [6.8, 63.8],
    [-12.5, 84.8], [-15.8, 84.8],
  ];
  for (const [x, z] of flanks) {
    out.push({ x, z, scale: 0.85 + rng() * 0.34, rotY: rng() * Math.PI * 2, tint: rng() });
  }
  // Outer perimeter rhythmic cypress accents
  for (let i = -52; i <= 52; i += 10.5) {
    out.push({ x: i, z: 111.5, scale: 0.92 + rng() * 0.3, rotY: rng() * Math.PI * 2, tint: rng() });
    if (Math.abs(i) > 26) {
      out.push({ x: i, z: -36, scale: 0.92 + rng() * 0.32, rotY: rng() * Math.PI * 2, tint: rng() });
    }
  }
  return out.filter(tree => !isSculptureViewClearance(tree.x, tree.z) && !isWheelClearArea(tree.x, tree.z, 3.5) && !isNearParkPath(tree.x, tree.z, 3.5));
})();

export const SHRUB_INSTANCES: TreeInstanceData[] = (() => {
  const rng = mulberry32(44209);
  const out: TreeInstanceData[] = [];
  // Sculpted low boxwood hedges lining reflecting pools & sculpture island
  for (let x = -18.8; x <= -9.8; x += 1.55) {
    out.push({ x, z: 12.6, scale: 0.85 + rng() * 0.2, rotY: rng() * Math.PI, tint: rng() });
  }
  for (let x = 9.8; x <= 18.8; x += 1.55) {
    out.push({ x, z: 12.6, scale: 0.85 + rng() * 0.2, rotY: rng() * Math.PI, tint: rng() });
  }
  // Garden beds in central oval median between scenic lanes (keep clear of sculpture, pools & benches)
  for (let i = 0; i < 42; i++) {
    const a = rng() * Math.PI * 2;
    const r = Math.sqrt(rng()) * 11.5;
    const x = -1.8 + Math.cos(a) * r;
    const z = 58.0 + Math.sin(a) * r * 1.15;
    if (distanceToRoad(x, z) < ROAD_WIDTH * 0.5 + 3.0) continue;
    if (isNearParkPath(x, z, 0.8)) continue;
    if (Math.hypot(x - (-2.2), z - 56.5) < 4.2) continue;
    if (Math.hypot(x - (-13.8), z - 56.8) < 3.4) continue;
    if (x > -8.8 && x < 0.4 && z > 68.4 && z < 74.6) continue;
    let nearBench = false;
    for (const b of OUTDOOR_BENCH_SPECS) {
      if (Math.hypot(x - b.x, z - b.z) < 2.2) {
        nearBench = true;
        break;
      }
    }
    if (nearBench) continue;
    out.push({ x, z, scale: 0.65 + rng() * 0.6, rotY: rng() * Math.PI * 2, tint: rng() });
  }
  // Ticket pavilion planter border
  for (let x = -8.4; x <= -0.1; x += 1.35) {
    out.push({ x, z: 83.6, scale: 0.72 + rng() * 0.24, rotY: rng() * Math.PI, tint: rng() });
  }
  return out;
})();

// Architectural pedestrian bollard lights along plaza and ticket walkway
export const BOLLARD_PLACEMENTS: [number, number][] = [
  [-6.8, 23.4], [-4.2, 23.4], [4.2, 23.4], [6.8, 23.4],
  [-12.5, 23.4], [-15.5, 23.4], [12.5, 23.4], [15.5, 23.4],
  [-3.8, 15.2], [3.8, 15.2], [-3.8, 19.2], [3.8, 19.2],
  [-8.0, 88.8], [-5.5, 88.8], [-2.5, 88.8], [0.2, 88.8],
  [2.4, 88.8],
];

/**
 * Returns the readable campus zone label & short subtitle for the top-left HUD plaque.
 */
export function getCampusZoneLabel(x: number, z: number): { code: string; title: string } | null {
  if (isWheelClearArea(x, z, 1)) return { code: 'Park Attraction', title: 'Observation Wheel' };
  if (z <= 9.2 && x >= -24.5 && x <= 24.5 && z >= -28.5) {
    return null; // Inside existing museum — let ROOM_ZONES handle it
  }
  if (z > 9.2 && z <= 14.5 && Math.abs(x) <= 8.5) {
    return { code: 'Checkpoint', title: 'Security Gate' };
  }
  if (z > 14.5 && z <= 25.0 && Math.abs(x) <= 23.0) {
    return { code: 'Exterior', title: 'Entrance Plaza' };
  }
  if (z > 25.0 && z <= 35.5 && Math.abs(x) <= 18.0) {
    return { code: 'Drop-Off', title: 'Porte-Cochère' };
  }
  if (z >= 77 && z <= 108 && Math.abs(x) <= 32) {
    if (x < -1.0 && z < 92) {
      return { code: 'Arrival', title: 'Ticket Pavilion' };
    }
    return { code: 'Campus South', title: 'Parking Plaza' };
  }
  return { code: 'Campus Drive', title: 'Grand Avenue' };
}

/**
 * Checks whether a 2D point (x, z) is inside the existing museum interior footprint.
 */
export function isInsideMuseumBuilding(x: number, z: number): boolean {
  return z < GATE_Z - 0.8 && x >= -24.2 && x <= 24.2 && z >= -28.2;
}

// --- Ultra-Realistic Road Infrastructure Hardware ---

export interface RoadPlacement {
  x: number;
  z: number;
  rotY: number; // aligns local -Z with road forward direction
  tx: number;
  tz: number;
  nx: number;
  nz: number;
}

function sampleCurvePlacement(curve: THREE.CatmullRomCurve3, u: number): RoadPlacement {
  const p = curve.getPointAt(u);
  const tan = curve.getTangentAt(u).normalize();
  return {
    x: p.x,
    z: p.z,
    rotY: Math.atan2(-tan.x, -tan.z),
    tx: tan.x,
    tz: tan.z,
    nx: -tan.z,
    nz: tan.x,
  };
}

export interface SpeedBreakerDef extends RoadPlacement {
  id: string;
  width: number;  // across road (m)
  length: number; // along road travel (m)
  height: number; // raised height (m)
}

export const SPEED_BREAKERS: SpeedBreakerDef[] = [0.22, 0.54, 0.82].map((u, idx) => ({
  id: `bump-${idx}`,
  ...sampleCurvePlacement(AVENUE_CURVE, u),
  width: ROAD_WIDTH - 0.8,
  length: 0.92,
  height: 0.088,
}));

/**
 * Returns the exact vertical bump surface lift (meters) underneath a tire at world (x, z).
 * Used by CampusVehicle for real front/rear axle suspension bounce over speed breakers.
 */
export function getRoadBumpHeight(x: number, z: number): number {
  let maxH = 0;
  for (let i = 0; i < SPEED_BREAKERS.length; i++) {
    const b = SPEED_BREAKERS[i];
    const dx = x - b.x;
    const dz = z - b.z;
    const along = dx * b.tx + dz * b.tz;
    const across = dx * b.nx + dz * b.nz;
    if (Math.abs(across) > b.width * 0.52) continue;
    const halfLen = b.length * 0.5;
    if (Math.abs(along) >= halfLen) continue;
    const t = along / halfLen; // -1..1
    const h = b.height * Math.cos(t * Math.PI * 0.5);
    if (h > maxH) maxH = h;
  }
  return maxH;
}

export interface CrosswalkDef extends RoadPlacement {
  width: number;
  depth: number;
  stripeCount: number;
}

export const CROSSWALKS: CrosswalkDef[] = [
  // Garden to observation wheel crossing on the return road.
  { x: -27.8, z: 65, rotY: 0, tx: 0, tz: 1, nx: 1, nz: 0, width: ROAD_WIDTH - 0.5, depth: 2.8, stripeCount: 9 },
  // Pedestrian crossing near south parking exit onto Grand Avenue
  { ...sampleCurvePlacement(AVENUE_CURVE, 0.07), width: ROAD_WIDTH - 0.7, depth: 2.8, stripeCount: 9 },
  // Pedestrian crossing near mid-avenue sculpture garden viewing axis
  { ...sampleCurvePlacement(AVENUE_CURVE, 0.62), width: ROAD_WIDTH - 0.7, depth: 2.8, stripeCount: 9 },
  // Drop-off porte-cochère entry crosswalk guiding visitors straight to the Security Gate
  { x: 0, z: 25.4, rotY: 0, tx: 1, tz: 0, nx: 0, nz: 1, width: 6.4, depth: 2.6, stripeCount: 7 },
];

export interface DrainGrateDef {
  x: number;
  z: number;
  rotY: number;
}

export const DRAIN_GRATES: DrainGrateDef[] = (() => {
  const out: DrainGrateDef[] = [];
  const offset = ROAD_WIDTH * 0.5 - 0.48;
  for (let i = 1; i <= 10; i++) {
    const u = i / 11;
    const pl = sampleCurvePlacement(AVENUE_CURVE, u);
    const side = i % 2 === 0 ? 1 : -1;
    out.push({
      x: pl.x + pl.nx * side * offset,
      z: pl.z + pl.nz * side * offset,
      rotY: pl.rotY,
    });
  }
  // Porte-cochère gutter drains
  out.push(
    { x: -11.5, z: 25.0, rotY: Math.PI / 2 },
    { x: 11.5, z: 25.0, rotY: Math.PI / 2 },
    { x: -11.5, z: 32.8, rotY: Math.PI / 2 },
    { x: 11.5, z: 32.8, rotY: Math.PI / 2 }
  );
  return out;
})();

export interface RoadPatchDef {
  x: number;
  z: number;
  rotY: number;
  w: number;
  l: number;
  tone: string;
  isPothole?: boolean;
}

export const ROAD_PATCHES: RoadPatchDef[] = (() => {
  const out: RoadPatchDef[] = [];
  const specs: { u: number; side: number; w: number; l: number; tone: string; pothole?: boolean }[] = [
    { u: 0.16, side: -2.1, w: 1.6, l: 2.4, tone: '#1D1E21' },
    { u: 0.34, side: 1.9, w: 1.35, l: 1.85, tone: '#222326' },
    { u: 0.46, side: -2.6, w: 0.72, l: 0.85, tone: '#141517', pothole: true },
    { u: 0.67, side: 2.3, w: 1.75, l: 2.1, tone: '#1C1D20' },
    { u: 0.76, side: -1.8, w: 0.62, l: 0.72, tone: '#131416', pothole: true },
    { u: 0.90, side: 2.0, w: 1.4, l: 1.65, tone: '#202124' },
  ];
  for (const sp of specs) {
    const pl = sampleCurvePlacement(AVENUE_CURVE, sp.u);
    out.push({
      x: pl.x + pl.nx * sp.side,
      z: pl.z + pl.nz * sp.side,
      rotY: pl.rotY + (sp.pothole ? 0.4 : 0.04),
      w: sp.w,
      l: sp.l,
      tone: sp.tone,
      isPothole: sp.pothole,
    });
  }
  return out;
})();

// Reflective cat's-eye road studs lining the sweeping avenue centerline
export const ROAD_STUDS: { x: number; z: number; rotY: number }[] = (() => {
  const out: { x: number; z: number; rotY: number }[] = [];
  for (let i = 1; i < 24; i++) {
    const pl = sampleCurvePlacement(AVENUE_CURVE, i / 24);
    out.push({ x: pl.x, z: pl.z, rotY: pl.rotY });
  }
  return out;
})();

export interface TrafficSignDef {
  x: number;
  z: number;
  rotY: number;
  kind: 'speed_25' | 'bump' | 'ped_xing';
}

export const TRAFFIC_SIGNS: TrafficSignDef[] = [
  (() => {
    const p = sampleCurvePlacement(AVENUE_CURVE, 0.14);
    return { x: p.x + p.nx * 5.7, z: p.z + p.nz * 5.7, rotY: p.rotY + Math.PI, kind: 'speed_25' as const };
  })(),
  (() => {
    const p = sampleCurvePlacement(AVENUE_CURVE, 0.19);
    return { x: p.x + p.nx * 5.8, z: p.z + p.nz * 5.8, rotY: p.rotY + Math.PI, kind: 'bump' as const };
  })(),
  (() => {
    const p = sampleCurvePlacement(AVENUE_CURVE, 0.50);
    return { x: p.x + p.nx * 5.8, z: p.z + p.nz * 5.8, rotY: p.rotY + Math.PI, kind: 'bump' as const };
  })(),
  (() => {
    const p = sampleCurvePlacement(AVENUE_CURVE, 0.59);
    return { x: p.x - p.nx * 5.8, z: p.z - p.nz * 5.8, rotY: p.rotY + Math.PI, kind: 'ped_xing' as const };
  })(),
  (() => {
    const p = sampleCurvePlacement(AVENUE_CURVE, 0.78);
    return { x: p.x + p.nx * 5.8, z: p.z + p.nz * 5.8, rotY: p.rotY + Math.PI, kind: 'bump' as const };
  })(),
];

// ============================================================================
// WILDLIFE NAVIGATION ZONES: PONDS, BENCH PERCHES & CLEAR GROUND SPOTS
// ============================================================================

export interface PondObstacleCircle {
  x: number;
  z: number;
  r: number;
}

export interface PondSwimZone {
  id: string;
  label: string;
  shape: 'rect' | 'circle';
  centerX: number;
  centerZ: number;
  // Interior swimmable half-extents for rect, or radii for circle
  halfW: number;
  halfD: number;
  minRadius: number;
  maxRadius: number;
  floorY: number;
  waterY: number;
  fishCount: number;
  jumpAllowed: boolean;
  maxJumpHeight: number;
  obstacles: PondObstacleCircle[];
}

export const POND_SWIM_ZONES: PondSwimZone[] = [
  {
    id: 'south-botanical-pool',
    label: 'South Botanical Reflecting Pool',
    shape: 'rect',
    centerX: -4.2,
    centerZ: 71.5,
    // outerW 7.6 - 2*0.38 = 6.84 -> halfW 3.42 minus safety margin
    halfW: 3.16,
    // outerD 4.6 - 2*0.38 = 3.84 -> halfD 1.92 minus safety margin
    halfD: 1.66,
    minRadius: 0,
    maxRadius: 3.4,
    floorY: 0.09,
    waterY: 0.36,
    fishCount: 7,
    jumpAllowed: true,
    maxJumpHeight: 0.62,
    obstacles: [
      { x: -6.3, z: 71.0, r: 0.68 },
      { x: -2.2, z: 72.4, r: 0.68 },
      { x: -4.1, z: 70.2, r: 0.45 },
    ],
  },
  {
    id: 'west-garden-pool',
    label: 'West Garden Circular Pool',
    shape: 'circle',
    centerX: -13.8,
    centerZ: 56.8,
    halfW: 1.9,
    halfD: 1.9,
    minRadius: 0.56,
    maxRadius: 1.84,
    floorY: 0.11,
    waterY: 0.37,
    fishCount: 4,
    jumpAllowed: true,
    maxJumpHeight: 0.52,
    obstacles: [
      { x: -15.0, z: 57.3, r: 0.48 },
      { x: -12.6, z: 56.1, r: 0.44 },
    ],
  },
  {
    id: 'west-plaza-pool',
    label: 'West Entrance Reflecting Pool',
    shape: 'rect',
    centerX: -14.3,
    centerZ: 17.5,
    // outerW 9.7 - 2*0.42 = 8.86 -> halfW 4.43
    halfW: 4.12,
    // outerD 8.6 - 2*0.42 = 7.76 -> halfD 3.88
    halfD: 3.58,
    minRadius: 0,
    maxRadius: 4.5,
    floorY: 0.09,
    waterY: 0.34,
    fishCount: 4,
    jumpAllowed: true,
    maxJumpHeight: 0.56,
    obstacles: [],
  },
  {
    id: 'east-plaza-pool',
    label: 'East Entrance Reflecting Pool',
    shape: 'rect',
    centerX: 14.3,
    centerZ: 17.5,
    halfW: 4.12,
    halfD: 3.58,
    minRadius: 0,
    maxRadius: 4.5,
    floorY: 0.09,
    waterY: 0.34,
    fishCount: 4,
    jumpAllowed: true,
    maxJumpHeight: 0.56,
    obstacles: [],
  },
  {
    id: 'east-courtyard-trough',
    label: 'East Courtyard Reflection Trough',
    shape: 'rect',
    centerX: 29.2,
    centerZ: 18.5,
    // innerW 2.46 (east scupper wall overhangs inside) -> keep koi gracefully clear of scuppers
    halfW: 0.72,
    halfD: 2.02,
    minRadius: 0,
    maxRadius: 2.2,
    floorY: 0.09,
    waterY: 0.34,
    fishCount: 2,
    jumpAllowed: false,
    maxJumpHeight: 0,
    obstacles: [],
  },
];

export interface BirdPerchPoint {
  x: number;
  y: number;
  z: number;
  yaw: number;
  kind: 'tree' | 'bench' | 'sculpture';
}

export const BENCH_PERCH_ANCHORS: BirdPerchPoint[] = [
  // Backrest top edge & armrests of GardenTeakBench (backrest at local z=+0.28, y=0.89; armrests at x=±0.9, y=0.565)
  ...OUTDOOR_BENCH_SPECS.flatMap((b) => {
    const cosR = Math.cos(b.rotY);
    const sinR = Math.sin(b.rotY);
    const toWorld = (lx: number, ly: number, lz: number, yawOffset = 0): BirdPerchPoint => ({
      x: b.x + lx * cosR + lz * sinR,
      y: ly,
      z: b.z - lx * sinR + lz * cosR,
      yaw: b.rotY + yawOffset,
      kind: 'bench',
    });
    return [
      toWorld(-0.55, 0.895, 0.28, 0.2),
      toWorld(0.9, 0.565, 0.04, -0.35),
    ];
  }),
  // Bronze sculpture plinth rim [-2.2, 56.5], radius ~3.1m, top y = 0.90m
  { x: -2.2 + 2.85, y: 0.905, z: 56.5 + 0.8, yaw: 1.9, kind: 'sculpture' },
  { x: -2.2 - 2.65, y: 0.905, z: 56.5 - 1.35, yaw: -0.7, kind: 'sculpture' },
];

export const BIRD_GROUND_SPOTS: { x: number; z: number }[] = (() => {
  const rng = mulberry32(88317);
  const out: { x: number; z: number }[] = [];
  for (let i = 0; i < 400 && out.length < 28; i++) {
    const x = (rng() - 0.5) * 44;
    const z = 13 + rng() * 78;
    if (isInsideMuseumBuilding(x, z)) continue;
    // Stay off main driving road + buffers
    if (distanceToRoad(x, z) < ROAD_WIDTH * 0.5 + SIDEWALK_WIDTH + 1.1) continue;
    // Keep off Porte-Cochere and Parking Lot asphalt
    if (Math.abs(x) < 16.5 && z >= 24.5 && z <= 34.5) continue;
    if (Math.abs(x) < 27.5 && z >= 79 && z <= 107) continue;
    // Keep out of Security Desk/Gate & Ticket Counter Pavilion
    if (Math.abs(x) < 8.5 && z < 15.2) continue;
    if (x > -8.5 && x < 0.2 && z > 82.8 && z < 89.8) continue;
    // Keep cleanly out of every pond & fountain basin
    if (Math.hypot(x, z - 18.6) < 2.8) continue;
    if (x > -19.8 && x < -9.0 && z > 12.8 && z < 22.2) continue;
    if (x > 9.0 && x < 19.8 && z > 12.8 && z < 22.2) continue;
    if (x > -8.6 && x < 0.4 && z > 68.4 && z < 74.6) continue;
    if (Math.hypot(x - (-13.8), z - 56.8) < 3.1) continue;
    if (Math.hypot(x - (-2.2), z - 56.5) < 4.1) continue;
    if (Math.hypot(x - (-29.0), z - 18.5) < 2.3) continue;
    if (x > 26.8 && x < 31.6 && z > 15.0 && z < 22.0) continue;
    // Keep clear of benches
    let nearBench = false;
    for (const b of OUTDOOR_BENCH_SPECS) {
      if (Math.hypot(x - b.x, z - b.z) < 1.8) {
        nearBench = true;
        break;
      }
    }
    if (nearBench) continue;
    out.push({ x, z });
  }
  return out;
})();


