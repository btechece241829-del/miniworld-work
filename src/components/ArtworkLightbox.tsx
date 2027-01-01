import { useEffect, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Edit3,
  Headphones,
  Lock,
  Star,
  Trash2,
  Unlock,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { Artwork, FrameStyle, MatStyle, MuseumRoom } from '../types/museum';
import { MuseumFrame } from './MuseumFrame';
import { audioGuide } from '../lib/audioGuide';
import { setupAdminPin, useAdminAuth, verifyAdminPin } from '../lib/adminAuth';

interface ArtworkLightboxProps {
  artwork: Artwork;
  room?: MuseumRoom;
  totalCount: number;
  currentIndex: number;
  onClose: () => void;
  onPrev: () => void;
  onNext: () => void;
  onUpdateFrame: (artworkId: string, frameStyle: FrameStyle, matStyle: MatStyle) => void;
  onToggleFeatured: (artworkId: string) => void;
  onEdit: (artwork: Artwork) => void;
  onDelete: (artworkId: string) => void;
}

const FRAME_OPTIONS: { value: FrameStyle; label: string }[] = [
  { value: 'oak', label: 'Oak' },
  { value: 'ebony', label: 'Ebony' },
  { value: 'brass', label: 'Brass' },
  { value: 'frameless', label: 'Frameless' },
];

const MAT_OPTIONS: { value: MatStyle; label: string }[] = [
  { value: 'generous', label: 'Wide' },
  { value: 'slim', label: 'Slim' },
  { value: 'none', label: 'None' },
];

export function ArtworkLightbox({
  artwork,
  room,
  totalCount,
  currentIndex,
  onClose,
  onPrev,
  onNext,
  onUpdateFrame,
  onToggleFeatured,
  onEdit,
  onDelete,
}: ArtworkLightboxProps) {
  const [zoomed, setZoomed] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [speakingId, setSpeakingId] = useState<string | null>(audioGuide.getSpeakingId());
  const adminAuth = useAdminAuth();
  const adminUnlocked = adminAuth.unlocked;
  const [pinInput, setPinInput] = useState('');
  const [pinBusy, setPinBusy] = useState(false);
  const [pinError, setPinError] = useState<string | null>(null);

  const handleUnlockAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setPinError(null);
    setPinBusy(true);
    try {
      const result = adminAuth.configured
        ? await verifyAdminPin(pinInput)
        : await setupAdminPin(pinInput);
      if (!result.ok) {
        setPinError(result.error || 'Incorrect Master Admin PIN.');
        return;
      }
      setPinInput('');
    } finally {
      setPinBusy(false);
    }
  };

  useEffect(() => audioGuide.subscribe((id) => setSpeakingId(id)), []);

  useEffect(() => () => audioGuide.stop(), []);

  useEffect(() => {
    setZoomed(false);
    setConfirmDelete(false);
  }, [artwork.id]);

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') {
        if (e.key === 'Escape') onClose();
        return;
      }
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowLeft') onPrev();
      if (e.key === 'ArrowRight') onNext();
    };
    window.addEventListener('keydown', handleKey);
    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', handleKey);
      document.body.style.overflow = originalOverflow;
    };
  }, [onClose, onPrev, onNext]);

  const cameraLine = [
    artwork.cameraMeta?.camera,
    artwork.cameraMeta?.lens,
    artwork.cameraMeta?.aperture,
    artwork.cameraMeta?.shutter,
    artwork.cameraMeta?.iso,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Viewing ${artwork.title}`}
      className="fixed inset-0 z-50 flex flex-col bg-[#F4F0E8] text-[#1C1917] dark:bg-[#11100E] dark:text-[#F5F1E8]"
    >
      {/* Top Bar */}
      <div className="flex h-16 shrink-0 items-center justify-between gap-4 border-b border-[#1C1917]/10 px-5 sm:px-8 dark:border-[#F5F1E8]/10">
        <div className="flex items-center gap-3 text-xs text-[#5C554C] dark:text-[#B3AA9C] min-w-0">
          <span className="font-mono tabular-nums whitespace-nowrap">
            {currentIndex + 1} / {totalCount}
          </span>
          {room && (
            <>
              <span aria-hidden="true">·</span>
              <span className="truncate">{room.code}: {room.title}</span>
            </>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setZoomed((z) => !z)}
            className="inline-flex h-9 items-center gap-2 border border-[#1C1917]/15 px-3 text-xs font-medium text-[#1C1917] transition-colors hover:bg-[#1C1917]/5 cursor-pointer dark:border-[#F5F1E8]/15 dark:text-[#F5F1E8] dark:hover:bg-[#F5F1E8]/10"
          >
            {zoomed ? (
              <>
                <ZoomOut className="h-3.5 w-3.5" aria-hidden="true" />
                Fit
              </>
            ) : (
              <>
                <ZoomIn className="h-3.5 w-3.5" aria-hidden="true" />
                Inspect
              </>
            )}
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close viewing room"
            className="inline-flex h-9 w-9 items-center justify-center border border-[#1C1917]/15 text-[#1C1917] transition-colors hover:bg-[#1C1917]/5 cursor-pointer dark:border-[#F5F1E8]/15 dark:text-[#F5F1E8] dark:hover:bg-[#F5F1E8]/10"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Main Split: Viewing Wall & Accession Plaque */}
      <div className="grid flex-1 min-h-0 grid-cols-1 lg:grid-cols-[minmax(0,1fr)_390px]">
        {/* Artwork Wall Stage */}
        <div className="relative flex min-h-[360px] flex-1 items-center justify-center overflow-auto museum-wall-light bg-[#ECE7DD] p-6 sm:p-10 lg:p-14 dark:bg-[#181613]">
          <button
            type="button"
            onClick={onPrev}
            aria-label="Previous photograph"
            className="absolute left-4 top-1/2 z-20 -translate-y-1/2 flex h-11 w-11 items-center justify-center border border-[#1C1917]/15 bg-[#FAF7F2]/90 text-[#1C1917] transition-colors hover:bg-[#1C1917] hover:text-[#FAF7F2] cursor-pointer dark:border-[#F5F1E8]/15 dark:bg-[#1E1B17]/90 dark:text-[#F5F1E8] dark:hover:bg-[#F5F1E8] dark:hover:text-[#141311]"
          >
            <ChevronLeft className="h-5 w-5" aria-hidden="true" />
          </button>

          <div
            className={`relative z-10 transition-transform duration-300 ease-out ${
              zoomed ? 'scale-150 cursor-zoom-out my-20' : 'max-w-full cursor-zoom-in'
            }`}
            onClick={() => setZoomed((z) => !z)}
          >
            <MuseumFrame
              src={artwork.imageUrl}
              alt={artwork.title}
              frameStyle={artwork.frameStyle}
              matStyle={artwork.matStyle}
              size="lightbox"
              priority
              imgClassName="max-h-[62vh] lg:max-h-[70vh] w-auto object-contain"
            />
          </div>

          <button
            type="button"
            onClick={onNext}
            aria-label="Next photograph"
            className="absolute right-4 top-1/2 z-20 -translate-y-1/2 flex h-11 w-11 items-center justify-center border border-[#1C1917]/15 bg-[#FAF7F2]/90 text-[#1C1917] transition-colors hover:bg-[#1C1917] hover:text-[#FAF7F2] cursor-pointer dark:border-[#F5F1E8]/15 dark:bg-[#1E1B17]/90 dark:text-[#F5F1E8] dark:hover:bg-[#F5F1E8] dark:hover:text-[#141311]"
          >
            <ChevronRight className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        {/* Right Accession Plaque Sidebar */}
        <aside className="gallery-scroll flex flex-col justify-between overflow-y-auto border-t border-[#1C1917]/10 bg-[#FAF7F2] p-6 sm:p-8 lg:border-l lg:border-t-0 dark:border-[#F5F1E8]/10 dark:bg-[#151310]">
          <div>
            <p className="font-mono text-[11px] tabular-nums tracking-[0.16em] text-[#78350F] dark:text-[#D4A373]">
              {artwork.accessionNumber}
            </p>
            <h2 className="mt-2 font-serif text-3xl sm:text-[34px] font-normal leading-[1.12] text-[#1C1917] dark:text-[#F5F1E8]">
              {artwork.title}
            </h2>
            <p className="mt-2 text-sm text-[#5C554C] dark:text-[#B3AA9C]">
              {artwork.photographer} · <span className="tabular-nums">{artwork.year}</span>
            </p>

            {artwork.story && (
              <p className="mt-6 text-sm leading-[1.75] text-[#2F2A25] dark:text-[#DBD4C8]">
                {artwork.story}
              </p>
            )}

            {/* Accession Metadata Definition List */}
            <dl className="mt-7 divide-y divide-[#1C1917]/10 border-y border-[#1C1917]/10 text-xs dark:divide-[#F5F1E8]/10 dark:border-[#F5F1E8]/10">
              <div className="flex justify-between gap-4 py-3">
                <dt className="text-[#6B6257] dark:text-[#9E9486]">Exhibition Wing</dt>
                <dd className="text-right font-medium text-[#1C1917] dark:text-[#F5F1E8]">
                  {room ? `${room.code}: ${room.title}` : 'Unassigned'}
                </dd>
              </div>
              {artwork.location && (
                <div className="flex justify-between gap-4 py-3">
                  <dt className="text-[#6B6257] dark:text-[#9E9486]">Location</dt>
                  <dd className="text-right text-[#1C1917] dark:text-[#F5F1E8]">
                    {artwork.location}
                  </dd>
                </div>
              )}
              {artwork.dateTaken && (
                <div className="flex justify-between gap-4 py-3">
                  <dt className="text-[#6B6257] dark:text-[#9E9486]">Date</dt>
                  <dd className="text-right text-[#1C1917] dark:text-[#F5F1E8] tabular-nums">
                    {artwork.dateTaken}
                  </dd>
                </div>
              )}
              {artwork.medium && (
                <div className="flex justify-between gap-4 py-3">
                  <dt className="text-[#6B6257] dark:text-[#9E9486]">Medium</dt>
                  <dd className="text-right text-[#1C1917] dark:text-[#F5F1E8]">
                    {artwork.medium}
                  </dd>
                </div>
              )}
              {artwork.dimensions && (
                <div className="flex justify-between gap-4 py-3">
                  <dt className="text-[#6B6257] dark:text-[#9E9486]">Edition Size</dt>
                  <dd className="text-right font-mono tabular-nums text-[#1C1917] dark:text-[#F5F1E8]">
                    {artwork.dimensions}
                  </dd>
                </div>
              )}
              {cameraLine && (
                <div className="flex flex-col gap-1 py-3">
                  <dt className="text-[#6B6257] dark:text-[#9E9486]">Camera Notes</dt>
                  <dd className="font-mono text-[11px] tabular-nums text-[#1C1917] dark:text-[#F5F1E8]">
                    {cameraLine}
                  </dd>
                </div>
              )}
            </dl>

            {/* Live Frame & Mat Controls (Admin Only) */}
            <div className="mt-6 space-y-4">
              <div>
                <p className="mb-2 flex items-center justify-between text-xs text-[#6B6257] dark:text-[#9E9486]">
                  <span>Frame Finish</span>
                  {!adminUnlocked && (
                    <span className="inline-flex items-center gap-1 text-[10px]">
                      <Lock className="h-3 w-3 text-[#78350F] dark:text-[#D4A373]" aria-hidden="true" />
                      Locked
                    </span>
                  )}
                </p>
                <div className="grid grid-cols-4 gap-1.5">
                  {FRAME_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      disabled={!adminUnlocked}
                      onClick={() => onUpdateFrame(artwork.id, opt.value, artwork.matStyle)}
                      className={`py-1.5 text-xs font-medium border transition-colors ${
                        adminUnlocked ? 'cursor-pointer' : 'opacity-65 cursor-not-allowed'
                      } ${
                        artwork.frameStyle === opt.value
                          ? 'border-[#1C1917] bg-[#1C1917] text-[#F7F4EE] dark:border-[#F5F1E8] dark:bg-[#F5F1E8] dark:text-[#141311]'
                          : 'border-[#1C1917]/15 text-[#5C554C] hover:border-[#1C1917]/40 dark:border-[#F5F1E8]/15 dark:text-[#B3AA9C] dark:hover:border-[#F5F1E8]/40'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <p className="mb-2 flex items-center justify-between text-xs text-[#6B6257] dark:text-[#9E9486]">
                  <span>Mat Border</span>
                  {!adminUnlocked && (
                    <span className="inline-flex items-center gap-1 text-[10px]">
                      <Lock className="h-3 w-3 text-[#78350F] dark:text-[#D4A373]" aria-hidden="true" />
                      Locked
                    </span>
                  )}
                </p>
                <div className="grid grid-cols-3 gap-1.5">
                  {MAT_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      disabled={!adminUnlocked}
                      onClick={() => onUpdateFrame(artwork.id, artwork.frameStyle, opt.value)}
                      className={`py-1.5 text-xs font-medium border transition-colors ${
                        adminUnlocked ? 'cursor-pointer' : 'opacity-65 cursor-not-allowed'
                      } ${
                        artwork.matStyle === opt.value
                          ? 'border-[#1C1917] bg-[#1C1917] text-[#F7F4EE] dark:border-[#F5F1E8] dark:bg-[#F5F1E8] dark:text-[#141311]'
                          : 'border-[#1C1917]/15 text-[#5C554C] hover:border-[#1C1917]/40 dark:border-[#F5F1E8]/15 dark:text-[#B3AA9C] dark:hover:border-[#F5F1E8]/40'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Curation Actions */}
          <div className="mt-8 border-t border-[#1C1917]/10 pt-5 dark:border-[#F5F1E8]/10">
            {audioGuide.isSupported() && (
              <button
                type="button"
                onClick={() => audioGuide.speakArtwork(artwork, room?.title)}
                className={`mb-3 inline-flex w-full items-center justify-center gap-2 border px-4 py-2 text-xs font-medium transition-colors cursor-pointer ${
                  speakingId === artwork.id
                    ? 'border-[#78350F] bg-[#78350F] text-[#FAF7F2] dark:border-[#D4A373] dark:bg-[#D4A373] dark:text-[#141311]'
                    : 'border-[#1C1917]/15 text-[#1C1917] hover:bg-[#1C1917]/5 dark:border-[#F5F1E8]/15 dark:text-[#F5F1E8] dark:hover:bg-[#F5F1E8]/10'
                }`}
              >
                <Headphones className="h-3.5 w-3.5" aria-hidden="true" />
                {speakingId === artwork.id ? 'Stop Audio Guide' : 'Listen to Audio Guide'}
              </button>
            )}

            {!adminUnlocked ? (
              <form
                onSubmit={(e) => void handleUnlockAdmin(e)}
                className="space-y-2.5 border border-[#1C1917]/12 bg-[#F2EEE6]/60 p-3.5 text-xs dark:border-[#F5F1E8]/12 dark:bg-[#1A1714]"
              >
                <div className="flex items-start gap-2 text-[#5C554C] dark:text-[#B3AA9C]">
                  <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#78350F] dark:text-[#D4A373]" aria-hidden="true" />
                  <span>This photograph is locked. Only the Master Admin can change or remove it.</span>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="password"
                    inputMode="numeric"
                    value={pinInput}
                    onChange={(e) => {
                      setPinInput(e.target.value);
                      if (pinError) setPinError(null);
                    }}
                    placeholder={adminAuth.configured ? 'Admin PIN' : 'Set Admin PIN'}
                    aria-label="Master Admin PIN"
                    className="min-w-0 flex-1 border border-[#1C1917]/18 bg-[#FDFBF7] px-2.5 py-1.5 text-xs focus:border-[#78350F] focus:outline-none dark:border-[#F5F1E8]/18 dark:bg-[#141311]"
                  />
                  <button
                    type="submit"
                    disabled={pinBusy || !pinInput.trim()}
                    className="inline-flex h-8 shrink-0 items-center gap-1.5 bg-[#1C1917] px-3 text-xs font-medium text-[#FAF7F2] hover:bg-[#78350F] disabled:opacity-50 cursor-pointer dark:bg-[#D4A373] dark:text-[#141311] dark:hover:bg-[#E6BE8E]"
                  >
                    <Unlock className="h-3.5 w-3.5" aria-hidden="true" />
                    {adminAuth.configured ? 'Unlock' : 'Set'}
                  </button>
                </div>
                {pinError && <p className="text-[11px] text-red-700 dark:text-red-400">{pinError}</p>}
              </form>
            ) : (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onEdit(artwork)}
                    className="inline-flex flex-1 items-center justify-center gap-2 bg-[#1C1917] px-4 py-2.5 text-xs font-medium text-[#F7F4EE] transition-colors hover:bg-[#78350F] cursor-pointer dark:bg-[#F5F1E8] dark:text-[#141311] dark:hover:bg-[#D4A373]"
                  >
                    <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                    Edit Plaque
                  </button>
                  <button
                    type="button"
                    onClick={() => onToggleFeatured(artwork.id)}
                    title={artwork.featured ? 'Remove from highlights' : 'Highlight in exhibition'}
                    className={`inline-flex items-center justify-center gap-1.5 border px-3.5 py-2.5 text-xs font-medium transition-colors cursor-pointer ${
                      artwork.featured
                        ? 'border-[#78350F] bg-[#78350F]/10 text-[#78350F] dark:border-[#D4A373] dark:bg-[#D4A373]/15 dark:text-[#D4A373]'
                        : 'border-[#1C1917]/15 text-[#5C554C] hover:border-[#1C1917]/40 dark:border-[#F5F1E8]/15 dark:text-[#B3AA9C]'
                    }`}
                  >
                    <Star className={`h-3.5 w-3.5 ${artwork.featured ? 'fill-current' : ''}`} aria-hidden="true" />
                    {artwork.featured ? 'Highlighted' : 'Highlight'}
                  </button>
                </div>

                {!confirmDelete ? (
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(true)}
                    className="mt-3 inline-flex items-center gap-1.5 text-xs text-[#6B6257] hover:text-red-700 transition-colors cursor-pointer dark:text-[#9E9486] dark:hover:text-red-400"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    Remove from gallery
                  </button>
                ) : (
                  <div className="mt-3 flex items-center justify-between gap-3 border border-red-800/25 bg-red-50/70 px-3 py-2 text-xs dark:border-red-400/30 dark:bg-red-950/30">
                    <span className="text-red-900 dark:text-red-200">Remove this work?</span>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => setConfirmDelete(false)}
                        className="font-medium text-[#5C554C] hover:text-[#1C1917] cursor-pointer dark:text-[#B3AA9C]"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={() => onDelete(artwork.id)}
                        className="bg-red-800 px-2.5 py-1 font-medium text-white hover:bg-red-900 cursor-pointer dark:bg-red-700"
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
