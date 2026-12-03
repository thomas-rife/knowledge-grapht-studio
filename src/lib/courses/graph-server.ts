import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { instructorGraphData } from "./graph";

export class GraphAccessError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}
export async function readInstructorGraph(
  db: SupabaseClient,
  ownerId: string,
  courseId: string,
) {
  const { data: link, error: linkError } = await db
    .from("studio_course_links")
    .select("class_id")
    .eq("owner_id", ownerId)
    .eq("course_id", courseId)
    .maybeSingle();
  if (linkError || !link)
    throw new GraphAccessError("Instructor course not found.", 404);
  const { data: enrollment, error: enrollmentError } = await db
    .from("enrollments")
    .select("class_id")
    .eq("student_id", ownerId)
    .eq("class_id", link.class_id)
    .maybeSingle();
  if (enrollmentError || !enrollment)
    throw new GraphAccessError(
      "Join this course to view its concept map.",
      403,
    );
  const { data, error } = await db
    .from("class_knowledge_graph")
    .select("react_flow_data")
    .eq("class_id", link.class_id)
    .maybeSingle();
  if (error)
    throw new GraphAccessError(
      "Could not load the instructor’s concept map. Try again.",
      500,
    );
  return data ? instructorGraphData(data.react_flow_data) : null;
}
