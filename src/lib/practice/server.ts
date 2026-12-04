import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { uuid } from '@/lib/chat/shared';
import type { AuthoredQuestionRow } from './authored';
import type { CoursePracticeLesson, Difficulty, ExamReview, PracticeAttemptSummary, PracticeQuestionSummary, PracticeQuestionTopics, QuestionFormat } from './types';

export class PracticeError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

/** Calls the questions service from Studio's server; the key never reaches the browser. */
export async function generatorsApi<T>(path: string, body?: unknown, timeoutMs = 20000): Promise<T> {
  const base = process.env.GENERATORS_API_URL;
  if (!base) throw new PracticeError('Practice questions are not configured on this server.', 503);
  const headers = new Headers({ 'Content-Type': 'application/json' });
  const key = process.env.GENERATORS_API_KEY;
  if (key) headers.set('X-Generators-Key', key);
  let response: Response;
  try {
    response = await fetch(`${base.replace(/\/$/, '')}${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: 'no-store',
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch {
    throw new PracticeError('The practice question service is not reachable. Try again shortly.', 503);
  }
  if (response.status === 409) {
    throw new PracticeError('This question template uses an older version. Ask your instructor to update it.', 409);
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new PracticeError(typeof data.error === 'string' ? data.error : 'Could not load a practice question.', response.status >= 500 ? 502 : response.status);
  return data as T;
}

export const GENERATED_PRACTICE_TYPE = 'generated-practice';
export const STUDIO_PRACTICE_SOURCE = 'studio-practice';
export const STUDIO_REVIEW_PRACTICE_SOURCE = 'studio-review-practice';
export const QUIZ_QUESTION_TYPES = ['multiple-choice', 'multiple_choice', 'mcq', 'rearrange', GENERATED_PRACTICE_TYPE];

export async function practiceGeneratorSummaries(hasTemplates: boolean) {
  if (!hasTemplates) return new Map<string, string>();
  type Catalog = { generators: { id: string; version: number; summary?: string }[] };
  const { generators } = await generatorsApi<Catalog>('/generators', undefined, 3500)
    .catch(() => ({ generators: [] }));
  return new Map((generators ?? []).map(({ id, version, summary }) => [`${id}:${version}`, summary?.trim() ?? '']));
}

type PracticeScope = { lesson_id: number; class_id: number };
type GeneratorConfig = {
  generator_id: string;
  generator_version: number;
  difficulty: Difficulty;
  settings: Record<string, unknown>;
  formats: QuestionFormat[];
};
type QuizQuestionRow = {
  question_id: number;
  prompt: string;
  question_type: string;
  class_question_bank: { class_id: number; topic_node_ids?: string[] }[];
};
type StoredQuizQuestion = QuizQuestionRow & AuthoredQuestionRow & { generator_config?: GeneratorConfig | null };

function questionTopics(row: { topics: unknown; class_question_bank: { topic_node_ids?: string[] }[] }): PracticeQuestionTopics {
  return {
    topicIds: [...new Set(row.class_question_bank.flatMap(link => link.topic_node_ids ?? []))],
    topics: Array.isArray(row.topics) ? row.topics.filter((topic: unknown): topic is string => typeof topic === 'string') : [],
  };
}

function availableInClass(row: Pick<QuizQuestionRow, 'question_type' | 'class_question_bank'>) {
  return row.question_type !== GENERATED_PRACTICE_TYPE || row.class_question_bank.length > 0;
}

async function requirePracticeEnrollment(db: SupabaseClient, userId: string, classId: number) {
  const { data, error } = await db.from('enrollments')
    .select('class_id').eq('class_id', classId).eq('student_id', userId).maybeSingle();
  if (error) throw new PracticeError('Could not verify your enrollment.', 500);
  if (!data) throw new PracticeError('You are not enrolled in this course.', 403);
}

export async function practiceClassForCourse(db: SupabaseClient, userId: string, courseId: string): Promise<number> {
  const { data: course, error: courseError } = await db.from('studio_course_links')
    .select('class_id').eq('owner_id', userId).eq('course_id', courseId).maybeSingle();
  if (courseError) throw new PracticeError('Could not load this course.', 500);
  if (!course) throw new PracticeError('Practice is available for joined courses.', 404);
  await requirePracticeEnrollment(db, userId, course.class_id);
  return course.class_id;
}

/** Count available practice items by published lesson in the student's course. */
export async function coursePracticeList(db: SupabaseClient, userId: string, courseId: string): Promise<CoursePracticeLesson[]> {
  const classId = await practiceClassForCourse(db, userId, courseId);
  const { data, error } = await db.from('questions')
    .select('question_id,question_type,class_question_bank(class_id),lesson_question_bank!inner(lesson_id,lessons!inner(is_published,class_lesson_bank!inner(class_id)))')
    .in('question_type', QUIZ_QUESTION_TYPES)
    .eq('class_question_bank.class_id', classId)
    .eq('lesson_question_bank.lessons.class_lesson_bank.class_id', classId)
    .eq('lesson_question_bank.lessons.is_published', true)
    .order('question_id');
  if (error) throw new PracticeError('Could not load quiz questions for this course.', 503);

  const questionsByLesson = new Map<number, Set<number>>();
  for (const question of (data ?? []).filter(availableInClass)) {
    for (const { lesson_id } of question.lesson_question_bank) {
      const ids = questionsByLesson.get(lesson_id) ?? new Set<number>();
      ids.add(question.question_id);
      questionsByLesson.set(lesson_id, ids);
    }
  }
  return [...questionsByLesson].map(([lessonId, questions]) => ({ lessonId, itemCount: questions.size }));
}

/** The instructor lesson behind one of the student's Studio lectures. */
export async function lessonForLecture(db: SupabaseClient, userId: string, lectureId: string): Promise<PracticeScope> {
  const { data, error } = await db.from('studio_lesson_links')
    .select('lesson_id,class_id,lessons!inner(is_published)')
    .eq('lecture_id', lectureId).eq('owner_id', userId).eq('lessons.is_published', true).maybeSingle();
  if (error) throw new PracticeError('Could not load this lesson.', 500);
  if (!data) throw new PracticeError('Practice is available for published lessons from a joined course.', 404);
  const [, { data: classLesson, error: classLessonError }] = await Promise.all([
    requirePracticeEnrollment(db, userId, data.class_id),
    db.from('class_lesson_bank').select('lesson_id').eq('class_id', data.class_id).eq('lesson_id', data.lesson_id).limit(1).maybeSingle(),
  ]);
  if (classLessonError) throw new PracticeError('Could not load this lesson.', 500);
  if (!classLesson) throw new PracticeError('This lesson is no longer part of this course.', 404);
  return { lesson_id: data.lesson_id, class_id: data.class_id };
}

export async function lessonQuizItems(db: SupabaseClient, userId: string, scope: PracticeScope) {
  const { data, error } = await db.from('questions')
    .select('question_id,prompt,question_type,topics,lesson_question_bank!inner(lesson_id),class_question_bank(class_id,topic_node_ids),generator_id:generator_config->>generator_id,generator_version:generator_config->>generator_version')
    .in('question_type', QUIZ_QUESTION_TYPES)
    .eq('lesson_question_bank.lesson_id', scope.lesson_id)
    .eq('class_question_bank.class_id', scope.class_id)
    .order('question_id');
  if (error) throw new PracticeError('Could not load the lesson quiz.', 503);
  const rows = (data ?? []).filter(availableInClass);
  const [attempts, summaries] = await Promise.all([
    practiceAttemptSummaries(db, userId, scope.class_id, rows.map(({ question_id }) => question_id)).catch(() => null),
    practiceGeneratorSummaries(rows.some(({ question_type }) => question_type === GENERATED_PRACTICE_TYPE)),
  ]);
  const practice: PracticeQuestionSummary[] = rows.map(row => ({
    id: row.question_id,
    title: row.prompt,
    type: row.question_type,
    kind: row.question_type === GENERATED_PRACTICE_TYPE ? 'generated' : 'authored',
    attempts: attempts?.get(row.question_id) ?? null,
    description: summaries.get(`${row.generator_id}:${row.generator_version}`) || null,
    ...questionTopics(row),
  }));
  return { practice, attemptsAvailable: attempts !== null };
}

export async function lessonQuizQuestion(db: SupabaseClient, scope: PracticeScope, id: number): Promise<StoredQuizQuestion> {
  const { data, error } = await db.from('questions')
    .select('*,lesson_question_bank!inner(lesson_id),class_question_bank(class_id,topic_node_ids)')
    .eq('question_id', id)
    .in('question_type', QUIZ_QUESTION_TYPES)
    .eq('lesson_question_bank.lesson_id', scope.lesson_id)
    .eq('class_question_bank.class_id', scope.class_id)
    .maybeSingle();
  if (error) throw new PracticeError('Could not load this quiz question.', 503);
  if (!data || !availableInClass(data)) throw new PracticeError('This question is not available for this lesson.', 404);
  return data as StoredQuizQuestion;
}

export const EXAM_REVIEW_FIELDS = 'id,name,review_date,updated_at,topic_node_ids';

export function examReviewFromRow(row: { id: string; name: string; review_date: string; updated_at: string; topic_node_ids: string[] }): ExamReview {
  return { id: row.id, name: row.name, examDate: row.review_date, updatedAt: row.updated_at, topicIds: row.topic_node_ids };
}

export async function examReviewInClass(db: SupabaseClient, classId: number, reviewId: string): Promise<ExamReview> {
  const { data, error } = await db.from('reviews').select(EXAM_REVIEW_FIELDS)
    .eq('id', reviewId).eq('class_id', classId).maybeSingle();
  if (error) throw new PracticeError('Could not load this exam review.', 503);
  if (!data) throw new PracticeError('This exam review is not in this course.', 404);
  return examReviewFromRow(data);
}

function reviewQuestionClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new PracticeError('Exam review practice is not configured on this server.', 503);
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

/** Takes question IDs already authorized by the student-scoped review query. */
export async function examReviewQuestionMetadata(classId: number, questionIds: number[]) {
  const metadata = new Map<number, PracticeQuestionTopics & { generatorId: string | null; generatorVersion: string | null }>();
  if (!questionIds.length) return metadata;
  const db = reviewQuestionClient();
  const batchSize = 100;
  for (let start = 0; start < questionIds.length; start += batchSize) {
    const { data, error } = await db.from('questions')
      .select('question_id,topics,class_question_bank(topic_node_ids),generator_id:generator_config->>generator_id,generator_version:generator_config->>generator_version')
      .eq('class_question_bank.class_id', classId)
      .in('question_id', questionIds.slice(start, start + batchSize));
    if (error) throw new PracticeError('Could not load question topics.', 503);
    for (const row of data ?? []) metadata.set(row.question_id, {
      ...questionTopics(row),
      generatorId: row.generator_id,
      generatorVersion: row.generator_version,
    });
  }
  return metadata;
}

/** Course-level answer history, shared by any practice mode that uses the same question bank. */
export async function practiceAttemptSummaries(db: SupabaseClient, userId: string, classId: number, questionIds: number[]) {
  const summaries = new Map<number, PracticeAttemptSummary>();
  const batchSize = 100;
  const pageSize = 500;
  for (let offset = 0; offset < questionIds.length; offset += batchSize) {
    const batch = questionIds.slice(offset, offset + batchSize);
    for (let start = 0; ; start += pageSize) {
      const { data, error } = await db.from('student_question_answers')
        .select('question_id,is_correct,answered_at')
        .eq('student_id', userId).eq('class_id', classId).in('question_id', batch)
        .order('answered_at', { ascending: false }).order('answer_id', { ascending: false })
        .range(start, start + pageSize - 1);
      if (error) throw new PracticeError('Could not load your previous attempts.', 503);
      for (const answer of data ?? []) {
        const summary = summaries.get(answer.question_id);
        if (summary) {
          summary.total += 1;
          summary.correct += Number(answer.is_correct);
        } else {
          summaries.set(answer.question_id, {
            total: 1,
            correct: Number(answer.is_correct),
            lastAnsweredAt: answer.answered_at,
            lastCorrect: answer.is_correct,
          });
        }
      }
      if (!data || data.length < pageSize) break;
    }
  }
  return summaries;
}

type QuestionTarget = { lectureId?: unknown; courseId?: unknown; reviewId?: unknown; practiceId?: unknown };

/** Resolve a question's scope before either serving it or checking an answer. */
export async function practiceQuestionForTarget(db: SupabaseClient, userId: string, body: QuestionTarget) {
  if (!isPracticeId(body.practiceId)) throw new PracticeError('Choose a valid question.');
  if (body.reviewId === undefined) {
    if (!uuid(body.lectureId)) throw new PracticeError('Choose a valid lesson.');
    const scope = await lessonForLecture(db, userId, body.lectureId);
    const row = await lessonQuizQuestion(db, scope, body.practiceId);
    return { row, classId: scope.class_id, lessonId: scope.lesson_id, reviewId: null };
  }

  if (!uuid(body.courseId) || !uuid(body.reviewId) || body.lectureId !== undefined) {
    throw new PracticeError('Choose a valid exam review.');
  }
  const classId = await practiceClassForCourse(db, userId, body.courseId);
  const review = await examReviewInClass(db, classId, body.reviewId);
  const { data: member, error: membershipError } = await db.rpc('studio_review_questions', { p_review_id: review.id })
    .eq('question_id', body.practiceId).maybeSingle().overrideTypes<{ question_type: string }, { merge: false }>();
  if (membershipError) throw new PracticeError('Could not verify this review question.', 503);
  if (!member || !QUIZ_QUESTION_TYPES.includes(member.question_type)) {
    throw new PracticeError('This question is not available for this exam review.', 404);
  }

  // The student can see the prompt through RLS. Only the server reads the answer key and generator recipe.
  const { data, error } = await reviewQuestionClient().from('questions')
    .select('question_id,question_type,prompt,snippet,answer_options,answer,image_url,generator_config')
    .eq('question_id', body.practiceId).maybeSingle();
  if (error) throw new PracticeError('Could not load this review question.', 503);
  if (!data || !QUIZ_QUESTION_TYPES.includes(data.question_type)) throw new PracticeError('This question is no longer available.', 404);
  return { row: { ...data, class_question_bank: [] } as StoredQuizQuestion, classId, lessonId: null, reviewId: review.id };
}

export function isPracticeId(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

export function failure(e: unknown, fallback: string) {
  const error = e instanceof Error ? e.message : fallback;
  const status = e instanceof PracticeError ? e.status : /Sign in|session expired/.test(error) ? 401 : /Origin/.test(error) ? 403 : 500;
  return Response.json({ error: status === 500 && !(e instanceof PracticeError) ? fallback : error }, { status, headers: { 'Cache-Control': 'no-store' } });
}
