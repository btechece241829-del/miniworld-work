import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import WebSocket from 'ws';

const port = await new Promise((resolve, reject) => {
  const probe = createServer();
  probe.once('error', reject);
  probe.listen(0, '127.0.0.1', () => {
    const address = probe.address();
    probe.close(() => resolve(address.port));
  });
});
const server = spawn(process.execPath, ['--import', 'tsx', 'scripts/start.mjs'], {
  env: { ...process.env, PORT: String(port), NODE_ENV: 'production' },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let logs = '';
server.stdout.on('data', (chunk) => { logs += chunk; });
server.stderr.on('data', (chunk) => { logs += chunk; });
const sockets = [];

async function waitFor(check, description) {
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    const value = check();
    if (value) return value;
    if (server.exitCode !== null) throw Error(`Server exited: ${logs}`);
    await delay(25);
  }
  throw Error(`Timed out waiting for ${description}\n${logs}`);
}

async function connect(id) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws/visitors`);
  sockets.push(ws);
  const messages = [];
  ws.on('message', (raw) => messages.push(JSON.parse(raw.toString())));
  await waitFor(() => ws.readyState === WebSocket.OPEN, `${id} socket open`);
  ws.send(JSON.stringify({
    type: 'join',
    id,
    displayName: id,
    appearance: { gender: 'male', presetId: 'm_marcus', hairId: 'm_swept', hairColor: '#1B1613', skinId: 'fair_warm', outfitId: 'm_charcoal_coat' },
    x: -2.5,
    y: 0,
    z: 96,
    yaw: 0,
    animState: 'idle',
  }));
  const init = await waitFor(() => messages.find((message) => message.type === 'init'), `${id} init`);
  return { ws, messages, init };
}

try {
  await waitFor(() => logs.includes('Galerie server listening'), 'server startup');
  const first = await connect('dj-test-first');
  const second = await connect('dj-test-second');
  assert.equal(first.init.dj.currentTrackId, second.init.dj.currentTrackId);

  first.ws.send(JSON.stringify({ type: 'dj:claim' }));
  await waitFor(() => second.messages.find((message) => message.type === 'dj:state' && message.dj.controllerId === 'dj-test-first'), 'DJ claim sync');
  first.ws.send(JSON.stringify({ type: 'dj:track', trackId: 'track-shared-test' }));
  await waitFor(() => first.messages.find((message) => message.type === 'dj:state' && message.dj.currentTrackId === 'track-shared-test'), 'track sync to sender');
  await waitFor(() => second.messages.find((message) => message.type === 'dj:state' && message.dj.currentTrackId === 'track-shared-test'), 'track sync to visitor');
  first.ws.send(JSON.stringify({ type: 'dj:play', isPlaying: false }));
  await waitFor(() => second.messages.find((message) => message.type === 'dj:state' && message.dj.isPlaying === false), 'pause sync');
  first.ws.send(JSON.stringify({ type: 'dj:seek', seconds: 42 }));
  await waitFor(() => second.messages.find((message) => message.type === 'dj:state' && message.dj.playbackOffset >= 42), 'seek sync');
  first.ws.send(JSON.stringify({ type: 'dj:fx', fx: 'drop' }));
  await waitFor(() => second.messages.find((message) => message.type === 'dj:fx' && message.fx === 'drop'), 'DJ effect sync');

  const late = await connect('dj-test-late');
  assert.equal(late.init.dj.currentTrackId, 'track-shared-test');
  assert.equal(late.init.dj.isPlaying, false);
  console.log('PASS: DJ claim, track, pause, seek, effects and late-join state are shared');
} finally {
  for (const ws of sockets) ws.terminate();
  server.kill();
}

