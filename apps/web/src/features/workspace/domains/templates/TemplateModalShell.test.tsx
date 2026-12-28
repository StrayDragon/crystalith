import { expect, test, rs } from '@rstest/core';
import { fireEvent, render, screen } from '@testing-library/react';

import { TestIds } from '../../../../shared/testids';
import { TestProviders } from '../../../../test-utils/providers';
import { TemplateModalShell } from './TemplateModalShell';

test('fullscreen toggle expands the card to 95vw/95vh and back', () => {
  render(
    <TestProviders>
      <TemplateModalShell open onClose={rs.fn()} icon={null} title="模板管理">
        <div>正文</div>
      </TemplateModalShell>
    </TestProviders>,
  );

  const toggle = screen.getByTestId(TestIds.templateModalToggleFullscreen);
  expect(toggle).toHaveAttribute('aria-label', '进入全屏');
  expect(toggle).toHaveAttribute('aria-pressed', 'false');

  fireEvent.click(toggle);
  expect(toggle).toHaveAttribute('aria-label', '退出全屏');
  expect(toggle).toHaveAttribute('aria-pressed', 'true');
  const dialog = screen.getByRole('dialog');
  expect(dialog.querySelector('div.w-\\[95vw\\]')).not.toBeNull();

  fireEvent.click(toggle);
  expect(toggle).toHaveAttribute('aria-pressed', 'false');
  expect(dialog.querySelector('div.w-\\[95vw\\]')).toBeNull();
});
