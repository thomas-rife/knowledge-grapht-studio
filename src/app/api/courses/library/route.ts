import { NextRequest } from 'next/server';
import { authenticatedClient } from '@/lib/notes/server-auth';
import { instructorLibrary } from '@/lib/courses/server';
export const runtime = 'nodejs';
// POST explicitly synchronizes published lesson containers; GET only reads them.
async function library(request: NextRequest, sync: boolean) {
  try {
    const { db, user } = await authenticatedClient(request,'load courses');
    let enrollmentAvailable = true;
    if (sync) {
      const { error } = await db.rpc('studio_sync_instructor_lessons');
      if (error?.code === 'PGRST202') enrollmentAvailable = false;
      else if (error) throw new Error('Could not refresh instructor lessons.');
    }
    const shared = enrollmentAvailable ? await instructorLibrary(db,user.id) : {instructorCourses:[],instructorLessons:[],materials:[]};
    const results = await Promise.all([
      db.from('terms').select('*').order('starts_on',{ascending:false,nullsFirst:false}).order('created_at'),
      db.from('courses').select('*').order('created_at'),
      db.from('lectures').select('*').order('lecture_date').order('created_at'),
      db.from('materials').select('*').order('created_at'),
      // A withdrawn or unpublished instructor lesson still isn't a personal lesson.
      enrollmentAvailable
        ? db.from('studio_lesson_links').select('lecture_id').eq('owner_id', user.id)
        : { data: [], error: null },
    ]);
    for (const result of results) if (result.error) throw new Error('Could not load your library.');
    return Response.json({
      terms: results[0].data ?? [],
      courses: results[1].data ?? [],
      lectures: results[2].data ?? [],
      materials: [...(results[3].data ?? []), ...shared.materials],
      instructorCourses: shared.instructorCourses,
      instructorLessons: shared.instructorLessons,
      instructorLectureIds: (results[4].data ?? []).map(({ lecture_id }) => lecture_id),
    }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (failure) {
    const error = failure instanceof Error ? failure.message : 'Could not load your library.';
    return Response.json({error},{status:/Sign in|session expired/.test(error)?401:/Origin/.test(error)?403:400});
  }
}
export function GET(request: NextRequest) { return library(request,false); }
export function POST(request: NextRequest) { return library(request,true); }
