import type { NextRequest } from 'next/server';
import { uuid } from '@/lib/chat/shared';
import { authenticatedClient } from '@/lib/notes/server-auth';
import { EXAM_REVIEW_FIELDS, examReviewFromRow, examReviewInClass, examReviewQuestionMetadata, failure, GENERATED_PRACTICE_TYPE, generatorsApi, practiceAttemptSummaries, practiceClassForCourse, PracticeError, QUIZ_QUESTION_TYPES } from '@/lib/practice/server';
import type { ExamReview, ExamReviewQuestion } from '@/lib/practice/types';

export const runtime = 'nodejs';

type GeneratorCatalog = { generators: { id: string; version: number; summary?: string }[] };

export async function GET(request: NextRequest) {
  try {
    const { db, user } = await authenticatedClient(request, 'view exam reviews');
    const courseId = request.nextUrl.searchParams.get('courseId');
    const reviewId = request.nextUrl.searchParams.get('reviewId');
    if (!uuid(courseId)) throw new PracticeError('Choose a valid course.');
    if (reviewId !== null && !uuid(reviewId)) throw new PracticeError('Choose a valid exam review.');

    const classId = await practiceClassForCourse(db, user.id, courseId);
    const headers = { 'Cache-Control': 'no-store' };
    const pageSize = 500;
    if (reviewId) {
      const review = await examReviewInClass(db, classId, reviewId);

      const questions: ExamReviewQuestion[] = [];
      for (let start = 0; ; start += pageSize) {
        const { data, error: questionError } = await db.rpc('studio_review_questions', { p_review_id: review.id })
          .in('question_type', QUIZ_QUESTION_TYPES).order('question_id').range(start, start + pageSize - 1);
        if (questionError) throw new PracticeError('Could not load review questions.', 503);
        for (const row of data ?? []) questions.push({
          id: row.question_id,
          title: row.prompt,
          type: row.question_type,
          kind: row.question_type === GENERATED_PRACTICE_TYPE ? 'generated' : 'authored',
          attempts: null,
          description: null,
          topicIds: [],
          topics: [],
        });
        if (!data || data.length < pageSize) break;
      }
      const questionIds = questions.map(({ id }) => id);
      const [attempts, questionMetadata, generators] = await Promise.all([
        practiceAttemptSummaries(db, user.id, classId, questionIds).catch(() => null),
        examReviewQuestionMetadata(classId, questionIds).catch(() => null),
        questions.some(({ kind }) => kind === 'generated')
          ? generatorsApi<GeneratorCatalog>('/generators', undefined, 3500).then(({ generators }) => generators ?? []).catch(() => [])
          : [],
      ]);
      const summaries = new Map(generators.map(({ id, version, summary }) => [`${id}:${version}`, summary?.trim()]));
      for (const question of questions) {
        question.attempts = attempts?.get(question.id) ?? null;
        const metadata = questionMetadata?.get(question.id);
        if (!metadata) continue;
        question.topicIds = metadata.topicIds;
        question.topics = metadata.topics;
        question.description = summaries.get(`${metadata.generatorId}:${metadata.generatorVersion}`) || null;
      }
      return Response.json({ review, questions, attemptsAvailable: attempts !== null, topicTagsAvailable: questionMetadata !== null }, { headers });
    }

    const reviews: ExamReview[] = [];
    for (let start = 0; ; start += pageSize) {
      const { data, error } = await db.from('reviews').select(EXAM_REVIEW_FIELDS)
        .eq('class_id', classId).order('review_date').order('id').range(start, start + pageSize - 1);
      if (error) throw new PracticeError('Could not load exam reviews.', 503);
      for (const row of data ?? []) reviews.push(examReviewFromRow(row));
      if (!data || data.length < pageSize) break;
    }
    return Response.json({ reviews }, { headers });
  } catch (error) {
    return failure(error, 'Could not load exam reviews.');
  }
}
