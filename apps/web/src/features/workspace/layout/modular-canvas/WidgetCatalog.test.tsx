import { expect, test, rs } from '@rstest/core';
import { fireEvent, render, screen } from '@testing-library/react';

import { TestProviders } from '../../../../test-utils/providers';
import WidgetCatalog from './WidgetCatalog';
import { WIDGET_REGISTRY } from './widgetRegistry';

function renderCatalog(activeWidgetIds: string[]) {
  const onAddWidget = rs.fn();
  const onClose = rs.fn();
  render(
    <TestProviders>
      <WidgetCatalog
        open
        onClose={onClose}
        widgetMeta={WIDGET_REGISTRY}
        activeWidgetIds={activeWidgetIds}
        onAddWidget={onAddWidget}
      />
    </TestProviders>,
  );
  return { onAddWidget, onClose };
}

test('catalog rows are text-only and already-added modules stay disabled', () => {
  renderCatalog(['sources']);

  const dialog = screen.getByRole('dialog', { name: '模块目录' });
  // 模块行不渲染装饰图标（用户只需模块名即可识别）
  expect(dialog.querySelector('svg')).toBeNull();

  const sourcesRow = screen.getByText('来源');
  expect(sourcesRow).toBeInTheDocument();
  expect(screen.getByText('已添加')).toBeInTheDocument();
  expect(screen.getByText('对话')).toBeInTheDocument();
  expect(screen.getByText('笔记')).toBeInTheDocument();
});

test('clicking an inactive module adds it and closes the catalog', () => {
  const { onAddWidget, onClose } = renderCatalog(['sources']);

  fireEvent.click(screen.getByText('笔记'));

  expect(onAddWidget).toHaveBeenCalledWith('studio');
  expect(onClose).toHaveBeenCalledTimes(1);
});
