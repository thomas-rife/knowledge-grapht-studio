"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "@/components/ui/icon";
import { useFillToBottom } from "@/components/courses/course-study-view";
import { courseRequest } from "@/lib/courses/client";
import type { InstructorGraph } from "@/lib/courses/graph";
import { lessonMastery } from "@/lib/practice/mastery";
import { rankPracticeTopics } from "@/lib/practice/topics";
import type { ExamReview, PracticeQuestionSummary } from "@/lib/practice/types";
import { ExamReviewDates } from "./course-exam-reviews";
import { nextPracticeQuestion, PracticeDialog } from "./practice-dialog";
import { PracticeTopicList } from "./practice-topic-list";
import { PracticeTopicPanel } from "./practice-topic-panel";
import { ReviewMaterials } from "./review-materials";

type ReviewData = { review: ExamReview; questions: PracticeQuestionSummary[]; attemptsAvailable: boolean; topicTagsAvailable: boolean };
type Run = { questions: PracticeQuestionSummary[]; single?: boolean; topic?: string };

export function ExamReviewView({ courseId, reviewId }: { courseId: string; reviewId: string }) {
  const [result, setResult] = useState<ReviewData | { error: string } | null>(null);
  const [graph, setGraph] = useState<InstructorGraph | null>(null);
  const [run, setRun] = useState<Run | null>(null);
  const [revision, setRevision] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);
  const body = useRef<HTMLDivElement>(null);
  const data = result && "review" in result ? result : null;
  useFillToBottom(body, !!data);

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

  const topicLabels = useMemo(() => new Map(graph?.nodes.map((node) => [node.id, node.data.label])), [graph]);
  const topics = useMemo(() => rankPracticeTopics(
    courseId,
    [...new Set(data?.review.topicIds)].map((nodeId) => ({
      nodeId,
      label: topicLabels.get(nodeId) ?? "Unavailable topic",
    })),
    data?.topicTagsAvailable ? data.questions : null,
  ), [courseId, data, topicLabels]);
  const activeTopic = data?.topicTagsAvailable ? topics.find((topic) => topic.key === selected) : undefined;
  const overallMastery = data ? lessonMastery(courseId, data.review.topicIds) : null;
  const questions = activeTopic?.items ?? data?.questions ?? [];
  const nextQuestion = run?.single ? nextPracticeQuestion(questions, run.questions[0]?.id) : undefined;

  return (
    <div className="practice-lesson practice-detail">
      <Link className="practice-back" href={`/courses/${courseId}?view=practice`}>
        <Icon name="arrow" size={14} style={{ transform: "rotate(180deg)" }} /> All practice
      </Link>
      {!result && <p className="course-practice-status" role="status">Loading exam review…</p>}
      {result && "error" in result && <p className="course-practice-status course-practice-error" role="alert">{result.error}</p>}
      {data && (
        <>
          <header className="practice-lesson-header">
            <h2>{data.review.name}</h2>
            <ExamReviewDates examDate={data.review.examDate} updatedAt={data.review.updatedAt} />
          </header>
          <div ref={body} className="practice-topic-layout">
            <PracticeTopicList
              topics={topics}
              selectedKey={activeTopic?.key}
              overallMastery={overallMastery}
              allQuestionCount={data.questions.length}
              masteryLabel="Total review mastery"
              showCounts={data.topicTagsAvailable}
              emptyMessage="No topics are tagged on this review."
              canSelectTopics={data.topicTagsAvailable}
              onSelect={setSelected}
            />
            <PracticeTopicPanel
              topic={activeTopic}
              overallMastery={overallMastery}
              questions={questions}
              emptyMessage={activeTopic ? undefined : "No questions in this review yet."}
              attemptsAvailable={data.attemptsAvailable}
              topicTagsAvailable={data.topicTagsAvailable}
              topicLabels={topicLabels}
              materials={<ReviewMaterials courseId={courseId} reviewId={reviewId} emptyMessage="No materials were added for this review." />}
              onPractice={(question) => setRun({ questions: [question], single: true, topic: activeTopic?.label })}
              onStartQuiz={(items) => setRun({ questions: items, topic: activeTopic?.label })}
            />
          </div>
          {run && (
            <PracticeDialog
              key={run.single ? run.questions[0].id : "full-quiz"}
              target={{ courseId, reviewId }}
              title={data.review.name}
              items={run.questions}
              heading={run.topic}
              single={run.single}
              shuffle={!run.single}
              onPracticeAnother={nextQuestion ? () => setRun({ ...run, questions: [nextQuestion] }) : undefined}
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
