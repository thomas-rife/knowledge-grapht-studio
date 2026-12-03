import { after, NextRequest } from 'next/server';
import { randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Lecture, Material, NoteGenerationJob } from '@/lib/types';
import { authenticatedClient } from '@/lib/notes/server-auth';
import { isSlideSource, isTranscriptSource } from '@/lib/notes/eligibility';
import { runNoteGeneration } from '@/lib/notes/generate';
import { resolveAI } from '@/lib/ai/server';
import { resolveCourseMaterials } from '@/lib/courses/server';

export const runtime = 'nodejs';
export const maxDuration = 3600;
const scope = globalThis as typeof globalThis & { lecturnNoteJobs?: Set<string> };
const active = scope.lecturnNoteJobs ??= new Set<string>();
const uuid = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
function errorResponse(error: unknown) {
  const message = error instanceof Error ? error.message : 'Notes generation failed.';
  return Response.json({ error: message }, { status: /session|Sign in/.test(message) ? 401 : 400 });
}
async function reconcile(db: SupabaseClient, courseId: string) {
  const { data, error } = await db.from('note_generation_jobs').select('*').eq('course_id', courseId).in('status', ['queued', 'running']);
  if (error) throw new Error(error.message);
  for (const job of data as NoteGenerationJob[]) {
    if (active.has(job.id) || Date.now() - new Date(job.created_at!).getTime() < 30000) continue;
    const { data: output } = await db.from('materials').select('id').eq('lecture_id', job.lecture_id).eq('generation_metadata->>job_id', job.id).maybeSingle();
    const { error: updateError } = await db.from('note_generation_jobs').update(output ? { status: 'succeeded', progress: 'Notes ready', output_material_id: output.id, finished_at: new Date().toISOString() } : { status: 'failed', progress: 'Generation interrupted', error: 'The local server restarted. Generate notes again; existing notes are preserved.', finished_at: new Date().toISOString() }).eq('id', job.id);
    if (updateError) throw new Error(updateError.message);
  }
}
export async function GET(request: NextRequest) {
  try {
    const { db } = await authenticatedClient(request);
    const courseId = request.nextUrl.searchParams.get('courseId');
    if (!uuid(courseId)) throw new Error('Choose a course.');
    await reconcile(db, courseId);
    const { data: jobs, error } = await db.from('note_generation_jobs').select('*').eq('course_id', courseId).order('created_at', { ascending: false }).limit(60);
    if (error) throw new Error(error.message);
    const ids = [...new Set(jobs.flatMap((job) => [job.output_material_id, ...job.source_material_ids]).filter(Boolean))];
    const { data: materials, error: materialError } = ids.length ? await db.from('materials').select('*').in('id', ids) : { data: [], error: null };
    if (materialError) throw new Error(materialError.message);
    return Response.json({ jobs, materials }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) { return errorResponse(error); }
}
export async function POST(request: NextRequest) {
  let reservedId: string | undefined;
  try {
    const { db, user } = await authenticatedClient(request);
    const body = await request.json();
    const connection = resolveAI(request, user, true, 'notes');
    if (!uuid(body?.lectureId) || !uuid(body?.transcriptId) || !Array.isArray(body?.slideIds) || !body.slideIds.length || body.slideIds.length > 5 || body.slideIds.some((id: unknown) => !uuid(id))) throw new Error('Select a transcript and one to five slide PDFs.');
    const ids: string[] = [body.transcriptId, ...new Set<string>(body.slideIds)];
    if (new Set(ids).size !== ids.length) throw new Error('Source files must be distinct.');
    const { data: lecture, error: lectureError } = await db.from('lectures').select('*').eq('id', body.lectureId).single();
    if (lectureError || !lecture) throw new Error('Lecture not found.');
    const files = await resolveCourseMaterials(db,user.id,lecture.course_id,ids,lecture.id);
    if (files.length !== ids.length) throw new Error('Every source must belong to this lecture and your account.');
    const transcript = files.find((file) => file.id === body.transcriptId) as Material;
    const slides = files.filter((file) => file.id !== body.transcriptId) as Material[];
    if (!isTranscriptSource(transcript) || slides.some((file) => !isSlideSource(file))) throw new Error('Use a transcript and PDF slides or annotated notes.');
    await reconcile(db, lecture.course_id);
    if (active.size) return Response.json({ error: 'A note-generation job is already running. Wait for that job to finish.' }, { status: 409 });
    const id = randomUUID(); active.add(id); reservedId = id;
    const { data: job, error } = await db.from('note_generation_jobs').insert({ id, owner_id: user.id, course_id: lecture.course_id, lecture_id: lecture.id, model: connection.mode === "local" ? connection.model : `${connection.provider}:${connection.model}`, source_material_ids: ids }).select().single();
    if (error) throw new Error(error.code === '23505' ? 'Notes are already being generated for this lecture.' : error.message);
    after(async () => { try { await runNoteGeneration(db, job as NoteGenerationJob, lecture as Lecture, transcript, slides, connection); } finally { active.delete(id); } });
    return Response.json({ job }, { status: 202 });
  } catch (error) { if (reservedId) active.delete(reservedId); return errorResponse(error); }
}
