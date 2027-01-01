import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const temp = await mkdtemp(path.join(os.tmpdir(), 'miniworld-music-test-'));
let server;
const port = await new Promise((resolve, reject) => {
  const probe = createServer();
  probe.once('error', reject);
  probe.listen(0, '127.0.0.1', () => { const p = probe.address().port; probe.close(() => resolve(p)); });
});
const base = 'http://127.0.0.1:' + port;
async function start() {
  server = spawn(process.execPath, ['--import', 'tsx', 'scripts/start.mjs'], {
    env: { ...process.env, PORT: String(port), NODE_ENV: 'production',
      MUSEUM_STORAGE_DIR: temp, MUSIC_STORAGE_DIR: path.join(temp, 'music'), MASTER_ADMIN_PIN: '2468' },
    stdio: 'pipe',
  });
  let logs = '';
  server.stdout.on('data', d => { logs += d; });
  server.stderr.on('data', d => { logs += d; });
  for (let i = 0; i < 600; i++) {
    if (logs.includes('Galerie server listening')) return;
    if (server.exitCode !== null) throw Error(logs);
    await delay(25);
  }
  throw Error('Startup timeout ' + logs);
}
async function stop() {
  if (!server || server.exitCode !== null) return;
  const exited = new Promise(resolve => server.once('exit', resolve));
  server.kill(); await exited; server = null;
}
async function login() {
  const res = await fetch(base + '/api/admin/verify', { method: 'POST',
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pin: '2468' }) });
  assert.equal(res.status, 200); return (await res.json()).token;
}
// Silent PCM WAV fixture for file persistence testing.
const wav = Buffer.alloc(44 + 1600);
wav.write('RIFF', 0); wav.writeUInt32LE(wav.length - 8, 4); wav.write('WAVEfmt ', 8);
wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
wav.writeUInt32LE(8000, 24); wav.writeUInt32LE(16000, 28); wav.writeUInt16LE(2, 32);
wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(1600, 40);
try {
  await start();
  const token = await login();
  const overview = await fetch(base + '/api/admin/overview', {
    headers: { Authorization: 'Bearer ' + token },
  });
  assert.equal(overview.status, 200);
  const overviewData = await overview.json();
  assert.equal(overviewData.ok, true);
  assert.equal(typeof overviewData.uptimeSeconds, 'number');
  assert.equal(typeof overviewData.wheel.available, 'number');
  const initial = await (await fetch(base + '/api/music')).json();
  assert.equal(initial.builtins.length, 5);
  const removeBuiltin = await fetch(base + '/api/music/' + initial.builtins[0].id, {
    method: 'DELETE', headers: { Authorization: 'Bearer ' + token },
  });
  assert.equal(removeBuiltin.status, 200);
  const res = await fetch(base + '/api/music?title=Test%20song&artist=Test&genre=House&bpm=124', {
    method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'audio/wav' }, body: wav,
  });
  assert.equal(res.status, 201);
  const { song } = await res.json();
  const repeat = await fetch(base + '/api/music?title=Different%20title&bpm=180', {
    method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'audio/wav' }, body: wav,
  });
  assert.equal(repeat.status, 200);
  const repeated = await repeat.json();
  assert.equal(repeated.duplicate, true);
  assert.equal(repeated.song.id, song.id);
  assert.equal(repeated.song.bpm, 124);
  await stop(); await start();
  const list = await (await fetch(base + '/api/music')).json();
  assert.equal(list.builtins.length, 4);
  assert.equal(list.songs.length, 1);
  assert.equal(list.songs[0].id, song.id);
  const audio = Buffer.from(await (await fetch(base + song.audioUrl)).arrayBuffer());
  assert.deepEqual(audio, wav);
  const range = await fetch(base + song.audioUrl, { headers: { Range: 'bytes=0-43' } });
  assert.equal(range.status, 206);
  const token2 = await login();
  const removed = await fetch(base + '/api/music/' + song.id, { method: 'DELETE', headers: { Authorization: 'Bearer ' + token2 } });
  assert.equal(removed.status, 200);
  await stop(); await start();
  assert.equal((await (await fetch(base + '/api/music')).json()).songs.length, 0);
  const finalToken = await login();
  const another = await fetch(base + '/api/music?title=Second', {
    method: 'POST', headers: { Authorization: 'Bearer ' + finalToken, 'Content-Type': 'audio/wav' }, body: wav,
  });
  assert.equal(another.status, 201);
  const secondSong = (await another.json()).song;
  const clear = await fetch(base + '/api/music', { method: 'DELETE', headers: { Authorization: 'Bearer ' + finalToken } });
  assert.equal(clear.status, 200);
  await stop(); await start();
  const empty = await (await fetch(base + '/api/music')).json();
  assert.deepEqual(empty, { songs: [], builtins: [] });
  assert.equal((await fetch(base + secondSong.audioUrl)).status, 404);
  console.log('PASS: upload, streaming, individual and bulk removal persist across restarts');
} finally {
  await stop();
  if (path.dirname(temp) !== os.tmpdir() || !path.basename(temp).startsWith('miniworld-music-test-')) throw Error('Unexpected temporary path');
  await rm(temp, { recursive: true, force: true });
}
