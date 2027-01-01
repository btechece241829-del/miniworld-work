import { useState } from 'react';
import { Plus, RotateCcw, Trash2, X } from 'lucide-react';
import { Artwork, FrameStyle, MatStyle, MuseumRoom, MuseumSettings } from '../types/museum';

interface ManageRoomsModalProps {
  settings: MuseumSettings;
  rooms: MuseumRoom[];
  artworks: Artwork[];
  onClose: () => void;
  onUpdateSettings: (patch: Partial<MuseumSettings>) => void;
  onAddRoom: (title: string, subtitle: string, description: string) => void;
  onUpdateRoom: (roomId: string, patch: Partial<MuseumRoom>) => void;
  onDeleteRoom: (roomId: string) => void;
  onRestoreSamples: () => void;
}

export function ManageRoomsModal({
  settings,
  rooms,
  artworks,
  onClose,
  onUpdateSettings,
  onAddRoom,
  onUpdateRoom,
  onDeleteRoom,
  onRestoreSamples,
}: ManageRoomsModalProps) {
  const [tab, setTab] = useState<'rooms' | 'museum'>('rooms');
  const [newTitle, setNewTitle] = useState('');
  const [newSubtitle, setNewSubtitle] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [confirmRestore, setConfirmRestore] = useState(false);

  const [museumName, setMuseumName] = useState(settings.museumName);
  const [subtitle, setSubtitle] = useState(settings.subtitle);
  const [curatorNote, setCuratorNote] = useState(settings.curatorNote);
  const [openingHours, setOpeningHours] = useState(settings.openingHours);
  const [defaultFrame, setDefaultFrame] = useState<FrameStyle>(settings.defaultFrame);
  const [defaultMat, setDefaultMat] = useState<MatStyle>(settings.defaultMat);

  const handleCreateRoom = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    onAddRoom(
      newTitle.trim(),
      newSubtitle.trim() || 'Personal exhibition room',
      newDesc.trim() || 'A curated wing dedicated to selected photographs.'
    );
    setNewTitle('');
    setNewSubtitle('');
    setNewDesc('');
  };

  const handleSaveSettings = (e: React.FormEvent) => {
    e.preventDefault();
    onUpdateSettings({
      museumName: museumName.trim() || 'Galerie',
      subtitle: subtitle.trim() || 'A Private Museum of Personal Photography',
      curatorNote: curatorNote.trim(),
      openingHours: openingHours.trim() || 'Open daily · Private Collection',
      defaultFrame,
      defaultMat,
    });
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Curate museum rooms and settings"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 sm:p-6"
    >
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col border border-[#1C1917]/15 bg-[#FAF7F2] text-[#1C1917] dark:border-[#F5F1E8]/15 dark:bg-[#181613] dark:text-[#F5F1E8]">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#1C1917]/10 px-6 py-5 dark:border-[#F5F1E8]/10">
          <h2 className="font-serif text-3xl font-normal">Curate Museum</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close curate modal"
            className="flex h-9 w-9 items-center justify-center border border-[#1C1917]/15 hover:bg-[#1C1917]/5 cursor-pointer dark:border-[#F5F1E8]/15 dark:hover:bg-[#F5F1E8]/10"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex gap-6 border-b border-[#1C1917]/10 px-6 text-sm dark:border-[#F5F1E8]/10">
          <button
            type="button"
            onClick={() => setTab('rooms')}
            className={`border-b-2 py-3 font-medium transition-colors cursor-pointer ${
              tab === 'rooms'
                ? 'border-[#78350F] text-[#1C1917] dark:border-[#D4A373] dark:text-[#F5F1E8]'
                : 'border-transparent text-[#5C554C] hover:text-[#1C1917] dark:text-[#B3AA9C] dark:hover:text-[#F5F1E8]'
            }`}
          >
            Exhibition Wings ({rooms.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('museum')}
            className={`border-b-2 py-3 font-medium transition-colors cursor-pointer ${
              tab === 'museum'
                ? 'border-[#78350F] text-[#1C1917] dark:border-[#D4A373] dark:text-[#F5F1E8]'
                : 'border-transparent text-[#5C554C] hover:text-[#1C1917] dark:text-[#B3AA9C] dark:hover:text-[#F5F1E8]'
            }`}
          >
            Museum Identity
          </button>
        </div>

        <div className="gallery-scroll flex-1 overflow-y-auto px-6 py-6">
          {tab === 'rooms' ? (
            <div className="space-y-6">
              <div className="divide-y divide-[#1C1917]/10 border-y border-[#1C1917]/10 dark:divide-[#F5F1E8]/10 dark:border-[#F5F1E8]/10">
                {rooms
                  .slice()
                  .sort((a, b) => a.order - b.order)
                  .map((room) => {
                    const count = artworks.filter((a) => a.roomId === room.id).length;
                    return (
                      <div key={room.id} className="space-y-2.5 py-4">
                        <div className="flex items-center justify-between gap-3">
                          <span className="font-mono text-[11px] uppercase tracking-[0.16em] text-[#78350F] dark:text-[#D4A373]">
                            {room.code} · {count} {count === 1 ? 'work' : 'works'}
                          </span>
                          {rooms.length > 1 && (
                            <button
                              type="button"
                              onClick={() => onDeleteRoom(room.id)}
                              aria-label={`Delete ${room.title}`}
                              className="inline-flex items-center gap-1 text-xs text-[#6B6257] hover:text-red-700 cursor-pointer dark:text-[#9E9486] dark:hover:text-red-400"
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                              Remove
                            </button>
                          )}
                        </div>
                        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                          <input
                            type="text"
                            value={room.title}
                            onChange={(e) => onUpdateRoom(room.id, { title: e.target.value })}
                            aria-label="Room title"
                            className="border border-[#1C1917]/15 bg-[#FDFBF7] px-3 py-1.5 font-serif text-lg focus:border-[#78350F] focus:outline-none dark:border-[#F5F1E8]/15 dark:bg-[#141311]"
                          />
                          <input
                            type="text"
                            value={room.subtitle}
                            onChange={(e) => onUpdateRoom(room.id, { subtitle: e.target.value })}
                            aria-label="Room subtitle"
                            className="border border-[#1C1917]/15 bg-[#FDFBF7] px-3 py-1.5 text-sm focus:border-[#78350F] focus:outline-none dark:border-[#F5F1E8]/15 dark:bg-[#141311]"
                          />
                        </div>
                        <input
                          type="text"
                          value={room.description}
                          onChange={(e) => onUpdateRoom(room.id, { description: e.target.value })}
                          aria-label="Room description"
                          className="w-full border border-[#1C1917]/15 bg-[#FDFBF7] px-3 py-1.5 text-xs text-[#5C554C] focus:border-[#78350F] focus:outline-none dark:border-[#F5F1E8]/15 dark:bg-[#141311] dark:text-[#B3AA9C]"
                        />
                      </div>
                    );
                  })}
              </div>

              <form onSubmit={handleCreateRoom} className="space-y-3 border border-[#1C1917]/12 bg-[#F2EEE6]/60 p-4 dark:border-[#F5F1E8]/12 dark:bg-[#141311]">
                <p className="text-xs font-medium text-[#1C1917] dark:text-[#F5F1E8]">
                  Create a new exhibition wing
                </p>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <input
                    type="text"
                    value={newTitle}
                    onChange={(e) => setNewTitle(e.target.value)}
                    placeholder="Wing title (e.g. Family Travels)"
                    className="border border-[#1C1917]/15 bg-[#FDFBF7] px-3 py-2 text-sm focus:border-[#78350F] focus:outline-none dark:border-[#F5F1E8]/15 dark:bg-[#181613]"
                  />
                  <input
                    type="text"
                    value={newSubtitle}
                    onChange={(e) => setNewSubtitle(e.target.value)}
                    placeholder="Short subtitle"
                    className="border border-[#1C1917]/15 bg-[#FDFBF7] px-3 py-2 text-sm focus:border-[#78350F] focus:outline-none dark:border-[#F5F1E8]/15 dark:bg-[#181613]"
                  />
                </div>
                <input
                  type="text"
                  value={newDesc}
                  onChange={(e) => setNewDesc(e.target.value)}
                  placeholder="Wall introduction shown at the wing entrance"
                  className="w-full border border-[#1C1917]/15 bg-[#FDFBF7] px-3 py-2 text-sm focus:border-[#78350F] focus:outline-none dark:border-[#F5F1E8]/15 dark:bg-[#181613]"
                />
                <button
                  type="submit"
                  disabled={!newTitle.trim()}
                  className="inline-flex items-center gap-2 bg-[#1C1917] px-4 py-2 text-xs font-medium text-[#F7F4EE] hover:bg-[#78350F] disabled:opacity-40 cursor-pointer dark:bg-[#F5F1E8] dark:text-[#141311] dark:hover:bg-[#D4A373]"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  Add Wing
                </button>
              </form>
            </div>
          ) : (
            <form onSubmit={handleSaveSettings} className="space-y-5">
              <label className="block text-xs">
                <span className="text-[#5C554C] dark:text-[#B3AA9C]">Museum Name</span>
                <input
                  type="text"
                  value={museumName}
                  onChange={(e) => setMuseumName(e.target.value)}
                  className="mt-1.5 w-full border border-[#1C1917]/15 bg-[#FDFBF7] px-3 py-2 font-serif text-xl focus:border-[#78350F] focus:outline-none dark:border-[#F5F1E8]/15 dark:bg-[#141311]"
                />
              </label>

              <label className="block text-xs">
                <span className="text-[#5C554C] dark:text-[#B3AA9C]">Exhibition Subtitle</span>
                <input
                  type="text"
                  value={subtitle}
                  onChange={(e) => setSubtitle(e.target.value)}
                  className="mt-1.5 w-full border border-[#1C1917]/15 bg-[#FDFBF7] px-3 py-2 text-sm focus:border-[#78350F] focus:outline-none dark:border-[#F5F1E8]/15 dark:bg-[#141311]"
                />
              </label>

              <label className="block text-xs">
                <span className="text-[#5C554C] dark:text-[#B3AA9C]">Opening Ribbon Note</span>
                <input
                  type="text"
                  value={openingHours}
                  onChange={(e) => setOpeningHours(e.target.value)}
                  className="mt-1.5 w-full border border-[#1C1917]/15 bg-[#FDFBF7] px-3 py-2 text-sm focus:border-[#78350F] focus:outline-none dark:border-[#F5F1E8]/15 dark:bg-[#141311]"
                />
              </label>

              <label className="block text-xs">
                <span className="text-[#5C554C] dark:text-[#B3AA9C]">Curator&apos;s Statement</span>
                <textarea
                  value={curatorNote}
                  onChange={(e) => setCuratorNote(e.target.value)}
                  rows={4}
                  className="mt-1.5 w-full border border-[#1C1917]/15 bg-[#FDFBF7] px-3 py-2 text-sm leading-relaxed focus:border-[#78350F] focus:outline-none dark:border-[#F5F1E8]/15 dark:bg-[#141311]"
                />
              </label>

              <div className="grid grid-cols-2 gap-4">
                <label className="block text-xs">
                  <span className="text-[#5C554C] dark:text-[#B3AA9C]">Default Frame for New Uploads</span>
                  <select
                    value={defaultFrame}
                    onChange={(e) => setDefaultFrame(e.target.value as FrameStyle)}
                    className="mt-1.5 w-full border border-[#1C1917]/15 bg-[#FDFBF7] px-3 py-2 text-sm focus:border-[#78350F] focus:outline-none dark:border-[#F5F1E8]/15 dark:bg-[#141311]"
                  >
                    <option value="oak">Natural Oak</option>
                    <option value="ebony">Matte Ebony</option>
                    <option value="brass">Brushed Brass</option>
                    <option value="frameless">Gallery Frameless</option>
                  </select>
                </label>

                <label className="block text-xs">
                  <span className="text-[#5C554C] dark:text-[#B3AA9C]">Default Mat Border</span>
                  <select
                    value={defaultMat}
                    onChange={(e) => setDefaultMat(e.target.value as MatStyle)}
                    className="mt-1.5 w-full border border-[#1C1917]/15 bg-[#FDFBF7] px-3 py-2 text-sm focus:border-[#78350F] focus:outline-none dark:border-[#F5F1E8]/15 dark:bg-[#141311]"
                  >
                    <option value="generous">Wide Ivory Mat</option>
                    <option value="slim">Slim Mat</option>
                    <option value="none">No Mat</option>
                  </select>
                </label>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#1C1917]/10 pt-5 dark:border-[#F5F1E8]/10">
                {!confirmRestore ? (
                  <button
                    type="button"
                    onClick={() => setConfirmRestore(true)}
                    className="inline-flex items-center gap-1.5 text-xs text-[#6B6257] hover:text-[#78350F] cursor-pointer dark:text-[#9E9486] dark:hover:text-[#D4A373]"
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    Restore sample exhibition
                  </button>
                ) : (
                  <div className="flex items-center gap-3 text-xs">
                    <span className="text-[#78350F] dark:text-[#D4A373]">Reset to sample gallery?</span>
                    <button
                      type="button"
                      onClick={() => setConfirmRestore(false)}
                      className="text-[#5C554C] cursor-pointer dark:text-[#B3AA9C]"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onRestoreSamples();
                        onClose();
                      }}
                      className="bg-[#78350F] px-2.5 py-1 text-white cursor-pointer dark:bg-[#D4A373] dark:text-[#141311]"
                    >
                      Reset
                    </button>
                  </div>
                )}

                <button
                  type="submit"
                  className="bg-[#1C1917] px-6 py-2 text-sm font-medium text-[#F7F4EE] hover:bg-[#78350F] cursor-pointer dark:bg-[#F5F1E8] dark:text-[#141311] dark:hover:bg-[#D4A373]"
                >
                  Save Identity
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
