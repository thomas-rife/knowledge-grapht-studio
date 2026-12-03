"use client";
import type { Material } from '@/lib/types';
import { isInstructorMaterial } from '@/lib/courses/shared';
import { Icon } from '@/components/ui/icon';

export function MaterialRow({ material, subtitle, onOpen, onPreview, onRemove }: { material: Material; subtitle?: string; onOpen: () => void; onPreview: () => void; onRemove?: () => void }) {
  return <div className="material-row">
    <button className="material-row-main" onClick={onOpen} title="Open in Workspace">
      <span className={`file-icon ${material.kind}`}><Icon name={material.kind === 'annotated_slides' ? 'notes' : material.kind} size={16}/></span>
      <span className="material-row-title">
        <strong>{material.title}</strong>{subtitle && <small>{subtitle}</small>}
        {(isInstructorMaterial(material) || material.is_ai_generated) && <span className="material-row-badges">
          {isInstructorMaterial(material) && <span className="instructor-badge">Instructor</span>}
          {material.is_ai_generated && <span className="ai-badge">AI generated</span>}
        </span>}
      </span>
    </button>
    <div className="material-row-actions">
      <button className="icon-button" onClick={onPreview} aria-label={`Preview ${material.title}`} title="Quick preview"><Icon name="preview" size={16}/></button>
      {onRemove && !isInstructorMaterial(material) && <button className="icon-button material-remove" onClick={onRemove} aria-label={`Remove ${material.title}`} title="Remove uploaded material"><Icon name="trash" size={15}/></button>}
    </div>
  </div>;
}
