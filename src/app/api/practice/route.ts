import { NextRequest } from 'next/server';
import { authenticatedClient } from '@/lib/notes/server-auth';
import { uuid } from '@/lib/chat/shared';
import { coursePracticeList, failure, lessonForLecture, lessonQuizItems, PracticeError } from '@/lib/practice/server';
export const runtime = 'nodejs';

/** List lesson counts for a course or practice items for one lesson. */
export async function GET(request: NextRequest) {
  try {
    const { db, user } = await authenticatedClient(request, 'practise');
    const courseId = request.nextUrl.searchParams.get('courseId');
    if (courseId !== null) {
      if (!uuid(courseId)) throw new PracticeError('Choose a valid course.');
      const practice = await coursePracticeList(db, user.id, courseId);
      return Response.json({ practice }, { headers: { 'Cache-Control': 'no-store' } });
    }

    const lectureId = request.nextUrl.searchParams.get('lectureId') ?? '';
    if (!uuid(lectureId)) throw new PracticeError('Choose a valid lesson.');
    const scope = await lessonForLecture(db, user.id, lectureId);
    const lesson = await lessonQuizItems(db, user.id, scope);
    return Response.json(lesson, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) { return failure(e, 'Could not load the quiz.'); }
}
