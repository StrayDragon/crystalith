import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

import { TestIds, tid } from '../../../shared/testids';
import { toast } from '../../../shared/toast';
import ChatPanel from '../domains/messages/ChatPanel';
import { useChat } from '../domains/messages/useChat';
import { useNotebooks } from '../domains/notebooks/useNotebooks';
import { useRefine } from '../domains/refine/useRefine';
import SessionSwitcher from '../domains/sessions/SessionSwitcher';
import { useSessions } from '../domains/sessions/useSessions';
import SourceDedupConfirmDialog from '../domains/sources/SourceDedupConfirmDialog';
import type { ChatMessage as SourceDialogMessage } from '../domains/sources/SourceDetailDialog';
import SourcesPanel from '../domains/sources/SourcesPanel';
import { useSources } from '../domains/sources/useSources';
import StudioPanel from '../domains/studio/StudioPanel';
import {
  exportOutputJsonDownload,
  exportOutputMarkdownDownload,
  exportQaJsonDownload,
  exportQaMarkdownDownload,
} from '../shared/evidenceExport';
import {
  useKeyboardShortcuts,
  type KeyboardShortcutBinding,
} from '../shared/hooks/useKeyboardShortcuts';
import { useMediaQuery } from '../shared/hooks/useMediaQuery';
import { getSlideIdFromOutput } from '../shared/outputPayload';
import { useWorkspaceStore } from '../shared/state/workspaceStore';
import type { ChatMessage, Citation, PanelId, SourceItem } from '../shared/types';
import { SOURCE_UPLOAD_ACCEPT } from '../shared/uploadTypes';
import { buildCommandPaletteCommands } from './commandPaletteCommands';
import MobilePanelShell from './components/MobilePanelShell';
import {
  deriveAiHealthDotState,
  summarizeAiHealth,
  useAiHealth,
  useDependencyHealth,
  useWorkspaceOverlays,
} from './hooks';
import { useKbJumpHandlers } from './hooks/useKbJumpHandlers';
import {
  ModularCanvas,
  type CommandItem,
  DEFAULT_LAYOUT,
  type ModularCanvasHandle,
  WIDGET_REGISTRY,
} from './modular-canvas';
import { WorkspaceOverlays } from './overlays';
import AddSourceFromUrlDialog from './overlays/AddSourceFromUrlDialog';
import DiagnosticsDialog from './overlays/DiagnosticsDialog';
import SystemConfigDialog from './overlays/SystemConfigDialog';
import WorkspaceHeader from './WorkspaceHeader';
import WorkspaceTabs from './WorkspaceTabs';
import WorkspaceTopbarSearch from './WorkspaceTopbarSearch';

const WORKSPACE_WIDGET_TO_PANEL = {
  sources: 'sources',
  chat: 'chat',
  studio: 'refine',
} as const satisfies Record<'sources' | 'chat' | 'studio', PanelId>;

const WORKSPACE_PANEL_TO_WIDGET = {
  sources: 'sources',
  chat: 'chat',
  refine: 'studio',
} as const satisfies Record<PanelId, 'sources' | 'chat' | 'studio'>;

// fallow-ignore-next-line complexity -- 估算 CRAP（无 coverage 数据）；行为由 rstest/e2e 覆盖，结构拆分到此为止（拆分准则：不为拆而拆）
export default function WorkspaceLayout() {
  const selectedSourceIds_raw = useWorkspaceStore((s) => s.selectedSourceIds);
  const activeNotebookId = useWorkspaceStore((s) => s.activeNotebookId);
  const activeSessionId = useWorkspaceStore((s) => s.activeSessionId);
  const autoCreatedNotebookId = useWorkspaceStore((s) => s.autoCreatedNotebookId);
  const errMessages = useWorkspaceStore((s) => s.errors.messages);
  const activePanel = useWorkspaceStore((s) => s.activePanel);
  const store = useWorkspaceStore;

  const canvasRef = useRef<ModularCanvasHandle>(null);
  const [locked, setLocked] = useState(true);
  const [activeWidgetIds, setActiveWidgetIds] = useState<string[]>([]);
  const chatInputRef = useRef<HTMLTextAreaElement>(null);
  const sessionSearchRef = useRef<HTMLInputElement>(null);
  const uploadFileInputRef = useRef<HTMLInputElement>(null);
  const [addSourceFromUrlOpen, setAddSourceFromUrlOpen] = useState(false);

  const notebooks = useNotebooks();
  const sessions = useSessions();
  const sources = useSources();
  const refine = useRefine();
  const chat = useChat({
    ensureSession: sessions.ensureSession,
    refreshSessions: sessions.refreshSessions,
    refreshSources: sources.retrySources,
    refreshOutputs: refine.retryOutputs,
  });

  const selectedSourceIds = useMemo(
    () =>
      Object.entries(selectedSourceIds_raw)
        .filter(([, selected]) => selected)
        .map(([id]) => Number(id))
        .filter((value) => Number.isFinite(value) && value > 0),
    [selectedSourceIds_raw],
  );

  const sourceById = useMemo(() => {
    const map = new Map<number, SourceItem>();
    sources.sources.forEach((source) => {
      map.set(source.id, source);
    });
    return map;
  }, [sources.sources]);

  const chunkToSourceId = useMemo(() => {
    const map = new Map<number, number>();
    let chunkOffset = 0;
    for (const source of sources.sources) {
      for (let i = 0; i < source.chunks; i++) {
        map.set(chunkOffset + i + 1, source.id);
      }
      chunkOffset += source.chunks;
    }
    return map;
  }, [sources.sources]);

  const resolveCitationSource = useCallback(
    (citation: Citation) => {
      if (citation.sourceId != null) {
        return sourceById.get(citation.sourceId) ?? null;
      }
      if (citation.chunkId != null) {
        const sourceId = chunkToSourceId.get(citation.chunkId);
        if (sourceId != null) {
          return sourceById.get(sourceId) ?? null;
        }
      }
      const title = citation.sourceName?.trim();
      if (title) {
        const match = sources.sources.find((source) => source.title === title);
        if (match) return match;
      }
      return null;
    },
    [chunkToSourceId, sourceById, sources.sources],
  );

  const resolveSlideDraftId = useCallback(
    (outputId: number) => {
      const output = refine.outputs.find((item) => item.id === outputId);
      if (!output) return null;
      return getSlideIdFromOutput(output);
    },
    [refine.outputs],
  );

  const overlays = useWorkspaceOverlays({
    resolveSlideDraftId,
  });

  const dependencyHealth = useDependencyHealth({ enabled: overlays.isDiagnosticsOpen });
  // ~keep — basic/full 加载时机设计，仅存于此注释
  // AI health basic tier loads on mount/focus for the header status dot
  // (no interval polling); the full tier runs on demand per target.
  const aiHealth = useAiHealth();

  const slidesQueueStatus = useMemo(() => {
    if (!overlays.slidesQueueJobId) return null;
    const job = refine.outputQueueJobs.find((item) => item.id === overlays.slidesQueueJobId);
    return job?.status ?? null;
  }, [overlays.slidesQueueJobId, refine.outputQueueJobs]);

  const slidesTool = useMemo(
    () => refine.tools.find((tool) => tool.outputType === 'SLIDES') ?? null,
    [refine.tools],
  );

  const slidesRecoveryHint = useMemo(() => {
    return (
      refine.toolsDiagnostics?.slides?.hint ??
      refine.toolsDiagnostics?.slides?.message ??
      refine.toolsDiagnostics?.official?.['slides-slidev']?.hint ??
      'Slides 当前由插件提供，请先安装并启用 slides 插件。'
    );
  }, [refine.toolsDiagnostics]);

  const handleOpenSlidesRecovery = useCallback(() => {
    if (slidesRecoveryHint.trim()) {
      toast.info(slidesRecoveryHint, 5000);
    }
    overlays.openDiagnostics();
  }, [overlays, slidesRecoveryHint]);

  const handleSelectedSourceIdsChange = useCallback(
    (selected: Record<number, boolean>) => {
      store.getState().setSelectedSources(selected);
    },
    [store],
  );

  const hasSelectedSources = useMemo(
    () => Object.values(selectedSourceIds_raw).some(Boolean),
    [selectedSourceIds_raw],
  );

  const handleOpenCitationSourceDetail = useCallback(
    (citation: Citation) => {
      const source = resolveCitationSource(citation);
      if (!source) {
        toast.error('未找到对应来源，请先同步来源列表。');
        return;
      }
      overlays.openCitationSourceDetail(source);
    },
    [overlays, resolveCitationSource],
  );

  const handleLocateCitationSource = useCallback(
    (citation: Citation) => {
      const source = resolveCitationSource(citation);
      if (!source) {
        toast.error('未找到对应来源，请先同步来源列表。');
        return;
      }
      // Write to store so only SourcesPanel re-renders (not Chat Virtuoso).
      store.getState().locateSourceInList(source.id);
    },
    [resolveCitationSource, store],
  );

  const convertSourceQAToSource = sources.convertSourceQAToSource;

  const handleCitationSaveQAAsSource = useCallback(
    async (_sourceName: string, messages: SourceDialogMessage[]) => {
      if (!overlays.citationSelectedSource || !convertSourceQAToSource) return;
      const qaMessages = messages.map((msg) => ({
        role: msg.role,
        content: msg.content,
      }));
      await convertSourceQAToSource(overlays.citationSelectedSource.id, qaMessages);
    },
    [convertSourceQAToSource, overlays.citationSelectedSource],
  );

  const handleChatCitationJump = useCallback(
    (citation: Citation, message: ChatMessage) => {
      if (message.citations && message.citations.length > 0) {
        store.getState().setCitations(message.citations);
      }
      if (citation.chunkId != null) {
        sources.setJumpToCitationChunkId(citation.chunkId);
      }
      handleOpenCitationSourceDetail(citation);
    },
    [handleOpenCitationSourceDetail, sources, store],
  );

  const handleOutputCitationJump = useCallback(
    (citation: Citation, citations: Citation[]) => {
      if (citations.length > 0) {
        store.getState().setCitations(citations);
      }
      if (citation.chunkId != null) {
        sources.setJumpToCitationChunkId(citation.chunkId);
      }
      handleOpenCitationSourceDetail(citation);
    },
    [handleOpenCitationSourceDetail, sources, store],
  );

  // c132: top-bar knowledge search jumps (hook owns the cross-notebook fetch
  // and the outputs-list refresh for output jumps).
  const { jumpToSource: handleKbJumpToSource, jumpToOutput: handleKbJumpToOutput } =
    useKbJumpHandlers({
      sourceById,
      openCitationSourceDetail: overlays.openCitationSourceDetail,
      setJumpToCitationChunkId: sources.setJumpToCitationChunkId,
      openOutputViewer: overlays.openOutputViewer,
      refreshOutputs: () => refine.mutateOutputs(),
      fetchOutputsFor: refine.fetchOutputsForNotebook,
      activeNotebookId,
      setActiveNotebook: (id) => {
        store.getState().setActiveNotebook(id);
      },
    });

  const focusPanel = useCallback(
    (panel: 'sources' | 'chat' | 'studio') => {
      store.getState().setActivePanel(WORKSPACE_WIDGET_TO_PANEL[panel]);
    },
    [store],
  );

  const openSessionSearch = useCallback(() => {
    overlays.openSessionSwitcher();
    window.requestAnimationFrame(() => {
      sessionSearchRef.current?.focus();
      sessionSearchRef.current?.select();
    });
  }, [overlays]);

  const createNotebookByShortcut = useCallback(() => {
    void notebooks.createNotebookQuick('未命名笔记本');
  }, [notebooks]);

  const isDesktopLayout = useMediaQuery('(min-width: 768px)', { defaultState: true });
  const showCanvasControls = isDesktopLayout;

  const isChatSending = chat.isSending;
  const sendChatMessage = chat.sendMessage;

  const toggleLock = useCallback(() => {
    setLocked((prev) => !prev);
  }, []);

  const handleActivePanelChange = useCallback(
    (panel: PanelId) => {
      store.getState().setActivePanel(panel);
    },
    [store],
  );

  const shortcutBindings = useMemo<KeyboardShortcutBinding[]>(
    () => [
      {
        id: 'open-command-palette',
        combo: 'Ctrl+K',
        allowInInput: true,
        handler: () => {
          overlays.toggleCommandPalette();
        },
      },
      {
        id: 'create-notebook',
        combo: 'Ctrl+N',
        handler: () => {
          createNotebookByShortcut();
        },
      },
      {
        id: 'focus-sources',
        combo: 'Ctrl+1',
        handler: () => {
          focusPanel('sources');
        },
      },
      {
        id: 'focus-studio',
        combo: 'Ctrl+2',
        handler: () => {
          focusPanel('studio');
        },
      },
      {
        id: 'focus-chat',
        combo: 'Ctrl+3',
        handler: () => {
          focusPanel('chat');
        },
      },
      {
        id: 'send-message',
        combo: 'Ctrl+Enter',
        allowInInput: true,
        handler: () => {
          if (!activeNotebookId || isChatSending) return;
          void sendChatMessage();
        },
      },
      {
        id: 'close-overlay',
        combo: 'Escape',
        allowInInput: true,
        preventDefault: false,
        handler: (event) => {
          if (overlays.closeActiveOverlay()) {
            event.preventDefault();
          }
        },
      },
      {
        id: 'open-shortcut-help',
        combo: 'Ctrl+?',
        handler: () => {
          overlays.openShortcutHelp();
        },
      },
    ],
    [
      activeNotebookId,
      createNotebookByShortcut,
      focusPanel,
      isChatSending,
      overlays,
      sendChatMessage,
    ],
  );

  useKeyboardShortcuts(shortcutBindings);

  // fallow-ignore-next-line complexity -- 估算 CRAP（无 coverage 数据）；行为由 rstest/e2e 覆盖
  useEffect(() => {
    if (!overlays.isViewerOpen) return;
    // c132: while the outputs list is (re)loading — e.g. right after a
    // notebook switch from a knowledge-search jump — the list is not yet
    // evidence that the selected output is gone. A load ERROR is likewise
    // not evidence (an empty-but-loaded list is). Only reconcile on a
    // successfully loaded list.
    if (refine.outputsLoading || refine.outputsError) return;
    if (refine.outputs.length === 0) {
      overlays.closeOutputViewer();
      overlays.setViewerOutputId(null);
      return;
    }
    if (
      overlays.viewerOutputId &&
      refine.outputs.some((item) => item.id === overlays.viewerOutputId)
    ) {
      return;
    }
    overlays.setViewerOutputId(refine.outputs[0].id);
  }, [overlays, refine.outputs, refine.outputsLoading, refine.outputsError]);

  const isConnected = notebooks.isConnected;

  const handleOpenUpload = useCallback(() => {
    uploadFileInputRef.current?.click();
  }, []);

  const [topbarSearchOpen, setTopbarSearchOpen] = useState(false);
  const [topbarSearchOpenToken, setTopbarSearchOpenToken] = useState(0);

  const handleFocusSourceSearch = useCallback(() => {
    setTopbarSearchOpenToken((n) => n + 1);
    setTopbarSearchOpen(true);
  }, []);

  const handleFocusChat = useCallback(() => {
    const el = chatInputRef.current;
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    el.focus();
  }, []);

  const ensureSession = sessions.ensureSession;

  const handleStartSession = useCallback(async () => {
    await ensureSession();
    window.requestAnimationFrame(() => {
      handleFocusChat();
    });
  }, [ensureSession, handleFocusChat]);

  const createNotebookQuick = notebooks.createNotebookQuick;

  const handleCreateNotebookCommand = useCallback(async () => {
    const ok = await createNotebookQuick('未命名笔记本');
    if (ok) {
      toast.success('已创建笔记本');
    }
  }, [createNotebookQuick]);

  const handleOpenAddSourceFromUrl = useCallback(() => {
    setAddSourceFromUrlOpen(true);
  }, []);

  const handleCloseAddSourceFromUrl = useCallback(() => {
    setAddSourceFromUrlOpen(false);
  }, []);

  const addSourceFromUrl = sources.addSourceFromUrl;

  const handleAddSourceFromUrl = useCallback(
    async (
      url: string,
      mode: Parameters<typeof addSourceFromUrl>[1],
      options?: { extractor?: string },
    ) => {
      await addSourceFromUrl(url, mode, options);
      toast.success('已添加来源');
    },
    [addSourceFromUrl],
  );

  const notebookList = notebooks.notebooks;
  const setActiveNotebookId = notebooks.setActiveNotebookId;

  const cmdPaletteCommands = useMemo<CommandItem[]>(
    () =>
      buildCommandPaletteCommands({
        notebookList,
        activeNotebookId,
        setActiveNotebookId,
        onCreateNotebook: () => {
          void handleCreateNotebookCommand();
        },
        onOpenUpload: handleOpenUpload,
        onOpenUrlImport: handleOpenAddSourceFromUrl,
        onFocusSourceSearch: handleFocusSourceSearch,
        onStartSession: () => {
          void handleStartSession();
        },
        activeSessionId,
        isConnected,
        exportQaMarkdown: () => {
          exportQaMarkdownDownload({ notebookId: activeNotebookId!, sessionId: activeSessionId! });
        },
        exportQaJson: () => {
          void exportQaJsonDownload({ notebookId: activeNotebookId!, sessionId: activeSessionId! });
        },
        outputId: overlays.viewerOutputId ?? refine.outputs[0]?.id ?? null,
        exportOutputMarkdown: () => {
          exportOutputMarkdownDownload({
            notebookId: activeNotebookId!,
            outputId: overlays.viewerOutputId ?? refine.outputs[0].id,
          });
        },
        exportOutputJson: () => {
          void exportOutputJsonDownload({
            notebookId: activeNotebookId!,
            outputId: overlays.viewerOutputId ?? refine.outputs[0].id,
          });
        },
        hasSlidesTool: Boolean(slidesTool),
        onOpenSlidesDialog: () => {
          overlays.openSlidesDialog('config');
        },
        onOpenSlidesRecovery: handleOpenSlidesRecovery,
        onOpenDiagnostics: overlays.openDiagnostics,
        onOpenShortcutHelp: overlays.openShortcutHelp,
        isDesktopLayout,
        activeWidgetIds,
        canvas: canvasRef.current,
        locked,
        onToggleLock: toggleLock,
        onOpenSessionSearch: openSessionSearch,
      }),
    [
      activeNotebookId,
      activeSessionId,
      activeWidgetIds,
      canvasRef,
      handleCreateNotebookCommand,
      handleFocusSourceSearch,
      handleOpenAddSourceFromUrl,
      handleOpenSlidesRecovery,
      handleOpenUpload,
      handleStartSession,
      isConnected,
      isDesktopLayout,
      locked,
      notebookList,
      openSessionSearch,
      overlays,
      refine.outputs,
      setActiveNotebookId,
      toggleLock,
    ],
  );

  const widgetHeaderExtras = useMemo<Record<string, ReactNode>>(
    () => ({
      chat: (
        <SessionSwitcher
          sessions={sessions.sessions}
          activeSessionId={sessions.activeSessionId}
          isOpen={overlays.isSessionSwitcherOpen}
          isLoading={sessions.isLoading}
          error={sessions.error}
          isConnected={sessions.isConnected}
          searchInputRef={sessionSearchRef}
          onToggle={overlays.toggleSessionSwitcher}
          onClose={overlays.closeSessionSwitcher}
          onSelect={sessions.setActiveSessionId}
          onCreate={async () => {
            await sessions.createSession();
            overlays.closeSessionSwitcher();
          }}
          onUpdate={sessions.updateSession}
          onDelete={sessions.deleteSession}
          onRetry={sessions.retrySessions}
        />
      ),
    }),
    [overlays, sessions],
  );

  const renderWidget = useCallback(
    (widgetId: string) => {
      switch (widgetId) {
        case 'sources':
          return (
            <SourcesPanel
              sources={sources.sources}
              onUpload={(...args) => {
                void sources.handleUpload(...args);
              }}
              onRefreshSources={sources.retrySources}
              uploadState={sources.uploadState}
              uploadError={sources.uploadError}
              uploadQueue={sources.uploadQueue}
              onRetryUpload={(...args) => {
                void sources.retryUpload(...args);
              }}
              onClearUploadQueue={sources.clearUploadQueue}
              searchState={sources.searchState}
              onAddSourceFromUrl={sources.addSourceFromUrl}
              onOpenUrlImport={handleOpenAddSourceFromUrl}
              onRemoveSources={sources.removeSources}
              onRemoveSource={sources.removeSource}
              onBatchReembedSources={sources.batchReembedSources}
              sourceTags={sources.sourceTags}
              tagMutationState={sources.tagMutationState}
              onCreateSourceTag={sources.createSourceTag}
              onAssignTagToSources={sources.assignTagToSources}
              onRemoveTagFromSources={sources.removeTagFromSources}
              sortBy={sources.sortBy}
              sortOrder={sources.sortOrder}
              tagFilter={sources.tagFilter}
              onSortByChange={sources.setSortBy}
              onSortOrderChange={sources.setSortOrder}
              onTagFilterChange={sources.setTagFilter}
              isConnected={sources.isConnected}
              isLoading={sources.isLoading}
              removeState={sources.removeState}
              isFullscreen={false}
              extractors={sources.extractors}
              availableExtractors={sources.availableExtractors}
              defaultExtractor={sources.defaultExtractor}
              extractorsLoading={sources.extractorsLoading}
              extractorsPolicy={sources.extractorsPolicy}
              extractorFallbackEnabled={sources.extractorFallbackEnabled}
              onPatchExtractorsPolicy={sources.patchExtractorsPolicy}
              onRefreshExtractors={sources.refreshExtractors}
              onConvertSourceQAToSource={sources.convertSourceQAToSource}
              onReembedSource={sources.reembedSource}
              notebookId={activeNotebookId ?? undefined}
              onSelectedSourceIdsChange={handleSelectedSourceIdsChange}
            />
          );

        case 'chat':
          return (
            <ChatPanel
              messages={chat.messages}
              draft={chat.draft}
              onDraftChange={chat.setDraft}
              onSend={(...args) => {
                void chat.sendMessage(...args);
              }}
              onStopStreaming={chat.stopStreaming}
              isSending={chat.isSending}
              isStreaming={chat.isStreaming}
              streamingMessageId={chat.streamingMessageId}
              notice={chat.sendError}
              onRetrySend={(...args) => {
                void chat.retrySend(...args);
              }}
              isBlocked={!notebooks.activeNotebookId}
              isConnected={isConnected}
              inputRef={chatInputRef}
              citations={sources.citations}
              onCitationJump={handleChatCitationJump}
              onCitationLocate={handleLocateCitationSource}
              isLoadingMessages={chat.isLoadingMessages}
              messagesError={errMessages}
              onRetryMessages={(...args) => {
                void chat.retryMessages(...args);
              }}
              hasSources={sources.sources.length > 0}
              onSaveToNote={(content) => {
                void refine.saveContentAsNote(content);
              }}
              onConvertToSource={chat.convertSessionToSource}
              onConvertToOutput={chat.convertSessionToOutput}
              isConverting={chat.isConverting}
            />
          );

        case 'studio':
          return (
            <StudioPanel
              tools={refine.tools}
              toolsLoading={refine.toolsLoading}
              toolsError={refine.toolsError}
              outputs={refine.outputs}
              outputQueueJobs={refine.outputQueueJobs}
              outputsLoading={refine.outputsLoading}
              outputsError={refine.outputsError}
              onRetryOutputs={(...args) => {
                void refine.retryOutputs(...args);
              }}
              onRetryOutputJob={refine.retryOutputJob}
              onCancelOutputJob={refine.cancelOutputJob}
              onGenerateOutput={(...args) => {
                void refine.onGenerateOutput(...args);
              }}
              onOpenSlides={(options) => {
                const mode = options?.mode ?? 'config';
                overlays.openSlidesDialog(
                  mode,
                  options?.slideId ?? null,
                  options?.queueJobId ?? null,
                );
              }}
              onDeleteOutput={(...args) => {
                void refine.onDeleteOutput(...args);
              }}
              onSelectOutput={overlays.openOutputViewer}
              onSelectOutputFullscreen={overlays.openOutputViewerFullscreen}
              onSaveNote={refine.saveContentAsNote}
              onConvertToSource={(...args) => {
                void sources.convertOutputToSource(...args);
              }}
              onJumpToCitation={handleOutputCitationJump}
              isConnected={isConnected}
              isFullscreen={false}
              hasSelectedSources={hasSelectedSources}
            />
          );

        default:
          return (
            <div className="flex items-center justify-center h-full text-sm text-gray-400">
              未知模块
            </div>
          );
      }
    },
    [
      activeNotebookId,
      chat,
      errMessages,
      handleChatCitationJump,
      handleLocateCitationSource,
      handleOutputCitationJump,
      handleSelectedSourceIdsChange,
      hasSelectedSources,
      isConnected,
      notebooks.activeNotebookId,
      overlays,
      refine,
      sources,
    ],
  );

  const mobileWidgetId = WORKSPACE_PANEL_TO_WIDGET[activePanel];

  return (
    <div
      className="flex flex-col cl-h-dvh bg-gray-50/50 dark:bg-slate-950 overflow-hidden text-gray-900 dark:text-gray-100"
      {...tid(TestIds.workspaceRoot)}
    >
      <input
        ref={uploadFileInputRef}
        type="file"
        hidden
        multiple
        accept={SOURCE_UPLOAD_ACCEPT}
        onChange={(event) => {
          void sources.handleUpload(event.target.files);
          if (event.target) {
            event.target.value = '';
          }
        }}
      />
      <SourceDedupConfirmDialog
        request={sources.dedupConfirm}
        onResolve={sources.resolveDedupConfirm}
      />

      <AddSourceFromUrlDialog
        open={addSourceFromUrlOpen}
        onClose={handleCloseAddSourceFromUrl}
        onAdd={handleAddSourceFromUrl}
        extractors={sources.extractors}
        extractorsLoading={sources.extractorsLoading}
      />

      <DiagnosticsDialog
        open={overlays.isDiagnosticsOpen}
        onClose={overlays.closeDiagnostics}
        isLoading={dependencyHealth.isLoading}
        error={dependencyHealth.error}
        data={dependencyHealth.data}
        toolsDiagnostics={refine.toolsDiagnostics}
        toolsLoading={refine.toolsLoading}
        toolsError={refine.toolsError}
        aiData={aiHealth.data}
        aiLoading={aiHealth.isLoading}
        aiError={aiHealth.error || aiHealth.fullError}
        aiFullLoadingByTarget={aiHealth.fullLoadingByTarget}
        onRunAiFullCheck={aiHealth.runFullCheck}
        onRunAiFullCheckAll={() => {
          void dependencyHealth.refresh();
          void refine.refreshTools();
          aiHealth.runFullCheck('embedding');
          aiHealth.runFullCheck('chat');
        }}
        onRefresh={() => {
          void dependencyHealth.refresh();
          void aiHealth.refresh();
          void refine.refreshTools();
        }}
      />

      <SystemConfigDialog open={overlays.isSystemConfigOpen} onClose={overlays.closeSystemConfig} />

      <div className="shrink-0 relative z-10 px-4 pt-1">
        <WorkspaceHeader
          notebooks={notebooks.notebooks}
          activeNotebookId={notebooks.activeNotebookId}
          autoCreatedNotebookId={autoCreatedNotebookId}
          isNotebooksLoading={notebooks.isLoading}
          notebooksError={notebooks.notebooksError}
          createName={notebooks.createName}
          createState={notebooks.createState}
          createError={notebooks.createError}
          isConnected={isConnected}
          onCreateNameChange={notebooks.setCreateName}
          onCreateNotebook={notebooks.createNotebook}
          onCreateNotebookFromTemplate={notebooks.createNotebookFromTemplate}
          onUpdateNotebook={notebooks.updateNotebook}
          onDeleteNotebook={notebooks.deleteNotebook}
          onSelectNotebook={notebooks.setActiveNotebookId}
          onOpenDiagnostics={overlays.openDiagnostics}
          aiHealthState={deriveAiHealthDotState(aiHealth.basicData)}
          aiHealthSummary={summarizeAiHealth(aiHealth.basicData)}
          onOpenSystemConfig={overlays.openSystemConfig}
          onOpenShortcutHelp={overlays.openShortcutHelp}
          locked={showCanvasControls ? locked : undefined}
          onToggleLock={showCanvasControls ? toggleLock : undefined}
          onOpenCatalog={showCanvasControls ? overlays.toggleCatalog : undefined}
          onOpenCommandPalette={overlays.openCommandPalette}
          topbarSearch={
            <WorkspaceTopbarSearch
              open={topbarSearchOpen}
              onOpenChange={setTopbarSearchOpen}
              openRequestToken={topbarSearchOpenToken}
              searchState={sources.searchState}
              searchQueue={sources.searchQueue}
              onSearch={(...args) => {
                void sources.handleSearch(...args);
              }}
              onRemoveSearchQueueItem={sources.removeSearchQueueItem}
              onRetrySearchQueueItem={sources.retrySearchQueueItem}
              onRemoveResultsFromQueue={sources.removeResultsFromQueue}
              onAddSourceFromUrl={sources.addSourceFromUrl}
              availableExtractors={sources.availableExtractors}
              defaultExtractor={sources.defaultExtractor}
              activeNotebookId={activeNotebookId}
              activeNotebookTitle={
                notebooks.notebooks.find((n) => n.id === activeNotebookId)?.title ?? null
              }
              onJumpToSource={handleKbJumpToSource}
              onJumpToOutput={handleKbJumpToOutput}
            />
          }
        />
      </div>

      {isDesktopLayout ? (
        <ModularCanvas
          ref={canvasRef}
          defaultLayout={DEFAULT_LAYOUT}
          locked={locked}
          widgetMeta={WIDGET_REGISTRY}
          renderWidget={renderWidget}
          widgetHeaderExtras={widgetHeaderExtras}
          onWidgetIdsChange={setActiveWidgetIds}
        />
      ) : (
        <>
          <div className="flex-1 min-h-0 px-4 pb-3 overflow-hidden">
            <MobilePanelShell
              title={WIDGET_REGISTRY[mobileWidgetId]?.label ?? '面板'}
              headerExtras={widgetHeaderExtras[mobileWidgetId] ?? null}
            >
              {renderWidget(mobileWidgetId)}
            </MobilePanelShell>
          </div>
          <WorkspaceTabs activePanel={activePanel} onChange={handleActivePanelChange} />
        </>
      )}

      <WorkspaceOverlays
        commandPaletteOpen={overlays.showCommandPalette}
        onCloseCommandPalette={overlays.closeCommandPalette}
        commandPaletteCommands={cmdPaletteCommands}
        catalogOpen={overlays.showCatalog}
        onCloseCatalog={overlays.closeCatalog}
        activeWidgetIds={activeWidgetIds}
        onAddWidget={(id) => canvasRef.current?.addWidget(id)}
        shortcutHelpOpen={overlays.isShortcutHelpOpen}
        onCloseShortcutHelp={overlays.closeShortcutHelp}
        outputs={refine.outputs}
        viewerOutputId={overlays.viewerOutputId}
        viewerOpen={overlays.isViewerOpen}
        viewerFullscreen={overlays.isViewerFullscreen}
        viewerElevated={overlays.isViewerElevated}
        onCloseViewer={overlays.closeOutputViewer}
        onToggleViewerFullscreen={overlays.toggleOutputViewer}
        onSelectViewerOutput={overlays.selectOutput}
        onDeleteOutput={refine.onDeleteOutput}
        onOutputCitationJump={handleOutputCitationJump}
        onLocateCitationSource={handleLocateCitationSource}
        onEnsureOutputDetail={refine.ensureOutputDetail}
        slidesDialogOpen={overlays.isSlidesDialogOpen}
        onCloseSlidesDialog={overlays.closeSlidesDialog}
        notebookId={activeNotebookId}
        selectedSourceIds={selectedSourceIds}
        isConnected={isConnected}
        onOutputsUpdated={(...args) => {
          void refine.retryOutputs(...args);
        }}
        slidesOpenMode={overlays.slidesOpenMode}
        slidesDraftId={overlays.slidesDraftId}
        slidesQueueStatus={slidesQueueStatus}
        slidesTool={slidesTool}
        toolsDiagnostics={refine.toolsDiagnostics}
        onQueueSlides={refine.onQueueSlides}
        citationSourceDetailOpen={overlays.citationSourceDetailOpen}
        citationSelectedSource={overlays.citationSelectedSource}
        onCloseCitationSourceDetail={overlays.closeCitationSourceDetail}
        citationSourceDetailFullscreen={overlays.citationSourceDetailFullscreen}
        onToggleCitationSourceDetailFullscreen={overlays.toggleCitationSourceDetailFullscreen}
        onSaveCitationSourceQAAsSource={handleCitationSaveQAAsSource}
      />
    </div>
  );
}
