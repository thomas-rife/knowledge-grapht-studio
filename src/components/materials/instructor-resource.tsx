import type { Material } from '@/lib/types';
import { Icon } from '@/components/ui/icon';
export function InstructorResource({ material }: { material: Material }) {
  let href: string | undefined;
  try { const url = new URL(material.source?.url || ''); if (['https:','http:'].includes(url.protocol)) href = url.href; } catch {}
  return <div className="instructor-resource"><Icon name={material.kind === 'video' ? 'video' : 'external'} size={30}/><strong>{material.title}</strong><p>Shared by your instructor</p>{href ? <a className="secondary-button" href={href} target="_blank" rel="noreferrer">Open resource<Icon name="external" size={14}/></a> : <p>This resource is no longer available.</p>}</div>;
}
