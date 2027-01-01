import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import * as THREE from 'three';
import WebSocket from 'ws';
const { DEFAULT_MALE_APPEARANCE } = await import('../src/types/visitor.ts?bike-test');
const { stepSuperbikePhysics } = await import('../src/museum3d/superbikePhysics.ts?bike-test');
const {
  aimTwoBoneLimb,
  bikeDismountWorldPosition,
  bikeLocalPointToWorld,
  SUPERBIKE_RIDER_POINTS,
} = await import('../src/museum3d/superbikeRiderAttachments.ts?bike-test');

const transformedSeat = bikeLocalPointToWorld(
  { x: 12, z: 7, yaw: Math.PI / 2 },
  SUPERBIKE_RIDER_POINTS.driverSeat
);
assert.ok(Math.abs(transformedSeat.x - 12.22) < 1e-8, 'seat anchor must rotate into bike world space');
assert.ok(Math.abs(transformedSeat.z - 7) < 1e-8, 'seat anchor must preserve the world transform');
const transformedExit = bikeDismountWorldPosition(
  { x: 12, z: 7, yaw: Math.PI / 2 },
  -1
);
assert.ok(Math.abs(transformedExit.x - 12) < 1e-8, 'bike exit must use the motorcycle transform');
assert.ok(Math.abs(transformedExit.z - 8.35) < 1e-8, 'bike exit must be beside the motorcycle');

const riderRoot = new THREE.Group();
riderRoot.position.set(4, 2, -3);
riderRoot.rotation.y = 0.6;
const upperLimb = new THREE.Group();
const lowerLimb = new THREE.Group();
const wrist = new THREE.Group();
const handTarget = new THREE.Group();
lowerLimb.position.y = -0.285;
wrist.position.y = -0.238;
lowerLimb.add(wrist);
upperLimb.add(lowerLimb);
riderRoot.add(upperLimb, handTarget);
handTarget.position.set(0.12, -0.2, -0.25);
assert.ok(
  aimTwoBoneLimb(upperLimb, lowerLimb, handTarget, 0.285, 0.238, 1),
  'rider arm IK must solve a reachable handlebar target'
);
riderRoot.updateWorldMatrix(true, true);
assert.ok(
  wrist.getWorldPosition(new THREE.Vector3()).distanceTo(handTarget.getWorldPosition(new THREE.Vector3())) < 1e-5,
  'rider wrist must reach its world-space handlebar anchor'
);

const idleControls = {
  accelerate: false,
  reverse: false,
  steer: 0,
  emergencyBrake: false,
  boost: false,
  engineOn: true,
};
const emptyBike = {
  x: 0,
  z: 0,
  yaw: 0,
  speed: 0,
  steering: 0,
  wheelRotation: 0,
  brakeOn: false,
};
const unobstructed = () => false;
let bike = stepSuperbikePhysics(
  emptyBike,
  { ...idleControls, accelerate: true },
  0.05,
  unobstructed
);
assert.ok(bike.speed > 0 && bike.z < 0 && bike.wheelRotation > 0, 'throttle must move forward and roll the wheels');
const coasting = stepSuperbikePhysics(bike, idleControls, 0.05, unobstructed);
assert.ok(coasting.speed < bike.speed && coasting.speed > 0, 'releasing throttle must decelerate smoothly');

let twentyMeterRide = { ...emptyBike };
let riddenDistance = 0;
for (let frame = 0; frame < 200 && riddenDistance < 20; frame += 1) {
  const next = stepSuperbikePhysics(twentyMeterRide, { ...idleControls, accelerate: true }, 0.05, unobstructed);
  riddenDistance += Math.hypot(next.x - twentyMeterRide.x, next.z - twentyMeterRide.z);
  twentyMeterRide = next;
}
assert.ok(riddenDistance >= 20, 'the bike must ride at least 20 metres under throttle');

bike = { ...emptyBike, speed: 8 };
const braking = stepSuperbikePhysics(bike, { ...idleControls, reverse: true }, 0.05, unobstructed);
assert.ok(braking.speed > 0 && braking.speed < bike.speed && braking.brakeOn, 'reverse input must brake before reversing');
for (let frame = 0; frame < 30 && bike.speed >= 0; frame += 1) {
  bike = stepSuperbikePhysics(bike, { ...idleControls, reverse: true }, 0.05, unobstructed);
}
assert.ok(bike.speed < 0, 'reverse input must eventually move the bike backward');

bike = stepSuperbikePhysics(
  { ...emptyBike, speed: 8 },
  { ...idleControls, emergencyBrake: true },
  0.05,
  unobstructed
);
assert.ok(bike.speed > 0 && bike.speed < 8 && bike.brakeOn, 'emergency brake must decelerate without reversing');

bike = { ...emptyBike };
for (let frame = 0; frame < 80; frame += 1) {
  bike = stepSuperbikePhysics(bike, { ...idleControls, accelerate: true, boost: true }, 0.05, unobstructed);
}
assert.ok(bike.speed <= 22 && bike.speed > 21.9, 'boost speed must be smoothly capped');

bike = stepSuperbikePhysics(
  { ...emptyBike, speed: 8 },
  { ...idleControls, steer: 1 },
  0.05,
  unobstructed
);
assert.ok(bike.yaw > 0 && bike.x < 0, 'left steering must turn the bike to the left');

const blocked = stepSuperbikePhysics(
  { ...emptyBike, speed: 5 },
  idleControls,
  0.05,
  () => true
);
assert.equal(blocked.x, 0, 'collision must prevent tunnelling');
assert.equal(blocked.wheelRotation, 0, 'blocked wheels must not rotate without movement');
assert.ok(blocked.speed < 5 && blocked.brakeOn, 'collision must smoothly slow the bike');
console.log('PASS: rider anchors, limb IK, acceleration, coast, reverse, braking, boost, steering, and collision');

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

  for (let cycle = 0; cycle < 5; cycle += 1) {
    const parked = { x: 14.25 + cycle * 1.25, z: 97.5 + cycle * 0.4, yaw: cycle * 0.12 };
    a.ws.send(JSON.stringify({ type: 'bike:exit', ...parked }));
    await wait(() => a.messages.some((m) =>
      m.type === 'bike:state' &&
      m.vehicle?.driverId === null &&
      m.vehicle?.x === parked.x &&
      m.vehicle?.z === parked.z &&
      m.vehicle?.yaw === parked.yaw
    ));
    assert.ok(
      a.messages.some((m) => m.type === 'bike:state' && m.vehicle?.driverId === null && m.vehicle?.x === parked.x),
      'dismount must preserve the exact parked world position'
    );

    if (cycle < 4) {
      a.ws.send(JSON.stringify({ type: 'bike:enter', role: 'driver' }));
      await wait(() => a.messages.some((m) =>
        m.type === 'bike:entered' &&
        m.role === 'driver' &&
        m.vehicle?.x === parked.x &&
        m.vehicle?.z === parked.z &&
        m.vehicle?.yaw === parked.yaw
      ));
    }
  }
  console.log('PASS: five mount/dismount cycles preserve the exact bike transform');
} finally { for (const s of sockets) s.terminate(); server.kill(); }
