import { LecturnApp } from "@/components/app/lecturn-app";
export default async function PracticeLessonPage({ params }: { params: Promise<{ id: string; lectureId: string }> }) {
  const { id, lectureId } = await params;
  return <LecturnApp initialCourseId={id} initialPracticeLectureId={lectureId}/>;
}
