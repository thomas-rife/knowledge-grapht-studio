"use client";
import { useEffect, useId, useRef, useState } from 'react';
import type { Material, PdfFocus, Segment, TranscriptFocus } from '@/lib/types';
import { MaterialPanel } from '@/components/materials/material-panel';
import { WorkspacePDF } from '@/components/workspace/workspace-pdf';
import { Icon } from '@/components/ui/icon';
import { isExternalMaterial } from '@/lib/courses/shared';

function useDialog(onClose: () => void, busy = false) {
  const panel = useRef<HTMLElement>(null);
  const close = useRef(onClose); close.current = onClose;
  const blocked = useRef(busy); blocked.current = busy;
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    panel.current?.focus();
    const keydown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); event.stopImmediatePropagation(); if (!blocked.current) close.current(); }
      if (event.key !== 'Tab') return;
      const fields = [...(panel.current?.querySelectorAll<HTMLElement>('button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), video[controls], audio[controls]') || [])].filter((field) => field.getClientRects().length);
      if (!fields.length) { event.preventDefault(); return; }
      if (event.shiftKey && (document.activeElement === fields[0] || document.activeElement === panel.current)) { event.preventDefault(); fields.at(-1)?.focus(); }
      else if (!event.shiftKey && document.activeElement === fields.at(-1)) { event.preventDefault(); fields[0].focus(); }
    };
    document.addEventListener('keydown', keydown, true);
    return () => { document.body.style.overflow = overflow; document.removeEventListener('keydown', keydown, true); if (previous?.isConnected) previous.focus(); };
  }, []);
  return panel;
}

export function MaterialPreview({ material, materials, onClose, onOpenWorkspace, onRemove }: { material: Material; materials: Material[]; onClose: () => void; onOpenWorkspace?: (material: Material) => void; onRemove?: (material: Material) => void }) {
  const panel = useDialog(onClose);
  const [currentId, setCurrentId] = useState(material.id);
  const [pdfFocus, setPdfFocus] = useState<PdfFocus | null>(null);
  const [transcriptFocus, setTranscriptFocus] = useState<TranscriptFocus | null>(null);
  const [seek, setSeek] = useState<{ time: number; lectureId: string; tick: number } | null>(null);
  const [error, setError] = useState('');
  const current = materials.find((item) => item.id === currentId) || material;
  const find = (id: string) => materials.find((item) => item.id === id && item.course_id === material.course_id);
  function openSlide(id: string, page: number) {
    if (!find(id) || !Number.isSafeInteger(page) || page < 1) { setError('This source slide is no longer available.'); return; }
    setCurrentId(id); setPdfFocus({ materialId: id, page, nonce: Date.now() }); setError('');
  }
  function openTranscript(id: string, start: number, end: number, segments?: Segment[]) {
    if (!find(id)) { setError('This source transcript is no longer available.'); return; }
    setCurrentId(id); setTranscriptFocus({ materialId: id, start, end, segments, nonce: Date.now() }); setError('');
  }
  return <div className="modal-backdrop material-preview-backdrop"><section className="material-preview" ref={panel} role="dialog" aria-modal="true" aria-labelledby="material-preview-title" tabIndex={-1}>
    <header className="material-preview-header">
      <div><span>Quick preview</span><h2 id="material-preview-title">{current.title}</h2></div>
      {onOpenWorkspace && <button className="secondary-button" onClick={() => onOpenWorkspace(current)}>Open in Workspace <Icon name="external" size={14}/></button>}
      <button className="icon-button" aria-label="Close preview" onClick={onClose}><Icon name="close" size={19}/></button>
    </header>
    {error && <p className="inline-error" role="alert">{error}</p>}
    <div className="material-preview-content">
      {!isExternalMaterial(current) && /\.pdf$/i.test(current.original_filename) ? <WorkspacePDF key={current.id} material={current} focus={pdfFocus}/> : <MaterialPanel key={current.id} material={current} embedded readOnly onClose={onClose} onSave={async () => {}} onMove={() => {}} onDrop={() => {}} onOpenSlide={openSlide} onOpenTranscript={openTranscript} pdfFocus={pdfFocus} transcriptFocus={transcriptFocus} seek={seek} onSeek={(time, lectureId) => {
        const recording = materials.find((item) => item.course_id === material.course_id && item.lecture_id === lectureId && item.kind === 'video') || materials.find((item) => item.course_id === material.course_id && item.lecture_id === lectureId && item.kind === 'audio');
        if (!recording) { setError('No recording is available for this lesson.'); return; }
        setCurrentId(recording.id); setSeek({ time, lectureId, tick: Date.now() }); setError('');
      }}/>} 
    </div>
    {onRemove && !current.source && <footer className="material-preview-footer"><button className="material-remove" onClick={() => onRemove(current)}><Icon name="trash" size={15}/> Remove uploaded material</button></footer>}
  </section></div>;
}

export function ConfirmRemovalDialog({ title, itemTitle, description, confirmLabel, pendingLabel, onRemove, onClose }: {
  title: string;
  itemTitle: string;
  description: string;
  confirmLabel: string;
  pendingLabel: string;
  onRemove: () => Promise<void>;
  onClose: () => void;
}) {
  const id = useId();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const panel = useDialog(onClose, busy);

  async function confirm() {
    setBusy(true);
    setError('');
    try {
      await onRemove();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : `${confirmLabel} failed. Try again.`);
      setBusy(false);
    }
  }

  return <div className="modal-backdrop material-preview-backdrop">
    <section className="modal remove-material-dialog" ref={panel} role="alertdialog" aria-modal="true"
      aria-labelledby={`${id}-title`} aria-describedby={`${id}-description`} tabIndex={-1}>
      <h2 id={`${id}-title`}>{title}</h2>
      <strong>{itemTitle}</strong>
      <p id={`${id}-description`}>{description}</p>
      {error && <p className="inline-error" role="alert">{error}</p>}
      <div className="remove-material-actions">
        <button type="button" className="secondary-button" disabled={busy} onClick={onClose}>Cancel</button>
        <button type="button" className="primary-button danger-button" disabled={busy} onClick={confirm}>
          {busy ? pendingLabel : confirmLabel}
        </button>
      </div>
    </section>
  </div>;
}

export function RemoveMaterialDialog({ material, onRemove, onClose }: { material: Material; onRemove: () => Promise<void>; onClose: () => void }) {
  return <ConfirmRemovalDialog
    title="Remove this material?"
    itemTitle={material.title}
    description="This removes the material and its uploaded file from your account. This can’t be undone."
    confirmLabel="Remove material"
    pendingLabel="Removing…"
    onRemove={onRemove}
    onClose={onClose}
  />;
}
