"use client";

import { useEffect, useRef, useState } from 'react';
import { MarkdownPreview } from '@/components/materials/content/markdown-preview';
import type { Material } from '@/lib/types';
import { needsNoteDestination } from '@/lib/notes/destination';
import { Icon } from '@/components/ui/icon';

export function MarkdownNote({ material, onSave }: { material: Material; onSave: (content: string, title: string) => Promise<void> }) {
  const [draft, setDraft] = useState({ title: material.title, content: material.content });
  const [saved, setSaved] = useState(draft);
  const [mode, setMode] = useState<'edit' | 'preview'>('edit');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [ready, setReady] = useState(false);
  const editor = useRef<HTMLTextAreaElement>(null);
  const draftKey = `lecturn:note-draft:${material.owner_id}:${material.id}`;
  const needsDestination = needsNoteDestination(material);
  const dirty = draft.title !== saved.title || draft.content !== saved.content;

  useEffect(() => {
    try {
      const local = JSON.parse(localStorage.getItem(draftKey) || 'null');
      if (local && typeof local.title === 'string' && typeof local.content === 'string') setDraft(local);
    } catch { /* A corrupt draft must not prevent opening the saved note. */ }
    setReady(true);
  }, [draftKey]);
  useEffect(() => {
    if (!ready) return;
    try {
      if (dirty) localStorage.setItem(draftKey, JSON.stringify(draft));
      else localStorage.removeItem(draftKey);
    } catch { setError('This browser cannot keep a recovery draft. Save your changes before leaving.'); }
  }, [draft, dirty, draftKey, ready]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  async function save() {
    if (saving || (!dirty && !needsDestination)) return;
    if (!draft.title.trim()) { setError('Give your note a title before saving.'); return; }
    const snapshot = { ...draft, title: draft.title.trim() };
    setSaving(true); setError('');
    try { await onSave(snapshot.content, snapshot.title); setSaved(snapshot); setDraft((current) => current === draft ? snapshot : current); }
    catch (e) { if (!(e instanceof Error && e.name === 'NoteSaveCanceled')) setError(e instanceof Error ? e.message : 'Unable to save. Your draft is still here.'); }
    finally { setSaving(false); }
  }
  function insert(before: string, after = '') {
    const field = editor.current;
    if (!field || mode === 'preview') return;
    const start = field.selectionStart, end = field.selectionEnd;
    const selection = draft.content.slice(start, end);
    setDraft({ ...draft, content: draft.content.slice(0, start) + before + selection + after + draft.content.slice(end) });
    requestAnimationFrame(() => { field.focus(); field.setSelectionRange(start + before.length, end + before.length); });
  }
  function download() {
    const url = URL.createObjectURL(new Blob([draft.content], { type: 'text/markdown;charset=utf-8' }));
    const link = document.createElement('a'); link.href = url; link.download = `${draft.title.trim().replace(/[^a-zA-Z0-9 _-]/g, '') || 'Note'}.md`; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return <div className="markdown-note" onKeyDown={(event) => { if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') { event.preventDefault(); void save(); } }}>
    <div className="markdown-controls">
      <div className="markdown-modes" role="group" aria-label="Note view">{(['edit', 'preview'] as const).map((view) => <button key={view} aria-pressed={view === mode} onClick={() => setMode(view)}>{view === 'edit' ? 'Write' : 'Preview'}</button>)}</div>
      <span className="note-save-status" role="status">{saving ? 'Saving…' : dirty ? 'Unsaved changes' : needsDestination ? 'New note' : 'Saved to library'}</span>
      <button className="icon-button" title="Download Markdown" aria-label={`Download ${material.title} as Markdown`} onClick={download}><Icon name="download" size={15}/></button>
      <button className="small-button note-save" disabled={saving || (!dirty && !needsDestination)} onClick={() => void save()}>Save</button>
    </div>
    <label className="note-title"><span className="sr-only">Note title</span><input aria-label="Note title" value={draft.title} onChange={(event) => setDraft({ ...draft, title: event.target.value })} maxLength={150} placeholder="Untitled note"/></label>
    {mode !== 'preview' && <div className="markdown-formatting" role="group" aria-label="Markdown formatting"><button title="Heading" onClick={() => insert('## ')}>H₂</button><button title="Bold" onClick={() => insert('**', '**')}><b>B</b></button><button title="Italic" onClick={() => insert('*', '*')}><i>I</i></button><span/><button title="Bullet list" onClick={() => insert('- ')}>• List</button><button title="Checklist" onClick={() => insert('- [ ] ')}>☑ Task</button><button title="Inline code" onClick={() => insert('`', '`')}>〈/〉</button><small>Markdown</small></div>}
    {error && <p className="note-error" role="alert">{error}</p>}
    <div className={`markdown-body ${mode}`}>
      {mode !== 'preview' && <textarea ref={editor} aria-label={`Edit ${material.title}`} value={draft.content} onChange={(event) => setDraft({ ...draft, content: event.target.value })} placeholder={'Start thinking here…\n\n# Heading\n- An idea\n- [ ] Something to revisit'} spellCheck onKeyDown={(event) => { if (event.key === 'Tab') { event.preventDefault(); insert('  '); } }}/ >}
      {mode !== 'edit' && <article className="markdown-preview">{draft.content ? <MarkdownPreview content={draft.content}/> : <p className="muted">Your note preview will appear here.</p>}</article>}
    </div>
    <div className="markdown-footer"><span>{draft.content.trim() ? draft.content.trim().split(/\s+/).length : 0} words</span><span>⌘ / Ctrl S to save</span></div>
  </div>;
}
