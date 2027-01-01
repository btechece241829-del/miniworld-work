import assert from 'node:assert/strict';
import { BROADLEAF_TREES, CYPRESS_TREES, SCULPTURE_RING_CENTER as ring, isSculptureViewClearance } from '../src/museum3d/campusLayout.ts';

assert.equal(isSculptureViewClearance(ring.x, ring.z), true);
assert.equal(isSculptureViewClearance(-1, 57.5), true);
assert.equal(isSculptureViewClearance(2.8, 61.5), true);
assert.equal(isSculptureViewClearance(30, 90), false);
for (const tree of [...BROADLEAF_TREES, ...CYPRESS_TREES]) {
  assert.equal(isSculptureViewClearance(tree.x, tree.z), false);
}
console.log('PASS: trees excluded from sculpture and bench sightline');
