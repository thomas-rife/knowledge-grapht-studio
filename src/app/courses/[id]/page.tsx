import { LecturnApp } from "@/components/app/lecturn-app";
export default async function CoursePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <LecturnApp initialCourseId={id}/>;
}
