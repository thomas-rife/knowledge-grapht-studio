import { Sha256 } from '@aws-crypto/sha256-js';
import { supabase } from './supabase';
import type { Course, Lecture, Library, Material, MaterialKind, Term } from './types';
import { courseRequest } from './courses/client';
import { isExternalMaterial, isInstructorMaterial, materialBucket } from './courses/shared';

export const MATERIAL_BUCKET = 'course-materials';
export const emptyLibrary = (): Library => ({ terms: [], courses: [], lectures: [], materials: [] });
function client() {
  if (!supabase) throw new Error('Supabase is not configured. Add the project URL and public key to .env.');
  return supabase;
}

export async function loadLibrary(): Promise<Library> {
  return courseRequest('/api/courses/library',{});
}

export async function deletePersonalLesson(lectureId: string): Promise<void> {
  const { error } = await client().rpc('studio_delete_personal_lesson', { p_lecture_id: lectureId });
  if (error) throw new Error(error.message);
}

export async function removeMaterial(material: Material): Promise<{ removed: boolean; warning: string | null }> {
  if (isInstructorMaterial(material)) throw new Error('Instructor materials can’t be removed.');
  const { data, error } = await client().auth.getSession();
  if (error || !data.session || data.session.user.id !== material.owner_id) throw new Error('Sign in to remove your uploaded material.');
  const response = await fetch(`/api/materials/${material.id}`, { method: 'DELETE', headers: { Authorization: `Bearer ${data.session.access_token}` } });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'Could not remove this material.');
  return result;
}

export async function persistRecord<T extends Term | Course | Lecture | Material>(table: keyof Library, record: T): Promise<T> {
  if (table === 'materials' && isInstructorMaterial(record as Material)) throw new Error('Instructor materials are read-only. Create a personal note instead.');
  const { data, error } = await client().from(table).upsert(record).select().single();
  if (error) throw new Error(error.message);
  return data as T;
}

// Incremental hashing keeps large recordings out of one giant ArrayBuffer.
export async function fingerprint(file: File, progress?: (message: string) => void): Promise<string> {
  const hash = new Sha256();
  const block = 4 * 1024 * 1024;
  for (let offset = 0; offset < file.size; offset += block) {
    hash.update(new Uint8Array(await file.slice(offset, offset + block).arrayBuffer()));
    progress?.(`Checking file ${Math.round(Math.min(offset + block, file.size) / file.size * 100)}%`);
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
  }
  return Array.from(await hash.digest(), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export async function uploadMaterial(input: { file: File; ownerId: string; courseId: string; lectureId: string | null; title: string; kind: MaterialKind; generationMetadata?: Record<string, unknown> }, progress?: (message: string) => void): Promise<Material> {
  const db = client();
  const sha256 = await fingerprint(input.file, progress);
  const { data: duplicate, error: lookupError } = await db.from('materials').select('id,title').eq('course_id', input.courseId).eq('sha256', sha256).maybeSingle();
  if (lookupError) throw new Error(lookupError.message);
  if (duplicate) throw new Error(`This file already exists in this course as “${duplicate.title}”.`);
  const id = crypto.randomUUID();
  const filename = input.file.name.replace(/[^a-zA-Z0-9._-]/g, '_') || 'file';
  const storageKey = `${input.ownerId}/${input.courseId}/${id}/${filename}`;
  progress?.('Uploading file…');
  const { error: uploadError } = await db.storage.from(MATERIAL_BUCKET).upload(storageKey, input.file, { upsert: false, contentType: input.file.type || 'application/octet-stream' });
  if (uploadError) throw new Error(`File upload failed: ${uploadError.message}`);
  try {
    const material: Material = {
      id, owner_id: input.ownerId, course_id: input.courseId, lecture_id: input.lectureId,
      title: input.title.trim() || input.file.name, kind: input.kind, original_filename: input.file.name,
      storage_key: storageKey, size_bytes: input.file.size, sha256,
      ...(input.generationMetadata ? { generation_metadata: input.generationMetadata } : {}),
      content: /\.(txt|md|vtt|srt|json)$/i.test(input.file.name) ? await input.file.text() : '',
    };
    return await persistRecord('materials', material);
  } catch (error) {
    const { error: cleanupError } = await db.storage.from(MATERIAL_BUCKET).remove([storageKey]);
    const message = (error as Error).message;
    throw new Error(`${message.includes('duplicate key') ? 'This file was already added to this course.' : message}${cleanupError ? ' Uploaded file cleanup failed; an unlinked object remains in Storage.' : ''}`);
  }
}

export async function getFileUrl(material: Material): Promise<string> {
  if (isExternalMaterial(material)) {
    const url = new URL(material.source!.url!);
    if (!['https:','http:'].includes(url.protocol)) throw new Error('Invalid instructor resource link.');
    return url.href;
  }
  const { data, error } = await client().storage.from(materialBucket(material)).createSignedUrl(material.storage_key, isInstructorMaterial(material) ? 5 * 60 : 6 * 60 * 60);
  if (error) throw new Error(error.message);
  return data.signedUrl;
}
