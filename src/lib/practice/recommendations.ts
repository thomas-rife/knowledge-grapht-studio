// Practice overview scaffolding.
//
// PREVIEW ONLY: the recommendation will come from the causal review API
// (knowledge-grapht-ciapi via the backend's recommendation snapshots), which
// ranks topics by impact and returns questions tagged with the top topic.
import type { LessonTopic } from "@/lib/courses/graph";
import type { Lecture } from "@/lib/types";
import { topicMastery } from "./mastery";

export type PracticeLessonSummary = { lecture: Lecture; topics: LessonTopic[] };

export type PracticeRecommendation = {
  source: "preview";
  topic: LessonTopic;
  /** Causal impact score from 0 to 1: how much practicing this topic is predicted to help. */
  impact: number;
  mastery: number | null;
  lecture: Lecture;
};

export function previewRecommendation(courseId: string, lessons: PracticeLessonSummary[]): PracticeRecommendation | null {
  let best: { lesson: PracticeLessonSummary; topic: LessonTopic; mastery: number } | null = null;
  for (const lesson of lessons) {
    for (const topic of lesson.topics) {
      const mastery = topicMastery(courseId, topic.nodeId);
      if (mastery !== null && (!best || mastery < best.mastery)) best = { lesson, topic, mastery };
    }
  }
  if (!best) return null;
  return {
    source: "preview",
    topic: best.topic,
    impact: Math.min(0.98, 1.1 - best.mastery),
    mastery: best.mastery,
    lecture: best.lesson.lecture,
  };
}
