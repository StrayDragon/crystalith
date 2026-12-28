import type {
  ExtractorInfo,
  NotebookExtractorsPolicyView as NotebookExtractorsPolicy,
  PatchNotebookExtractorPolicy as PatchNotebookExtractorsPolicyRequest,
} from '@crystalith/shared';
import {
  Close as CloseIcon,
  ContentCopy as ContentCopyIcon,
  Refresh as RefreshIcon,
} from '@mui/icons-material';
import {
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';

import { copyToClipboard } from '../../../../../shared/clipboard';
import { useLayer } from '../../../../../shared/layer';
import { TestIds, tid } from '../../../../../shared/testids';
import { toast } from '../../../../../shared/toast';
import { FullscreenToggleButton, dialogCardClass } from '../../../../../shared/ui';
import { useFocusTrap } from '../../../shared/hooks/useFocusTrap';

interface ExtractorPolicyDialogProps {
  open: boolean;
  onClose: () => void;
  isConnected: boolean;
  isLoading?: boolean;
  extractors: ExtractorInfo[];
  policy: NotebookExtractorsPolicy | null;
  fallbackEnabled?: boolean | null;
  onPatchPolicy?: (patch: PatchNotebookExtractorsPolicyRequest) => Promise<void>;
  onRefresh?: () => Promise<void> | void;
}

type PolicyMode = 'inherit_global' | 'custom';

const TONE_NEUTRAL = 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200';
const TONE_OK = 'bg-emerald-100 dark:bg-emerald-900/30 text-emerald-800 dark:text-emerald-200';
const TONE_MUTED = 'bg-gray-100 dark:bg-slate-800 text-gray-700 dark:text-slate-200';
const TONE_WARN = 'bg-amber-100 dark:bg-amber-900/30 text-amber-800 dark:text-amber-200';

function labelForMode(mode: string): string {
  switch (mode) {
    case 'custom':
      return '自定义';
    default:
      return '遵循全局';
  }
}

function Badge({ children, tone }: { children: ReactNode; tone: string }) {
  return (
    <div className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${tone}`}>{children}</div>
  );
}

function ExtractorTypeBadge({ type }: { type: string }) {
  return (
    <Badge tone={TONE_NEUTRAL}>
      <span className="font-mono">{type}</span>
    </Badge>
  );
}

function EnabledBadge({ enabled }: { enabled: boolean }) {
  return <Badge tone={enabled ? TONE_OK : TONE_MUTED}>{enabled ? 'enabled' : 'disabled'}</Badge>;
}

function AvailableBadge({ available }: { available: boolean }) {
  return (
    <Badge tone={available ? TONE_OK : TONE_WARN}>{available ? 'available' : 'unavailable'}</Badge>
  );
}

function CapabilityBadges({ ext }: { ext: ExtractorInfo }) {
  return (
    <>
      {ext.requiresApiKey ? <Badge tone={TONE_WARN}>需要 API Key</Badge> : null}
      {ext.requiresService ? <Badge tone={TONE_WARN}>需要服务</Badge> : null}
    </>
  );
}

function ExtractorBadges({ ext }: { ext: ExtractorInfo }) {
  return (
    <div className="flex items-center gap-2">
      <div className="text-sm font-semibold text-gray-900 dark:text-slate-100">
        {ext.displayName}
      </div>
      <ExtractorTypeBadge type={ext.type} />
      <EnabledBadge enabled={ext.enabled} />
      <AvailableBadge available={ext.available} />
      <CapabilityBadges ext={ext} />
    </div>
  );
}

function ExtractorMeta({ ext }: { ext: ExtractorInfo }) {
  return (
    <>
      <div className="mt-1 text-[11px] text-gray-600 dark:text-slate-400">{ext.description}</div>
      {ext.pluginId ? (
        <div className="mt-1 text-[11px] text-gray-600 dark:text-slate-400">
          plugin: <span className="font-mono">{ext.pluginId}</span>
        </div>
      ) : null}
      {ext.errorCode ? (
        <div className="mt-1 text-[11px] text-gray-600 dark:text-slate-400">
          errorCode: <span className="font-mono">{ext.errorCode}</span>
          {ext.message ? ` · ${ext.message}` : ''}
        </div>
      ) : null}
    </>
  );
}

async function copyHint(value: string): Promise<void> {
  await copyToClipboard(value);
  toast.success('已复制到剪贴板');
}

function ExtractorRecoveryHint({ hint }: { hint: string }) {
  return (
    <div className="mt-2 rounded-lg border border-gray-200 dark:border-slate-700 bg-gray-50 dark:bg-slate-950 px-3 py-2">
      <div className="flex items-center justify-between gap-2">
        <div className="text-[11px] font-semibold text-gray-800 dark:text-slate-200">恢复提示</div>
        <button
          type="button"
          onClick={() => void copyHint(hint)}
          className="px-2 py-1 rounded-md text-[11px] bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 hover:bg-gray-50 dark:hover:bg-slate-800 flex items-center gap-1"
        >
          <ContentCopyIcon sx={{ fontSize: 14 }} />
          复制
        </button>
      </div>
      <pre className="mt-1 whitespace-pre-wrap text-[11px] text-gray-700 dark:text-slate-300">
        {hint}
      </pre>
    </div>
  );
}

function ExtractorToggle({
  ext,
  mode,
  desiredEnabled,
  disabled,
  onToggle,
}: {
  ext: ExtractorInfo;
  mode: PolicyMode;
  desiredEnabled: boolean;
  disabled: boolean;
  onToggle: (type: string) => void;
}) {
  return (
    <div className="shrink-0">
      <label className={`flex items-center gap-2 text-[11px] ${disabled ? 'opacity-60' : ''}`}>
        <input
          type="checkbox"
          checked={desiredEnabled}
          disabled={disabled}
          onChange={() => onToggle(ext.type)}
          className="h-4 w-4"
        />
        <span className="text-gray-700 dark:text-slate-200">
          {mode === 'custom' ? '启用' : '（切换到自定义后可修改）'}
        </span>
      </label>
    </div>
  );
}

function ExtractorRow({
  ext,
  mode,
  desiredEnabled,
  toggleDisabled,
  onToggle,
}: {
  ext: ExtractorInfo;
  mode: PolicyMode;
  desiredEnabled: boolean;
  toggleDisabled: boolean;
  onToggle: (type: string) => void;
}) {
  return (
    <div className="rounded-xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 py-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <ExtractorBadges ext={ext} />
          <ExtractorMeta ext={ext} />
          {ext.recoveryHint ? <ExtractorRecoveryHint hint={ext.recoveryHint} /> : null}
        </div>
        <ExtractorToggle
          ext={ext}
          mode={mode}
          desiredEnabled={desiredEnabled}
          disabled={toggleDisabled}
          onToggle={onToggle}
        />
      </div>
    </div>
  );
}

function DialogHeader({
  mode,
  usableCount,
  totalCount,
  fallbackEnabled,
  refreshDisabled,
  isFullscreen,
  onToggleFullscreen,
  onRefresh,
  onClose,
}: {
  mode: PolicyMode;
  usableCount: number;
  totalCount: number;
  fallbackEnabled: boolean | null;
  refreshDisabled: boolean;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
  onRefresh: () => void;
  onClose: () => void;
}) {
  return (
    <div className="flex items-center justify-between px-5 py-4 border-b border-gray-200 dark:border-slate-700">
      <div className="min-w-0">
        <div className="text-base font-semibold text-gray-900 dark:text-slate-100">网页提取器</div>
        <div className="mt-0.5 text-[11px] text-gray-600 dark:text-slate-400">
          模式：{labelForMode(mode)} · 可用：{usableCount}/{totalCount}
          {fallbackEnabled == null ? '' : ` · 回退：${fallbackEnabled ? '开启' : '关闭'}`}
        </div>
      </div>
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={onRefresh}
          disabled={refreshDisabled}
          className="w-9 h-9 rounded-xl border border-gray-200 dark:border-slate-700 hover:bg-gray-50 dark:hover:bg-slate-800 disabled:opacity-60 flex items-center justify-center text-gray-700 dark:text-slate-200"
          aria-label="刷新"
        >
          <RefreshIcon sx={{ fontSize: 18 }} />
        </button>
        <FullscreenToggleButton
          isFullscreen={isFullscreen}
          onToggle={onToggleFullscreen}
          testId={TestIds.sourcesExtractorToggleFullscreen}
        />
        <button
          type="button"
          onClick={onClose}
          className="w-9 h-9 rounded-xl hover:bg-gray-100 dark:hover:bg-slate-800 flex items-center justify-center text-gray-700 dark:text-slate-200"
          aria-label="关闭"
        >
          <CloseIcon sx={{ fontSize: 18 }} />
        </button>
      </div>
    </div>
  );
}

function ModeButton({
  label,
  active,
  disabled,
  onClick,
}: {
  label: string;
  active: boolean;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`px-3 py-1.5 rounded-lg text-xs border transition-colors ${
        active
          ? 'border-gray-900 bg-gray-900 text-white'
          : 'border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-gray-800 dark:text-slate-200 hover:bg-gray-50 dark:hover:bg-slate-800'
      }`}
    >
      {label}
    </button>
  );
}

function ModeSelector({
  mode,
  canMutate,
  isSaving,
  onSetMode,
}: {
  mode: PolicyMode;
  canMutate: boolean;
  isSaving: boolean;
  onSetMode: (mode: 'inherit_global' | 'custom') => void;
}) {
  return (
    <div className="mb-4 rounded-xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 py-3">
      <div className="text-xs font-semibold text-gray-700 dark:text-slate-200 mb-2">策略</div>
      <div className="flex items-center gap-2">
        <ModeButton
          label="遵循全局"
          active={mode === 'inherit_global'}
          disabled={!canMutate}
          onClick={() => onSetMode('inherit_global')}
        />
        <ModeButton
          label="自定义"
          active={mode === 'custom'}
          disabled={!canMutate}
          onClick={() => onSetMode('custom')}
        />
        {isSaving ? (
          <div className="text-[11px] text-gray-500 dark:text-slate-400">保存中…</div>
        ) : null}
      </div>
      <div className="mt-2 text-[11px] text-gray-600 dark:text-slate-400">
        说明：插件的安装/禁用由运维控制；此处仅影响 notebook 维度的启用集合。
      </div>
    </div>
  );
}

function DisconnectedNotice() {
  return (
    <div className="mb-4 rounded-xl border border-amber-200 dark:border-amber-900/30 bg-amber-50/60 dark:bg-amber-950/20 px-4 py-3">
      <div className="text-sm font-semibold text-amber-800 dark:text-amber-200">未连接到后端</div>
      <div className="mt-1 text-xs text-amber-700 dark:text-amber-300">
        暂无法获取或修改提取器设置。
      </div>
    </div>
  );
}

function LoadingNotice() {
  return (
    <div className="rounded-xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 py-3 text-sm text-gray-700 dark:text-slate-200">
      加载中…
    </div>
  );
}

function isDesiredEnabled(ext: ExtractorInfo, mode: PolicyMode, enabledSet: Set<string>): boolean {
  // Empty custom allowlists inherit the global set on the server,
  // so the checkbox mirrors ext.enabled in that case (r334 parity).
  return mode === 'custom' && enabledSet.size > 0 ? enabledSet.has(ext.type) : ext.enabled;
}

function isToggleDisabled(canMutate: boolean, mode: PolicyMode): boolean {
  return !canMutate || mode !== 'custom';
}

function ExtractorList({
  extractors,
  mode,
  enabledSet,
  canMutate,
  onToggle,
}: {
  extractors: ExtractorInfo[];
  mode: PolicyMode;
  enabledSet: Set<string>;
  canMutate: boolean;
  onToggle: (type: string) => void;
}) {
  return (
    <div className="space-y-2">
      {extractors.map((ext) => (
        <ExtractorRow
          key={ext.type}
          ext={ext}
          mode={mode}
          desiredEnabled={isDesiredEnabled(ext, mode, enabledSet)}
          toggleDisabled={isToggleDisabled(canMutate, mode)}
          onToggle={onToggle}
        />
      ))}
    </div>
  );
}

function DialogBody({
  isConnected,
  isLoading,
  sortedExtractors,
  mode,
  enabledSet,
  canMutate,
  isSaving,
  isFullscreen,
  onSetMode,
  onToggle,
}: {
  isConnected: boolean;
  isLoading: boolean;
  sortedExtractors: ExtractorInfo[];
  mode: PolicyMode;
  enabledSet: Set<string>;
  canMutate: boolean;
  isSaving: boolean;
  isFullscreen: boolean;
  onSetMode: (mode: 'inherit_global' | 'custom') => void;
  onToggle: (type: string) => void;
}) {
  return (
    <div
      className={
        isFullscreen ? 'p-5 flex-1 min-h-0 overflow-y-auto' : 'p-5 max-h-[70vh] overflow-y-auto'
      }
    >
      {!isConnected ? <DisconnectedNotice /> : null}
      <ModeSelector mode={mode} canMutate={canMutate} isSaving={isSaving} onSetMode={onSetMode} />
      {isLoading && sortedExtractors.length === 0 ? <LoadingNotice /> : null}
      <ExtractorList
        extractors={sortedExtractors}
        mode={mode}
        enabledSet={enabledSet}
        canMutate={canMutate}
        onToggle={onToggle}
      />
    </div>
  );
}

function DialogShell({
  modalStyle,
  modalRef,
  onClose,
  isFullscreen,
  children,
}: {
  modalStyle: { zIndex: number };
  modalRef: RefObject<HTMLDivElement | null>;
  onClose: () => void;
  isFullscreen: boolean;
  children: ReactNode;
}) {
  return (
    <div
      className="fixed inset-0 flex items-center justify-center"
      style={modalStyle}
      role="dialog"
      aria-modal="true"
      aria-label="提取器设置"
      {...tid(TestIds.sourcesExtractorDialog)}
    >
      <button
        type="button"
        className="absolute inset-0 bg-black/50 backdrop-blur-xs"
        onClick={onClose}
        aria-label="关闭提取器设置"
        tabIndex={-1}
      />
      <div
        ref={modalRef}
        tabIndex={-1}
        className={`relative bg-white dark:bg-slate-900 rounded-2xl shadow-2xl w-full ux-modal-in overflow-hidden ${dialogCardClass(isFullscreen, 'max-w-3xl mx-4')}`}
      >
        {children}
      </div>
    </div>
  );
}

function useExtractorPolicyModel(
  extractors: ExtractorInfo[],
  policy: NotebookExtractorsPolicy | null,
) {
  const mode = policy?.mode ?? 'inherit_global';
  const enabledSet = useMemo(
    () => new Set(policy?.enabledExtractors ?? []),
    [policy?.enabledExtractors],
  );
  const sortedExtractors = useMemo(() => {
    return [...extractors].toSorted((a, b) => {
      const ap = a.priority ?? 10_000;
      const bp = b.priority ?? 10_000;
      if (ap !== bp) return ap - bp;
      return a.type.localeCompare(b.type);
    });
  }, [extractors]);
  const usableCount = useMemo(
    () => extractors.filter((ext) => ext.enabled && ext.available).length,
    [extractors],
  );
  const effectiveEnabledTypes = useMemo(
    () => new Set(extractors.filter((ext) => ext.enabled).map((ext) => ext.type)),
    [extractors],
  );
  return { mode, enabledSet, effectiveEnabledTypes, sortedExtractors, usableCount };
}

async function runPatch(
  patch: PatchNotebookExtractorsPolicyRequest,
  onPatchPolicy: (patch: PatchNotebookExtractorsPolicyRequest) => Promise<void>,
  setIsSaving: (saving: boolean) => void,
  successMessage?: string,
): Promise<void> {
  setIsSaving(true);
  try {
    await onPatchPolicy(patch);
    if (successMessage) toast.success(successMessage);
  } catch (error) {
    toast.error(error instanceof Error ? error.message : '更新失败');
  } finally {
    setIsSaving(false);
  }
}

function canToggle(
  canMutate: boolean,
  mode: PolicyMode,
  onPatchPolicy: ((patch: PatchNotebookExtractorsPolicyRequest) => Promise<void>) | undefined,
): boolean {
  return Boolean(canMutate && mode === 'custom' && onPatchPolicy);
}

function toggleAllowlist(
  enabledSet: Set<string>,
  effectiveEnabledTypes: Set<string>,
  extractorType: string,
): string[] {
  // An empty custom allowlist means "inherit global": start from the globally
  // enabled set so unchecking a row removes it instead of adding it explicitly.
  const base = enabledSet.size > 0 ? enabledSet : effectiveEnabledTypes;
  const next = new Set(base);
  if (next.has(extractorType)) {
    next.delete(extractorType);
  } else {
    next.add(extractorType);
  }
  return Array.from(next).toSorted((a, b) => a.localeCompare(b));
}

async function refreshWithToast(onRefresh: () => Promise<void> | void): Promise<void> {
  try {
    await onRefresh();
  } catch (error) {
    toast.error(error instanceof Error ? error.message : '刷新失败');
  }
}

function useExtractorPolicyMutations({
  isConnected,
  isLoading,
  mode,
  enabledSet,
  effectiveEnabledTypes,
  onPatchPolicy,
  onRefresh,
}: {
  isConnected: boolean;
  isLoading: boolean;
  mode: PolicyMode;
  enabledSet: Set<string>;
  effectiveEnabledTypes: Set<string>;
  onPatchPolicy?: (patch: PatchNotebookExtractorsPolicyRequest) => Promise<void>;
  onRefresh?: () => Promise<void> | void;
}) {
  const [isSaving, setIsSaving] = useState(false);
  const canMutate = Boolean(isConnected && onPatchPolicy && !isLoading && !isSaving);

  const handleSetMode = useCallback(
    async (nextMode: 'inherit_global' | 'custom') => {
      if (!canMutate || mode === nextMode || !onPatchPolicy) return;
      await runPatch(
        { mode: nextMode },
        onPatchPolicy,
        setIsSaving,
        `已切换为：${labelForMode(nextMode)}`,
      );
    },
    [canMutate, mode, onPatchPolicy],
  );

  const handleToggleExtractor = useCallback(
    async (extractorType: string) => {
      if (!canToggle(canMutate, mode, onPatchPolicy) || !onPatchPolicy) return;
      const nextList = toggleAllowlist(enabledSet, effectiveEnabledTypes, extractorType);
      await runPatch({ enabledExtractors: nextList }, onPatchPolicy, setIsSaving);
    },
    [canMutate, effectiveEnabledTypes, enabledSet, mode, onPatchPolicy],
  );

  const handleRefresh = useCallback(async () => {
    if (!onRefresh || isSaving) return;
    await refreshWithToast(onRefresh);
  }, [isSaving, onRefresh]);

  return { isSaving, canMutate, handleSetMode, handleToggleExtractor, handleRefresh };
}

export default function ExtractorPolicyDialog({
  open,
  onClose,
  isConnected,
  isLoading = false,
  extractors,
  policy,
  fallbackEnabled = null,
  onPatchPolicy,
  onRefresh,
}: ExtractorPolicyDialogProps) {
  const { style: modalStyle } = useLayer('modal');
  const modalRef = useRef<HTMLDivElement | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  useEffect(() => {
    if (!open) setIsFullscreen(false);
  }, [open]);
  useFocusTrap({ active: open, containerRef: modalRef, onEscape: onClose });

  const { mode, enabledSet, effectiveEnabledTypes, sortedExtractors, usableCount } =
    useExtractorPolicyModel(extractors, policy);
  const { isSaving, canMutate, handleSetMode, handleToggleExtractor, handleRefresh } =
    useExtractorPolicyMutations({
      isConnected,
      isLoading,
      mode,
      enabledSet,
      effectiveEnabledTypes,
      onPatchPolicy,
      onRefresh,
    });

  if (!open) return null;

  return createPortal(
    <DialogShell
      modalStyle={modalStyle}
      modalRef={modalRef}
      onClose={onClose}
      isFullscreen={isFullscreen}
    >
      <DialogHeader
        mode={mode}
        usableCount={usableCount}
        totalCount={extractors.length}
        fallbackEnabled={fallbackEnabled}
        refreshDisabled={!onRefresh || isSaving}
        isFullscreen={isFullscreen}
        onToggleFullscreen={() => setIsFullscreen((value) => !value)}
        onRefresh={() => void handleRefresh()}
        onClose={onClose}
      />
      <DialogBody
        isConnected={isConnected}
        isLoading={isLoading}
        sortedExtractors={sortedExtractors}
        mode={mode}
        enabledSet={enabledSet}
        canMutate={canMutate}
        isSaving={isSaving}
        isFullscreen={isFullscreen}
        onSetMode={(nextMode) => void handleSetMode(nextMode)}
        onToggle={(type) => void handleToggleExtractor(type)}
      />
    </DialogShell>,
    document.body,
  );
}
