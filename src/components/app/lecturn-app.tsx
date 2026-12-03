"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "@/lib/supabase";
import {
  deletePersonalLesson,
  loadLibrary,
  persistRecord,
  removeMaterial,
  uploadMaterial,
} from "@/lib/library";
import type {
  Course,
  Lecture,
  Library,
  Material,
  MaterialKind,
  Term,
} from "@/lib/types";
import { Icon } from "@/components/ui/icon";
import { StudioLogo } from "@/components/ui/studio-logo";
import { AuthModal } from "@/components/auth/auth-modal";
import { ChatSidebar } from "@/components/chat/chat-sidebar";
import { ConfirmRemovalDialog, MaterialPreview, RemoveMaterialDialog } from "@/components/materials/material-dialogs";
import { DesktopWorkspace } from "@/components/workspace/desktop-workspace";
import { GenerateNotesDialog } from "@/components/notes/generate-notes-dialog";
import { useNoteJobs } from "@/components/notes/use-note-jobs";
import { AISetup } from "@/components/ai/ai-setup";
import { StudyAssistantSetup } from "@/components/study/study-assistant-setup";
import {
  preferredStudyAssistant,
  type StudyTarget,
} from "@/components/study/study-button";
import { NoteDestinationDialog } from "@/components/notes/note-destination-dialog";
import { needsNoteDestination } from "@/lib/notes/destination";
import { aiLabel, getTaskConnection, readAIPreference } from "@/lib/ai/shared";
import { forgetAIKey, hasAIKey } from "@/lib/ai/client";
import { JoinCourseDialog } from "@/components/courses/join-course-dialog";
import { CourseHeader, type CourseView } from "@/components/courses/course-header";
import { CoursePracticeView } from "@/components/practice/course-practice-view";
import { ExamReviewView } from "@/components/practice/exam-review-view";
import { PracticeLessonView } from "@/components/practice/practice-lesson-view";
import { CourseStudyView } from "@/components/courses/course-study-view";
import { isInstructorMaterial } from "@/lib/courses/shared";
import { localToday } from "@/lib/lesson-dates";
const kinds: { value: string; label: string }[] = [
  { value: "all", label: "Everything" },
  { value: "lecture", label: "Lectures" },
  { value: "transcript", label: "Transcripts" },
  { value: "notes", label: "Notes" },
  { value: "slides", label: "Slides" },
];
const materialLabels: Record<MaterialKind, string> = {
  slides: "Slides",
  annotated_slides: "Annotated slides",
  notes: "Notes",
  transcript: "Transcript",
  video: "Video",
  audio: "Audio",
  document: "Document",
};
function prettyDate(date: string) {
  return new Date(`${date}T12:00:00`).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  });
}

function lectureDestinationLabel(lecture: Lecture, lectures: Lecture[]) {
  const date = prettyDate(lecture.lecture_date);
  const label = lecture.title === date ? date : `${date} · ${lecture.title}`;
  const parent = lectures.find((item) => item.id === lecture.parent_lesson_id);
  return parent ? `${parent.title} / ${label}` : label;
}

export function LecturnApp({ initialCourseId, initialPracticeLectureId, initialPracticeReviewId }: {
  initialCourseId?: string;
  initialPracticeLectureId?: string;
  initialPracticeReviewId?: string;
}) {
  const router = useRouter();
  const [library, setLibrary] = useState<Library | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [authReady, setAuthReady] = useState(!supabase);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");
  const [searchCourse, setSearchCourse] = useState("all");
  const [searchOpen, setSearchOpen] = useState(false);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [previewMaterial, setPreviewMaterial] = useState<Material | null>(null);
  const [removingMaterial, setRemovingMaterial] = useState<Material | null>(
    null,
  );
  const [deletingLesson, setDeletingLesson] = useState<Lecture | null>(null);
  const [courseView, setCourseView] = useState<CourseView>("study");
  const [desktopRequest, setDesktopRequest] = useState<{
    id: string;
    nonce: number;
  } | null>(null);
  const [chatTarget, setChatTarget] = useState<{
    lectureId: string | null;
  } | null>(null);
  const [accountOpen, setAccountOpen] = useState(false);
  const [modal, setModal] = useState<
    "course" | "lecture" | "lecture-folder" | "note" | "upload" | "auth" | null
  >(null);
  const [joiningCourse, setJoiningCourse] = useState(false);
  const [selectedTerm, setSelectedTerm] = useState("all");
  const [newCourseTermId, setNewCourseTermId] = useState("new");
  const [generationLecture, setGenerationLecture] = useState<Lecture | null>(
    null,
  );
  const [destinationLectureId, setDestinationLectureId] = useState<string | null>(null);
  const [folderParentId, setFolderParentId] = useState<string | null>(null);
  const [uploadProgress, setUploadProgress] = useState("");
  const [busy, setBusy] = useState(false);
  const [aiSetupOpen, setAISetupOpen] = useState(false);
  const [studyAssistantOpen, setStudyAssistantOpen] = useState(false);
  const [studyTarget, setStudyTarget] = useState<StudyTarget | null>(null);
  const [noteSave, setNoteSave] = useState<{
    material: Material;
    content: string;
    title: string;
    resolve: () => void;
    reject: (error: Error) => void;
  } | null>(null);
  const aiPreference = readAIPreference(session?.user.user_metadata?.desk_ai);
  const studyAssistant = preferredStudyAssistant(
    session?.user.user_metadata?.studio_study_assistant?.assistant,
  );
  function previewStudy(target: StudyTarget) {
    setStudyTarget(target);
    setStudyAssistantOpen(true);
  }
  const chatConnection = getTaskConnection(aiPreference, "chat");
  const notesConnection = getTaskConnection(aiPreference, "notes");
  const chatUsable =
    !!chatConnection &&
    (chatConnection.mode === "local" ||
      (!!session && hasAIKey(session.user.id, chatConnection.provider)));
  const notesUsable =
    !!notesConnection &&
    (notesConnection.mode === "local" ||
      (!!session && hasAIKey(session.user.id, notesConnection.provider)));
  const searchRef = useRef<HTMLInputElement>(null);
  const openedFromURL = useRef("");
  const removedIds = useRef(new Set<string>());
  const course = library?.courses.find((c) => c.id === initialCourseId);
  const instructorCourse = library?.instructorCourses?.find(
    (link) => link.course_id === course?.id,
  );
  const noteGeneration = useNoteJobs(
    course?.id,
    session?.user.id,
    (materials) => {
      if (!materials.length) return;
      setLibrary((previous) => {
        if (!previous) return previous;
        const merged = new Map(
          previous.materials.map((material) => [material.id, material]),
        );
        for (const material of materials)
          if (!removedIds.current.has(material.id))
            merged.set(material.id, material);
        return { ...previous, materials: [...merged.values()] };
      });
    },
  );
  const canChat = !!session && !!course;
  const chatVisible = canChat && !!chatTarget;
  const chatLecture = chatTarget?.lectureId
    ? library?.lectures.find(
        (lecture) =>
          lecture.id === chatTarget.lectureId &&
          lecture.course_id === course?.id,
      )
    : undefined;
  const lectures =
    library?.lectures
      .filter((l) => l.course_id === initialCourseId)
      .sort(
        (a, b) =>
          a.lecture_date.localeCompare(b.lecture_date) ||
          (a.created_at || "").localeCompare(b.created_at || ""),
      ) || [];
  const visibleCourses =
    library?.courses.filter(
      (c) => selectedTerm === "all" || c.term_id === selectedTerm,
    ) || [];
  const termName = (id: string) =>
    library?.terms.find((term) => term.id === id)?.name || "";

  useEffect(() => {
    if (!supabase) return;
    supabase.auth.getSession().then(({ data, error }) => {
      if (error) setError(error.message);
      setSession(data.session);
      setAuthReady(true);
    });
    const { data } = supabase.auth.onAuthStateChange((_event, next) => {
      if (!next) forgetAIKey();
      setSession(next);
      setAuthReady(true);
    });
    return () => data.subscription.unsubscribe();
  }, []);
  useEffect(() => {
    if (!authReady) return;
    let active = true;
    setLibrary(null);
    if (!session) return;
    loadLibrary()
      .then((data) => {
        if (active) {
          setLibrary(data);
          setError("");
        }
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [authReady, session?.user.id]); // Auth refreshes should not reload the workspace.
  useEffect(() => {
    openedFromURL.current = "";
    setPreviewMaterial(null);
    setRemovingMaterial(null);
    setDeletingLesson(null);
    const requestedView = new URLSearchParams(window.location.search).get("view");
    setCourseView(
      initialPracticeLectureId || initialPracticeReviewId || requestedView === "practice" ? "practice"
        : requestedView === "workspace" ? "workspace" : "study",
    );
    setDesktopRequest(null);
    setExpanded(null);
    setChatTarget(null);
  }, [initialCourseId, initialPracticeLectureId, initialPracticeReviewId, session?.user.id]);
  useEffect(() => {
    if (!library) return;
    const params = new URLSearchParams(window.location.search);
    const target = params.get("material");
    const lectureTarget = params.get("lecture");
    if (
      library.lectures.some(
        (l) => l.id === lectureTarget && l.course_id === initialCourseId,
      )
    )
      setExpanded(lectureTarget);
    const match = library.materials.find(
      (m) => m.id === target && m.course_id === initialCourseId,
    );
    if (match && openedFromURL.current !== `${initialCourseId}:${match.id}`) {
      openedFromURL.current = `${initialCourseId}:${match.id}`;
      setCourseView("workspace");
      setDesktopRequest({ id: match.id, nonce: Date.now() });
      setExpanded(match.lecture_id);
    }
  }, [library, initialCourseId]);
  useEffect(() => {
    if (!modal && !generationLecture) return;
    const previous = document.activeElement as HTMLElement | null;
    const dialog = document.querySelector<HTMLElement>('[role="dialog"]');
    const focusable = () =>
      dialog?.querySelectorAll<HTMLElement>(
        "button:not(:disabled), input, textarea, select, a[href]",
      );
    const autoFocus = dialog?.querySelector<HTMLElement>("[autofocus], input");
    autoFocus?.focus();
    function trap(e: KeyboardEvent) {
      if (e.key !== "Tab") return;
      const elements = focusable();
      if (!elements?.length) return;
      const first = elements[0],
        last = elements[elements.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      }
      if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
    document.addEventListener("keydown", trap);
    return () => {
      document.removeEventListener("keydown", trap);
      previous?.focus();
    };
  }, [modal, generationLecture]);
  useEffect(() => {
    function keydown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key === "k") {
        e.preventDefault();
        searchRef.current?.focus();
        setSearchOpen(true);
      }
      if (e.key === "Escape") {
        setModal(null);
        setSearchOpen(false);
        setAccountOpen(false);
        setGenerationLecture(null);
        setChatTarget(null);
      }
    }
    window.addEventListener("keydown", keydown);
    return () => window.removeEventListener("keydown", keydown);
  }, []);
  useEffect(() => {
    if (session && !readAIPreference(session.user.user_metadata?.desk_ai))
      setAISetupOpen(true);
    if (!session) {
      setAISetupOpen(false);
      setStudyAssistantOpen(false);
    }
  }, [session?.user.id]);
  function toggleChat(lectureId: string | null) {
    if (!chatUsable) {
      setAISetupOpen(true);
      return;
    }
    setChatTarget(chatTarget?.lectureId === lectureId ? null : { lectureId });
  }

  function openMaterial(material: Material) {
    setSearchOpen(false);
    setQuery("");
    if (material.course_id !== initialCourseId) {
      router.push(`/courses/${material.course_id}?material=${material.id}`);
      return;
    }
    setPreviewMaterial(null);
    setCourseView("workspace");
    setDesktopRequest({ id: material.id, nonce: Date.now() });
    setExpanded(material.lecture_id);
  }
  function requestRemoval(material: Material) {
    if (
      isInstructorMaterial(material) ||
      material.owner_id !== session?.user.id
    )
      return;
    setPreviewMaterial(null);
    setRemovingMaterial(material);
  }
  async function confirmRemoval() {
    if (!removingMaterial) return;
    const result = await removeMaterial(removingMaterial);
    removedIds.current.add(removingMaterial.id);
    setLibrary((previous) =>
      previous
        ? {
            ...previous,
            materials: previous.materials.filter(
              (item) => item.id !== removingMaterial.id,
            ),
          }
        : previous,
    );
    setDesktopRequest((previous) =>
      previous?.id === removingMaterial.id ? null : previous,
    );
    setPreviewMaterial(null);
    setRemovingMaterial(null);
    if (result.warning) setError(result.warning);
  }
  function requestLessonDeletion(lecture: Lecture) {
    if (lecture.owner_id !== session?.user.id ||
      library?.instructorLectureIds?.includes(lecture.id) ||
      library?.instructorLessons?.some((lesson) => lesson.lecture_id === lecture.id)
    ) return;
    setDeletingLesson(lecture);
  }
  async function confirmLessonDeletion() {
    if (!deletingLesson) return;
    const id = deletingLesson.id;
    await deletePersonalLesson(id);
    setLibrary((previous) => previous ? {
      ...previous,
      lectures: previous.lectures.filter((lecture) => lecture.id !== id),
      materials: previous.materials.map((material) =>
        material.lecture_id === id ? { ...material, lecture_id: null } : material,
      ),
    } : previous);
    setExpanded((previous) => previous === id ? null : previous);
    setChatTarget((previous) => previous?.lectureId === id ? null : previous);
    setGenerationLecture((previous) => previous?.id === id ? null : previous);
    setDestinationLectureId((previous) => previous === id ? null : previous);
    setDeletingLesson((previous) => previous?.id === id ? null : previous);
  }
  async function saveRecord<T extends Term | Course | Lecture | Material>(
    table: keyof Library,
    record: T,
  ) {
    const saved = await persistRecord(table, record);
    setLibrary((previous) => {
      if (!previous) return previous;
      const rows = previous[table] as T[];
      return {
        ...previous,
        [table]: rows.some((row) => row.id === saved.id)
          ? rows.map((row) => (row.id === saved.id ? saved : row))
          : [...rows, saved],
      };
    });
  }
  async function saveNote(
    material: Material,
    content: string,
    title = material.title,
  ) {
    if (isInstructorMaterial(material))
      throw new Error(
        "Instructor materials are read-only. Create a personal note instead.",
      );
    if (needsNoteDestination(material)) {
      await new Promise<void>((resolve, reject) =>
        setNoteSave({ material, content, title, resolve, reject }),
      );
    } else await saveRecord("materials", { ...material, content, title });
  }
  async function createNote(title: string, lectureId: string | null = null) {
    if (!session || !course) throw new Error("Choose a course to create a note.");
    const material = await uploadMaterial({
      file: new File([`# ${title}\n\n`], `${title}.md`, { type: "text/markdown" }),
      ownerId: session.user.id,
      courseId: course.id,
      lectureId,
      title,
      kind: "notes",
      generationMetadata: lectureId ? undefined : { desk_needs_destination: true },
    });
    setLibrary((previous) => previous ? { ...previous, materials: [...previous.materials, material] } : previous);
    return material;
  }
  const normalizedQuery = query.trim().toLowerCase();
  const results =
    library && normalizedQuery
      ? [
          ...library.lectures
            .filter(
              (l) =>
                (filter === "all" || filter === "lecture") &&
                (searchCourse === "all" || searchCourse === l.course_id) &&
                `${l.title} ${library.courses.find((c) => c.id === l.course_id)?.code}`
                  .toLowerCase()
                  .includes(normalizedQuery),
            )
            .map((l) => ({
              id: l.id,
              title: l.title,
              kind: "lecture",
              course_id: l.course_id,
              lecture: l,
              text: prettyDate(l.lecture_date),
            })),
          ...library.materials
            .filter(
              (m) =>
                (filter === "all" || filter === m.kind) &&
                (searchCourse === "all" || searchCourse === m.course_id) &&
                `${m.title} ${m.content} ${m.segments?.map((s) => s.text).join(" ") || ""} ${library.lectures.find((l) => l.id === m.lecture_id)?.title || ""}`
                  .toLowerCase()
                  .includes(normalizedQuery),
            )
            .map((m) => ({
              id: m.id,
              title: m.title,
              kind: m.kind,
              course_id: m.course_id,
              material: m,
              text:
                m.segments?.find((s) =>
                  s.text.toLowerCase().includes(normalizedQuery),
                )?.text ||
                m.content.slice(0, 130) ||
                materialLabels[m.kind],
            })),
        ]
      : [];

  return (
    <div className="app-shell">
      <header className="topbar">
        <Link
          href="/"
          className="brand"
          aria-label="Knowledge Grapht Studio home"
        >
          <StudioLogo size={36} />
          <span className="brand-name">
            Knowledge Grapht<b>Studio</b>
          </span>
        </Link>
        <div className="global-search">
          <Icon name="search" size={19} />
          <input
            ref={searchRef}
            aria-label="Search all course material"
            placeholder="Search materials…"
            value={query}
            onFocus={() => setSearchOpen(true)}
            onChange={(e) => {
              setQuery(e.target.value);
              setSearchOpen(true);
            }}
          />
          <kbd>⌘ K</kbd>
        </div>
        <div className="topbar-actions">
          {session && (
            <button
              className="ai-settings-button"
              onClick={() => setAISetupOpen(true)}
              aria-label="AI settings"
            >
              <Icon name="settings" size={17} />
              <span>{aiLabel(aiPreference)}</span>
            </button>
          )}
          <div className="account-wrap">
            <button
              className="avatar"
              onClick={() => setAccountOpen(!accountOpen)}
              aria-label="Account and connections"
              aria-expanded={accountOpen}
            >
              {session?.user.email?.slice(0, 1).toUpperCase() || "T"}
            </button>
            {accountOpen && (
              <div className="account-menu">
                <strong>
                  {session?.user.email || "Knowledge Grapht Studio"}
                </strong>
                <p>{session ? "Supabase connected" : "Signed out"}</p>
                {session && (
                  <button
                    className="account-ai-button"
                    onClick={() => {
                      setAccountOpen(false);
                      setAISetupOpen(true);
                    }}
                  >
                    <Icon name="settings" size={16} />
                    {aiLabel(aiPreference)}
                    <Icon name="arrow" size={13} />
                  </button>
                )}
                {session && (
                  <button
                    className="account-ai-button"
                    onClick={() => {
                      setAccountOpen(false);
                      setStudyTarget(null);
                      setStudyAssistantOpen(true);
                    }}
                  >
                    <Icon name="chat" size={16} />
                    Study in your chatbot
                    <Icon name="arrow" size={13} />
                  </button>
                )}
                {supabase ? (
                  <button
                    className="small-button"
                    onClick={async () => {
                      if (session) await supabase!.auth.signOut();
                      else setModal("auth");
                      setAccountOpen(false);
                      setGenerationLecture(null);
                      setChatTarget(null);
                    }}
                  >
                    {session ? "Sign out" : "Sign in"}
                  </button>
                ) : (
                  <p className="account-hint">
                    Supabase sign-in will be available when keys are added.
                  </p>
                )}
              </div>
            )}
          </div>
        </div>
      </header>
      <main
        className={`main-content ${course ? "course-main" : ""} ${course && courseView === "workspace" ? "desktop-main" : ""}`}
      >
        {error && (
          <div className="error-banner" role="alert">
            <p>{error}</p>
            <button
              className="icon-button"
              aria-label="Dismiss error"
              onClick={() => setError("")}
            >
              <Icon name="close" size={16} />
            </button>
          </div>
        )}
        {!authReady ? (
          <div className="loading-state">Signing in…</div>
        ) : !supabase ? (
          <div className="empty-state">
            <h2>Connect Supabase</h2>
            <p>
              Add the project URL and public key to .env, then restart the app.
            </p>
          </div>
        ) : !session ? (
          <div className="empty-state">
            <Icon name="graph" size={40} />
            <h1>Knowledge Grapht Studio</h1>
            <p>Your space to study.</p>
            <button className="primary-button" onClick={() => setModal("auth")}>
              Sign in
            </button>
          </div>
        ) : !library ? (
          <div className="loading-state">
            {error
              ? "Check your connection and Supabase schema, then reload."
              : "Opening your workspace…"}
          </div>
        ) : initialCourseId && !course ? (
          <div className="empty-state">
            <h2>Course not found.</h2>
            <Link href="/">Back to your courses</Link>
          </div>
        ) : !course ? (
          <>
            <div className="page-heading">
              <div>
                <h1>Your courses</h1>
              </div>
              <div className="course-add-actions">
                <button
                  className="secondary-button"
                  onClick={() => setJoiningCourse(true)}
                >
                  <Icon name="key" size={16} />
                  Join course
                </button>
                <button
                  className="primary-button"
                  onClick={() => {
                    setNewCourseTermId(
                      selectedTerm === "all"
                        ? library.terms[0]?.id || "new"
                        : selectedTerm,
                    );
                    setModal("course");
                  }}
                >
                  <Icon name="plus" size={17} /> New course
                </button>
              </div>
            </div>
            <div className="section-heading">
              <h2>
                My classroom <span>{visibleCourses.length}</span>
              </h2>
              {library.terms.length > 0 && (
                <div className="term-controls">
                  <select
                    aria-label="Filter courses by term"
                    value={selectedTerm}
                    onChange={(e) => setSelectedTerm(e.target.value)}
                  >
                    <option value="all">All terms</option>
                    {library.terms.map((term) => (
                      <option key={term.id} value={term.id}>
                        {term.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
            <div className="course-grid">
              {visibleCourses.map((c) => {
                const count = library.lectures.filter(
                  (l) => l.course_id === c.id && !l.parent_lesson_id,
                ).length;
                const materials = library.materials.filter(
                  (m) => m.course_id === c.id,
                ).length;
                return (
                  <Link
                    className={`course-card ${c.color}`}
                    key={c.id}
                    href={`/courses/${c.id}`}
                  >
                    <div className="course-card-body">
                      <div className="course-card-meta">
                        <span>{c.code}</span>
                        <span>{termName(c.term_id)}</span>
                      </div>
                      <h3>{c.title}</h3>
                      {library.instructorCourses?.some(
                        (link) => link.course_id === c.id,
                      ) && (
                        <span className="instructor-badge">
                          Instructor course
                        </span>
                      )}
                      <div className="course-card-footer">
                        <span>
                          <Icon name="book" size={15} />
                          {count}{" "}
                          {library.instructorCourses?.some(
                            (link) => link.course_id === c.id,
                          )
                            ? count === 1
                              ? "lesson"
                              : "lessons"
                            : count === 1
                              ? "lecture"
                              : "lectures"}
                        </span>
                        <span>{materials} materials</span>
                        <Icon name="arrow" size={17} />
                      </div>
                    </div>
                  </Link>
                );
              })}
            </div>
            {!visibleCourses.length && (
              <div className="empty-state">
                <h3>No courses</h3>
              </div>
            )}
            {!!library.materials.length && (
              <section className="pick-up-section">
                <div className="section-heading">
                  <h2>Materials</h2>
                </div>
                <div className="recent-list">
                  {library.materials
                    .filter(
                      (m) =>
                        m.kind === "notes" ||
                        m.kind === "annotated_slides" ||
                        m.kind === "slides",
                    )
                    .slice(0, 3)
                    .map((m) => (
                      <button
                        className="recent-item"
                        key={m.id}
                        onClick={() => openMaterial(m)}
                      >
                        <span className={`file-icon ${m.kind}`}>
                          <Icon name={m.kind} />
                        </span>
                        <div>
                          <strong>
                            {m.title}
                            {m.is_ai_generated && (
                              <span className="ai-badge">AI generated</span>
                            )}
                          </strong>
                          <span>
                            {
                              library.courses.find((c) => c.id === m.course_id)
                                ?.code
                            }{" "}
                            <b>·</b>{" "}
                            {
                              library.lectures.find(
                                (l) => l.id === m.lecture_id,
                              )?.title
                            }
                          </span>
                        </div>
                        <Icon name="arrow" size={17} />
                      </button>
                    ))}
                </div>
              </section>
            )}
          </>
        ) : (
          <>
            <CourseHeader
              course={course}
              courseView={courseView}
              onViewChange={(view) => {
                // A lesson page is its own URL; leaving it returns to the course page.
                if (initialPracticeLectureId || initialPracticeReviewId) router.push(`/courses/${course.id}?view=${view}`);
                else setCourseView(view);
              }}
            />
            <div
              id="desktop-view"
              role="tabpanel"
              aria-labelledby="workspace-tab"
              hidden={courseView !== "workspace"}
            >
              {courseView === "workspace" && (
                <DesktopWorkspace
                  key={`${session.user.id}:${course.id}`}
                  ownerId={session.user.id}
                  courseId={course.id}
                  materials={library.materials.filter(
                    (material) => material.course_id === course.id,
                  )}
                  lectures={lectures}
                  request={desktopRequest}
                  onUpload={() => {
                    setDestinationLectureId(null);
                    setModal("upload");
                  }}
                  onCreateNote={createNote}
                  onSaveNote={saveNote}
                  onPreview={setPreviewMaterial}
                  onRemove={requestRemoval}
                  studyAssistant={studyAssistant}
                  onStudy={(material) =>
                    previewStudy({
                      kind: "note",
                      title: material.title,
                      courseTitle: course.title,
                    })
                  }
                />
              )}
            </div>
            <div
              id="study-view"
              role="tabpanel"
              aria-labelledby="study-tab"
              hidden={courseView !== "study"}
            >
              {courseView === "study" && (
                <CourseStudyView
                  key={`${session.user.id}:${course.id}`}
                  courseId={course.id}
                  ownerId={session.user.id}
                  lectures={lectures}
                  instructorLessons={(library.instructorLessons ?? []).filter((lesson) => lesson.course_id === course.id)}
                  instructorLectureIds={library.instructorLectureIds}
                  materials={library.materials.filter((material) => material.course_id === course.id)}
                  isInstructorCourse={!!instructorCourse}
                  expandedLectureId={expanded}
                  onExpand={setExpanded}
                  onUpload={(lectureId) => { setDestinationLectureId(lectureId); setModal("upload"); }}
                  onNewLecture={() => setModal("lecture")}
                  onNewFolder={(lessonId) => { setFolderParentId(lessonId); setModal("lecture-folder"); }}
                  onNewNote={(lectureId) => { setDestinationLectureId(lectureId); setModal("note"); }}
                  onDeleteLesson={requestLessonDeletion}
                  onOpenMaterial={openMaterial}
                  onPreviewMaterial={setPreviewMaterial}
                  onRemoveMaterial={requestRemoval}
                  error={noteGeneration.error}
                />
              )}
            </div>
            <div
              id="practice-view"
              role="tabpanel"
              aria-labelledby="practice-tab"
              tabIndex={0}
              hidden={courseView !== "practice"}
            >
              {courseView === "practice" && (
                !instructorCourse ? (
                  <p className="course-practice-status">Join an instructor course to see its practice sets.</p>
                ) : initialPracticeReviewId ? (
                  <ExamReviewView key={`${session.user.id}:${course.id}:${initialPracticeReviewId}`} courseId={course.id} reviewId={initialPracticeReviewId} />
                ) : initialPracticeLectureId ? (
                  (() => {
                    const lecture = lectures.find((item) => item.id === initialPracticeLectureId);
                    const lesson = library.instructorLessons?.find((item) => item.lecture_id === initialPracticeLectureId);
                    return lecture && lesson ? (
                      <PracticeLessonView key={lecture.id} courseId={course.id} lecture={lecture} instructorLesson={lesson} />
                    ) : (
                      <p className="course-practice-status">
                        This lesson isn’t available for practice. <Link href={`/courses/${course.id}?view=practice`}>Back to practice</Link>
                      </p>
                    );
                  })()
                ) : (
                  <CoursePracticeView
                    key={`${session.user.id}:${course.id}`}
                    courseId={course.id}
                    lectures={lectures}
                    instructorLessons={library.instructorLessons ?? []}
                  />
                )
              )}
            </div>
          </>
        )}
      </main>
      {previewMaterial && library && (
        <MaterialPreview
          key={previewMaterial.id}
          material={previewMaterial}
          materials={library.materials.filter(
            (item) => item.course_id === previewMaterial.course_id,
          )}
          onClose={() => setPreviewMaterial(null)}
          onOpenWorkspace={openMaterial}
          onRemove={requestRemoval}
        />
      )}
      {removingMaterial && (
        <RemoveMaterialDialog
          material={removingMaterial}
          onRemove={confirmRemoval}
          onClose={() => setRemovingMaterial(null)}
        />
      )}
      {deletingLesson && (
        <ConfirmRemovalDialog
          title="Delete this lesson?"
          itemTitle={deletingLesson.title}
          description="This permanently deletes the lesson and its chat history. Files and notes will move to Course materials."
          confirmLabel="Delete lesson"
          pendingLabel="Deleting…"
          onRemove={confirmLessonDeletion}
          onClose={() => setDeletingLesson(null)}
        />
      )}
      {chatVisible && course && chatConnection && (
        <ChatSidebar
          preference={chatConnection}
          key={`${session!.user.id}.${course.id}.${chatTarget?.lectureId || "course"}`}
          course={course}
          lecture={chatLecture}
          materials={
            library?.materials.filter(
              (material) =>
                material.course_id === course.id &&
                (!chatTarget?.lectureId ||
                  material.lecture_id === chatTarget.lectureId),
            ) || []
          }
          onClose={() => setChatTarget(null)}
          onOpenMaterial={(id) => {
            const material = library?.materials.find(
              (item) => item.id === id && item.course_id === course.id,
            );
            if (material) openMaterial(material);
            else
              setError(
                "This source is no longer available in the current course.",
              );
          }}
        />
      )}
      {searchOpen && (
        <>
          <button
            className="search-scrim"
            aria-label="Close search"
            onClick={() => setSearchOpen(false)}
          />
          <section className="search-popover" aria-label="Search results">
            <div className="search-filters">
              {kinds.map((k) => (
                <button
                  key={k.value}
                  className={filter === k.value ? "selected" : ""}
                  onClick={() => setFilter(k.value)}
                >
                  {k.label}
                </button>
              ))}
              <select
                aria-label="Filter search by course"
                value={searchCourse}
                onChange={(e) => setSearchCourse(e.target.value)}
              >
                <option value="all">All courses</option>
                {library?.courses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.code}
                  </option>
                ))}
              </select>
            </div>
            {!normalizedQuery ? (
              <div className="search-empty">
                <Icon name="search" size={26} />
                <h3>Search materials</h3>
              </div>
            ) : results.length ? (
              <div className="search-results">
                <span className="result-count">{results.length} results</span>
                {results.map((r) => (
                  <button
                    key={r.id}
                    onClick={() => {
                      if ("material" in r) openMaterial(r.material);
                      else {
                        setExpanded(r.lecture.id);
                        setSearchOpen(false);
                        setQuery("");
                        if (r.course_id !== initialCourseId)
                          router.push(
                            `/courses/${r.course_id}?lecture=${r.lecture.id}`,
                          );
                      }
                    }}
                  >
                    <span className={`file-icon ${r.kind}`}>
                      <Icon name={r.kind === "lecture" ? "book" : r.kind} />
                    </span>
                    <div>
                      <strong>
                        {r.title}
                        {"material" in r && r.material.is_ai_generated && (
                          <span className="ai-badge">AI generated</span>
                        )}
                      </strong>
                      <p>{r.text}</p>
                      <small>
                        {
                          library?.courses.find((c) => c.id === r.course_id)
                            ?.code
                        }{" "}
                        · {r.kind}
                      </small>
                    </div>
                    <Icon name="arrow" size={16} />
                  </button>
                ))}
              </div>
            ) : (
              <div className="search-empty">
                <h3>No results</h3>
              </div>
            )}
          </section>
        </>
      )}
      {generationLecture && notesConnection && (
        <GenerateNotesDialog
          preference={notesConnection}
          key={generationLecture.id}
          lecture={generationLecture}
          materials={
            library?.materials.filter(
              (material) => material.lecture_id === generationLecture.id,
            ) || []
          }
          onClose={() => setGenerationLecture(null)}
          onStart={async (transcriptId, slideIds) => {
            await noteGeneration.start(
              generationLecture.id,
              transcriptId,
              slideIds,
            );
            setGenerationLecture(null);
          }}
        />
      )}
      {session && aiSetupOpen && (
        <AISetup
          user={session.user}
          preference={aiPreference}
          onClose={() => setAISetupOpen(false)}
          onDone={(_preference, user) => {
            setSession((current) => (current ? { ...current, user } : current));
            setAISetupOpen(false);
            setChatTarget(null);
          }}
        />
      )}
      {session && library && joiningCourse && (
        <JoinCourseDialog
          terms={library.terms}
          onClose={() => setJoiningCourse(false)}
          onJoined={async (courseId) => {
            setLibrary(await loadLibrary());
            setSelectedTerm("all");
            setJoiningCourse(false);
            router.push(`/courses/${courseId}`);
          }}
        />
      )}
      {session && studyAssistantOpen && (
        <StudyAssistantSetup
          user={session.user}
          target={studyTarget}
          onClose={() => setStudyAssistantOpen(false)}
          onDone={(user) => {
            setSession((current) => (current ? { ...current, user } : current));
            setStudyAssistantOpen(false);
          }}
        />
      )}
      {noteSave && (
        <NoteDestinationDialog
          title={noteSave.title}
          lectures={
            library?.lectures.filter(
              (lecture) => lecture.course_id === noteSave.material.course_id,
            ).map((lecture) => lecture.parent_lesson_id
              ? { ...lecture, title: lectureDestinationLabel(lecture, library.lectures) }
              : lecture) || []
          }
          onCancel={() => {
            noteSave.reject(
              Object.assign(new Error("Save canceled."), {
                name: "NoteSaveCanceled",
              }),
            );
            setNoteSave(null);
          }}
          onSave={async (lectureId) => {
            if (
              lectureId &&
              !library?.lectures.some(
                (lecture) =>
                  lecture.id === lectureId &&
                  lecture.course_id === noteSave.material.course_id,
              )
            )
              throw new Error("Choose a lecture in this course.");
            await saveRecord("materials", {
              ...noteSave.material,
              content: noteSave.content,
              title: noteSave.title,
              lecture_id: lectureId,
              generation_metadata: {
                ...noteSave.material.generation_metadata,
                desk_needs_destination: false,
              },
            });
            noteSave.resolve();
            setNoteSave(null);
          }}
        />
      )}
      {modal === "auth" && <AuthModal onClose={() => setModal(null)} />}
      {modal && modal !== "auth" && (
        <div
          className="modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget && !busy) setModal(null);
          }}
        >
          <section
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="modal-title"
          >
            <button
              className="modal-close icon-button"
              disabled={busy}
              onClick={() => setModal(null)}
              aria-label="Close dialog"
            >
              <Icon name="close" />
            </button>
            <h2 id="modal-title">
              {modal === "course"
                ? "New course"
                : modal === "lecture"
                  ? "New lecture"
                  : modal === "lecture-folder" ? "New lecture folder"
                    : modal === "note" ? "New note" : "Add material"}
            </h2>
            <form
              onSubmit={async (event) => {
                event.preventDefault();
                if (!library) return;
                setBusy(true);
                setError("");
                const data = new FormData(event.currentTarget);
                try {
                  if (!session) throw new Error("Sign in first.");
                  if (modal === "course") {
                    let termId = String(data.get("term_id"));
                    if (termId === "new") {
                      const term: Term = {
                        id: crypto.randomUUID(),
                        owner_id: session.user.id,
                        name: String(data.get("term_name")).trim(),
                        kind: String(data.get("term_kind")) as Term["kind"],
                        starts_on: null,
                        ends_on: null,
                      };
                      await saveRecord("terms", term);
                      termId = term.id;
                      setNewCourseTermId(term.id);
                      setSelectedTerm(term.id);
                    }
                    const newCourse: Course = {
                      id: crypto.randomUUID(),
                      owner_id: session.user.id,
                      code: String(data.get("code")).trim(),
                      title: String(data.get("title")).trim(),
                      term_id: termId,
                      icon: "book",
                      color: "blue",
                    };
                    await saveRecord("courses", newCourse);
                    setModal(null);
                    router.push(`/courses/${newCourse.id}`);
                   } else if ((modal === "lecture" || modal === "lecture-folder") && course) {
                     const parent = modal === "lecture-folder"
                       ? library.instructorLessons?.find((lesson) => lesson.course_id === course.id && lesson.lecture_id === folderParentId)
                       : undefined;
                     if (modal === "lecture-folder" && !parent) throw new Error("Choose an instructor lesson for this folder.");
                     const date = String(data.get("date"));
                     const record: Lecture = {
                      id: crypto.randomUUID(),
                      owner_id: session.user.id,
                      course_id: course.id,
                       title: String(data.get("title")).trim() || (parent ? prettyDate(date) : ""),
                       lecture_date: date,
                       ...(parent && { parent_lesson_id: parent.lecture_id }),
                    };
                    await saveRecord("lectures", record);
                     setExpanded(record.id);
                     setModal(null);
                   } else if (modal === "note" && course) {
                     const folder = lectures.find((lecture) => lecture.id === destinationLectureId && lecture.parent_lesson_id);
                     const title = String(data.get("title")).trim();
                     if (!folder || !title) throw new Error("Choose a lecture folder and enter a note title.");
                     const material = await createNote(title, folder.id);
                     setModal(null);
                     openMaterial(material);
                   } else if (modal === "upload" && course) {
                    const file = data.get("file") as File;
                    if (!file?.size)
                      throw new Error("Choose a non-empty file.");
                    const material = await uploadMaterial(
                      {
                        file,
                        ownerId: session.user.id,
                        courseId: course.id,
                        lectureId: String(data.get("lecture_id")) || null,
                        title: String(data.get("title") || file.name),
                        kind: String(data.get("kind")) as MaterialKind,
                      },
                      setUploadProgress,
                    );
                    setLibrary((previous) =>
                      previous
                        ? {
                            ...previous,
                            materials: [...previous.materials, material],
                          }
                        : previous,
                    );
                    setModal(null);
                    setUploadProgress("");
                  }
                } catch (e) {
                  setError(
                    e instanceof Error
                      ? e.message
                      : "Couldn’t save. Try again.",
                  );
                } finally {
                  setBusy(false);
                }
              }}
            >
              {modal === "course" ? (
                <>
                  <label>
                    Course code
                    <input
                      name="code"
                      placeholder="CSE 251U"
                      required
                      maxLength={30}
                      autoFocus
                    />
                  </label>
                  <label>
                    Course name
                    <input
                      name="title"
                      placeholder="Course name"
                      required
                      maxLength={100}
                    />
                  </label>
                  <label>
                    Term
                    <select
                      name="term_id"
                      value={newCourseTermId}
                      onChange={(event) =>
                        setNewCourseTermId(event.target.value)
                      }
                      required
                    >
                      {library?.terms.map((term) => (
                        <option key={term.id} value={term.id}>
                          {term.name}
                        </option>
                      ))}
                      <option value="new">New term…</option>
                    </select>
                  </label>
                  {newCourseTermId === "new" && (
                    <div className="form-row">
                      <label>
                        Term name
                        <input
                          name="term_name"
                          placeholder="Fall 2026"
                          required
                          maxLength={100}
                        />
                      </label>
                      <label>
                        Calendar
                        <select name="term_kind">
                          <option value="quarter">Quarter</option>
                          <option value="semester">Semester</option>
                        </select>
                      </label>
                    </div>
                  )}
                </>
               ) : modal === "lecture" || modal === "lecture-folder" ? (
                 <>
                   <label>
                     {modal === "lecture-folder" ? "Folder name (optional)" : "Lecture title"}
                     <input
                       name="title"
                       placeholder={modal === "lecture-folder" ? "Defaults to the lecture date" : "Lecture title"}
                       required={modal === "lecture"}
                      autoFocus
                    />
                  </label>
                  <label>
                    Date
                    <input
                      name="date"
                      type="date"
                       defaultValue={localToday()}
                      required
                    />
                  </label>
                 </>
               ) : modal === "note" ? (
                 <label>
                   Note title
                   <input name="title" required autoFocus />
                 </label>
               ) : (
                <>
                  <label>
                    Material name
                    <input
                      name="title"
                      placeholder="e.g. My annotated slides"
                      autoFocus
                    />
                  </label>
                  <label>
                    Lecture
                    <select
                      name="lecture_id"
                       defaultValue={destinationLectureId || ""}
                    >
                      <option value="">Course-wide material</option>
                      {lectures.map((lecture) => (
                        <option key={lecture.id} value={lecture.id}>
                           {lectureDestinationLabel(lecture, lectures)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Type
                    <select name="kind" defaultValue="slides">
                      {Object.entries(materialLabels).map(([value, label]) => (
                        <option value={value} key={value}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="file-input-label">
                    <Icon name="upload" size={25} />
                    <span>Choose a file</span>
                    <input
                      name="file"
                      type="file"
                      accept=".pdf,.mp4,.mov,.webm,.mp3,.m4a,.wav,.ogg,.txt,.md,.vtt,.srt,.json"
                      required
                    />
                  </label>
                  {busy && uploadProgress && (
                    <p className="form-message" role="status">
                      {uploadProgress}
                    </p>
                  )}
                </>
              )}

              {error && (
                <p className="inline-error" role="alert">
                  {error}
                </p>
              )}
              <button className="primary-button" disabled={busy}>
                {busy
                  ? "Saving…"
                  : modal === "course"
                    ? "Create course"
                     : modal === "lecture"
                       ? "Create lecture stack"
                       : modal === "lecture-folder" ? "Create lecture folder"
                         : modal === "note" ? "Create note" : "Add material"}
                <Icon name="arrow" size={16} />
              </button>
            </form>
          </section>
        </div>
      )}
    </div>
  );
}
