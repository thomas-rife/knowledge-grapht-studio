"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import type { Rect } from "@xyflow/react";
import { courseRequest } from "@/lib/courses/client";
import { FOCUSED_GRAPH_MAX_FIT_ZOOM } from "@/lib/courses/focused-graph-layout";
import { lessonGraphSubset, type InstructorGraph } from "@/lib/courses/graph";
import { lessonMastery, topicMastery } from "@/lib/practice/mastery";
import { practiceTopics, rankPracticeTopics } from "@/lib/practice/topics";
import type { PracticeQuestionSummary } from "@/lib/practice/types";
import type { InstructorLesson, Lecture } from "@/lib/types";
import { Icon } from "@/components/ui/icon";
import { useFillToBottom } from "@/components/courses/course-study-view";
import { nextPracticeQuestion, PracticeDialog } from "./practice-dialog";
import { PracticeTopicList } from "./practice-topic-list";
import { PracticeTopicPanel } from "./practice-topic-panel";
import { ReviewMaterials } from "./review-materials";

// The Study map itself: same loading, background, layout, toolbar and draggable drops.
const InstructorGraphView = dynamic(
  () => import("@/components/courses/graph/instructor-graph").then((module) => module.InstructorGraphView),
  { ssr: false },
);

const graphSidePadding = 24;
const graphTopPadding = 58; // Leave room for the graph toolbar.
const graphBottomPadding = 24;
const graphFitPadding = {
  x: `${graphSidePadding}px`,
  top: `${graphTopPadding}px`,
  bottom: `${graphBottomPadding}px`,
} as const;

type LessonQuestions = { practice: PracticeQuestionSummary[]; attemptsAvailable: boolean };
type Run = { items: PracticeQuestionSummary[]; topicKey?: string; single?: boolean };
const noLessonTopics = "No topics are tagged on this lesson.";
const noTopicMaterials = "No lesson materials were added for this topic.";

export function PracticeLessonView({ courseId, lecture, instructorLesson }: {
  courseId: string;
  lecture: Lecture;
  instructorLesson: InstructorLesson;
}) {
  const [items, setItems] = useState<LessonQuestions | { error: string } | null>(null);
  const [revision, setRevision] = useState(0);
  const [graph, setGraph] = useState<InstructorGraph | null>(null);
  const [graphBounds, setGraphBounds] = useState<Rect | null>(null);
  const [run, setRun] = useState<Run | null>(null);
  const [hovered, setHovered] = useState<string | null>(null);
  const [graphHovered, setGraphHovered] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const body = useRef<HTMLDivElement>(null);
  const rows = useRef(new Map<string, HTMLLIElement>());
  useFillToBottom(body, true);

  useEffect(() => {
    let active = true;
    courseRequest(`/api/practice?lectureId=${encodeURIComponent(lecture.id)}`)
      .then((result: LessonQuestions) => { if (active) setItems(result); })
      .catch((error: unknown) => { if (active) setItems({ error: error instanceof Error ? error.message : "Could not load questions." }); });
    return () => { active = false; };
  }, [lecture.id, revision]);

  const data = items && "practice" in items ? items : null;
  const questions = data?.practice ?? null;
  const topics = useMemo(() => practiceTopics(instructorLesson, graph), [instructorLesson, graph]);
  const topicLabels = useMemo(() => new Map(
    graph?.nodes.map((node) => [node.id, node.data.label] as const) ??
    topics.flatMap(({ nodeId, label }) => nodeId === null ? [] : [[nodeId, label] as const]),
  ), [graph, topics]);
  const ownIds = useMemo(() => topics.flatMap((topic) => topic.nodeId ? [topic.nodeId] : []), [topics]);
  const visibleTopicIds = useMemo(
    () => graph && ownIds.length ? lessonGraphSubset(graph, ownIds).nodes.map((node) => node.id) : null,
    [graph, ownIds],
  );
  const mastery = useCallback((nodeId: string) => topicMastery(courseId, nodeId), [courseId]);
  const rankedTopics = useMemo(() => rankPracticeTopics(courseId, topics, questions), [courseId, topics, questions]);
  const activeTopic = rankedTopics.find((topic) => topic.key === selected);
  const overallMastery = lessonMastery(courseId, ownIds);
  const highlightedTopicId = hovered ?? activeTopic?.nodeId ?? null;
  const runTopic = rankedTopics.find((topic) => topic.key === run?.topicKey);
  const nextQuestion = run?.single ? nextPracticeQuestion(runTopic?.items ?? questions ?? [], run.items[0]?.id) : undefined;
  const graphContentWidth = graphBounds
    ? `min(calc((var(--practice-graph-height) - ${graphTopPadding + graphBottomPadding}px) * ${graphBounds.width / graphBounds.height}), ${graphBounds.width * FOCUSED_GRAPH_MAX_FIT_ZOOM}px)`
    : undefined;
  const graphWidth = graphContentWidth ? `calc(${graphContentWidth} + ${2 * graphSidePadding}px)` : undefined;

  // "Start practice" from the overview arrives with ?topic=<node>. Wait briefly for the map,
  // which supplies topic names that older questions are tagged with.
  const autoStarted = useRef(false);
  const [graphWaitOver, setGraphWaitOver] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setGraphWaitOver(true), 3000);
    return () => clearTimeout(timer);
  }, []);
  useEffect(() => {
    if (!questions || autoStarted.current || (!graph && !graphWaitOver && ownIds.length)) return;
    autoStarted.current = true;
    const params = new URLSearchParams(window.location.search);
    const requested = params.get("topic");
    if (!requested) return;
    params.delete("topic");
    window.history.replaceState(null, "", `${window.location.pathname}${params.toString() ? `?${params}` : ""}`);
    const topic = rankedTopics.find((item) => item.nodeId === requested);
    if (topic) setSelected(topic.key);
    if (topic?.items.length) setRun({ items: topic.items, topicKey: topic.key });
    else if (questions.length) setRun({ items: questions });
  }, [questions, rankedTopics, graph, graphWaitOver, ownIds.length]);

  const selectFromGraph = useCallback((nodeId: string) => {
    if (!ownIds.includes(nodeId)) return;
    setSelected(nodeId);
    rows.current.get(nodeId)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [ownIds]);

  return (
    <div className="practice-lesson practice-detail">
      <Link className="practice-back" href={`/courses/${courseId}?view=practice`}>
        <Icon name="arrow" size={14} style={{ transform: "rotate(180deg)" }} /> All practice
      </Link>

      <header className="practice-lesson-header">
        <h2>{lecture.title}</h2>
      </header>

      <div ref={body} className="practice-topic-layout practice-lesson-body" style={{ "--practice-graph-fit-width": graphWidth } as CSSProperties}>
        <div className="practice-lesson-graph">
          {ownIds.length ? (
            <InstructorGraphView
              courseId={courseId}
              onGraphLoaded={setGraph}
              topicMastery={mastery}
              visibleTopicIds={visibleTopicIds}
              lessonTopicIds={ownIds}
              highlightedTopicId={highlightedTopicId}
              onTopicHover={setGraphHovered}
              onTopicSelect={selectFromGraph}
              onLayoutBounds={setGraphBounds}
              fitPadding={graphFitPadding}
            />
          ) : (
            <p className="instructor-graph-message">This lesson isn’t linked to any graph topics yet.</p>
          )}
        </div>

        <PracticeTopicList
          topics={rankedTopics}
          selectedKey={activeTopic?.key}
          overallMastery={overallMastery}
          allQuestionCount={questions?.length ?? null}
          masteryLabel="Total lesson mastery"
          showCounts={questions !== null}
          emptyMessage={noLessonTopics}
          onSelect={setSelected}
          onHover={setHovered}
          highlightedId={graphHovered}
          onRow={(nodeId, row) => {
            if (row) rows.current.set(nodeId, row);
            else rows.current.delete(nodeId);
          }}
        />
        <PracticeTopicPanel
          topic={activeTopic}
          overallMastery={overallMastery}
          questions={items && "error" in items ? items : questions && (activeTopic?.items ?? questions)}
          emptyMessage={activeTopic ? undefined : "No questions in this lesson yet."}
          attemptsAvailable={data?.attemptsAvailable ?? false}
          topicLabels={topicLabels}
          materials={
            <>
              {activeTopic?.nodeId ? (
                <ReviewMaterials key={activeTopic.nodeId} courseId={courseId} topicId={activeTopic.nodeId} emptyMessage={noTopicMaterials} />
              ) : (
                <p className="practice-panel-message">
                  {activeTopic ? noTopicMaterials : "Select a topic to see its review materials."}
                </p>
              )}
              <Link className="practice-text-link lesson-material-link"
                href={`/courses/${courseId}?view=study&lecture=${lecture.id}#lesson-${lecture.id}`} scroll={false}>
                Add material to {lecture.title}
              </Link>
            </>
          }
          onPractice={(question) => setRun({ items: [question], topicKey: activeTopic?.key, single: true })}
          onStartQuiz={(items) => setRun({ items, topicKey: activeTopic?.key })}
        />
      </div>

      {run && (
        <PracticeDialog
          key={run.single ? run.items[0].id : "lesson-quiz"}
          target={{ lectureId: lecture.id }}
          title={lecture.title}
          items={run.items}
          heading={runTopic?.label}
          single={run.single}
          onPracticeAnother={nextQuestion ? () => setRun({ ...run, items: [nextQuestion] }) : undefined}
          onTakeFullQuiz={run.single && questions?.length ? () => setRun({ items: questions }) : undefined}
          onClose={() => {
            setRun(null);
            setRevision((current) => current + 1);
          }}
        />
      )}
    </div>
  );
}
