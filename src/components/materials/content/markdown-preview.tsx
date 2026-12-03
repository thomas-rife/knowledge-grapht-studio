import { Fragment, type ReactNode } from 'react';
import { marked, type Token, type Tokens } from 'marked';

// Render tokens as React elements so Markdown cannot inject HTML or script URLs.
function safeUrl(value: string): string | undefined {
  const url = value.trim();
  return /^(https?:\/\/|mailto:|#|\/[^/])/i.test(url) ? url : undefined;
}
function render(tokens: Token[]): ReactNode {
  return tokens.map((token, index) => {
    const children = 'tokens' in token && token.tokens ? render(token.tokens) : 'text' in token ? token.text : null;
    switch (token.type) {
      case 'space': return null;
      case 'heading': { const Heading = `h${token.depth}` as 'h1'; return <Heading key={index}>{children}</Heading>; }
      case 'paragraph': return <p key={index}>{children}</p>;
      case 'text': case 'escape': return <Fragment key={index}>{children}</Fragment>;
      case 'strong': return <strong key={index}>{children}</strong>;
      case 'em': return <em key={index}>{children}</em>;
      case 'del': return <del key={index}>{children}</del>;
      case 'codespan': return <code key={index}>{token.text}</code>;
      case 'code': return <pre key={index}><code>{token.text}</code></pre>;
      case 'blockquote': return <blockquote key={index}>{children}</blockquote>;
      case 'br': return <br key={index}/>;
      case 'hr': return <hr key={index}/>;
      case 'link': return <a key={index} href={safeUrl(token.href)} target="_blank" rel="noreferrer">{children}</a>;
      case 'image': return safeUrl(token.href) ? <img key={index} src={safeUrl(token.href)} alt={token.text} loading="lazy"/> : <span key={index}>{token.text}</span>;
      case 'list': { const List = token.ordered ? 'ol' : 'ul'; return <List key={index} start={token.ordered ? Number(token.start) : undefined}>{token.items.map((item: Tokens.ListItem, n: number) => <li key={n}>{item.task && <input type="checkbox" checked={item.checked} disabled aria-label={item.checked ? 'Completed task' : 'Incomplete task'}/ >}{render(item.tokens)}</li>)}</List>; }
      case 'table': return <div className="markdown-table" key={index}><table><thead><tr>{token.header.map((cell: Tokens.TableCell, n: number) => <th key={n} style={{ textAlign: token.align[n] || undefined }}>{render(cell.tokens)}</th>)}</tr></thead><tbody>{token.rows.map((row: Tokens.TableCell[], n: number) => <tr key={n}>{row.map((cell: Tokens.TableCell, m: number) => <td key={m} style={{ textAlign: token.align[m] || undefined }}>{render(cell.tokens)}</td>)}</tr>)}</tbody></table></div>;
      default: return <Fragment key={index}>{'text' in token ? token.text : ''}</Fragment>;
    }
  });
}
export function MarkdownPreview({ content }: { content: string }) {
  return <>{render(marked.lexer(content, { gfm: true }))}</>;
}
