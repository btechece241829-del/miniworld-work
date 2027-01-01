import { Columns2, Home, Images, LayoutGrid, Play, RotateCcw, Share2, UserRound, X } from 'lucide-react';
import { GalleryViewMode } from '../types/museum';

interface PauseMenuModalProps {
  museumName: string;
  viewMode: GalleryViewMode;
  onResume: () => void;
  onReturnToEntrance: () => void;
  onResetVisit?: () => void;
  onChangeCharacter?: () => void;
  onOpenAdmin: () => void;
  onSwitchView: (mode: GalleryViewMode) => void;
  onOpenShare: () => void;
}

export function PauseMenuModal({
  museumName,
  viewMode,
  onResume,
  onReturnToEntrance,
  onResetVisit,
  onChangeCharacter,
  onOpenAdmin,
  onSwitchView,
  onOpenShare,
}: PauseMenuModalProps) {
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Museum Menu"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/58 p-5"
    >
      <div className="w-full max-w-md border border-[#1C1917]/15 bg-[#FAF7F2] text-[#1C1917] dark:border-[#F5F1E8]/15 dark:bg-[#181613] dark:text-[#F5F1E8]">
        <div className="flex items-center justify-between border-b border-[#1C1917]/10 px-6 py-5 dark:border-[#F5F1E8]/10">
          <div>
            <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-[#78350F] dark:text-[#D4A373]">
              Paused
            </p>
            <h2 className="mt-1 font-serif text-3xl font-normal">{museumName}</h2>
          </div>
          <button
            type="button"
            onClick={onResume}
            aria-label="Resume exploration"
            className="flex h-9 w-9 items-center justify-center border border-[#1C1917]/15 hover:bg-[#1C1917]/5 cursor-pointer dark:border-[#F5F1E8]/15 dark:hover:bg-[#F5F1E8]/10"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="space-y-2.5 p-6">
          <button
            type="button"
            onClick={onResume}
            className="flex w-full items-center justify-center gap-2 bg-[#1C1917] px-5 py-3 text-sm font-medium text-[#FAF7F2] hover:bg-[#78350F] cursor-pointer dark:bg-[#F5F1E8] dark:text-[#141311] dark:hover:bg-[#D4A373]"
          >
            <Play className="h-4 w-4" aria-hidden="true" />
            Resume Exploration
          </button>

          <button
            type="button"
            onClick={() => {
              onReturnToEntrance();
              onResume();
            }}
            className="flex w-full items-center justify-center gap-2 border border-[#1C1917]/18 px-5 py-2.5 text-sm font-medium hover:bg-[#1C1917]/5 cursor-pointer dark:border-[#F5F1E8]/18 dark:hover:bg-[#F5F1E8]/10"
          >
            <Home className="h-4 w-4" aria-hidden="true" />
            Return to Entrance
          </button>

          {onChangeCharacter && (
            <button
              type="button"
              onClick={() => {
                onResume();
                onChangeCharacter();
              }}
              className="flex w-full items-center justify-center gap-2 border border-[#1C1917]/18 px-5 py-2.5 text-sm font-medium hover:bg-[#1C1917]/5 cursor-pointer dark:border-[#F5F1E8]/18 dark:hover:bg-[#F5F1E8]/10"
            >
              <UserRound className="h-4 w-4" aria-hidden="true" />
              Change Character
            </button>
          )}

          {onResetVisit && (
            <button
              type="button"
              onClick={() => {
                onResetVisit();
                onResume();
              }}
              className="flex w-full items-center justify-center gap-2 border border-[#D4A373]/35 px-5 py-2.5 text-sm font-medium text-[#78350F] hover:bg-[#D4A373]/10 cursor-pointer dark:text-[#D4A373]"
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              Reset Visit (New Ticket)
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              onResume();
              onOpenAdmin();
            }}
            className="flex w-full items-center justify-center gap-2 border border-[#1C1917]/18 px-5 py-2.5 text-sm font-medium hover:bg-[#1C1917]/5 cursor-pointer dark:border-[#F5F1E8]/18 dark:hover:bg-[#F5F1E8]/10"
          >
            <Images className="h-4 w-4" aria-hidden="true" />
            Manage Photos & Music (Admin)
          </button>

          <button
            type="button"
            onClick={() => {
              onResume();
              onOpenShare();
            }}
            className="flex w-full items-center justify-center gap-2 border border-[#1C1917]/18 px-5 py-2.5 text-sm font-medium hover:bg-[#1C1917]/5 cursor-pointer dark:border-[#F5F1E8]/18 dark:hover:bg-[#F5F1E8]/10"
          >
            <Share2 className="h-4 w-4" aria-hidden="true" />
            Share Exhibition
          </button>

          <div className="pt-4">
            <p className="mb-2 text-xs text-[#6B6257] dark:text-[#9E9486]">Viewing Mode</p>
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { id: '3d', label: '3D Museum', Icon: Play },
                  { id: 'hall', label: '2D Hall', Icon: Columns2 },
                  { id: 'catalogue', label: 'Catalogue', Icon: LayoutGrid },
                ] as const
              ).map(({ id, label, Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    onSwitchView(id);
                    onResume();
                  }}
                  className={`flex flex-col items-center gap-1 border py-2.5 text-[11px] font-medium cursor-pointer ${
                    viewMode === id
                      ? 'border-[#1C1917] bg-[#1C1917] text-[#FAF7F2] dark:border-[#F5F1E8] dark:bg-[#F5F1E8] dark:text-[#141311]'
                      : 'border-[#1C1917]/15 text-[#5C554C] hover:bg-[#1C1917]/5 dark:border-[#F5F1E8]/15 dark:text-[#B3AA9C]'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                  {label}
                </button>
              ))}
            </div>
          </div>

          <p className="border-t border-[#1C1917]/10 pt-4 text-center font-mono text-[10px] text-[#6B6257] dark:border-[#F5F1E8]/10 dark:text-[#9E9486]">
            WASD Move · Shift Run · Space Jump · G Wave · E Interact
          </p>
        </div>
      </div>
    </div>
  );
}
