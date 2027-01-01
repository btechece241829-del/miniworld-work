import { useRef, useState } from 'react';
import { AdminMusicManager } from './AdminMusicManager';
import { AdminSystemPanel } from './AdminSystemPanel';
import { Check, ImagePlus, Lock, ShieldCheck, Trash2, Unlock, Upload, X } from 'lucide-react';
import { Artwork, FrameStyle, MatStyle, MuseumRoom, MuseumState } from '../types/museum';
import {
  replaceArtworkPhoto,
  uploadArtworkPhoto,
  validateImageFile,
} from '../lib/galleryApi';
import {
  changeAdminPin,
  lockAdmin,
  setupAdminPin,
  useAdminAuth,
  verifyAdminPin,
} from '../lib/adminAuth';

interface AdminImageManagerProps {
  rooms: MuseumRoom[];
  artworks: Artwork[];
  defaultFrame: FrameStyle;
  defaultMat: MatStyle;
  onClose: () => void;
  onGallerySynced: (gallery: MuseumState) => void;
  onUpdateArtwork: (updated: Artwork, immediate?: boolean) => void;
  onApplyScaleAll?: (scale: number) => void;
  onDeleteArtwork: (id: string) => void;
}

export function AdminImageManager({
  rooms,
  artworks,
  defaultFrame,
  defaultMat,
  onClose,
  onGallerySynced,
  onUpdateArtwork,
  onApplyScaleAll,
  onDeleteArtwork,
}: AdminImageManagerProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const replaceInputRef = useRef<HTMLInputElement>(null);
  const [replacingId, setReplacingId] = useState<string | null>(null);
  const [tab, setTab] = useState<'manage' | 'upload' | 'music' | 'system'>('manage');
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<{
    current: number;
    total: number;
    fileName: string;
    percent: number;
  } | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [targetRoomId, setTargetRoomId] = useState<string>(rooms[0]?.id ?? 'room-light-form');
  const [replaceSamples, setReplaceSamples] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Master Admin size-lock state (verified strictly on server via /api/admin/*)
  const adminAuth = useAdminAuth();
  const passcodeConfigured = adminAuth.configured;
  const adminUnlocked = adminAuth.unlocked;
  const [pinInput, setPinInput] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [showChangePin, setShowChangePin] = useState(false);
  const [currentPin, setCurrentPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [globalScale, setGlobalScale] = useState(1.25);
  const [savedNoticeId, setSavedNoticeId] = useState<string | null>(null);

  const flashSaved = (id: string) => {
    setSavedNoticeId(id);
    window.setTimeout(() => {
      setSavedNoticeId((cur) => (cur === id ? null : cur));
    }, 1800);
  };

  const handleSetupPin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthNotice(null);
    const res = await setupAdminPin(pinInput);
    if (!res.ok) {
      setAuthError(res.error || 'Unable to save Admin PIN.');
      return;
    }
    setPinInput('');
    setAuthNotice('Master Admin PIN saved on server. Wall photo size controls unlocked.');
  };

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthNotice(null);
    const res = await verifyAdminPin(pinInput);
    if (!res.ok) {
      setAuthError(res.error || 'Incorrect Master Admin PIN.');
      return;
    }
    setPinInput('');
    setAuthNotice('Master Admin unlocked — photo editing, replacing & removal enabled.');
  };

  const handleLock = async () => {
    await lockAdmin();
    setShowChangePin(false);
    setConfirmDeleteId(null);
    setAuthError(null);
    setAuthNotice('Photos and wall sizes are now locked.');
  };

  const handleChangePin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthNotice(null);
    if (newPin.trim().length < 4) {
      setAuthError('New PIN must be at least 4 characters.');
      return;
    }
    const res = await changeAdminPin(currentPin, newPin);
    if (!res.ok) {
      setAuthError(res.error || 'Current PIN is incorrect.');
      return;
    }
    setCurrentPin('');
    setNewPin('');
    setShowChangePin(false);
    setAuthNotice('Master Admin PIN updated.');
  };

  const hasSamples = artworks.some((a) => a.isSample);

  const handleReplacePhoto = async (fileList: FileList | null) => {
    if (!adminUnlocked || !replacingId || !fileList || fileList.length === 0) return;
    const file = fileList[0];
    const check = validateImageFile(file);
    if (!check.ok) {
      setErrorMsg(check.error);
      return;
    }
    const target = artworks.find((a) => a.id === replacingId);
    if (!target) return;

    setErrorMsg(null);
    setSuccessMsg(null);
    setUploading(true);
    setUploadProgress({ current: 1, total: 1, fileName: file.name, percent: 0 });
    try {
      const result = await replaceArtworkPhoto(target.id, file, (percent) => {
        setUploadProgress({ current: 1, total: 1, fileName: file.name, percent });
      });
      onGallerySynced(result.gallery);
      flashSaved(target.id);
      setSuccessMsg(`Replaced "${target.title}" across the museum for all visitors.`);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Could not replace this photograph. Please try another image file.'
      );
    } finally {
      setUploading(false);
      setUploadProgress(null);
      setReplacingId(null);
      if (replaceInputRef.current) replaceInputRef.current.value = '';
    }
  };

  const handleFiles = async (fileList: FileList | null) => {
    if (!adminUnlocked || !fileList || fileList.length === 0) return;
    setErrorMsg(null);
    setSuccessMsg(null);

    const rawFiles = Array.from(fileList).slice(0, 16);
    const validFiles: File[] = [];
    for (const file of rawFiles) {
      const check = validateImageFile(file);
      if (!check.ok) {
        setErrorMsg(check.error);
        return;
      }
      validFiles.push(file);
    }
    if (validFiles.length === 0) {
      setErrorMsg('Please select valid JPG, JPEG, PNG, or WebP image files (max 15 MB).');
      return;
    }

    setUploading(true);
    let latestGallery: MuseumState | null = null;
    try {
      const room = rooms.find((r) => r.id === targetRoomId) ?? rooms[0];
      for (let i = 0; i < validFiles.length; i++) {
        const file = validFiles[i];
        setUploadProgress({
          current: i + 1,
          total: validFiles.length,
          fileName: file.name,
          percent: 0,
        });
        const result = await uploadArtworkPhoto(
          file,
          {
            roomId: room?.id ?? targetRoomId,
            location: room?.title ?? 'Personal Archive',
            photographer: 'Personal Collection',
            frameStyle: defaultFrame,
            matStyle: defaultMat,
            scale: 1.0,
            featured: false,
            replaceSamples: replaceSamples && i === 0,
          },
          (percent) => {
            setUploadProgress({
              current: i + 1,
              total: validFiles.length,
              fileName: file.name,
              percent,
            });
          }
        );
        latestGallery = result.gallery;
        onGallerySynced(result.gallery);
      }
      if (latestGallery) {
        setSuccessMsg(
          `Uploaded & published ${validFiles.length} ${validFiles.length === 1 ? 'photograph' : 'photographs'} for all visitors.`
        );
      }
      setTab('manage');
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Could not upload one or more images. Please try another file.'
      );
    } finally {
      setUploading(false);
      setUploadProgress(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Administrator Image Manager"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/62 p-4 sm:p-6"
    >
      <div className="flex max-h-[90vh] w-full max-w-4xl flex-col border border-[#1C1917]/15 bg-[#FAF7F2] text-[#1C1917] dark:border-[#F5F1E8]/15 dark:bg-[#181613] dark:text-[#F5F1E8]">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#1C1917]/10 px-6 py-5 dark:border-[#F5F1E8]/10">
          <div>
            <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-[#78350F] dark:text-[#D4A373]">
              Administrator Curation
            </p>
            <h2 className="mt-0.5 font-serif text-3xl font-normal">Museum Library</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close image manager"
            className="flex h-9 w-9 items-center justify-center border border-[#1C1917]/15 hover:bg-[#1C1917]/5 cursor-pointer dark:border-[#F5F1E8]/15 dark:hover:bg-[#F5F1E8]/10"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex gap-6 overflow-x-auto border-b border-[#1C1917]/10 px-6 text-sm dark:border-[#F5F1E8]/10">
          <button
            type="button"
            onClick={() => setTab('manage')}
            className={`border-b-2 py-3 font-medium cursor-pointer ${
              tab === 'manage'
                ? 'border-[#78350F] text-[#1C1917] dark:border-[#D4A373] dark:text-[#F5F1E8]'
                : 'border-transparent text-[#5C554C] hover:text-[#1C1917] dark:text-[#B3AA9C]'
            }`}
          >
            On Exhibition ({artworks.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('upload')}
            className={`border-b-2 py-3 font-medium cursor-pointer ${
              tab === 'upload'
                ? 'border-[#78350F] text-[#1C1917] dark:border-[#D4A373] dark:text-[#F5F1E8]'
                : 'border-transparent text-[#5C554C] hover:text-[#1C1917] dark:text-[#B3AA9C]'
            }`}
          >
            Upload Photographs
          </button>
          <button type="button" onClick={() => setTab('music')}
            className={`border-b-2 py-3 font-medium ${tab === 'music' ? 'border-[#78350F] dark:border-[#D4A373]' : 'border-transparent'}`}>
            Music library
          </button>
          <button type="button" onClick={() => setTab('system')}
            className={`border-b-2 py-3 font-medium ${tab === 'system' ? 'border-[#78350F] dark:border-[#D4A373]' : 'border-transparent'}`}>
            System status
          </button>
        </div>

        {/* Master Admin Wall Photo Size Control Bar */}
        <div className="border-b border-[#1C1917]/10 bg-[#F2EEE6]/70 px-6 py-3.5 text-xs dark:border-[#F5F1E8]/10 dark:bg-[#141311]">
          {!passcodeConfigured ? (
            <form onSubmit={(e) => void handleSetupPin(e)} className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-[#5C554C] dark:text-[#D4A373]">
                <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>
                  Set your <strong>Master Admin</strong> PIN to lock photos and size adjustments to you.
                </span>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="password"
                  inputMode="numeric"
                  value={pinInput}
                  onChange={(e) => setPinInput(e.target.value)}
                  placeholder="Min 4 chars"
                  aria-label="New Master Admin PIN"
                  className="w-32 border border-[#1C1917]/18 bg-[#FDFBF7] px-2.5 py-1.5 text-xs focus:border-[#78350F] focus:outline-none dark:border-[#F5F1E8]/18 dark:bg-[#1B1916]"
                />
                <button
                  type="submit"
                  className="h-8 bg-[#1C1917] px-3 text-xs font-medium text-[#FAF7F2] hover:bg-[#78350F] cursor-pointer dark:bg-[#D4A373] dark:text-[#141311] dark:hover:bg-[#E6BE8E]"
                >
                  Set PIN
                </button>
              </div>
            </form>
          ) : !adminUnlocked ? (
            <form onSubmit={(e) => void handleUnlock(e)} className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-[#5C554C] dark:text-[#B3AA9C]">
                <Lock className="h-4 w-4 shrink-0 text-[#78350F] dark:text-[#D4A373]" aria-hidden="true" />
                <span>Photos are locked. Only the Master Admin can upload, change, resize, or remove them.</span>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="password"
                  inputMode="numeric"
                  value={pinInput}
                  onChange={(e) => setPinInput(e.target.value)}
                  placeholder="Admin PIN"
                  aria-label="Master Admin PIN"
                  className="w-36 border border-[#1C1917]/18 bg-[#FDFBF7] px-2.5 py-1.5 text-xs focus:border-[#78350F] focus:outline-none dark:border-[#F5F1E8]/18 dark:bg-[#1B1916]"
                />
                <button
                  type="submit"
                  className="inline-flex h-8 items-center gap-1.5 bg-[#1C1917] px-3 text-xs font-medium text-[#FAF7F2] hover:bg-[#78350F] cursor-pointer dark:bg-[#D4A373] dark:text-[#141311] dark:hover:bg-[#E6BE8E]"
                >
                  <Unlock className="h-3.5 w-3.5" aria-hidden="true" />
                  Unlock
                </button>
              </div>
            </form>
          ) : (
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-[#78350F] dark:text-[#D4A373]">
                  <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span className="font-medium">Master Admin Active</span>
                  <span className="text-[#5C554C] dark:text-[#B3AA9C]">· Fixed wall sizes save automatically</span>
                </div>
                <div className="flex items-center gap-2">
                  {adminAuth.source !== 'env' && (
                    <button
                      type="button"
                      onClick={() => setShowChangePin((v) => !v)}
                      className="border border-[#1C1917]/18 px-2.5 py-1 text-[11px] hover:bg-[#1C1917]/5 cursor-pointer dark:border-[#F5F1E8]/18 dark:hover:bg-[#F5F1E8]/10"
                    >
                      Change PIN
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void handleLock()}
                    className="inline-flex items-center gap-1 border border-[#1C1917]/18 px-2.5 py-1 text-[11px] hover:bg-[#1C1917]/5 cursor-pointer dark:border-[#F5F1E8]/18 dark:hover:bg-[#F5F1E8]/10"
                  >
                    <Lock className="h-3 w-3" aria-hidden="true" />
                    Lock
                  </button>
                </div>
              </div>

              {onApplyScaleAll && (
                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <span className="text-[#5C554C] dark:text-[#B3AA9C]">All Wall Photos:</span>
                  <input
                    type="range"
                    min={0.65}
                    max={1.85}
                    step={0.05}
                    value={globalScale}
                    onChange={(e) => setGlobalScale(Number(e.target.value))}
                    aria-label="Global wall photo size"
                    className="w-28 accent-[#78350F] dark:accent-[#D4A373]"
                  />
                  <span className="w-10 font-mono text-[11px] tabular-nums">
                    {Math.round(globalScale * 100)}%
                  </span>
                  <div className="flex items-center gap-1">
                    {[1.0, 1.25, 1.5, 1.75].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setGlobalScale(preset)}
                        className={`border px-2 py-0.5 text-[11px] font-mono tabular-nums cursor-pointer ${
                          Math.abs(globalScale - preset) < 0.01
                            ? 'border-[#78350F] bg-[#78350F] text-[#FAF7F2] dark:border-[#D4A373] dark:bg-[#D4A373] dark:text-[#141311]'
                            : 'border-[#1C1917]/16 hover:bg-[#1C1917]/5 dark:border-[#F5F1E8]/16 dark:hover:bg-[#F5F1E8]/10'
                        }`}
                      >
                        {Math.round(preset * 100)}%
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onApplyScaleAll(globalScale);
                      flashSaved('__all__');
                    }}
                    className="inline-flex h-7 items-center gap-1.5 bg-[#1C1917] px-3 text-[11px] font-medium text-[#FAF7F2] hover:bg-[#78350F] cursor-pointer dark:bg-[#F5F1E8] dark:text-[#141311] dark:hover:bg-[#D4A373]"
                  >
                    {savedNoticeId === '__all__' ? (
                      <>
                        <Check className="h-3 w-3" aria-hidden="true" />
                        Saved to All Walls
                      </>
                    ) : (
                      'Apply & Save to All'
                    )}
                  </button>
                </div>
              )}

              {showChangePin && (
                <form onSubmit={(e) => void handleChangePin(e)} className="flex flex-wrap items-center gap-2 pt-1">
                  <input
                    type="password"
                    value={currentPin}
                    onChange={(e) => setCurrentPin(e.target.value)}
                    placeholder="Current passcode"
                    className="w-36 border border-[#1C1917]/18 bg-[#FDFBF7] px-2.5 py-1 text-xs dark:border-[#F5F1E8]/18 dark:bg-[#1B1916]"
                  />
                  <input
                    type="password"
                    value={newPin}
                    onChange={(e) => setNewPin(e.target.value)}
                    placeholder="New passcode"
                    className="w-36 border border-[#1C1917]/18 bg-[#FDFBF7] px-2.5 py-1 text-xs dark:border-[#F5F1E8]/18 dark:bg-[#1B1916]"
                  />
                  <button
                    type="submit"
                    className="h-7 bg-[#78350F] px-3 text-[11px] font-medium text-[#FAF7F2] cursor-pointer dark:bg-[#D4A373] dark:text-[#141311]"
                  >
                    Update Passcode
                  </button>
                </form>
              )}
            </div>
          )}

          {authError && <p className="mt-2 text-[11px] text-red-700 dark:text-red-400">{authError}</p>}
          {authNotice && !authError && (
            <p className="mt-2 text-[11px] text-[#78350F] dark:text-[#D4A373]">{authNotice}</p>
          )}
        </div>

        <div className="gallery-scroll flex-1 overflow-y-auto px-6 py-6">
          {/* Hidden shared file input for admin-only in-place photo replacement */}
          <input
            ref={replaceInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
            onChange={(e) => void handleReplacePhoto(e.target.files)}
            className="sr-only"
          />

          {uploadProgress && (
            <div className="mb-4 border border-[#78350F]/30 bg-[#F2EEE6]/80 px-4 py-3 text-xs dark:border-[#D4A373]/30 dark:bg-[#141311]">
              <div className="flex items-center justify-between gap-3">
                <span className="truncate font-medium text-[#1C1917] dark:text-[#F5F1E8]">
                  Uploading {uploadProgress.current}/{uploadProgress.total}: {uploadProgress.fileName}
                </span>
                <span className="font-mono tabular-nums text-[#78350F] dark:text-[#D4A373]">
                  {uploadProgress.percent}%
                </span>
              </div>
              <div className="mt-2 h-1.5 w-full overflow-hidden bg-[#1C1917]/12 dark:bg-[#F5F1E8]/12">
                <div
                  className="h-full bg-[#78350F] transition-all duration-150 dark:bg-[#D4A373]"
                  style={{ width: `${uploadProgress.percent}%` }}
                />
              </div>
            </div>
          )}

          {successMsg && !errorMsg && (
            <p className="mb-4 border border-emerald-800/25 bg-emerald-50/80 px-4 py-2.5 text-xs text-emerald-900 dark:border-emerald-400/30 dark:bg-emerald-950/30 dark:text-emerald-200">
              {successMsg}
            </p>
          )}

          {tab === 'music' ? <AdminMusicManager unlocked={adminUnlocked} /> : tab === 'system' ? <AdminSystemPanel unlocked={adminUnlocked} /> : tab === 'upload' ? (
            !adminUnlocked ? (
              <div className="flex flex-col items-center justify-center border border-[#1C1917]/15 bg-[#F2EEE6]/70 px-6 py-16 text-center dark:border-[#F5F1E8]/15 dark:bg-[#141311]">
                <Lock className="h-7 w-7 text-[#78350F] dark:text-[#D4A373]" aria-hidden="true" />
                <p className="mt-3 font-serif text-2xl">Photo Uploads Are Locked</p>
                <p className="mt-1.5 max-w-md text-xs text-[#5C554C] dark:text-[#B3AA9C]">
                  Only the Master Admin can upload new photographs or replace existing exhibition works.
                  Enter your Admin PIN above to unlock curation controls.
                </p>
              </div>
            ) : (
            <div className="space-y-5">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <label className="block text-xs">
                  <span className="text-[#5C554C] dark:text-[#B3AA9C]">Assign to Exhibition Wing</span>
                  <select
                    value={targetRoomId}
                    onChange={(e) => setTargetRoomId(e.target.value)}
                    className="mt-1.5 w-full border border-[#1C1917]/15 bg-[#FDFBF7] px-3 py-2 text-sm dark:border-[#F5F1E8]/15 dark:bg-[#141311]"
                  >
                    {rooms
                      .slice()
                      .sort((a, b) => a.order - b.order)
                      .map((room) => (
                        <option key={room.id} value={room.id}>
                          {room.code}: {room.title}
                        </option>
                      ))}
                  </select>
                </label>

                {hasSamples && (
                  <label className="flex items-center gap-3 self-end border border-[#1C1917]/12 bg-[#F2EEE6]/60 px-4 py-2.5 text-xs cursor-pointer dark:border-[#F5F1E8]/12 dark:bg-[#141311]">
                    <input
                      type="checkbox"
                      checked={replaceSamples}
                      onChange={(e) => setReplaceSamples(e.target.checked)}
                      className="accent-[#78350F] dark:accent-[#D4A373]"
                    />
                    Replace built-in sample photographs
                  </label>
                )}
              </div>

              <div
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  void handleFiles(e.dataTransfer.files);
                }}
                onClick={() => !uploading && fileInputRef.current?.click()}
                className="flex cursor-pointer flex-col items-center justify-center border border-dashed border-[#1C1917]/25 bg-[#F2EEE6]/70 px-6 py-14 text-center transition-colors hover:border-[#78350F] dark:border-[#F5F1E8]/20 dark:bg-[#141311] dark:hover:border-[#D4A373]"
              >
                <Upload className="h-7 w-7 text-[#78350F] dark:text-[#D4A373]" aria-hidden="true" />
                <p className="mt-3 font-serif text-2xl">
                  {uploading ? 'Uploading & publishing to gallery...' : 'Drop photos here or click to upload'}
                </p>
                <p className="mt-1.5 text-xs text-[#5C554C] dark:text-[#B3AA9C]">
                  JPG, JPEG, PNG, or WebP (max 15 MB) · Stored on the museum web server for every visitor
                </p>
                <input
                  ref={fileInputRef}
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
            </div>
            )
          ) : (
            <div className="divide-y divide-[#1C1917]/10 border-y border-[#1C1917]/10 dark:divide-[#F5F1E8]/10 dark:border-[#F5F1E8]/10">
              {errorMsg && (
                <p className="my-3 border border-red-800/25 bg-red-50 px-4 py-2.5 text-xs text-red-900 dark:border-red-400/30 dark:bg-red-950/30 dark:text-red-200">
                  {errorMsg}
                </p>
              )}
              {artworks.length === 0 ? (
                <p className="py-12 text-center text-sm text-[#5C554C] dark:text-[#B3AA9C]">
                  No photographs on display yet. Switch to Upload Photographs to hang your first work.
                </p>
              ) : (
                artworks.map((art) => (
                  <div key={art.id} className="grid grid-cols-1 gap-4 py-5 sm:grid-cols-[96px_1fr]">
                    <div className="space-y-1.5">
                      <img
                        src={
                          /^\/src\/assets\/images\/[^/]+\.webp$/i.test(art.imageUrl) &&
                          !/-640w\.webp$/i.test(art.imageUrl)
                            ? art.imageUrl.replace(/\.webp$/i, '-640w.webp')
                            : art.imageUrl
                        }
                        alt={art.title}
                        loading="lazy"
                        decoding="async"
                        className="h-24 w-24 object-cover bg-[#E8E2D7] dark:bg-[#23201C]"
                      />
                      {adminUnlocked && (
                        <button
                          type="button"
                          disabled={uploading}
                          onClick={() => {
                            setReplacingId(art.id);
                            replaceInputRef.current?.click();
                          }}
                          className="inline-flex w-24 items-center justify-center gap-1 border border-[#1C1917]/18 px-1.5 py-1 text-[10px] font-medium hover:bg-[#1C1917]/5 disabled:opacity-50 cursor-pointer dark:border-[#F5F1E8]/18 dark:hover:bg-[#F5F1E8]/10"
                        >
                          <ImagePlus className="h-3 w-3 shrink-0" aria-hidden="true" />
                          Replace
                        </button>
                      )}
                    </div>
                    <div className="space-y-3">
                      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                        <input
                          type="text"
                          value={art.title}
                          disabled={!adminUnlocked}
                          onChange={(e) => onUpdateArtwork({ ...art, title: e.target.value })}
                          aria-label="Title"
                          placeholder="Title"
                          className="sm:col-span-2 border border-[#1C1917]/15 bg-[#FDFBF7] px-3 py-1.5 font-serif text-lg focus:border-[#78350F] focus:outline-none disabled:opacity-65 disabled:cursor-not-allowed dark:border-[#F5F1E8]/15 dark:bg-[#141311]"
                        />
                        <select
                          value={art.roomId}
                          disabled={!adminUnlocked}
                          onChange={(e) => onUpdateArtwork({ ...art, roomId: e.target.value }, true)}
                          aria-label="Exhibition wing"
                          className="border border-[#1C1917]/15 bg-[#FDFBF7] px-3 py-1.5 text-xs focus:border-[#78350F] focus:outline-none disabled:opacity-65 disabled:cursor-not-allowed dark:border-[#F5F1E8]/15 dark:bg-[#141311]"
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
                      </div>

                      <textarea
                        value={art.story}
                        disabled={!adminUnlocked}
                        onChange={(e) => onUpdateArtwork({ ...art, story: e.target.value })}
                        rows={2}
                        aria-label="Description"
                        placeholder="Curatorial description shown when visitors press E..."
                        className="w-full border border-[#1C1917]/15 bg-[#FDFBF7] px-3 py-1.5 text-xs leading-relaxed focus:border-[#78350F] focus:outline-none disabled:opacity-65 disabled:cursor-not-allowed dark:border-[#F5F1E8]/15 dark:bg-[#141311]"
                      />

                      <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
                        <div className="flex flex-wrap items-center gap-3">
                          <select
                            value={art.frameStyle}
                            disabled={!adminUnlocked}
                            onChange={(e) =>
                              onUpdateArtwork(
                                { ...art, frameStyle: e.target.value as FrameStyle },
                                true
                              )
                            }
                            aria-label="Frame finish"
                            className="border border-[#1C1917]/15 bg-[#FDFBF7] px-2.5 py-1 text-xs disabled:opacity-65 disabled:cursor-not-allowed dark:border-[#F5F1E8]/15 dark:bg-[#141311]"
                          >
                            <option value="oak">Oak Frame</option>
                            <option value="ebony">Ebony Frame</option>
                            <option value="brass">Brass Frame</option>
                            <option value="frameless">Frameless</option>
                          </select>

                          <select
                            value={art.matStyle}
                            disabled={!adminUnlocked}
                            onChange={(e) =>
                              onUpdateArtwork({ ...art, matStyle: e.target.value as MatStyle }, true)
                            }
                            aria-label="Mat border"
                            className="border border-[#1C1917]/15 bg-[#FDFBF7] px-2.5 py-1 text-xs disabled:opacity-65 disabled:cursor-not-allowed dark:border-[#F5F1E8]/15 dark:bg-[#141311]"
                          >
                            <option value="generous">Wide Mat</option>
                            <option value="slim">Slim Mat</option>
                            <option value="none">No Mat</option>
                          </select>

                          {adminUnlocked ? (
                            <label className="inline-flex flex-wrap items-center gap-2 text-[#5C554C] dark:text-[#B3AA9C]">
                              <span>Wall Size</span>
                              <input
                                type="range"
                                min={0.65}
                                max={1.85}
                                step={0.05}
                                value={art.scale ?? 1.0}
                                onChange={(e) => {
                                  onUpdateArtwork({ ...art, scale: Number(e.target.value) });
                                  flashSaved(art.id);
                                }}
                                className="w-28 accent-[#78350F] dark:accent-[#D4A373]"
                              />
                              <span className="font-mono tabular-nums text-[11px] text-[#1C1917] dark:text-[#F5F1E8]">
                                {Math.round((art.scale ?? 1.0) * 100)}%
                              </span>
                              <span className="flex items-center gap-1">
                                {[1.0, 1.35, 1.65, 1.85].map((p) => (
                                  <button
                                    key={p}
                                    type="button"
                                    onClick={() => {
                                      onUpdateArtwork({ ...art, scale: p }, true);
                                      flashSaved(art.id);
                                    }}
                                    className={`border px-1.5 py-0.5 font-mono text-[10px] tabular-nums cursor-pointer ${
                                      Math.abs((art.scale ?? 1.0) - p) < 0.01
                                        ? 'border-[#78350F] bg-[#78350F] text-[#FAF7F2] dark:border-[#D4A373] dark:bg-[#D4A373] dark:text-[#141311]'
                                        : 'border-[#1C1917]/15 hover:bg-[#1C1917]/5 dark:border-[#F5F1E8]/15 dark:hover:bg-[#F5F1E8]/10'
                                    }`}
                                  >
                                    {Math.round(p * 100)}%
                                  </button>
                                ))}
                              </span>
                              {savedNoticeId === art.id && (
                                <span className="inline-flex items-center gap-0.5 text-[10px] font-medium text-[#78350F] dark:text-[#D4A373]">
                                  <Check className="h-3 w-3" aria-hidden="true" />
                                  Saved
                                </span>
                              )}
                            </label>
                          ) : (
                            <span className="inline-flex items-center gap-1.5 border border-[#1C1917]/14 px-2.5 py-1 text-[11px] text-[#5C554C] dark:border-[#F5F1E8]/14 dark:text-[#B3AA9C]">
                              <Lock className="h-3 w-3 text-[#78350F] dark:text-[#D4A373]" aria-hidden="true" />
                              Wall Size: <strong className="font-mono tabular-nums text-[#1C1917] dark:text-[#F5F1E8]">{Math.round((art.scale ?? 1.0) * 100)}%</strong> · Locked
                            </span>
                          )}
                        </div>

                        {!adminUnlocked ? (
                          <span className="inline-flex items-center gap-1 text-[11px] text-[#6B6257] dark:text-[#9E9486]">
                            <Lock className="h-3 w-3 text-[#78350F] dark:text-[#D4A373]" aria-hidden="true" />
                            Admin only
                          </span>
                        ) : confirmDeleteId === art.id ? (
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="text-[#5C554C] cursor-pointer dark:text-[#B3AA9C]"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                onDeleteArtwork(art.id);
                                setConfirmDeleteId(null);
                              }}
                              className="bg-red-800 px-2.5 py-1 text-white cursor-pointer"
                            >
                              Remove
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(art.id)}
                            className="inline-flex items-center gap-1 text-[#6B6257] hover:text-red-700 cursor-pointer dark:text-[#9E9486] dark:hover:text-red-400"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            Remove
                          </button>
                        )}
                      </div>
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
