import { lessonTopics, type InstructorGraph, type LessonTopic } from "@/lib/courses/graph";
import type { InstructorLesson } from "@/lib/types";
import { topicMastery } from "./mastery";
import type { PracticeQuestionSummary, PracticeQuestionTopics } from "./types";

export type RankedPracticeTopic = LessonTopic & {
  key: string;
  mastery: number | null;
  items: PracticeQuestionSummary[];
};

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

export function rankPracticeTopics(courseId: string, topics: LessonTopic[], questions: PracticeQuestionSummary[] | null): RankedPracticeTopic[] {
  return topics.map((topic) => ({
    ...topic,
    key: topic.nodeId ?? topic.label,
    mastery: topicMastery(courseId, topic.nodeId),
    items: questions ? questionsForTopic(questions, topic) : [],
  })).sort((a, b) => (a.mastery ?? 2) - (b.mastery ?? 2));
}

export function questionTopicLabels(question: PracticeQuestionTopics, labels: ReadonlyMap<string, string>) {
  const current = question.topicIds.flatMap((id) => labels.get(id) ?? []);
  const tags = current.length && current.length === question.topicIds.length
    ? current
    : question.topics.length ? question.topics : current;
  return [...new Set(tags.map((label) => label.trim()).filter(Boolean))];
}
