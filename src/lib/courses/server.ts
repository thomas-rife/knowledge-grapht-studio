import "server-only";
import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { InstructorCourse, InstructorLesson, InstructorSource, Material, ReviewMaterial } from "@/lib/types";

type InstructorFile = {
  id: string;
  owner_id: string;
  title: string;
  kind: Material["kind"];
  source_type: InstructorSource["source_type"];
  url: string | null;
  original_filename: string | null;
  storage_path: string | null;
  size_bytes: number | null;
  created_at: string;
  updated_at: string;
};

function instructorMaterial(file: InstructorFile, courseId: string, lectureId: string | null, source: InstructorSource): Material | null {
  if (file.source_type === "link") {
    if (!file.url || !URL.canParse(file.url) || !["https:", "http:"].includes(new URL(file.url).protocol)) return null;
  }
  // Reused instructor files need a distinct source ID in each private course.
  const hash = createHash("sha256").update(`${courseId}:${file.id}`).digest();
  hash[6] = (hash[6] & 15) | 128;
  hash[8] = (hash[8] & 63) | 128;
  const hex = hash.subarray(0, 16).toString("hex");
  const id = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  return {
    id,
    owner_id: file.owner_id,
    course_id: courseId,
    lecture_id: lectureId,
    title: file.title,
    kind: file.kind,
    original_filename: file.original_filename || "",
    storage_key: file.storage_path || "",
    size_bytes: file.size_bytes ?? 0,
    sha256: createHash("sha256").update(`${file.id}:${file.updated_at}`).digest("hex"),
    content: "",
    created_at: file.created_at,
    updated_at: file.updated_at,
    source,
  };
}

export async function instructorLibrary(
  db: SupabaseClient,
  ownerId: string,
  courseId?: string,
) {
  let query = db
    .from("studio_course_links")
    .select("course_id,class_id,classes!inner(name,section_number)")
    .eq("owner_id", ownerId);
  if (courseId) query = query.eq("course_id", courseId);
  const { data: links, error } = await query;
  if (error)
    throw new Error(
      "Instructor courses are not available. Apply the Studio enrollment migration.",
    );
  const empty = {
    instructorCourses: [] as InstructorCourse[],
    instructorLessons: [] as InstructorLesson[],
    materials: [] as Material[],
  };
  if (!links?.length) return empty;
  const { data: enrollments, error: enrollmentError } = await db
    .from("enrollments")
    .select("class_id")
    .eq("student_id", ownerId)
    .in(
      "class_id",
      links.map((row) => row.class_id),
    );
  if (enrollmentError) throw new Error("Could not verify course enrollment.");
  const enrolled = new Set(enrollments.map((row) => row.class_id));
  const courses: InstructorCourse[] = links
    .filter((row) => enrolled.has(row.class_id))
    .map((row) => {
      const course = Array.isArray(row.classes) ? row.classes[0] : row.classes;
      return {
        course_id: row.course_id,
        class_id: row.class_id,
        name: course.name,
        section: course.section_number,
      };
    });
  if (!courses.length) return empty;
  const { data: lessonLinks, error: lessonError } = await db
    .from("studio_lesson_links")
    .select(
      "lecture_id,course_id,class_id,lesson_id,lessons!inner(topics,is_published)",
    )
    .eq("owner_id", ownerId)
    .in(
      "course_id",
      courses.map((row) => row.course_id),
    )
    .eq("lessons.is_published", true);
  if (lessonError) throw new Error("Could not load published lessons.");
  const { data: topicLinks, error: topicError } = await db
    .from("class_lesson_bank")
    .select("class_id,lesson_id,topic_node_ids")
    .in("class_id", courses.map((row) => row.class_id));
  if (topicError) throw new Error("Could not load lesson topic links.");
  const topicsByLesson = new Map((topicLinks ?? []).map((row) => [
    `${row.class_id}:${row.lesson_id}`, row.topic_node_ids ?? [],
  ]));
  const lessons: InstructorLesson[] = (lessonLinks ?? []).map((row) => {
    const lesson = Array.isArray(row.lessons) ? row.lessons[0] : row.lessons;
    return {
      lecture_id: row.lecture_id,
      course_id: row.course_id,
      class_id: row.class_id,
      lesson_id: row.lesson_id,
      topic_node_ids: topicsByLesson.get(`${row.class_id}:${row.lesson_id}`) ?? [],
      topics: lesson.topics ?? [],
    };
  });
  if (!lessons.length) return { ...empty, instructorCourses: courses };
  const { data: files, error: materialError } = await db
    .from("lesson_materials")
    .select("*")
    .eq("ready", true)
    .in(
      "lesson_id",
      lessons.map((row) => row.lesson_id),
    );
  if (materialError) throw new Error("Could not load instructor materials.");
  const materials: Material[] = [];
  for (const lesson of lessons)
    for (const file of files ?? []) {
      if (file.lesson_id !== lesson.lesson_id) continue;
      const material = instructorMaterial(file, lesson.course_id, lesson.lecture_id, {
        type: "instructor",
        class_id: lesson.class_id,
        lesson_id: lesson.lesson_id,
        source_type: file.source_type,
        url: file.url,
      });
      if (material) materials.push(material);
    }
  return { instructorCourses: courses, instructorLessons: lessons, materials };
}

export async function reviewMaterials(db: SupabaseClient, courseId: string, classId: number, scope: { topicId: string } | { reviewId: string }): Promise<ReviewMaterial[]> {
  const query = db.from("lesson_materials")
    .select("id,owner_id,title,kind,source_type,url,storage_path,original_filename,size_bytes,created_at,updated_at,review_id,reviews!inner(name)")
    .eq("ready", true)
    .eq("reviews.class_id", classId)
    .eq("reviews.is_published", true)
    .order("title")
    .order("id");
  // Quote the topic ID as one PostgreSQL array element, including IDs with commas.
  const { data, error } = await ("topicId" in scope
    ? query.contains("reviews.topic_node_ids", `{"${scope.topicId.replace(/["\\]/g, "\\$&")}"}`)
    : query.eq("review_id", scope.reviewId));
  if (error) throw new Error("Could not load review materials.");
  return (data ?? []).flatMap((file) => {
    const review = Array.isArray(file.reviews) ? file.reviews[0] : file.reviews;
    if (!review) return [];
    const material = instructorMaterial(file, courseId, null, {
      type: "instructor",
      class_id: classId,
      review_id: file.review_id,
      source_type: file.source_type,
      url: file.url,
    });
    return material ? [{ material, reviewName: review.name }] : [];
  });
}

// Resolve IDs afresh on the server; never accept bucket paths or instructor metadata from a request.
export async function resolveCourseMaterials(
  db: SupabaseClient,
  ownerId: string,
  courseId: string,
  ids: string[],
  lectureId?: string | null,
): Promise<Material[]> {
  if (!ids.length) return [];
  let query = db
    .from("materials")
    .select("*")
    .eq("owner_id", ownerId)
    .eq("course_id", courseId)
    .in("id", ids);
  if (lectureId) query = query.eq("lecture_id", lectureId);
  const { data, error } = await query;
  if (error) throw new Error("Could not read your course materials.");
  const rows = data as Material[];
  if (rows.length === ids.length) return rows;
  const shared = await instructorLibrary(db, ownerId, courseId);
  return [
    ...rows,
    ...shared.materials.filter(
      (row) =>
        ids.includes(row.id) && (!lectureId || row.lecture_id === lectureId),
    ),
  ];
}
