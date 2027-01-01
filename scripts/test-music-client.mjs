import assert from 'node:assert/strict';
import { verifyAdminPin } from '../src/lib/adminAuth.ts';
import { getDJTrack, uploadSong } from '../src/lib/musicLibrary.ts';

const song = { id: 'song-test', title: 'Test', artist: 'Test', genre: 'House', bpm: 124,
  audioUrl: '/api/music/song-test/audio', createdAt: new Date().toISOString() };
let calls = [];
globalThis.fetch = async (url, options) => {
  calls.push(String(url));
  if (url === '/api/admin/verify') return Response.json({ ok: true, token: 'test-token' });
  if (String(url).startsWith('/api/music?')) return Response.json({ song }, { status: 201 });
  throw Error('Unexpected request');
};
assert.equal((await verifyAdminPin('test')).ok, true);
const { song: saved } = await uploadSong(new File(['test'], 'test.mp3'), song);
assert.equal(saved.id, song.id);
assert.equal(getDJTrack(song.id)?.title, song.title);
assert.equal(calls.length, 2);
console.log('PASS: confirmed upload immediately updates the client library');
