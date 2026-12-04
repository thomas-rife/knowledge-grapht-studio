import { Icon } from "@/components/ui/icon";
import { questionTopicLabels } from "@/lib/practice/topics";
import { FORMAT_LABELS, type PracticeQuestionSummary } from "@/lib/practice/types";
import { localReviewDate } from "./course-exam-reviews";

export function PracticeQuestionRow({ question, topicLabels, showAttempts, onPractice }: {
  question: PracticeQuestionSummary;
  topicLabels: ReadonlyMap<string, string>;
  showAttempts: boolean;
  onPractice: () => void;
}) {
  const tags = questionTopicLabels(question, topicLabels);
  const { attempts } = question;
  const generated = question.kind === "generated";
  return (
    <li>
      <button className="exam-review-question" type="button" onClick={onPractice}>
        <span className="exam-review-question-copy">
          <strong>{question.title}</strong>
          {question.description && <span className="practice-panel-note">{question.description}</span>}
          {(!generated || tags.length > 0) && (
            <span className="exam-review-question-meta">
              {!generated && <span className="practice-panel-note">
                {question.type === "rearrange" ? FORMAT_LABELS.rearrange : FORMAT_LABELS.mcq}
              </span>}
              {tags.map((tag) => <span className="practice-style-chip" key={tag}>{tag}</span>)}
            </span>
          )}
          {showAttempts && (
            <span className="practice-panel-note">
              {attempts ? (
                <>
                  {attempts.correct} of {attempts.total} correct · Last: {attempts.lastCorrect ? "correct" : "incorrect"} on{" "}
                  <time dateTime={attempts.lastAnsweredAt}>{localReviewDate.format(new Date(attempts.lastAnsweredAt))}</time>
                </>
              ) : "No previous attempts"}
            </span>
          )}
        </span>
        <span className="exam-review-question-action">
          {generated && (
            <span className="exam-review-repeatable" role="img" aria-label="Unlimited practice"
              title="Each attempt uses new numbers so you can practice as much as you like.">
              <Icon name="infinity" size={16} />
            </span>
          )}
          Practice <Icon name="arrow" size={14} />
        </span>
      </button>
    </li>
  );
}
