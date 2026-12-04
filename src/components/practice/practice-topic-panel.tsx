"use client";

import { useId, useState, type ReactNode } from "react";
import type { RankedPracticeTopic } from "@/lib/practice/topics";
import type { PracticeQuestionSummary } from "@/lib/practice/types";
import { PracticeQuestionRow } from "./practice-question-row";

const tabs = [
  { id: "questions", label: "Questions" },
  { id: "materials", label: "Review materials" },
] as const;

export function PracticeTopicPanel({
  topic, overallMastery, questions, attemptsAvailable, topicLabels, topicTagsAvailable = true,
  emptyMessage = "No questions have been added for this topic yet.",
  materials, onPractice, onStartQuiz,
}: {
  topic?: RankedPracticeTopic;
  overallMastery: number | null;
  questions: PracticeQuestionSummary[] | { error: string } | null;
  attemptsAvailable: boolean;
  topicLabels: ReadonlyMap<string, string>;
  topicTagsAvailable?: boolean;
  emptyMessage?: string;
  materials: ReactNode;
  onPractice: (question: PracticeQuestionSummary) => void;
  onStartQuiz: (questions: PracticeQuestionSummary[]) => void;
}) {
  const [tab, setTab] = useState<(typeof tabs)[number]["id"]>("questions");
  const id = useId();
  const mastery = topic ? topic.mastery : overallMastery;
  const title = topic?.label ?? "All Topics";
  const practiceLabel = `Practice ${topic?.label ?? "all topics"}`;
  return (
    <section className="practice-topics practice-topic-panel" aria-label="Topic details">
      <div className="practice-topic-panel-heading">
        <h3 className="practice-topic-panel-title">
          <span className="practice-topic-panel-name" title={title}>{title}</span>
          {mastery !== null && <span className="practice-topic-mastery">{Math.round(mastery * 100)}% mastery</span>}
        </h3>
        {Array.isArray(questions) && questions.length > 0 && (
          <button type="button" className="primary-button" disabled={tab !== "questions"} title={practiceLabel}
            onClick={() => onStartQuiz(questions)}>
            <span>{practiceLabel}</span>
          </button>
        )}
      </div>
      <div className="practice-topic-tabs" role="tablist" aria-label="Topic details">
        {tabs.map(({ id: name, label }, index) => (
          <button key={name} id={`${id}-${name}-tab`} type="button" role="tab"
            aria-selected={tab === name} aria-controls={`${id}-${name}-panel`} tabIndex={tab === name ? 0 : -1}
            onClick={() => setTab(name)}
            onKeyDown={(event) => {
              let next: number;
              switch (event.key) {
                case "ArrowLeft":
                case "ArrowRight": next = 1 - index; break;
                case "Home": next = 0; break;
                case "End": next = 1; break;
                default: return;
              }
              event.preventDefault();
              const nextTab = tabs[next].id;
              setTab(nextTab);
              document.getElementById(`${id}-${nextTab}-tab`)?.focus();
            }}>
            {label}
          </button>
        ))}
      </div>
      <div className="practice-topic-tab-panel practice-topic-questions-panel" id={`${id}-questions-panel`} role="tabpanel"
        aria-labelledby={`${id}-questions-tab`} hidden={tab !== "questions"} tabIndex={0}>
        <div className="practice-topic-questions-content" key={topic?.key}>
          {!topicTagsAvailable && <p className="practice-panel-note">Question topic tags are temporarily unavailable.</p>}
          {!questions ? (
            <p className="practice-panel-message" role="status">Loading questions…</p>
          ) : "error" in questions ? (
            <p className="practice-panel-message" role="alert">{questions.error}</p>
          ) : questions.length ? (
            <>
              {!attemptsAvailable && <p className="practice-panel-note">Previous attempts are temporarily unavailable.</p>}
              <ol className="exam-review-questions">
                {questions.map((question) => (
                  <PracticeQuestionRow key={question.id} question={question} topicLabels={topicLabels}
                    showAttempts={attemptsAvailable} onPractice={() => onPractice(question)} />
                ))}
              </ol>
            </>
          ) : <p className="practice-panel-message">{emptyMessage}</p>}
        </div>
      </div>
      <div className="practice-topic-tab-panel" id={`${id}-materials-panel`} role="tabpanel"
        aria-labelledby={`${id}-materials-tab`} hidden={tab !== "materials"} tabIndex={0}>
        {tab === "materials" && materials}
      </div>
    </section>
  );
}
