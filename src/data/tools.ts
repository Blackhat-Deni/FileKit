import { IMAGE_TOOLS } from './image-tools';
import { VIDEO_TOOLS } from './video-tools';
import type { ToolDefinition, ToolSlug } from './types';

export type { ToolCategory, ToolControlsConfig, ToolDefinition, ToolFaq, ToolSlug } from './types';

export const TOOLS: ToolDefinition[] = [...IMAGE_TOOLS, ...VIDEO_TOOLS];

export { IMAGE_TOOLS, VIDEO_TOOLS };

const TOOLS_BY_SLUG = new Map<ToolSlug, ToolDefinition>(TOOLS.map((tool) => [tool.slug, tool]));

export function getToolBySlug(slug: string): ToolDefinition | undefined {
  return TOOLS_BY_SLUG.get(slug as ToolSlug);
}

export function getRelatedTools(tool: ToolDefinition): ToolDefinition[] {
  return tool.related
    .map((slug) => TOOLS_BY_SLUG.get(slug))
    .filter((item): item is ToolDefinition => Boolean(item));
}
