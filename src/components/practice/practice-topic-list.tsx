import { useId } from "react";
import type { RankedPracticeTopic } from "@/lib/practice/topics";
import { MasteryBar, PreviewBadge } from "./mastery-bar";

export function PracticeTopicList({
  topics, selectedKey, overallMastery, allQuestionCount, masteryLabel, showCounts, emptyMessage, canSelectTopics = true,
  onSelect, onHover, highlightedId, onRow,
}: {
  topics: RankedPracticeTopic[];
  selectedKey?: string;
  overallMastery: number | null;
  allQuestionCount: number | null;
  masteryLabel: string;
  showCounts: boolean;
  emptyMessage: string;
  canSelectTopics?: boolean;
  onSelect: (key: string | null) => void;
  onHover?: (nodeId: string | null) => void;
  highlightedId?: string | null;
  onRow?: (nodeId: string, row: HTMLLIElement | null) => void;
}) {
  const titleId = useId();
  const allSelected = selectedKey === undefined;
  return (
    <section className="practice-topics practice-topic-sidebar" aria-labelledby={titleId}>
      <div className="practice-section-heading">
        <h3 id={titleId}>Topics</h3>
        <PreviewBadge />
      </div>
      <div className="practice-all-topics">
        <div className={`practice-topic-row${allSelected ? " is-selected" : ""}`}>
          <button type="button" className="practice-topic-main" aria-pressed={allSelected}
            onClick={() => onSelect(null)}>
            <MasteryBar value={overallMastery} ariaLabel={masteryLabel}
              label={<>All Topics{allQuestionCount !== null && <span className="practice-topic-question-count"> ({allQuestionCount})</span>}</>} />
            <span className="practice-overall-mastery-label">{masteryLabel}</span>
          </button>
        </div>
      </div>
      {topics.length ? (
        <ol className="practice-topic-list">
          {topics.map(({ key, nodeId, label, mastery, items }) => (
            <li
              key={key}
              ref={onRow && nodeId ? (row) => onRow(nodeId, row) : undefined}
              className={`practice-topic-row${key === selectedKey ? " is-selected" : ""}${nodeId && highlightedId === nodeId ? " is-active" : ""}`}
              onMouseEnter={onHover ? () => onHover(nodeId) : undefined}
              onMouseLeave={onHover ? () => onHover(null) : undefined}
            >
              <button type="button" className="practice-topic-main" aria-pressed={key === selectedKey}
                disabled={!canSelectTopics} onClick={() => onSelect(key)}>
                <MasteryBar value={mastery} ariaLabel={`${label} mastery`}
                  label={<>{label}{showCounts && <span className="practice-topic-question-count"> ({items.length})</span>}</>} />
              </button>
            </li>
          ))}
        </ol>
      ) : <p className="practice-panel-message">{emptyMessage}</p>}
    </section>
  );
}
