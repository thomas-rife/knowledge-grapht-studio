// Lesson dates are calendar dates (YYYY-MM-DD) with no time zone.

/** Today's calendar date in the student's own time zone. */
export function localToday(now = new Date()) {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** A lesson dated after today hasn't happened yet. */
export function isUpcomingLesson(date: string | null | undefined, today = localToday()) {
  return !!date && date > today;
}

const calendarDate = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
export const formatLessonDate = (date: string) => calendarDate.format(new Date(date));
