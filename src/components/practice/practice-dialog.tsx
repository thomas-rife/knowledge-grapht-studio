"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { supabase } from "@/lib/supabase";
import { FORMAT_LABELS, type PracticeQuizItem, type PracticeQuestion, type PracticeResult, type PracticeTarget } from "@/lib/practice/types";

async function practiceFetch<T>(path: string, body?: unknown): Promise<T> {
  const { data } = (await supabase?.auth.getSession()) ?? { data: { session: null } };
  if (!data.session) throw new Error("Sign in to practise.");
  const response = await fetch(path, {
    method: body === undefined ? "GET" : "POST",
    headers: { Authorization: `Bearer ${data.session.access_token}`, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: "no-store",
  });
  const json = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(json.error || "Something went wrong.");
  return json as T;
}

function shuffledQuestions(items: PracticeQuizItem[]) {
  const shuffled = [...items];
  for (let index = shuffled.length - 1; index > 0; index--) {
    const other = Math.floor(Math.random() * (index + 1));
    [shuffled[index], shuffled[other]] = [shuffled[other], shuffled[index]];
  }
  return shuffled;
}

export function nextPracticeQuestion<T extends PracticeQuizItem>(items: T[], currentId: number | undefined) {
  if (currentId === undefined || items.length < 2) return undefined;
  const index = items.findIndex(({ id }) => id === currentId);
  return index < 0 ? undefined : items[(index + 1) % items.length];
}

export function PracticeDialog({ target, title, items, single = false, shuffle = false, heading, onPracticeAnother, onTakeFullQuiz, onClose }: {
  target: PracticeTarget;
  title: string;
  items: PracticeQuizItem[];
  single?: boolean;
  shuffle?: boolean;
  /** Names a topic practice run; defaults to the lesson quiz. */
  heading?: string;
  onPracticeAnother?: () => void;
  onTakeFullQuiz?: () => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [orderedItems, setOrderedItems] = useState(() => shuffle ? shuffledQuestions(items) : items);
  const [position, setPosition] = useState(0);
  const [score, setScore] = useState({ right: 0, total: 0 });

  useEffect(() => { dialog.current?.showModal(); }, []);

  const [attempt, setAttempt] = useState(0);
  const active = orderedItems[position];
  const total = orderedItems.length;
  const complete = !single && total > 0 && position === total;

  function restart() {
    setScore({ right: 0, total: 0 });
    setPosition(0);
    if (shuffle) setOrderedItems(shuffledQuestions(items));
    setAttempt((value) => value + 1);
  }

  return (
    <dialog ref={dialog} className="practice-dialog" onClose={onClose} aria-labelledby="practice-title">
      <header className="practice-header">
        <div>
          <h2 id="practice-title">Practice {heading ?? title}</h2>
          {active && !single && <p className="practice-muted" aria-live="polite">Question {position + 1} of {total}</p>}
        </div>
        <div className="practice-header-actions">
          {active && !single && score.total > 0 && <span className="practice-score" aria-live="polite">{score.right} / {score.total} correct</span>}
          <button type="button" className="practice-secondary" onClick={onClose}>Close</button>
        </div>
      </header>
      {total === 0 && <p className="practice-muted">No questions are available for this quiz.</p>}
      {active && <PracticeRunner key={`${attempt}:${active.id}`} target={target} item={active}
        isLast={position === total - 1}
        singleQuestionActions={single ? (
          <>
            {onTakeFullQuiz && (
              <button type="button" className="practice-secondary" onClick={onTakeFullQuiz}>Take the full quiz</button>
            )}
            {active.kind === "generated" ? (
              <button type="button" className="practice-primary" onClick={restart}>Generate another problem</button>
            ) : onPracticeAnother && (
              <button type="button" className="practice-primary" onClick={onPracticeAnother}>Practice another question</button>
            )}
          </>
        ) : undefined}
        onAdvance={() => setPosition(position + 1)}
        onMarked={(ok) => setScore((s) => ({ right: s.right + (ok ? 1 : 0), total: s.total + 1 }))} />}
      {complete && <div className="practice-body">
        <h3 className="practice-verdict">{heading ? "Practice complete" : "Quiz complete"}</h3>
        <p role="status">You answered {score.total} of {total} questions. {score.right} correct.</p>
        <div className="practice-footer">
          <button type="button" className="practice-primary" onClick={restart}>{heading ? "Practice again" : "Take quiz again"}</button>
        </div>
      </div>}
    </dialog>
  );
}

function PracticeRunner({ target, item, isLast, singleQuestionActions, onAdvance, onMarked }: {
  target: PracticeTarget;
  item: PracticeQuizItem;
  isLast: boolean;
  singleQuestionActions?: ReactNode;
  onAdvance: () => void;
  onMarked: (correct: boolean) => void;
}) {
  const lectureId = "lectureId" in target ? target.lectureId : undefined;
  const courseId = "courseId" in target ? target.courseId : undefined;
  const reviewId = "reviewId" in target ? target.reviewId : undefined;
  const [question, setQuestion] = useState<PracticeQuestion | null>(null);
  const [response, setResponse] = useState("");
  const [selectedOption, setSelectedOption] = useState<number | null>(null);
  const [steps, setSteps] = useState<string[]>([]);
  const [selections, setSelections] = useState<Record<number, number>>({});
  const [result, setResult] = useState<PracticeResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const checking = useRef(false);
  const rearrange = question?.rearrange;
  const slots = rearrange?.parts.flatMap((part, index) => part === null ? [index] : []) ?? [];

  const loadQuestion = useCallback(async () => {
    setBusy(true); setError("");
    try {
      const r = await practiceFetch<{ question: PracticeQuestion }>("/api/practice/question", { lectureId, courseId, reviewId, practiceId: item.id });
      setQuestion(r.question);
      setSteps(new Array(r.question.blanks?.length ?? 0).fill(""));
      if (r.question.format === "code" && r.question.language === "python") setResponse("def ");
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }, [lectureId, courseId, reviewId, item.id]);

  useEffect(() => { void loadQuestion(); }, [loadQuestion]);

  async function check(answer = response) {
    if (!question || checking.current || busy || result) return;
    checking.current = true;
    setBusy(true); setError("");
    try {
      const r = await practiceFetch<{ result: PracticeResult; saved: boolean }>("/api/practice/check", {
        ...target,
        practiceId: item.id,
        token: question.token,
        response: answer,
        stepResponses: question.format === "steps" ? steps : undefined,
        selections: question.format === "rearrange" ? slots.map((slot) => selections[slot]) : undefined,
      });
      setResult(r.result); onMarked(r.result.correct);
      if (!r.saved) setError("Your answer was checked, but the attempt could not be saved.");
    } catch (e) { setError((e as Error).message); }
    finally { checking.current = false; setBusy(false); }
  }

  if (!question) return error ? <div className="practice-body">
    <p role="alert" className="practice-error">{error}</p>
    <div className="practice-footer">
      {!singleQuestionActions && (
        <button type="button" className="practice-secondary" onClick={onAdvance}>{isLast ? "Finish quiz" : "Skip question"}</button>
      )}
      <button type="button" className="practice-primary" onClick={() => void loadQuestion()}>Try again</button>
    </div>
  </div> : <p className="practice-muted" role="status">{item.kind === "generated" ? "Generating question…" : "Loading question…"}</p>;
  const locked = busy || !!result;
  const selectedAnswer = selectedOption === null ? undefined : question.options?.[selectedOption];

  return (
    <div className="practice-body">
      <div className="practice-question">
        <p className="practice-format">{FORMAT_LABELS[question.format]}{item.kind === "generated" && ` · ${item.title}`}</p>
        {question.diagram_svg && <div className="practice-diagram" dangerouslySetInnerHTML={{ __html: question.diagram_svg }} />}
        {question.tables.length > 0 && <div className="practice-tables">{question.tables.map((t, i) => (
          <table key={i}><caption>{t.title}</caption>
            <thead><tr>{t.columns.filter(Boolean).map((c) => <th key={c}>{c}</th>)}</tr></thead>
            <tbody>{t.rows.map((r, j) => <tr key={j}>{r.map((v, k) => <td key={k}>{v}</td>)}</tr>)}</tbody>
          </table>))}</div>}
        <p className="practice-prompt">{question.prompt}</p>
        {question.image_url && <img className="practice-image" src={question.image_url} alt="Question reference" />}
        {question.code && <pre className="practice-code">{question.code}</pre>}

        {question.format === "mcq" && question.options && <form className="practice-choice-form" onSubmit={(event) => {
          event.preventDefault();
          if (selectedAnswer !== undefined) void check(selectedAnswer);
        }}>
          <div className="practice-options" role="radiogroup" aria-label="Answer options">
            {question.options.map((option, index) => {
              const selected = selectedOption === index;
              const state = result ? (option === result.answer ? "correct" : selected ? "wrong" : "") : selected ? "chosen" : "";
              return (
                <label className="practice-option" key={index} data-state={state}>
                  <input type="radio" name="practice-answer-option" checked={selected} disabled={locked}
                    onChange={() => setSelectedOption(index)} />
                  <span className="practice-letter" aria-hidden="true">{index < 26 ? String.fromCharCode(65 + index) : index + 1}</span>
                  <span className="practice-option-text">{option}</span>
                </label>
              );
            })}
          </div>
          {!result && (
            <button type="submit" className="practice-primary" disabled={busy || selectedAnswer === undefined}>
              {busy ? "Submitting…" : "Submit answer"}
            </button>
          )}
        </form>}

        {rearrange && <form className="practice-steps" onSubmit={(e) => { e.preventDefault(); void check(); }}>
          <div className="practice-rearrange">
            {rearrange.parts.map((part, index) => part !== null
              ? <span key={index}>{part}</span>
              : <select key={index} aria-label={`Blank ${slots.indexOf(index) + 1}`}
                disabled={locked} value={selections[index] ?? ""} onChange={(e) => {
                  const value = e.target.value;
                  setSelections((current) => {
                    const next = { ...current };
                    if (value === "") delete next[index];
                    else next[index] = Number(value);
                    return next;
                  });
                }}>
                <option value="">Choose a token</option>
                {rearrange.tokens.map((token, choice) => <option key={choice} value={choice}
                  disabled={selections[index] !== choice && Object.values(selections).includes(choice)}>{token}</option>)}
              </select>)}
          </div>
          <button type="submit" className="practice-primary" disabled={locked || slots.some((slot) => selections[slot] === undefined)}>Check</button>
        </form>}

        {question.format === "fill_blank" && <form className="practice-fill" onSubmit={(e) => { e.preventDefault(); void check(); }}>
          <input value={response} onChange={(e) => setResponse(e.target.value)} disabled={locked} placeholder="Your answer" aria-label="Your answer" autoFocus />
          <button type="submit" className="practice-primary" disabled={locked || !response.trim()}>Check</button>
        </form>}

        {question.format === "steps" && question.blanks && <form className="practice-steps" onSubmit={(e) => { e.preventDefault(); void check(); }}>
          {question.blanks.map((label, i) => (
            <label key={i} data-state={result?.step_correct ? (result.step_correct[i] ? "correct" : "wrong") : ""}>
              <span>{label}</span>
              <input value={steps[i] ?? ""} disabled={locked} onChange={(e) => setSteps((s) => s.map((v, j) => j === i ? e.target.value : v))} />
              {result?.step_answers && !result.step_correct?.[i] && <span className="practice-expected">Expected: {result.step_answers[i]}</span>}
            </label>))}
          <button type="submit" className="practice-primary" disabled={locked || steps.every((s) => !s.trim())}>Check</button>
        </form>}

        {question.format === "code" && <form className="practice-codeform" onSubmit={(e) => { e.preventDefault(); void check(); }}>
          <textarea value={response} onChange={(e) => setResponse(e.target.value)} disabled={locked} spellCheck={false} rows={9}
            aria-label="Your code" onKeyDown={(e) => {
              if (e.key === "Tab") { e.preventDefault(); const t = e.currentTarget, a = t.selectionStart; setResponse(response.slice(0, a) + "    " + response.slice(t.selectionEnd)); requestAnimationFrame(() => t.setSelectionRange(a + 4, a + 4)); }
            }} />
          <button type="submit" className="practice-primary" disabled={locked || response.trim().length < 5}>{busy ? "Running tests…" : "Run tests"}</button>
        </form>}
      </div>

      {error && <p role="alert" className="practice-error">{error}</p>}
      {result && <div className="practice-result" data-correct={result.correct} aria-live="polite">
        <p className="practice-verdict">{result.correct ? "Correct!" : "Not quite."}</p>
        {!result.correct && question.format !== "steps" && <p>Answer: <code className="practice-answer">{result.answer}</code></p>}
        {result.misconception_text && <p className="practice-hint">Likely mix-up: {result.misconception_text}</p>}
        {result.tests && <table className="practice-tests"><thead><tr><th>Input</th><th>Expected</th><th>Got</th><th /></tr></thead><tbody>
          {result.tests.map((t, i) => t.error ? <tr key={i}><td colSpan={4} className="practice-error">{t.error}</td></tr>
            : <tr key={i} data-passed={t.passed}><td>{JSON.stringify(t.input)}</td><td>{JSON.stringify(t.expected)}</td><td>{JSON.stringify(t.got)}</td><td>{t.passed ? "✓" : "✗"}</td></tr>)}
        </tbody></table>}
        {result.steps.length > 0 && <details><summary>Worked solution</summary><ul>{result.steps.map((s, i) => (
          <li key={i}><strong>{s.label}</strong>{s.work ? `: ${s.work}` : ""}{s.value ? ` → ${s.value}` : ""}</li>))}</ul></details>}
      </div>}

      {singleQuestionActions ? result && <div className="practice-footer">{singleQuestionActions}</div> : (
        <div className="practice-footer">
          <button type="button" className={result ? "practice-primary" : "practice-secondary"} disabled={busy} onClick={onAdvance}>
            {isLast ? "Finish quiz" : result ? "Next question" : "Skip"}
          </button>
        </div>
      )}
    </div>
  );
}
