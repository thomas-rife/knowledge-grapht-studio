'use client';
import { useEffect, useRef, useState } from 'react';
import type { User } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';
import { Icon } from '@/components/ui/icon';
import { StudioLogo } from '@/components/ui/studio-logo';
import { preferredStudyAssistant, studyAssistants, type StudyAssistant, type StudyTarget } from '@/components/study/study-button';

export function StudyAssistantSetup({ user, target, onDone, onClose }: { user: User; target?: StudyTarget | null; onDone: (user: User) => void; onClose: () => void }) {
  const saved = user.user_metadata?.studio_study_assistant;
  const [assistant, setAssistant] = useState<StudyAssistant>(preferredStudyAssistant(saved?.assistant));
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const panel = useRef<HTMLElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    panel.current?.focus();
    return () => previous?.focus();
  }, []);
  return <div className="ai-setup-backdrop"><section className="ai-setup ai-study-setup" role="dialog" aria-modal="true" aria-labelledby="study-assistant-title" ref={panel} tabIndex={-1} onKeyDown={(event) => {
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); if (!busy) onClose(); }
    if (event.key !== 'Tab') return;
    const fields = panel.current?.querySelectorAll<HTMLElement>('button:not(:disabled),select:not(:disabled)');
    if (!fields?.length) return;
    const first = fields[0], last = fields[fields.length - 1];
    if (event.shiftKey && (document.activeElement === first || document.activeElement === panel.current)) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  }}>
    <div className="ai-setup-top"><span className="ai-setup-brand"><StudioLogo size={26}/>Knowledge Grapht <b>Studio</b></span><button className="icon-button" disabled={busy} aria-label="Close study assistant setup" onClick={onClose}><Icon name="close" size={19}/></button></div>
    <div className="ai-setup-content"><span className="ai-setup-eyebrow">PREVIEW · COMING LATER</span><h1 id="study-assistant-title">{target ? `Study with ${studyAssistants[assistant]}.` : 'Study in your own chatbot.'}</h1><p className="ai-setup-intro">A separate connection for tutoring and study sessions inside an assistant you already use.</p>
      {target && <div className="study-target"><Icon name={target.kind === 'note' ? 'notes' : 'book'} size={20}/><div><small>{target.courseTitle} · {target.kind === 'note' ? 'Note' : 'Lecture'}</small><strong>{target.title}</strong></div></div>}
      <div className="ai-mcp-preview"><div className="ai-mcp-path"><span><Icon name="book" size={26}/>Your materials</span><Icon name="arrow" size={18}/><span><Icon name="plug" size={26}/>MCP</span><Icon name="arrow" size={18}/><span><Icon name="chat" size={26}/>Your chatbot</span></div><p>You would choose the Studio materials your chatbot can read. Studying would happen in that chatbot.</p></div>
      <label className="study-assistant-choice">Preferred assistant<select aria-label="Preferred study assistant" value={assistant} disabled={busy} onChange={(event) => setAssistant(preferredStudyAssistant(event.target.value))}><option value="claude">Claude</option><option value="chatgpt">ChatGPT</option><option value="grok">Grok</option></select></label>
      <ol className="study-preview-steps" aria-label="How studying with your chatbot would work">
        <li><strong>Connect Studio once</strong><p>Add Knowledge Grapht Studio in {studyAssistants[assistant]} and sign in to your Studio account.</p></li>
        <li><strong>Approve your materials</strong><p>{target ? `Choose “${target.title}”${target.kind === 'lecture' ? ' and the lesson materials you want to use' : ''}.` : 'Choose the notes or lesson materials you want to use.'} Studio would limit access to what you approve.</p></li>
        <li><strong>Study in {studyAssistants[assistant]}</strong><p>Your chatbot would retrieve the approved material through MCP to explain concepts and quiz you. The handoff may include a study prompt to paste.</p></li>
      </ol>
      <button className="secondary-button study-preview-launch" disabled><Icon name="external" size={14}/>Open {studyAssistants[assistant]} · Coming soon</button>
      <div className="ai-notice">MCP is not connected yet. This saves your preference only. It does not share files, enable permissions, or change the models used by Studio.</div>
      <p className="ai-study-privacy">Once implemented, materials you approve would be shared with your assistant under its privacy policy and plan limits. This is optional; Studio and its own AI setup work independently.</p>
      {error && <div className="ai-error" role="alert">{error}</div>}
    </div><footer className="ai-setup-footer"><button className="ai-later" disabled={busy} onClick={onClose}>Not now</button><button className="primary-button" disabled={busy} onClick={async () => { setBusy(true); setError(''); try { const { data, error: failure } = await supabase!.auth.updateUser({ data: { studio_study_assistant: { version: 1, assistant, status: 'planned' } } }); if (failure) throw failure; if (!data.user) throw new Error('Sign in again to save this preference.'); onDone(data.user); } catch (failure) { setError((failure as Error).message); setBusy(false); } }}>{busy ? 'Saving…' : 'Save for later'}</button></footer>
  </section></div>;
}
