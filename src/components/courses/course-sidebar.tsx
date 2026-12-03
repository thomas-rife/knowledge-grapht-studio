"use client";

import type { Lecture, Material } from "@/lib/types";
import { Icon } from "@/components/ui/icon";
import { MaterialList, type MaterialActions } from "@/components/materials/material-list";
import { LessonStack, type CourseLesson } from "./lesson-stack";

export function CourseSidebar({ lessons, courseMaterials, ownerId, isInstructorCourse, isOpen, expandedLectureId, focusedTopicId, activeLessonId, onToggleLessonGraph, error, onToggle, onExpand, onHoverLesson, onHoverEnd, onHoverTopic, onFocusTopic, onUpload, onNewLecture, onNewFolder, onNewNote, onDeleteLesson, ...materialActions }: MaterialActions & {
  lessons: CourseLesson[];
  courseMaterials: Material[];
  ownerId: string;
  isInstructorCourse: boolean;
  isOpen: boolean;
  expandedLectureId: string | null;
  focusedTopicId: string | null;
  activeLessonId?: string | null;
  onToggleLessonGraph?: (lessonId: string) => void;
  error?: string;
  onToggle: () => void;
  onExpand: (lectureId: string | null) => void;
  onHoverLesson: (lessonId: string, topicIds: string[]) => void;
  onHoverEnd: () => void;
  onHoverTopic?: (nodeId: string | null) => void;
  onFocusTopic: (nodeId: string) => void;
  onUpload: (lectureId: string | null) => void;
  onNewLecture: () => void;
  onNewFolder?: (lessonId: string) => void;
  onNewNote?: (lectureId: string) => void;
  onDeleteLesson?: (lecture: Lecture) => void;
}) {
  return (
    <section className={isInstructorCourse ? `lesson-dock ${isOpen ? "is-open" : "is-collapsed"}` : undefined} aria-label={isInstructorCourse ? "Lessons and course materials" : "Lectures and course materials"}>
      {isInstructorCourse && (
        <button className="lesson-sheet-toggle" aria-expanded={isOpen} aria-controls="lesson-dock-content" onClick={onToggle}>
          <span className="sheet-handle" /><span>Lessons & materials <span className="muted">{lessons.length}</span></span><Icon name="chevron" size={16} />
        </button>
      )}
      <div id="lesson-dock-content" className="lesson-dock-content">
        <div className="section-heading stacks-heading">
          <div><h2>{isInstructorCourse ? "Lesson stacks" : "Lecture stacks"} <span>{lessons.length}</span></h2></div>
          <div className="term-controls">
            <button className="secondary-button" onClick={() => onUpload(null)}><Icon name="upload" size={16} /> Upload</button>
            <button className="secondary-button" onClick={onNewLecture}><Icon name="plus" size={16} /> New lecture</button>
          </div>
        </div>
        {!lessons.length && (
          <div className="empty-state">
            <Icon name="book" size={32} /><h3>No lectures</h3>
            <button className="primary-button" onClick={onNewLecture}>Add a lecture</button>
          </div>
        )}
        {error && <div className="inline-error" role="alert">{error}</div>}
        <div className="stacks-grid">
          {lessons.map((lesson) => {
            const expandedFolderId = lesson.folders?.find(({ lecture }) => lecture.id === expandedLectureId)?.lecture.id;
            const expanded = expandedLectureId === lesson.lecture.id || !!expandedFolderId;
            return (
              <LessonStack
                key={lesson.lecture.id}
                lesson={lesson}
                ownerId={ownerId}
                expanded={expanded}
                expandedFolderId={expandedFolderId}
                focusedTopicId={focusedTopicId}
                graphActive={activeLessonId === lesson.lecture.id}
                onToggleGraph={isInstructorCourse && onToggleLessonGraph ? () => onToggleLessonGraph(lesson.lecture.id) : undefined}
                onExpand={() => onExpand(expanded ? null : lesson.lecture.id)}
                onHover={() => onHoverLesson(lesson.lecture.id, lesson.topics.flatMap((topic) => topic.nodeId ? [topic.nodeId] : []))}
                onHoverEnd={onHoverEnd}
                onHoverTopic={onHoverTopic}
                onFocusTopic={onFocusTopic}
                onAddMaterial={onUpload}
                onNewFolder={onNewFolder}
                onNewNote={onNewNote}
                onDeleteLesson={onDeleteLesson}
                {...materialActions}
              />
            );
          })}
        </div>
        {courseMaterials.length > 0 && (
          <section className="course-material-section">
            <div className="section-heading"><h2>Course materials</h2></div>
            <div className="course-material-list"><MaterialList materials={courseMaterials} ownerId={ownerId} {...materialActions} /></div>
          </section>
        )}
      </div>
    </section>
  );
}
