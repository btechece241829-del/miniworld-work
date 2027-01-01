import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { boardingCabin } from '../src/museum3d/ferrisWheelLayout.ts';

const url = process.env.WHEEL_TEST_URL ?? 'ws://localhost:3192/ws/visitors';
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const appearance = { gender: 'male', presetId: 'm_marcus', hairId: 'm_swept', hairColor: '#1b1613', skinId: 'olive', outfitId: 'midnight' };

function connect(id) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    let initMessage = null;
    ws.once('error', reject);
    ws.on('message', (raw) => {
      const msg = JSON.parse(String(raw));
      if (msg.type === 'init') {
        initMessage = msg;
        resolve({ ws, init: initMessage });
      }
    });
    ws.once('open', () => ws.send(JSON.stringify({
      type: 'join', id, displayName: id, appearance,
      x: -42.2, y: 0, z: 62, yaw: -Math.PI / 2, animState: 'idle',
    })));
  });
}

function waitFor(ws, type) {
  return new Promise((resolve, reject) => {
    const onError = (err) => { ws.off('message', onMessage); reject(err); };
    const onMessage = (raw) => {
      const msg = JSON.parse(String(raw));
      if (msg.type === type) { ws.off('error', onError); resolve(msg); }
    };
    ws.on('error', onError);
    ws.on('message', onMessage);
  });
}

async function nextPlatformCabin() {
  let cabin = null;
  for (let i = 0; i < 160 && cabin == null; i++) {
  cabin = boardingCabin(Date.now());
  if (cabin == null) await sleep(50);
  }
  assert.notEqual(cabin, null, 'A platform cabin should become available');
  return cabin;
}

const soloConnection = await connect('wheel-test-solo');
const solo = soloConnection.ws;
assert.equal(soloConnection.init.wheel.total, 20, 'Wheel should expose 20 player seats');
assert.equal(soloConnection.init.wheel.available, 20, 'Wheel should start with all player seats available');
const soloCabin = await nextPlatformCabin();
solo.send(JSON.stringify({ type: 'wheel:enter', cabin: soloCabin }));
const soloEntered = await waitFor(solo, 'wheel:entered');
assert.equal(soloEntered.cabin, soloCabin, 'A single visitor should board the requested cabin');
assert.ok([0, 1].includes(soloEntered.seat));
solo.send(JSON.stringify({ type: 'wheel:exit' }));
await waitFor(solo, 'wheel:exited');
solo.close();

const [aConnection, bConnection] = await Promise.all([connect('wheel-test-a'), connect('wheel-test-b')]);
const a = aConnection.ws;
const b = bConnection.ws;
const cabin = await nextPlatformCabin();
a.send(JSON.stringify({ type: 'wheel:enter', cabin }));
b.send(JSON.stringify({ type: 'wheel:enter', cabin }));
const [enteredA, enteredB] = await Promise.all([waitFor(a, 'wheel:entered'), waitFor(b, 'wheel:entered')]);
assert.equal(enteredA.cabin, enteredB.cabin, 'Both riders should share one cabin');
assert.notEqual(enteredA.seat, enteredB.seat, 'The two riders must receive different seats');
assert.ok([0, 1].includes(enteredA.seat) && [0, 1].includes(enteredB.seat));
a.send(JSON.stringify({ type: 'wheel:exit' }));
b.send(JSON.stringify({ type: 'wheel:exit' }));
await Promise.all([waitFor(a, 'wheel:exited'), waitFor(b, 'wheel:exited')]);
a.close(); b.close();
console.log('PASS: two visitors receive separate seats in the same Ferris wheel cabin');
