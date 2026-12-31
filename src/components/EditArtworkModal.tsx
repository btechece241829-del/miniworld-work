import { useState } from 'react';
import { Lock, Unlock, X } from 'lucide-react';
import { Artwork, FrameStyle, MatStyle, MuseumRoom } from '../types/museum';
import { setupAdminPin, useAdminAuth, verifyAdminPin } from '../lib/adminAuth';

interface EditArtworkModalProps {
  artwork: Artwork;
  rooms: MuseumRoom[];
  onClose: () => void;
  onSave: (updated: Artwork) => void;
}

export function EditArtworkModal({ artwork, rooms, onClose, onSave }: EditArtworkModalProps) {
  const [title, setTitle] = useState(artwork.title);
  const [roomId, setRoomId] = useState(artwork.roomId);
  const [year, setYear] = useState(artwork.year);
  const [dateTaken, setDateTaken] = useState(artwork.dateTaken ?? '');
  const [location, setLocation] = useState(artwork.location);
  const [photographer, setPhotographer] = useState(artwork.photographer);
  const [medium, setMedium] = useState(artwork.medium ?? '');
  const [dimensions, setDimensions] = useState(artwork.dimensions ?? '');
  const [story, setStory] = useState(artwork.story);
  const [frameStyle, setFrameStyle] = useState<FrameStyle>(artwork.frameStyle);
  const [matStyle, setMatStyle] = useState<MatStyle>(artwork.matStyle);
  const [scale, setScale] = useState<number>(artwork.scale ?? 1.0);
  const [featured, setFeatured] = useState(artwork.featured);
  const adminAuth = useAdminAuth();
  const adminUnlocked = adminAuth.unlocked;
  const [pinInput, setPinInput] = useState('');
  const [pinBusy, setPinBusy] = useState(false);
  const [pinError, setPinError] = useState<string | null>(null);
  const [pinNotice, setPinNotice] = useState<string | null>(null);

  const handleUnlockAdmin = async () => {
    setPinError(null);
    setPinNotice(null);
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
      setPinNotice('Master Admin unlocked — resize slider is now active.');
    } finally {
      setPinBusy(false);
    }
  };
  const [camera, setCamera] = useState(artwork.cameraMeta?.camera ?? '');
  const [lens, setLens] = useState(artwork.cameraMeta?.lens ?? '');
  const [aperture, setAperture] = useState(artwork.cameraMeta?.aperture ?? '');
  const [shutter, setShutter] = useState(artwork.cameraMeta?.shutter ?? '');
  const [iso, setIso] = useState(artwork.cameraMeta?.iso ?? '');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminUnlocked) {
      setPinError('Enter the Master Admin PIN to save changes.');
      return;
    }
    const hasCamera = camera || lens || aperture || shutter || iso;
    onSave({
      ...artwork,
      title: title.trim() || 'Untitled Study',
      roomId,
      year: year.trim() || artwork.year,
      dateTaken: dateTaken.trim() || undefined,
      location: location.trim(),
      photographer: photographer.trim() || 'Personal Collection',
      medium: medium.trim() || undefined,
      dimensions: dimensions.trim() || undefined,
      story: story.trim(),
      frameStyle,
      matStyle,
      scale: adminUnlocked ? scale : artwork.scale,
      featured,
      cameraMeta: hasCamera
        ? {
            camera: camera.trim() || undefined,
            lens: lens.trim() || undefined,
            aperture: aperture.trim() || undefined,
            shutter: shutter.trim() || undefined,
            iso: iso.trim() || undefined,
          }
        : undefined,
    });
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Edit plaque for ${artwork.title}`}
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-4 sm:p-6"
    >
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col border border-[#1C1917]/15 bg-[#FAF7F2] text-[#1C1917] dark:border-[#F5F1E8]/15 dark:bg-[#181613] dark:text-[#F5F1E8]">
        <div className="flex items-center justify-between border-b border-[#1C1917]/10 px-6 py-5 dark:border-[#F5F1E8]/10">
          <div>
            <p className="font-mono text-[10px] tracking-[0.16em] text-[#78350F] dark:text-[#D4A373]">
              {artwork.accessionNumber}
            </p>
            <h2 className="mt-1 font-serif text-3xl font-normal">Edit Wall Plaque</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close edit modal"
            className="flex h-9 w-9 items-center justify-center border border-[#1C1917]/15 hover:bg-[#1C1917]/5 cursor-pointer dark:border-[#F5F1E8]/15 dark:hover:bg-[#F5F1E8]/10"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="gallery-scroll flex-1 overflow-y-auto px-6 py-6 space-y-5">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <label className="block text-xs sm:col-span-2">
              <span className="text-[#5C554C] dark:text-[#B3AA9C]">Title</span>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                required
                className="mt-1.5 w-full border border-[#1C1917]/15 bg-[#FDFBF7] px-3 py-2 text-sm focus:border-[#78350F] focus:outline-none dark:border-[#F5F1E8]/15 dark:bg-[#141311]"
              />
            </label>
            <label className="block text-xs">
              <span className="text-[#5C554C] dark:text-[#B3AA9C]">Year</span>
              <input
                type="text"
                value={year}
                onChange={(e) => setYear(e.target.value)}
                className="mt-1.5 w-full border border-[#1C1917]/15 bg-[#FDFBF7] px-3 py-2 text-sm tabular-nums focus:border-[#78350F] focus:outline-none dark:border-[#F5F1E8]/15 dark:bg-[#141311]"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="block text-xs">
              <span className="text-[#5C554C] dark:text-[#B3AA9C]">Exhibition Wing</span>
              <select
                value={roomId}
                onChange={(e) => setRoomId(e.target.value)}
                className="mt-1.5 w-full border border-[#1C1917]/15 bg-[#FDFBF7] px-3 py-2 text-sm focus:border-[#78350F] focus:outline-none dark:border-[#F5F1E8]/15 dark:bg-[#141311]"
              >
                {rooms
                  .slice()
                  .sort((a, b) => a.order - b.order)
                  .map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.code}: {r.title}
                    </option>
                  ))}
              </select>
            </label>
            <label className="block text-xs">
              <span className="text-[#5C554C] dark:text-[#B3AA9C]">Credit / Photographer</span>
              <input
                type="text"
                value={photographer}
                onChange={(e) => setPhotographer(e.target.value)}
                className="mt-1.5 w-full border border-[#1C1917]/15 bg-[#FDFBF7] px-3 py-2 text-sm focus:border-[#78350F] focus:outline-none dark:border-[#F5F1E8]/15 dark:bg-[#141311]"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="block text-xs">
              <span className="text-[#5C554C] dark:text-[#B3AA9C]">Location</span>
              <input
                type="text"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                className="mt-1.5 w-full border border-[#1C1917]/15 bg-[#FDFBF7] px-3 py-2 text-sm focus:border-[#78350F] focus:outline-none dark:border-[#F5F1E8]/15 dark:bg-[#141311]"
              />
            </label>
            <label className="block text-xs">
              <span className="text-[#5C554C] dark:text-[#B3AA9C]">Date Label</span>
              <input
                type="text"
                value={dateTaken}
                onChange={(e) => setDateTaken(e.target.value)}
                placeholder="e.g. October 2025"
                className="mt-1.5 w-full border border-[#1C1917]/15 bg-[#FDFBF7] px-3 py-2 text-sm focus:border-[#78350F] focus:outline-none dark:border-[#F5F1E8]/15 dark:bg-[#141311]"
              />
            </label>
          </div>

          <label className="block text-xs">
            <span className="text-[#5C554C] dark:text-[#B3AA9C]">Curatorial Note / Memory</span>
            <textarea
              value={story}
              onChange={(e) => setStory(e.target.value)}
              rows={3}
              placeholder="Write the story behind this photograph..."
              className="mt-1.5 w-full border border-[#1C1917]/15 bg-[#FDFBF7] px-3 py-2 text-sm leading-relaxed focus:border-[#78350F] focus:outline-none dark:border-[#F5F1E8]/15 dark:bg-[#141311]"
            />
          </label>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="block text-xs">
              <span className="text-[#5C554C] dark:text-[#B3AA9C]">Medium</span>
              <input
                type="text"
                value={medium}
                onChange={(e) => setMedium(e.target.value)}
                placeholder="e.g. Archival pigment print"
                className="mt-1.5 w-full border border-[#1C1917]/15 bg-[#FDFBF7] px-3 py-2 text-sm focus:border-[#78350F] focus:outline-none dark:border-[#F5F1E8]/15 dark:bg-[#141311]"
              />
            </label>
            <label className="block text-xs">
              <span className="text-[#5C554C] dark:text-[#B3AA9C]">Dimensions</span>
              <input
                type="text"
                value={dimensions}
                onChange={(e) => setDimensions(e.target.value)}
                placeholder="e.g. 60 × 80 cm"
                className="mt-1.5 w-full border border-[#1C1917]/15 bg-[#FDFBF7] px-3 py-2 text-sm focus:border-[#78350F] focus:outline-none dark:border-[#F5F1E8]/15 dark:bg-[#141311]"
              />
            </label>
          </div>

          <div className="grid grid-cols-2 gap-4 sm:grid-cols-2">
            <label className="block text-xs">
              <span className="text-[#5C554C] dark:text-[#B3AA9C]">Frame Finish</span>
              <select
                value={frameStyle}
                onChange={(e) => setFrameStyle(e.target.value as FrameStyle)}
                className="mt-1.5 w-full border border-[#1C1917]/15 bg-[#FDFBF7] px-3 py-2 text-sm focus:border-[#78350F] focus:outline-none dark:border-[#F5F1E8]/15 dark:bg-[#141311]"
              >
                <option value="oak">Natural Oak</option>
                <option value="ebony">Matte Ebony</option>
                <option value="brass">Brushed Brass</option>
                <option value="frameless">Gallery Frameless</option>
              </select>
            </label>
            <label className="block text-xs">
              <span className="text-[#5C554C] dark:text-[#B3AA9C]">Mat Border</span>
              <select
                value={matStyle}
                onChange={(e) => setMatStyle(e.target.value as MatStyle)}
                className="mt-1.5 w-full border border-[#1C1917]/15 bg-[#FDFBF7] px-3 py-2 text-sm focus:border-[#78350F] focus:outline-none dark:border-[#F5F1E8]/15 dark:bg-[#141311]"
              >
                <option value="generous">Wide Ivory Mat</option>
                <option value="slim">Slim Mat</option>
                <option value="none">No Mat</option>
              </select>
            </label>
          </div>

          <div className="border border-[#1C1917]/12 bg-[#F2EEE6]/55 px-4 py-3 text-xs dark:border-[#F5F1E8]/12 dark:bg-[#141311]">
            {adminUnlocked ? (
              <div className="space-y-2">
                <label className="flex flex-wrap items-center justify-between gap-3">
                  <span className="text-[#5C554C] dark:text-[#B3AA9C]">
                    Wall Photo Size (Master Admin)
                  </span>
                  <div className="flex items-center gap-3">
                    <input
                      type="range"
                      min={0.65}
                      max={1.85}
                      step={0.05}
                      value={scale}
                      onChange={(e) => setScale(Number(e.target.value))}
                      className="w-36 accent-[#78350F] dark:accent-[#D4A373]"
                    />
                    <span className="w-10 font-mono tabular-nums text-[#1C1917] dark:text-[#F5F1E8]">
                      {Math.round(scale * 100)}%
                    </span>
                  </div>
                </label>
                {pinNotice && (
                  <p className="text-[11px] text-[#78350F] dark:text-[#D4A373]">{pinNotice}</p>
                )}
              </div>
            ) : (
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[#5C554C] dark:text-[#B3AA9C]">
                  <span className="inline-flex items-center gap-2">
                    <Lock className="h-3.5 w-3.5 text-[#78350F] dark:text-[#D4A373]" aria-hidden="true" />
                    Wall Photo Size:{' '}
                    <strong className="font-mono tabular-nums text-[#1C1917] dark:text-[#F5F1E8]">
                      {Math.round((artwork.scale ?? 1.0) * 100)}%
                    </strong>{' '}
                    · Locked
                  </span>
                  <div className="flex items-center gap-2">
                    <input
                      type="password"
                      inputMode="numeric"
                      value={pinInput}
                      onChange={(e) => {
                        setPinInput(e.target.value);
                        if (pinError) setPinError(null);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          void handleUnlockAdmin();
                        }
                      }}
                      placeholder={adminAuth.configured ? 'Enter Admin PIN' : 'Set Admin PIN'}
                      aria-label="Master Admin PIN"
                      className="w-36 border border-[#1C1917]/18 bg-[#FDFBF7] px-2.5 py-1.5 text-xs focus:border-[#78350F] focus:outline-none dark:border-[#F5F1E8]/18 dark:bg-[#1B1916]"
                    />
                    <button
                      type="button"
                      disabled={pinBusy || !pinInput.trim()}
                      onClick={() => void handleUnlockAdmin()}
                      className="inline-flex h-8 items-center gap-1.5 bg-[#1C1917] px-3 text-xs font-medium text-[#FAF7F2] hover:bg-[#78350F] disabled:opacity-50 cursor-pointer dark:bg-[#D4A373] dark:text-[#141311] dark:hover:bg-[#E6BE8E]"
                    >
                      <Unlock className="h-3.5 w-3.5" aria-hidden="true" />
                      {adminAuth.configured ? 'Unlock' : 'Set & Unlock'}
                    </button>
                  </div>
                </div>
                {pinError && <p className="text-[11px] text-red-700 dark:text-red-400">{pinError}</p>}
              </div>
            )}
          </div>

          <fieldset className="border-t border-[#1C1917]/10 pt-4 dark:border-[#F5F1E8]/10">
            <legend className="text-xs text-[#5C554C] dark:text-[#B3AA9C] mb-3">
              Camera Notes (Optional)
            </legend>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
              <input
                type="text"
                value={camera}
                onChange={(e) => setCamera(e.target.value)}
                placeholder="Camera"
                className="col-span-2 border border-[#1C1917]/15 bg-[#FDFBF7] px-2.5 py-1.5 text-xs focus:border-[#78350F] focus:outline-none dark:border-[#F5F1E8]/15 dark:bg-[#141311]"
              />
              <input
                type="text"
                value={lens}
                onChange={(e) => setLens(e.target.value)}
                placeholder="Lens"
                className="border border-[#1C1917]/15 bg-[#FDFBF7] px-2.5 py-1.5 text-xs focus:border-[#78350F] focus:outline-none dark:border-[#F5F1E8]/15 dark:bg-[#141311]"
              />
              <input
                type="text"
                value={aperture}
                onChange={(e) => setAperture(e.target.value)}
                placeholder="f/8"
                className="border border-[#1C1917]/15 bg-[#FDFBF7] px-2.5 py-1.5 text-xs focus:border-[#78350F] focus:outline-none dark:border-[#F5F1E8]/15 dark:bg-[#141311]"
              />
              <input
                type="text"
                value={shutter}
                onChange={(e) => setShutter(e.target.value)}
                placeholder="1/250s"
                className="border border-[#1C1917]/15 bg-[#FDFBF7] px-2.5 py-1.5 text-xs focus:border-[#78350F] focus:outline-none dark:border-[#F5F1E8]/15 dark:bg-[#141311]"
              />
              <input
                type="text"
                value={iso}
                onChange={(e) => setIso(e.target.value)}
                placeholder="ISO 100"
                className="border border-[#1C1917]/15 bg-[#FDFBF7] px-2.5 py-1.5 text-xs focus:border-[#78350F] focus:outline-none dark:border-[#F5F1E8]/15 dark:bg-[#141311]"
              />
            </div>
          </fieldset>

          <label className="flex items-center gap-2.5 text-xs cursor-pointer">
            <input
              type="checkbox"
              checked={featured}
              onChange={(e) => setFeatured(e.target.checked)}
              className="accent-[#78350F] dark:accent-[#D4A373]"
            />
            <span className="text-[#2F2A25] dark:text-[#DBD4C8]">
              Feature this work in the Exhibition Highlights
            </span>
          </label>

          <div className="flex items-center justify-end gap-3 border-t border-[#1C1917]/10 pt-5 dark:border-[#F5F1E8]/10">
            <button
              type="button"
              onClick={onClose}
              className="border border-[#1C1917]/15 px-5 py-2 text-sm font-medium hover:bg-[#1C1917]/5 cursor-pointer dark:border-[#F5F1E8]/15 dark:hover:bg-[#F5F1E8]/10"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!adminUnlocked}
              className="bg-[#1C1917] px-6 py-2 text-sm font-medium text-[#F7F4EE] hover:bg-[#78350F] disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer dark:bg-[#F5F1E8] dark:text-[#141311] dark:hover:bg-[#D4A373]"
            >
              {adminUnlocked ? 'Save Changes' : 'Locked · Admin Only'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
