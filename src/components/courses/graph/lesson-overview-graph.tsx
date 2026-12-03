"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { Background, Controls, Panel, ReactFlow, type Edge, type Node, type ReactFlowInstance, type Viewport } from "@xyflow/react";
import type { InstructorGraph } from "@/lib/courses/graph";
import {
  GRAPH_ENTRANCE_SCALE, GRAPH_TOOLBAR_HEIGHT_PX, GRAPH_VIEWPORT_PADDING_PX, GRAPH_ZOOM_MS, expandZoom, layoutScales, scaledAboutCenter,
  groupLessonTopics, layoutLessonOverview, lessonAnchorAt, lessonRowGap, lessonsToExpand, overviewViewport,
  type LessonAnchor, type LessonOverview, type MapLesson, type OverviewNode,
} from "@/lib/courses/lesson-overview";
import { DIMMED_TOPIC_OPACITY } from "@/lib/graph/liquid-drops";
import { graphNodeTypes } from "./graph-nodes";
import { lessonEdgeTypes } from "./lesson-dependency-edge";
import { useOverviewTransition } from "./use-overview-transition";

type Groups = ReturnType<typeof groupLessonTopics>;
type Layout = { key: string; graph: InstructorGraph; groups: Groups; view: LessonOverview };
type Hover = { kind: "lesson" | "topic"; id: string } | null;
type InnerCache = NonNullable<Parameters<typeof layoutLessonOverview>[5]>;

const ZOOM_MS = GRAPH_ZOOM_MS;

/**
 * Camera request from the parent while switching views:
 * - "exit": zoom into a lesson card (or the centre), then report done so the next view takes over;
 * - "enter": start on a lesson card (or zoomed in at the centre) and zoom out to the whole course;
 * - "return": zoom out to the whole course from wherever the camera is now.
 */
export type OverviewCamera = { kind: "exit" | "enter" | "return"; lessonId: string | null; nonce: number; target?: string };

/** Panel width / height (minus the toolbar) so tall courses wrap to fit its shape. */
function panelAspect(element: HTMLElement | null) {
  const width = element?.clientWidth || 0, height = (element?.clientHeight || 0) - GRAPH_TOOLBAR_HEIGHT_PX;
  return width > 0 && height > 0 ? width / height : undefined;
}
const DIMMED_EDGE_OPACITY = 0.35;

/** Camera that frames one lesson card. */
function cardViewport(card: OverviewNode, width: number, height: number) {
  const w = card.width ?? 440, h = card.height ?? 120;
  const zoom = Math.min(2, (width - 96) / w, (height - 140) / h);
  return { x: width / 2 - (card.position.x + w / 2) * zoom, y: height / 2 + 20 - (card.position.y + h / 2) * zoom, zoom };
}

const reducedMotion = () => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/**
 * A view projection only: lesson/topic IDs and saved instructor coordinates stay intact.
 * Lessons are layered by prerequisite. Zooming in past the fitted overview opens every
 * lesson; zooming back out closes them. Panning never changes the layout.
 * It stays mounted while another view is shown (`active` false), so returning to it never
 * re-runs the layout; `camera` drives the zoom hand-off with the other views.
 */
export function LessonOverviewGraph({ graph, lessons, courseId, highlightedLessonId = null, onAllTopics, active = true, camera = null, onCameraDone }: {
  graph: InstructorGraph; lessons: MapLesson[]; courseId: string; highlightedLessonId?: string | null; onAllTopics?: () => void;
  active?: boolean; camera?: OverviewCamera | null; onCameraDone?: (camera: OverviewCamera) => void;
}) {
  const surface = useRef<HTMLDivElement>(null);
  const groups = useMemo(() => groupLessonTopics(graph, lessons), [graph, lessons]);
  const [expanded, setExpanded] = useState<string[]>([]);
  // The fitted overview zoom. Layout depends on it, never on the live zoom, so scrolling never reflows.
  const [layoutZoom, setLayoutZoom] = useState(1);
  const [layout, setLayout] = useState<Layout | null>(null);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const [fitRequest, setFitRequest] = useState(0);
  const [flow, setFlow] = useState<ReactFlowInstance<OverviewNode> | null>(null);
  const [hovered, setHovered] = useState<Hover>(null);
  const [cameraSet, setCameraSet] = useState(false);
  // You can't zoom out past the fitted view of the whole course (set by every fit).
  const [zoomFloor, setZoomFloor] = useState<number | null>(null);
  // Programmatic camera moves must not open or close lessons along the way.
  const movingCamera = useRef(false);
  const needsFit = useRef(true);
  const fitted = useRef(false);
  const fitPasses = useRef(0);
  const baseZoom = useRef<number | null>(null);
  const anchor = useRef<LessonAnchor | null>(null);
  const pinnedLesson = useRef<string | null>(null);
  const cache = useRef<{ graph: InstructorGraph; groups: Groups; inner: InnerCache }>({ graph, groups, inner: new Map() });
  const expandedKey = expanded.join("\n");
  const key = `${expandedKey}@${layoutZoom}`;
  const ready = layout?.graph === graph && layout.groups === groups && layout.key === key;
  const targetNodes = useMemo(() => layout?.view.nodes ?? [], [layout]);
  const { nodes: animatedNodes, animating } = useOverviewTransition(targetNodes);
  const latest = useRef({ layout, expanded, layoutZoom });
  latest.current = { layout, expanded, layoutZoom };
  const activeRef = useRef(active);
  activeRef.current = active;
  // Overlapping camera moves: only the newest one clears the "moving" flag.
  const motion = useRef(0);
  const runCamera = useCallback(async (move: () => Promise<unknown>) => {
    const id = ++motion.current;
    movingCamera.current = true;
    try { await move(); } finally { if (motion.current === id) movingCamera.current = false; }
  }, []);

  useEffect(() => {
    let active = true;
    setError("");
    // Fit graph may already have installed this exact layout.
    const current = latest.current.layout;
    if (!retry && current?.graph === graph && current.groups === groups && current.key === `${expandedKey}@${layoutZoom}`) return;
    if (cache.current.graph !== graph || cache.current.groups !== groups) cache.current = { graph, groups, inner: new Map() };
    if (retry) cache.current.inner.clear();
    const ids = expandedKey ? expandedKey.split("\n") : [];
    layoutLessonOverview(graph, groups, ids, layoutZoom, anchor.current, cache.current.inner, panelAspect(surface.current)).then(view => {
      if (active) setLayout({ key: `${expandedKey}@${layoutZoom}`, graph, groups, view });
    }).catch(failure => {
      if (active) { console.warn("Lesson overview layout failed", failure); setError("Couldn’t arrange the lesson overview. Try re-centering the graph."); }
    });
    return () => { active = false; };
  }, [graph, groups, expandedKey, layoutZoom, retry]);

  // Fit the collapsed stack once it has settled; re-run if the fit lands in another zoom bucket.
  useEffect(() => {
    if (!ready || !layout || !flow || !needsFit.current || animating || animatedNodes !== targetNodes) return;
    let secondFrame = 0;
    const frame = requestAnimationFrame(() => {
      secondFrame = requestAnimationFrame(() => {
        const viewport = overviewViewport(layout.view, surface.current?.clientWidth || 800, surface.current?.clientHeight || 600);
        // Card heights depend on the fitted zoom; refit once if the text scale moved noticeably.
        const before = layoutScales(layoutZoom).card, after = layoutScales(viewport.zoom).card;
        if (Math.abs(after / before - 1) > 0.04 && fitPasses.current < 3) { fitPasses.current++; setLayoutZoom(viewport.zoom); return; }
        needsFit.current = false;
        fitPasses.current = 0;
        baseZoom.current = viewport.zoom;
        setZoomFloor(viewport.zoom);
        fitted.current = true;
        void flow.setViewport(viewport, { duration: 0 }).then(() => setCameraSet(true));
      });
    });
    return () => { cancelAnimationFrame(frame); cancelAnimationFrame(secondFrame); };
  }, [ready, layout, flow, animating, animatedNodes, targetNodes, layoutZoom, fitRequest]);


  /** Zoom out to the whole course, collapsing any open lessons first. `undefined` starts from the current camera. */
  const zoomOutToCourse = useRef<(lessonId: string | null | undefined) => Promise<void>>(async () => {});
  zoomOutToCourse.current = async (lessonId) => {
    const { layout, expanded, layoutZoom } = latest.current;
    const element = surface.current;
    if (!layout || !flow || !element) return;
    const width = element.clientWidth, height = element.clientHeight;
    let view = layout.view;
    if (expanded.length) {
      view = await layoutLessonOverview(graph, groups, [], layoutZoom, anchor.current, cache.current.inner, panelAspect(element));
      setLayout({ key: `@${layoutZoom}`, graph, groups, view });
      setExpanded([]);
    }
    const target = overviewViewport(view, width, height);
    const card = lessonId ? view.nodes.find(node => node.id === `lesson:${lessonId}`) : undefined;
    const start = lessonId === undefined ? flow.getViewport()
      : card ? cardViewport(card, width, height)
      : scaledAboutCenter(target, 1 / GRAPH_ENTRANCE_SCALE, width, height);
    baseZoom.current = target.zoom;
    setZoomFloor(target.zoom);
    await flow.setViewport(start, { duration: 0 });
    await flow.setViewport(target, { duration: reducedMotion() ? 0 : ZOOM_MS, interpolate: "linear" });
  };

  const cameraDone = useRef(onCameraDone);
  cameraDone.current = onCameraDone;
  const handledCamera = useRef<number | null>(null);
  useEffect(() => {
    if (!camera || !flow || handledCamera.current === camera.nonce) return;
    handledCamera.current = camera.nonce;
    const element = surface.current;
    const width = element?.clientWidth || 800, height = element?.clientHeight || 600;
    if (camera.kind === "exit") {
      // Nothing on screen to zoom yet: hand over straight away.
      if (!cameraSet || reducedMotion()) { cameraDone.current?.(camera); return; }
      const card = camera.lessonId ? latest.current.layout?.view.nodes.find(node => node.id === `lesson:${camera.lessonId}`) : undefined;
      const target = card ? cardViewport(card, width, height) : scaledAboutCenter(flow.getViewport(), 1 / GRAPH_ENTRANCE_SCALE, width, height);
      void runCamera(() => flow.setViewport(target, { duration: ZOOM_MS, interpolate: "linear" })).then(() => cameraDone.current?.(camera));
      return;
    }
    // Before the first fit there is nothing to animate; that fit shows the whole course.
    if (!cameraSet) return;
    void runCamera(() => zoomOutToCourse.current(camera.kind === "return" ? undefined : camera.lessonId)).then(() => cameraDone.current?.(camera));
  }, [camera, flow, cameraSet, runCamera]);

  const handleMove = useCallback((viewport: Viewport, pointer: { x: number; y: number } | null) => {
    const { layout, expanded } = latest.current;
    const base = baseZoom.current, element = surface.current;
    if (!activeRef.current || !layout || base === null || !element || needsFit.current || movingCamera.current) return;
    const { width, height } = element.getBoundingClientRect();
    const rect = { x: -viewport.x / viewport.zoom, y: -viewport.y / viewport.zoom, width: width / viewport.zoom, height: height / viewport.zoom };
    const next = lessonsToExpand(layout.view, new Set(expanded), viewport.zoom, base);
    if (next.join("\n") === expanded.join("\n")) return;
    const pinned = pinnedLesson.current
      ? layout.view.nodes.find(node => node.type === "studioLesson" && node.data.lessonId === pinnedLesson.current)
      : undefined;
    anchor.current = pinned && pinned.type === "studioLesson"
      ? { lessonId: pinned.data.lessonId, x: pinned.position.x, y: pinned.position.y }
      // Zooming follows the pointer, so keep the lesson under it in place (centre otherwise).
      : lessonAnchorAt(layout.view, pointer
        ? { x: (pointer.x - viewport.x) / viewport.zoom, y: (pointer.y - viewport.y) / viewport.zoom }
        : { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 });
    setExpanded(next);
  }, []);
  const onMove = useCallback((event: MouseEvent | TouchEvent | null, viewport: Viewport) => {
    const element = surface.current;
    const source = event && "clientX" in event ? event : null;
    const bounds = source && element ? element.getBoundingClientRect() : null;
    handleMove(viewport, source && bounds ? { x: source.clientX - bounds.left, y: source.clientY - bounds.top } : null);
  }, [handleMove]);

  // While the camera moves, hand the whole graph to the GPU as one layer so a pan or zoom
  // frame is a cheap composite instead of repainting every glass card and drop. Dropping
  // the hint when movement stops lets the browser re-rasterize, so text is crisp again.
  const onMoveStart = useCallback(() => { if (surface.current) surface.current.dataset.moving = "true"; }, []);
  const onMoveEnd = useCallback((event: MouseEvent | TouchEvent | null, viewport: Viewport) => {
    if (surface.current) delete surface.current.dataset.moving;
    onMove(event, viewport);
  }, [onMove]);

  const openLesson = useCallback((_event: unknown, node: Node) => {
    const view = latest.current.layout?.view;
    const target = view?.nodes.find(item => item.id === node.id);
    if (!flow || !surface.current || baseZoom.current === null || !target || target.type !== "studioLesson" || target.data.expanded) return;
    const { width } = surface.current.getBoundingClientRect();
    const zoom = Math.max(flow.getZoom(), expandZoom(baseZoom.current) * 1.15);
    pinnedLesson.current = target.data.lessonId;
    const top = GRAPH_VIEWPORT_PADDING_PX + GRAPH_TOOLBAR_HEIGHT_PX + lessonRowGap(layoutScales(baseZoom.current).card) * zoom * 0.6;
    void flow.setViewport({
      x: width / 2 - (target.position.x + (target.width ?? 0) / 2) * zoom,
      y: top - target.position.y * zoom,
      zoom,
    }, { duration: reducedMotion() ? 0 : 350, interpolate: "linear" }).finally(() => { pinnedLesson.current = null; });
  }, [flow]);

  /** Fit graph: close every lesson and zoom out to the whole course in one motion. */
  const recenter = useCallback(() => {
    onAllTopics?.();
    if (error) { setRetry(value => value + 1); return; }
    const { layout, expanded, layoutZoom } = latest.current;
    const element = surface.current;
    if (!layout || !flow || !element) return;
    const { width, height } = element.getBoundingClientRect();
    const viewport = flow.getViewport();
    const keep = lessonAnchorAt(layout.view, { x: (width / 2 - viewport.x) / viewport.zoom, y: (height / 2 - viewport.y) / viewport.zoom });
    anchor.current = keep;
    // Lay out the collapsed course first, so the camera and the cards move together.
    void layoutLessonOverview(graph, groups, [], layoutZoom, keep, cache.current.inner, panelAspect(element)).then(view => {
      const target = overviewViewport(view, element.clientWidth || width, element.clientHeight || height);
      baseZoom.current = target.zoom;
      movingCamera.current = true;
      setLayout({ key: `@${layoutZoom}`, graph, groups, view });
      if (expanded.length) setExpanded([]);
      setZoomFloor(target.zoom);
      void flow.setViewport(target, { duration: reducedMotion() ? 0 : ZOOM_MS, interpolate: "linear" }).finally(() => {
        movingCamera.current = false;
        // If the new fit changes the text scale noticeably, re-lay out and refit quietly.
        if (Math.abs(layoutScales(target.zoom).card / layoutScales(layoutZoom).card - 1) > 0.04) {
          needsFit.current = true;
          fitPasses.current = 0;
          setLayoutZoom(target.zoom);
          setFitRequest(value => value + 1);
        }
      });
    }).catch(failure => { console.warn("Lesson overview layout failed", failure); setError("Couldn’t arrange the lesson overview. Try fitting the graph again."); });
  }, [error, flow, graph, groups, onAllTopics]);

  const lessonOf = useMemo(() => new Map(animatedNodes.flatMap(node => node.type === "studioLesson" ? [[node.id, node.data.lessonId] as const] : [])), [animatedNodes]);
  const hoveredTopic = hovered?.kind === "topic" ? hovered.id : null;
  const hoveredLesson = hovered?.kind === "lesson" ? hovered.id : null;
  // Sidebar hover spotlights a lesson; hovering in the graph only highlights what is under the pointer.
  const spotlight = hovered ? null : highlightedLessonId;
  const upcomingLessons = useMemo(() => new Set(lessons.flatMap(lesson => lesson.upcoming ? [lesson.id] : [])), [lessons]);
  const nodes = useMemo(() => animatedNodes.map(node => {
    const lessonId = node.type === "studioLesson" ? node.data.lessonId : node.parentId ? lessonOf.get(node.parentId) : undefined;
    const upcoming = !!lessonId && upcomingLessons.has(lessonId);
    let highlighted = false, dimmed = false;
    if (spotlight) {
      highlighted = node.type === "studioLesson" && lessonId === spotlight;
      dimmed = lessonId !== spotlight;
    } else if (hoveredLesson) highlighted = node.type === "studioLesson" && lessonId === hoveredLesson;
    else if (hoveredTopic) highlighted = node.id === hoveredTopic;
    // Lessons dated after today stay grayed unless they are what the student is pointing at.
    if (upcoming && !highlighted) dimmed = true;
    // Every animation frame hands React Flow a new node object. Without its last measured
    // size, React Flow hides the node until it is re-measured, and a missed re-measure
    // leaves an open lesson looking empty. Carry the measurement forward.
    const measured = flow?.getInternalNode(node.id)?.measured;
    return {
      ...node,
      ...(measured?.width && measured.height ? { measured: { width: measured.width, height: measured.height } } : {}),
      className: [node.type === "studioTopic" ? "topic-lesson-owned" : "", upcoming ? "topic-upcoming" : "", highlighted ? "topic-highlighted" : dimmed ? "topic-dimmed" : ""].filter(Boolean).join(" "),
      data: { ...node.data, emphasis: highlighted ? "highlight" as const : dimmed ? "dim" as const : undefined },
    } as OverviewNode;
  }), [animatedNodes, lessonOf, upcomingLessons, spotlight, hoveredLesson, hoveredTopic, flow]);

  // Topic links inside a closing lesson fade out with their topics instead of vanishing first.
  const previousEdges = useRef<Edge[]>([]);
  const lastLayoutEdges = useRef<Edge[]>([]);
  if (layout && layout.view.edges !== lastLayoutEdges.current) {
    previousEdges.current = lastLayoutEdges.current;
    lastLayoutEdges.current = layout.view.edges;
  }
  const edges = useMemo(() => {
    const byId = new Map(nodes.map(node => [node.id, node]));
    const spotlightNode = spotlight ? `lesson:${spotlight}` : null;
    const home = (id: string) => byId.get(id)?.parentId ?? id;
    const current = layout?.view.edges ?? [];
    const ids = new Set(current.map(edge => edge.id));
    const fading = animating ? previousEdges.current.filter(edge => !ids.has(edge.id) && byId.get(edge.source)?.parentId) : [];
    return [...current, ...fading].filter(edge => byId.has(edge.source) && byId.has(edge.target)).map(edge => {
      const dimmed = !!spotlightNode && home(edge.source) !== spotlightNode && home(edge.target) !== spotlightNode;
      const source = byId.get(edge.source)!, target = byId.get(edge.target)!;
      const sourceReveal = source.type === "studioTopic" ? source.data.reveal ?? 1 : 1;
      const targetReveal = target.type === "studioTopic" ? target.data.reveal ?? 1 : 1;
      return {
        ...edge,
        // Fade (not hide) links outside the spotlit lesson.
        style: { ...edge.style, opacity: (dimmed ? DIMMED_EDGE_OPACITY : 1) * Math.min(sourceReveal, targetReveal) },
      };
    });
  }, [layout, nodes, spotlight, animating]);

  return <ReactFlow<OverviewNode>
    ref={surface} className="lesson-overview" id={`instructor-graph-${courseId}-lessons`} aria-label="Course map grouped by lesson" aria-busy={!ready && !error}
    data-layout-pending={!cameraSet && !error} style={{"--graph-unfocused-opacity":DIMMED_TOPIC_OPACITY} as CSSProperties}
    nodes={nodes} edges={edges} nodeTypes={graphNodeTypes} edgeTypes={lessonEdgeTypes} onInit={setFlow} onMoveStart={onMoveStart} onMove={onMove} onMoveEnd={onMoveEnd}
    onNodeClick={openLesson}
    onNodeMouseEnter={(_event, node) => setHovered(node.type === "studioLesson" ? { kind: "lesson", id: node.data.lessonId } : { kind: "topic", id: node.id })}
    onNodeMouseLeave={() => setHovered(null)}
    nodesDraggable={false} nodesConnectable={false} nodesFocusable={false} edgesFocusable={false} edgesReconnectable={false} elementsSelectable={false}
    deleteKeyCode={null} selectionKeyCode={null} connectOnClick={false} zoomOnScroll={false} zoomOnPinch panOnScroll panOnDrag
    minZoom={zoomFloor ?? 0.05} maxZoom={2} preventScrolling proOptions={{hideAttribution:true}}
  >
    <Background gap={24} size={1.3} color="#aebdcf" />
    {!layout && !error && <Panel position="top-center" role="status">Arranging lessons…</Panel>}
    {error && <Panel position="top-center" role="alert">{error}</Panel>}
    <Panel position="top-left" className="graph-toolbar">
      <button type="button" className="graph-all-topics" onClick={recenter} title="Fit every lesson into view">Fit graph</button>
      <Controls position="top-left" className="graph-zoom-controls" showInteractive={false} showFitView={false} />
    </Panel>
    {!expanded.length && <Panel position="bottom-right" className="graph-zoom-hint">Zoom in or click a lesson to see its topics</Panel>}
  </ReactFlow>;
}
