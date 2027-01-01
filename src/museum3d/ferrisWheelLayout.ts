// The wheel faces east toward the garden, on the far side of the return road.
export const FERRIS_WHEEL = {
  x: -44, z: 62, hubY: 10.1, radius: 8.1, cabins: 16, periodMs: 64000,
} as const;

// These cabins carry the park's simulated visitors. Other cabins remain available to players.
export const WHEEL_NPC_CABINS = [1, 4, 7, 10, 13, 15] as const;
export const WHEEL_SEAT_COUNT = 2 as const;
export const WHEEL_TICKET_POINT = { x: -36.1, z: 70.2 } as const;
export const WHEEL_BOARD_POINT = { x: -42.2, z: 62 } as const;

export type WheelSeatIndex = 0 | 1;
export interface WheelRideSeat {
  cabin: number;
  seat: WheelSeatIndex;
}

export function wheelAngle(timeMs: number): number {
  return ((timeMs % FERRIS_WHEEL.periodMs) / FERRIS_WHEEL.periodMs) * Math.PI * 2;
}

// Local coordinates in the wheel's vertical plane. Cabins remain upright.
export function cabinPosition(index: number, angle: number) {
  const theta = angle + index * Math.PI * 2 / FERRIS_WHEEL.cabins;
  return {
    x: FERRIS_WHEEL.radius * Math.sin(theta),
    y: FERRIS_WHEEL.hubY - FERRIS_WHEEL.radius * Math.cos(theta),
  };
}

// The two seats sit side-by-side across the cabin bench. The wheel group is
// rotated 90 degrees in the world, so the local bench X offset becomes a
// world-Z offset. Keeping this calculation shared makes both riders line up
// with the visible pair of cushions and with each other over the network.
export function cabinSeatPosition(ride: WheelRideSeat, angle: number) {
  const cabin = cabinPosition(ride.cabin, angle);
  const localBenchX = ride.seat === 0 ? -0.24 : 0.24;
  return {
    x: FERRIS_WHEEL.x,
    y: cabin.y - 1.65,
    z: FERRIS_WHEEL.z - cabin.x - localBenchX,
  };
}

// A visitor may reserve a cabin from the queue at any time. The ride remains
// synchronized to the rotating wheel, while the platform check is reserved
// for the safe exit animation. This avoids an unreliable two-second boarding
// window while still keeping the attraction physically believable.
export function isCabinAtPlatform(index: number, timeMs: number): boolean {
  const theta = wheelAngle(timeMs) + index * Math.PI * 2 / FERRIS_WHEEL.cabins;
  return Math.cos(theta) >= Math.cos(0.17);
}

export function boardingCabin(timeMs: number): number | null {
  let nearest: { index: number; distance: number } | null = null;
  for (let i = 0; i < FERRIS_WHEEL.cabins; i++) {
    if ((WHEEL_NPC_CABINS as readonly number[]).includes(i)) continue;
    const theta = wheelAngle(timeMs) + i * Math.PI * 2 / FERRIS_WHEEL.cabins;
    const wrapped = Math.abs(Math.atan2(Math.sin(theta), Math.cos(theta)));
    if (isCabinAtPlatform(i, timeMs)) return i;
    if (!nearest || wrapped < nearest.distance) nearest = { index: i, distance: wrapped };
  }
  return nearest?.index ?? null;
}

export function isWheelClearArea(x: number, z: number, margin = 0): boolean {
  return x >= -50.5 - margin && x <= -36.5 + margin &&
    z >= 51.5 - margin && z <= 72.5 + margin;
}

export const WHEEL_COLLIDERS = [
  // Four support feet. The entrance and the platform remain open to visitors.
  ...[-46.4, -41.6].flatMap(x => [55.8, 68.2].map(z => ({
    minX: x - 0.48, maxX: x + 0.48, minZ: z - 0.55, maxZ: z + 0.55, maxY: 0.65,
  }))),
  // Front rails leave the central entrance open; the two end rails protect the sides.
  ...[[52.5, 59.5], [64.5, 71.5]].map(([minZ, maxZ]) => ({
    minX: -40, maxX: -39.7, minZ, maxZ, maxY: 1.1,
  })),
  ...[52.5, 71.5].map(z => ({
    minX: -48.15, maxX: -39.85, minZ: z - 0.15, maxZ: z + 0.15, maxY: 1.1,
  })),
  // Ticket booth, queue rails and the rear drive housing.
  { minX: -38.3, maxX: -36.7, minZ: 69.05, maxZ: 71.35, maxY: 2.8 },
  { minX: -48.1, maxX: -47.1, minZ: 60.8, maxZ: 63.2, maxY: 1.3 },
  ...[-37.3, -35.4].map(x => ({ minX: x - 0.07, maxX: x + 0.07, minZ: 66.2, maxZ: 68.6, maxY: 1.05 })),
  { minX: -38.0, maxX: -36.6, minZ: 53.2, maxZ: 55.4, maxY: 1.0 },
  // The freestanding observation-wheel sign, kept out of the spring-arm camera path.
  { minX: -40.05, maxX: -39.72, minZ: 53.45, maxZ: 58.45, maxY: 3.0 },
];
