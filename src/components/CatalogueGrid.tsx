import { useMemo, useState } from 'react';
import { Plus, Search, X } from 'lucide-react';
import { Artwork, MuseumRoom } from '../types/museum';
import { MuseumFrame } from './MuseumFrame';

interface CatalogueGridProps {
  rooms: MuseumRoom[];
  artworks: Artwork[];
  activeRoomId: string | 'all';
  onSelectRoom: (roomId: string | 'all') => void;
  onSelectArtwork: (artwork: Artwork) => void;
  onOpenUpload: () => void;
}

type SortOption = 'curated' | 'newest' | 'oldest' | 'title';

export function CatalogueGrid({
  rooms,
  artworks,
  activeRoomId,
  onSelectRoom,
  onSelectArtwork,
  onOpenUpload,
}: CatalogueGridProps) {
  const [query, setQuery] = useState('');
  const [sortBy, setSortBy] = useState<SortOption>('curated');

  const roomById = useMemo(() => {
    const map = new Map<string, MuseumRoom>();
    rooms.forEach((r) => map.set(r.id, r));
    return map;
  }, [rooms]);

  const filteredWorks = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = artworks.filter((art) => {
      if (activeRoomId !== 'all' && art.roomId !== activeRoomId) return false;
      if (!q) return true;
      const room = roomById.get(art.roomId);
      return (
        art.title.toLowerCase().includes(q) ||
        art.location.toLowerCase().includes(q) ||
        art.year.toLowerCase().includes(q) ||
        art.photographer.toLowerCase().includes(q) ||
        art.accessionNumber.toLowerCase().includes(q) ||
        art.story.toLowerCase().includes(q) ||
        (room?.title.toLowerCase().includes(q) ?? false)
      );
    });

    const sorted = [...list];
    if (sortBy === 'newest') {
      sorted.sort((a, b) => Number(b.year || 0) - Number(a.year || 0) || b.createdAt - a.createdAt);
    } else if (sortBy === 'oldest') {
      sorted.sort((a, b) => Number(a.year || 0) - Number(b.year || 0) || a.createdAt - b.createdAt);
    } else if (sortBy === 'title') {
      sorted.sort((a, b) => a.title.localeCompare(b.title));
    }
    return sorted;
  }, [artworks, activeRoomId, query, sortBy, roomById]);

  return (
    <section
      id="catalogue"
      aria-label="Permanent Collection Catalogue"
      className="mx-auto max-w-[1440px] px-6 py-12 sm:px-10 lg:px-12"
    >
      {/* Filter & Search Bar */}
      <div className="flex flex-col gap-5 border-b border-[#1C1917]/12 pb-6 lg:flex-row lg:items-center lg:justify-between dark:border-[#F5F1E8]/12">
        <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Filter catalogue by wing">
          <button
            type="button"
            role="tab"
            aria-selected={activeRoomId === 'all'}
            onClick={() => onSelectRoom('all')}
            className={`px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeRoomId === 'all'
                ? 'bg-[#1C1917] text-[#F7F4EE] dark:bg-[#F5F1E8] dark:text-[#141311]'
                : 'text-[#5C554C] hover:text-[#1C1917] dark:text-[#B3AA9C] dark:hover:text-[#F5F1E8]'
            }`}
          >
            All Works ({artworks.length})
          </button>
          {rooms
            .slice()
            .sort((a, b) => a.order - b.order)
            .map((room) => {
              const count = artworks.filter((a) => a.roomId === room.id).length;
              return (
                <button
                  key={room.id}
                  type="button"
                  role="tab"
                  aria-selected={activeRoomId === room.id}
                  onClick={() => onSelectRoom(room.id)}
                  className={`px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    activeRoomId === room.id
                      ? 'bg-[#1C1917] text-[#F7F4EE] dark:bg-[#F5F1E8] dark:text-[#141311]'
                      : 'text-[#5C554C] hover:text-[#1C1917] dark:text-[#B3AA9C] dark:hover:text-[#F5F1E8]'
                  }`}
                >
                  {room.title} ({count})
                </button>
              );
            })}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="relative flex-1 sm:flex-none sm:w-64">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#6B6257] dark:text-[#9E9486]"
              aria-hidden="true"
            />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search title, year, place..."
              aria-label="Search collection"
              className="w-full border border-[#1C1917]/15 bg-[#FDFBF7] py-2 pl-9 pr-8 text-sm text-[#1C1917] placeholder:text-[#7D7468] focus:border-[#78350F] focus:outline-none dark:border-[#F5F1E8]/15 dark:bg-[#1C1A17] dark:text-[#F5F1E8] dark:placeholder:text-[#8B8275] dark:focus:border-[#D4A373]"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="Clear search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#6B6257] hover:text-[#1C1917] cursor-pointer dark:text-[#9E9486] dark:hover:text-[#F5F1E8]"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </div>

          <label className="sr-only" htmlFor="catalogue-sort">
            Sort works
          </label>
          <select
            id="catalogue-sort"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as SortOption)}
            className="border border-[#1C1917]/15 bg-[#FDFBF7] px-3 py-2 text-sm text-[#1C1917] focus:border-[#78350F] focus:outline-none cursor-pointer dark:border-[#F5F1E8]/15 dark:bg-[#1C1A17] dark:text-[#F5F1E8] dark:focus:border-[#D4A373]"
          >
            <option value="curated">Curated order</option>
            <option value="newest">Year: newest first</option>
            <option value="oldest">Year: oldest first</option>
            <option value="title">Title: A–Z</option>
          </select>
        </div>
      </div>

      {/* Results */}
      {filteredWorks.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-24 text-center">
          <p className="font-serif text-3xl text-[#1C1917] dark:text-[#F5F1E8]">
            No matching photographs
          </p>
          <p className="mt-2 max-w-md text-sm text-[#5C554C] dark:text-[#B3AA9C]">
            {query
              ? 'Try clearing your search or selecting another exhibition wing.'
              : 'This exhibition wing is empty. Add your first photograph to begin cataloguing.'}
          </p>
          <div className="mt-6 flex items-center gap-4">
            {query && (
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  onSelectRoom('all');
                }}
                className="border border-[#1C1917]/20 px-4 py-2 text-sm font-medium text-[#1C1917] hover:bg-[#1C1917]/5 cursor-pointer dark:border-[#F5F1E8]/20 dark:text-[#F5F1E8] dark:hover:bg-[#F5F1E8]/10"
              >
                Reset filters
              </button>
            )}
            <button
              type="button"
              onClick={onOpenUpload}
              className="inline-flex items-center gap-2 bg-[#1C1917] px-5 py-2 text-sm font-medium text-[#F7F4EE] hover:bg-[#78350F] cursor-pointer dark:bg-[#F5F1E8] dark:text-[#141311] dark:hover:bg-[#D4A373]"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Add Photos
            </button>
          </div>
        </div>
      ) : (
        <div className="mt-10 grid grid-cols-1 gap-x-10 gap-y-14 sm:grid-cols-2 lg:grid-cols-3">
          {filteredWorks.map((work) => {
            const room = roomById.get(work.roomId);
            const isPortrait = work.aspectRatio < 0.92;
            const isWide = work.aspectRatio > 1.48;

            return (
              <article key={work.id} className="flex flex-col">
                <div className="flex flex-1 items-center justify-center bg-[#EFEAE0]/70 p-7 sm:p-9 dark:bg-[#1C1A17]">
                  <div className={isPortrait ? 'w-[74%]' : 'w-full'}>
                    <MuseumFrame
                      src={work.imageUrl}
                      alt={work.title}
                      frameStyle={work.frameStyle}
                      matStyle={work.matStyle}
                      size="card"
                      imgClassName={
                        isPortrait ? 'aspect-[3/4]' : isWide ? 'aspect-[16/9]' : 'aspect-[4/3]'
                      }
                      onClick={() => onSelectArtwork(work)}
                    />
                  </div>
                </div>

                <div className="mt-4 flex flex-col">
                  <div className="flex items-center gap-2 text-xs text-[#5C554C] dark:text-[#B3AA9C]">
                    <span className="font-mono text-[11px] tabular-nums">{work.accessionNumber}</span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">{work.year}</span>
                    {room && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{room.title}</span>
                      </>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => onSelectArtwork(work)}
                    className="mt-1.5 text-left font-serif text-2xl font-medium leading-snug text-[#1C1917] transition-colors hover:text-[#78350F] cursor-pointer dark:text-[#F5F1E8] dark:hover:text-[#D4A373]"
                  >
                    {work.title}
                  </button>
                  <p className="mt-1 line-clamp-2 text-sm leading-relaxed text-[#5C554C] dark:text-[#B3AA9C]">
                    {work.location}
                  </p>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
