"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { courseRequest } from "@/lib/courses/client";
import { lessonGraphSubset, type InstructorGraph } from "@/lib/courses/graph";
import { lessonMastery, topicMastery } from "@/lib/practice/mastery";
import { practiceTopics, questionStyles, questionsForTopic } from "@/lib/practice/topics";
import type { LessonQuizItem } from "@/lib/practice/types";
import type { InstructorLesson, Lecture } from "@/lib/types";
import { Icon } from "@/components/ui/icon";
import { useFillToBottom } from "@/components/courses/course-study-view";
import { MasteryBar, PreviewBadge } from "./mastery-bar";
import { PracticeDialog } from "./practice-dialog";

// The Study map itself: same loading, background, layout, toolbar and draggable drops.
const InstructorGraphView = dynamic(
  () => import("@/components/courses/graph/instructor-graph").then((module) => module.InstructorGraphView),
  { ssr: false },
);

/** A quiz run: the whole lesson, or one topic (named from the live topic list). */
type Run = { items: LessonQuizItem[]; topicKey?: string };

export function PracticeLessonView({ courseId, lecture, instructorLesson }: {
  courseId: string;
  lecture: Lecture;
  instructorLesson: InstructorLesson;
}) {
  const [items, setItems] = useState<LessonQuizItem[] | { error: string } | null>(null);
  const [graph, setGraph] = useState<InstructorGraph | null>(null);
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
      .then((result: { practice: LessonQuizItem[] }) => { if (active) setItems(result.practice); })
      .catch((error: unknown) => { if (active) setItems({ error: error instanceof Error ? error.message : "Could not load questions." }); });
    return () => { active = false; };
  }, [lecture.id]);

  const questions = Array.isArray(items) ? items : null;
  const topics = useMemo(() => practiceTopics(instructorLesson, graph), [instructorLesson, graph]);
  const ownIds = useMemo(() => topics.flatMap((topic) => topic.nodeId ? [topic.nodeId] : []), [topics]);
  const visibleTopicIds = useMemo(
    () => graph && ownIds.length ? lessonGraphSubset(graph, ownIds).nodes.map((node) => node.id) : null,
    [graph, ownIds],
  );
  const mastery = useCallback((nodeId: string) => topicMastery(courseId, nodeId), [courseId]);
  const highlightedTopicId = hovered ?? selected;
  const activeRowId = graphHovered ?? highlightedTopicId;
  // For deciding what to practise: weakest topics first, unknown mastery last.
  const rankedTopics = useMemo(() => topics
    .map((topic) => ({
      ...topic,
      key: topic.nodeId ?? topic.label,
      mastery: topicMastery(courseId, topic.nodeId),
      items: questions ? questionsForTopic(questions, topic) : [],
    }))
    .sort((a, b) => (a.mastery ?? 2) - (b.mastery ?? 2)), [courseId, topics, questions]);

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
    setSelected(requested);
    if (topic?.items.length) setRun({ items: topic.items, topicKey: topic.key });
    else if (questions.length) setRun({ items: questions });
  }, [questions, rankedTopics, graph, graphWaitOver, ownIds.length]);

  const selectFromGraph = useCallback((nodeId: string) => {
    if (!ownIds.includes(nodeId)) return;
    setSelected((current) => current === nodeId ? null : nodeId);
    rows.current.get(nodeId)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [ownIds]);

  return (
    <div className="practice-lesson">
      <Link className="practice-back" href={`/courses/${courseId}?view=practice`}>
        <Icon name="arrow" size={14} style={{ transform: "rotate(180deg)" }} /> All practice
      </Link>

      <header className="practice-lesson-header">
        <h2>{lecture.title}</h2>
        <div className="practice-lesson-actions">
          <MasteryBar value={lessonMastery(courseId, ownIds)} label="Lesson mastery" />
          <button
            type="button"
            className="primary-button"
            disabled={!questions?.length}
            onClick={() => questions && setRun({ items: questions })}
          >
            Take quiz
          </button>
        </div>
      </header>

      <div ref={body} className="practice-lesson-body">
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
            />
          ) : (
            <p className="instructor-graph-message">This lesson isn’t linked to any graph topics yet.</p>
          )}
        </div>

        <section className="practice-topics" aria-labelledby="practice-topics-title">
          <div className="practice-section-heading">
            <h3 id="practice-topics-title">Topics</h3>
            <PreviewBadge />
          </div>
          {items && "error" in items && <p className="practice-panel-message" role="alert">{items.error}</p>}
          {rankedTopics.length ? (
            <ol className="practice-topic-list">
              {rankedTopics.map((topic) => {
                const styles = questionStyles(topic.items);
                return (
                  <li
                    key={topic.key}
                    ref={(row) => { if (topic.nodeId) { if (row) rows.current.set(topic.nodeId, row); else rows.current.delete(topic.nodeId); } }}
                    className={`practice-topic-row${topic.nodeId && activeRowId === topic.nodeId ? " is-active" : ""}`}
                    tabIndex={topic.nodeId ? 0 : undefined}
                    onMouseEnter={() => setHovered(topic.nodeId)}
                    onMouseLeave={() => setHovered(null)}
                    onFocus={() => setHovered(topic.nodeId)}
                    onBlur={() => setHovered(null)}
                    onClick={() => setSelected(topic.nodeId)}
                  >
                    <div className="practice-topic-main">
                      <span className="practice-topic-name">{topic.label}</span>
                      <MasteryBar value={topic.mastery} ariaLabel={`${topic.label} mastery`} />
                    </div>
                    <div className="practice-topic-styles">
                      {styles.map((style) => <span key={style} className="practice-style-chip">{style}</span>)}
                      {questions && !topic.items.length && <span className="practice-panel-note">No questions yet</span>}
                    </div>
                    {topic.items.length > 0 && (
                      <button
                        type="button"
                        className="primary-button practice-go"
                        aria-label={`Practice ${topic.label}`}
                        onClick={(event) => {
                          event.stopPropagation();
                          setRun({ items: topic.items, topicKey: topic.key });
                        }}
                      >
                        Go
                      </button>
                    )}
                  </li>
                );
              })}
            </ol>
          ) : (
            <p className="practice-panel-message">No topics are tagged on this lesson.</p>
          )}
        </section>
      </div>

      {run && (
        <PracticeDialog
          target={{ lectureId: lecture.id }}
          title={lecture.title}
          items={run.items}
          heading={run.topicKey ? rankedTopics.find((topic) => topic.key === run.topicKey)?.label : undefined}
          onClose={() => setRun(null)}
        />
      )}
    </div>
  );
}
