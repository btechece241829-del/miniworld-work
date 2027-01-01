import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Play, Plus } from 'lucide-react';
import { Artwork, MuseumRoom } from '../types/museum';
import { MuseumFrame } from './MuseumFrame';

interface ExhibitionHallProps {
  rooms: MuseumRoom[];
  artworks: Artwork[];
  activeRoomId: string | 'all';
  showSpotlights: boolean;
  onSelectRoom: (roomId: string | 'all') => void;
  onSelectArtwork: (artwork: Artwork) => void;
  onStartTour: () => void;
  onOpenUpload: () => void;
}

export function ExhibitionHall({
  rooms,
  artworks,
  activeRoomId,
  showSpotlights,
  onSelectRoom,
  onSelectArtwork,
  onStartTour,
  onOpenUpload,
}: ExhibitionHallProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);
  const [scrollProgress, setScrollProgress] = useState(0);

  const visibleRooms =
    activeRoomId === 'all'
      ? rooms.slice().sort((a, b) => a.order - b.order)
      : rooms.filter((room) => room.id === activeRoomId);

  const roomSections = visibleRooms
    .map((room) => ({
      room,
      works: artworks.filter((art) => art.roomId === room.id),
    }))
    .filter((section) => section.works.length > 0 || activeRoomId !== 'all');

  const updateScrollState = () => {
    const el = scrollRef.current;
    if (!el) return;
    const maxScroll = el.scrollWidth - el.clientWidth;
    setCanScrollLeft(el.scrollLeft > 12);
    setCanScrollRight(maxScroll > 12 && el.scrollLeft < maxScroll - 12);
    setScrollProgress(maxScroll > 0 ? Math.min(1, Math.max(0, el.scrollLeft / maxScroll)) : 1);
  };

  useEffect(() => {
    updateScrollState();
    const timer = window.setTimeout(updateScrollState, 120);
    window.addEventListener('resize', updateScrollState);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('resize', updateScrollState);
    };
  }, [activeRoomId, artworks.length, rooms.length]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTo({ left: 0, behavior: 'smooth' });
    }
  }, [activeRoomId]);

  const scrollHall = (direction: 'left' | 'right') => {
    const el = scrollRef.current;
    if (!el) return;
    const step = Math.max(360, Math.round(el.clientWidth * 0.68));
    el.scrollBy({
      left: direction === 'right' ? step : -step,
      behavior: 'smooth',
    });
  };

  return (
    <section
      id="walk-hall"
      aria-label="Exhibition Walk-Through Hall"
      className="relative w-full border-y border-[#1C1917]/10 dark:border-[#F5F1E8]/10 bg-[#F2EEE6] dark:bg-[#191714]"
    >
      {/* Subtle overhead gallery rail header */}
      <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-4 border-b border-[#1C1917]/8 px-6 py-4 sm:px-10 lg:px-12 dark:border-[#F5F1E8]/10">
        <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Exhibition rooms">
          <button
            type="button"
            role="tab"
            aria-selected={activeRoomId === 'all'}
            onClick={() => onSelectRoom('all')}
            className={`px-3 py-1.5 text-xs font-medium tracking-wide transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeRoomId === 'all'
                ? 'bg-[#1C1917] text-[#F7F4EE] dark:bg-[#F5F1E8] dark:text-[#141311]'
                : 'text-[#5C554C] hover:text-[#1C1917] dark:text-[#B3AA9C] dark:hover:text-[#F5F1E8]'
            }`}
          >
            All Wings
          </button>
          {rooms
            .slice()
            .sort((a, b) => a.order - b.order)
            .map((room) => (
              <button
                key={room.id}
                type="button"
                role="tab"
                aria-selected={activeRoomId === room.id}
                onClick={() => onSelectRoom(room.id)}
                className={`px-3 py-1.5 text-xs font-medium tracking-wide transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeRoomId === room.id
                    ? 'bg-[#1C1917] text-[#F7F4EE] dark:bg-[#F5F1E8] dark:text-[#141311]'
                    : 'text-[#5C554C] hover:text-[#1C1917] dark:text-[#B3AA9C] dark:hover:text-[#F5F1E8]'
                }`}
              >
                {room.code}: {room.title}
              </button>
            ))}
        </div>

        <div className="flex items-center gap-3 shrink-0">
          {artworks.length > 0 && (
            <button
              type="button"
              onClick={onStartTour}
              className="inline-flex items-center gap-2 px-3 py-1.5 text-xs font-medium text-[#1C1917] hover:text-[#78350F] transition-colors whitespace-nowrap shrink-0 cursor-pointer dark:text-[#F5F1E8] dark:hover:text-[#D4A373]"
            >
              <Play className="h-3.5 w-3.5" aria-hidden="true" />
              Guided Tour
            </button>
          )}
          <div className="flex items-center gap-1 border-l border-[#1C1917]/12 pl-3 dark:border-[#F5F1E8]/12">
            <button
              type="button"
              onClick={() => scrollHall('left')}
              disabled={!canScrollLeft}
              aria-label="Step left along gallery wall"
              className="flex h-9 w-9 items-center justify-center border border-[#1C1917]/15 text-[#1C1917] transition-colors hover:bg-[#1C1917]/5 disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer dark:border-[#F5F1E8]/15 dark:text-[#F5F1E8] dark:hover:bg-[#F5F1E8]/10"
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => scrollHall('right')}
              disabled={!canScrollRight}
              aria-label="Step right along gallery wall"
              className="flex h-9 w-9 items-center justify-center border border-[#1C1917]/15 text-[#1C1917] transition-colors hover:bg-[#1C1917]/5 disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer dark:border-[#F5F1E8]/15 dark:text-[#F5F1E8] dark:hover:bg-[#F5F1E8]/10"
            >
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>

      {/* Horizontal Walkable Museum Wall */}
      <div
        ref={scrollRef}
        onScroll={updateScrollState}
        className={`gallery-scroll relative overflow-x-auto overflow-y-hidden ${
          showSpotlights ? 'museum-wall-light' : ''
        }`}
      >
        <div className="relative flex min-h-[540px] sm:min-h-[610px] w-max items-stretch">
          {roomSections.length === 0 ? (
            <div className="flex w-screen max-w-[1440px] flex-col items-center justify-center px-6 py-24 text-center">
              <p className="font-serif text-3xl text-[#1C1917] dark:text-[#F5F1E8]">
                This wing awaits its first photograph
              </p>
              <p className="mt-3 max-w-md text-sm leading-relaxed text-[#5C554C] dark:text-[#B3AA9C]">
                Upload images from your device to hang them on this wall with custom framing and archival plaques.
              </p>
              <button
                type="button"
                onClick={onOpenUpload}
                className="mt-7 inline-flex items-center gap-2 bg-[#1C1917] px-5 py-2.5 text-sm font-medium text-[#F7F4EE] transition-colors hover:bg-[#78350F] cursor-pointer dark:bg-[#F5F1E8] dark:text-[#141311] dark:hover:bg-[#D4A373]"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                Add Photos
              </button>
            </div>
          ) : (
            roomSections.map(({ room, works }, sectionIndex) => (
              <div
                key={room.id}
                className={`flex items-stretch ${
                  sectionIndex > 0
                    ? 'border-l border-[#1C1917]/12 dark:border-[#F5F1E8]/12'
                    : ''
                }`}
              >
                {/* Wing Entrance Title Wall */}
                <div className="relative flex w-[280px] sm:w-[330px] shrink-0 flex-col justify-center px-8 sm:px-12 pb-20 pt-14">
                  <div className="font-mono text-[11px] uppercase tracking-[0.2em] text-[#78350F] dark:text-[#D4A373]">
                    {room.code}
                  </div>
                  <h3 className="mt-3 font-serif text-4xl sm:text-[42px] font-normal leading-[1.08] tracking-tight text-[#1C1917] dark:text-[#F5F1E8] headline-balance">
                    {room.title}
                  </h3>
                  <p className="mt-4 text-sm leading-relaxed text-[#5C554C] dark:text-[#B3AA9C]">
                    {room.description}
                  </p>
                  <div className="mt-8 border-t border-[#1C1917]/12 pt-4 font-mono text-[11px] tabular-nums text-[#5C554C] dark:border-[#F5F1E8]/12 dark:text-[#B3AA9C]">
                    {works.length} {works.length === 1 ? 'work on view' : 'works on view'}
                  </div>
                </div>

                {/* Framed Works Hung at Eye Level */}
                {works.length === 0 ? (
                  <div className="flex w-[320px] shrink-0 flex-col items-center justify-center px-10 pb-20">
                    <div className="flex h-[240px] w-full flex-col items-center justify-center border border-dashed border-[#1C1917]/20 px-6 text-center dark:border-[#F5F1E8]/20">
                      <p className="font-serif text-lg italic text-[#5C554C] dark:text-[#B3AA9C]">
                        Space reserved
                      </p>
                      <button
                        type="button"
                        onClick={onOpenUpload}
                        className="mt-4 text-xs font-medium text-[#78350F] underline underline-offset-4 hover:text-[#1C1917] cursor-pointer dark:text-[#D4A373] dark:hover:text-[#F5F1E8]"
                      >
                        Hang a photograph
                      </button>
                    </div>
                  </div>
                ) : (
                  works.map((work, idx) => {
                    const isPortrait = work.aspectRatio < 0.92;
                    const isWide = work.aspectRatio > 1.48;
                    const frameWidthClass = isPortrait
                      ? 'w-[250px] sm:w-[295px]'
                      : isWide
                      ? 'w-[380px] sm:w-[490px]'
                      : 'w-[310px] sm:w-[390px]';

                    return (
                      <article
                        key={work.id}
                        className="relative flex shrink-0 items-center px-10 sm:px-14 pb-20 pt-14"
                      >
                        {/* Optional Overhead Gallery Track Spotlight */}
                        {showSpotlights && (
                          <div
                            aria-hidden="true"
                            className="museum-spotlight pointer-events-none absolute inset-x-0 top-0 h-[85%]"
                          />
                        )}

                        <div className="relative z-10 flex items-end gap-6 sm:gap-7">
                          <div className={`${frameWidthClass} transition-transform duration-300 hover:-translate-y-1`}>
                            <MuseumFrame
                              src={work.imageUrl}
                              alt={work.title}
                              frameStyle={work.frameStyle}
                              matStyle={work.matStyle}
                              size="hall"
                              priority={sectionIndex === 0 && idx < 2}
                              imgClassName={
                                isPortrait
                                  ? 'aspect-[3/4]'
                                  : isWide
                                  ? 'aspect-[16/9]'
                                  : 'aspect-[4/3]'
                              }
                              onClick={() => onSelectArtwork(work)}
                            />
                          </div>

                          {/* Museum Wall Plaque */}
                          <button
                            type="button"
                            onClick={() => onSelectArtwork(work)}
                            className="group mb-1 w-[172px] sm:w-[188px] border border-[#1C1917]/10 bg-[#FAF7F2]/90 p-3.5 text-left transition-colors hover:border-[#78350F]/45 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#78350F] cursor-pointer dark:border-[#F5F1E8]/12 dark:bg-[#1E1B17]/95 dark:hover:border-[#D4A373]/50"
                          >
                            <p className="font-mono text-[10px] tabular-nums tracking-[0.14em] text-[#5C554C] dark:text-[#B3AA9C]">
                              {work.accessionNumber}
                            </p>
                            <h4 className="mt-1.5 font-serif text-[17px] font-medium leading-snug text-[#1C1917] group-hover:text-[#78350F] transition-colors dark:text-[#F5F1E8] dark:group-hover:text-[#D4A373]">
                              {work.title}
                            </h4>
                            <p className="mt-1 text-xs text-[#5C554C] dark:text-[#B3AA9C]">
                              {work.photographer} · <span className="tabular-nums">{work.year}</span>
                            </p>
                            {work.dimensions && (
                              <p className="mt-2 border-t border-[#1C1917]/8 pt-2 font-mono text-[10px] text-[#6B6257] dark:border-[#F5F1E8]/10 dark:text-[#9E9486]">
                                {work.dimensions}
                              </p>
                            )}
                          </button>
                        </div>
                      </article>
                    );
                  })
                )}
              </div>
            ))
          )}

          {/* Subtle breathing space at the far end of the hall */}
          <div className="flex w-[220px] shrink-0 flex-col items-center justify-center border-l border-[#1C1917]/10 px-8 pb-20 dark:border-[#F5F1E8]/10">
            <button
              type="button"
              onClick={onOpenUpload}
              className="group flex flex-col items-center gap-3 text-center text-[#5C554C] transition-colors hover:text-[#1C1917] cursor-pointer dark:text-[#B3AA9C] dark:hover:text-[#F5F1E8]"
            >
              <span className="flex h-12 w-12 items-center justify-center border border-[#1C1917]/20 transition-colors group-hover:border-[#78350F] group-hover:text-[#78350F] dark:border-[#F5F1E8]/20 dark:group-hover:border-[#D4A373] dark:group-hover:text-[#D4A373]">
                <Plus className="h-5 w-5" aria-hidden="true" />
              </span>
              <span className="font-serif text-lg">Add another photograph</span>
              <span className="text-xs text-[#6B6257] dark:text-[#9E9486]">
                Extend the gallery wall
              </span>
            </button>
          </div>

          {/* Architectural Baseboard & Gallery Floor Plinth */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-0 h-[54px] border-t border-[#1C1917]/14 museum-floor-plank dark:border-[#F5F1E8]/10"
          >
            <div className="h-[10px] w-full border-b border-[#1C1917]/10 bg-[#E7E0D4]/65 dark:border-[#F5F1E8]/10 dark:bg-[#0D0C0A]/80" />
          </div>
        </div>
      </div>

      {/* Subtle Hall Scroll Progress Bar */}
      <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-6 px-6 py-3 sm:px-10 lg:px-12">
        <span className="text-xs text-[#5C554C] dark:text-[#B3AA9C]">
          Scroll sideways or use arrows to walk the wall · Select any frame to inspect closely
        </span>
        <div className="hidden sm:flex items-center gap-3 w-44 shrink-0">
          <div className="h-[2px] flex-1 bg-[#1C1917]/12 dark:bg-[#F5F1E8]/15 overflow-hidden">
            <div
              className="h-full bg-[#78350F] dark:bg-[#D4A373] transition-transform duration-150 origin-left"
              style={{ transform: `scaleX(${Math.max(0.12, scrollProgress)})` }}
            />
          </div>
        </div>
      </div>
    </section>
  );
}
