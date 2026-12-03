"use client";
import { Icon } from '@/components/ui/icon';

export const studyAssistants = { claude: 'Claude', chatgpt: 'ChatGPT', grok: 'Grok' } as const;
export type StudyAssistant = keyof typeof studyAssistants;
export type StudyTarget = { kind: 'note' | 'lecture'; title: string; courseTitle: string };
export function preferredStudyAssistant(value: unknown): StudyAssistant {
  return typeof value === 'string' && Object.hasOwn(studyAssistants, value) ? value as StudyAssistant : 'claude';
}
export function StudyButton({ assistant, title, compact = false, onClick }: { assistant: StudyAssistant; title: string; compact?: boolean; onClick: () => void }) {
  const label = `Study with ${studyAssistants[assistant]}`;
  return <button type="button" className={`study-button${compact ? ' compact' : ''}`} aria-label={`${label}: ${title} (preview)`} aria-haspopup="dialog" title={`${label} · Preview`} onClick={onClick}><Icon name="book" size={compact ? 13 : 14}/>{!compact && <span>{label}</span>}</button>;
}
