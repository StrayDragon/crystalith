import crystalithLogo from '@brand/logo.webp';
import {
  Check as CheckIcon,
  DarkMode as DarkModeIcon,
  Close as CloseIcon,
  Keyboard as KeyboardIcon,
  KeyboardCommandKey as CommandMenuIcon,
  LightMode as LightModeIcon,
  Lock as LockIcon,
  LockOpen as LockOpenIcon,
  MonitorHeart as MonitorHeartIcon,
  Settings as SettingsIcon,
  SettingsBrightness as SystemThemeIcon,
  Widgets as WidgetsIcon,
} from '@mui/icons-material';
import { useCallback, useMemo, useRef, useState, type ReactNode } from 'react';

import ConfirmPopover from '../../../shared/ConfirmPopover';
import { TestIds, tid } from '../../../shared/testids';
import type { AsyncStatus } from '../../../shared/types';
import {
  CoachMarkCountdown,
  CoachMarkPopover,
  Menu,
  MenuHandler,
  MenuItem,
  MenuList,
  Tooltip,
} from '../../../shared/ui';
import ResearchTasksDrawer from '../../research-lab/ResearchTasksDrawer';
import ResearchTasksTrigger from '../../research-lab/ResearchTasksTrigger';
import { navigateLabWithRun } from '../../research-lab/useEdenLabController';
import NotebookSwitcher, {
  type NotebookSwitcherRequest,
} from '../domains/notebooks/NotebookSwitcher';
import { useTheme, type ThemeMode } from '../shared/hooks/useTheme';
import type { Notebook } from '../shared/types';
import AiHealthStatusButton from './AiHealthStatusButton';
import type { AiHealthDotState } from './hooks/useAiHealth';

interface WorkspaceHeaderProps {
  notebooks: Notebook[];
  activeNotebookId: number | null;
  autoCreatedNotebookId?: number | null;
  isNotebooksLoading: boolean;
  notebooksError: string;
  createName: string;
  createState: AsyncStatus;
  createError: string;
  isConnected: boolean;
  onCreateNameChange: (value: string) => void;
  onCreateNotebook: () => Promise<boolean>;
  onCreateNotebookFromTemplate?: (templateId: number, name: string) => Promise<boolean>;
  onUpdateNotebook?: (notebookId: number, name: string) => Promise<boolean>;
  onDeleteNotebook?: (notebookId: number) => Promise<boolean>;
  onSelectNotebook: (notebookId: number | null) => void;
  onOpenDiagnostics?: () => void;
  /** Ambient AI health indicator (state + one-line summary from /health/ai basic tier). */
  aiHealthState?: AiHealthDotState;
  aiHealthSummary?: string;
  onOpenSystemConfig?: () => void;
  onOpenShortcutHelp?: () => void;
  // Modular Canvas controls
  locked?: boolean;
  onToggleLock?: () => void;
  onOpenCatalog?: () => void;
  onOpenCommandPalette?: () => void;
  /** c75: top-bar search / research entry */
  topbarSearch?: ReactNode;
}

const THEME_OPTIONS: Array<{
  value: ThemeMode;
  label: string;
  Icon: typeof LightModeIcon;
}> = [
  { value: 'light', label: '浅色模式', Icon: LightModeIcon },
  { value: 'dark', label: '深色模式', Icon: DarkModeIcon },
  { value: 'system', label: '跟随系统', Icon: SystemThemeIcon },
];

const AUTO_NOTEBOOK_HINT_KEY = 'crystalith_auto_notebook_hint_dismissed_for_v1';
const AUTO_NOTEBOOK_HINT_AUTO_DISMISS_MS = 10_000;
const AUTO_NOTEBOOK_HINT_COUNTDOWN_ACTION_ID = 'close';

function readAutoNotebookHintDismissedFor(): number | null {
  try {
    const raw = window.localStorage.getItem(AUTO_NOTEBOOK_HINT_KEY);
    if (!raw) return null;
    const value = Number(raw);
    return Number.isFinite(value) && value > 0 ? value : null;
  } catch {
    return null;
  }
}

function writeAutoNotebookHintDismissedFor(notebookId: number) {
  try {
    window.localStorage.setItem(AUTO_NOTEBOOK_HINT_KEY, String(notebookId));
  } catch {
    // ignore
  }
}

export default function WorkspaceHeader({
  notebooks,
  activeNotebookId,
  autoCreatedNotebookId = null,
  isNotebooksLoading,
  notebooksError,
  createName,
  createState,
  createError,
  isConnected,
  onCreateNameChange,
  onCreateNotebook,
  onCreateNotebookFromTemplate,
  onUpdateNotebook,
  onDeleteNotebook,
  onSelectNotebook,
  onOpenDiagnostics,
  aiHealthState,
  aiHealthSummary,
  onOpenSystemConfig,
  onOpenShortcutHelp,
  locked,
  onToggleLock,
  onOpenCatalog,
  onOpenCommandPalette,
  topbarSearch,
}: WorkspaceHeaderProps) {
  const [notebookSwitcherOpen, setNotebookSwitcherOpen] = useState(false);
  const [notebookSwitcherRequest, setNotebookSwitcherRequest] =
    useState<NotebookSwitcherRequest | null>(null);
  const [autoNotebookHintDismissedFor, setAutoNotebookHintDismissedFor] = useState<number | null>(
    readAutoNotebookHintDismissedFor,
  );
  const [tasksDrawerOpen, setTasksDrawerOpen] = useState(false);
  const notebookSearchRef = useRef<HTMLInputElement>(null);
  const { theme, setTheme } = useTheme();

  const autoNotebookTitle = useMemo(() => {
    if (!autoCreatedNotebookId) return null;
    return notebooks.find((item) => item.id === autoCreatedNotebookId)?.title ?? null;
  }, [autoCreatedNotebookId, notebooks]);

  const showAutoNotebookHint = Boolean(
    autoCreatedNotebookId &&
    activeNotebookId &&
    autoCreatedNotebookId === activeNotebookId &&
    autoNotebookHintDismissedFor !== autoCreatedNotebookId,
  );

  const dismissAutoNotebookHint = useCallback(() => {
    if (!autoCreatedNotebookId) return;
    setAutoNotebookHintDismissedFor(autoCreatedNotebookId);
    writeAutoNotebookHintDismissedFor(autoCreatedNotebookId);
  }, [autoCreatedNotebookId]);

  const requestNotebookEdit = useCallback(() => {
    if (!activeNotebookId) return;
    setNotebookSwitcherOpen(true);
    setNotebookSwitcherRequest({
      type: 'edit',
      notebookId: activeNotebookId,
      token: Date.now(),
    });
  }, [activeNotebookId]);

  const requestNotebookCreate = useCallback(() => {
    setNotebookSwitcherRequest({
      type: 'create',
      token: Date.now(),
    });
  }, []);

  return (
    <>
      <header
        className="flex items-center justify-between gap-3 px-3 py-1.5 sm:px-4 sm:py-1.5 bg-white dark:bg-slate-900 border border-gray-300 dark:border-slate-700 rounded-xl shadow-xs flex-wrap"
        {...tid(TestIds.workspaceHeader)}
      >
        <div className="flex items-center gap-3 min-w-0">
          <div
            className="flex shrink-0 items-center justify-center w-8 h-8 overflow-hidden"
            aria-hidden="true"
          >
            <img
              src={crystalithLogo}
              alt=""
              className="w-6 h-6 object-contain"
              width={24}
              height={24}
              draggable={false}
            />
          </div>

          <CoachMarkPopover
            open={showAutoNotebookHint}
            onDismiss={dismissAutoNotebookHint}
            autoDismissMs={AUTO_NOTEBOOK_HINT_AUTO_DISMISS_MS}
            showAutoDismissCountdown
            countdownActionId={AUTO_NOTEBOOK_HINT_COUNTDOWN_ACTION_ID}
            dismissOnInteractOutside={false}
            dismissOnEscape={false}
            contentClassName="w-[min(100vw-2rem,22rem)] border-blue-200 bg-blue-50/95 p-3 shadow-lg dark:border-slate-700 dark:bg-slate-900/95"
            anchor={
              <div className="inline-flex min-w-0">
                <NotebookSwitcher
                  notebooks={notebooks}
                  activeNotebookId={activeNotebookId}
                  isOpen={notebookSwitcherOpen}
                  isLoading={isNotebooksLoading}
                  error={notebooksError}
                  isConnected={isConnected}
                  searchInputRef={notebookSearchRef}
                  createName={createName}
                  createState={createState}
                  createError={createError}
                  request={notebookSwitcherRequest}
                  onToggle={() => {
                    setNotebookSwitcherOpen(true);
                  }}
                  onClose={() => {
                    setNotebookSwitcherOpen(false);
                  }}
                  onSelect={onSelectNotebook}
                  onUpdate={onUpdateNotebook}
                  onDelete={onDeleteNotebook}
                  onCreateNameChange={onCreateNameChange}
                  onCreateNotebook={onCreateNotebook}
                  onCreateNotebookFromTemplate={onCreateNotebookFromTemplate}
                />
              </div>
            }
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="text-xs font-semibold text-gray-900 dark:text-slate-100">
                  已为你自动创建默认笔记本
                </div>
                <div className="mt-0.5 text-[11px] text-gray-700 dark:text-slate-300">
                  {autoNotebookTitle
                    ? `当前笔记本：「${autoNotebookTitle}」。你可以改名、删除或新建开始使用。`
                    : '你可以改名、删除或新建一个笔记本开始使用。'}
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      requestNotebookEdit();
                      dismissAutoNotebookHint();
                    }}
                    className="px-2.5 py-1 rounded-md bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 text-[11px] text-gray-800 dark:text-slate-200 hover:bg-gray-50 dark:hover:bg-slate-800"
                  >
                    改名
                  </button>

                  {onDeleteNotebook && autoCreatedNotebookId ? (
                    <ConfirmPopover
                      message={`确定删除「${autoNotebookTitle ?? '默认笔记本'}」？此操作不可撤销。`}
                      onConfirm={() => {
                        void (async () => {
                          await onDeleteNotebook(autoCreatedNotebookId);
                          dismissAutoNotebookHint();
                        })();
                      }}
                      placement="bottom"
                    >
                      <button
                        type="button"
                        className="px-2.5 py-1 rounded-md bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 text-[11px] text-gray-800 dark:text-slate-200 hover:bg-gray-50 dark:hover:bg-slate-800"
                      >
                        删除
                      </button>
                    </ConfirmPopover>
                  ) : null}

                  <button
                    type="button"
                    onClick={() => {
                      requestNotebookCreate();
                      dismissAutoNotebookHint();
                    }}
                    className="px-2.5 py-1 rounded-md bg-gray-900 text-white text-[11px] hover:bg-gray-800"
                  >
                    新建
                  </button>
                </div>
              </div>

              <button
                type="button"
                onClick={dismissAutoNotebookHint}
                aria-label="关闭默认笔记本提示"
                className="shrink-0 flex items-center gap-0.5 rounded-lg px-1 py-0.5 text-gray-500 dark:text-slate-400 hover:bg-white/70 dark:hover:bg-slate-800/70 transition-colors"
              >
                <CoachMarkCountdown
                  actionId={AUTO_NOTEBOOK_HINT_COUNTDOWN_ACTION_ID}
                  className="text-[10px] text-gray-400 dark:text-slate-500"
                />
                <CloseIcon sx={{ fontSize: 16 }} />
              </button>
            </div>
          </CoachMarkPopover>
        </div>

        {topbarSearch ? (
          <div className="flex-1 flex justify-center min-w-0 px-2 order-last sm:order-none w-full sm:w-auto basis-full sm:basis-auto">
            {topbarSearch}
          </div>
        ) : null}

        <div className="flex items-center gap-1.5">
          {/* Subtle lock status indicator */}
          {onToggleLock && (
            <Tooltip content={locked ? '布局已锁定 · 点击解锁' : '布局编辑中 · 点击锁定'}>
              <button
                type="button"
                onClick={onToggleLock}
                aria-label={locked ? '解锁布局' : '锁定布局'}
                {...tid(TestIds.layoutLockToggle)}
                className={`flex items-center justify-center w-8 h-8 rounded-lg transition-colors ${
                  locked
                    ? 'text-gray-500 dark:text-slate-400 hover:bg-gray-100 hover:text-gray-700 dark:hover:bg-slate-800 dark:hover:text-slate-200'
                    : 'text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-900/20'
                }`}
              >
                {locked ? (
                  <LockIcon sx={{ fontSize: 18 }} />
                ) : (
                  <LockOpenIcon sx={{ fontSize: 18 }} />
                )}
              </button>
            </Tooltip>
          )}

          {/* AI health indicator — ambient state, click opens diagnostics */}
          <AiHealthStatusButton
            state={aiHealthState}
            summary={aiHealthSummary}
            onOpenDiagnostics={onOpenDiagnostics}
          />

          {/* Task inbox (deep research runs) — before avatar */}
          <ResearchTasksTrigger
            notebookId={activeNotebookId}
            onOpen={() => {
              setTasksDrawerOpen(true);
            }}
          />

          {/* Workspace menu — settings, commands, theme */}
          <Menu placement="bottom-end">
            <MenuHandler>
              <button
                type="button"
                aria-label="工作区菜单"
                className="flex items-center justify-center w-8 h-8 rounded-lg text-gray-600 dark:text-slate-300 cursor-pointer hover:bg-gray-100 hover:text-gray-900 dark:hover:bg-slate-800 dark:hover:text-slate-100 transition-colors"
                {...tid(TestIds.userMenuTrigger)}
              >
                <SettingsIcon sx={{ fontSize: 18 }} />
              </button>
            </MenuHandler>
            <MenuList className="p-1.5 min-w-[200px] bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 text-gray-700 dark:text-slate-200 rounded-xl shadow-lg">
              {/* Layout section */}
              <div className="px-2 pt-1 pb-1.5">
                <span className="text-[10px] font-semibold text-gray-400 dark:text-slate-500 uppercase tracking-wider">
                  布局
                </span>
              </div>
              {onOpenCatalog && (
                <MenuItem
                  onClick={onOpenCatalog}
                  className="flex items-center gap-2.5 py-2 px-3 text-xs rounded-lg hover:bg-gray-100 dark:hover:bg-slate-800"
                >
                  <WidgetsIcon style={{ fontSize: 14 }} />
                  <span>模块管理</span>
                </MenuItem>
              )}

              <hr className="my-1.5 border-gray-100 dark:border-slate-700" />

              {/* Tools section */}
              <div className="px-2 pt-1 pb-1.5">
                <span className="text-[10px] font-semibold text-gray-400 dark:text-slate-500 uppercase tracking-wider">
                  工具
                </span>
              </div>
              {onOpenCommandPalette && (
                <MenuItem
                  onClick={onOpenCommandPalette}
                  className="flex items-center gap-2.5 py-2 px-3 text-xs rounded-lg hover:bg-gray-100 dark:hover:bg-slate-800"
                  {...tid(TestIds.userMenuCommandPalette)}
                >
                  <CommandMenuIcon style={{ fontSize: 14 }} />
                  <span className="flex-1">命令面板</span>
                  <kbd className="ml-auto text-[10px] px-1.5 py-0.5 bg-gray-100 dark:bg-slate-800 rounded-sm text-gray-400 dark:text-slate-500 font-mono">
                    ⌘K
                  </kbd>
                </MenuItem>
              )}
              {onOpenSystemConfig && (
                <MenuItem
                  onClick={onOpenSystemConfig}
                  className="flex items-center gap-2.5 py-2 px-3 text-xs rounded-lg hover:bg-gray-100 dark:hover:bg-slate-800"
                  {...tid(TestIds.userMenuSystemConfig)}
                >
                  <SettingsIcon style={{ fontSize: 14 }} />
                  <span>系统配置</span>
                </MenuItem>
              )}
              {onOpenShortcutHelp && (
                <MenuItem
                  onClick={onOpenShortcutHelp}
                  className="flex items-center gap-2.5 py-2 px-3 text-xs rounded-lg hover:bg-gray-100 dark:hover:bg-slate-800"
                  {...tid(TestIds.userMenuShortcutHelp)}
                >
                  <KeyboardIcon style={{ fontSize: 14 }} />
                  <span className="flex-1">快捷键帮助</span>
                  <kbd className="ml-auto text-[10px] px-1.5 py-0.5 bg-gray-100 dark:bg-slate-800 rounded-sm text-gray-400 dark:text-slate-500 font-mono">
                    Ctrl+?
                  </kbd>
                </MenuItem>
              )}
              {onOpenDiagnostics && (
                <MenuItem
                  onClick={onOpenDiagnostics}
                  className="flex items-center gap-2.5 py-2 px-3 text-xs rounded-lg hover:bg-gray-100 dark:hover:bg-slate-800"
                  {...tid(TestIds.userMenuDiagnostics)}
                >
                  <MonitorHeartIcon style={{ fontSize: 14 }} />
                  <span>健康 / 诊断</span>
                </MenuItem>
              )}
              <hr className="my-1.5 border-gray-100 dark:border-slate-700" />

              {/* Theme section */}
              <div className="px-2 pt-1 pb-1.5">
                <span className="text-[10px] font-semibold text-gray-400 dark:text-slate-500 uppercase tracking-wider">
                  外观
                </span>
              </div>
              {THEME_OPTIONS.map((option) => {
                const OptionIcon = option.Icon;
                const isActive = theme === option.value;

                return (
                  <MenuItem
                    key={option.value}
                    onClick={() => {
                      setTheme(option.value);
                    }}
                    className={`flex items-center gap-2.5 py-2 px-3 text-xs rounded-lg ${
                      isActive
                        ? 'bg-blue-50 dark:bg-slate-700 text-blue-700 dark:text-blue-300'
                        : 'hover:bg-gray-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    <OptionIcon style={{ fontSize: 14, marginLeft: 2 }} />
                    <span>{option.label}</span>
                    {isActive && (
                      <span className="ml-auto inline-flex items-center text-blue-400 dark:text-blue-500">
                        <CheckIcon style={{ fontSize: 14 }} />
                      </span>
                    )}
                  </MenuItem>
                );
              })}
            </MenuList>
          </Menu>
        </div>
      </header>
      <ResearchTasksDrawer
        open={tasksDrawerOpen}
        onClose={() => {
          setTasksDrawerOpen(false);
        }}
        notebookId={activeNotebookId}
        onSelectTask={(task) => {
          setTasksDrawerOpen(false);
          const rid = Number(task.id);
          if (Number.isFinite(rid) && rid > 0) navigateLabWithRun(task.notebookId, rid);
        }}
        onCreateNew={() => {
          if (!activeNotebookId) return;
          setTasksDrawerOpen(false);
          navigateLabWithRun(activeNotebookId, null);
        }}
      />
    </>
  );
}
