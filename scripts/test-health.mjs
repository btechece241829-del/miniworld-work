import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';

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

try {
  const deadline = Date.now() + 15000;
  let response;
  while (Date.now() < deadline) {
    try {
      response = await fetch(`http://127.0.0.1:${port}/api/health`, { cache: 'no-store' });
      if (response.ok) break;
    } catch {
      // The listener may still be starting.
    }
    await delay(50);
  }
  assert.ok(response?.ok, `health endpoint did not become ready\n${logs}`);
  const health = await response.json();
  assert.equal(health.ok, true);
  assert.equal(health.status, 'healthy');
  assert.equal(health.environment, 'production');
  assert.equal(typeof health.connections, 'number');
  assert.equal(typeof health.uptimeSeconds, 'number');
  assert.equal(typeof health.memoryMb, 'number');
  assert.match(health.timestamp, /^\d{4}-\d{2}-\d{2}T/);
  assert.equal(server.exitCode, null);
  server.kill('SIGTERM');
  await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error(`server did not shut down cleanly\n${logs}`)), 5000);
    server.once('exit', (code, signal) => {
      clearTimeout(timeout);
      // Windows may report SIGTERM instead of the handler's zero exit code;
      // both indicate that the child released the port and terminated.
      assert.ok(code === 0 || signal === 'SIGTERM', `unexpected shutdown result ${code} (${signal})`);
      resolve();
    });
  });
  console.log('PASS: production health reports status, sockets, uptime, memory, and timestamp');
} finally {
  if (server.exitCode === null) server.kill();
}
