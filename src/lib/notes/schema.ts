import { formatTime, isTimedSegment, type TranscriptSegment } from './transcript';
import { slideReferenceLink } from './slide-references';
export type SlidePage = { id: string; material_id: string; title: string; page: number; text: string; annotated: boolean };
export type NoteClaim = { text: string; transcript_ids: string[]; page_ids: string[] };
export type NoteSection = { heading: string; claims: NoteClaim[] };
export function notesSchema(segments: TranscriptSegment[], pages: SlidePage[]) {
  return { type: 'object', additionalProperties: false, required: ['sections'], properties: { sections: { type: 'array', minItems: 1, maxItems: 10, items: { type: 'object', additionalProperties: false, required: ['heading', 'claims'], properties: {
    heading: { type: 'string' }, claims: { type: 'array', minItems: 1, maxItems: 10, items: { type: 'object', additionalProperties: false, required: ['text', 'transcript_ids', 'page_ids'], properties: {
      text: { type: 'string' }, transcript_ids: { type: 'array', minItems: 1, maxItems: 8, uniqueItems: true, items: { type: 'string', enum: segments.map((segment) => segment.id) } }, page_ids: { type: 'array', maxItems: 6, uniqueItems: true, items: { type: 'string', enum: pages.map((page) => page.id) } },
    } } },
  } } } } };
}
export function validateSections(value: unknown, segments: TranscriptSegment[], pages: SlidePage[]): NoteSection[] {
  const data = value as { sections?: NoteSection[] };
  if (!data || !Array.isArray(data.sections) || !data.sections.length || data.sections.length > 10) throw new Error('The model must return between 1 and 10 note sections.');
  const transcriptIds = new Set(segments.map((segment) => segment.id));
  const pageIds = new Set(pages.map((page) => page.id));
  for (const section of data.sections) {
    if (typeof section.heading !== 'string' || !section.heading.trim() || section.heading.length > 180 || !Array.isArray(section.claims) || !section.claims.length || section.claims.length > 10) throw new Error('A section has an invalid heading or claims.');
    for (const claim of section.claims) {
      if (typeof claim.text !== 'string' || !claim.text.trim() || claim.text.length > 4000) throw new Error('A note claim is empty or too long.');
      if (!Array.isArray(claim.transcript_ids) || !claim.transcript_ids.length || claim.transcript_ids.length > 8 || claim.transcript_ids.some((id) => !transcriptIds.has(id))) throw new Error('Every claim must cite valid transcript IDs from this passage.');
      if (!Array.isArray(claim.page_ids) || claim.page_ids.length > 6 || claim.page_ids.some((id) => !pageIds.has(id))) throw new Error('A claim cites a slide page that was not supplied.');
    }
  }
  return data.sections;
}
function oneLine(text: string) { return text.replace(/[\r\n]+/g, ' ').trim(); }
export function renderNotes(title: string, model: string, createdAt: string, sections: NoteSection[], segments: TranscriptSegment[], pages: SlidePage[], transcriptTitle = 'Lecture transcript') {
  const lines = [`# ${oneLine(title)}`, '', `> AI generated · ${model} · ${createdAt}`, '> Review these notes against the linked source passages.', ''];
  if (segments.length && !isTimedSegment(segments[0])) lines.push('> Transcript references use the numbered text in Studio; no recording timestamps were available.', '');
  for (const section of sections) {
    lines.push(`## ${oneLine(section.heading)}`, '');
    for (const claim of section.claims) {
      const cited = segments.filter((segment) => claim.transcript_ids.includes(segment.id));
      if (!cited.length) throw new Error('A claim has no valid transcript reference.');
      let reference: string;
      if (cited.every(isTimedSegment)) {
        const start = Math.min(...cited.map((segment) => segment.start));
        const end = Math.max(...cited.map((segment) => segment.end));
        reference = `[${formatTime(start)}–${formatTime(end)}](#t=${start})`;
      } else {
        const numbered = cited.filter((segment) => !isTimedSegment(segment));
        const start = Math.min(...numbered.map((segment) => segment.line_start));
        const end = Math.max(...numbered.map((segment) => segment.line_end));
        reference = `[${start === end ? `Line ${start}` : `Lines ${start}–${end}`}](#lines=${start}-${end})`;
      }
      const slideRefs = pages.filter((page) => claim.page_ids.includes(page.id)).map(slideReferenceLink).join('; ');
      lines.push(`- ${oneLine(claim.text)} ${reference}${slideRefs ? ` · ${slideRefs}` : ''}`);
    }
    lines.push('');
  }
  lines.push('## Sources', '');
  lines.push(`- Transcript: ${oneLine(transcriptTitle)}`);
  for (const source of new Map(pages.map((page) => [page.material_id, page])).values()) lines.push(`- ${oneLine(source.title)}${source.annotated ? ' (personal annotations; not necessarily statements by the lecturer)' : ''}`);
  return lines.join('\n') + '\n';
}
