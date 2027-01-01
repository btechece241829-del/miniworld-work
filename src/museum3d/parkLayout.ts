import * as THREE from 'three';

export interface ParkPath { id: string; points: [number, number][]; width: number }
export const PARK_PATHS: ParkPath[] = [
  { id: 'garden-loop', width: 1.7, points: [[-9.5, 61.5], [-5.6, 64.4], [0.6, 64.2], [0.9, 67.6], [0.9, 70.1], [0.8, 73.6], [-2.8, 75.8], [-9.6, 75], [-10.7, 73.3]] },
  { id: 'sculpture-walk', width: 1.6, points: [[0.6, 64.2], [0.7, 62.6], [0.9, 60.7], [-1.5, 61.1], [-4.8, 60.7], [-6.6, 60.2], [-8, 61.1], [-9.5, 61.5]] },
  { id: 'east-entrance', width: 1.8, points: [[0.8, 74.3], [7.5, 76.4], [11.5, 72.3], [15, 68.5], [18.4, 65.3]] },
  { id: 'west-walk', width: 1.55, points: [[-9.5, 61.5], [-12.5, 63.5], [-14.3, 67], [-16, 70.3], [-15.7, 74], [-12.5, 76], [-9.6, 75]] },
  { id: 'wheel-garden-approach', width: 1.6, points: [[-14.3, 67], [-17.1, 65.5], [-20, 65]] },
  { id: 'wheel-platform-approach', width: 1.6, points: [[-35.4, 65], [-37.1, 64.4], [-38.4, 62], [-39.2, 62]] },
  { id: 'wheel-ticket-walk', width: 1.35, points: [[-35.4, 65], [-34.6, 67], [-34.6, 69.4], [-36.1, 70.2]] },
  { id: 'entrance-garden-link', width: 1.55, points: [[-7.4, 25.0], [-10.8, 34.0], [-13.8, 46.5], [-12.5, 57.0], [-9.5, 61.5]] },
  { id: 'entrance-festival-link', width: 1.65, points: [[7.4, 25.0], [12.5, 34.5], [21.0, 43.0], [31.0, 53.0], [35.0, 57.8]] },
  { id: 'ticket-wheel-link', width: 1.45, points: [[-14.2, 91.6], [-22.0, 82.5], [-29.5, 73.5], [-35.4, 65.0], [-39.2, 62.0]] },
];

export function parkPathCurve(path: ParkPath) {
  return new THREE.CatmullRomCurve3(path.points.map(([x, z]) => new THREE.Vector3(x, 0, z)), false, 'catmullrom', 0.45);
}
const segments = PARK_PATHS.map(path => {
  const points = parkPathCurve(path).getSpacedPoints(100);
  return { id: path.id, width: path.width, points };
});

export function isNearParkPath(x: number, z: number, margin = 0, excludeId?: string): boolean {
  if (x < -40 - margin || x > 40 + margin || z < 24 - margin || z > 92 + margin) return false;
  for (const { id, width, points } of segments) {
    if (id === excludeId) continue;
    const limit = (width / 2 + margin) ** 2;
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1], b = points[i];
      const dx = b.x - a.x, dz = b.z - a.z;
      const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz)));
      if ((x - a.x - t * dx) ** 2 + (z - a.z - t * dz) ** 2 <= limit) return true;
    }
  }
  return false;
}

export const PARK_SIGNS = [
  { x: 16.8, z: 63.6, yaw: -0.7, title: 'Sculpture Garden', subtitle: 'Ring walk · Reflecting pool' },
  { x: -7.5, z: 58.2, yaw: 0.55, title: 'Garden Walk', subtitle: 'Sculpture · West pool' },
];
export const PARK_BINS = [{ x: 4.8, z: 62.2 }, { x: -11.6, z: 60.8 }];
