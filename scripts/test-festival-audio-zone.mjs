import assert from 'node:assert/strict';
import { FESTIVAL_PLAZA as p, FESTIVAL_WALK as w, festivalAudioGain } from '../src/types/festivalLayout.ts';

const x = (p.minX + p.maxX) / 2;
const z = (p.minZ + p.maxZ) / 2;
assert.equal(festivalAudioGain(x, z), 1);
assert.equal(festivalAudioGain(p.minX, z), 0);
assert.equal(festivalAudioGain(p.minX - 1, z), 0);
assert.equal(festivalAudioGain(x, p.maxZ + 1), 0);
assert.equal(festivalAudioGain((w.minX + w.maxX) / 2, (w.minZ + w.maxZ) / 2), 0);
assert.ok(festivalAudioGain(p.minX + 1, z) > 0);
assert.ok(festivalAudioGain(p.minX + 1, z) < festivalAudioGain(p.minX + 2, z));
console.log('PASS: DJ audio fades inside the plaza and is silent outside');
