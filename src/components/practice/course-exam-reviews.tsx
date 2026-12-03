import Link from "next/link";
import { useEffect, useState } from "react";
import { Icon } from "@/components/ui/icon";
import { courseRequest } from "@/lib/courses/client";
import { lessonMastery } from "@/lib/practice/mastery";
import type { ExamReview } from "@/lib/practice/types";
import { MasteryBar } from "./mastery-bar";

const examCalendarDate = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: "UTC" });
const examCountdown = new Intl.RelativeTimeFormat("en-US", { numeric: "auto" });
export const localReviewDate = new Intl.DateTimeFormat("en-US", { dateStyle: "medium" });

export function ExamReviewDates({ examDate, updatedAt }: Pick<ExamReview, "examDate" | "updatedAt">) {
  const now = new Date();
  // Compare calendar dates as day numbers, so time zones and DST don't shift the exam date or countdown.
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const remainingDays = (Date.parse(examDate) - today) / 86_400_000;
  return (
    <span className="exam-review-dates">
      <strong className="exam-review-countdown">Exam {examCountdown.format(remainingDays, "day")}</strong>
      <span>Exam date: <time dateTime={examDate}>{examCalendarDate.format(new Date(examDate))}</time></span>
      <span>Updated: <time dateTime={updatedAt}>{localReviewDate.format(new Date(updatedAt))}</time></span>
    </span>
  );
}

export function CourseExamReviews({ courseId }: { courseId: string }) {
  const [result, setResult] = useState<{ reviews: ExamReview[] } | { error: string } | null>(null);
  const endpoint = `/api/practice/reviews?courseId=${encodeURIComponent(courseId)}`;

  useEffect(() => {
    let active = true;
    courseRequest(endpoint)
      .then((response: { reviews: ExamReview[] }) => { if (active) setResult(response); })
      .catch((error: Error) => { if (active) setResult({ error: error.message }); });
    return () => { active = false; };
  }, [endpoint]);

  return (
    <section className="practice-section" aria-labelledby="practice-reviews-title">
      <div className="practice-section-heading">
        <h2 id="practice-reviews-title">Exam reviews</h2>
        {result && "reviews" in result && result.reviews.length > 0 && <span className="practice-preview-badge">Mastery preview</span>}
      </div>
      {!result ? (
        <p className="course-practice-status" role="status">Loading exam reviews…</p>
      ) : "error" in result ? (
        <p className="course-practice-status course-practice-error" role="alert">{result.error}</p>
      ) : !result.reviews.length ? (
        <p className="course-practice-status">No exam reviews yet.</p>
      ) : (
        <ul className="course-practice-cards">
          {result.reviews.map((review) => (
            <li key={review.id}>
              <Link className="course-practice-card exam-review-card" href={`/courses/${courseId}/practice/reviews/${review.id}`}>
                <h3 className="exam-review-title">{review.name}<Icon name="arrow" size={15} /></h3>
                <ExamReviewDates examDate={review.examDate} updatedAt={review.updatedAt} />
                <MasteryBar value={lessonMastery(courseId, review.topicIds)} ariaLabel={`${review.name} preview mastery`} />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
