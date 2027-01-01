import assert from 'node:assert/strict';
import { Vector3 } from 'three';
import { PARK_PATHS, PARK_SIGNS, PARK_BINS, parkPathCurve, isNearParkPath } from '../src/museum3d/parkLayout.ts';
import { BROADLEAF_TREES, CYPRESS_TREES, CAMPUS_STATIC_COLLIDERS, GARDEN_BENCH_SEAT_SPOTS, OUTDOOR_BENCH_SPECS, distanceToRoad, ROAD_WIDTH } from '../src/museum3d/campusLayout.ts';
import { getGroundHeight, resolveCharacterCollisions } from '../src/museum3d/floorplan.ts';

for (const path of PARK_PATHS) {
  const curve = parkPathCurve(path);
  for (const point of curve.getSpacedPoints(300)) {
    assert.ok(distanceToRoad(point.x, point.z) > ROAD_WIDTH / 2 + path.width / 2, `${path.id} crosses the road`);
    const pos = new Vector3(point.x, getGroundHeight(point.x, point.z), point.z);
    const before = pos.clone();
    resolveCharacterCollisions(pos, 0.38, CAMPUS_STATIC_COLLIDERS);
    assert.ok(pos.distanceTo(before) < 0.02, `${path.id} is blocked near ${point.x}, ${point.z}`);
  }
}
for (const path of PARK_PATHS.slice(1)) {
  if (path.id === 'wheel-platform-approach') continue; // Connected by the marked road crossing.
  const [x, z] = path.points[0];
  assert.ok(isNearParkPath(x, z, 0.1, path.id), `${path.id} is disconnected`);
}
for (const p of [...PARK_SIGNS, ...PARK_BINS]) assert.equal(isNearParkPath(p.x, p.z, 0.25), false, 'Furniture blocks a path');
for (const tree of [...BROADLEAF_TREES, ...CYPRESS_TREES]) assert.equal(isNearParkPath(tree.x, tree.z, 3.5), false, 'Tree blocks a path');
for (const bench of OUTDOOR_BENCH_SPECS) {
  const seats = GARDEN_BENCH_SEAT_SPOTS.filter(s => s.id === `${bench.id}-left` || s.id === `${bench.id}-right`);
  assert.equal(seats.length, 2, `${bench.id} is missing a seat`);
  for (const seat of seats) {
    const pos = new Vector3(...seat.standExitPos), before = pos.clone();
    resolveCharacterCollisions(pos, 0.38, CAMPUS_STATIC_COLLIDERS);
    assert.ok(pos.distanceTo(before) < 0.02, `${seat.id} has a blocked exit`);
  }
}
console.log('PASS: park paths connect, avoid roads and colliders, and remain clear of trees and furniture');
