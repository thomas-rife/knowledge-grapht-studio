# Liquid graph rendering

User-requested design and performance notes, November 18, 2026.

The supplied `liquid-drop-nodes.html` is the visual reference. Its original shader fixes `MAX_NODES` at 4 and evaluates every drop about six times per pixel. It suits a lesson mini graph of roughly 5–15 nodes after increasing the shader limit. A full course map needs texture-backed node data and distant-drop culling, or flat nodes when zoomed out. Never run the naive shader over an unbounded number of nodes.

The decorative WebGL canvas sits **behind React Flow**. Read node positions, origins and viewport transforms from React Flow's state for each rendered frame. React Flow owns labels, clicks, drag interactions, handles and edges; do not create a second independent interaction system.

Current implementation:

- `src/lib/graph/liquid-drops.ts`: adapted shader, screen projection and spring math. Maximum 15 visible drops; flat fallback below 0.45 zoom or above the visible-drop limit. Offscreen drops are culled with a margin for merging and shadows.
- `src/components/courses/graph/liquid-graph-layer.tsx`: canvas underneath React Flow. Frames are scheduled when state changes, coalesced with `requestAnimationFrame`. Pixel ratio and total pixel count are capped. Offscreen maps do not continuously redraw. WebGL failure/context loss leaves working flat nodes.
- `src/components/courses/graph/use-returning-graph-nodes.ts`: small maps (up to 15 nodes) drift within 12px horizontally and 10px vertically around the saved coordinates, with different phases per node. Motion runs only while hovering over the graph section, and pauses offscreen/in hidden tabs; large maps remain still. Temporary dragging returns with the prototype's release spring (`k=.07`, damping `.85`), then resumes drifting. Reduced-motion users get no idle motion and return immediately. Drops, labels and edges all share React Flow's node positions. No layout mutations are sent to the database.
- `src/components/courses/graph/instructor-graph.tsx`: real HTML labels, with edge handles attached to the drops (the label-connection experiment was reverted at the user's request). Study pairs the map with a docked lesson/material sidebar; narrow screens place the sidebar below the map as a collapsible sheet.
- `src/components/courses/graph/use-course-map.ts`: shared sidebar/map interaction state. Lesson hover supplies topic IDs without moving the camera; a topic click focuses its node and All topics restores the full map.
- Each lesson's Graph switch activates a one-lesson subset: its tagged nodes plus immediate prerequisites (`source -> target` means target depends on source). `lessonGraphSubset` in `src/lib/courses/graph.ts` computes this without recursive traversal. Unrelated nodes and edges are hidden, not removed from course data; the camera fits the subset. Turning the switch off or choosing All topics restores the full graph. The liquid renderer counts only visible nodes, so a small lesson subset can use liquid rendering even when the course has more than 15 nodes.
- `src/components/courses/graph/course-graph.css`: node/edge emphasis, the transparent All topics control, and graph transitions. Liquid emphasis fades over 240ms in the WebGL layer; reduced motion skips the fade.

To adjust how visible unrelated topics remain during lesson hover, edit `DIMMED_TOPIC_OPACITY` in `src/lib/graph/liquid-drops.ts` (currently `0.7`, or 70%). This one value drives both the liquid renderer and CSS node/label opacity through `--graph-unfocused-opacity`; `1` is fully visible and `0` is invisible. The halo is a child of the bubble wrapper, whose geometry uses the same `DROP_CENTER` and `DROP_RADIUS` as the liquid renderer.

Node animation and WebGL rendering target 60fps. Hovering starts or resumes motion; leaving the graph freezes it in place, including a spring return in progress. The animation clock pauses too, so returning the pointer does not jump ahead. Spring integration uses elapsed time across skipped frames. Static graphs can still redraw when resized or panned.

Keep the original light dotted background regardless of the operating system theme. Preserve instructor IDs, saved origins/positions and relationships. Do not show sample mastery percentages: the demo's slider is not a source of real student progress. The user requested light-blue unmastered nodes that gradually deepen to dark blue as mastery increases. Both liquid and flat renderers accept optional student-specific `data.mastery` in the range 0..1; missing progress uses light blue. The current graph API does not supply mastery, and instructor-authored data must not be treated as student progress.

For large maps, a future texture/tile implementation should retain these same React Flow coordinates and interactions. The current flat fallback is intentional.
