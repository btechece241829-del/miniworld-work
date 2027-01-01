import { useState } from 'react';
import { Music, Trash2, Upload } from 'lucide-react';
import { mimeFromName, removeAllSongs, removeSongs, uploadSong, useMusicLibrary } from '../lib/musicLibrary';
import { SONG_GENRES, type SongGenre } from '../types/music';

export function AdminMusicManager({ unlocked }: { unlocked: boolean }) {
  const { songs, builtins, libraryError } = useMusicLibrary();
  const groups = new Map<string, { id: string; title: string; artist: string; bpm: number; builtin: boolean; ids: string[]; verified: boolean }>();
  for (const s of songs) {
    const key = s.fingerprint ? 'audio:' + s.fingerprint : 'title:' + s.title.trim().toLowerCase();
    const group = groups.get(key);
    if (group) group.ids.push(s.id);
    else groups.set(key, { ...s, builtin: false, ids: [s.id], verified: Boolean(s.fingerprint) });
  }
  const library = [...groups.values(), ...builtins.map(s => ({ ...s, builtin: true, ids: [s.id], verified: true }))];
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState('');
  const [artist, setArtist] = useState('');
  const [genre, setGenre] = useState<SongGenre>('Other');
  const [bpm, setBpm] = useState(124);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [deleting, setDeleting] = useState<string | null>(null);
  const [keeping, setKeeping] = useState<string | null>(null);
  const [duplicateWarning, setDuplicateWarning] = useState(false);
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    if (!file || !unlocked) return;
    if (songs.some(s => s.title.trim().toLowerCase() === title.trim().toLowerCase())) {
      setDuplicateWarning(true); setMessage(''); return;
    }
    setDuplicateWarning(false);
    if (!mimeFromName(file.name) || file.size > 100 * 1024 * 1024) {
      setMessage('Choose an MP3, WAV, OGG, M4A, FLAC or AAC file under 100 MB.'); return;
    }
    setBusy(true); setMessage('');
    try {
      const { song: saved, duplicate } = await uploadSong(file, { title, artist, genre, bpm });
      setFile(null); setTitle(''); setArtist('');
      form.reset();
      setMessage(duplicate ? `“${saved.title}” is already in the library. No duplicate was added.` : `Saved “${saved.title}” to the library. It is available in DJ booth → Library.`);
    } catch (err) { setMessage(err instanceof Error ? err.message : 'Upload failed.'); }
    finally { setBusy(false); }
  }
  async function confirmDelete(ids: string[]) {
    setBusy(true); setMessage('');
    try { await removeSongs(ids); setDeleting(null); setMessage('Song removed.'); }
    catch (err) { setMessage(err instanceof Error ? err.message : 'Deletion failed.'); }
    finally { setBusy(false); }
  }
  async function keepOne(ids: string[]) {
    setBusy(true); setMessage('');
    try { await removeSongs(ids.slice(1)); setKeeping(null); setMessage('Duplicate copies removed. One copy was kept.'); }
    catch (err) { setMessage(err instanceof Error ? err.message : 'Could not remove duplicate copies.'); }
    finally { setBusy(false); }
  }
  async function confirmDeleteAll() {
    setBusy(true); setMessage('');
    try { await removeAllSongs(); setDeleting(null); setMessage('All songs removed from the library.'); }
    catch (err) { setMessage(err instanceof Error ? err.message : 'Deletion failed.'); }
    finally { setBusy(false); }
  }
  const field = 'w-full rounded border border-[#8d7960]/40 bg-transparent px-3 py-2 text-sm';
  return <section className="space-y-5 text-sm">
    <div><h3 className="font-serif text-2xl">Music library</h3>
      <p className="mt-1 text-xs opacity-70">Manage built-in and uploaded songs. Removals persist on the server.</p></div>
    {libraryError && <p role="alert" className="border border-red-500/50 p-3">{libraryError}{' '}
      {['localhost', '127.0.0.1'].includes(window.location.hostname) && <a className="underline" href="http://localhost:3190">Open the updated local app</a>}</p>}
      {!unlocked ? <p className="border border-[#b58b55]/40 p-3">Unlock Master Admin above to upload or delete songs.</p> :
      <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
        <label className="sm:col-span-2">Audio file
          <input type="file" required accept=".mp3,.wav,.ogg,.m4a,.flac,.aac,audio/*" className={field}
            onChange={e => { const f = e.target.files?.[0] ?? null; setFile(f); setDuplicateWarning(false); setMessage(''); if (f && !title) setTitle(f.name.replace(/\.[^.]+$/, '')); }} />
        </label>
        <label>Song title<input required maxLength={120} value={title} onChange={e => { setTitle(e.target.value); setDuplicateWarning(false); }} className={field} /></label>
        <label>Artist<input maxLength={120} value={artist} onChange={e => setArtist(e.target.value)} className={field} /></label>
        <label>Genre<select value={genre} onChange={e => setGenre(e.target.value as SongGenre)} className={field}>
          {SONG_GENRES.map(g => <option key={g}>{g}</option>)}</select></label>
        <label>BPM<input type="number" min={40} max={240} required value={bpm} onChange={e => setBpm(Number(e.target.value))} className={field} /></label>
        <button type="submit" disabled={busy || !file} className="flex items-center justify-center gap-2 bg-[#78350F] px-4 py-2 text-white disabled:opacity-50 sm:col-span-2"><Upload size={16} /> {busy ? 'Saving song…' : 'Save song'}</button>
        {duplicateWarning && <div className="border border-[#b58b55]/50 p-3 sm:col-span-2">
          <p>This title is already in the library. Use the existing song, or enter a different title for a different recording.</p>
        </div>}
      </form>}
    {message && <p role="status" className="border border-[#b58b55]/50 p-3">{message}</p>}
    <div className="space-y-2"><div className="flex flex-wrap items-center justify-between gap-2">
      <h4 className="font-semibold">All songs ({library.length})</h4>
      {unlocked && library.length > 0 && <button disabled={busy} onClick={() => setDeleting('ALL')} className="text-red-500">Remove all music</button>}
    </div>
      {deleting === 'ALL' && <div className="border border-red-500/50 p-3">
        <p>Remove every built-in and uploaded song? Uploaded files will be deleted permanently.</p>
        <div className="mt-2 flex gap-4"><button disabled={busy} className="text-red-500" onClick={() => void confirmDeleteAll()}>Confirm remove all</button>
          <button onClick={() => setDeleting(null)}>Cancel</button></div>
      </div>}
      {library.length === 0 && <p className="opacity-60">The music library is empty.</p>}
      {library.map(s => <div key={s.id} className="flex flex-wrap items-center gap-3 border-b border-[#8d7960]/25 py-2">
        <Music size={16} /><span className="min-w-0 flex-1"><b>{s.title}</b><small className="block opacity-65">{s.artist} · {s.bpm} BPM · {s.builtin ? 'Built-in' : 'Uploaded'}{s.ids.length > 1 && ` · ${s.ids.length} ${s.verified ? 'identical copies' : 'same-title entries'}`}</small></span>
        {unlocked && keeping === s.id ? <>
          <small>Keep the {s.bpm} BPM entry and remove {s.ids.length - 1} identical copies?</small>
          <button disabled={busy} onClick={() => void keepOne(s.ids)} className="text-red-500">Confirm keep one</button>
          <button onClick={() => setKeeping(null)}>Cancel</button>
        </> : unlocked && (deleting === s.id ? <>
          <button disabled={busy} onClick={() => void confirmDelete(s.ids)} className="text-red-500">Confirm delete {s.ids.length > 1 ? `all ${s.ids.length} copies` : ''}</button>
          <button onClick={() => setDeleting(null)}>Cancel</button>
        </> : <>
          {s.verified && s.ids.length > 1 && <button disabled={busy} onClick={() => setKeeping(s.id)} className="underline">Keep one</button>}
          <button aria-label={'Delete ' + s.title} onClick={() => setDeleting(s.id)} className="text-red-500"><Trash2 size={16} /></button>
        </>)}
      </div>)}
    </div>
  </section>;
}
