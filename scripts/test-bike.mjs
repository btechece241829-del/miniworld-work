import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import WebSocket from 'ws';
const { DEFAULT_MALE_APPEARANCE } = await import('../src/types/visitor.ts?bike-test');

const port = await new Promise((resolve, reject) => {
  const s = createServer(); s.once('error', reject); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); });
});
const server = spawn(process.execPath, ['--import', 'tsx', 'scripts/start.mjs'], { env: { ...process.env, PORT: String(port), NODE_ENV: 'production' }, stdio: ['ignore', 'pipe', 'pipe'] });
let logs = ''; server.stdout.on('data', (x) => { logs += x; }); server.stderr.on('data', (x) => { logs += x; });
const sockets = [];
const wait = async (fn) => { const end = Date.now() + 12000; while (Date.now() < end) { if (fn()) return; await delay(20); } throw new Error(`timeout\n${logs}`); };
async function join(id) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws/visitors`, { origin: 'http://127.0.0.1' }); sockets.push(ws); const messages = []; ws.on('message', (d) => messages.push(JSON.parse(d.toString())));
  await wait(() => ws.readyState === WebSocket.OPEN);
  ws.send(JSON.stringify({ type: 'join', id, displayName: id, appearance: DEFAULT_MALE_APPEARANCE, x: 0, y: 0, z: 96, yaw: 0, animState: 'idle' }));
  await wait(() => messages.some((m) => m.type === 'init')); return { ws, messages };
}
try {
  await wait(() => logs.includes('Galerie server listening'));
  const a = await join('bike-test-a1'); const b = await join('car-test-b1'); const c = await join('bike-test-c1');
  a.ws.send(JSON.stringify({ type: 'bike:enter', role: 'driver' }));
  b.ws.send(JSON.stringify({ type: 'vehicle:enter', role: 'driver' }));
  await wait(() => a.messages.some((m) => m.type === 'bike:entered' && m.role === 'driver'));
  await wait(() => b.messages.some((m) => m.type === 'vehicle:entered' && m.role === 'driver'));
  c.ws.send(JSON.stringify({ type: 'bike:enter', role: 'passenger' }));
  await wait(() => c.messages.some((m) => m.type === 'bike:entered' && m.role === 'passenger'));
  b.ws.send(JSON.stringify({ type: 'vehicle:sync', x: 4, z: 90, yaw: 0, speed: 3, steer: 0, headlightsOn: true }));
  a.ws.send(JSON.stringify({ type: 'bike:sync', x: 14, z: 98, yaw: 0, speed: 4, steer: 0, headlightsOn: true }));
  await wait(() => a.messages.some((m) => m.type === 'vehicle:state' && m.vehicle?.x === 4));
  await wait(() => b.messages.some((m) => m.type === 'bike:state' && m.vehicle?.x === 14));
  console.log('PASS: car and independent two-seat superbike operate simultaneously');
} finally { for (const s of sockets) s.terminate(); server.kill(); }
