import { useRef, useState } from 'react';
import { Trash2, Upload, X } from 'lucide-react';
import { Artwork, FrameStyle, MatStyle, MuseumRoom } from '../types/museum';
import { processImageFile, ProcessedImage } from '../lib/storage';
import { createAccessionNumber } from '../data/seedMuseum';

interface UploadModalProps {
  rooms: MuseumRoom[];
  existingArtworksCount: number;
  hasSampleWorks: boolean;
  defaultFrame: FrameStyle;
  defaultMat: MatStyle;
  onClose: () => void;
  onAddArtworks: (newArtworks: Artwork[], replaceSamples: boolean) => void;
}

interface PendingUpload {
  id: string;
  image: ProcessedImage;
  title: string;
  year: string;
  location: string;
  story: string;
}

export function UploadModal({
  rooms,
  existingArtworksCount,
  hasSampleWorks,
  defaultFrame,
  defaultMat,
  onClose,
  onAddArtworks,
}: UploadModalProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [pending, setPending] = useState<PendingUpload[]>([]);
  const [roomId, setRoomId] = useState<string>(rooms[0]?.id ?? '');
  const [photographer, setPhotographer] = useState('Personal Collection');
  const [frameStyle, setFrameStyle] = useState<FrameStyle>(defaultFrame);
  const [matStyle, setMatStyle] = useState<MatStyle>(defaultMat);
  const [replaceSamples, setReplaceSamples] = useState(false);

  const handleFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setErrorMsg(null);
    setProcessing(true);

    const imageFiles = Array.from(fileList).filter((f) => f.type.startsWith('image/'));
    if (imageFiles.length === 0) {
      setErrorMsg('Please select valid image files (JPEG, PNG, or WebP).');
      setProcessing(false);
      return;
    }

    try {
      const processed = await Promise.all(
        imageFiles.slice(0, 24).map(async (file) => {
          const img = await processImageFile(file);
          return {
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
            image: img,
            title: img.suggestedTitle,
            year: img.year,
            location: '',
            story: '',
          };
        })
      );
      setPending((prev) => [...prev, ...processed]);
    } catch {
      setErrorMsg('One or more photos could not be processed. Please try another file.');
    } finally {
      setProcessing(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  const updatePending = (id: string, patch: Partial<PendingUpload>) => {
    setPending((prev) => prev.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  };

  const removePending = (id: string) => {
    setPending((prev) => prev.filter((item) => item.id !== id));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (pending.length === 0) return;

    const targetRoom = rooms.find((r) => r.id === roomId) ?? rooms[0];
    const baseCount = replaceSamples ? 0 : existingArtworksCount;
    const now = Date.now();

    const created: Artwork[] = pending.map((item, idx) => ({
      id: `art-${now}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
      accessionNumber: createAccessionNumber(
        item.year,
        targetRoom?.order ?? 1,
        baseCount + idx + 1
      ),
      title: item.title.trim() || 'Untitled Study',
      year: item.year.trim() || String(new Date().getFullYear()),
      dateTaken: item.year.trim() || undefined,
      location: item.location.trim() || 'Personal Archive',
      photographer: photographer.trim() || 'Personal Collection',
      roomId: targetRoom?.id ?? roomId,
      story: item.story.trim(),
      imageUrl: item.image.dataUrl,
      aspectRatio: item.image.aspectRatio,
      frameStyle,
      matStyle,
      featured: false,
      isSample: false,
      medium: 'Digital photograph',
      dimensions: `${item.image.width} × ${item.image.height} px`,
      createdAt: now + idx,
    }));

    onAddArtworks(created, replaceSamples);
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Add photographs to your museum"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 sm:p-6"
    >
      <div className="flex max-h-[90vh] w-full max-w-3xl flex-col border border-[#1C1917]/15 bg-[#FAF7F2] text-[#1C1917] dark:border-[#F5F1E8]/15 dark:bg-[#181613] dark:text-[#F5F1E8]">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#1C1917]/10 px-6 py-5 dark:border-[#F5F1E8]/10">
          <div>
            <h2 className="font-serif text-3xl font-normal">Add Photographs</h2>
            <p className="mt-0.5 text-xs text-[#5C554C] dark:text-[#B3AA9C]">
              Published to the museum web server so every visitor sees your exhibition across devices.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close upload dialog"
            className="flex h-9 w-9 items-center justify-center border border-[#1C1917]/15 hover:bg-[#1C1917]/5 cursor-pointer dark:border-[#F5F1E8]/15 dark:hover:bg-[#F5F1E8]/10"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="gallery-scroll flex-1 overflow-y-auto px-6 py-6 space-y-6">
          {/* Dropzone */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              void handleFiles(e.dataTransfer.files);
            }}
            onClick={() => inputRef.current?.click()}
            className={`flex cursor-pointer flex-col items-center justify-center border border-dashed px-6 py-10 text-center transition-colors ${
              dragging
                ? 'border-[#78350F] bg-[#78350F]/8 dark:border-[#D4A373] dark:bg-[#D4A373]/10'
                : 'border-[#1C1917]/25 bg-[#F2EEE6]/70 hover:border-[#78350F] dark:border-[#F5F1E8]/20 dark:bg-[#141311] dark:hover:border-[#D4A373]'
            }`}
          >
            <Upload className="h-6 w-6 text-[#78350F] dark:text-[#D4A373]" aria-hidden="true" />
            <p className="mt-3 font-serif text-xl">
              {processing ? 'Preparing your photographs...' : 'Drop photos here or click to choose'}
            </p>
            <p className="mt-1 text-xs text-[#5C554C] dark:text-[#B3AA9C]">
              JPG, JPEG, PNG, or WebP · Select up to 24 images at once
            </p>
            <input
              ref={inputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
              multiple
              onChange={(e) => void handleFiles(e.target.files)}
              className="sr-only"
            />
          </div>

          {errorMsg && (
            <p className="border border-red-800/25 bg-red-50 px-4 py-2.5 text-xs text-red-900 dark:border-red-400/30 dark:bg-red-950/30 dark:text-red-200">
              {errorMsg}
            </p>
          )}

          {/* Gallery Hanging Settings */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <label className="block text-xs">
              <span className="text-[#5C554C] dark:text-[#B3AA9C]">Exhibition Wing</span>
              <select
                value={roomId}
                onChange={(e) => setRoomId(e.target.value)}
                className="mt-1.5 w-full border border-[#1C1917]/15 bg-[#FDFBF7] px-3 py-2 text-sm text-[#1C1917] focus:border-[#78350F] focus:outline-none dark:border-[#F5F1E8]/15 dark:bg-[#141311] dark:text-[#F5F1E8]"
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
                className="mt-1.5 w-full border border-[#1C1917]/15 bg-[#FDFBF7] px-3 py-2 text-sm text-[#1C1917] focus:border-[#78350F] focus:outline-none dark:border-[#F5F1E8]/15 dark:bg-[#141311] dark:text-[#F5F1E8]"
              />
            </label>

            <label className="block text-xs">
              <span className="text-[#5C554C] dark:text-[#B3AA9C]">Frame Finish</span>
              <select
                value={frameStyle}
                onChange={(e) => setFrameStyle(e.target.value as FrameStyle)}
                className="mt-1.5 w-full border border-[#1C1917]/15 bg-[#FDFBF7] px-3 py-2 text-sm text-[#1C1917] focus:border-[#78350F] focus:outline-none dark:border-[#F5F1E8]/15 dark:bg-[#141311] dark:text-[#F5F1E8]"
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
                className="mt-1.5 w-full border border-[#1C1917]/15 bg-[#FDFBF7] px-3 py-2 text-sm text-[#1C1917] focus:border-[#78350F] focus:outline-none dark:border-[#F5F1E8]/15 dark:bg-[#141311] dark:text-[#F5F1E8]"
              >
                <option value="generous">Wide Ivory Mat</option>
                <option value="slim">Slim Mat</option>
                <option value="none">No Mat</option>
              </select>
            </label>
          </div>

          {hasSampleWorks && (
            <label className="flex items-start gap-3 border border-[#1C1917]/12 bg-[#F2EEE6]/60 px-4 py-3 text-xs cursor-pointer dark:border-[#F5F1E8]/12 dark:bg-[#141311]">
              <input
                type="checkbox"
                checked={replaceSamples}
                onChange={(e) => setReplaceSamples(e.target.checked)}
                className="mt-0.5 accent-[#78350F] dark:accent-[#D4A373]"
              />
              <span className="text-[#2F2A25] dark:text-[#DBD4C8]">
                Replace the built-in sample exhibition with my own photographs
              </span>
            </label>
          )}

          {/* Pending Preview List */}
          {pending.length > 0 && (
            <div className="space-y-4">
              <p className="text-xs font-medium text-[#5C554C] dark:text-[#B3AA9C]">
                Ready to hang ({pending.length})
              </p>
              <div className="divide-y divide-[#1C1917]/10 border-y border-[#1C1917]/10 dark:divide-[#F5F1E8]/10 dark:border-[#F5F1E8]/10">
                {pending.map((item) => (
                  <div key={item.id} className="flex flex-col gap-4 py-4 sm:flex-row">
                    <img
                      src={item.image.dataUrl}
                      alt={item.title}
                      className="h-24 w-28 shrink-0 object-cover bg-[#E8E2D7] dark:bg-[#23201C]"
                    />
                    <div className="grid flex-1 grid-cols-1 gap-3 sm:grid-cols-3">
                      <input
                        type="text"
                        value={item.title}
                        onChange={(e) => updatePending(item.id, { title: e.target.value })}
                        placeholder="Artwork title"
                        aria-label="Artwork title"
                        className="sm:col-span-2 border border-[#1C1917]/15 bg-[#FDFBF7] px-3 py-1.5 text-sm text-[#1C1917] focus:border-[#78350F] focus:outline-none dark:border-[#F5F1E8]/15 dark:bg-[#141311] dark:text-[#F5F1E8]"
                      />
                      <input
                        type="text"
                        value={item.year}
                        onChange={(e) => updatePending(item.id, { year: e.target.value })}
                        placeholder="Year"
                        aria-label="Year"
                        className="border border-[#1C1917]/15 bg-[#FDFBF7] px-3 py-1.5 text-sm tabular-nums text-[#1C1917] focus:border-[#78350F] focus:outline-none dark:border-[#F5F1E8]/15 dark:bg-[#141311] dark:text-[#F5F1E8]"
                      />
                      <input
                        type="text"
                        value={item.location}
                        onChange={(e) => updatePending(item.id, { location: e.target.value })}
                        placeholder="Location (optional)"
                        aria-label="Location"
                        className="border border-[#1C1917]/15 bg-[#FDFBF7] px-3 py-1.5 text-sm text-[#1C1917] focus:border-[#78350F] focus:outline-none dark:border-[#F5F1E8]/15 dark:bg-[#141311] dark:text-[#F5F1E8]"
                      />
                      <input
                        type="text"
                        value={item.story}
                        onChange={(e) => updatePending(item.id, { story: e.target.value })}
                        placeholder="Short memory or wall note (optional)"
                        aria-label="Short memory or wall note"
                        className="sm:col-span-2 border border-[#1C1917]/15 bg-[#FDFBF7] px-3 py-1.5 text-sm text-[#1C1917] focus:border-[#78350F] focus:outline-none dark:border-[#F5F1E8]/15 dark:bg-[#141311] dark:text-[#F5F1E8]"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => removePending(item.id)}
                      aria-label={`Remove ${item.title}`}
                      className="self-start p-2 text-[#6B6257] hover:text-red-700 cursor-pointer dark:text-[#9E9486] dark:hover:text-red-400"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Footer Buttons */}
          <div className="flex items-center justify-end gap-3 border-t border-[#1C1917]/10 pt-5 dark:border-[#F5F1E8]/10">
            <button
              type="button"
              onClick={onClose}
              className="border border-[#1C1917]/15 px-5 py-2.5 text-sm font-medium text-[#1C1917] hover:bg-[#1C1917]/5 cursor-pointer dark:border-[#F5F1E8]/15 dark:text-[#F5F1E8] dark:hover:bg-[#F5F1E8]/10"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={pending.length === 0 || processing}
              className="bg-[#1C1917] px-6 py-2.5 text-sm font-medium text-[#F7F4EE] transition-colors hover:bg-[#78350F] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer dark:bg-[#F5F1E8] dark:text-[#141311] dark:hover:bg-[#D4A373]"
            >
              Hang {pending.length > 0 ? `${pending.length} ` : ''}
              {pending.length === 1 ? 'Photograph' : 'Photographs'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
