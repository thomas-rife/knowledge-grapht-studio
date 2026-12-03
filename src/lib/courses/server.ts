import "server-only";
import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { InstructorCourse, InstructorLesson, Material } from "@/lib/types";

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
      if (file.source_type === "link") {
        try {
          if (!["https:", "http:"].includes(new URL(file.url).protocol))
            continue;
        } catch {
          continue;
        }
      }
      // A lesson can be reused by several classes; each private course needs a distinct source ID.
      const hash = createHash("sha256")
        .update(`${lesson.course_id}:${file.id}`)
        .digest();
      hash[6] = (hash[6] & 15) | 128;
      hash[8] = (hash[8] & 63) | 128;
      const hex = hash.subarray(0, 16).toString("hex");
      const id = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
      materials.push({
        id,
        owner_id: file.owner_id,
        course_id: lesson.course_id,
        lecture_id: lesson.lecture_id,
        title: file.title,
        kind: file.kind,
        original_filename: file.original_filename || "",
        storage_key: file.storage_path || "",
        size_bytes: file.size_bytes ?? 0,
        sha256: createHash("sha256")
          .update(`${file.id}:${file.updated_at}`)
          .digest("hex"),
        content: "",
        created_at: file.created_at,
        updated_at: file.updated_at,
        source: {
          type: "instructor",
          class_id: lesson.class_id,
          lesson_id: lesson.lesson_id,
          source_type: file.source_type,
          url: file.url,
        },
      });
    }
  return { instructorCourses: courses, instructorLessons: lessons, materials };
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
