export type MaterialKind = 'slides' | 'annotated_slides' | 'notes' | 'transcript' | 'video' | 'audio' | 'document';
export type OwnedRecord = { id: string; owner_id: string; created_at?: string; updated_at?: string };
export type Term = OwnedRecord & { name: string; kind: 'quarter' | 'semester'; starts_on: string | null; ends_on: string | null; archived_at?: string | null };
export type Course = OwnedRecord & { term_id: string; code: string; title: string; color: string; icon: string };
export type Lecture = OwnedRecord & { course_id: string; title: string; lecture_date: string; parent_lesson_id?: string | null };
export type InstructorCourse = { course_id: string; class_id: number; name: string; section: string };
export type InstructorLesson = { lecture_id: string; course_id: string; class_id: number; lesson_id: number; topic_node_ids: string[]; topics: string[] };
export type InstructorSource = { type: 'instructor'; class_id: number; source_type: 'file' | 'link'; url: string | null } &
  ({ lesson_id: number } | { review_id: string });
export type Segment = { time?: number; end?: number; line_start?: number; line_end?: number; text: string };
export type TranscriptFocus = { materialId: string; start: number; end: number; nonce: number; segments?: Segment[] };
export type PdfFocus = { materialId: string; page: number; nonce: number };
export type Material = OwnedRecord & {
  course_id: string; lecture_id: string | null; title: string; kind: MaterialKind;
  original_filename: string; storage_key: string; size_bytes: number; sha256: string;
  content: string; segments?: Segment[];
  is_ai_generated?: boolean; generated_by?: string | null; generation_metadata?: Record<string, unknown>;
  source?: InstructorSource;
};
export type ReviewMaterial = { material: Material; reviewName: string };
export type NoteGenerationJob = OwnedRecord & {
  course_id: string; lecture_id: string; status: 'queued' | 'running' | 'succeeded' | 'failed';
  progress: string; model: string; source_material_ids: string[]; output_material_id?: string | null;
  error?: string | null; finished_at?: string | null;
};
export type Library = { terms: Term[]; courses: Course[]; lectures: Lecture[]; materials: Material[]; instructorCourses?: InstructorCourse[]; instructorLessons?: InstructorLesson[]; instructorLectureIds?: string[] };
export type ChatMessage = { role: 'user' | 'assistant'; content: string };
export type ChatThread = OwnedRecord & { course_id: string; lecture_id: string | null; title: string; source_material_ids: string[] };
export type ChatSource = { label: string; material_id: string; title: string; lecture_id: string | null; is_ai_generated: boolean; mode: string; included: boolean; characters: number; content_sha256: string };
export type SavedChatMessage = OwnedRecord & {
  thread_id: string; position: number; role: 'user' | 'assistant'; content: string;
  status: 'pending' | 'streaming' | 'complete' | 'stopped' | 'failed'; model?: string | null;
  reply_to_id?: string | null; error?: string | null; context?: { sources: ChatSource[]; system_version?: string } | null;
};
export type ChatUsage = { estimated?: boolean; input: number; reply: number; limit: number; total: number; fits: boolean; sources: number; history: number; draft: number; instructions: number; historyUsed: number; historyOmitted: number; model: string };
