export type TimedSegment = { id: string; start: number; end: number; text: string };
export type LineSegment = { id: string; line_start: number; line_end: number; text: string; start?: undefined; end?: undefined };
export type TranscriptSegment = TimedSegment | LineSegment;
export const LINE_REFERENCE_VERSION = 'numbered-text-v1';
export function isTimedSegment(segment: TranscriptSegment): segment is TimedSegment { return typeof segment.start === 'number'; }

// Deterministic displayed lines, independent of browser width. Blank lines count;
// long paragraphs are wrapped at word boundaries so one-line exports remain useful.
export function numberTranscriptLines(raw: string): LineSegment[] {
  const displayed: string[] = [];
  for (const physicalLine of raw.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n')) {
    const words = physicalLine.trim().split(/\s+/).filter(Boolean);
    if (!words.length) { displayed.push(''); continue; }
    let line = '';
    for (const word of words) {
      if (line && line.length + word.length + 1 > 160) { displayed.push(line); line = ''; }
      line += (line ? ' ' : '') + word;
    }
    if (line) displayed.push(line);
  }
  return displayed.flatMap((text, index) => text ? [{ id: `l${index + 1}`, line_start: index + 1, line_end: index + 1, text }] : []);
}

export function parseTime(value: string): number {
  const parts = value.replace(',', '.').split(':').map(Number);
  if (parts.length < 2 || parts.length > 3 || parts.some((part) => !Number.isFinite(part) || part < 0) || parts.at(-1)! >= 60 || (parts.length === 3 && parts[1] >= 60)) throw new Error(`Invalid timestamp: ${value}`);
  return parts.reduce((total, part) => total * 60 + part, 0);
}
function clean(text: string) {
  return text.replace(/<\/?(?:v|c|b|i|u|ruby|rt|lang)(?:[\s.][^>]*)?>/gi, '').replace(/<\d{1,3}:\d{2}(?::\d{2})?[.,]\d+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').trim();
}
export function parseTranscript(raw: string): TranscriptSegment[] {
  if (!raw.trim()) throw new Error('The transcript is empty.');
  let rows: { start: number; end?: number; text: string }[] = [];
  if (/^\s*(?:\{|\[\s*\{)/.test(raw)) {
    try {
      const json = JSON.parse(raw);
      const segments = Array.isArray(json) ? json : json.segments;
      if (!Array.isArray(segments)) throw new Error('Missing segments array');
      rows = segments.map((segment) => ({ start: Number(segment.start ?? segment.time), end: segment.end == null ? undefined : Number(segment.end), text: String(segment.text ?? '') }));
    } catch { throw new Error('Transcript JSON must contain segments with start, end, and text fields.'); }
  } else {
    const lines = raw.replace(/\r/g, '').split('\n');
    const cue = /^(\d{1,3}:\d{2}(?::\d{2})?[.,]\d{1,3}|\d{1,3}:\d{2}:\d{2})\s*-->\s*(\d{1,3}:\d{2}(?::\d{2})?[.,]\d{1,3}|\d{1,3}:\d{2}:\d{2})/;
    let current: { start: number; end?: number; text: string } | undefined;
    for (const line of lines) {
      const trimmed = line.trim();
      const match = trimmed.match(cue);
      if (match) { current = { start: parseTime(match[1]), end: parseTime(match[2]), text: '' }; rows.push(current); continue; }
      const stamped = trimmed.match(/^\[?(\d{1,3}:\d{2}(?::\d{2})?(?:[.,]\d{1,3})?)\]?(?:\s+|$)(.*)$/);
      if (stamped && !trimmed.includes('-->')) { current = { start: parseTime(stamped[1]), text: stamped[2] }; rows.push(current); continue; }
      if (!trimmed) { if (current?.end != null) current = undefined; continue; }
      if (/^(WEBVTT|NOTE\b|STYLE\b|REGION\b)/.test(trimmed) || (!current && /^\d+$/.test(trimmed))) continue;
      if (current) current.text += ` ${trimmed}`;
    }
  }
  rows = rows.map((row) => ({ ...row, text: clean(row.text) })).filter((row) => row.text);
  if (!rows.length) {
    if (raw.includes('-->') || /^WEBVTT\b/.test(raw.trim())) throw new Error('This subtitle file has no valid timestamped speech. Check its cue format.');
    const numbered = numberTranscriptLines(raw);
    if (!numbered.length) throw new Error('The transcript contains no readable text.');
    return numbered;
  }
  let previous = -1;
  return rows.map((row, index) => {
    const end = row.end ?? rows[index + 1]?.start ?? row.start;
    if (!Number.isFinite(row.start) || row.start < 0 || row.start < previous || !Number.isFinite(end) || end < row.start) throw new Error('Transcript timestamps must be valid and ordered from earliest to latest.');
    previous = row.start;
    return { id: `t${index + 1}`, start: row.start, end, text: row.text };
  });
}
export function formatTime(seconds: number): string {
  const value = Math.floor(seconds);
  return [Math.floor(value / 3600), Math.floor(value / 60) % 60, value % 60].map((part) => String(part).padStart(2, '0')).join(':');
}
export function chunkTranscript(segments: TranscriptSegment[], maxCharacters = 14000): TranscriptSegment[][] {
  const chunks: TranscriptSegment[][] = []; let current: TranscriptSegment[] = []; let size = 0;
  for (const segment of segments) {
    if (segment.text.length > maxCharacters) throw new Error('A transcript segment is too long. Split it into smaller timestamped passages.');
    if (size + segment.text.length > maxCharacters && current.length) { chunks.push(current); current = []; size = 0; }
    current.push(segment); size += segment.text.length;
  }
  if (current.length) chunks.push(current);
  return chunks;
}
