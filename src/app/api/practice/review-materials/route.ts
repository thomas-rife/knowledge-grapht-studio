import type { NextRequest } from "next/server";
import { uuid } from "@/lib/chat/shared";
import { reviewMaterials } from "@/lib/courses/server";
import { authenticatedClient } from "@/lib/notes/server-auth";
import { failure, practiceClassForCourse, PracticeError } from "@/lib/practice/server";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  try {
    const { db, user } = await authenticatedClient(request, "view review materials");
    const courseId = request.nextUrl.searchParams.get("courseId");
    const topicId = request.nextUrl.searchParams.get("topicId");
    const reviewId = request.nextUrl.searchParams.get("reviewId");
    const scope = reviewId === null && topicId ? { topicId }
      : topicId === null && uuid(reviewId) ? { reviewId }
      : null;
    if (!uuid(courseId) || !scope) throw new PracticeError("Choose a course and either a topic or a review.");
    const classId = await practiceClassForCourse(db, user.id, courseId);
    const materials = await reviewMaterials(db, courseId, classId, scope);
    return Response.json({ materials }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return failure(error, "Could not load review materials.");
  }
}
