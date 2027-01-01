import * as THREE from 'three';
import { FESTIVAL_DJ_LOVESEAT, FESTIVAL_STAGE, FESTIVAL_DANCE_FLOOR } from '../types/festivalLayout';
export { FESTIVAL_STAGE, FESTIVAL_DANCE_FLOOR } from '../types/festivalLayout';

export interface WallSegment {
  id: string;
  x: number;
  z: number;
  w: number;
  d: number;
  h: number;
  baseY?: number;
  isTrim?: boolean;
}

export interface RoomZone {
  id: string;
  code: string;
  title: string;
  subtitle: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  ceilingH: number;
  floorType: 'marble' | 'limestone';
  spawnPos: [number, number, number];
  spawnYaw: number;
}

export interface ExhibitSlot {
  id: string;
  roomId: string;
  position: [number, number, number];
  rotationY: number;
  maxWidth: number;
  maxHeight: number;
}

export interface ColliderBox {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  maxY: number; // height of obstacle top (for jumping on dais etc.)
}

export interface ChairPlacement {
  id: string;
  label: string;
  roomId: string;
  x: number;
  z: number;
  rotY: number; // 0 = chair faces -Z
  seatHeight: number;
}

export interface SeatSpot {
  id: string;
  label: string;
  kind: 'bench' | 'chair';
  roomId: string;
  seatPos: [number, number, number];      // world (x, cushionTopY, z)
  facingYaw: number;                      // character yaw when seated (0 = facing -Z)
  standExitPos: [number, number, number]; // safe floor exit position in front of seat
}

const T = 0.45; // architectural wall thickness

/**
 * Connected continuous luxury museum rooms (single walkable world)
 * with elevated contemporary gallery ceiling proportions:
 * - Atrium (Grand Entrance & Reception): x[-8, 8], z[-9, 9], ceiling 7.8m
 * - Wing I (West - Light & Form):        x[-24, -11], z[-8, 8], ceiling 6.0m
 * - Wing II (North - Quiet Horizons):    x[-10, 10], z[-28, -14], ceiling 7.0m
 * - Wing III (East - Street & Memory):   x[11, 24], z[-8, 8], ceiling 6.0m
 */
export const ROOM_ZONES: RoomZone[] = [
  {
    id: 'atrium',
    code: 'Entrance',
    title: 'Grand Atrium',
    subtitle: 'Reception, skylight pavilion & orientation hall',
    minX: -8,
    maxX: 8,
    minZ: -9,
    maxZ: 9,
    ceilingH: 7.8,
    floorType: 'marble',
    spawnPos: [0, 0, 6.2],
    spawnYaw: 0, // facing -Z toward North hall
  },
  {
    id: 'room-light-form',
    code: 'Wing I',
    title: 'Light & Form',
    subtitle: 'Architecture, stillness, and sculpted shadow',
    minX: -24,
    maxX: -11,
    minZ: -8,
    maxZ: 8,
    ceilingH: 6.0,
    floorType: 'limestone',
    spawnPos: [-13.5, 0, 0],
    spawnYaw: Math.PI / 2,
  },
  {
    id: 'room-horizons',
    code: 'Wing II',
    title: 'Quiet Horizons',
    subtitle: 'Coastal mist and elevated twilight',
    minX: -10,
    maxX: 10,
    minZ: -28,
    maxZ: -14,
    ceilingH: 7.0,
    floorType: 'marble',
    spawnPos: [0, 0, -16.2],
    spawnYaw: 0,
  },
  {
    id: 'room-street-memory',
    code: 'Wing III',
    title: 'Street & Memory',
    subtitle: 'Silver gelatin narratives after dusk',
    minX: 11,
    maxX: 24,
    minZ: -8,
    maxZ: 8,
    ceilingH: 6.0,
    floorType: 'limestone',
    spawnPos: [13.5, 0, 0],
    spawnYaw: -Math.PI / 2,
  },
];

// Corridors connecting Atrium to Wings I, II, III with tall framed sightlines
export const CORRIDOR_ZONES: { minX: number; maxX: number; minZ: number; maxZ: number; ceilingH: number }[] = [
  // West Corridor (Atrium <-> Wing I)
  { minX: -11, maxX: -8, minZ: -2.4, maxZ: 2.4, ceilingH: 4.6 },
  // East Corridor (Atrium <-> Wing III)
  { minX: 8, maxX: 11, minZ: -2.4, maxZ: 2.4, ceilingH: 4.6 },
  // North Corridor (Atrium <-> Wing II)
  { minX: -2.6, maxX: 2.6, minZ: -14, maxZ: -9, ceilingH: 5.0 },
];

// Elevated architectural marble dais inside North Wing (Wing II) with walkable ramp
export const NORTH_DAIS = {
  minX: -6.2,
  maxX: 6.2,
  minZ: -27.8,
  maxZ: -21.6,
  height: 0.56,
  ramp: {
    minX: -2.4,
    maxX: 2.4,
    startZ: -18.8, // floor y = 0
    endZ: -21.6,   // dais top y = 0.56
  },
};

function wallBox(
  id: string,
  x1: number,
  z1: number,
  x2: number,
  z2: number,
  h: number,
  thickness = T,
  baseY = 0
): WallSegment {
  const isHorizontal = Math.abs(x2 - x1) >= Math.abs(z2 - z1);
  return {
    id,
    x: (x1 + x2) / 2,
    z: (z1 + z2) / 2,
    w: isHorizontal ? Math.abs(x2 - x1) : thickness,
    d: isHorizontal ? thickness : Math.abs(z2 - z1),
    h,
    baseY,
  };
}

/**
 * Single source of truth for EVERY solid wall & archway lintel in the museum.
 * Collision detection reads directly from this exact array.
 */
export const WALL_SEGMENTS: WallSegment[] = [
  // --- ATRIUM (x[-8,8], z[-9,9], h=7.8) ---
  // South grand entrance portal opening x[-2.5, 2.5], h=4.8 connecting seamlessly to outdoor campus
  wallBox('atr-s-left', -8.22, 9, -2.5, 9, 7.8),
  wallBox('atr-s-right', 2.5, 9, 8.22, 9, 7.8),
  wallBox('atr-s-lintel', -2.5, 9, 2.5, 9, 3.0, T, 4.8),
  // North wall with tall doorway opening x[-2.6, 2.6], h=5.0
  wallBox('atr-n-left', -8.22, -9, -2.6, -9, 7.8),
  wallBox('atr-n-right', 2.6, -9, 8.22, -9, 7.8),
  wallBox('atr-n-lintel', -2.6, -9, 2.6, -9, 2.8, T, 5.0),
  // West wall with tall doorway opening z[-2.4, 2.4], h=4.6
  wallBox('atr-w-north', -8, -9.22, -8, -2.4, 7.8),
  wallBox('atr-w-south', -8, 2.4, -8, 9.22, 7.8),
  wallBox('atr-w-lintel', -8, -2.4, -8, 2.4, 3.2, T, 4.6),
  // East wall with tall doorway opening z[-2.4, 2.4], h=4.6
  wallBox('atr-e-north', 8, -9.22, 8, -2.4, 7.8),
  wallBox('atr-e-south', 8, 2.4, 8, 9.22, 7.8),
  wallBox('atr-e-lintel', 8, -2.4, 8, 2.4, 3.2, T, 4.6),

  // --- WEST CORRIDOR (x[-11,-8], z[-2.4,2.4], h=4.6) ---
  wallBox('cor-w-n', -11, -2.4, -8, -2.4, 4.6),
  wallBox('cor-w-s', -11, 2.4, -8, 2.4, 4.6),

  // --- EAST CORRIDOR (x[8,11], z[-2.4,2.4], h=4.6) ---
  wallBox('cor-e-n', 8, -2.4, 11, -2.4, 4.6),
  wallBox('cor-e-s', 8, 2.4, 11, 2.4, 4.6),

  // --- NORTH CORRIDOR (x[-2.6,2.6], z[-14,-9], h=5.0) ---
  wallBox('cor-n-w', -2.6, -14, -2.6, -9, 5.0),
  wallBox('cor-n-e', 2.6, -14, 2.6, -9, 5.0),

  // --- WING I: WEST (x[-24,-11], z[-8,8], h=6.0) ---
  wallBox('w1-west', -24, -8.22, -24, 8.22, 6.0),
  wallBox('w1-north', -24.22, -8, -10.78, -8, 6.0),
  wallBox('w1-south', -24.22, 8, -10.78, 8, 6.0),
  wallBox('w1-e-north', -11, -8.22, -11, -2.4, 6.0),
  wallBox('w1-e-south', -11, 2.4, -11, 8.22, 6.0),
  wallBox('w1-e-lintel', -11, -2.4, -11, 2.4, 1.4, T, 4.6),

  // --- WING II: NORTH (x[-10,10], z[-28,-14], h=7.0) ---
  wallBox('w2-north', -10.22, -28, 10.22, -28, 7.0),
  wallBox('w2-west', -10, -28.22, -10, -13.78, 7.0),
  wallBox('w2-east', 10, -28.22, 10, -13.78, 7.0),
  wallBox('w2-s-left', -10.22, -14, -2.6, -14, 7.0),
  wallBox('w2-s-right', 2.6, -14, 10.22, -14, 7.0),
  wallBox('w2-s-lintel', -2.6, -14, 2.6, -14, 2.0, T, 5.0),

  // --- WING III: EAST (x[11,24], z[-8,8], h=6.0) ---
  wallBox('w3-east', 24, -8.22, 24, 8.22, 6.0),
  wallBox('w3-north', 10.78, -8, 24.22, -8, 6.0),
  wallBox('w3-south', 10.78, 8, 24.22, 8, 6.0),
  wallBox('w3-w-north', 11, -8.22, 11, -2.4, 6.0),
  wallBox('w3-w-south', 11, 2.4, 11, 8.22, 6.0),
  wallBox('w3-w-lintel', 11, -2.4, 11, 2.4, 1.4, T, 4.6),
];

// Furniture solid colliders (reception desk, columns, benches, chairs, sculpture pedestals)
export const FURNITURE_COLLIDERS: ColliderBox[] = [
  // Atrium reception desk
  { minX: -2.2, maxX: 2.2, minZ: 1.9, maxZ: 3.1, maxY: 1.1 },
  // Curator's reception chair (behind reception desk)
  { minX: -0.4, maxX: 0.4, minZ: 3.55, maxZ: 4.35, maxY: 0.88 },
  // Atrium gallery lounge chairs (west & east flanks)
  { minX: -5.0, maxX: -4.1, minZ: 3.7, maxZ: 4.6, maxY: 0.86 },
  { minX: 4.1, maxX: 5.0, minZ: 3.7, maxZ: 4.6, maxY: 0.86 },
  // Atrium minimalist columns (4)
  { minX: -6.32, maxX: -5.48, minZ: -6.32, maxZ: -5.48, maxY: 7.8 },
  { minX: 5.48, maxX: 6.32, minZ: -6.32, maxZ: -5.48, maxY: 7.8 },
  { minX: -6.32, maxX: -5.48, minZ: 5.48, maxZ: 6.32, maxY: 7.8 },
  { minX: 5.48, maxX: 6.32, minZ: 5.48, maxZ: 6.32, maxY: 7.8 },
  // Wing I viewing bench
  { minX: -17.92, maxX: -17.08, minZ: -1.25, maxZ: 1.25, maxY: 0.48 },
  // Wing II viewing benches (flanking ramp entrance)
  { minX: -6.65, maxX: -4.15, minZ: -18.07, maxZ: -17.23, maxY: 0.48 },
  { minX: 4.15, maxX: 6.65, minZ: -18.07, maxZ: -17.23, maxY: 0.48 },
  // Wing III viewing bench
  { minX: 17.08, maxX: 17.92, minZ: -1.25, maxZ: 1.25, maxY: 0.48 },
  // Sculpture pedestals in atrium corners
  { minX: -5.5, maxX: -4.3, minZ: -3.2, maxZ: -2.0, maxY: 1.15 },
  { minX: 4.3, maxX: 5.5, minZ: -3.2, maxZ: -2.0, maxY: 1.15 },
];

export const BENCH_PLACEMENTS: { x: number; z: number; rotY: number; roomId: string; label: string }[] = [
  { x: -17.5, z: 0, rotY: 0, roomId: 'room-light-form', label: 'Gallery Bench' },
  { x: -5.4, z: -17.65, rotY: Math.PI / 2, roomId: 'room-horizons', label: 'Gallery Bench' },
  { x: 5.4, z: -17.65, rotY: Math.PI / 2, roomId: 'room-horizons', label: 'Gallery Bench' },
  { x: 17.5, z: 0, rotY: 0, roomId: 'room-street-memory', label: 'Gallery Bench' },
];

export const LOUNGE_CHAIR_PLACEMENTS: ChairPlacement[] = [
  {
    id: 'chair-reception',
    label: 'Reception Chair',
    roomId: 'atrium',
    x: 0,
    z: 3.95,
    rotY: 0, // facing -Z toward atrium & North Wing
    seatHeight: 0.44,
  },
  {
    id: 'chair-atrium-west',
    label: 'Lounge Chair',
    roomId: 'atrium',
    x: -4.55,
    z: 4.15,
    rotY: -Math.PI * 0.25, // angled gently inward toward North/East Atrium
    seatHeight: 0.43,
  },
  {
    id: 'chair-atrium-east',
    label: 'Lounge Chair',
    roomId: 'atrium',
    x: 4.55,
    z: 4.15,
    rotY: Math.PI * 0.25, // angled gently inward toward North/West Atrium
    seatHeight: 0.43,
  },
];

export const BENCH_SEAT_HEIGHT = 0.44;

export const FESTIVAL_DJ_SEAT_SPOTS: SeatSpot[] = [-0.5, 0.5].map((offsetX, index) => {
  const x = FESTIVAL_DJ_LOVESEAT.x + offsetX;
  const z = FESTIVAL_DJ_LOVESEAT.z;
  return {
    id: `dj-loveseat-${index === 0 ? 'left' : 'right'}`,
    label: `DJ Loveseat ${index === 0 ? 'Left' : 'Right'} Seat`,
    kind: 'chair',
    roomId: 'campus-festival',
    seatPos: [x, 0.51, z],
    facingYaw: 0,
    standExitPos: [x, 0, z - 1.15],
  };
});

/**
 * Single source of truth for every sittable seat position in the museum.
 * Generated directly from benches, lounge chairs, and the outdoor DJ seats.
 */
export const SEAT_SPOTS: SeatSpot[] = [
  ...BENCH_PLACEMENTS.flatMap((b, bi): SeatSpot[] => {
    const spots: SeatSpot[] = [];
    const cosR = Math.cos(b.rotY);
    const sinR = Math.sin(b.rotY);
    const fwdX = -sinR;
    const fwdZ = -cosR;
    const seatOffsets = [-0.46, 0.46]; // Left and Right seats side-by-side
    for (let si = 0; si < seatOffsets.length; si++) {
      const lx = seatOffsets[si];
      const lz = 0.12;
      const wx = b.x + lx * cosR + lz * sinR;
      const wz = b.z - lx * sinR + lz * cosR;
      const exitDist = 0.76;
      spots.push({
        id: `bench-${bi}-${si === 0 ? 'left' : 'right'}`,
        label: `${b.label} (${si === 0 ? 'Left' : 'Right'} Seat)`,
        kind: 'bench',
        roomId: b.roomId,
        seatPos: [wx, BENCH_SEAT_HEIGHT, wz],
        facingYaw: b.rotY,
        standExitPos: [wx + fwdX * exitDist, 0, wz + fwdZ * exitDist],
      });
    }
    return spots;
  }),
  ...LOUNGE_CHAIR_PLACEMENTS.map((c): SeatSpot => {
    const fwdX = -Math.sin(c.rotY);
    const fwdZ = -Math.cos(c.rotY);
    const exitDist = 0.86;
    return {
      id: c.id,
      label: c.label,
      kind: 'chair',
      roomId: c.roomId,
      seatPos: [c.x - fwdX * 0.04, c.seatHeight, c.z - fwdZ * 0.04],
      facingYaw: c.rotY,
      standExitPos: [c.x + fwdX * exitDist, 0, c.z + fwdZ * exitDist],
    };
  }),
  ...FESTIVAL_DJ_SEAT_SPOTS,
];

export const COLUMN_POSITIONS: [number, number][] = [
  [-5.9, -5.9],
  [5.9, -5.9],
  [-5.9, 5.9],
  [5.9, 5.9],
];

export const SCULPTURE_POSITIONS: [number, number][] = [
  [-4.9, -2.6],
  [4.9, -2.6],
];

/**
 * Curated wall mounting slots across ALL wings + grand atrium walls.
 * Mounted at refined eye-level beneath soaring contemporary gallery ceilings.
 */
export const EXHIBIT_SLOTS: ExhibitSlot[] = [
  // Wing I: Light & Form (West, x[-24,-11], z[-8,8])
  { id: 'slot-w1-1', roomId: 'room-light-form', position: [-23.74, 2.15, 0], rotationY: Math.PI / 2, maxWidth: 3.0, maxHeight: 2.4 },
  { id: 'slot-w1-2', roomId: 'room-light-form', position: [-20.2, 2.15, -7.74], rotationY: 0, maxWidth: 2.6, maxHeight: 2.3 },
  { id: 'slot-w1-3', roomId: 'room-light-form', position: [-14.8, 2.15, -7.74], rotationY: 0, maxWidth: 2.6, maxHeight: 2.3 },
  { id: 'slot-w1-4', roomId: 'room-light-form', position: [-20.2, 2.15, 7.74], rotationY: Math.PI, maxWidth: 2.6, maxHeight: 2.3 },
  { id: 'slot-w1-5', roomId: 'room-light-form', position: [-14.8, 2.15, 7.74], rotationY: Math.PI, maxWidth: 2.6, maxHeight: 2.3 },

  // Wing II: Quiet Horizons (North, x[-10,10], z[-28,-14])
  { id: 'slot-w2-1', roomId: 'room-horizons', position: [0, 3.0, -27.74], rotationY: 0, maxWidth: 4.8, maxHeight: 2.8 },
  { id: 'slot-w2-2', roomId: 'room-horizons', position: [-9.74, 2.15, -18.2], rotationY: Math.PI / 2, maxWidth: 3.0, maxHeight: 2.35 },
  { id: 'slot-w2-3', roomId: 'room-horizons', position: [-9.74, 2.15, -24.2], rotationY: Math.PI / 2, maxWidth: 3.0, maxHeight: 2.35 },
  { id: 'slot-w2-4', roomId: 'room-horizons', position: [9.74, 2.15, -18.2], rotationY: -Math.PI / 2, maxWidth: 3.0, maxHeight: 2.35 },
  { id: 'slot-w2-5', roomId: 'room-horizons', position: [9.74, 2.15, -24.2], rotationY: -Math.PI / 2, maxWidth: 3.0, maxHeight: 2.35 },

  // Wing III: Street & Memory (East, x[11,24], z[-8,8])
  { id: 'slot-w3-1', roomId: 'room-street-memory', position: [23.74, 2.15, 0], rotationY: -Math.PI / 2, maxWidth: 3.0, maxHeight: 2.4 },
  { id: 'slot-w3-2', roomId: 'room-street-memory', position: [14.8, 2.15, -7.74], rotationY: 0, maxWidth: 2.6, maxHeight: 2.3 },
  { id: 'slot-w3-3', roomId: 'room-street-memory', position: [20.2, 2.15, -7.74], rotationY: 0, maxWidth: 2.6, maxHeight: 2.3 },
  { id: 'slot-w3-4', roomId: 'room-street-memory', position: [14.8, 2.15, 7.74], rotationY: Math.PI, maxWidth: 2.6, maxHeight: 2.3 },
  { id: 'slot-w3-5', roomId: 'room-street-memory', position: [20.2, 2.15, 7.74], rotationY: Math.PI, maxWidth: 2.6, maxHeight: 2.3 },

  // Atrium Flanking Feature Walls (for overflow / featured custom works)
  { id: 'slot-atr-1', roomId: 'atrium', position: [-5.3, 2.3, -8.74], rotationY: 0, maxWidth: 2.5, maxHeight: 2.3 },
  { id: 'slot-atr-2', roomId: 'atrium', position: [5.3, 2.3, -8.74], rotationY: 0, maxWidth: 2.5, maxHeight: 2.3 },
];

/**
 * Computes the walkable floor height at (x, z), including the smooth North Dais ramp.
 */
export function getGroundHeight(x: number, z: number): number {
  const { ramp } = NORTH_DAIS;
  if (x >= ramp.minX && x <= ramp.maxX && z <= ramp.startZ && z >= ramp.endZ) {
    const t = (ramp.startZ - z) / (ramp.startZ - ramp.endZ);
    return THREE.MathUtils.clamp(t, 0, 1) * NORTH_DAIS.height;
  }
  if (
    x >= NORTH_DAIS.minX &&
    x <= NORTH_DAIS.maxX &&
    z >= NORTH_DAIS.minZ &&
    z <= NORTH_DAIS.maxZ
  ) {
    return NORTH_DAIS.height;
  }

  // Outdoor DJ Festival Stage & Grand Front Steps (ramp rides outer nosings cleanly)
  const { steps } = FESTIVAL_STAGE;
  if (x >= steps.minX && x <= steps.maxX && z <= steps.startZ && z >= steps.endZ) {
    const t = (steps.startZ - z) / (steps.startZ - steps.endZ);
    return THREE.MathUtils.clamp(t, 0, 1) * FESTIVAL_STAGE.height;
  }
  if (
    x >= steps.minX &&
    x <= steps.maxX &&
    z < steps.endZ &&
    z >= FESTIVAL_STAGE.maxZ
  ) {
    return FESTIVAL_STAGE.height;
  }
  if (
    x >= FESTIVAL_STAGE.minX &&
    x <= FESTIVAL_STAGE.maxX &&
    z >= FESTIVAL_STAGE.minZ &&
    z <= FESTIVAL_STAGE.maxZ
  ) {
    return FESTIVAL_STAGE.height;
  }

  // Outdoor DJ Glossy LED Dance Floor (keeps shoes & Lucky's paws cleanly on top of tiles)
  const dx = x - FESTIVAL_DANCE_FLOOR.cx;
  const dz = z - FESTIVAL_DANCE_FLOOR.cz;
  if (dx * dx + dz * dz <= FESTIVAL_DANCE_FLOOR.radius * FESTIVAL_DANCE_FLOOR.radius) {
    return FESTIVAL_DANCE_FLOOR.height;
  }

  return 0;
}

/**
 * Computes the local terrain slope gradient (dz height change per meter along -Z).
 * Positive when walking uphill toward -Z on the North Dais ramp or Festival Stage steps.
 */
export function getGroundSlopeZ(x: number, z: number): number {
  const { ramp } = NORTH_DAIS;
  if (x >= ramp.minX && x <= ramp.maxX && z <= ramp.startZ && z >= ramp.endZ) {
    const run = ramp.startZ - ramp.endZ;
    return run > 0.001 ? NORTH_DAIS.height / run : 0;
  }
  const { steps } = FESTIVAL_STAGE;
  if (x >= steps.minX && x <= steps.maxX && z <= steps.startZ && z >= steps.endZ) {
    const run = steps.startZ - steps.endZ;
    return run > 0.001 ? FESTIVAL_STAGE.height / run : 0;
  }
  return 0;
}

/**
 * Returns the architectural ceiling height at world (x, z) so the follow camera
 * stays cleanly below soaring room ceilings and lower corridor soffits.
 */
export function getCeilingHeight(x: number, z: number): number {
  for (const room of ROOM_ZONES) {
    if (x >= room.minX && x <= room.maxX && z >= room.minZ && z <= room.maxZ) {
      return room.ceilingH;
    }
  }
  for (const cor of CORRIDOR_ZONES) {
    if (x >= cor.minX && x <= cor.maxX && z >= cor.minZ && z <= cor.maxZ) {
      return cor.ceilingH;
    }
  }
  // Open-sky outdoor campus (let follow camera breathe freely above plaza & avenue)
  if (z > 9.35 || z < -28.35 || x < -24.35 || x > 24.35) {
    return 42;
  }
  return 4.6;
}

/**
 * Resolves smooth circle-vs-AABB collisions against every solid wall, lintel column,
 * bench, column, desk, mounted artwork frame, and elevated dais side wall.
 */
export function resolveCharacterCollisions(
  pos: THREE.Vector3,
  radius = 0.38,
  extraColliders?: ColliderBox[]
): void {
  // Run two relaxation passes so corner intersections never allow tunneling
  for (let pass = 0; pass < 2; pass++) {
    for (const wall of WALL_SEGMENTS) {
      if ((wall.baseY ?? 0) > 2.0) continue;
      const minX = wall.x - wall.w / 2;
      const maxX = wall.x + wall.w / 2;
      const minZ = wall.z - wall.d / 2;
      const maxZ = wall.z + wall.d / 2;
      pushOutOfAABB(pos, radius, minX, maxX, minZ, maxZ);
    }

    for (const box of FURNITURE_COLLIDERS) {
      if (pos.y < box.maxY - 0.15) {
        pushOutOfAABB(pos, radius, box.minX, box.maxX, box.minZ, box.maxZ);
      }
    }

    if (extraColliders) {
      for (const box of extraColliders) {
        if (pos.y < box.maxY - 0.15) {
          pushOutOfAABB(pos, radius, box.minX, box.maxX, box.minZ, box.maxZ);
        }
      }
    }

    if (pos.y < NORTH_DAIS.height - 0.18) {
      const inRampX = pos.x > NORTH_DAIS.ramp.minX && pos.x < NORTH_DAIS.ramp.maxX;
      if (!inRampX) {
        pushOutOfAABB(
          pos,
          radius,
          NORTH_DAIS.minX,
          NORTH_DAIS.maxX,
          NORTH_DAIS.minZ,
          NORTH_DAIS.maxZ
        );
      }
    }

    // Outdoor DJ Festival Stage riser walls (walk cleanly up the front central steps)
    if (pos.y < FESTIVAL_STAGE.height - 0.18) {
      const inStepsX = pos.x > FESTIVAL_STAGE.steps.minX && pos.x < FESTIVAL_STAGE.steps.maxX;
      if (!inStepsX) {
        pushOutOfAABB(
          pos,
          radius,
          FESTIVAL_STAGE.minX,
          FESTIVAL_STAGE.maxX,
          FESTIVAL_STAGE.minZ,
          FESTIVAL_STAGE.maxZ
        );
      }
    }

    pos.x = THREE.MathUtils.clamp(pos.x, -58.0, 58.0);
    pos.z = THREE.MathUtils.clamp(pos.z, -34.0, 110.0);
  }
}

/**
 * Analytical ray-vs-AABB slab intersection returning hit fraction t in [0, 1],
 * or 1.0 if the segment does not intersect the padded box.
 */
function rayAABBHitT(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  minX: number,
  minY: number,
  minZ: number,
  maxX: number,
  maxY: number,
  maxZ: number
): number {
  let tMin = 0;
  let tMax = 1;

  if (Math.abs(dx) < 1e-6) {
    if (ox < minX || ox > maxX) return 1;
  } else {
    const inv = 1 / dx;
    let t1 = (minX - ox) * inv;
    let t2 = (maxX - ox) * inv;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return 1;
  }

  if (Math.abs(dy) < 1e-6) {
    if (oy < minY || oy > maxY) return 1;
  } else {
    const inv = 1 / dy;
    let t1 = (minY - oy) * inv;
    let t2 = (maxY - oy) * inv;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return 1;
  }

  if (Math.abs(dz) < 1e-6) {
    if (oz < minZ || oz > maxZ) return 1;
  } else {
    const inv = 1 / dz;
    let t1 = (minZ - oz) * inv;
    let t2 = (maxZ - oz) * inv;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return 1;
  }

  return tMin >= 0 && tMin <= 1 ? tMin : 1;
}

/**
 * Casts a camera spring-arm segment from origin (shoulder pivot) to desired camera position
 * and returns the safe fraction t in [minFrac, 1] so walls, columns, lintels, frames,
 * and tall furniture smoothly pull the camera forward without jumping or clipping.
 */
export function resolveCameraArmFraction(
  origin: THREE.Vector3,
  target: THREE.Vector3,
  padding = 0.28,
  extraColliders?: ColliderBox[]
): number {
  const ox = origin.x;
  const oy = origin.y;
  const oz = origin.z;
  const dx = target.x - ox;
  const dy = target.y - oy;
  const dz = target.z - oz;
  const len = Math.hypot(dx, dy, dz);
  if (len < 1e-4) return 1;

  let bestT = 1;

  // Walls and doorway lintels
  for (const wall of WALL_SEGMENTS) {
    const baseY = wall.baseY ?? 0;
    const t = rayAABBHitT(
      ox, oy, oz, dx, dy, dz,
      wall.x - wall.w / 2 - padding,
      baseY - padding,
      wall.z - wall.d / 2 - padding,
      wall.x + wall.w / 2 + padding,
      baseY + wall.h + padding,
      wall.z + wall.d / 2 + padding
    );
    if (t < bestT) bestT = t;
  }

  // Tall architectural columns & pedestals (skip low benches so camera can glide above them)
  for (const box of FURNITURE_COLLIDERS) {
    if (box.maxY < 1.2) continue;
    const t = rayAABBHitT(
      ox, oy, oz, dx, dy, dz,
      box.minX - padding, -0.2, box.minZ - padding,
      box.maxX + padding, box.maxY + padding, box.maxZ + padding
    );
    if (t < bestT) bestT = t;
  }

  // Mounted artwork frames (prevent camera resting flush inside glass glazing)
  if (extraColliders) {
    for (const box of extraColliders) {
      const t = rayAABBHitT(
        ox, oy, oz, dx, dy, dz,
        box.minX - 0.14, 0.2, box.minZ - 0.14,
        box.maxX + 0.14, box.maxY + 0.18, box.maxZ + 0.14
      );
      if (t < bestT) bestT = t;
    }
  }

  // Respect ceiling height along the segment
  const ceilH = Math.min(getCeilingHeight(origin.x, origin.z), getCeilingHeight(target.x, target.z));
  const maxCamY = ceilH - 0.34;
  if (target.y > maxCamY && dy > 1e-4) {
    const tCeil = (maxCamY - oy) / dy;
    if (tCeil >= 0 && tCeil < bestT) bestT = tCeil;
  }

  return THREE.MathUtils.clamp(bestT, 0.22, 1);
}

function pushOutOfAABB(
  pos: THREE.Vector3,
  radius: number,
  minX: number,
  maxX: number,
  minZ: number,
  maxZ: number
): void {
  const closestX = THREE.MathUtils.clamp(pos.x, minX, maxX);
  const closestZ = THREE.MathUtils.clamp(pos.z, minZ, maxZ);
  const dx = pos.x - closestX;
  const dz = pos.z - closestZ;
  const distSq = dx * dx + dz * dz;

  if (distSq >= radius * radius) return;

  if (distSq > 1e-6) {
    const dist = Math.sqrt(distSq);
    const push = radius - dist;
    pos.x += (dx / dist) * push;
    pos.z += (dz / dist) * push;
  } else {
    const dLeft = Math.abs(pos.x - minX);
    const dRight = Math.abs(maxX - pos.x);
    const dTop = Math.abs(pos.z - minZ);
    const dBottom = Math.abs(maxZ - pos.z);
    const minD = Math.min(dLeft, dRight, dTop, dBottom);
    if (minD === dLeft) pos.x = minX - radius;
    else if (minD === dRight) pos.x = maxX + radius;
    else if (minD === dTop) pos.z = minZ - radius;
    else pos.z = maxZ + radius;
  }
}

export function getRoomAtPosition(x: number, z: number): RoomZone {
  for (const room of ROOM_ZONES) {
    if (x >= room.minX && x <= room.maxX && z >= room.minZ && z <= room.maxZ) {
      return room;
    }
  }
  if (z < -9) return ROOM_ZONES[2];
  if (x < -8) return ROOM_ZONES[1];
  if (x > 8) return ROOM_ZONES[3];
  return ROOM_ZONES[0];
}
