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
  const first = await connect('sky-test-first');
  assert.equal(first.init.skyMode, 'auto');
  const second = await connect('sky-test-second');
  first.ws.send(JSON.stringify({ type: 'world:sky', mode: 'night' }));
  await waitFor(() => first.messages.find((message) => message.type === 'world:sky' && message.mode === 'night'), 'sender sky update');
  await waitFor(() => second.messages.find((message) => message.type === 'world:sky' && message.mode === 'night'), 'other visitor sky update');
  const late = await connect('sky-test-late');
  assert.equal(late.init.skyMode, 'night', 'new visitors must receive the current shared sky mode');
  console.log('PASS: sky mode is authoritative and synchronized for current and new visitors');
} finally {
  for (const ws of sockets) ws.terminate();
  server.kill();
}

