import {
  AccountTree as MindmapIcon,
  Assignment as BriefingIcon,
  DataObject as StructuredIcon,
  FormatListBulleted as BulletsIcon,
  MenuBook as GuideIcon,
  Quiz as QuizIcon,
  Style as FAQIcon,
  Subject as ParagraphIcon,
  Timeline as TimelineIcon,
  Slideshow as SlidesIcon,
} from '@mui/icons-material';

import { getOutputTitle } from '../../shared/outputPayload';
import { readResearchLabOrigin } from '../../shared/researchLabOrigin';
import type { OutputItem, OutputTypeId } from '../../shared/types';
import { formatRelativeTime } from '../../shared/utils';

export type StudioTone = 'slate' | 'blue' | 'green' | 'rose' | 'amber' | 'teal' | 'indigo';

export const DEFAULT_TYPE_LABELS = {
  FAQ: '闪卡',
  GUIDE: '指南',
  TIMELINE: '时间轴',
  MINDMAP: '思维导图',
  QUIZ: '测验',
  BRIEFING: '报告',
  SLIDES: '演示',
  PARAGRAPH: '段落',
  BULLETS: '要点',
  STRUCTURED: '结构化',
} as const satisfies Record<OutputTypeId, string>;

export const TONE_COLORS = {
  slate: { bg: '#f4f6fb', border: '#e2e8f0', text: '#475569', icon: '#e7ebf2' },
  blue: { bg: '#eef4ff', border: '#c9d8ff', text: '#2f5fd0', icon: '#dbe7ff' },
  green: { bg: '#edf7f1', border: '#bfe6cf', text: '#2f8f5b', icon: '#d6f1e2' },
  rose: { bg: '#ffeef1', border: '#f7c5cf', text: '#b4234b', icon: '#ffd7de' },
  amber: { bg: '#fff4e6', border: '#fbd9a2', text: '#b45309', icon: '#ffe3c5' },
  teal: { bg: '#e7f7f6', border: '#b5e1de', text: '#0f766e', icon: '#ccefed' },
  indigo: { bg: '#eef0ff', border: '#cfd4ff', text: '#4f46e5', icon: '#dde2ff' },
} as const satisfies Record<StudioTone, { bg: string; border: string; text: string; icon: string }>;

export function resolveOutputTitle(output: OutputItem): string {
  return getOutputTitle(output);
}

export function resolveNoteMeta(output: OutputItem): string {
  const relative =
    formatRelativeTime(output.createdAtRaw ?? output.updatedAtRaw) ||
    output.createdAt ||
    output.updatedAt ||
    '刚刚';
  const origin = readResearchLabOrigin(output, output.researchLab);
  if (origin) {
    return `深度研究 Run #${origin.runId} · ${relative}`;
  }
  const sourceCount = output.sourceIds?.length ?? 0;
  if (sourceCount > 0) {
    return `基于 ${sourceCount} 个来源 · ${relative}`;
  }
  const chunkCount = output.chunkIds?.length ?? 0;
  if (chunkCount > 0) {
    return `基于 ${chunkCount} 个片段 · ${relative}`;
  }
  return `未选择来源 · ${relative}`;
}

export function resolveTone(type: OutputTypeId): StudioTone {
  switch (type) {
    case 'MINDMAP':
      return 'indigo';
    case 'BRIEFING':
      return 'amber';
    case 'FAQ':
      return 'blue';
    case 'QUIZ':
      return 'teal';
    case 'GUIDE':
      return 'green';
    case 'TIMELINE':
      return 'rose';
    case 'SLIDES':
    case 'PARAGRAPH':
    case 'BULLETS':
    case 'STRUCTURED':
      return 'slate';
  }
}

export function resolveTypeLabel(type: OutputTypeId, labels: Map<OutputTypeId, string>) {
  return labels.get(type) ?? DEFAULT_TYPE_LABELS[type];
}

export function getToolIcon(type: OutputTypeId) {
  const props = { style: { fontSize: 18 } };
  switch (type) {
    case 'MINDMAP':
      return <MindmapIcon {...props} />;
    case 'BRIEFING':
      return <BriefingIcon {...props} />;
    case 'FAQ':
      return <FAQIcon {...props} />;
    case 'QUIZ':
      return <QuizIcon {...props} />;
    case 'GUIDE':
      return <GuideIcon {...props} />;
    case 'TIMELINE':
      return <TimelineIcon {...props} />;
    case 'SLIDES':
      return <SlidesIcon {...props} />;
    case 'PARAGRAPH':
      return <ParagraphIcon {...props} />;
    case 'BULLETS':
      return <BulletsIcon {...props} />;
    case 'STRUCTURED':
      return <StructuredIcon {...props} />;
  }
}
