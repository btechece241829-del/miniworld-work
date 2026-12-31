import { ArrowRight, Images } from 'lucide-react';
import { HERO_GALLERY_IMAGE } from '../data/seedMuseum';

interface WelcomeOverlayProps {
  museumName: string;
  subtitle: string;
  artworkCount: number;
  onEnter: () => void;
  onOpenAdmin: () => void;
}

export function WelcomeOverlay({
  museumName,
  subtitle,
  artworkCount,
  onEnter,
  onOpenAdmin,
}: WelcomeOverlayProps) {
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Welcome to ${museumName}`}
      className="fixed inset-0 z-40 flex items-center justify-center bg-[#141210]/72 p-5 sm:p-8"
    >
      <div className="grid w-full max-w-4xl grid-cols-1 overflow-hidden border border-[#F5F1E8]/18 bg-[#FAF7F2] text-[#1C1917] md:grid-cols-12 dark:bg-[#181613] dark:text-[#F5F1E8]">
        {/* Left Architectural Museum Preview Image */}
        <div className="relative min-h-[220px] bg-[#E5DEC9] md:col-span-5 md:min-h-[440px]">
          <img
            src={HERO_GALLERY_IMAGE}
            srcSet={`${HERO_GALLERY_IMAGE.replace(/\.webp$/i, '-640w.webp')} 640w, ${HERO_GALLERY_IMAGE} 1376w`}
            sizes="(max-width: 768px) 100vw, 380px"
            alt="Interior view of the virtual art museum atrium"
            decoding="async"
            referrerPolicy="no-referrer"
            className="h-full w-full object-cover"
          />
        </div>

        {/* Right Editorial Welcome Panel */}
        <div className="flex flex-col justify-between p-7 sm:p-10 md:col-span-7">
          <div>
            <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-[#78350F] dark:text-[#D4A373]">
              Interactive 3D Museum · {artworkCount} {artworkCount === 1 ? 'Work' : 'Works'}
            </p>
            <h1 className="mt-3 font-serif text-4xl sm:text-5xl font-normal leading-[1.06] tracking-tight headline-balance">
              {museumName}
            </h1>
            <p className="mt-3 text-sm leading-relaxed text-[#5C554C] dark:text-[#B3AA9C]">
              {subtitle}. Begin outdoors at the Ticket Pavilion, collect your digital pass, drive the grand tourer along the evening boulevard to the Security Gate, and explore the entire Grand Atrium and all three exhibition wings.
            </p>

            {/* Compact Control Guide */}
            <dl className="mt-7 grid grid-cols-2 gap-x-6 gap-y-2.5 border-y border-[#1C1917]/10 py-4 text-xs dark:border-[#F5F1E8]/10">
              <div className="flex items-center justify-between gap-2">
                <dt className="text-[#6B6257] dark:text-[#9E9486]">Walk / Drive</dt>
                <dd className="font-mono text-[#1C1917] dark:text-[#F5F1E8]">W A S D</dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-[#6B6257] dark:text-[#9E9486]">Mouse Look</dt>
                <dd className="font-mono text-[#1C1917] dark:text-[#F5F1E8]">Drag / Dbl-Click</dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-[#6B6257] dark:text-[#9E9486]">Ticket / Car / Gate</dt>
                <dd className="font-mono text-[#1C1917] dark:text-[#F5F1E8]">Press E</dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-[#6B6257] dark:text-[#9E9486]">Run</dt>
                <dd className="font-mono text-[#1C1917] dark:text-[#F5F1E8]">Shift</dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-[#6B6257] dark:text-[#9E9486]">Jump</dt>
                <dd className="font-mono text-[#1C1917] dark:text-[#F5F1E8]">Space</dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-[#6B6257] dark:text-[#9E9486]">Inspect Art</dt>
                <dd className="font-mono text-[#1C1917] dark:text-[#F5F1E8]">Click or E</dd>
              </div>
            </dl>
          </div>

          <div className="mt-8 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={onEnter}
              className="inline-flex flex-1 items-center justify-center gap-2.5 bg-[#1C1917] px-6 py-3 text-sm font-medium text-[#FAF7F2] transition-colors hover:bg-[#78350F] cursor-pointer dark:bg-[#F5F1E8] dark:text-[#141311] dark:hover:bg-[#D4A373]"
            >
              Begin Campus Visit
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={onOpenAdmin}
              className="inline-flex items-center gap-2 border border-[#1C1917]/20 px-4 py-3 text-sm font-medium text-[#1C1917] hover:bg-[#1C1917]/5 cursor-pointer dark:border-[#F5F1E8]/20 dark:text-[#F5F1E8] dark:hover:bg-[#F5F1E8]/10"
            >
              <Images className="h-4 w-4" aria-hidden="true" />
              Manage Photos
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
