import { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { Columns2, LayoutGrid, Play, Share2 } from 'lucide-react';
import { DEFAULT_MUSEUM_STATE } from './data/seedMuseum';
import { isAdminUnlocked } from './lib/adminAuth';
import {
  applyGlobalScaleOnServer,
  deleteArtworkOnServer,
  fetchCentralGallery,
  updateArtworkOnServer,
} from './lib/galleryApi';
import { visitorSync } from './lib/visitorSync';
import {
  Artwork,
  FrameStyle,
  GalleryViewMode,
  MatStyle,
  MuseumState,
} from './types/museum';
import { CharacterSelectionScreen } from './components/CharacterSelectionScreen';
import { MuseumErrorBoundary } from './components/MuseumErrorBoundary';
import { PauseMenuModal } from './components/PauseMenuModal';

const LazyMuseumScene = lazy(() =>
  import('./museum3d/MuseumScene').then((m) => ({ default: m.MuseumScene }))
);
import {
  DEFAULT_MALE_APPEARANCE,
  getOrCreateVisitorSessionId,
  loadSavedProfilePreference,
  saveProfilePreference,
  VisitorAppearance,
  VisitorProfile,
} from './types/visitor';
import { AdminImageManager } from './components/AdminImageManager';
import { ArtworkLightbox } from './components/ArtworkLightbox';
import { EditArtworkModal } from './components/EditArtworkModal';
import { ExhibitionHall } from './components/ExhibitionHall';
import { CatalogueGrid } from './components/CatalogueGrid';
import { GuidedTour } from './components/GuidedTour';
import { ShareModal } from './components/ShareModal';

export default function App() {
  const [state, setState] = useState<MuseumState>(DEFAULT_MUSEUM_STATE);

  const [hasEntered, setHasEntered] = useState(false);
  const [museumMountReady, setMuseumMountReady] = useState(false);
  const [sceneRetryKey, setSceneRetryKey] = useState(0);
  const [showCharacterEditor, setShowCharacterEditor] = useState(false);
  const [visitorProfile, setVisitorProfile] = useState<VisitorProfile | null>(null);
  const savedPref = useMemo(() => loadSavedProfilePreference(), []);
  const sessionId = useMemo(() => getOrCreateVisitorSessionId(), []);
  const [paused, setPaused] = useState(false);
  const [viewMode, setViewMode] = useState<GalleryViewMode>('3d');
  const [activeRoomId, setActiveRoomId] = useState<string | 'all'>('all');
  const [selectedArtworkId, setSelectedArtworkId] = useState<string | null>(null);
  const [editingArtwork, setEditingArtwork] = useState<Artwork | null>(null);
  const [showAdmin, setShowAdmin] = useState(false);
  const [showShare, setShowShare] = useState(false);
  const [showTour, setShowTour] = useState(false);
  const [campusModalOpen, setCampusModalOpen] = useState(false);
  const [resetEntranceNonce, setResetEntranceNonce] = useState(0);
  const [resetVisitNonce, setResetVisitNonce] = useState(0);
  const updateTimersRef = useRef<Map<string, number>>(new Map());

  const applyGalleryState = (gallery: MuseumState) => {
    setState({
      ...gallery,
      settings: { ...gallery.settings, lightingMode: 'evening' },
    });
    setSelectedArtworkId((cur) =>
      cur && !gallery.artworks.some((a) => a.id === cur) ? null : cur
    );
    setEditingArtwork((cur) =>
      cur ? gallery.artworks.find((a) => a.id === cur.id) ?? null : null
    );
  };

  // Load centralized museum collection from web backend + keep live WebSocket sync active
  useEffect(() => {
    let mounted = true;

    const loadFromServer = () => {
      void fetchCentralGallery()
        .then((gallery) => {
          if (mounted) applyGalleryState(gallery);
        })
        .catch(() => {
          // Keep current state until connection succeeds
        });
    };

    loadFromServer();
    visitorSync.ensureGalleryConnected();

    const unsub = visitorSync.subscribe((ev) => {
      if (!mounted) return;
      if (ev.type === 'gallery:sync') {
        applyGalleryState(ev.gallery);
      } else if (ev.type === 'connected') {
        loadFromServer();
      }
    });

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        loadFromServer();
        visitorSync.ensureGalleryConnected();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      mounted = false;
      unsub();
      document.removeEventListener('visibilitychange', handleVisibility);
      for (const timer of updateTimersRef.current.values()) {
        window.clearTimeout(timer);
      }
      updateTimersRef.current.clear();
    };
  }, []);

  // Always lock application into Evening Vault mode
  useEffect(() => {
    document.documentElement.classList.add('dark');
    document.title = `${state.settings.museumName} — 3D Virtual Museum`;
  }, [state.settings.museumName]);

  // Global P / Escape shortcut to toggle Pause Menu while exploring 3D
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && document.querySelector('.dj-dock')) return;
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (
        hasEntered &&
        !selectedArtworkId &&
        !editingArtwork &&
        !showAdmin &&
        !showShare &&
        !showTour &&
        !campusModalOpen &&
        viewMode === '3d' &&
        (e.key === 'p' || e.key === 'P' || e.key === 'Escape')
      ) {
        e.preventDefault();
        setPaused((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [hasEntered, selectedArtworkId, editingArtwork, showAdmin, showShare, showTour, campusModalOpen, viewMode]);

  const sortedRooms = useMemo(
    () => state.rooms.slice().sort((a, b) => a.order - b.order),
    [state.rooms]
  );

  const selectedIndex = useMemo(
    () => state.artworks.findIndex((a) => a.id === selectedArtworkId),
    [state.artworks, selectedArtworkId]
  );
  const selectedArtwork = selectedIndex >= 0 ? state.artworks[selectedIndex] : null;
  const selectedRoom = selectedArtwork
    ? state.rooms.find((r) => r.id === selectedArtwork.roomId)
    : undefined;

  const hasPublishedUploads = useMemo(
    () => state.artworks.some((a) => !a.isSample),
    [state.artworks]
  );

  const is3DActive =
    viewMode === '3d' &&
    hasEntered &&
    !showCharacterEditor &&
    !paused &&
    !selectedArtworkId &&
    !editingArtwork &&
    !showAdmin &&
    !showShare &&
    !showTour;

  // Idle-prefetch the lazy MuseumScene bundle while the visitor chooses their character (warms JS cache without mounting WebGL)
  useEffect(() => {
    if (hasEntered) return;
    const prefetch = () => {
      void import('./museum3d/MuseumScene').catch(() => {});
    };
    const w = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (typeof w.requestIdleCallback === 'function') {
      const id = w.requestIdleCallback(prefetch, { timeout: 1800 });
      return () => w.cancelIdleCallback?.(id);
    }
    const timer = window.setTimeout(prefetch, 800);
    return () => window.clearTimeout(timer);
  }, [hasEntered]);

  // Wait one animation frame after exiting CharacterSelectionScreen so its preview WebGL context is fully released before mounting MuseumScene
  useEffect(() => {
    if (!hasEntered) {
      setMuseumMountReady(false);
      return;
    }
    const raf = window.requestAnimationFrame(() => setMuseumMountReady(true));
    return () => window.cancelAnimationFrame(raf);
  }, [hasEntered]);

  const handleConfirmCharacter = (displayName: string, appearance: VisitorAppearance) => {
    saveProfilePreference(displayName, appearance);
    setVisitorProfile({ id: sessionId, displayName, appearance });
    setHasEntered(true);
    setShowCharacterEditor(false);
  };

  const handleToggleSpotlights = () => {
    setState((prev) => ({
      ...prev,
      settings: {
        ...prev.settings,
        showSpotlights: !prev.settings.showSpotlights,
      },
    }));
  };

  const handleUpdateArtwork = (updated: Artwork, immediate = false) => {
    if (!isAdminUnlocked()) return;
    setState((prev) => ({
      ...prev,
      artworks: prev.artworks.map((a) => (a.id === updated.id ? updated : a)),
    }));

    const existingTimer = updateTimersRef.current.get(updated.id);
    if (existingTimer !== undefined) {
      window.clearTimeout(existingTimer);
    }

    const patch: Partial<Artwork> = {
      title: updated.title,
      year: updated.year,
      dateTaken: updated.dateTaken,
      location: updated.location,
      photographer: updated.photographer,
      roomId: updated.roomId,
      story: updated.story,
      frameStyle: updated.frameStyle,
      matStyle: updated.matStyle,
      scale: updated.scale,
      featured: updated.featured,
      medium: updated.medium,
      dimensions: updated.dimensions,
      cameraMeta: updated.cameraMeta,
    };

    if (immediate) {
      void updateArtworkOnServer(updated.id, patch)
        .then(({ gallery }) => applyGalleryState(gallery))
        .catch(() => {});
      return;
    }

    const timer = window.setTimeout(() => {
      updateTimersRef.current.delete(updated.id);
      void updateArtworkOnServer(updated.id, patch)
        .then(({ gallery }) => applyGalleryState(gallery))
        .catch(() => {});
    }, 320);
    updateTimersRef.current.set(updated.id, timer);
  };

  const handleApplyScaleAll = (scale: number) => {
    if (!isAdminUnlocked()) return;
    setState((prev) => ({
      ...prev,
      artworks: prev.artworks.map((a) => ({ ...a, scale })),
    }));
    void applyGlobalScaleOnServer(scale)
      .then((gallery) => applyGalleryState(gallery))
      .catch(() => {});
  };

  const handleUpdateFrame = (artworkId: string, frameStyle: FrameStyle, matStyle: MatStyle) => {
    if (!isAdminUnlocked()) return;
    setState((prev) => ({
      ...prev,
      artworks: prev.artworks.map((a) =>
        a.id === artworkId ? { ...a, frameStyle, matStyle } : a
      ),
    }));
    void updateArtworkOnServer(artworkId, { frameStyle, matStyle })
      .then(({ gallery }) => applyGalleryState(gallery))
      .catch(() => {});
  };

  const handleToggleFeatured = (artworkId: string) => {
    if (!isAdminUnlocked()) return;
    const current = state.artworks.find((a) => a.id === artworkId);
    if (!current) return;
    const nextFeatured = !current.featured;
    setState((prev) => ({
      ...prev,
      artworks: prev.artworks.map((a) =>
        a.id === artworkId ? { ...a, featured: nextFeatured } : a
      ),
    }));
    void updateArtworkOnServer(artworkId, { featured: nextFeatured })
      .then(({ gallery }) => applyGalleryState(gallery))
      .catch(() => {});
  };

  const handleDeleteArtwork = (artworkId: string) => {
    if (!isAdminUnlocked()) return;
    void deleteArtworkOnServer(artworkId)
      .then((gallery) => applyGalleryState(gallery))
      .catch(() => {});
    if (selectedArtworkId === artworkId) {
      setSelectedArtworkId(null);
    }
  };

  return (
    <div className="min-h-screen bg-[#F7F4EE] text-[#1C1917] dark:bg-[#141311] dark:text-[#F5F1E8]">
      {viewMode === '3d' ? (
        <>
          {hasEntered && museumMountReady && (
            <MuseumErrorBoundary
              onRetry={() => setSceneRetryKey((k) => k + 1)}
              onOpen2D={() => setViewMode('hall')}
              onOpenAdmin={() => setShowAdmin(true)}
            >
              <Suspense
                fallback={
                  <div className="fixed inset-0 flex flex-col items-center justify-center bg-[radial-gradient(ellipse_at_50%_40%,#241D16_0%,#12100E_70%)] px-6 text-center text-[#F5F1E8]">
                    <p className="font-mono text-[10px] uppercase tracking-[0.26em] text-[#D4A373]">
                      {state.settings.museumName}
                    </p>
                    <p className="mt-2.5 font-serif text-2xl font-normal tracking-tight sm:text-3xl">
                      Loading museum world…
                    </p>
                    <div className="mt-5 h-[2px] w-48 overflow-hidden bg-[#F5F1E8]/15">
                      <div className="h-full w-1/2 animate-pulse bg-[#D4A373]" />
                    </div>
                    <p className="mt-3 font-mono text-[10px] tracking-[0.12em] text-[#9E9486]">
                      Initializing 3D environment
                    </p>
                  </div>
                }
              >
                <LazyMuseumScene
                  key={sceneRetryKey}
                  artworks={state.artworks}
                  settings={state.settings}
                  visitorProfile={visitorProfile}
                  active={is3DActive}
                  paused={paused}
                  resetEntranceNonce={resetEntranceNonce}
                  resetVisitNonce={resetVisitNonce}
                  onTogglePause={() => setPaused((p) => !p)}
                  onOpenArtwork={(art) => setSelectedArtworkId(art.id)}
                  onOpenAdmin={() => setShowAdmin(true)}
                  onToggleSpotlights={handleToggleSpotlights}
                  onModalOpenChange={setCampusModalOpen}
                  onTimeExpired={() => {
                    setSelectedArtworkId(null);
                    setEditingArtwork(null);
                    setShowTour(false);
                    setShowShare(false);
                  }}
                />
              </Suspense>
            </MuseumErrorBoundary>
          )}

          {hasEntered && !museumMountReady && (
            <div className="fixed inset-0 flex flex-col items-center justify-center bg-[radial-gradient(ellipse_at_50%_40%,#241D16_0%,#12100E_70%)] px-6 text-center text-[#F5F1E8]">
              <p className="font-mono text-[10px] uppercase tracking-[0.26em] text-[#D4A373]">
                {state.settings.museumName}
              </p>
              <p className="mt-2.5 font-serif text-2xl font-normal tracking-tight sm:text-3xl">
                Entering gallery campus…
              </p>
              <div className="mt-5 h-[2px] w-48 overflow-hidden bg-[#F5F1E8]/15">
                <div className="h-full w-1/3 animate-pulse bg-[#D4A373]" />
              </div>
              <p className="mt-3 font-mono text-[10px] tracking-[0.12em] text-[#9E9486]">
                Releasing character preview
              </p>
            </div>
          )}

          {(!hasEntered || showCharacterEditor) && (
            <CharacterSelectionScreen
              museumName={state.settings.museumName}
              artworkCount={state.artworks.length}
              initialName={visitorProfile?.displayName ?? savedPref?.displayName ?? ''}
              initialAppearance={
                visitorProfile?.appearance ?? savedPref?.appearance ?? DEFAULT_MALE_APPEARANCE
              }
              isReturningEdit={hasEntered && showCharacterEditor}
              onConfirm={handleConfirmCharacter}
              onCancel={() => setShowCharacterEditor(false)}
              onOpenAdmin={() => setShowAdmin(true)}
            />
          )}
        </>
      ) : (
        <div className="min-h-screen flex flex-col">
          {/* Clean 3-Zone Top Bar for 2D Gallery & Catalogue modes */}
          <header className="sticky top-0 z-30 border-b border-[#1C1917]/10 bg-[#F7F4EE]/95 backdrop-blur-sm dark:border-[#F5F1E8]/10 dark:bg-[#141311]/95">
            <div className="mx-auto flex h-16 max-w-[1440px] items-center justify-between gap-8 px-6 sm:px-10 lg:px-12">
              <button
                type="button"
                onClick={() => setViewMode('3d')}
                className="font-serif text-2xl font-medium tracking-tight text-[#1C1917] whitespace-nowrap shrink-0 cursor-pointer dark:text-[#F5F1E8]"
              >
                {state.settings.museumName}
              </button>

              <nav className="hidden md:flex items-center gap-7 text-sm text-[#5C554C] dark:text-[#B3AA9C]">
                <button
                  type="button"
                  onClick={() => setViewMode('3d')}
                  className="inline-flex items-center gap-1.5 hover:text-[#1C1917] whitespace-nowrap shrink-0 cursor-pointer dark:hover:text-[#F5F1E8]"
                >
                  <Play className="h-3.5 w-3.5" aria-hidden="true" />
                  3D Museum
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('hall')}
                  className={`inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                    viewMode === 'hall' ? 'text-[#1C1917] font-medium dark:text-[#F5F1E8]' : 'hover:text-[#1C1917] dark:hover:text-[#F5F1E8]'
                  }`}
                >
                  <Columns2 className="h-3.5 w-3.5" aria-hidden="true" />
                  2D Hall
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('catalogue')}
                  className={`inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                    viewMode === 'catalogue' ? 'text-[#1C1917] font-medium dark:text-[#F5F1E8]' : 'hover:text-[#1C1917] dark:hover:text-[#F5F1E8]'
                  }`}
                >
                  <LayoutGrid className="h-3.5 w-3.5" aria-hidden="true" />
                  Catalogue
                </button>
                <button
                  type="button"
                  onClick={() => setShowShare(true)}
                  className="inline-flex items-center gap-1.5 hover:text-[#1C1917] whitespace-nowrap shrink-0 cursor-pointer dark:hover:text-[#F5F1E8]"
                >
                  <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
                  Share
                </button>
              </nav>

              <button
                type="button"
                onClick={() => setShowAdmin(true)}
                className="bg-[#1C1917] px-4 py-2 text-xs font-medium text-[#F7F4EE] hover:bg-[#78350F] whitespace-nowrap shrink-0 cursor-pointer dark:bg-[#F5F1E8] dark:text-[#141311] dark:hover:bg-[#D4A373]"
              >
                Admin Library
              </button>
            </div>
          </header>

          <div className="flex-1 pt-2">
            {viewMode === 'hall' ? (
              <ExhibitionHall
                rooms={sortedRooms}
                artworks={state.artworks}
                activeRoomId={activeRoomId}
                showSpotlights={state.settings.showSpotlights}
                onSelectRoom={setActiveRoomId}
                onSelectArtwork={(art) => setSelectedArtworkId(art.id)}
                onStartTour={() => setShowTour(true)}
                onOpenUpload={() => setShowAdmin(true)}
              />
            ) : (
              <CatalogueGrid
                rooms={sortedRooms}
                artworks={state.artworks}
                activeRoomId={activeRoomId}
                onSelectRoom={setActiveRoomId}
                onSelectArtwork={(art) => setSelectedArtworkId(art.id)}
                onOpenUpload={() => setShowAdmin(true)}
              />
            )}
          </div>
        </div>
      )}

      {/* Pause / Exploration Menu */}
      {paused && (
        <PauseMenuModal
          museumName={state.settings.museumName}
          viewMode={viewMode}
          onResume={() => setPaused(false)}
          onReturnToEntrance={() => setResetEntranceNonce((n) => n + 1)}
          onResetVisit={() => setResetVisitNonce((n) => n + 1)}
          onChangeCharacter={() => {
            setViewMode('3d');
            setShowCharacterEditor(true);
          }}
          onOpenAdmin={() => setShowAdmin(true)}
          onSwitchView={(mode) => {
            setViewMode(mode);
            if (mode === '3d') setHasEntered(true);
          }}
          onOpenShare={() => setShowShare(true)}
        />
      )}

      {/* Administrator Image Management Modal */}
      {showAdmin && (
        <AdminImageManager
          rooms={sortedRooms}
          artworks={state.artworks}
          defaultFrame={state.settings.defaultFrame}
          defaultMat={state.settings.defaultMat}
          onClose={() => setShowAdmin(false)}
          onGallerySynced={applyGalleryState}
          onUpdateArtwork={handleUpdateArtwork}
          onApplyScaleAll={handleApplyScaleAll}
          onDeleteArtwork={handleDeleteArtwork}
        />
      )}

      {/* Full-Screen Artwork Viewer (Triggered by E or Click on Exhibit) */}
      {selectedArtwork && (
        <ArtworkLightbox
          artwork={selectedArtwork}
          room={selectedRoom}
          totalCount={state.artworks.length}
          currentIndex={selectedIndex}
          onClose={() => setSelectedArtworkId(null)}
          onPrev={() => {
            const prevIdx =
              (selectedIndex - 1 + state.artworks.length) % state.artworks.length;
            setSelectedArtworkId(state.artworks[prevIdx].id);
          }}
          onNext={() => {
            const nextIdx = (selectedIndex + 1) % state.artworks.length;
            setSelectedArtworkId(state.artworks[nextIdx].id);
          }}
          onUpdateFrame={handleUpdateFrame}
          onToggleFeatured={handleToggleFeatured}
          onEdit={(art) => setEditingArtwork(art)}
          onDelete={handleDeleteArtwork}
        />
      )}

      {editingArtwork && (
        <EditArtworkModal
          artwork={editingArtwork}
          rooms={sortedRooms}
          onClose={() => setEditingArtwork(null)}
          onSave={(updated) => handleUpdateArtwork(updated, true)}
        />
      )}

      {showTour && state.artworks.length > 0 && (
        <GuidedTour
          artworks={state.artworks}
          rooms={sortedRooms}
          onClose={() => setShowTour(false)}
        />
      )}

      {showShare && (
        <ShareModal
          museumName={state.settings.museumName}
          artworkCount={state.artworks.length}
          hasPublishedUploads={hasPublishedUploads}
          onClose={() => setShowShare(false)}
        />
      )}
    </div>
  );
}
