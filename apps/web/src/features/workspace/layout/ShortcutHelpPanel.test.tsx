import { expect, test, rs } from '@rstest/core';
import { fireEvent, render, screen } from '@testing-library/react';

import { TestIds } from '../../../shared/testids';
import { TestProviders } from '../../../test-utils/providers';
import { WORKSPACE_SHORTCUTS } from '../shared/shortcuts';
import ShortcutHelpPanel from './ShortcutHelpPanel';

test('fullscreen toggle expands the card to 95vw/95vh and back', () => {
  render(
    <TestProviders>
      <ShortcutHelpPanel open shortcuts={WORKSPACE_SHORTCUTS} onClose={rs.fn()} />
    </TestProviders>,
  );

  const toggle = screen.getByTestId(TestIds.shortcutHelpToggleFullscreen);
  expect(toggle).toHaveAttribute('aria-label', '进入全屏');
  expect(toggle).toHaveAttribute('aria-pressed', 'false');

  fireEvent.click(toggle);
  expect(toggle).toHaveAttribute('aria-label', '退出全屏');
  expect(toggle).toHaveAttribute('aria-pressed', 'true');
  expect(
    screen.getByTestId(TestIds.shortcutHelp).querySelector('section.w-\\[95vw\\]'),
  ).not.toBeNull();

  fireEvent.click(toggle);
  expect(toggle).toHaveAttribute('aria-pressed', 'false');
});
