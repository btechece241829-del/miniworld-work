import { useState } from 'react';
import { Check, Copy, Link2, X } from 'lucide-react';

interface ShareModalProps {
  museumName: string;
  artworkCount: number;
  hasPublishedUploads: boolean;
  onClose: () => void;
}

export function ShareModal({
  museumName,
  artworkCount,
  hasPublishedUploads,
  onClose,
}: ShareModalProps) {
  const [copied, setCopied] = useState(false);
  const shareUrl = typeof window !== 'undefined' ? window.location.href : '';

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2400);
    } catch {
      // Clipboard fallback ignored safely
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Share your museum exhibition"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 sm:p-6"
    >
      <div className="w-full max-w-lg border border-[#1C1917]/15 bg-[#FAF7F2] text-[#1C1917] dark:border-[#F5F1E8]/15 dark:bg-[#181613] dark:text-[#F5F1E8]">
        <div className="flex items-center justify-between border-b border-[#1C1917]/10 px-6 py-5 dark:border-[#F5F1E8]/10">
          <div>
            <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#78350F] dark:text-[#D4A373]">
              Exhibition Link
            </p>
            <h2 className="mt-1 font-serif text-3xl font-normal">Share {museumName}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close share dialog"
            className="flex h-9 w-9 items-center justify-center border border-[#1C1917]/15 hover:bg-[#1C1917]/5 cursor-pointer dark:border-[#F5F1E8]/15 dark:hover:bg-[#F5F1E8]/10"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="space-y-5 px-6 py-6">
          <p className="text-sm leading-relaxed text-[#5C554C] dark:text-[#B3AA9C]">
            Invite friends and family to walk through your {artworkCount}-work exhibition. Anyone opening this link sees the same published gallery and live artwork updates.
          </p>

          <div className="flex items-center gap-2">
            <div className="relative flex-1 min-w-0">
              <Link2
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6B6257] dark:text-[#9E9486]"
                aria-hidden="true"
              />
              <input
                type="text"
                readOnly
                value={shareUrl}
                aria-label="Exhibition link"
                className="w-full truncate border border-[#1C1917]/15 bg-[#FDFBF7] py-2.5 pl-9 pr-3 font-mono text-xs text-[#1C1917] focus:outline-none dark:border-[#F5F1E8]/15 dark:bg-[#141311] dark:text-[#F5F1E8]"
              />
            </div>
            <button
              type="button"
              onClick={() => void handleCopy()}
              className="inline-flex shrink-0 items-center gap-2 bg-[#1C1917] px-4 py-2.5 text-xs font-medium text-[#FAF7F2] hover:bg-[#78350F] cursor-pointer dark:bg-[#F5F1E8] dark:text-[#141311] dark:hover:bg-[#D4A373]"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  Copy Link
                </>
              )}
            </button>
          </div>

          {hasPublishedUploads && (
            <p className="border border-[#78350F]/25 bg-[#F2EEE6]/70 px-4 py-3 text-xs leading-relaxed text-[#5C554C] dark:border-[#D4A373]/25 dark:bg-[#141311] dark:text-[#B3AA9C]">
              All administrator photographs are stored centrally on the museum web server and appear automatically for every visitor across devices and browsers.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
