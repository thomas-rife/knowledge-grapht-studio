'use client';
import { useEffect, useRef, useState } from 'react';
import type { Lecture } from '@/lib/types';
import { Icon } from '@/components/ui/icon';
export function NoteDestinationDialog({ title, lectures, onSave, onCancel }: { title: string; lectures: Lecture[]; onSave: (lectureId: string | null) => Promise<void>; onCancel: () => void }) {
  const [destination, setDestination] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const panel = useRef<HTMLElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    panel.current?.querySelector('select')?.focus();
    return () => previous?.focus();
  }, []);
  return <div className="modal-backdrop note-destination-backdrop"><section ref={panel} className="modal" role="dialog" aria-modal="true" aria-labelledby="note-destination-title" onKeyDown={(event) => {
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); if (!busy) onCancel(); }
    if (event.key === 'Tab') {
      const fields = panel.current?.querySelectorAll<HTMLElement>('button:not(:disabled), select:not(:disabled)');
      if (!fields?.length) return;
      const first = fields[0], last = fields[fields.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    }
  }}><button className="modal-close icon-button" aria-label="Cancel note save" disabled={busy} onClick={onCancel}><Icon name="close"/></button><h2 id="note-destination-title">Save note</h2><p className="note-destination-name">{title}</p><form onSubmit={async (event) => { event.preventDefault(); setBusy(true); setError(''); try { await onSave(destination === 'course' ? null : destination); } catch (failure) { setError((failure as Error).message); setBusy(false); } }}><label>Save to<select aria-label="Save note to" value={destination} onChange={(event) => setDestination(event.target.value)} required disabled={busy}><option value="" disabled>Choose a location</option><option value="course">Course materials</option>{lectures.map((lecture) => <option key={lecture.id} value={lecture.id}>{lecture.title}</option>)}</select></label>{error && <p className="inline-error" role="alert">{error}</p>}<button className="primary-button" disabled={!destination || busy}>{busy ? 'Saving…' : 'Save note'}<Icon name="check" size={16}/></button></form></section></div>;
}
