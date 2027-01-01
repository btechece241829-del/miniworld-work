// Shared placement for the outdoor stage, interaction, audio and clear ground.
export const FESTIVAL_ORIGIN = { x: 44, z: 48 } as const;
export const FESTIVAL_DJ_LOVESEAT = {
  x: FESTIVAL_ORIGIN.x,
  z: FESTIVAL_ORIGIN.z + 4.8,
} as const;
export const FESTIVAL_STAGE = {
  minX: FESTIVAL_ORIGIN.x - 5.4, maxX: FESTIVAL_ORIGIN.x + 5.4,
  minZ: FESTIVAL_ORIGIN.z - 3.6, maxZ: FESTIVAL_ORIGIN.z + 1.2, height: 0.6,
  steps: {
    minX: FESTIVAL_ORIGIN.x - 2.3, maxX: FESTIVAL_ORIGIN.x + 2.3,
    startZ: FESTIVAL_ORIGIN.z + 2.7, endZ: FESTIVAL_ORIGIN.z + 1.5,
  },
} as const;
export const FESTIVAL_DANCE_FLOOR = {
  cx: FESTIVAL_ORIGIN.x, cz: FESTIVAL_ORIGIN.z + 8.8, radius: 7.6, height: 0.016,
} as const;
export const FESTIVAL_PLAZA = {
  minX: FESTIVAL_ORIGIN.x - 8.6, maxX: FESTIVAL_ORIGIN.x + 8.6,
  minZ: FESTIVAL_ORIGIN.z - 4.2, maxZ: FESTIVAL_ORIGIN.z + 17.4,
} as const;
// Pedestrian link from the east sidewalk to the plaza.
export const FESTIVAL_WALK = { minX: 30.3, maxX: 35.6, minZ: 56.8, maxZ: 59.2 } as const;
export function isFestivalGround(x: number, z: number, margin = 0): boolean {
  const contains = (r: { minX: number; maxX: number; minZ: number; maxZ: number }) =>
    x >= r.minX - margin && x <= r.maxX + margin && z >= r.minZ - margin && z <= r.maxZ + margin;
  return contains(FESTIVAL_PLAZA) || contains(FESTIVAL_WALK);
}

// Fade inside the plaza edge. The pedestrian link stays quiet.
export function festivalAudioGain(x: number, z: number): number {
  const p = FESTIVAL_PLAZA;
  const edge = Math.min(x - p.minX, p.maxX - x, z - p.minZ, p.maxZ - z);
  const t = Math.max(0, Math.min(1, edge / 3));
  return t * t * (3 - 2 * t);
}
