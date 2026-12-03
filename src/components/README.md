# Component ownership

Components are grouped by the feature that owns their behavior. Routes import the application entry point from `app/lecturn-app.tsx`; shared primitives live in `ui/`.

| Folder | Owns |
| --- | --- |
| `app/` | Authenticated application composition, navigation, library state, search, and record/upload dialogs |
| `courses/` | Course header and tabs, Study layout, sidebar, lesson stacks, enrollment, and course artwork |
| `courses/graph/` | Graph loading/rendering, sidebar-to-map interaction state, liquid rendering, and temporary node motion |
| `materials/` | Material rows/lists, previews, removal dialogs, and format-specific viewers in `content/` |
| `workspace/` | Desktop windows, arrangement, and workspace PDF viewing |
| `notes/` | Note editing, generation jobs, and note destination selection |
| `chat/` | Chat history, source selection, and streamed replies |
| `ai/` | Model/provider setup and AI privacy information |
| `study/` | External study-assistant selection and contextual Study controls |
| `auth/` | Sign-in UI |
| `ui/` | Shared icons and branding |

## Course view flow

`LecturnApp` passes course-scoped data and application actions to `CourseStudyView`. That component pairs `CourseSidebar` with `InstructorGraphView`.

- `CourseSidebar` owns the lesson/material layout and mobile sheet controls.
- `LessonStack` renders one lesson and emits expansion, hover, topic-selection, graph-switch, and upload events. Its Graph switch is separate from the expand button.
- `MaterialList` renders rows and only exposes removal for the signed-in owner's personal materials.
- `useCourseMap` coordinates highlighted IDs, node focus, the active lesson graph filter, the All topics reset, and the mobile sheet state. Only one lesson filter is active at a time. Hover only changes emphasis; camera movement remains in the graph renderer.
- `lessonGraphSubset` in `src/lib/courses/graph.ts` includes tagged topics and their immediate incoming prerequisites. It does not recursively traverse prerequisites or include downstream dependents. The renderer hides unrelated nodes/edges. `use-focused-graph-layout` runs ELK on that subset, then fits after the temporary positions commit. Lesson topic labels are larger/bolder; prerequisite labels stay normal weight and dimmed. Drag returns use the temporary homes, and All topics restores the saved full-course coordinates. Layout work is cancelled on filter/course changes; it never writes graph data.
- `lesson-overview.ts` groups stable topic IDs into fixed upright lesson columns. Only the expanded column grows downward; ELK lays out that column’s topics. Shared topics have one visual home and move into the open lesson when needed. Untagged nodes stay under Other topics. `lesson-overview-graph` opens a nearby lesson at `EXPAND_LESSON_ZOOM` and collapses below `COLLAPSE_LESSON_ZOOM`. Collapse is capped below expansion so lowering the expand threshold alone does not break the gap. It animates reflow over 280ms without changing the camera on automatic expansion/collapse. At or above the threshold, continuous panning opens the next nearby lesson without a new zoom cycle. Graph nodes have no click action. Trackpad panning works in both axes; a graph toggle reveals its focused view only after the correct fit completes. Hovering a topic in an expanded/filtered view highlights only that topic and preserves the existing opacity context.
- `graph-nodes` compensates label size for zoom: 11px minimum on screen, 13px for lesson-owned topics and lesson headings; all labels use normal weight and lesson titles wrap in full. The full-course reset returns to the collapsed overview; sidebar Graph filters still use the focused subgraph.
- `course-study.css` owns sidebar/lesson styling; `graph/course-graph.css` owns graph styling. The root layout loads both after the shared application styles to preserve the cascade.

Keep feature-specific state with its feature. Keep database requests, source validation, and shared data types in `src/lib/`; components consume those modules. Use relative imports within a feature and explicit `@/components/<feature>/...` imports across features. Avoid compatibility files at the component root or a single barrel exporting every feature.

Lesson overviews sort numbered lessons before assigning shared-topic homes. Fixed-width, fixed-position columns keep the course timeline left to right without moving neighbors during expansion. Topic layout inside the open lesson is a single downward ELK column. Summary edges are transitively reduced without deleting topic relationships; thickness encodes unique topic-link count. Long links use channels above the cards and cross-lesson links end at lesson boundaries. The overview is selected by lesson tags, never by topic count.

The overview fills the available canvas height with 12px padding and a small top allowance for its shared reset/zoom control strip. Horizontal traversal uses the trackpad. Focused subgraphs reserve 4% fit padding. Size, font, proximity, zoom and fit settings are exported from `src/lib/courses/lesson-overview.ts`; animation timing is in `graph/use-overview-transition.ts`. WebGL pauses during reflow and resumes with the same context.
