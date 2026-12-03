export type QuestionFormat = 'mcq' | 'rearrange' | 'fill_blank' | 'steps' | 'code';
export type Difficulty = 'easy' | 'medium' | 'hard';
export const FORMAT_LABELS: Record<QuestionFormat, string> = {
  mcq: 'Multiple choice', rearrange: 'Rearrange', fill_blank: 'Fill in the blank', steps: 'Step by step', code: 'Write code',
};
export type PracticeListItem = { id: number; title: string };
export type PracticeQuizItem = PracticeListItem & { kind: 'authored' | 'generated' };
export type PracticeTarget = { lectureId: string } | { courseId: string; reviewId: string };
export type ExamReview = {
  id: string;
  name: string;
  examDate: string;
  updatedAt: string;
  topicIds: string[];
};
export type PracticeAttemptSummary = {
  total: number;
  correct: number;
  lastAnsweredAt: string;
  lastCorrect: boolean;
};
export type PracticeQuestionTopics = {
  /** Graph node IDs from the class link; authored questions may only have topic labels. */
  topicIds: string[];
  topics: string[];
};
export type ExamReviewQuestion = PracticeQuizItem & PracticeQuestionTopics & {
  type: string;
  attempts: PracticeAttemptSummary | null;
  description: string | null;
};
export type CoursePracticeLesson = { lessonId: number; itemCount: number };
export type LessonQuizItem = PracticeQuizItem & PracticeQuestionTopics & { formats: QuestionFormat[] };
export type QuestionStyle = 'Quick' | 'Worked';
/** Quick: pick or type an answer. Worked: show the steps or write code. */
export const QUESTION_STYLES: Record<QuestionFormat, QuestionStyle> = {
  mcq: 'Quick', rearrange: 'Quick', fill_blank: 'Quick', steps: 'Worked', code: 'Worked',
};
export type QuestionTable = { title: string; columns: string[]; rows: string[][] };
export type RearrangePrompt = { parts: (string | null)[]; tokens: string[] };
export type PracticeQuestion = {
  token?: string; format: QuestionFormat; prompt: string;
  code: string | null; language: string | null; diagram_svg: string | null; tables: QuestionTable[];
  options: string[] | null; blanks: string[] | null;
  image_url?: string | null; rearrange?: RearrangePrompt;
};
export type WorkedStep = { label: string; work: string; value: string | null };
export type TestRow = { input?: unknown[]; expected?: unknown; got?: unknown; passed?: boolean; error?: string };
export type PracticeResult = {
  correct: boolean; answer: string; steps: WorkedStep[]; misconception: string | null; misconception_text: string | null;
  step_correct?: boolean[]; step_answers?: string[]; tests?: TestRow[];
};
