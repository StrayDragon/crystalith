import type { AiHealthResponse } from '@crystalith/shared';
// covers: 诊断弹窗 AI 模型区——分级徽标、目标状态渲染、卡片「检查」与右上角「全量检查」回调。
import { expect, test, rs } from '@rstest/core';
import { fireEvent, render, screen } from '@testing-library/react';

import { TestIds } from '../../../../shared/testids';
import { TestProviders } from '../../../../test-utils/providers';
import DiagnosticsDialog from './DiagnosticsDialog';

const AI_DATA: AiHealthResponse = {
  status: 'degraded',
  level: 'basic',
  generatedAt: '2026-01-01T00:00:00Z',
  targets: [
    {
      target: 'embedding',
      service: 'Embedding 模型',
      configured: true,
      provider: 'openai-compatible',
      model: 'embed-1',
      endpoint: 'http://localhost:1234/v1',
      status: 'degraded',
      healthy: false,
      latencyMs: 12,
      errorCode: 'ai_unreachable',
      error: 'fetch failed',
      recoveryHint: '确认本地推理服务已启动。',
    },
    {
      target: 'chat',
      service: '聊天模型',
      configured: true,
      provider: 'openai-compatible',
      model: 'chat-1',
      endpoint: 'http://localhost:1234/v1',
      status: 'healthy',
      healthy: true,
      latencyMs: 9,
    },
  ],
} as AiHealthResponse;

function renderDialog(onRunAiFullCheck = rs.fn(), onRunAiFullCheckAll?: () => void) {
  const onRefresh = rs.fn();
  render(
    <TestProviders>
      <DiagnosticsDialog
        open
        onClose={rs.fn()}
        isLoading={false}
        error=""
        data={null}
        toolsDiagnostics={null}
        onRefresh={onRefresh}
        aiData={AI_DATA}
        onRunAiFullCheck={onRunAiFullCheck}
        onRunAiFullCheckAll={onRunAiFullCheckAll}
      />
    </TestProviders>,
  );
  return { onRefresh };
}

test('renders AI targets with degraded embedding and fires full check', () => {
  const onRunAiFullCheck = rs.fn();
  renderDialog(onRunAiFullCheck);

  expect(screen.getByText('AI 模型')).toBeInTheDocument();
  expect(screen.getByText('基础检查')).toBeInTheDocument();
  expect(screen.getByText('Embedding 模型')).toBeInTheDocument();
  expect(screen.getByText('降级')).toBeInTheDocument();
  expect(screen.getByText('ai_unreachable')).toBeInTheDocument();

  fireEvent.click(screen.getByTestId(TestIds.diagnosticsAiFullCheck('embedding')));
  expect(onRunAiFullCheck).toHaveBeenCalledTimes(1);
  expect(onRunAiFullCheck).toHaveBeenCalledWith('embedding');
  // per-target card action is the short "检查" label
  expect(screen.getByTestId(TestIds.diagnosticsAiFullCheck('chat')).textContent).toBe('检查');
});

test('header 全量检查 runs the all-targets handler instead of plain refresh', () => {
  const onRunAiFullCheckAll = rs.fn();
  const { onRefresh } = renderDialog(rs.fn(), onRunAiFullCheckAll);

  const headerButton = screen.getByTestId(TestIds.diagnosticsAiFullCheckAll);
  expect(headerButton.textContent).toContain('全量检查');
  fireEvent.click(headerButton);
  expect(onRunAiFullCheckAll).toHaveBeenCalledTimes(1);
  expect(onRefresh).not.toHaveBeenCalled();
});

test('header button falls back to onRefresh without an all-targets handler', () => {
  const { onRefresh } = renderDialog();

  fireEvent.click(screen.getByTestId(TestIds.diagnosticsAiFullCheckAll));
  expect(onRefresh).toHaveBeenCalledTimes(1);
});

test('fullscreen toggle expands the card to 95vh and back', () => {
  renderDialog();

  const toggle = screen.getByTestId(TestIds.diagnosticsToggleFullscreen);
  expect(toggle).toHaveAttribute('aria-label', '进入全屏');
  expect(toggle).toHaveAttribute('aria-pressed', 'false');

  fireEvent.click(toggle);
  expect(toggle).toHaveAttribute('aria-label', '退出全屏');
  expect(toggle).toHaveAttribute('aria-pressed', 'true');
  expect(
    screen.getByTestId(TestIds.diagnosticsDialog).querySelector('div.h-\\[95vh\\]'),
  ).not.toBeNull();

  fireEvent.click(toggle);
  expect(toggle).toHaveAttribute('aria-label', '进入全屏');
  expect(toggle).toHaveAttribute('aria-pressed', 'false');
});
