import type { PracticeQuestion, RearrangePrompt } from './types';

export type AuthoredQuestionRow = {
  question_type: string;
  prompt: string;
  snippet: string | null;
  answer_options: string[];
  answer: string;
  image_url: string | null;
};

function legacyRearrange(options: string[]): RearrangePrompt | null {
  for (const option of options) {
    try {
      const view = JSON.parse(option)?.studentView?.[0];
      if (Array.isArray(view?.problem) && view.problem.includes(null) &&
          view.problem.every((part: unknown) => part === null || typeof part === 'string') &&
          Array.isArray(view.tokens) && view.tokens.every((token: unknown) => typeof token === 'string')) {
        return { parts: view.problem, tokens: view.tokens };
      }
    } catch { /* Other entries in a legacy options array may be plain text. */ }
  }
  return null;
}

export function authoredQuestion(row: AuthoredQuestionRow) {
  const view: PracticeQuestion = {
    format: 'mcq', prompt: row.prompt, code: row.snippet,
    image_url: row.image_url, language: null, diagram_svg: null, tables: [],
    options: row.answer_options, blanks: null,
  };

  if (row.question_type === 'rearrange') {
    const parts = (row.snippet ?? '').split('{{blank}}');
    const usesChoice = parts.length === 2;
    const rearrange = usesChoice
      ? { parts: [parts[0], null, parts[1]], tokens: row.answer_options }
      : legacyRearrange(row.answer_options);
    if (!rearrange) return null;
    return {
      view: { ...view, format: 'rearrange' as const, options: null, rearrange,
        code: usesChoice || row.snippet === row.answer ? null : row.snippet },
      answer: row.answer,
      usesChoice,
    };
  }

  const optionIndex = /^option([1-9]\d*)$/.exec(row.answer);
  const answer = row.answer_options.includes(row.answer) ? row.answer
    : optionIndex ? row.answer_options[Number(optionIndex[1]) - 1] : undefined;
  return answer === undefined ? null : { view, answer, usesChoice: false };
}

export function authoredResponse(question: NonNullable<ReturnType<typeof authoredQuestion>>, response: string | undefined, selections: unknown) {
  const { rearrange, options } = question.view;
  if (!rearrange) return response !== undefined && options?.includes(response) ? response : null;

  const blankCount = rearrange.parts.filter((part) => part === null).length;
  if (!Array.isArray(selections) || selections.length !== blankCount || new Set(selections).size !== blankCount) return null;
  if (selections.some((index) => !Number.isInteger(index) || index < 0 || index >= rearrange.tokens.length)) return null;

  if (question.usesChoice) return rearrange.tokens[selections[0]];
  let blank = 0;
  return rearrange.parts.map((part) => part ?? rearrange.tokens[selections[blank++]]).join('');
}
