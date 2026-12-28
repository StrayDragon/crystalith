import {
  Article,
  AudioFile,
  Description,
  Image,
  PictureAsPdf,
  VideoFile,
} from '@mui/icons-material';

import {
  SOURCE_UPLOAD_SUPPORTED_EXTENSIONS,
  SOURCE_UPLOAD_SUPPORTED_MIME_TYPES,
} from '../../../shared/uploadTypes';

export function splitUploadFiles(files: File[]) {
  const supported: File[] = [];
  const unsupported: File[] = [];

  files.forEach((file) => {
    const extension = file.name.split('.').pop()?.toLowerCase() ?? '';
    const type = (file.type || '').toLowerCase();
    const isSupported =
      SOURCE_UPLOAD_SUPPORTED_EXTENSIONS.has(extension) ||
      SOURCE_UPLOAD_SUPPORTED_MIME_TYPES.has(type);

    if (isSupported) {
      supported.push(file);
    } else {
      unsupported.push(file);
    }
  });

  return { supported, unsupported };
}

export type SourceTypeIconKind = 'markdown' | 'text' | 'pdf' | 'image' | 'audio' | 'video' | 'file';

const SOURCE_IMAGE_EXTENSIONS = new Set([
  'png',
  'jpg',
  'jpeg',
  'gif',
  'webp',
  'svg',
  'bmp',
  'avif',
]);
const SOURCE_AUDIO_EXTENSIONS = new Set(['mp3', 'wav', 'ogg', 'flac', 'm4a']);
const SOURCE_VIDEO_EXTENSIONS = new Set(['mp4', 'mov', 'webm', 'mkv', 'avi']);
const SOURCE_TEXT_EXTENSIONS = new Set(['txt', 'json', 'csv']);

function kindFromMimeType(mimeType: string): SourceTypeIconKind | null {
  const mime = mimeType.toLowerCase();
  if (mime.includes('pdf')) return 'pdf';
  if (mime.startsWith('image/')) return 'image';
  if (mime.startsWith('audio/')) return 'audio';
  if (mime.startsWith('video/')) return 'video';
  if (mime.startsWith('text/') || mime === 'application/json') return 'text';
  return null;
}

function kindFromExtension(extension: string): SourceTypeIconKind | null {
  if (extension === 'md' || extension === 'markdown') return 'markdown';
  if (extension === 'pdf') return 'pdf';
  if (SOURCE_IMAGE_EXTENSIONS.has(extension)) return 'image';
  if (SOURCE_AUDIO_EXTENSIONS.has(extension)) return 'audio';
  if (SOURCE_VIDEO_EXTENSIONS.has(extension)) return 'video';
  if (SOURCE_TEXT_EXTENSIONS.has(extension)) return 'text';
  return null;
}

/** Map a web SourceItem (display type + filename title) to an icon kind. */
export function resolveSourceTypeIconKind(source: {
  type: string;
  title: string;
}): SourceTypeIconKind {
  if (source.type === 'Markdown') return 'markdown';
  if (source.type === 'TXT') return 'text';
  const extension = source.title.split('.').pop()?.toLowerCase() ?? '';
  return kindFromMimeType(source.type) ?? kindFromExtension(extension) ?? 'file';
}

export const SOURCE_TYPE_ICONS: Record<SourceTypeIconKind, typeof Description> = {
  markdown: Article,
  text: Description,
  pdf: PictureAsPdf,
  image: Image,
  audio: AudioFile,
  video: VideoFile,
  file: Description,
};
