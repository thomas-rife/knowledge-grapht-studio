"use client";
import { useEffect, useRef, useState } from "react";
import type { Term } from "@/lib/types";
import { enrollmentCode } from "@/lib/courses/shared";
import { courseRequest } from "@/lib/courses/client";
import { Icon } from "@/components/ui/icon";
export function JoinCourseDialog({
  terms,
  onJoined,
  onClose,
}: {
  terms: Term[];
  onJoined: (courseId: string) => Promise<void>;
  onClose: () => void;
}) {
  const [code, setCode] = useState(""),
    [termId, setTermId] = useState(
      terms.find((term) => term.name !== "Joined courses")?.id || "",
    );
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const panel = useRef<HTMLElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    panel.current?.querySelector("input")?.focus();
    return () => previous?.focus();
  }, []);
  return (
    <div
      className="modal-backdrop"
      onClick={(event) => {
        if (event.target === event.currentTarget && !busy) onClose();
      }}
    >
      <section
        ref={panel}
        className="modal join-course-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="join-course-title"
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            if (!busy) onClose();
          }
          if (event.key !== "Tab") return;
          const fields = panel.current?.querySelectorAll<HTMLElement>(
            "button:not(:disabled),input:not(:disabled),select:not(:disabled)",
          );
          if (!fields?.length) return;
          const first = fields[0],
            last = fields[fields.length - 1];
          if (event.shiftKey && document.activeElement === first) {
            event.preventDefault();
            last.focus();
          } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault();
            first.focus();
          }
        }}
      >
        <button
          className="modal-close icon-button"
          disabled={busy}
          aria-label="Close join course"
          onClick={onClose}
        >
          <Icon name="close" />
        </button>
        <h2 id="join-course-title">Join a course</h2>
        <p>
          Enter your instructor’s code to get their published lessons and
          materials.
        </p>
        <form
          onSubmit={async (event) => {
            event.preventDefault();
            const normalized = enrollmentCode(code);
            if (!normalized) {
              setError(
                "Enter all six letters or digits from your instructor’s code.",
              );
              return;
            }
            setBusy(true);
            setError("");
            try {
              const result = await courseRequest("/api/courses/join", {
                code: normalized,
                termId: termId || null,
              });
              await onJoined(result.courseId);
            } catch (failure) {
              setError((failure as Error).message);
              setBusy(false);
            }
          }}
        >
          <label>
            Course code
            <input
              name="code"
              aria-label="Instructor course code"
              className="enrollment-code"
              value={code}
              onChange={(event) => setCode(event.target.value.toUpperCase())}
              placeholder="ABC123"
              maxLength={12}
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              disabled={busy}
              required
            />
          </label>
          <label>
            Save under
            <select
              aria-label="Term for joined course"
              value={termId}
              disabled={busy}
              onChange={(event) => setTermId(event.target.value)}
            >
              <option value="">Joined courses</option>
              {terms
                .filter((term) => term.name !== "Joined courses")
                .map((term) => (
                  <option key={term.id} value={term.id}>
                    {term.name}
                  </option>
                ))}
            </select>
          </label>
          <p className="join-course-privacy">
            Your personal notes and uploads stay private. Your instructor can
            see that you’ve joined their course.
          </p>
          {error && (
            <p className="inline-error" role="alert">
              {error}
            </p>
          )}
          <button
            className="primary-button"
            disabled={busy || !enrollmentCode(code)}
          >
            {busy ? "Joining…" : "Join course"}
            <Icon name="arrow" size={15} />
          </button>
        </form>
      </section>
    </div>
  );
}
