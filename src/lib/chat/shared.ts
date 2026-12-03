import type { Material } from '@/lib/types';
import { isExternalMaterial } from '@/lib/courses/shared';
export function isChatSource(material: Material) {
  return !isExternalMaterial(material) && !['video', 'audio'].includes(material.kind) && (!!material.content?.trim() || /\.(pdf|txt|md|vtt|srt|json)$/i.test(material.original_filename));
}
export function defaultChatSources(materials: Material[]): string[] {
  const readable = materials.filter(isChatSource);
  const notes = readable.filter((material) => material.kind === 'notes');
  const preferred = notes.length ? notes : readable.filter((material) => material.kind === 'transcript');
  return (preferred.length ? preferred : readable).slice(-8).map((material) => material.id);
}
export const uuid = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
