import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp } from 'lucide-react';
import { TouchInputState } from '../museum3d/VisitorCharacter';

interface MobileTouchControlsProps {
  touchInputRef: React.MutableRefObject<TouchInputState>;
  canInteract: boolean;
  onInteract: () => void;
}

export function MobileTouchControls({
  touchInputRef,
  canInteract,
  onInteract,
}: MobileTouchControlsProps) {
  const bind = (key: 'forward' | 'backward' | 'left' | 'right' | 'run') => ({
    onPointerDown: (e: React.PointerEvent) => {
      e.stopPropagation();
      touchInputRef.current[key] = true;
    },
    onPointerUp: () => {
      touchInputRef.current[key] = false;
    },
    onPointerLeave: () => {
      touchInputRef.current[key] = false;
    },
    onPointerCancel: () => {
      touchInputRef.current[key] = false;
    },
  });

  const btnClass =
    'flex h-10 w-10 items-center justify-center border border-[#F5F1E8]/24 bg-[#12100E]/32 text-[#F5F1E8] active:bg-[#D4A373] active:text-[#141311] select-none touch-none';

  return (
    <div className="md:hidden pointer-events-none fixed inset-x-4 bottom-4 z-30 flex items-end justify-between">
      {/* Directional Pad */}
      <div className="pointer-events-auto grid grid-cols-3 gap-1">
        <div />
        <button type="button" aria-label="Move forward" className={btnClass} {...bind('forward')}>
          <ArrowUp className="h-4 w-4" />
        </button>
        <div />
        <button type="button" aria-label="Move left" className={btnClass} {...bind('left')}>
          <ArrowLeft className="h-4 w-4" />
        </button>
        <button type="button" aria-label="Move backward" className={btnClass} {...bind('backward')}>
          <ArrowDown className="h-4 w-4" />
        </button>
        <button type="button" aria-label="Move right" className={btnClass} {...bind('right')}>
          <ArrowRight className="h-4 w-4" />
        </button>
      </div>

      {/* Action Buttons */}
      <div className="pointer-events-auto flex flex-col items-end gap-1.5">
        {canInteract && (
          <button
            type="button"
            onClick={onInteract}
            className="h-10 bg-[#D4A373] px-4 text-xs font-medium text-[#141311] select-none touch-none"
          >
            Interact
          </button>
        )}
        <div className="flex gap-1.5">
          <button
            type="button"
            className="h-10 border border-[#F5F1E8]/24 bg-[#12100E]/32 px-3 text-xs font-medium text-[#F5F1E8] active:bg-[#D4A373] active:text-[#141311] select-none touch-none"
            {...bind('run')}
          >
            Run
          </button>
          <button
            type="button"
            onPointerDown={(e) => {
              e.stopPropagation();
              touchInputRef.current.jumpQueued = true;
            }}
            className="h-10 border border-[#F5F1E8]/24 bg-[#12100E]/32 px-3 text-xs font-medium text-[#F5F1E8] active:bg-[#D4A373] active:text-[#141311] select-none touch-none"
          >
            Jump
          </button>
        </div>
      </div>
    </div>
  );
}
