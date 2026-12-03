import { NextRequest } from 'next/server';
import { authenticatedClient } from '@/lib/notes/server-auth';
import { enrollmentCode } from '@/lib/courses/shared';
import { uuid } from '@/lib/chat/shared';
export const runtime = 'nodejs';
export async function POST(request: NextRequest) {
  try {
    const { db } = await authenticatedClient(request,'join a course');
    const body = await request.json();
    const code = enrollmentCode(body?.code);
    if (!code || body?.termId != null && !uuid(body.termId)) return Response.json({ error: 'Enter a six-character course code and choose a valid term.' },{ status: 400 });
    const { data, error } = await db.rpc('studio_join_course',{ p_code: code, p_term_id: body.termId ?? null });
    if (error) throw new Error(error.code === 'PGRST202' ? 'Course enrollment is not installed on the database yet.' : 'Could not join this course. Please try again.');
    if (data.error) return Response.json({ error: data.error },{ status: [400,404,429].includes(data.status) ? data.status : 400, headers: { 'Cache-Control':'no-store' } });
    return Response.json(data,{ status: data.alreadyJoined ? 200 : 201, headers: { 'Cache-Control':'no-store' } });
  } catch (failure) {
    const error = failure instanceof Error ? failure.message : 'Could not join this course.';
    return Response.json({ error },{ status: /Sign in|session expired/.test(error) ? 401 : /Origin/.test(error) ? 403 : 400 });
  }
}
