"use client";

import Link from "next/link";
import type { Course } from "@/lib/types";
import { Icon } from "@/components/ui/icon";

const courseTabs = [
  { view: "study", panel: "study-view", label: "Study", image: "/icons/study-notebook.png" },
  { view: "workspace", panel: "desktop-view", label: "Workspace", image: "/icons/workspace-folder-front.png" },
  { view: "practice", panel: "practice-view", label: "Practice", image: "/icons/practice-target.png" },
] as const;

export type CourseView = (typeof courseTabs)[number]["view"];

export function CourseHeader({ course, courseView, onViewChange }: {
  course: Course;
  courseView: CourseView;
  onViewChange: (view: CourseView) => void;
}) {
  return (
    <>
      <div className="course-view-bar">
        <div className="breadcrumbs">
          <Link href="/">My classroom</Link>
          <Icon name="arrow" size={12} />
          <span>{course.code}</span>
        </div>
      </div>
      <div className="course-title-row">
        <h1 className="course-title">{course.title}</h1>
        <div className="course-view-tabs" role="tablist" aria-label="Course view">
          {courseTabs.map(({ view, panel, label, image }, index) => (
            <button
              key={view}
              id={`${view}-tab`}
              type="button"
              role="tab"
              aria-selected={courseView === view}
              aria-controls={panel}
              tabIndex={courseView === view ? 0 : -1}
              onKeyDown={(event) => {
                const count = courseTabs.length;
                let next: number;
                switch (event.key) {
                  case "ArrowRight": next = (index + 1) % count; break;
                  case "ArrowLeft": next = (index - 1 + count) % count; break;
                  case "Home": next = 0; break;
                  case "End": next = count - 1; break;
                  default: return;
                }
                event.preventDefault();
                const nextView = courseTabs[next].view;
                onViewChange(nextView);
                document.getElementById(`${nextView}-tab`)?.focus();
              }}
              onClick={() => onViewChange(view)}
            >
              <span className="course-view-tab-art">
                <img src={image} alt="" width={96} height={84} />
              </span>
              <span className="course-view-tab-label">{label}</span>
            </button>
          ))}
        </div>
      </div>
    </>
  );
}
