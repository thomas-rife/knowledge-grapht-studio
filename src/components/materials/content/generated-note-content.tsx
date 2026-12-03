import { Fragment } from 'react';
import { linkLegacySlideReferences, type SlideReference } from '@/lib/notes/slide-references';
export function GeneratedNoteContent({ content, onSeek, onLine, onSlide, pages = [] }: { content: string; onSeek: (time: number) => void; onLine: (start: number, end: number) => void; onSlide: (materialId: string, page: number) => void; pages?: SlideReference[] }) {
  function inline(line: string) {
    line = linkLegacySlideReferences(line, pages);
    const pattern = /\[((?:\\.|[^\]\\])+)\]\(#(t=\d+(?:\.\d+)?|lines=\d+-\d+|slide=[0-9a-f-]+&page=\d+)\)/gi;
    const result: React.ReactNode[] = []; let start = 0; let match;
    while ((match = pattern.exec(line))) {
      result.push(line.slice(start, match.index));
      const target = match[2];
      const slide = target.match(/^slide=([0-9a-f-]+)&page=(\d+)$/i);
      const action = slide ? () => onSlide(slide[1], Number(slide[2])) : target.startsWith('t=') ? () => onSeek(Number(target.slice(2))) : () => { const [first, last] = target.slice(6).split('-').map(Number); onLine(first, last); };
      result.push(<button key={match.index} className="note-citation" title={slide ? `Open slide page ${slide[2]}` : target.startsWith('lines=') ? 'Open transcript lines' : 'Seek recording'} onClick={action}>{match[1].replace(/\\([\\[\]])/g, '$1')}</button>);
      start = pattern.lastIndex;
    }
    result.push(line.slice(start)); return result;
  }
  return <div className="generated-note-content">{content.split('\n').map((line, index) => line.startsWith('# ') ? <h2 key={index}>{line.slice(2)}</h2> : line.startsWith('## ') ? <h3 key={index}>{line.slice(3)}</h3> : line.startsWith('> ') ? <p className="generated-note-meta" key={index}>{line.slice(2)}</p> : line.startsWith('- ') ? <p className="generated-note-claim" key={index}><span aria-hidden="true">• </span>{inline(line.slice(2))}</p> : line ? <p key={index}>{inline(line)}</p> : <Fragment key={index}/>)}</div>;
}
