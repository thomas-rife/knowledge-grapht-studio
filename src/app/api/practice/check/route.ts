import { isDeepStrictEqual } from 'node:util';
import { NextRequest } from 'next/server';
import { authenticatedClient } from '@/lib/notes/server-auth';
import { authoredQuestion, authoredResponse } from '@/lib/practice/authored';
import { failure, GENERATED_PRACTICE_TYPE, generatorsApi, practiceQuestionForTarget, PracticeError, STUDIO_PRACTICE_SOURCE, STUDIO_REVIEW_PRACTICE_SOURCE } from '@/lib/practice/server';
import type { PracticeResult, QuestionFormat } from '@/lib/practice/types';
export const runtime = 'nodejs';

type CheckResult = PracticeResult & {
  generator_id: string; generator_version: number; seed: number; difficulty: string;
  settings: Record<string, unknown>; format: QuestionFormat; concepts: string[];
};
export async function POST(request: NextRequest) {
  try {
    const { db, user } = await authenticatedClient(request, 'practise');
    const body = (await request.json().catch(() => null)) ?? {};
    const response = typeof body.response === 'string' ? body.response.slice(0, 20000) : undefined;
    const { row, classId, lessonId, reviewId } = await practiceQuestionForTarget(db, user.id, body);
    const reviewMetadata = reviewId ? { source: STUDIO_REVIEW_PRACTICE_SOURCE, review_id: reviewId } : null;
    const attempt = {
      student_id: user.id,
      class_id: classId,
      lesson_id: lessonId,
      question_id: row.question_id,
    };

    if (row.question_type !== GENERATED_PRACTICE_TYPE) {
      const question = authoredQuestion(row);
      if (!question) throw new PracticeError('This question has an invalid answer key.', 422);
      const submitted = authoredResponse(question, response, body.selections);
      if (submitted === null) throw new PracticeError('Choose a valid answer.');
      const result: PracticeResult = {
        correct: submitted === question.answer, answer: question.answer, steps: [], misconception: null, misconception_text: null,
      };
      const { error } = await db.from('student_question_answers').insert({
        ...attempt,
        selected_answer: submitted,
        is_correct: result.correct,
        raw_response: { ...(reviewMetadata ?? { source: STUDIO_PRACTICE_SOURCE }), submitted, format: question.view.format },
      });
      return Response.json({ result, saved: !error }, { headers: { 'Cache-Control': 'no-store' } });
    }

    const set = row.generator_config;
    if (!set || typeof body.token !== 'string' || body.token.length > 4096) throw new PracticeError('Missing generated question.');
    const stepResponses = Array.isArray(body.stepResponses) ? body.stepResponses.slice(0, 40).map((r: unknown) => String(r ?? '').slice(0, 2000)) : undefined;
    const result = await generatorsApi<CheckResult>('/check', { token: body.token, response, step_responses: stepResponses });
    if (result.generator_id !== set.generator_id || result.generator_version !== set.generator_version ||
        result.difficulty !== set.difficulty || !set.formats.includes(result.format) ||
        !isDeepStrictEqual(result.settings, set.settings)) {
      throw new PracticeError('This question belongs to a different template.', 403);
    }
    const submitted = result.format === 'steps' ? stepResponses ?? [] : response ?? '';
    const { error } = await db.from('student_question_answers').insert({
      ...attempt,
      selected_answer: Array.isArray(submitted) ? submitted.join('\n') : submitted,
      is_correct: result.correct,
      raw_response: {
        ...(reviewMetadata ?? { source: GENERATED_PRACTICE_TYPE }),
        submitted,
        generator_id: result.generator_id,
        generator_version: result.generator_version,
        seed: result.seed,
        difficulty: result.difficulty,
        settings: result.settings,
        format: result.format,
        misconception: result.misconception,
        topic_node_ids: row.class_question_bank[0]?.topic_node_ids ?? [],
      },
    });
    const { generator_id: _g, generator_version: _v, seed: _s, settings: _st, concepts: _c, ...shown } = result;
    return Response.json({ result: shown, saved: !error }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) { return failure(e, 'Could not check this answer.'); }
}
