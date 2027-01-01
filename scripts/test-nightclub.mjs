import assert from 'node:assert/strict';
import { FESTIVAL_ORIGIN, FESTIVAL_PLAZA, FESTIVAL_STAGE, FESTIVAL_DANCE_FLOOR, FESTIVAL_WALK, isFestivalGround } from '../src/types/festivalLayout.ts';
import { distanceToRoad, ROAD_WIDTH, SIDEWALK_WIDTH, BROADLEAF_TREES } from '../src/museum3d/campusLayout.ts';
import { getGroundHeight } from '../src/museum3d/floorplan.ts';

let minimum = Infinity;
for (let x = FESTIVAL_PLAZA.minX; x <= FESTIVAL_PLAZA.maxX; x += 0.2) {
  for (let z = FESTIVAL_PLAZA.minZ; z <= FESTIVAL_PLAZA.maxZ; z += 0.2) {
    minimum = Math.min(minimum, distanceToRoad(x, z));
  }
}
assert.ok(minimum > ROAD_WIDTH / 2 + SIDEWALK_WIDTH + 1, 'Venue must clear the road and sidewalk');
for (let x = FESTIVAL_WALK.minX; x <= FESTIVAL_WALK.maxX; x += 0.2) {
  for (let z = FESTIVAL_WALK.minZ; z <= FESTIVAL_WALK.maxZ; z += 0.2) {
    assert.ok(distanceToRoad(x, z) > ROAD_WIDTH / 2 + 0.5, 'Walkway must not enter the road');
  }
}
assert.equal(getGroundHeight(FESTIVAL_ORIGIN.x, FESTIVAL_ORIGIN.z), FESTIVAL_STAGE.height);
assert.equal(getGroundHeight(FESTIVAL_DANCE_FLOOR.cx, FESTIVAL_DANCE_FLOOR.cz), FESTIVAL_DANCE_FLOOR.height);
assert.ok(BROADLEAF_TREES.every(t => !isFestivalGround(t.x, t.z, 3)), 'Trees must clear the venue');
assert.equal(isFestivalGround(26, 48), false, 'Old roadway location must remain clear');
console.log('PASS: stage, floor, tree clearance and road separation (' + minimum.toFixed(2) + ' m)');
