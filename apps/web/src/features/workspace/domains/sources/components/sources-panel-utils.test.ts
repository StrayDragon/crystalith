// covers: r408（workspace-ui-panels）——splitUploadFiles：PDF/CSV 支持 / zip 预检拒绝 / 类型分派。
import { expect, test } from '@rstest/core';

import { formatSnapshotTimestamp } from './source-connector-utils';
import { resolveSourceTypeIconKind, splitUploadFiles } from './sources-panel-utils';

test('splitUploadFiles separates supported and unsupported files', () => {
  const supportedFile = new File(['content'], 'notes.pdf', { type: 'application/pdf' });
  const csvFile = new File(['a,b'], 'data.csv', { type: 'text/csv' });
  const unsupportedFile = new File(['content'], 'archive.zip', { type: 'application/zip' });

  const { supported, unsupported } = splitUploadFiles([supportedFile, csvFile, unsupportedFile]);

  expect(supported).toEqual([supportedFile, csvFile]);
  expect(unsupported).toEqual([unsupportedFile]);
});

test('formatSnapshotTimestamp accepts Eden Date coercion and strings', () => {
  expect(formatSnapshotTimestamp('2024-01-01T00:00:00.000Z')).toBe('2024-01-01T00:00:00.000Z');
  expect(formatSnapshotTimestamp(new Date('2024-01-01T00:00:00.000Z'))).toBe(
    '2024-01-01T00:00:00.000Z',
  );
  expect(formatSnapshotTimestamp(null)).toBe('');
});

test('resolveSourceTypeIconKind maps display types, mime types, and extensions', () => {
  expect(resolveSourceTypeIconKind({ type: 'Markdown', title: 'notes.md' })).toBe('markdown');
  expect(resolveSourceTypeIconKind({ type: 'TXT', title: 'a.txt' })).toBe('text');
  expect(resolveSourceTypeIconKind({ type: 'application/pdf', title: 'a.pdf' })).toBe('pdf');
  expect(resolveSourceTypeIconKind({ type: 'image/png', title: 'shot.png' })).toBe('image');
  expect(resolveSourceTypeIconKind({ type: 'audio/mpeg', title: 'talk.mp3' })).toBe('audio');
  expect(resolveSourceTypeIconKind({ type: 'video/mp4', title: 'clip.mp4' })).toBe('video');
  expect(resolveSourceTypeIconKind({ type: '未知', title: 'slides.md' })).toBe('markdown');
  expect(resolveSourceTypeIconKind({ type: '未知', title: 'archive.bin' })).toBe('file');
});
