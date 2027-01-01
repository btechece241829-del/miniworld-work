import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import WebSocket from 'ws';

const firstDocument = await import('../src/types/visitor.ts?document=first');
const secondDocument = await import('../src/types/visitor.ts?document=second');
const firstId = firstDocument.getOrCreateVisitorSessionId();
const secondId = secondDocument.getOrCreateVisitorSessionId();
assert.equal(firstDocument.getOrCreateVisitorSessionId(), firstId);
assert.notEqual(firstId, secondId, 'Separate documents must have separate visitor IDs');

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
server.stdout.on('data', chunk => { logs += chunk; });
server.stderr.on('data', chunk => { logs += chunk; });
const sockets = [];
async function waitFor(check, description) {
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    const result = check();
    if (result) return result;
    if (server.exitCode !== null) throw Error('Server exited: ' + logs);
    await delay(25);
  }
  throw Error('Timed out waiting for ' + description + '\n' + logs);
}
async function connect(id, name) {
  // Simulate an Apache page on the default HTTP port forwarding WebSockets to
  // a different Node port: the hostname is trusted even when ports differ.
  const socket = new WebSocket('ws://127.0.0.1:' + port + '/ws/visitors', {
    origin: 'http://127.0.0.1',
  });
  sockets.push(socket);
  const messages = [];
  socket.on('message', data => messages.push(JSON.parse(data.toString())));
  socket.on('error', error => { logs += String(error); });
  await waitFor(() => socket.readyState === WebSocket.OPEN, 'socket open');
  socket.send(JSON.stringify({
    type: 'join', id, displayName: name,
    appearance: firstDocument.DEFAULT_MALE_APPEARANCE,
    x: -2.5, y: 0, z: 96, yaw: 0, animState: 'idle',
  }));
  const init = await waitFor(() => messages.find(m => m.type === 'init'), 'visitor init');
  assert.equal(init.selfId, id);
  return { socket, messages, init };
}
try {
  await waitFor(() => logs.includes('Galerie server listening'), 'server startup');
  const first = await connect(firstId, 'First');
  const second = await connect(secondId, 'Second');
  assert.ok(second.init.visitors.some(v => v.id === firstId), 'Second visitor sees first');
  await waitFor(() => first.messages.find(m => m.type === 'visitor:joined' && m.visitor.id === secondId), 'first sees second');
  first.socket.send(JSON.stringify({ type: 'move', x: 4, y: 0, z: 90, yaw: 0, speed: 2, animState: 'walk' }));
  const move = await waitFor(() => second.messages.find(m => m.type === 'visitor:moved' && m.id === firstId), 'movement sync');
  assert.equal(move.x, 4);
  assert.equal(first.socket.readyState, WebSocket.OPEN);
  assert.equal(second.socket.readyState, WebSocket.OPEN);
  first.socket.close();
  await waitFor(() => second.messages.find(m => m.type === 'visitor:left' && m.id === firstId), 'visitor leave');
  console.log('PASS: separate visitor IDs, mutual join, movement sync and leave');
} finally {
  for (const socket of sockets) socket.terminate();
  server.kill();
}
