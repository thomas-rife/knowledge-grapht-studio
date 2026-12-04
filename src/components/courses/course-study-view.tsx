"use client";

import dynamic from "next/dynamic";
import { useLayoutEffect, useMemo, useRef, type RefObject } from "react";
import type { InstructorLesson, Lecture, Material } from "@/lib/types";
import { lessonTopics, lessonGraphSubset } from "@/lib/courses/graph";
import type { MaterialActions } from "@/components/materials/material-list";
import { CourseSidebar } from "./course-sidebar";
import { useCourseMap } from "./graph/use-course-map";
import { isUpcomingLesson } from "@/lib/lesson-dates";

const InstructorGraphView = dynamic(
  () => import("./graph/instructor-graph").then((module) => module.InstructorGraphView),
  { ssr: false },
);

export function CourseStudyView({ courseId, ownerId, lectures, instructorLessons, instructorLectureIds, materials, isInstructorCourse, expandedLectureId, onExpand, onUpload, onNewLecture, onNewFolder, onNewNote, onDeleteLesson, error, ...materialActions }: MaterialActions & {
  courseId: string;
  ownerId: string;
  lectures: Lecture[];
  instructorLessons: InstructorLesson[];
  instructorLectureIds?: string[];
  materials: Material[];
  isInstructorCourse: boolean;
  expandedLectureId: string | null;
  onExpand: (lectureId: string | null) => void;
  onUpload: (lectureId: string | null) => void;
  onNewLecture: () => void;
  onNewFolder: (lessonId: string) => void;
  onNewNote: (lectureId: string) => void;
  onDeleteLesson: (lecture: Lecture) => void;
  error?: string;
}) {
  const map = useCourseMap();
  const container = useRef<HTMLDivElement>(null);
  const jumpedToLesson = useRef<string | null>(null);
  useFillToBottom(container, isInstructorCourse);
  useLayoutEffect(() => {
    if (!expandedLectureId || jumpedToLesson.current === expandedLectureId) return;
    const id = `lesson-${expandedLectureId}`;
    if (window.location.hash !== `#${id}`) return;
    const stack = document.getElementById(id);
    if (!stack || !container.current?.contains(stack)) return;
    jumpedToLesson.current = expandedLectureId;
    stack.scrollIntoView({ block: "start" });
    stack.querySelector<HTMLButtonElement>(".stack-trigger")?.focus({ preventScroll: true });
  }, [expandedLectureId]);
  const lessons = useMemo(() => {
    const filesByLecture = new Map<string, Material[]>();
    for (const material of materials) {
      if (!material.lecture_id) continue;
      const files = filesByLecture.get(material.lecture_id) ?? [];
      files.push(material);
      filesByLecture.set(material.lecture_id, files);
    }
    return lectures.filter((lecture) => !lecture.parent_lesson_id).map((lecture) => {
      const instructorLesson = instructorLessons.find((lesson) => lesson.lecture_id === lecture.id);
      return {
        lecture,
        topics: instructorLesson ? lessonTopics(instructorLesson, map.graph) : [],
        materials: filesByLecture.get(lecture.id) ?? [],
        folders: lectures.filter((folder) => folder.parent_lesson_id === lecture.id)
          .map((folder) => ({ lecture: folder, materials: filesByLecture.get(folder.id) ?? [] })),
        fromInstructor: Boolean(instructorLesson),
        isInstructorCopy: instructorLectureIds?.includes(lecture.id),
      };
    });
  }, [lectures, instructorLessons, instructorLectureIds, materials, map.graph]);
  const mapLessons = useMemo(() => lessons.map(({ lecture, topics }) => ({
    id: lecture.id, title: lecture.title, topicIds: topics.flatMap(topic => topic.nodeId ? [topic.nodeId] : []),
    upcoming: isUpcomingLesson(lecture.lecture_date),
  })), [lessons]);
  const lessonTopicIds = useMemo(() => {
    const lesson = lessons.find((item) => item.lecture.id === map.activeLessonId);
    return lesson ? lesson.topics.flatMap((topic) => topic.nodeId ? [topic.nodeId] : []) : null;
  }, [lessons, map.activeLessonId]);
  const visibleTopicIds = useMemo(() => {
    const lesson = lessons.find((item) => item.lecture.id === map.activeLessonId);
    if (!lesson || !map.graph) return null;
    return lessonGraphSubset(map.graph, lesson.topics.flatMap((topic) => topic.nodeId ? [topic.nodeId] : [])).nodes.map((node) => node.id);
  }, [lessons, map.graph, map.activeLessonId]);

  return (
    <div ref={container} className={isInstructorCourse ? "course-study-map" : undefined}>
      <CourseSidebar
        lessons={lessons}
        courseMaterials={materials.filter((material) => !material.lecture_id)}
        ownerId={ownerId}
        isInstructorCourse={isInstructorCourse}
        isOpen={map.sidebarOpen}
        expandedLectureId={expandedLectureId}
        focusedTopicId={map.focusRequest?.nodeId ?? null}
        activeLessonId={map.activeLessonId}
        onToggleLessonGraph={map.toggleLessonGraph}
        error={error}
        onToggle={map.toggleSidebar}
        onExpand={onExpand}
        onHoverLesson={map.highlightLesson}
        onHoverEnd={map.clearHighlight}
        onHoverTopic={map.hoverTopic}
        onFocusTopic={(nodeId) => map.focusTopic(nodeId, !!visibleTopicIds?.includes(nodeId))}
        onUpload={onUpload}
        onNewLecture={onNewLecture}
        onNewFolder={onNewFolder}
        onNewNote={onNewNote}
        onDeleteLesson={onDeleteLesson}
        {...materialActions}
      />
      {isInstructorCourse && (
        <InstructorGraphView
          courseId={courseId}
          lessons={mapLessons}
          onGraphLoaded={map.setGraph}
          focusRequest={map.focusRequest}
          highlightedIds={map.highlightedIds}
          highlightedLessonId={map.highlightedLessonId}
          highlightedTopicId={map.highlightedTopicId}
          visibleTopicIds={visibleTopicIds}
          lessonTopicIds={lessonTopicIds}
          onAllTopics={map.showAllTopics}
          activeLessonId={map.activeLessonId}
          fullGraph={map.fullGraph}
          onToggleFullGraph={map.toggleFullGraph}
        />
      )}
    </div>
  );
}

/** Publishes the element's distance from the top of the page so CSS can fill to the window's bottom. */
export function useFillToBottom(ref: RefObject<HTMLDivElement | null>, enabled: boolean) {
  useLayoutEffect(() => {
    const element = ref.current;
    if (!enabled || !element) return;
    let frame = 0;
    const update = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const top = element.getBoundingClientRect().top + window.scrollY;
        element.style.setProperty("--study-map-top", `${Math.max(0, Math.round(top))}px`);
      });
    };
    update();
    // Content above the map (banners, headings) can change height without a window resize.
    const observer = new ResizeObserver(update);
    observer.observe(document.body);
    window.addEventListener("resize", update);
    return () => { cancelAnimationFrame(frame); observer.disconnect(); window.removeEventListener("resize", update); };
  }, [ref, enabled]);
}
