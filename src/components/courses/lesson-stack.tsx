"use client";

import type { Lecture, Material } from "@/lib/types";
import type { LessonTopic } from "@/lib/courses/graph";
import { Icon } from "@/components/ui/icon";
import { formatLessonDate, isUpcomingLesson } from "@/lib/lesson-dates";
import { MaterialList, type MaterialActions } from "@/components/materials/material-list";

export type CourseLesson = {
  lecture: Lecture;
  topics: LessonTopic[];
  materials: Material[];
  folders?: { lecture: Lecture; materials: Material[] }[];
  fromInstructor?: boolean;
  isInstructorCopy?: boolean;
};

export function LessonStack({ lesson, ownerId, expanded, expandedFolderId, focusedTopicId, graphActive = false, onToggleGraph, onExpand, onHover, onHoverEnd, onHoverTopic, onFocusTopic, onAddMaterial, onNewFolder, onNewNote, onDeleteLesson, ...materialActions }: MaterialActions & {
  lesson: CourseLesson;
  ownerId: string;
  expanded: boolean;
  expandedFolderId?: string | null;
  focusedTopicId: string | null;
  graphActive?: boolean;
  onToggleGraph?: () => void;
  onExpand: () => void;
  onHover: () => void;
  onHoverEnd: () => void;
  onFocusTopic: (nodeId: string) => void;
  /** Topic tag hover; null when the pointer leaves the tag. */
  onHoverTopic?: (nodeId: string | null) => void;
  onAddMaterial: (lectureId: string) => void;
  onNewFolder?: (lessonId: string) => void;
  onNewNote?: (lectureId: string) => void;
  onDeleteLesson?: (lecture: Lecture) => void;
}) {
  const { lecture, topics, materials, folders } = lesson;
  const upcoming = isUpcomingLesson(lecture.lecture_date);
  return (
    <div
      id={`lesson-${lecture.id}`}
      className={`stack-card ${expanded ? "expanded" : ""}${upcoming ? " is-upcoming" : ""}`}
      onMouseEnter={onHover}
      onMouseLeave={onHoverEnd}
      onFocus={onHover}
      onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) onHoverEnd(); }}
    >
      <div className="lesson-stack-header">
        <button className="stack-trigger" aria-expanded={expanded} aria-controls={`lesson-${lecture.id}-details`} onClick={onExpand}>
          <span className="lesson-stack-date">
            {upcoming && "Upcoming · "}<time dateTime={lecture.lecture_date}>{formatLessonDate(lecture.lecture_date)}</time>
          </span>
          <div className="lesson-title-row"><h3>{lecture.title}</h3></div>
        </button>
        {onToggleGraph && (
          <button
            type="button"
            className="lesson-focus-button"
            aria-pressed={graphActive}
            aria-label={graphActive ? `Show all lessons (leave ${lecture.title})` : `Focus this lesson: ${lecture.title}`}
            disabled={!graphActive && !topics.some((topic) => topic.nodeId)}
            title={graphActive ? "Show all lessons" : topics.some((topic) => topic.nodeId) ? "Focus this lesson" : "No linked graph topics for this lesson"}
            onClick={onToggleGraph}
          ><Icon name="map" size={16} /></button>
        )}
        {onDeleteLesson && !lesson.isInstructorCopy && !lesson.fromInstructor && lecture.owner_id === ownerId && (
          <button
            type="button"
            className="lesson-delete-button"
            aria-label={`Delete lesson: ${lecture.title}`}
            title="Delete lesson"
            onClick={() => onDeleteLesson(lecture)}
          ><Icon name="trash" size={15} /></button>
        )}
        <button
          type="button"
          className="lesson-expand-button"
          aria-label={`${expanded ? "Collapse" : "Expand"} ${lecture.title}`}
          aria-expanded={expanded}
          aria-controls={`lesson-${lecture.id}-details`}
          onClick={onExpand}
        ><Icon name="chevron" size={15} /></button>
      </div>
      {topics.length > 0 && (
        <div className="lesson-topic-tags" data-graph-active={graphActive}>
          {topics.map((topic, index) => (
            <button
              type="button"
              className="lesson-topic-tag"
              key={topic.nodeId ?? `${topic.label}:${index}`}
              disabled={!topic.nodeId}
              aria-pressed={!graphActive && !!topic.nodeId && focusedTopicId === topic.nodeId}
              title={!topic.nodeId ? "This topic is not linked to a current graph node" : graphActive ? `${topic.label} is highlighted in the lesson graph` : `Focus ${topic.label} in the course map`}
              // With this lesson's graph showing, tags only highlight on hover; clicking doesn't re-centre.
              onClick={() => { if (topic.nodeId && !graphActive) onFocusTopic(topic.nodeId); }}
              onMouseEnter={() => { if (topic.nodeId) onHoverTopic?.(topic.nodeId); }}
              onMouseLeave={() => onHoverTopic?.(null)}
              onFocus={() => { if (topic.nodeId) onHoverTopic?.(topic.nodeId); }}
              onBlur={() => onHoverTopic?.(null)}
            >{topic.label}</button>
          ))}
        </div>
      )}
      {expanded && (
        <div id={`lesson-${lecture.id}-details`}>
          <div className="stack-materials">
            {(folders?.length || (lesson.fromInstructor && onNewFolder)) ? (
              <section className="lesson-folders" aria-label="Lecture folders">
                <div className="lesson-folders-heading">
                  <h4>Lecture folders</h4>
                  {lesson.fromInstructor && onNewFolder && (
                    <button type="button" className="stack-upload" onClick={() => onNewFolder(lecture.id)}>
                      <Icon name="plus" size={14} /> Add lecture folder
                    </button>
                  )}
                </div>
                {folders?.map(({ lecture: folder, materials: files }) => {
                  const date = formatLessonDate(folder.lecture_date);
                  return (
                    <details className="lesson-folder" key={folder.id} open={expandedFolderId === folder.id || undefined}>
                      <summary>
                        <Icon name="folder" size={16} />
                        <span><time dateTime={folder.lecture_date}>{date}</time>{folder.title !== date && ` · ${folder.title}`}</span>
                        <Icon name="chevron" size={14} />
                      </summary>
                      <div className="lesson-folder-files">
                        <MaterialList materials={files} ownerId={ownerId} {...materialActions} />
                        <div className="lesson-folder-actions">
                          {onNewNote && (
                            <button type="button" className="stack-upload" onClick={() => onNewNote(folder.id)}>
                              <Icon name="notes" size={15} /> New note
                            </button>
                          )}
                          <button type="button" className="stack-upload" onClick={() => onAddMaterial(folder.id)}>
                            <Icon name="upload" size={15} /> Upload
                          </button>
                        </div>
                      </div>
                    </details>
                  );
                })}
              </section>
            ) : null}
            <MaterialList materials={materials} ownerId={ownerId} {...materialActions} />
            <button type="button" className="stack-upload" onClick={() => onAddMaterial(lecture.id)}><Icon name="upload" size={15} /> Add material</button>
          </div>
        </div>
      )}
    </div>
  );
}
