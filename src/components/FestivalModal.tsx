import { useState } from 'react';
import { INITIAL_DJ_PLAYLIST, djAudio } from '../lib/djAudio';
import { DJQueueItem } from '../types/festival';

interface FestivalModalProps {
  currentTrackId: string;
  isPlaying: boolean;
  controllerName: string | null;
  selfId: string | null;
  audioMode: 'shared' | 'personal';
  queue: DJQueueItem[];
  onClose: () => void;
  onPlayTrack: (trackId: string, bpm: number) => void;
  onTogglePlay: () => void;
  onClaimControl: () => void;
  onReleaseControl: () => void;
  onSetVolume: (vol: number) => void;
  onSetBass: (bass: number) => void;
  onToggleAudioMode: () => void;
  onRequestTrack: (trackId: string) => void;
}

export function FestivalModal({
  currentTrackId,
  isPlaying,
  controllerName,
  selfId,
  audioMode,
  queue,
  onClose,
  onPlayTrack,
  onTogglePlay,
  onClaimControl,
  onReleaseControl,
  onSetVolume,
  onSetBass,
  onToggleAudioMode,
  onRequestTrack,
}: FestivalModalProps) {
  const [activeTab, setActiveTab] = useState<'decks' | 'playlist' | 'queue'>('decks');
  const [volumeVal, setVolumeVal] = useState(80);
  const [bassVal, setBassVal] = useState(100);
  const [crossfaderVal, setCrossfaderVal] = useState(50);

  const currentTrack = INITIAL_DJ_PLAYLIST.find((t) => t.id === currentTrackId) ?? INITIAL_DJ_PLAYLIST[0];

  const handleVolumeChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const v = Number(e.target.value);
    setVolumeVal(v);
    onSetVolume(v / 100);
  };

  const handleBassChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const b = Number(e.target.value);
    setBassVal(b);
    onSetBass(b / 100);
  };

  const handleCrossfaderChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const cf = Number(e.target.value);
    setCrossfaderVal(cf);
    djAudio.setCrossfader(cf / 100);
  };

  const handleSfx = (kind: 'airhorn' | 'laser' | 'drop' | 'wash') => {
    djAudio.triggerSoundEffect(kind);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/88 p-4">
      <div className="w-full max-w-4xl rounded-2xl border border-[#C8A068]/30 bg-[#12141A] shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/10 px-6 py-4 bg-[#181B22]">
          <div className="flex items-center space-x-3">
            <span className="flex h-3 w-3 rounded-full bg-[#00E5FF] animate-pulse" />
            <div>
              <h2 className="font-serif text-xl font-semibold text-[#F5F1E8]">Open-Air DJ Festival Console</h2>
              <div className="flex items-center space-x-2 mt-0.5">
                <span className="text-xs text-[#9DA6B2]">
                  Booth: <span className="text-[#00E5FF] font-medium">{controllerName ?? 'Autonomous Resident DJ'}</span>
                </span>
                <span className="text-xs text-white/30">·</span>
                <button
                  onClick={onToggleAudioMode}
                  className="text-xs text-[#C8A068] hover:underline flex items-center space-x-1"
                >
                  <span>Mode: {audioMode === 'shared' ? 'Shared Virtual Speakers' : 'Personal Headphones'}</span>
                </button>
              </div>
            </div>
          </div>
          <div className="flex items-center space-x-3">
            {controllerName ? (
              <button
                onClick={onReleaseControl}
                className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-1.5 text-xs font-medium text-red-300 hover:bg-red-500/20 transition-all"
              >
                Release DJ Booth
              </button>
            ) : (
              <button
                onClick={onClaimControl}
                className="rounded-lg border border-[#00E5FF]/40 bg-[#00E5FF]/10 px-3 py-1.5 text-xs font-medium text-[#00E5FF] hover:bg-[#00E5FF]/20 transition-all"
              >
                Take DJ Controls
              </button>
            )}
            <button
              onClick={onClose}
              className="rounded-lg bg-white/10 px-3 py-1.5 text-xs font-medium text-[#F5F1E8] hover:bg-white/20 transition-all"
            >
              Close
            </button>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="flex border-b border-white/10 bg-[#151821] px-6">
          {(['decks', 'playlist', 'queue'] as const).map((tab) => (
            <button
              key={tab}
              onClick={() => setActiveTab(tab)}
              className={`px-6 py-3 text-sm font-medium capitalize tracking-wide transition-all border-b-2 ${
                activeTab === tab
                  ? 'border-[#00E5FF] text-[#00E5FF]'
                  : 'border-transparent text-[#9DA6B2] hover:text-[#F5F1E8]'
              }`}
            >
              {tab === 'decks' ? 'Dual-Deck Mixer & FX' : tab === 'playlist' ? 'Festival Playlist' : `Song Queue (${queue.length})`}
            </button>
          ))}
        </div>

        {/* Tab Content */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {activeTab === 'decks' && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {/* Deck A */}
                <div className="rounded-xl border border-white/10 bg-[#1A1D26] p-5 flex flex-col justify-between">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-semibold uppercase tracking-wider text-[#00E5FF]">Deck A (Active)</span>
                    <span className="text-xs text-[#9DA6B2]">{currentTrack.bpm} BPM</span>
                  </div>
                  <div className="text-center py-5">
                    <h3 className="font-serif text-lg font-bold text-[#F5F1E8] truncate">{currentTrack.title}</h3>
                    <p className="text-sm text-[#9DA6B2] mt-1">{currentTrack.artist}</p>
                    <div className="mt-3 inline-block rounded-full bg-[#00E5FF]/10 px-3 py-0.5 text-xs text-[#00E5FF]">
                      {currentTrack.genre}
                    </div>
                  </div>
                  <div className="flex items-center justify-center pt-3 border-t border-white/10">
                    <button
                      onClick={onTogglePlay}
                      className="rounded-xl bg-[#00E5FF] px-6 py-2.5 text-xs font-bold text-black hover:bg-[#00E5FF]/80 transition-all shadow-lg"
                    >
                      {isPlaying ? 'Pause Mix' : 'Play / Mix'}
                    </button>
                  </div>
                </div>

                {/* Deck B & Master Controls */}
                <div className="rounded-xl border border-white/10 bg-[#1A1D26] p-5 flex flex-col justify-between space-y-4">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold uppercase tracking-wider text-[#C8A068]">Studio Audio DSP</span>
                    <span className="text-xs text-[#9DA6B2]">3D Spatial</span>
                  </div>

                  <div className="space-y-3">
                    <div>
                      <div className="flex justify-between text-xs text-[#9DA6B2] mb-1">
                        <span>Master Volume</span>
                        <span>{volumeVal}%</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        value={volumeVal}
                        onChange={handleVolumeChange}
                        className="w-full accent-[#00E5FF] cursor-pointer"
                      />
                    </div>

                    <div>
                      <div className="flex justify-between text-xs text-[#9DA6B2] mb-1">
                        <span>Sub Bass Intensity</span>
                        <span>{bassVal}%</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={200}
                        value={bassVal}
                        onChange={handleBassChange}
                        className="w-full accent-[#C8A068] cursor-pointer"
                      />
                    </div>

                    <div>
                      <div className="flex justify-between text-xs text-[#9DA6B2] mb-1">
                        <span>Deck A / B Crossfader</span>
                        <span>{crossfaderVal}%</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        value={crossfaderVal}
                        onChange={handleCrossfaderChange}
                        className="w-full accent-[#00E5FF] cursor-pointer"
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* Sound Effects Trigger Pads */}
              <div className="rounded-xl border border-white/10 bg-[#1A1D26] p-5">
                <span className="text-xs font-semibold uppercase tracking-wider text-[#C8A068] block mb-3">Live DJ Sound FX</span>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <button
                    onClick={() => handleSfx('airhorn')}
                    className="rounded-lg border border-yellow-500/30 bg-yellow-500/10 py-3 text-xs font-bold text-yellow-300 hover:bg-yellow-500/20 active:scale-95 transition-all"
                  >
                    Airhorn
                  </button>
                  <button
                    onClick={() => handleSfx('laser')}
                    className="rounded-lg border border-[#00E5FF]/30 bg-[#00E5FF]/10 py-3 text-xs font-bold text-[#00E5FF] hover:bg-[#00E5FF]/20 active:scale-95 transition-all"
                  >
                    Laser Sweep
                  </button>
                  <button
                    onClick={() => handleSfx('drop')}
                    className="rounded-lg border border-purple-500/30 bg-purple-500/10 py-3 text-xs font-bold text-purple-300 hover:bg-purple-500/20 active:scale-95 transition-all"
                  >
                    Bass Drop
                  </button>
                  <button
                    onClick={() => handleSfx('wash')}
                    className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 py-3 text-xs font-bold text-emerald-300 hover:bg-emerald-500/20 active:scale-95 transition-all"
                  >
                    Filter Sweep
                  </button>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'playlist' && (
            <div className="space-y-3">
              <h3 className="text-sm font-semibold text-[#F5F1E8] mb-2">Available Festival Tracks</h3>
              {INITIAL_DJ_PLAYLIST.map((track) => (
                <div
                  key={track.id}
                  className={`flex items-center justify-between rounded-xl border p-4 transition-all ${
                    currentTrackId === track.id
                      ? 'border-[#00E5FF]/50 bg-[#00E5FF]/10'
                      : 'border-white/10 bg-[#181B22] hover:bg-[#1F232D]'
                  }`}
                >
                  <div>
                    <h4 className="font-serif text-sm font-semibold text-[#F5F1E8]">{track.title}</h4>
                    <p className="text-xs text-[#9DA6B2] mt-0.5">{track.artist} · {track.genre} · {track.bpm} BPM</p>
                  </div>
                  <div className="flex items-center space-x-2">
                    <button
                      onClick={() => onRequestTrack(track.id)}
                      className="rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-xs font-medium text-[#F5F1E8] hover:bg-white/10 transition-all"
                    >
                      Request
                    </button>
                    <button
                      onClick={() => onPlayTrack(track.id, track.bpm)}
                      className="rounded-lg bg-[#00E5FF]/20 px-4 py-2 text-xs font-medium text-[#00E5FF] hover:bg-[#00E5FF]/30 transition-all"
                    >
                      {currentTrackId === track.id && isPlaying ? 'Now Playing' : 'Play Now'}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {activeTab === 'queue' && (
            <div className="space-y-4">
              <h3 className="text-sm font-semibold text-[#F5F1E8]">Shared Song Request Queue</h3>
              {queue.length === 0 ? (
                <div className="text-center py-12 text-[#9DA6B2] text-sm">
                  No upcoming requests in the queue. Select a track from the playlist and click "Request".
                </div>
              ) : (
                queue.map((item, idx) => (
                  <div key={idx} className="flex items-center justify-between rounded-xl border border-white/10 bg-[#181B22] p-4">
                    <div>
                      <h4 className="font-serif text-sm font-semibold text-[#F5F1E8]">{item.title}</h4>
                      <p className="text-xs text-[#9DA6B2] mt-0.5">Requested by {item.requestedBy}</p>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
