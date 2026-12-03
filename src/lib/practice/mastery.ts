// Topic mastery for the Practice tab.
//
// PREVIEW ONLY: these are stable sample values so the layout can be reviewed.
// Replace `topicMastery` with the backend's per-topic progress (derived from
// student_question_answers / leitner_schedule) once that endpoint is available.
// Every caller goes through this module, so that is the only change needed.

export const MASTERY_SOURCE: "preview" | "backend" = "preview";

function hash(text: string) {
  let value = 2166136261;
  for (let index = 0; index < text.length; index++) {
    value ^= text.charCodeAt(index);
    value = Math.imul(value, 16777619);
  }
  return value >>> 0;
}

/** Mastery from 0 to 1 for one graph topic, or null when there is no data. */
export function topicMastery(courseId: string, nodeId: string | null): number | null {
  if (!nodeId) return null;
  return 0.12 + (hash(`${courseId}:${nodeId}`) % 1000) / 1000 * 0.83;
}

export function averageMastery(values: (number | null)[]): number | null {
  const known = values.filter((value): value is number => value !== null);
  return known.length ? known.reduce((sum, value) => sum + value, 0) / known.length : null;
}

export function lessonMastery(courseId: string, topicIds: string[]) {
  return averageMastery(topicIds.map((id) => topicMastery(courseId, id)));
}
