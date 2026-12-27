import { Check as CheckIcon } from '@mui/icons-material';
import { useEffect, useState } from 'react';

import { useLayer } from '../../shared/layer';
import { TestIds, tid } from '../../shared/testids';
import { toast } from '../../shared/toast';
import { runConvertToNote, runConvertToSource } from './edenConvertActions';
import { resolveNodeCitations } from './evidenceAdapter';
import { LAB_STATUS_LEGEND } from './LabGraph';
import { LabConfirmDialog, LabPromptDialog } from './LabMutationDialogs';
import type { LabNodeActionProposal } from './model/nodeChatTypes';
import {
  buildNodeQuickActionGroups,
  QUICK_ACTION_ACTIVE_CLASS,
  QUICK_ACTION_TONE_CLASS,
} from './model/nodeQuickActions';
import {
  resolveDefaultNodePanelTab,
  type LabNodePanelTab,
} from './model/resolveDefaultNodePanelTab';
import type { LabCitation, LabNode, LabPhase } from './model/types';
import { useNodeChat } from './useNodeChat';

// 既有神组件：本批仅 +5 行（r105 终态只读收口），未实质增加复杂度；
// 按仓库「Module split」守则，神文件拆分独立成 change。
// fallow-ignore-next-line complexity
export default function LabNodeDrawer({
  node,
  citations,
  phase,
  onClose,
  onEdit,
  reportAvailable,
  onOpenReport,
  constraintsNote,
  onConfirmFinish,
  onConfirmContinue,
  onAcceptAction,
  mode = 'fixture',
  notebookId,
  runId,
  llmBusy = false,
  onChatError,
}: {
  node: LabNode | null;
  citations: Record<string, LabCitation>;
  phase: LabPhase;
  onClose: () => void;
  onEdit?: (nodeId: string, patch: Partial<LabNode>) => void;
  reportAvailable?: boolean;
  onOpenReport?: () => void;
  constraintsNote?: string | null;
  onConfirmFinish?: () => void;
  onConfirmContinue?: () => void;
  /**
   * Apply a confirmed ActionProposal via the same mutation ports as edge dialogs / confirm API.
   * Return false if the host could not apply (e.g. missing inbound edge).
   */
  onAcceptAction?: (proposal: LabNodeActionProposal, node: LabNode) => boolean | void;
  /** Eden vs fixture — fixture alone may call proposeNodeChatTurn (r440). */
  mode?: 'fixture' | 'eden';
  notebookId?: number;
  runId?: number | null;
  /** Run llmActivity non-null (work_unit / node_chat) — disables resend. */
  llmBusy?: boolean;
  onChatError?: (message: string) => void;
}) {
  const [tab, setTab] = useState<LabNodePanelTab>('meta');
  // Only re-pick default tab on selection change — not when status updates live.
  useEffect(() => {
    if (!node) return;
    setTab(resolveDefaultNodePanelTab(node));
  }, [node?.id]);

  const chat = useNodeChat({
    node,
    phase,
    mode,
    notebookId,
    runId,
    reportAvailable,
    llmBusy,
    onChatError,
  });
  const {
    messages,
    setMessages,
    input,
    setInput,
    streaming,
    chatError,
    listRef,
    sendBusy,
    sendDisabled,
    send,
    patchProposal,
  } = chat;

  // W5: rewrite_query / prune confirmations run through in-app dialogs
  // (LabPromptDialog / LabConfirmDialog) instead of window.prompt/confirm.
  // Hooks must stay above the `!node` early return: the Eden Lab page keeps
  // this drawer mounted while nothing is selected (node === null), so any
  // hook below the return changes hook count null→selected and crashes React.
  const [pendingAction, setPendingAction] = useState<{
    proposal: LabNodeActionProposal;
    via: 'chat' | 'badge';
    seed: string;
    onAccepted?: () => void;
  } | null>(null);
  const [pendingPrune, setPendingPrune] = useState<{
    proposal: LabNodeActionProposal;
    via: 'chat' | 'badge';
    onAccepted?: () => void;
  } | null>(null);
  const [editQueryOpen, setEditQueryOpen] = useState(false);
  const { style: drawerLayerStyle } = useLayer('dropdown');

  if (!node) return null;

  const style = LAB_STATUS_LEGEND[node.conclusionStatus];
  const cites =
    node.citationIds.length === 0 ? [] : resolveNodeCitations(node.citationIds, citations);
  const isConclusion = node.role === 'conclusion';
  const isQuestion = node.role === 'question';
  // r105：completed/failed/cancelled 时图与 inspector MUST 只读——meta 页的编辑
  // 入口（快速改查询 / askOnInterrupt）随之收口（badge/chat 提案闸在
  // acceptNodeChatAction，图交互闸在 GRAPH_READ_ONLY_STATUSES）。
  const runReadonly = phase === 'completed' || phase === 'failed';
  const showConfirm =
    phase === 'awaiting_confirm' && (isQuestion || isConclusion) && onConfirmFinish;

  const finishAction = (next: LabNodeActionProposal, via: 'chat' | 'badge'): boolean => {
    const ok = onAcceptAction?.(next, node);
    const failed = ok === false;
    setMessages((prev) => [
      ...prev,
      {
        id: `${node.id}-sys-${Date.now()}`,
        role: 'system',
        text: failed
          ? `无法执行「${next.label}」：缺少可用边或当前节点不允许该动作。`
          : via === 'badge'
            ? `已通过快捷配置执行「${next.label}」。`
            : `已执行「${next.label}」。`,
      },
    ]);
    return !failed;
  };

  const runAction = (
    proposal: LabNodeActionProposal,
    via: 'chat' | 'badge',
    onAccepted?: () => void,
  ): boolean => {
    if (proposal.kind === 'rewrite_query') {
      const seed = proposal.params?.query ?? node.query ?? node.conclusion ?? '';
      setPendingAction({ proposal, via, seed, onAccepted });
      return false;
    }
    if (proposal.kind === 'prune_node') {
      setPendingPrune({ proposal, via, onAccepted });
      return false;
    }
    const ok = finishAction(proposal, via);
    if (ok) onAccepted?.();
    return ok;
  };

  const quickGroups = buildNodeQuickActionGroups({
    node,
    phase,
    reportAvailable,
  });

  return (
    <aside
      // fallow-ignore-next-line css-broken-reference
      className="absolute top-3 right-3 bottom-3 flex w-[min(380px,calc(100%-1.5rem))] flex-col overflow-hidden rounded-xl border border-gray-200 bg-white/95 shadow-xl backdrop-blur-sm"
      style={drawerLayerStyle}
      {...tid(TestIds.researchLabNodeDrawer)}
    >
      <div className="flex items-start justify-between gap-2 border-b border-gray-100 px-3 py-2.5">
        <div className="min-w-0">
          <div className="text-[10px] uppercase tracking-wide text-gray-400">
            {isConclusion ? '结论会话' : isQuestion ? '提问会话' : '研究会话'}
          </div>
          <div className="truncate text-sm font-semibold text-gray-900">{node.title}</div>
          {!isQuestion ? (
            <div
              className="mt-0.5 inline-flex items-center gap-1.5 text-[11px] font-medium"
              style={{ color: style.border }}
            >
              <span
                className="inline-block h-2 w-2 rounded-full"
                style={{ background: style.border }}
              />
              {style.label}
            </div>
          ) : null}
        </div>
        <button
          type="button"
          onClick={onClose}
          className="px-1 text-lg leading-none text-gray-400 hover:text-gray-700"
          aria-label="关闭"
        >
          ×
        </button>
      </div>

      <div className="flex shrink-0 gap-1 border-b border-gray-100 px-2 py-1.5">
        {(
          [
            ['chat', '对话'],
            ['meta', '元信息 / 引用'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => {
              setTab(id);
            }}
            className={`rounded-md px-2.5 py-1 text-[11px] font-medium ${
              tab === id
                ? 'bg-blue-50 text-blue-800'
                : 'text-gray-500 hover:bg-gray-50 hover:text-gray-800'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {showConfirm ? (
        <div className="shrink-0 border-b border-amber-100 bg-amber-50/90 px-3 py-2">
          <p className="text-[11px] font-medium text-amber-950">等待确认 · 可在此收束</p>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={onConfirmFinish}
              className="rounded-md border border-amber-300 bg-white px-2.5 py-1 text-[11px] font-medium text-amber-950 hover:bg-amber-100"
            >
              结束并出报告
            </button>
            {onConfirmContinue ? (
              <button
                type="button"
                onClick={onConfirmContinue}
                className="rounded-md border border-teal-300 bg-teal-50 px-2.5 py-1 text-[11px] font-medium text-teal-900 hover:bg-teal-100"
              >
                继续深挖
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      {tab === 'chat' ? (
        <>
          <div ref={listRef} className="min-h-0 flex-1 space-y-2.5 overflow-y-auto px-3 py-3">
            {messages.map((m) => (
              <div key={m.id} className="space-y-1.5">
                <div className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                  <div
                    className={`max-w-[92%] rounded-lg px-2.5 py-2 text-[12px] leading-relaxed whitespace-pre-wrap ${
                      m.role === 'user'
                        ? 'bg-blue-600 text-white'
                        : m.role === 'system'
                          ? 'border border-gray-200 bg-gray-50 text-gray-600'
                          : 'border border-gray-200 bg-white text-gray-800'
                    }`}
                  >
                    {m.text}
                    {m.streaming ? (
                      <span className="ml-0.5 inline-block animate-pulse">▍</span>
                    ) : null}
                  </div>
                </div>
                {m.proposals && m.proposals.length > 0 ? (
                  <div className="space-y-1.5 pl-0.5">
                    {m.proposals.map((p) => (
                      <div
                        key={p.id}
                        className={`rounded-lg border px-2.5 py-2 ${
                          p.status === 'pending'
                            ? 'border-blue-200 bg-blue-50/80'
                            : p.status === 'accepted'
                              ? 'border-emerald-200 bg-emerald-50/70'
                              : 'border-gray-200 bg-gray-50 opacity-70'
                        }`}
                        {...tid(TestIds.researchLabChatAction)}
                      >
                        <div className="text-[11px] font-semibold text-gray-900">{p.label}</div>
                        <p className="mt-0.5 text-[10px] leading-snug text-gray-600">
                          {p.rationale}
                        </p>
                        {p.params?.query ? (
                          <p className="mt-1 truncate font-mono text-[10px] text-gray-500">
                            → {p.params.query}
                          </p>
                        ) : null}
                        {p.params?.conclusionStatus ? (
                          <p className="mt-1 text-[10px] text-gray-500">
                            → status: {p.params.conclusionStatus}
                          </p>
                        ) : null}
                        {p.status === 'pending' ? (
                          <div className="mt-1.5 flex gap-1.5">
                            <button
                              type="button"
                              className="rounded-md bg-blue-600 px-2 py-0.5 text-[10px] font-medium text-white hover:bg-blue-700"
                              {...tid(TestIds.researchLabChatActionAccept)}
                              onClick={() => {
                                runAction(p, 'chat', () => {
                                  patchProposal(m.id, p.id, 'accepted');
                                });
                              }}
                            >
                              确认执行
                            </button>
                            <button
                              type="button"
                              className="rounded-md border border-gray-200 bg-white px-2 py-0.5 text-[10px] text-gray-600 hover:bg-gray-50"
                              {...tid(TestIds.researchLabChatActionDismiss)}
                              onClick={() => {
                                patchProposal(m.id, p.id, 'dismissed');
                              }}
                            >
                              忽略
                            </button>
                          </div>
                        ) : (
                          <p className="mt-1 text-[10px] font-medium text-gray-500">
                            {p.status === 'accepted' ? '已执行' : '已忽略'}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>
            ))}
          </div>
          <div className="shrink-0 border-t border-gray-100 p-2.5">
            {quickGroups.length > 0 ? (
              <div className="mb-2 space-y-1.5">
                {quickGroups.map((group) => (
                  <div key={group.id} className="flex items-start gap-1.5">
                    <span className="mt-0.5 w-7 shrink-0 text-[9px] font-semibold uppercase tracking-wide text-gray-400">
                      {group.label}
                    </span>
                    <div className="flex min-w-0 flex-1 flex-wrap gap-1">
                      {group.actions.map((a) => (
                        <button
                          key={a.id}
                          type="button"
                          title={a.title}
                          disabled={sendBusy || a.disabled}
                          onClick={() => {
                            runAction(a.proposal, 'badge');
                          }}
                          className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium transition-colors disabled:opacity-45 ${QUICK_ACTION_TONE_CLASS[a.tone]} ${
                            a.active ? QUICK_ACTION_ACTIVE_CLASS : ''
                          }`}
                          {...tid(TestIds.researchLabChatQuickAction)}
                        >
                          {a.active ? (
                            <>
                              <CheckIcon style={{ fontSize: 12 }} />
                              {a.label}
                            </>
                          ) : (
                            a.label
                          )}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            ) : null}
            {chatError ? (
              <p
                className="mb-2 rounded-md border border-red-200 bg-red-50 px-2 py-1.5 text-[11px] text-red-800"
                role="alert"
              >
                {chatError}
              </p>
            ) : null}
            {llmBusy && !streaming ? (
              <p className="mb-2 text-[10px] text-amber-800">
                研究或节点对话进行中，请稍后再发送。
              </p>
            ) : null}
            <div className="flex gap-1.5">
              <textarea
                value={input}
                onChange={(e) => {
                  setInput(e.target.value);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void send();
                  }
                }}
                rows={2}
                disabled={sendBusy}
                placeholder="对本节点提问…或点上方「定态 / 结构」徽章"
                className="min-h-[56px] flex-1 resize-none rounded-md border border-gray-200 px-2.5 py-2 text-[12px] outline-hidden focus:border-blue-300 focus:ring-1 focus:ring-blue-200 disabled:opacity-50"
                {...tid(TestIds.researchLabChatInput)}
              />
              <button
                type="button"
                disabled={sendDisabled}
                onClick={() => void send()}
                className="self-end rounded-md bg-blue-600 px-3 py-2 text-[11px] font-medium text-white hover:bg-blue-700 disabled:opacity-40"
                {...tid(TestIds.researchLabChatSend)}
              >
                {sendBusy ? '…' : '发送'}
              </button>
            </div>
            <p className="mt-1.5 text-[10px] text-gray-400">
              会话绑定 <span className="font-mono">{node.id}</span>· 定态会改写发现文案；结构变更会
              reshape 图谱
            </p>
          </div>
        </>
      ) : (
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-3 py-3">
          {isQuestion && constraintsNote ? (
            <section>
              <h3 className="mb-1 text-[10px] uppercase tracking-wider text-gray-400">约束</h3>
              <p className="text-xs leading-relaxed text-gray-600">{constraintsNote}</p>
            </section>
          ) : null}

          {isQuestion && onEdit ? (
            <section className="rounded-lg border border-teal-100 bg-teal-50/60 px-3 py-2.5">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="mb-0.5 text-[10px] uppercase tracking-wider text-teal-800/70">
                    研究中断询问
                  </h3>
                  <p className="text-[11px] leading-snug text-gray-600">
                    开启后跑到确认点会停；关闭则自动收束。确认操作也可在对话页顶部完成。
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={node.askOnInterrupt !== false}
                  disabled={runReadonly}
                  onClick={() => {
                    onEdit(node.id, { askOnInterrupt: node.askOnInterrupt === false });
                  }}
                  className={`relative mt-0.5 h-5 w-9 shrink-0 rounded-full transition-colors ${
                    node.askOnInterrupt !== false ? 'bg-teal-600' : 'bg-gray-300'
                  }${runReadonly ? ' cursor-not-allowed opacity-40' : ''}`}
                >
                  <span
                    className={`absolute top-0.5 left-0.5 h-4 w-4 rounded-full bg-white shadow-sm transition-transform ${
                      node.askOnInterrupt !== false ? 'translate-x-4' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>
            </section>
          ) : null}

          {node.conclusion ? (
            <section>
              <h3 className="mb-1 text-[10px] uppercase tracking-wider text-gray-400">
                {isConclusion ? '最终结论' : isQuestion ? '原始问题' : '研究发现'}
              </h3>
              <p
                className="whitespace-pre-wrap text-xs leading-relaxed text-gray-700"
                {...(isQuestion ? tid(TestIds.researchLabTopic) : {})}
              >
                {node.conclusion}
              </p>
            </section>
          ) : null}

          {node.summary && !isQuestion ? (
            <section>
              <h3 className="mb-1 text-[10px] uppercase tracking-wider text-gray-400">摘要</h3>
              <p className="text-xs leading-relaxed text-gray-600">{node.summary}</p>
            </section>
          ) : null}

          {node.query ? (
            <section>
              <h3 className="mb-1 text-[10px] uppercase tracking-wider text-gray-400">检索查询</h3>
              <p className="break-all rounded-sm bg-gray-50 px-2 py-1.5 font-mono text-[11px] text-gray-500">
                {node.query}
              </p>
            </section>
          ) : null}

          {isConclusion ? (
            <section>
              <h3 className="mb-2 text-[10px] uppercase tracking-wider text-gray-400">综述报告</h3>
              {reportAvailable && onOpenReport ? (
                <button
                  type="button"
                  onClick={onOpenReport}
                  className="w-full rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-950 hover:bg-amber-100"
                  {...tid(TestIds.researchLabReport)}
                >
                  打开独立报告页
                </button>
              ) : (
                <p className="text-xs text-gray-400">报告将在关系整合后可打开。</p>
              )}
            </section>
          ) : null}

          <section>
            <h3 className="mb-2 text-[10px] uppercase tracking-wider text-gray-400">信息引用源</h3>
            {isQuestion ? (
              <p className="text-xs text-gray-400">提问节点无检索引用；见研究/结论节点。</p>
            ) : cites.length === 0 ? (
              <p className="text-xs text-gray-400">暂无引用</p>
            ) : (
              <ul className="space-y-2">
                {cites.map((c) => (
                  <li
                    key={c.id}
                    className={`rounded-lg border px-3 py-2 ${
                      c.stale ? 'border-amber-300 bg-amber-50' : 'border-gray-200 bg-gray-50'
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] uppercase text-gray-400">{c.kind}</span>
                      {c.origin === 'notebook' ? (
                        <span className="text-[10px] text-blue-600">笔记本</span>
                      ) : (
                        <span className="text-[10px] text-gray-400">研究检索</span>
                      )}
                      {c.stale ? (
                        <span className="text-[10px] font-semibold text-amber-700">可能过时</span>
                      ) : null}
                    </div>
                    <a
                      href={c.url}
                      target="_blank"
                      rel="noreferrer"
                      className="mt-0.5 block truncate text-xs font-medium text-blue-700 hover:underline"
                    >
                      {c.title}
                    </a>
                    <p className="mt-1 text-[11px] leading-snug text-gray-600">{c.snippet}</p>
                    {/* Per-evidence convert (c91 / r445); faded like node convert (r406). */}
                    <div className="mt-1.5 flex flex-wrap gap-1 opacity-70">
                      <button
                        type="button"
                        className="rounded-sm border border-gray-200 bg-white/80 px-1.5 py-0.5 text-[10px] text-gray-500 hover:border-gray-300 hover:text-gray-700"
                        data-testid={`research-lab-evidence-convert-note-${c.id}`}
                        onClick={() => {
                          if (mode === 'eden' && notebookId && runId) {
                            void runConvertToNote(notebookId, runId, {
                              kind: 'evidence',
                              evidenceId: c.id,
                            });
                            return;
                          }
                          toast.info(`演示：证据「${c.title}」转为笔记（fixture）`, 3200);
                        }}
                      >
                        转为笔记
                      </button>
                      <button
                        type="button"
                        className="rounded-sm border border-gray-200 bg-white/80 px-1.5 py-0.5 text-[10px] text-gray-500 hover:border-gray-300 hover:text-gray-700"
                        data-testid={`research-lab-evidence-convert-source-${c.id}`}
                        onClick={() => {
                          if (mode === 'eden' && notebookId && runId) {
                            void runConvertToSource(notebookId, runId, {
                              kind: 'evidence',
                              evidenceId: c.id,
                            });
                            return;
                          }
                          toast.success(`演示：证据「${c.title}」转为来源（fixture）`, 3200);
                        }}
                      >
                        转为来源
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {onEdit && !isConclusion && !runReadonly ? (
            <section className="rounded-md border border-dashed border-gray-200 px-3 py-2">
              <p className="text-[11px] text-gray-500">
                改检索查询会触发流程重塑（对应后端 reshape）；标题/摘要/结论仅覆盖展示字段。
              </p>
              <button
                type="button"
                className="mt-2 text-[11px] font-medium text-blue-700 hover:underline"
                onClick={() => {
                  setEditQueryOpen(true);
                }}
              >
                快速改查询…
              </button>
            </section>
          ) : null}

          {/* Convert entry — faded (r406); Eden calls convert APIs (r443); fixture stub toast. */}
          <section className="rounded-md border border-dashed border-gray-100 bg-gray-50/50 px-3 py-2 opacity-70">
            <h3 className="mb-1 text-[10px] uppercase tracking-wider text-gray-400">转化</h3>
            <p className="mb-2 text-[10px] leading-snug text-gray-400">
              将本节点写入笔记本（无强制确认）
            </p>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                className="rounded-sm border border-gray-200 bg-white/80 px-2 py-0.5 text-[10px] text-gray-500 hover:border-gray-300 hover:text-gray-700"
                data-testid="research-lab-node-convert-note"
                onClick={() => {
                  if (mode === 'eden' && notebookId && runId) {
                    void runConvertToNote(notebookId, runId, {
                      kind: 'node',
                      nodeId: node.id,
                    });
                    return;
                  }
                  toast.info(`演示：节点「${node.title}」转为笔记（fixture）`, 3200);
                }}
              >
                转为笔记
              </button>
              <button
                type="button"
                className="rounded-sm border border-gray-200 bg-white/80 px-2 py-0.5 text-[10px] text-gray-500 hover:border-gray-300 hover:text-gray-700"
                data-testid="research-lab-node-convert-source"
                onClick={() => {
                  if (mode === 'eden' && notebookId && runId) {
                    void runConvertToSource(notebookId, runId, {
                      kind: 'node',
                      nodeId: node.id,
                    });
                    return;
                  }
                  toast.success(`演示：节点「${node.title}」转为来源（fixture）`, 3200);
                }}
              >
                转为来源
              </button>
            </div>
          </section>
        </div>
      )}
      <LabPromptDialog
        open={pendingAction !== null}
        title={node.role === 'question' ? '研究意图 / 问题' : '检索查询'}
        description="确认后按对应命令口执行（不会在对话内直接改图）。"
        initialValue={pendingAction?.seed ?? ''}
        confirmText="执行"
        onCancel={() => {
          setPendingAction(null);
        }}
        onConfirm={(value) => {
          if (!pendingAction || !value) {
            setPendingAction(null);
            return;
          }
          const next: LabNodeActionProposal = {
            ...pendingAction.proposal,
            params: { ...pendingAction.proposal.params, query: value },
          };
          if (finishAction(next, pendingAction.via)) pendingAction.onAccepted?.();
          setPendingAction(null);
        }}
      />
      <LabConfirmDialog
        open={pendingPrune !== null}
        title={`确认剪枝「${node.title}」？`}
        description="剪枝后该支路淡化且不再参与结论，共享下游保留。"
        confirmText="剪枝"
        onCancel={() => {
          setPendingPrune(null);
        }}
        onConfirm={() => {
          if (pendingPrune) {
            if (finishAction(pendingPrune.proposal, pendingPrune.via)) {
              pendingPrune.onAccepted?.();
            }
          }
          setPendingPrune(null);
        }}
      />
      <LabPromptDialog
        open={editQueryOpen}
        title="快速改查询"
        description="改检索查询会触发流程重塑（后端 reshape）。"
        initialValue={node.query ?? ''}
        confirmText="修改"
        onCancel={() => {
          setEditQueryOpen(false);
        }}
        onConfirm={(value) => {
          setEditQueryOpen(false);
          onEdit?.(node.id, { query: value || undefined });
        }}
      />
    </aside>
  );
}
