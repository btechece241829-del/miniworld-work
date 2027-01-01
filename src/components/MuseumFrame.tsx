import { useEffect, useState } from 'react';
import { FrameStyle, MatStyle } from '../types/museum';

interface MuseumFrameProps {
  src: string;
  alt: string;
  frameStyle: FrameStyle;
  matStyle: MatStyle;
  aspectRatio?: number;
  className?: string;
  imgClassName?: string;
  priority?: boolean;
  onClick?: () => void;
  size?: 'hall' | 'card' | 'lightbox';
}

const FRAME_CLASSES: Record<FrameStyle, string> = {
  oak: 'p-[9px] sm:p-[11px] bg-gradient-to-br from-[#C8AD8A] via-[#A98A63] to-[#876946] ring-1 ring-[#6E5333]/35',
  ebony: 'p-[9px] sm:p-[11px] bg-gradient-to-br from-[#2B2825] via-[#1C1A18] to-[#0F0E0D] ring-1 ring-black/60',
  brass: 'p-[7px] sm:p-[8px] bg-gradient-to-br from-[#CBB07A] via-[#9D7F49] to-[#74592E] ring-1 ring-[#543E1C]/45',
  frameless: 'p-0 bg-transparent',
};

const MAT_PADDING: Record<'hall' | 'card' | 'lightbox', Record<MatStyle, string>> = {
  hall: {
    generous: 'p-6 sm:p-8 md:p-9',
    slim: 'p-3 sm:p-4',
    none: 'p-0',
  },
  card: {
    generous: 'p-4 sm:p-5',
    slim: 'p-2.5',
    none: 'p-0',
  },
  lightbox: {
    generous: 'p-5 sm:p-8 md:p-10',
    slim: 'p-3 sm:p-4',
    none: 'p-0',
  },
};

export function MuseumFrame({
  src,
  alt,
  frameStyle,
  matStyle,
  className = '',
  imgClassName = '',
  priority = false,
  onClick,
  size = 'card',
}: MuseumFrameProps) {
  const [hasError, setHasError] = useState(false);

  useEffect(() => {
    setHasError(false);
  }, [src]);

  const isFrameless = frameStyle === 'frameless';
  const effectiveMat: MatStyle = isFrameless && matStyle === 'none' ? 'none' : matStyle;
  const matClass =
    effectiveMat === 'none'
      ? 'p-0 bg-transparent'
      : `${MAT_PADDING[size][effectiveMat]} bg-[#FAF7F2] dark:bg-[#ECE7DD] shadow-[inset_0_1px_3px_rgba(28,25,23,0.12)]`;

  const innerContent = (
    <div
      className={`relative museum-frame-shadow transition-transform duration-300 ease-out ${FRAME_CLASSES[frameStyle]} ${className}`}
    >
      <div className={`relative ${matClass}`}>
        <div
          className={`relative overflow-hidden ${
            effectiveMat !== 'none' ? 'ring-1 ring-[#1C1917]/15' : ''
          } bg-[#E8E2D7] dark:bg-[#23201C]`}
        >
          {hasError ? (
            <div className="flex aspect-[4/3] w-full flex-col items-center justify-center bg-gradient-to-br from-[#EDE8DF] to-[#DFD7C9] px-6 py-10 text-center dark:from-[#26231F] dark:to-[#1B1916]">
              <svg
                className="mb-3 h-7 w-7 text-[#786F62] dark:text-[#9E9486]"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.25"
                aria-hidden="true"
              >
                <rect x="3" y="4" width="18" height="16" rx="1" />
                <circle cx="8.5" cy="9.5" r="1.5" />
                <path d="M21 15l-5-5L5 20" />
              </svg>
              <span className="font-serif text-base italic text-[#5C554C] dark:text-[#B3AA9C]">
                {alt}
              </span>
            </div>
          ) : (
            <img
              src={src}
              srcSet={
                size !== 'lightbox' &&
                /^\/src\/assets\/images\/[^/]+\.webp$/i.test(src) &&
                !/-640w\.webp$/i.test(src)
                  ? `${src.replace(/\.webp$/i, '-640w.webp')} 640w, ${src} 1200w`
                  : undefined
              }
              sizes={
                size === 'card'
                  ? '(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw'
                  : size === 'hall'
                    ? '(max-width: 768px) 92vw, 60vw'
                    : undefined
              }
              alt={alt}
              loading={priority ? 'eager' : 'lazy'}
              decoding="async"
              referrerPolicy="no-referrer"
              onError={() => setHasError(true)}
              className={`block w-full h-full object-cover select-none ${imgClassName}`}
            />
          )}
        </div>
      </div>
    </div>
  );

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className="group block text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-[#78350F] dark:focus-visible:ring-[#D4A373] focus-visible:ring-offset-4 focus-visible:ring-offset-[#F7F4EE] dark:focus-visible:ring-offset-[#141311] cursor-pointer"
        aria-label={`Inspect ${alt}`}
      >
        {innerContent}
      </button>
    );
  }

  return innerContent;
}
