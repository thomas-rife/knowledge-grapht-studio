"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { courseRequest } from "@/lib/courses/client";
import type { InstructorGraph } from "@/lib/courses/graph";
import type { InstructorLesson, Lecture } from "@/lib/types";
import { averageMastery, lessonMastery, topicMastery } from "@/lib/practice/mastery";
import { previewRecommendation, type PracticeLessonSummary } from "@/lib/practice/recommendations";
import { practiceTopics } from "@/lib/practice/topics";
import { formatLessonDate, isUpcomingLesson } from "@/lib/lesson-dates";
import { CourseExamReviews } from "./course-exam-reviews";
import { MasteryBar, PreviewBadge } from "./mastery-bar";

export function practiceLessonHref(courseId: string, lectureId: string, topicId?: string | null) {
  return `/courses/${courseId}/practice/${lectureId}${topicId ? `?topic=${encodeURIComponent(topicId)}` : ""}`;
}

export function CoursePracticeView({ courseId, lectures, instructorLessons }: {
  courseId: string;
  lectures: Lecture[];
  instructorLessons: InstructorLesson[];
}) {
  const [graph, setGraph] = useState<InstructorGraph | null>(null);

  useEffect(() => {
    let active = true;
    // The graph only refreshes topic labels; practice works without it.
    courseRequest(`/api/courses/${courseId}/graph`)
      .then((result: { graph: InstructorGraph | null }) => { if (active) setGraph(result.graph); })
      .catch(() => {});
    return () => { active = false; };
  }, [courseId]);

  const lessons = useMemo<PracticeLessonSummary[]>(() => lectures.flatMap((lecture) => {
    const lesson = instructorLessons.find((item) => item.lecture_id === lecture.id);
    return lesson ? [{ lecture, topics: practiceTopics(lesson, graph) }] : [];
  }), [lectures, instructorLessons, graph]);

  const topicIds = (lesson: PracticeLessonSummary) => lesson.topics.flatMap((topic) => topic.nodeId ? [topic.nodeId] : []);
  // Don't recommend topics from lessons that haven't happened yet.
  const recommendation = previewRecommendation(courseId, lessons.filter(({ lecture }) => !isUpcomingLesson(lecture.lecture_date)));
  const relatedLessons = recommendation
    ? lessons.filter(({ topics }) => topics.some(({ nodeId }) => nodeId === recommendation.topic.nodeId))
    : [];
  const courseMastery = averageMastery([...new Set(lessons.flatMap(topicIds))].map((id) => topicMastery(courseId, id)));

  return (
    <div className="practice-home">
      <section className="practice-section" aria-labelledby="practice-overview-title">
        <div className="practice-section-heading">
          <h2 id="practice-overview-title">Overview</h2>
          <PreviewBadge />
          <div className="practice-heading-mastery"><MasteryBar value={courseMastery} label="Course mastery" /></div>
        </div>
        <article className="practice-recommendation">
          <div>
            <p className="practice-kicker">Recommended focus</p>
            {recommendation ? (
              <>
                <h3>{recommendation.topic.label}</h3>
                <p className="practice-recommendation-reason">{relatedLessons.map(({ lecture }) => lecture.title).join(" · ")}</p>
                <p className="practice-recommendation-reason">Unlocks the most of your course map.</p>
              </>
            ) : (
              <p className="practice-recommendation-reason">Recommendations appear once lessons are linked to graph topics.</p>
            )}
          </div>
          {recommendation && (
            <div className="practice-recommendation-actions">
              <Link className="primary-button" href={practiceLessonHref(courseId, recommendation.lecture.id, recommendation.topic.nodeId)}>Start practice</Link>
              <Link className="practice-text-link" href={practiceLessonHref(courseId, recommendation.lecture.id)}>Open lesson</Link>
            </div>
          )}
        </article>
      </section>

      <section className="practice-section" aria-labelledby="practice-lessons-title">
        <div className="practice-section-heading"><h2 id="practice-lessons-title">Course lessons</h2></div>
        {lessons.length ? (
          <ul className="course-practice-cards">
            {lessons.map((lesson) => {
              const upcoming = isUpcomingLesson(lesson.lecture.lecture_date);
              return (
                <li key={lesson.lecture.id}>
                  <Link className={`course-practice-card${upcoming ? " is-upcoming" : ""}`} href={practiceLessonHref(courseId, lesson.lecture.id)}>
                    <span className="practice-lesson-date">
                      {upcoming && "Upcoming · "}<time dateTime={lesson.lecture.lecture_date}>{formatLessonDate(lesson.lecture.lecture_date)}</time>
                    </span>
                    <h3 title={lesson.lecture.title}>{lesson.lecture.title}</h3>
                    {!upcoming && <MasteryBar value={lessonMastery(courseId, topicIds(lesson))} ariaLabel={`${lesson.lecture.title} mastery`} />}
                  </Link>
                </li>
              );
            })}
          </ul>
        ) : <p className="course-practice-status">Your instructor hasn’t published any lessons for this course yet.</p>}
      </section>

      <CourseExamReviews courseId={courseId} />
    </div>
  );
}
