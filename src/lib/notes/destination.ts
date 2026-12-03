import type { Material } from '@/lib/types';
export function needsNoteDestination(material: Material): boolean {
  if (material.kind !== 'notes' || material.is_ai_generated || /\.pdf$/i.test(material.original_filename)) return false;
  const marker = material.generation_metadata?.desk_needs_destination;
  if (typeof marker === 'boolean') return marker;
  // Recognize untouched draft records created by the earlier workspace prototype.
  const filename = material.original_filename;
  return material.lecture_id === null && /^Untitled note(?: \d+)?\.md$/.test(filename) && material.content === `# ${filename.slice(0, -3)}\n\n`;
}
