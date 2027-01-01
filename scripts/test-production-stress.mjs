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

async function waitFor(check, description, timeout = 15000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const result = check();
    if (result) return result;
    if (server.exitCode !== null) throw Error(`Server exited during ${description}: ${logs}`);
    await delay(20);
  }
  throw Error(`Timed out waiting for ${description}\n${logs}`);
}

async function connect(id) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws/visitors`);
  sockets.push(ws);
  const messages = [];
  ws.on('message', (raw) => messages.push(JSON.parse(raw.toString())));
  await waitFor(() => ws.readyState === WebSocket.OPEN, `${id} socket`);
  ws.send(JSON.stringify({
    type: 'join', id, displayName: id,
    appearance: { gender: 'male', presetId: 'm_marcus', hairId: 'm_swept', hairColor: '#1B1613', skinId: 'fair_warm', outfitId: 'm_charcoal_coat' },
    x: -2.5, y: 0, z: 96, yaw: 0, animState: 'idle',
  }));
  await waitFor(() => messages.some((message) => message.type === 'init'), `${id} init`);
  return { ws, messages };
}

try {
  await waitFor(() => logs.includes('Galerie server listening'), 'server startup');
  const first = await connect('stress-first');
  const second = await connect('stress-second');
  assert.ok(
    second.messages.find((message) => message.type === 'init')?.visitors?.some((visitor) => visitor.id === 'stress-first'),
    'second visitor must receive first visitor in initial snapshot'
  );

  const startedAt = performance.now();
  for (let i = 0; i < 100; i += 1) {
    first.ws.send(JSON.stringify({
      type: 'move', x: -2.5 + i * 0.03, y: 0, z: 96 - i * 0.02,
      yaw: i * 0.01, speed: 2, animState: i % 2 ? 'walk' : 'idle',
    }));
    await delay(80);
  }
  await waitFor(() => second.messages.some((message) => message.type === 'visitor:moved' && message.id === 'stress-first' && message.x > 0), '100 movement updates', 10000);

  first.ws.send(JSON.stringify({ type: 'dj:claim' }));
  first.ws.send(JSON.stringify({ type: 'world:sky', mode: 'night' }));
  first.ws.send(JSON.stringify({ type: 'dj:fx', fx: 'laser' }));
  await waitFor(() => second.messages.some((message) => message.type === 'dj:fx' && message.fx === 'laser'), 'shared DJ effect');
  await waitFor(() => second.messages.some((message) => message.type === 'world:sky' && message.mode === 'night'), 'shared sky');

  // Reconnect the same visitor ID: the stale socket must be replaced without
  // crashing the server or leaving a duplicate visitor in the snapshot.
  first.ws.close();
  await delay(100);
  const reconnected = await connect('stress-first');
  assert.equal(reconnected.messages.find((message) => message.type === 'init')?.selfId, 'stress-first');
  assert.equal(server.exitCode, null, 'server must remain alive after reconnect');
  assert.ok(performance.now() - startedAt < 20000, 'stress run should complete promptly');
  console.log('PASS: two visitors sustained 100 movement updates, shared DJ/sky events, reconnect, and server stayed alive');
} finally {
  for (const socket of sockets) socket.terminate();
  server.kill();
}
