'use client';
import { useState } from 'react';
import type { Lecture, Material } from '@/lib/types';
import { noteInputs } from '@/lib/notes/eligibility';
import { AIPrivacy } from '@/components/ai/ai-privacy';
import type { TaskAIConnection } from '@/lib/ai/shared';
import { Icon } from '@/components/ui/icon';
export function GenerateNotesDialog({ preference, lecture, materials, onStart, onClose }: { preference: TaskAIConnection; lecture: Lecture; materials: Material[]; onStart: (transcriptId: string, slideIds: string[]) => Promise<void>; onClose: () => void }) {
  const { transcripts, slides } = noteInputs(materials);
  const [transcriptId, setTranscriptId] = useState(transcripts.at(-1)?.id || '');
  const [slideIds, setSlideIds] = useState(slides.slice(0, 5).map((file) => file.id));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return <div className="modal-backdrop"><section className="modal" role="dialog" aria-modal="true" aria-labelledby="generate-title"><button className="modal-close icon-button" disabled={busy} onClick={onClose} aria-label="Close generation dialog"><Icon name="close"/></button><h2 id="generate-title">Generate notes</h2><AIPrivacy preference={preference}/><form onSubmit={async (event) => { event.preventDefault(); setBusy(true); setError(''); try { await onStart(transcriptId, slideIds); } catch (failure) { setError((failure as Error).message); setBusy(false); } }}><label>Transcript<select value={transcriptId} onChange={(event) => setTranscriptId(event.target.value)} required>{transcripts.map((file) => <option key={file.id} value={file.id}>{file.title}</option>)}</select></label><fieldset className="source-picker"><legend>Slides and annotations (up to 5)</legend>{slides.map((file) => <label key={file.id}><input type="checkbox" checked={slideIds.includes(file.id)} onChange={(event) => setSlideIds(event.target.checked ? [...slideIds, file.id] : slideIds.filter((id) => id !== file.id))}/><span>{file.title}</span></label>)}</fieldset><p className="generation-hint">Creates a new note with source citations.</p>{error && <p className="inline-error" role="alert">{error}</p>}<button className="primary-button" disabled={busy || !transcriptId || !slideIds.length || slideIds.length > 5}>{busy ? 'Starting…' : 'Generate notes'}<Icon name="sparkle" size={16}/></button></form></section></div>;
}
