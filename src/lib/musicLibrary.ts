import { useEffect, useState } from 'react';
import { getAdminBearerToken } from './adminAuth';
import type { DJTrackInfo } from './djAudio';
import type { BuiltinSong } from '../types/builtinMusic';
import { BUILTIN_SONGS } from '../types/builtinMusic';
import type { UploadedSong } from '../types/music';

let songs: UploadedSong[] = [];
let builtins: BuiltinSong[] = [];
let loaded = false;
let libraryError = '';
let revision = 0;
const listeners = new Set<() => void>();
function publishLibrary() { revision++; listeners.forEach(fn => fn()); }
let pending: Promise<void> | null = null;
export function getDJTrack(id: string): DJTrackInfo | undefined {
  return songs.find(s => s.id === id) ?? builtins.find(s => s.id === id);
}
export function uniqueSongs(items: UploadedSong[]): UploadedSong[] {
  const seen = new Set<string>();
  return items.filter(song => {
    const key = song.fingerprint ? 'audio:' + song.fingerprint : 'title:' + song.title.trim().toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
export function refreshMusicLibrary(): Promise<void> {
  if (pending) return pending;
  const startedAt = revision;
  pending = fetch('/api/music', { cache: 'no-store' }).then(async res => {
    if (!res.ok) throw new Error('Could not load the song library.');
    const data = await res.json() as { songs: UploadedSong[]; builtins?: BuiltinSong[] };
    if (!Array.isArray(data.songs)) throw new Error('Invalid song library.');
    if (startedAt !== revision) return;
    songs = data.songs;
    builtins = Array.isArray(data.builtins) ? data.builtins : BUILTIN_SONGS;
    loaded = true;
    libraryError = '';
    listeners.forEach(fn => fn());
  }).catch(() => {
    libraryError = 'The music service is unavailable at this address. Open the updated app server and try again.';
    listeners.forEach(fn => fn());
  }).finally(() => { pending = null; });
  return pending;
}
export function useMusicLibrary() {
  const [current, setCurrent] = useState({ songs, builtins, loaded, libraryError });
  useEffect(() => {
    const update = () => setCurrent({ songs, builtins, loaded, libraryError });
    const reload = () => { void refreshMusicLibrary().catch(() => {}); };
    listeners.add(update);
    window.addEventListener('music-library-updated', reload);
    reload();
    return () => { listeners.delete(update); window.removeEventListener('music-library-updated', reload); };
  }, []);
  return current;
}
export async function removeAllSongs() {
  const token = getAdminBearerToken();
  if (!token) throw new Error('Unlock Master Admin first.');
  const res = await fetch('/api/music', { method: 'DELETE', headers: { Authorization: 'Bearer ' + token } });
  const data = await res.json().catch(() => ({})) as { ok?: boolean; error?: string };
  if (!res.ok || !data.ok) {
    // Older servers may support individual deletion without the bulk endpoint.
    if (res.status === 401 || res.status === 403) throw new Error('Unlock Master Admin again.');
    const current = await fetch('/api/music', { cache: 'no-store' }).then(r => r.json()) as { songs?: UploadedSong[]; builtins?: BuiltinSong[] };
    if (!Array.isArray(current.songs) || !Array.isArray(current.builtins)) {
      throw new Error('This address needs the updated music server to clear the library.');
    }
    await removeSongs([...current.songs, ...current.builtins].map(s => s.id));
  }
  songs = []; builtins = []; publishLibrary();
}
export async function uploadSong(file: File, metadata: { title: string; artist: string; genre: string; bpm: number }) {
  const token = getAdminBearerToken();
  if (!token) throw new Error('Unlock Master Admin first.');
  const params = new URLSearchParams({ ...metadata, bpm: String(metadata.bpm) });
  const res = await fetch('/api/music?' + params, {
    method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': mimeFromName(file.name) }, body: file,
  });
  const data = await res.json().catch(() => ({})) as { error?: string; song?: UploadedSong; duplicate?: boolean };
  if (!res.ok || !data.song?.id) {
    const fallback = res.status === 401 || res.status === 403 ? 'Unlock Master Admin again and retry.'
      : res.status === 413 ? 'The server rejected the file size.'
      : 'Upload was not confirmed. Check the library before retrying.';
    throw new Error(data.error || fallback);
  }
  const saved = data.song;
  songs = [saved, ...songs.filter(s => s.id !== saved.id)];
  loaded = true;
  libraryError = '';
  publishLibrary();
  return { song: saved, duplicate: Boolean(data.duplicate) };
}
export function mimeFromName(name: string) {
  const ext = name.split('.').pop()?.toLowerCase();
  return ({ mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', m4a: 'audio/mp4',
    flac: 'audio/flac', aac: 'audio/aac' } as Record<string, string>)[ext ?? ''] ?? '';
}
export async function removeSong(id: string) {
  return removeSongs([id]);
}
export async function removeSongs(ids: string[]) {
  const token = getAdminBearerToken();
  if (!token) throw new Error('Unlock Master Admin first.');
  for (const id of ids) {
    const res = await fetch('/api/music/' + encodeURIComponent(id), { method: 'DELETE', headers: { Authorization: 'Bearer ' + token } });
    const data = await res.json().catch(() => ({})) as { ok?: boolean; error?: string };
    if (!res.ok || !data.ok) throw new Error(data.error || 'The server could not delete the song. Check the app address and unlock Admin again.');
    songs = songs.filter(s => s.id !== id);
    builtins = builtins.filter(s => s.id !== id);
    publishLibrary();
  }
}
