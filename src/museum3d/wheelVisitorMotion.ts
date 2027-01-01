import { cabinPosition, FERRIS_WHEEL as W, WHEEL_NPC_CABINS, wheelAngle } from './ferrisWheelLayout';

export type WheelPose = 'walk' | 'sit' | 'photo' | 'wave' | 'idle';
export interface WheelGuest { x: number; y: number; z: number; yaw: number; pose: WheelPose; phase: number }
type Point = [number, number];
const mod = (n: number, d: number) => ((n % d) + d) % d;

function route(points: Point[], t: number) {
  const lengths = points.slice(1).map((p, i) => Math.hypot(p[0] - points[i][0], p[1] - points[i][1]));
  let distance = Math.max(0, Math.min(0.999999, t)) * lengths.reduce((a, b) => a + b, 0);
  for (let i = 0; i < lengths.length; i++) {
    if (distance <= lengths[i] || i === lengths.length - 1) {
      const u = Math.min(1, distance / lengths[i]), a = points[i], b = points[i + 1];
      return { x: a[0] + (b[0] - a[0]) * u, z: a[1] + (b[1] - a[1]) * u, yaw: Math.atan2(b[0] - a[0], b[1] - a[1]) };
    }
    distance -= lengths[i];
  }
  return { x: points[0][0], z: points[0][1], yaw: 0 };
}

// Local coordinates match the wheel group. The same clock drives guests and cabins on every client.
export function wheelGuests(now: number): WheelGuest[] {
  const guests: WheelGuest[] = WHEEL_NPC_CABINS.map((cabin, i) => {
    const bottomTime = -cabin * W.periodMs / W.cabins;
    const age = mod(now - bottomTime, W.periodMs * 2);
    const phase = age * 0.001 + i * 1.7;
    const ground = (p: ReturnType<typeof route>, pose: WheelPose): WheelGuest => ({ ...p, y: 0.055, pose, phase });
    if (age < W.periodMs) {
      const p = cabinPosition(cabin, wheelAngle(now));
      return { x: p.x, y: p.y - 1.65, z: 0, yaw: 0, pose: 'sit', phase };
    }
    if (age < 70000) {
      const u = (age - W.periodMs) / 6000;
      const p = route([[0, 0], [0, 4.8], [1.2, 6.4]], u);
      return { ...p, y: 0.055 + 0.29 * Math.max(0, 1 - u * 4), pose: 'walk', phase };
    }
    if (age < 80000) return ground({ x: 1.2, z: 6.4, yaw: Math.PI / 2 }, 'wave');
    if (age < 94000) return ground(route([[1.2, 6.4], [-1.5, 8.9], [-3, 8.9], [-1.8, 7.65]], (age - 80000) / 14000), 'walk');
    const lane = 7.5 + (i % 2) * 0.25;
    if (age < 114000) {
      const u = (age - 94000) / 20000;
      // Short pauses between steps make the line advance in groups.
      const step = Math.floor(u * 4), f = u * 4 - step;
      const eased = (step + Math.min(1, Math.max(0, (f - 0.35) / 0.65))) / 4;
      return ground({ x: -1.8 - 5.5 * eased, z: lane, yaw: -Math.PI / 2 }, f < 0.35 ? 'idle' : 'walk');
    }
    if (age < 117000) return ground({ x: -7.3, z: lane, yaw: 0 }, 'idle');
    if (age < 125500) return ground(route([[-7.3, lane], [-6.85, lane], [-6.85, 6.1], [-2, 6.1], [0, 4.8]], (age - 117000) / 8500), 'walk');
    const u = (age - 125500) / 2500;
    const p = cabinPosition(cabin, wheelAngle(now));
    const approach = route([[0, 4.8], [p.x, 0]], u);
    return { ...approach, y: 0.055 + (p.y - 1.65 - 0.055) * u, yaw: Math.PI, pose: u > 0.75 ? 'sit' : 'walk', phase };
  });
  guests.push(
    { x: 3.4, y: 0.055, z: 7.3, yaw: Math.PI / 2, pose: 'photo', phase: now * 0.001 },
    { x: 5.1, y: 0.055, z: 7.3, yaw: -Math.PI / 2, pose: 'wave', phase: now * 0.001 + 2 },
    { x: -8.2, y: 0.22, z: 6.05, yaw: 0, pose: 'idle', phase: now * 0.001 + 1 }
  );
  return guests;
}
