"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Icon } from "@/components/ui/icon";
import { courseRequest } from "@/lib/courses/client";
import type { InstructorGraph } from "@/lib/courses/graph";
import { lessonMastery, topicMastery } from "@/lib/practice/mastery";
import { questionsForTopic } from "@/lib/practice/topics";
import { FORMAT_LABELS, type ExamReview, type ExamReviewQuestion } from "@/lib/practice/types";
import { ExamReviewDates, localReviewDate } from "./course-exam-reviews";
import { MasteryBar, PreviewBadge } from "./mastery-bar";
import { PracticeDialog } from "./practice-dialog";

type ReviewData = { review: ExamReview; questions: ExamReviewQuestion[]; attemptsAvailable: boolean; topicTagsAvailable: boolean };
type Run = { questions: ExamReviewQuestion[]; single?: boolean };

export function ExamReviewView({ courseId, reviewId }: { courseId: string; reviewId: string }) {
  const [result, setResult] = useState<ReviewData | { error: string } | null>(null);
  const [graph, setGraph] = useState<InstructorGraph | null>(null);
  const [run, setRun] = useState<Run | null>(null);
  const [revision, setRevision] = useState(0);
  const [hoveredTopicId, setHoveredTopicId] = useState<string | null>(null);
  const [focusedTopicId, setFocusedTopicId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    courseRequest(`/api/practice/reviews?courseId=${encodeURIComponent(courseId)}&reviewId=${encodeURIComponent(reviewId)}`)
      .then((data: ReviewData) => { if (active) setResult(data); })
      .catch((error: Error) => { if (active) setResult({ error: error.message }); });
    return () => { active = false; };
  }, [courseId, reviewId, revision]);

  useEffect(() => {
    let active = true;
    courseRequest(`/api/courses/${courseId}/graph`)
      .then(({ graph }: { graph: InstructorGraph | null }) => { if (active) setGraph(graph); })
      .catch(() => {});
    return () => { active = false; };
  }, [courseId]);

  const data = result && "review" in result ? result : null;
  const currentQuestionIndex = run?.single && data
    ? data.questions.findIndex((question) => question.id === run.questions[0]?.id)
    : -1;
  const nextQuestion = data && currentQuestionIndex >= 0 && data.questions.length > 1
    ? data.questions[(currentQuestionIndex + 1) % data.questions.length]
    : null;
  const topicLabels = new Map(graph?.nodes.map((node) => [node.id, node.data.label]));
  const activeTopicId = hoveredTopicId ?? focusedTopicId;
  const highlightedQuestions = data && activeTopicId
    ? new Set(questionsForTopic(data.questions, {
      nodeId: activeTopicId,
      label: topicLabels.get(activeTopicId) ?? "",
    }).map(({ id }) => id))
    : null;
  const topics = [...new Set(data?.review.topicIds)].map((id) => ({
    id,
    label: topicLabels.get(id) ?? "Unavailable topic",
    mastery: topicMastery(courseId, id),
  })).sort((a, b) => (a.mastery ?? 2) - (b.mastery ?? 2));

  return (
    <div className="practice-lesson">
      <Link className="practice-back" href={`/courses/${courseId}?view=practice`}>
        <Icon name="arrow" size={14} style={{ transform: "rotate(180deg)" }} /> All practice
      </Link>
      {!result && <p className="course-practice-status" role="status">Loading exam review…</p>}
      {result && "error" in result && <p className="course-practice-status course-practice-error" role="alert">{result.error}</p>}
      {data && (
        <>
          <header className="practice-lesson-header">
            <div>
              <h2>{data.review.name}</h2>
              <ExamReviewDates examDate={data.review.examDate} updatedAt={data.review.updatedAt} />
            </div>
            <div className="practice-lesson-actions">
              <MasteryBar value={lessonMastery(courseId, data.review.topicIds)} label="Review mastery" />
              <button type="button" className="primary-button" disabled={!data.questions.length}
                onClick={() => setRun({ questions: data.questions })}>
                Start practice
              </button>
            </div>
          </header>
          <div className="exam-review-layout">
            <section className="practice-topics" aria-labelledby="exam-review-questions-title">
              <div className="practice-section-heading"><h3 id="exam-review-questions-title">Questions</h3></div>
              {!data.attemptsAvailable && <p className="practice-panel-note">Previous attempts are temporarily unavailable.</p>}
              {!data.topicTagsAvailable && <p className="practice-panel-note">Question topic tags are temporarily unavailable.</p>}
              {data.questions.length ? (
                <ol className="exam-review-questions">
                  {data.questions.map((question) => {
                    const currentLabels = question.topicIds.flatMap((id) => topicLabels.get(id) ?? []);
                    const labels = currentLabels.length && currentLabels.length === question.topicIds.length
                      ? currentLabels
                      : question.topics.length ? question.topics : currentLabels;
                    const tags = [...new Set(labels.map((label) => label.trim()).filter(Boolean))];
                    return (
                      <li key={question.id}>
                        <button className={`exam-review-question${highlightedQuestions?.has(question.id) ? " is-highlighted" : ""}`} type="button"
                          onClick={() => setRun({ questions: [question], single: true })}>
                          <span className="exam-review-question-copy">
                            <strong>{question.title}</strong>
                            {question.description && <span className="practice-panel-note">{question.description}</span>}
                            <span className="exam-review-question-meta">
                              <span className="practice-panel-note">
                                {question.kind === "generated" ? "Generated template" : question.type === "rearrange" ? FORMAT_LABELS.rearrange : FORMAT_LABELS.mcq}
                              </span>
                              {tags.map((tag) => <span className="practice-style-chip" key={tag}>{tag}</span>)}
                            </span>
                            {data.attemptsAvailable && (
                              <span className="practice-panel-note">
                                {question.attempts ? (
                                  <>
                                    {question.attempts.correct} of {question.attempts.total} correct · Last: {question.attempts.lastCorrect ? "correct" : "incorrect"} on{" "}
                                    <time dateTime={question.attempts.lastAnsweredAt}>{localReviewDate.format(new Date(question.attempts.lastAnsweredAt))}</time>
                                  </>
                                ) : "No previous attempts"}
                              </span>
                            )}
                          </span>
                          <span className="exam-review-question-action">Practice <Icon name="arrow" size={14} /></span>
                        </button>
                      </li>
                    );
                  })}
                </ol>
              ) : <p className="practice-panel-note">No questions in this review yet.</p>}
            </section>
            <section className="practice-topics" aria-labelledby="exam-review-topics-title">
              <div className="practice-section-heading">
                <h3 id="exam-review-topics-title">Topic mastery</h3>
                <PreviewBadge />
              </div>
              <ul className="exam-review-mastery-list">
                {topics.map((topic) => (
                  <li
                    key={topic.id}
                    tabIndex={0}
                    onMouseEnter={() => setHoveredTopicId(topic.id)}
                    onMouseLeave={() => setHoveredTopicId(null)}
                    onFocus={() => setFocusedTopicId(topic.id)}
                    onBlur={() => setFocusedTopicId(null)}
                  >
                    <MasteryBar value={topic.mastery} label={topic.label} />
                  </li>
                ))}
              </ul>
            </section>
          </div>
          {run && (
            <PracticeDialog
              key={run.single ? run.questions[0].id : "full-quiz"}
              target={{ courseId, reviewId }}
              title={data.review.name}
              items={run.questions}
              single={run.single}
              shuffle={!run.single}
              onPracticeAnother={nextQuestion ? () => setRun({ questions: [nextQuestion], single: true }) : undefined}
              onTakeFullQuiz={() => setRun({ questions: data.questions })}
              onClose={() => {
                setRun(null);
                setRevision((current) => current + 1);
              }}
            />
          )}
        </>
      )}
    </div>
  );
}
