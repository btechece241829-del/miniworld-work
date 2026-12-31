import { useEffect, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Headphones,
  Pause,
  Play,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { Artwork, MuseumRoom } from '../types/museum';
import { MuseumFrame } from './MuseumFrame';
import { ambientAudio, audioGuide } from '../lib/audioGuide';

interface GuidedTourProps {
  artworks: Artwork[];
  rooms: MuseumRoom[];
  onClose: () => void;
}

export function GuidedTour({ artworks, rooms, onClose }: GuidedTourProps) {
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [intervalSec, setIntervalSec] = useState<5 | 8 | 12>(8);
  const [musicOn, setMusicOn] = useState(ambientAudio.isPlaying());
  const [speakingId, setSpeakingId] = useState<string | null>(audioGuide.getSpeakingId());

  useEffect(() => audioGuide.subscribe((id) => setSpeakingId(id)), []);
  useEffect(() => () => audioGuide.stop(), []);

  const current = artworks[index];
  const room = rooms.find((r) => r.id === current?.roomId);

  useEffect(() => {
    if (!playing || artworks.length <= 1) return;
    const timer = window.setInterval(() => {
      setIndex((prev) => (prev + 1) % artworks.length);
    }, intervalSec * 1000);
    return () => window.clearInterval(timer);
  }, [playing, intervalSec, artworks.length]);

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowRight') setIndex((prev) => (prev + 1) % artworks.length);
      if (e.key === 'ArrowLeft') setIndex((prev) => (prev - 1 + artworks.length) % artworks.length);
      if (e.key === ' ') {
        e.preventDefault();
        setPlaying((p) => !p);
      }
    };
    window.addEventListener('keydown', handleKey);
    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', handleKey);
      document.body.style.overflow = originalOverflow;
    };
  }, [onClose, artworks.length]);

  if (!current) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Guided Exhibition Tour"
      className="fixed inset-0 z-50 flex flex-col justify-between bg-[#12110F] text-[#F5F1E8]"
    >
      {/* Top Quiet Controls */}
      <div className="flex h-16 items-center justify-between gap-4 border-b border-[#F5F1E8]/10 px-6 sm:px-10">
        <div className="flex items-center gap-3 text-xs text-[#B3AA9C]">
          <span className="font-mono tabular-nums">
            {index + 1} / {artworks.length}
          </span>
          {room && (
            <>
              <span aria-hidden="true">·</span>
              <span>{room.code}: {room.title}</span>
            </>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setMusicOn(ambientAudio.toggle())}
            className={`inline-flex h-9 items-center gap-1.5 border px-3 text-xs font-medium cursor-pointer ${
              musicOn
                ? 'border-[#D4A373] bg-[#D4A373] text-[#141311]'
                : 'border-[#F5F1E8]/15 text-[#F5F1E8] hover:bg-[#F5F1E8]/10'
            }`}
          >
            {musicOn ? (
              <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <VolumeX className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span className="hidden sm:inline">{musicOn ? 'Music On' : 'Music'}</span>
          </button>

          {audioGuide.isSupported() && current && (
            <button
              type="button"
              onClick={() => audioGuide.speakArtwork(current, room?.title)}
              className={`inline-flex h-9 items-center gap-1.5 border px-3 text-xs font-medium cursor-pointer ${
                speakingId === current.id
                  ? 'border-[#D4A373] bg-[#D4A373] text-[#141311]'
                  : 'border-[#F5F1E8]/15 text-[#F5F1E8] hover:bg-[#F5F1E8]/10'
              }`}
            >
              <Headphones className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">
                {speakingId === current.id ? 'Stop Guide' : 'Listen'}
              </span>
            </button>
          )}

          <div className="hidden md:flex items-center gap-1 border border-[#F5F1E8]/15 p-0.5 text-xs">
            {([5, 8, 12] as const).map((sec) => (
              <button
                key={sec}
                type="button"
                onClick={() => setIntervalSec(sec)}
                className={`px-2 py-1 tabular-nums transition-colors cursor-pointer ${
                  intervalSec === sec
                    ? 'bg-[#F5F1E8] text-[#141311]'
                    : 'text-[#B3AA9C] hover:text-[#F5F1E8]'
                }`}
              >
                {sec}s
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setPlaying((p) => !p)}
            aria-label={playing ? 'Pause tour' : 'Resume tour'}
            className="inline-flex h-9 items-center gap-1.5 border border-[#F5F1E8]/15 px-3 text-xs font-medium text-[#F5F1E8] hover:bg-[#F5F1E8]/10 cursor-pointer"
          >
            {playing ? (
              <>
                <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                Pause
              </>
            ) : (
              <>
                <Play className="h-3.5 w-3.5" aria-hidden="true" />
                Resume
              </>
            )}
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label="Exit guided tour"
            className="inline-flex h-9 w-9 items-center justify-center border border-[#F5F1E8]/15 text-[#F5F1E8] hover:bg-[#F5F1E8]/10 cursor-pointer"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Main Spotlighted Artwork */}
      <div className="relative flex flex-1 min-h-0 items-center justify-center museum-wall-light px-6 py-8 sm:px-16">
        <button
          type="button"
          onClick={() => setIndex((prev) => (prev - 1 + artworks.length) % artworks.length)}
          aria-label="Previous slide"
          className="absolute left-4 sm:left-8 top-1/2 -translate-y-1/2 flex h-11 w-11 items-center justify-center border border-[#F5F1E8]/15 text-[#F5F1E8] hover:bg-[#F5F1E8]/10 cursor-pointer"
        >
          <ChevronLeft className="h-5 w-5" aria-hidden="true" />
        </button>

        <div key={current.id} className="max-w-4xl animate-[fadeIn_0.45s_ease-out]">
          <MuseumFrame
            src={current.imageUrl}
            alt={current.title}
            frameStyle={current.frameStyle}
            matStyle={current.matStyle}
            size="lightbox"
            priority
            imgClassName="max-h-[58vh] sm:max-h-[62vh] w-auto object-contain"
          />
        </div>

        <button
          type="button"
          onClick={() => setIndex((prev) => (prev + 1) % artworks.length)}
          aria-label="Next slide"
          className="absolute right-4 sm:right-8 top-1/2 -translate-y-1/2 flex h-11 w-11 items-center justify-center border border-[#F5F1E8]/15 text-[#F5F1E8] hover:bg-[#F5F1E8]/10 cursor-pointer"
        >
          <ChevronRight className="h-5 w-5" aria-hidden="true" />
        </button>
      </div>

      {/* Bottom Plaque Caption */}
      <div className="border-t border-[#F5F1E8]/10 bg-[#0D0C0A] px-6 py-6 sm:px-10">
        <div className="mx-auto flex max-w-4xl flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="font-mono text-[11px] tabular-nums tracking-[0.16em] text-[#D4A373]">
              {current.accessionNumber}
            </p>
            <h2 className="mt-1 font-serif text-2xl sm:text-3xl text-[#F5F1E8]">
              {current.title}
            </h2>
            {current.story && (
              <p className="mt-1.5 max-w-2xl text-sm text-[#B3AA9C] line-clamp-2">
                {current.story}
              </p>
            )}
          </div>
          <p className="shrink-0 text-xs text-[#9E9486] tabular-nums">
            {current.location} · {current.year}
          </p>
        </div>

        {/* Slide Index Bar */}
        <div className="mx-auto mt-5 flex max-w-4xl items-center gap-1.5">
          {artworks.map((art, i) => (
            <button
              key={art.id}
              type="button"
              onClick={() => setIndex(i)}
              aria-label={`Jump to ${art.title}`}
              className="group flex-1 py-1.5 cursor-pointer"
            >
              <span
                className={`block h-[2px] w-full transition-colors ${
                  i === index
                    ? 'bg-[#D4A373]'
                    : 'bg-[#F5F1E8]/18 group-hover:bg-[#F5F1E8]/40'
                }`}
              />
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
