import type { ExtractorInfo } from '@crystalith/shared';
// covers: r334（web-extractor-plugins）——custom 空白名单时列表勾选回退 ext.enabled，
// custom 非空名单以 notebook 白名单为准；inherit_global 只读镜像全局启用状态。
import { expect, rs, test } from '@rstest/core';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

import { TestIds } from '../../../../../shared/testids';
import { TestProviders } from '../../../../../test-utils/providers';
import ExtractorPolicyDialog from './ExtractorPolicyDialog';

function buildExtractor(overrides: Partial<ExtractorInfo>): ExtractorInfo {
  return {
    type: 'alpha',
    enabled: true,
    available: true,
    displayName: 'Alpha',
    description: 'alpha description',
    priority: 10,
    requiresApiKey: false,
    requiresService: false,
    ...overrides,
  };
}

const ALPHA = buildExtractor({ type: 'alpha', displayName: 'Alpha', enabled: true });
const BETA = buildExtractor({ type: 'beta', displayName: 'Beta', enabled: false, priority: 20 });
const BETA_ENABLED = buildExtractor({
  type: 'beta',
  displayName: 'Beta',
  enabled: true,
  priority: 20,
});

function renderDialog(policy: { mode: 'inherit_global' | 'custom'; enabledExtractors: string[] }) {
  return render(
    <TestProviders>
      <ExtractorPolicyDialog
        open
        onClose={() => {}}
        isConnected
        extractors={[ALPHA, BETA]}
        policy={policy}
        fallbackEnabled
        onPatchPolicy={() => Promise.resolve()}
      />
    </TestProviders>,
  );
}

function checkboxes(): HTMLInputElement[] {
  return screen.getAllByRole('checkbox') as HTMLInputElement[];
}

test('custom empty allowlist mirrors ext.enabled (r334 parity)', () => {
  renderDialog({ mode: 'custom', enabledExtractors: [] });

  const [alpha, beta] = checkboxes();
  expect(alpha.checked).toBe(true);
  expect(beta.checked).toBe(false);
  expect(alpha.disabled).toBe(false);
  expect(beta.disabled).toBe(false);
});

test('custom non-empty allowlist drives the checked state', () => {
  renderDialog({ mode: 'custom', enabledExtractors: ['beta'] });

  const [alpha, beta] = checkboxes();
  expect(alpha.checked).toBe(false);
  expect(beta.checked).toBe(true);
});

test('inherit_global disables toggles and mirrors ext.enabled', () => {
  renderDialog({ mode: 'inherit_global', enabledExtractors: [] });

  const [alpha, beta] = checkboxes();
  expect(alpha.checked).toBe(true);
  expect(beta.checked).toBe(false);
  expect(alpha.disabled).toBe(true);
  expect(beta.disabled).toBe(true);
});

test('toggling a custom row patches the sorted allowlist', async () => {
  const onPatchPolicy = rs.fn().mockResolvedValue(undefined);
  render(
    <TestProviders>
      <ExtractorPolicyDialog
        open
        onClose={() => {}}
        isConnected
        extractors={[ALPHA, BETA]}
        policy={{ mode: 'custom', enabledExtractors: ['alpha'] }}
        fallbackEnabled={false}
        onPatchPolicy={onPatchPolicy}
      />
    </TestProviders>,
  );

  fireEvent.click(checkboxes()[1]);

  await waitFor(() => {
    expect(onPatchPolicy).toHaveBeenCalledWith({ enabledExtractors: ['alpha', 'beta'] });
  });
});

test('custom empty allowlist unchecking a row writes the remaining enabled items', async () => {
  const onPatchPolicy = rs.fn().mockResolvedValue(undefined);
  render(
    <TestProviders>
      <ExtractorPolicyDialog
        open
        onClose={() => {}}
        isConnected
        extractors={[ALPHA, BETA_ENABLED]}
        policy={{ mode: 'custom', enabledExtractors: [] }}
        fallbackEnabled
        onPatchPolicy={onPatchPolicy}
      />
    </TestProviders>,
  );

  // Empty custom allowlists fall back to the global set; unchecking alpha
  // writes the remaining globally enabled item instead of adding alpha.
  fireEvent.click(checkboxes()[0]);

  await waitFor(() => {
    expect(onPatchPolicy).toHaveBeenCalledWith({ enabledExtractors: ['beta'] });
  });
});

test('custom empty allowlist checking a row adds it to the effective set', async () => {
  const onPatchPolicy = rs.fn().mockResolvedValue(undefined);
  render(
    <TestProviders>
      <ExtractorPolicyDialog
        open
        onClose={() => {}}
        isConnected
        extractors={[ALPHA, BETA]}
        policy={{ mode: 'custom', enabledExtractors: [] }}
        fallbackEnabled
        onPatchPolicy={onPatchPolicy}
      />
    </TestProviders>,
  );

  fireEvent.click(checkboxes()[1]);

  await waitFor(() => {
    expect(onPatchPolicy).toHaveBeenCalledWith({ enabledExtractors: ['alpha', 'beta'] });
  });
});

test('custom empty allowlist last enabled row falls back to global', async () => {
  const onPatchPolicy = rs.fn().mockResolvedValue(undefined);
  render(
    <TestProviders>
      <ExtractorPolicyDialog
        open
        onClose={() => {}}
        isConnected
        extractors={[ALPHA]}
        policy={{ mode: 'custom', enabledExtractors: [] }}
        fallbackEnabled
        onPatchPolicy={onPatchPolicy}
      />
    </TestProviders>,
  );

  // With only alpha globally enabled, unchecking it writes an empty allowlist;
  // the server treats an empty allowlist as "inherit global", so alpha stays on.
  fireEvent.click(checkboxes()[0]);

  await waitFor(() => {
    expect(onPatchPolicy).toHaveBeenCalledWith({ enabledExtractors: [] });
  });
});

test('fullscreen toggle expands the card to 95vw/95vh and back', () => {
  renderDialog({ mode: 'inherit_global', enabledExtractors: [] });

  const toggle = screen.getByTestId(TestIds.sourcesExtractorToggleFullscreen);
  expect(toggle).toHaveAttribute('aria-pressed', 'false');

  fireEvent.click(toggle);
  expect(toggle).toHaveAttribute('aria-label', '退出全屏');
  expect(toggle).toHaveAttribute('aria-pressed', 'true');
  expect(
    screen.getByTestId(TestIds.sourcesExtractorDialog).querySelector('div.w-\\[95vw\\]'),
  ).not.toBeNull();

  fireEvent.click(toggle);
  expect(toggle).toHaveAttribute('aria-pressed', 'false');
});
