import { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, Disc3, Lightbulb, ListMusic, Radio, SlidersHorizontal, X } from 'lucide-react';
import { djAudio } from '../lib/djAudio';
import { getDJTrack, uniqueSongs, useMusicLibrary } from '../lib/musicLibrary';
import { festivalLighting, useFestivalLighting, type LightMode } from '../lib/festivalLighting';
import type { DJQueueItem } from '../types/festival';
import './dj-dock.css';

export interface FestivalModalProps {
  currentTrackId: string; isPlaying: boolean; controllerName: string | null; controllerId: string | null;
  selfId: string | null; audioMode: 'shared' | 'personal'; queue: DJQueueItem[];
  onClose: () => void; onPlayTrack: (id: string, bpm: number) => void; onTogglePlay: () => void;
  onClaimControl: () => void; onReleaseControl: () => void; onSetVolume: (vol: number) => void;
  onSetBass: (bass: number) => void; onToggleAudioMode: () => void; onRequestTrack: (id: string) => void;
  onSeek: (seconds: number) => void; onTriggerFx: (fx: 'airhorn' | 'laser' | 'drop' | 'wash') => void;
}
export function FestivalModal(props: FestivalModalProps) {
  const { currentTrackId, isPlaying, controllerName, controllerId, selfId, audioMode, queue, onClose } = props;
  const { songs, builtins } = useMusicLibrary();
  const tracks = [...builtins, ...uniqueSongs(songs)];
  const track = getDJTrack(currentTrackId);
  const [tab, setTab] = useState<'mixer' | 'lights' | 'library' | 'queue'>('mixer');
  const [collapsed, setCollapsed] = useState(false);
  const [volume, setVolume] = useState(() => Math.round(djAudio.getLevels().volume * 100));
  const [bass, setBass] = useState(() => Math.round(djAudio.getLevels().bass * 100));
  const lighting = useFestivalLighting();
  const [signal, setSignal] = useState(false);
  const [position, setPosition] = useState({ seconds: 0, duration: 0 });
  const seeking = useRef<number | null>(null);
  useEffect(() => {
    const update = () => {
      if (seeking.current !== null) return;
      const p = djAudio.getPlaybackPosition();
      setSignal(djAudio.getAudioFeatures().active);
      setPosition({ seconds: p.seconds, duration: p.duration });
    };
    update();
    const timer = window.setInterval(update, 250);
    return () => window.clearInterval(timer);
  }, [currentTrackId]);
  const commitSeek = () => {
    if (seeking.current === null) return;
    props.onSeek(seeking.current);
    seeking.current = null;
  };
  const timeLabel = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  useEffect(() => {
    const escape = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', escape);
    return () => window.removeEventListener('keydown', escape);
  }, [onClose]);
  useEffect(() => { if (document.pointerLockElement) document.exitPointerLock(); }, []);
  const slider = (label: string, value: number, max: number, change: (v: number) => void) =>
    <label className="dj-slider"><span>{label}<b>{value}%</b></span>
      <input type="range" min={0} max={max} value={value} onChange={e => change(Number(e.target.value))}
        onPointerUp={e => e.currentTarget.blur()} /></label>;
  return <aside className="dj-dock" aria-label="DJ controls">
    <header className="dj-dock-header">
      <div><Radio size={17} /><strong>DJ booth</strong><span className={isPlaying ? 'dj-on' : 'dj-off'}>{isPlaying ? 'Playing' : 'Paused'}</span></div>
      <button onClick={() => setCollapsed(!collapsed)} aria-label={collapsed ? 'Expand DJ controls' : 'Collapse DJ controls'}>{collapsed ? <ChevronDown size={17} /> : <ChevronUp size={17} />}</button>
      <button onClick={onClose} aria-label="Close DJ controls"><X size={17} /></button>
    </header>
    {!collapsed && <>
      <div className="dj-tabs">
        {(['mixer', 'lights', 'library', 'queue'] as const).map(t => <button key={t} className={tab === t ? 'selected' : ''} onClick={() => setTab(t)}>
          {t === 'mixer' ? <SlidersHorizontal size={14} /> : t === 'lights' ? <Lightbulb size={14} /> : t === 'library' ? <ListMusic size={14} /> : <Disc3 size={14} />}
          {t === 'queue' ? 'Queue' : t[0].toUpperCase() + t.slice(1)}
        </button>)}
      </div>
      <div className="dj-dock-body">
        {tab === 'mixer' && <>
          <div className="dj-now"><small>Current track</small><strong>{track?.title ?? 'No track selected'}</strong>
            <span>{track?.artist ?? '—'} · {track?.bpm ?? '—'} BPM{track?.audioUrl ? ' · repeats' : ''}</span></div>
          <div className="dj-actions">
            <button className="dj-primary" disabled={!track} onClick={props.onTogglePlay}>{isPlaying ? 'Pause' : 'Play'}</button>
            {isPlaying && track && <button onClick={() => djAudio.enableListening()}>Listen locally</button>}
          </div>
          <label className="dj-slider"><span>Playback position <b>{timeLabel(position.seconds)} / {timeLabel(position.duration)}</b></span>
            <input type="range" aria-label="Playback position" min={0} max={position.duration || 1} step={0.1}
              disabled={!track || !position.duration} value={Math.min(position.seconds, position.duration)}
              onChange={e => { const seconds = Number(e.target.value); seeking.current = seconds; setPosition(p => ({ ...p, seconds })); }}
              onPointerUp={e => { commitSeek(); e.currentTarget.blur(); }} onKeyUp={commitSeek} onBlur={commitSeek} />
          </label>
          <section className="dj-section"><h4>Audio output</h4>
            {slider('Volume', volume, 100, v => { setVolume(v); props.onSetVolume(v / 100); })}
            {slider('Bass', bass, 200, v => { setBass(v); props.onSetBass(v / 100); })}
          </section>
          <div className="dj-actions">
            <button onClick={controllerId === selfId && selfId ? props.onReleaseControl : props.onClaimControl}
              disabled={Boolean(controllerId && controllerId !== selfId)}>{controllerId === selfId && selfId ? 'Release booth' : controllerName ? 'In use' : 'Take booth'}</button>
            <button onClick={props.onToggleAudioMode}>{audioMode === 'shared' ? 'Shared speakers' : 'Personal mix'}</button>
          </div>
          <p className="dj-hint">DJ audio is audible only inside the festival plaza.</p>
          <details className="dj-section"><summary>Sound effects</summary>
            <div className="dj-fx">{(['airhorn', 'laser', 'drop', 'wash'] as const).map(fx =>
              <button key={fx} onClick={() => props.onTriggerFx(fx)}>{fx}</button>)}</div>
          </details>
        </>}
        {tab === 'lights' && <>
          <section className="dj-section"><h4>Stage lighting</h4>
            <p className="dj-hint">{!isPlaying ? 'Music paused · ambient scene' : signal ? 'Audio spectrum connected' : 'BPM pulse · enable local audio for spectrum'}</p>
            <div className="dj-light-modes">{(['sync', 'ambient', 'off'] as LightMode[]).map(mode =>
              <button key={mode} className={lighting.mode === mode ? 'selected' : ''} onClick={() => festivalLighting.setMode(mode)}>
                {mode === 'sync' ? 'Song sync' : mode === 'ambient' ? 'Ambient' : 'Off'}</button>)}</div>
            {slider('Light intensity', Math.round(lighting.intensity * 100), 150, v => festivalLighting.setIntensity(v / 100))}
          </section>
          <section className="dj-section"><h4>Light cues</h4>
            <div className="dj-light-modes">
              <button onClick={() => festivalLighting.cue('sweep')}>Spot sweep</button>
              <button onClick={() => festivalLighting.cue('swell')}>Bass swell</button>
              <button onClick={() => festivalLighting.cue('color')}>Color wash</button>
            </div>
            <p className="dj-hint">Cues run for four seconds in your view.</p>
          </section>
          {isPlaying && <button onClick={() => djAudio.enableListening()}>Listen locally</button>}
        </>}
        {tab === 'library' && <div className="dj-list">{!tracks.length && <p>No songs in the library.</p>}{tracks.map(t => <div key={t.id}>
          <span><b>{t.title}</b><small>{t.artist} · {t.bpm} BPM</small></span>
          <button onClick={() => props.onRequestTrack(t.id)}>Request</button>
          <button onClick={() => props.onPlayTrack(t.id, t.bpm)}>{currentTrackId === t.id && isPlaying ? 'Playing' : 'Play'}</button>
        </div>)}</div>}
        {tab === 'queue' && <div className="dj-list">{queue.length ? queue.map(q => <div key={q.requestId}>
          <span><b>{q.title}</b><small>Requested by {q.requestedBy}</small></span></div>) : <p>No song requests yet.</p>}</div>}
      </div>
      <footer>WASD to move · Drag the world to look</footer>
    </>}
  </aside>;
}
