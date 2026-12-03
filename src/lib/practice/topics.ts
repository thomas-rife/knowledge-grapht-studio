import { lessonTopics, type InstructorGraph, type LessonTopic } from "@/lib/courses/graph";
import type { InstructorLesson } from "@/lib/types";
import { QUESTION_STYLES, type LessonQuizItem, type PracticeQuestionTopics, type QuestionStyle } from "./types";

/** A lesson's topics. Current labels come from the graph; without it, the stored IDs still work. */
export function practiceTopics(lesson: InstructorLesson, graph: InstructorGraph | null): LessonTopic[] {
  if (graph || !lesson.topic_node_ids?.length) return lessonTopics(lesson, graph);
  return [...new Set(lesson.topic_node_ids)].map((nodeId, index) => ({ nodeId, label: lesson.topics[index] ?? "Topic" }));
}

const normalized = (label: string) => label.trim().toLocaleLowerCase();

/** Questions tagged with a topic, by graph node ID or (for older authored questions) by label. */
export function questionsForTopic<T extends PracticeQuestionTopics>(items: T[], topic: LessonTopic) {
  const label = normalized(topic.label);
  return items.filter((item) =>
    (topic.nodeId !== null && item.topicIds.includes(topic.nodeId)) ||
    (label !== "" && item.topics.some((tagged) => normalized(tagged) === label)));
}

export function questionStyles(items: LessonQuizItem[]): QuestionStyle[] {
  const styles = new Set(items.flatMap((item) => item.formats.map((format) => QUESTION_STYLES[format])));
  return (["Quick", "Worked"] as const).filter((style) => styles.has(style));
}
