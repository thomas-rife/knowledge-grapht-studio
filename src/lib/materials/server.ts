import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';

export class MaterialRemovalError extends Error {
  constructor(message: string, public status: number) { super(message); }
}

export async function deletePersonalMaterial(db: SupabaseClient, ownerId: string, materialId: string) {
  // Read the canonical personal record. Instructor overlays never enter this table.
  const { data: material, error: lookupError } = await db.from('materials').select('id,owner_id,course_id,storage_key').eq('id', materialId).eq('owner_id', ownerId).maybeSingle();
  if (lookupError) throw new MaterialRemovalError('Could not find this material. Try again.', 500);
  if (!material) throw new MaterialRemovalError('This uploaded material is no longer available.', 404);
  if (!material.storage_key.startsWith(`${ownerId}/${material.course_id}/${material.id}/`)) throw new MaterialRemovalError('This file could not be safely removed.', 500);
  const { data: activeJobs, error: jobError } = await db.from('note_generation_jobs').select('id').eq('owner_id', ownerId).contains('source_material_ids', [materialId]).in('status', ['queued', 'running']).limit(1);
  if (jobError) throw new MaterialRemovalError('Could not check whether this material is in use. Try again.', 500);
  if (activeJobs?.length) throw new MaterialRemovalError('This file is being used to make notes. Try again when they’re ready.', 409);
  // Generated notes may be referenced by completed jobs. Keep the job history.
  const { error: unlinkError } = await db.from('note_generation_jobs').update({ output_material_id: null }).eq('owner_id', ownerId).eq('output_material_id', materialId);
  if (unlinkError) throw new MaterialRemovalError('Could not remove this material. Try again.', 500);
  const { data: removed, error: deleteError } = await db.from('materials').delete().eq('id', materialId).eq('owner_id', ownerId).select('id').maybeSingle();
  if (deleteError) throw new MaterialRemovalError('Could not remove this material. Try again.', 500);
  if (!removed) throw new MaterialRemovalError('This uploaded material is no longer available.', 404);
  // Delete metadata first so a failed database operation never destroys a live file.
  // A storage failure is reported explicitly; the material has still been removed.
  try {
    const { error } = await db.storage.from('course-materials').remove([material.storage_key]);
    return { removed: true, warning: error ? 'The material was removed from your course, but its uploaded file could not be deleted from storage.' : null };
  } catch {
    return { removed: true, warning: 'The material was removed from your course, but its uploaded file could not be deleted from storage.' };
  }
}
