import { NextRequest } from 'next/server';
import { authenticatedClient } from '@/lib/notes/server-auth';
import { GraphAccessError, readInstructorGraph } from '@/lib/courses/graph-server';
import { uuid } from '@/lib/chat/shared';
export const runtime = 'nodejs';
export async function GET(request: NextRequest, context: { params: Promise<{courseId:string}> }) {
  try {
    const {db,user} = await authenticatedClient(request,'view your course graph');
    const {courseId} = await context.params;
    if (!uuid(courseId)) return Response.json({error:'Choose a valid course.'},{status:400});
    const graph = await readInstructorGraph(db,user.id,courseId);
    return Response.json({graph},{headers:{'Cache-Control':'no-store'}});
  } catch (failure) {
    const error = failure instanceof Error ? failure.message : 'Could not load the concept map.';
    return Response.json({error},{status:failure instanceof GraphAccessError ? failure.status : /Sign in|session expired/.test(error) ? 401 : /Origin/.test(error) ? 403 : 500,headers:{'Cache-Control':'no-store'}});
  }
}
