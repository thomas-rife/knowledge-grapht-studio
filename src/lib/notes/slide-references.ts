export type SlideReference = { material_id: string; title: string; page: number };
const materialId = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export function slideReferences(value: unknown): SlideReference[] {
  if (!Array.isArray(value)) return [];
  return value.filter((page): page is SlideReference => !!page && typeof page.material_id === 'string' && materialId.test(page.material_id) && typeof page.title === 'string' && Number.isSafeInteger(page.page) && page.page > 0);
}

function label(page: SlideReference) { return `${page.title.replace(/[\r\n]+/g, ' ').trim()} p. ${page.page}`; }
export function slideReferenceLink(page: SlideReference) {
  const text = label(page).replace(/[\\[\]]/g, '\\$&');
  return `[${text}](#slide=${page.material_id}&page=${page.page})`;
}

// Older generated files contain plain labels. Resolve only unique labels using
// their saved provenance, without changing the original file or choosing between
// two different decks that happen to have the same title.
export function linkLegacySlideReferences(line: string, pages: SlideReference[]) {
  if (line.includes('](#slide=')) return line;
  const byLabel = new Map<string, SlideReference | null>();
  for (const page of pages) {
    const text = label(page);
    if (byLabel.has(text) && byLabel.get(text)?.material_id !== page.material_id) byLabel.set(text, null);
    else if (!byLabel.has(text)) byLabel.set(text, page);
  }
  for (const [text, page] of byLabel) {
    if (!page) continue;
    const escaped = text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    line = line.replace(new RegExp(`(^| · |; )${escaped}(?=; |$)`, 'g'), (_match, prefix: string) => prefix + slideReferenceLink(page));
  }
  return line;
}
