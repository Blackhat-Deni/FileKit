export type ToolCategory = 'image' | 'video';

export type ToolSlug =
  | 'jpg-to-webp'
  | 'webp-to-jpg'
  | 'heic-to-jpg'
  | 'png-to-webp'
  | 'webp-to-png'
  | 'png-to-ico'
  | 'image-compressor'
  | 'svg-to-png'
  | 'avif-to-jpg'
  | 'jpg-to-avif'
  | 'mov-to-mp4'
  | 'video-compressor'
  | 'video-to-gif'
  | 'mp4-to-webm'
  | 'mp4-to-mp3';

export interface ToolControlsConfig {
  quality?: { default: number; min: number; max: number; step: number };
  maxDimension?: boolean;
  outputFormat?: {
    label: string;
    choices: { value: string; label: string }[];
    default: string;
  };
  scale?: { choices: number[]; default: number };
  icoSizes?: { choices: number[]; defaults: number[] };
  webmCodec?: boolean;
  gifOptions?: boolean;
  videoResize720?: boolean;
}

export interface ToolFaq {
  question: string;
  answer: string;
}

export interface ToolDefinition {
  slug: ToolSlug;
  category: ToolCategory;
  from: string;
  to: string;
  name: string;
  title: string;
  h1: string;
  description: string;
  accept: string;
  acceptLabel: string;
  multiple: boolean;
  maxFileSizeMb: number;
  browserNote?: string;
  controls: ToolControlsConfig;
  steps: string[];
  explainerHeading: string;
  explainerParagraphs: string[];
  faq: ToolFaq[];
  related: ToolSlug[];
}
