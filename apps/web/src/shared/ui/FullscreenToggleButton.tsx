import {
  Fullscreen as FullscreenIcon,
  FullscreenExit as FullscreenExitIcon,
} from '@mui/icons-material';

import { tid } from '../testids';

interface FullscreenToggleButtonProps {
  isFullscreen: boolean;
  onToggle: () => void;
  testId?: string;
}

/** Card classes for the 95vw × 95vh expanded state (pair with a flex-1 min-h-0 scroll body). */
const FULLSCREEN_CARD_CLASS = 'flex flex-col h-[95vh] max-h-[95vh] w-[95vw] max-w-[95vw]';

/** Pick the expanded card classes when `isFullscreen`, otherwise the dialog's normal sizing. */
export function dialogCardClass(isFullscreen: boolean, normalClass: string): string {
  return isFullscreen ? FULLSCREEN_CARD_CLASS : normalClass;
}

/**
 * Dialog-card fullscreen toggle (95vw × 95vh expand). Pair with a card that
 * switches to FULLSCREEN_CARD_CLASS + flex-1 min-h-0 scroll body when
 * `isFullscreen` is true.
 */
export function FullscreenToggleButton({
  isFullscreen,
  onToggle,
  testId,
}: FullscreenToggleButtonProps) {
  return (
    <button
      type="button"
      onClick={onToggle}
      {...(testId ? tid(testId) : {})}
      className="w-9 h-9 rounded-xl hover:bg-gray-100 dark:hover:bg-slate-800 flex items-center justify-center text-gray-700 dark:text-slate-200"
      aria-label={isFullscreen ? '退出全屏' : '进入全屏'}
      aria-pressed={isFullscreen}
    >
      {isFullscreen ? (
        <FullscreenExitIcon sx={{ fontSize: 18 }} />
      ) : (
        <FullscreenIcon sx={{ fontSize: 18 }} />
      )}
    </button>
  );
}
