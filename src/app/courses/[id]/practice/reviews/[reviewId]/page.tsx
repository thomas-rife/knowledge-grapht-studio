import { LecturnApp } from "@/components/app/lecturn-app";

export default async function ExamReviewPage({ params }: { params: Promise<{ id: string; reviewId: string }> }) {
  const { id, reviewId } = await params;
  return <LecturnApp initialCourseId={id} initialPracticeReviewId={reviewId} />;
}
