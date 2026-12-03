import { NextRequest } from 'next/server';
import { authenticatedClient } from '@/lib/notes/server-auth';
import { authoredQuestion } from '@/lib/practice/authored';
import { failure, GENERATED_PRACTICE_TYPE, generatorsApi, practiceQuestionForTarget, PracticeError } from '@/lib/practice/server';
export const runtime = 'nodejs';

/** Return the student view of an authored question or a fresh generated variant. */
export async function POST(request: NextRequest) {
  try {
    const { db, user } = await authenticatedClient(request, 'practise');
    const body = (await request.json().catch(() => null)) ?? {};
    const { row } = await practiceQuestionForTarget(db, user.id, body);
    if (row.question_type !== GENERATED_PRACTICE_TYPE) {
      const question = authoredQuestion(row);
      if (!question) throw new PracticeError('This question has an invalid answer key.', 422);
      return Response.json({ question: question.view }, { headers: { 'Cache-Control': 'no-store' } });
    }
    const set = row.generator_config;
    if (!set) throw new PracticeError('This question template has no settings.', 422);
    const format = typeof body.format === 'string' && set.formats.includes(body.format) ? body.format : undefined;
    const question = await generatorsApi<Record<string, unknown>>('/question', {
      generator_id: set.generator_id, version: set.generator_version, difficulty: set.difficulty,
      settings: set.settings, formats: set.formats, format,
    });
    const { settings: _settings, generator_id: _g, generator_version: _v, seed: _s, ...view } = question;
    return Response.json({ question: view }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) { return failure(e, 'Could not load this quiz question.'); }
}
