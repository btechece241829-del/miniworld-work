import fs from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { SONG_GENRES, type UploadedSong, type SongGenre } from '../types/music.ts';
import { BUILTIN_SONGS } from '../types/builtinMusic.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const directory = path.resolve(process.env.MUSIC_STORAGE_DIR || path.join(process.env.MUSEUM_STORAGE_DIR || path.join(root, 'storage'), 'music'));
const manifest = path.join(directory, 'songs.json');
const hiddenManifest = path.join(directory, 'removed-builtins.json');
export const MAX_SONG_BYTES = 100 * 1024 * 1024;
export const SONG_MIME_EXT: Record<string, string> = {
  'audio/mpeg': 'mp3', 'audio/mp3': 'mp3', 'audio/wav': 'wav', 'audio/x-wav': 'wav',
  'audio/wave': 'wav', 'audio/ogg': 'ogg', 'audio/mp4': 'm4a', 'audio/x-m4a': 'm4a',
  'audio/flac': 'flac', 'audio/x-flac': 'flac', 'audio/aac': 'aac',
};
type RecordSong = UploadedSong & { fileName: string; mime: string };
let chain: Promise<unknown> = Promise.resolve();
const fingerprints = new Map<string, Promise<string>>();
function fingerprintFile(fileName: string): Promise<string> {
  let digest = fingerprints.get(fileName);
  if (!digest) {
    digest = (async () => {
      const hash = crypto.createHash('sha256');
      for await (const chunk of createReadStream(path.join(directory, fileName))) hash.update(chunk);
      return hash.digest('hex');
    })();
    fingerprints.set(fileName, digest);
    void digest.catch(() => fingerprints.delete(fileName));
  }
  return digest;
}
async function publicSongWithFingerprint(song: RecordSong): Promise<UploadedSong> {
  const fingerprint = song.fingerprint ?? await fingerprintFile(song.fileName).catch(() => undefined);
  return { ...publicSong(song), fingerprint };
}
function writeSerial<T>(fn: () => Promise<T>): Promise<T> {
  const next = chain.then(fn, fn);
  chain = next.catch(() => {});
  return next;
}
async function readSongs(): Promise<RecordSong[]> {
  try {
    const data: unknown = JSON.parse(await fs.readFile(manifest, 'utf8'));
    if (!Array.isArray(data)) throw new Error('Song library is invalid.');
    return data as RecordSong[];
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw e;
  }
}
async function saveSongs(songs: RecordSong[]) {
  await fs.mkdir(directory, { recursive: true });
  const temp = manifest + '.' + crypto.randomUUID() + '.tmp';
  await fs.writeFile(temp, JSON.stringify(songs, null, 2));
  await fs.rename(temp, manifest);
}
function publicSong({ fileName: _file, mime: _mime, ...song }: RecordSong): UploadedSong { return song; }
export async function listSongs(): Promise<UploadedSong[]> {
  return Promise.all((await readSongs()).map(publicSongWithFingerprint));
}
async function removedBuiltins(): Promise<string[]> {
  try {
    const ids: unknown = JSON.parse(await fs.readFile(hiddenManifest, 'utf8'));
    if (!Array.isArray(ids) || !ids.every(id => typeof id === 'string')) throw new Error('Built-in library is invalid.');
    return ids;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw e;
  }
}
async function saveRemovedBuiltins(ids: string[]) {
  await fs.mkdir(directory, { recursive: true });
  const temp = hiddenManifest + '.' + crypto.randomUUID() + '.tmp';
  await fs.writeFile(temp, JSON.stringify(ids));
  await fs.rename(temp, hiddenManifest);
}
export async function listBuiltinSongs() {
  const removed = new Set(await removedBuiltins());
  return BUILTIN_SONGS.filter(song => !removed.has(song.id));
}
export async function addSong(bytes: Buffer, mime: string, meta: { title: string; artist: string; genre: string; bpm: number }) {
  return writeSerial(async () => {
    const ext = SONG_MIME_EXT[mime];
    if (!ext || !bytes.length || bytes.length > MAX_SONG_BYTES) throw new Error('Unsupported or empty audio file.');
    const title = meta.title.trim().slice(0, 120);
    const artist = meta.artist.trim().slice(0, 120) || 'Unknown artist';
    if (!title) throw new Error('A song title is required.');
    const genre = SONG_GENRES.includes(meta.genre as SongGenre) ? meta.genre as SongGenre : 'Other';
    const bpm = Number.isFinite(meta.bpm) ? Math.max(40, Math.min(240, Math.round(meta.bpm))) : 124;
    const songs = await readSongs();
    const fingerprint = crypto.createHash('sha256').update(bytes).digest('hex');
    for (const existing of songs) {
      const known = await publicSongWithFingerprint(existing);
      if (known.fingerprint === fingerprint) return { song: known, duplicate: true };
    }
    const id = 'song-' + crypto.randomUUID();
    const fileName = id + '.' + ext;
    const song: RecordSong = { id, title, artist, genre, bpm, audioUrl: '/api/music/' + id + '/audio',
      createdAt: new Date().toISOString(), fileName, mime, fingerprint };
    await fs.mkdir(directory, { recursive: true });
    const file = path.join(directory, fileName);
    await fs.writeFile(file, bytes, { flag: 'wx' });
    try { await saveSongs([...songs, song]); }
    catch (e) { await fs.unlink(file).catch(() => {}); throw e; }
    return { song: publicSong(song), duplicate: false };
  });
}
export async function songFile(id: string) {
  const song = (await readSongs()).find(s => s.id === id);
  return song ? { path: path.join(directory, song.fileName), mime: song.mime } : null;
}
export async function deleteSong(id: string): Promise<boolean> {
  return writeSerial(async () => {
    if (BUILTIN_SONGS.some(s => s.id === id)) {
      const removed = await removedBuiltins();
      if (removed.includes(id)) return false;
      await saveRemovedBuiltins([...removed, id]);
      return true;
    }
    const songs = await readSongs();
    const song = songs.find(s => s.id === id);
    if (!song) return false;
    await saveSongs(songs.filter(s => s.id !== id));
    await fs.unlink(path.join(directory, song.fileName)).catch(() => {});
    return true;
  });
}
export async function deleteAllSongs() {
  return writeSerial(async () => {
    const songs = await readSongs();
    await saveRemovedBuiltins(BUILTIN_SONGS.map(s => s.id));
    await saveSongs([]);
    await Promise.all(songs.map(s => fs.unlink(path.join(directory, s.fileName)).catch(() => {})));
  });
}
