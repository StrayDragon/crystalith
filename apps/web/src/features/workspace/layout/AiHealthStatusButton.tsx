import {
  CheckCircle as CheckCircleIcon,
  MonitorHeart as MonitorHeartIcon,
  WarningAmber as WarningAmberIcon,
} from '@mui/icons-material';

import { TestIds, tid } from '../../../shared/testids';
import { Tooltip } from '../../../shared/ui';
import type { AiHealthDotState } from './hooks/useAiHealth';

interface AiHealthStatusButtonProps {
  state?: AiHealthDotState;
  summary?: string;
  onOpenDiagnostics?: () => void;
}

/** Ambient AI health indicator for the top bar; click opens diagnostics. */
export default function AiHealthStatusButton({
  state,
  summary,
  onOpenDiagnostics,
}: AiHealthStatusButtonProps) {
  if (!state || !onOpenDiagnostics) return null;
  const label = summary ?? 'AI 健康状态未知';
  return (
    <Tooltip content={`${label} · 点击查看诊断`}>
      <button
        type="button"
        onClick={onOpenDiagnostics}
        aria-label={`健康诊断：${label}`}
        {...tid(TestIds.aiHealthStatus)}
        className={`flex items-center justify-center w-8 h-8 rounded-lg transition-colors ${
          state === 'healthy'
            ? 'text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-900/20'
            : state === 'degraded'
              ? 'text-amber-600 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-900/20'
              : 'text-gray-400 dark:text-slate-500 hover:bg-gray-100 dark:hover:bg-slate-800'
        }`}
      >
        {state === 'healthy' ? (
          <CheckCircleIcon sx={{ fontSize: 18 }} />
        ) : state === 'degraded' ? (
          <WarningAmberIcon sx={{ fontSize: 18 }} />
        ) : (
          <MonitorHeartIcon sx={{ fontSize: 18 }} />
        )}
      </button>
    </Tooltip>
  );
}
