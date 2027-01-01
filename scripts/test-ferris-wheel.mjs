import assert from 'node:assert/strict';
import { Vector3 } from 'three';
import { FERRIS_WHEEL as W, wheelAngle, cabinPosition, cabinSeatPosition, boardingCabin, isCabinAtPlatform, isWheelClearArea, WHEEL_SEAT_COUNT } from '../src/museum3d/ferrisWheelLayout.ts';
import { BROADLEAF_TREES, CYPRESS_TREES, CAMPUS_STATIC_COLLIDERS } from '../src/museum3d/campusLayout.ts';
import { resolveCharacterCollisions } from '../src/museum3d/floorplan.ts';

const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, `${a} != ${b}`);
close(wheelAngle(0), wheelAngle(W.periodMs));
const bottom = cabinPosition(0, 0), top = cabinPosition(0, Math.PI);
close(bottom.x, 0); close(bottom.y, W.hubY - W.radius);
close(top.y, W.hubY + W.radius);
assert.ok(bottom.y - 1.67 > 0.05, 'Cabin floor must clear the platform');
assert.equal(boardingCabin(0), 0);
assert.equal(WHEEL_SEAT_COUNT, 2);
const seatA = cabinSeatPosition({ cabin: 0, seat: 0 }, 0);
const seatB = cabinSeatPosition({ cabin: 0, seat: 1 }, 0);
assert.ok(Math.abs(seatA.z - seatB.z) > 0.4, 'Couple cabin seats must be separated');
assert.equal(seatA.x, seatB.x);
assert.equal(isCabinAtPlatform(0, W.periodMs / 4), false);
for (let ms = 0; ms < W.periodMs; ms += 100) {
  const angle = wheelAngle(ms);
  for (let i = 0; i < W.cabins; i++) {
    const p = cabinPosition(i, angle);
    close(Math.hypot(p.x, p.y - W.hubY), W.radius);
    if (isCabinAtPlatform(i, ms)) assert.ok(p.y < W.hubY - W.radius + 0.12);
  }
}
for (const tree of [...BROADLEAF_TREES, ...CYPRESS_TREES]) {
  assert.equal(isWheelClearArea(tree.x, tree.z, 3.5), false, 'Tree overlaps wheel');
}
for (const [x, z] of [[-39.2, 62], [-41, 62], [-42.2, 62]]) {
  const pos = new Vector3(x, 0.05, z), original = pos.clone();
  resolveCharacterCollisions(pos, 0.38, CAMPUS_STATIC_COLLIDERS);
  assert.ok(pos.distanceTo(original) < 0.02, 'Wheel entrance is blocked');
}
console.log('PASS: wheel rotation, cabin clearance, boarding windows and park access');
