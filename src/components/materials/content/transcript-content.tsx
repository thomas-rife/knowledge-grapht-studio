'use client';
import { useEffect, useMemo, useRef } from 'react';
import type { Material, Segment, TranscriptFocus } from '@/lib/types';
import { isTimedSegment, parseTranscript } from '@/lib/notes/transcript';
function timestamp(seconds: number) { return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, Math.floor(seconds % 60)].map((value) => String(value).padStart(2, '0')).join(':'); }
export function TranscriptContent({ material, focus, onSeek }: { material: Material; focus?: TranscriptFocus | null; onSeek: (time: number) => void }) {
  const root = useRef<HTMLDivElement>(null);
  const snapshot = focus?.materialId === material.id ? focus.segments : undefined;
  const segments = useMemo<Segment[]>(() => {
    if (snapshot?.length) return snapshot;
    if (material.segments?.length) return material.segments;
    if (!material.content) return [];
    try { return parseTranscript(material.content).map((segment) => isTimedSegment(segment) ? { time: segment.start, end: segment.end, text: segment.text } : { line_start: segment.line_start, line_end: segment.line_end, text: segment.text }); }
    catch { return []; }
  }, [snapshot, material.segments, material.content]);
  useEffect(() => {
    if (focus?.materialId !== material.id) return;
    root.current?.querySelector<HTMLElement>(`[data-transcript-line="${focus.start}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [focus, material.id, segments]);
  return <div className="transcript-viewer" ref={root}>{segments.length ? <>{segments[0].line_start != null && <p className="transcript-mode">Numbered transcript</p>}{segments.map((segment, index) => {
    const highlighted = focus?.materialId === material.id && segment.line_start != null && segment.line_start <= focus.end && (segment.line_end ?? segment.line_start) >= focus.start;
    return <div className={`transcript-line ${highlighted ? 'is-highlighted' : ''}`} key={index} data-transcript-line={segment.line_start}>{typeof segment.time === 'number' ? <button onClick={() => onSeek(segment.time!)}>{timestamp(segment.time)}</button> : <span className="transcript-line-number">L{segment.line_start}</span>}<p>{segment.text}</p></div>;
  })}</> : <p className="plain-content">{material.content || 'No transcript text available.'}</p>}</div>;
}
