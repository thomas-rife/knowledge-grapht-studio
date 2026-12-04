"use client";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import {
  ReactFlow,
  Background,
  Controls,
  Panel,
  getViewportForBounds,
  type FitViewOptions,
  type Rect,
  type ReactFlowInstance,
  type Viewport,
  useNodesState,
} from "@xyflow/react";
import type { InstructorGraph, TopicNode } from "@/lib/courses/graph";
import { courseRequest } from "@/lib/courses/client";
import { LiquidGraphLayer } from "@/components/courses/graph/liquid-graph-layer";
import { useReturningGraphNodes } from "@/components/courses/graph/use-returning-graph-nodes";
import { useFocusedGraphLayout } from "./use-focused-graph-layout";
import { DIMMED_TOPIC_OPACITY } from "@/lib/graph/liquid-drops";
import {
  GRAPH_ENTRANCE_SCALE,
  GRAPH_FIT_PADDING,
  GRAPH_ZOOM_MS,
  scaledAboutCenter,
  upcomingTopicIds,
  type MapLesson,
} from "@/lib/courses/lesson-overview";
import { graphNodeTypes } from "./graph-nodes";
import { LessonOverviewGraph, type OverviewCamera } from "./lesson-overview-graph";

type MapInteractions = {
  focusRequest?: { nodeId: string; nonce: number } | null;
  highlightedIds?: string[];
  highlightedLessonId?: string | null;
  /** Topic tag hovered in the sidebar's lesson stack. */
  highlightedTopicId?: string | null;
  visibleTopicIds?: string[] | null;
  lessonTopicIds?: string[] | null;
  onAllTopics?: () => void;
  fullGraph?: boolean;
  onToggleFullGraph?: () => void;
  onTopicHover?: (nodeId: string | null) => void;
  /** A topic node was clicked (not dragged). */
  onTopicSelect?: (nodeId: string) => void;
  /** Let an embedded lesson map size its column from the arranged topics. */
  onLayoutBounds?: (bounds: Rect | null) => void;
  fitPadding?: FitViewOptions["padding"];
  lessons?: MapLesson[];
  /** Lesson whose graph toggle is on; drives the zoom-in / zoom-out hand-off. */
  activeLessonId?: string | null;
};

// The incoming graph finishes the zoom the outgoing view started, so its part is short.
const ENTRANCE_MS = 340;
const TOPIC_MIN_ZOOM = 0.05;
const TOPIC_MAX_ZOOM = 2;
const prefersReducedMotion = () =>
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function fitTopicBounds(
  flow: ReactFlowInstance<TopicNode>,
  element: HTMLDivElement | null,
  bounds: Rect,
  padding: NonNullable<FitViewOptions["padding"]>,
  duration: number,
) {
  if (element && typeof padding !== "number") {
    const viewport = getViewportForBounds(bounds, element.clientWidth, element.clientHeight, TOPIC_MIN_ZOOM, TOPIC_MAX_ZOOM, padding);
    return flow.setViewport(viewport, { duration });
  }
  return flow.fitBounds(bounds, { padding: typeof padding === "number" ? padding : GRAPH_FIT_PADDING, duration });
}

type CourseGraphProps = MapInteractions & { graph: InstructorGraph; courseId: string };

/** Which view the props ask for. Each topic view gets its own graph instance. */
function sceneOf(props: CourseGraphProps, hasLessons: boolean) {
  if (props.fullGraph) return "full";
  if (props.visibleTopicIds) return `lesson:${props.activeLessonId ?? "filter"}`;
  if (props.focusRequest) return "focus";
  return hasLessons ? "overview" : "all";
}
const lessonOf = (scene: string | null) => scene?.startsWith("lesson:") ? scene.slice(7) : null;

/**
 * Switches between the lesson overview, a lesson's graph, and the full graph with one zoom:
 * - going in (overview → lesson/full): the new graph is laid out off-screen first, then the
 *   overview zooms into the lesson's card (or its centre) and the new graph finishes the zoom;
 * - going out (lesson/full → overview): the graph zooms out and fades while the overview,
 *   which stays mounted, zooms out from that card (or its centre) to the whole course;
 * - between topic views: the new graph is prepared off-screen, then cross-fades in.
 */
export function CourseGraph(props: CourseGraphProps) {
  const hasLessons = !!props.lessons?.some((lesson) => lesson.topicIds.length);
  const scene = sceneOf(props, hasLessons);
  const [current, setCurrent] = useState(scene);
  const [incoming, setIncoming] = useState<string | null>(null);
  const [outgoing, setOutgoing] = useState<string | null>(null);
  const [prepared, setPrepared] = useState<string | null>(null);
  const [exitDone, setExitDone] = useState<string | null>(null);
  const [camera, setCamera] = useState<OverviewCamera | null>(null);
  const nonce = useRef(0);
  const transitioned = useRef(new Set<string>());
  // Each view keeps the props it was last shown with, so a fading view doesn't change.
  const snapshots = useRef(new Map<string, CourseGraphProps>());
  snapshots.current.set(scene, props);
  for (const key of [...snapshots.current.keys()])
    if (![scene, current, incoming, outgoing].includes(key)) snapshots.current.delete(key);
  const requestCamera = (kind: OverviewCamera["kind"], lessonId: string | null, target?: string) =>
    setCamera({ kind, lessonId, target, nonce: ++nonce.current });

  useEffect(() => {
    if (scene === incoming) return;
    if (scene === outgoing) {
      // Switched straight back: the leaving graph zooms back in.
      setOutgoing(null);
      setIncoming(null);
      if (current === "overview") requestCamera("return", null);
      setCurrent(scene);
      return;
    }
    if (scene === current) {
      if (incoming) {
        setIncoming(null);
        if (current === "overview") requestCamera("return", null);
      }
      return;
    }
    if (scene === "overview") {
      setIncoming(null);
      setOutgoing(current);
      setCurrent("overview");
      requestCamera("enter", lessonOf(current));
      return;
    }
    transitioned.current.add(scene);
    setPrepared(null);
    setIncoming(scene);
    // The overview zooms in while the new graph prepares underneath; it's revealed once both finish.
    if (current === "overview") requestCamera("exit", lessonOf(scene), scene);
    // A new scene each render; the transition state above is what the effect reacts to.
  }, [scene]);

  useEffect(() => {
    if (!incoming || prepared !== incoming) return;
    if (current === "overview" && exitDone !== incoming) return;
    setOutgoing(current);
    setCurrent(incoming);
    setIncoming(null);
  }, [incoming, prepared, current, exitDone]);

  useEffect(() => {
    if (!outgoing) return;
    const timer = setTimeout(() => setOutgoing(null), GRAPH_ZOOM_MS + 80);
    return () => clearTimeout(timer);
  }, [outgoing]);

  const topicLayers = [current, incoming, outgoing].filter(
    (key, index, keys): key is string => !!key && key !== "overview" && keys.indexOf(key) === index,
  );
  const overviewClass = current === "overview" ? "" : outgoing === "overview" ? " is-leaving" : " is-hidden";
  return (
    <div className="graph-stack">
      {hasLessons && props.lessons && (
        <div className={`graph-layer${overviewClass}`} inert={current !== "overview"}>
          <LessonOverviewGraph
            graph={props.graph}
            lessons={props.lessons}
            courseId={props.courseId}
            highlightedLessonId={props.highlightedLessonId}
            onAllTopics={props.onAllTopics}
            active={current === "overview" && !incoming}
            camera={camera}
            onCameraDone={(done) => { if (done.kind === "exit" && done.target) setExitDone(done.target); }}
          />
        </div>
      )}
      {topicLayers.map((key) => {
        const layerProps = snapshots.current.get(key) ?? props;
        const state = key === current ? "" : key === incoming ? " is-pending" : " is-leaving";
        return (
          <div key={key} className={`graph-layer${state}`} inert={key !== current}>
            <TopicGraph
              {...layerProps}
              {...(key === "full" || key === "focus" || key === "all" ? { visibleTopicIds: null, lessonTopicIds: null } : {})}
              entrance={transitioned.current.has(key) || lessonOf(key) !== null}
              hold={key === incoming}
              leaving={key === outgoing}
              onPrepared={() => setPrepared(key)}
            />
          </div>
        );
      })}
      {hasLessons && props.onToggleFullGraph && (
        <button
          type="button"
          role="switch"
          className="lesson-graph-switch graph-full-switch"
          aria-checked={props.fullGraph ?? false}
          onClick={props.onToggleFullGraph}
        >
          <span>Full graph</span>
          <span className="lesson-graph-switch-track" aria-hidden="true"><span /></span>
        </button>
      )}
    </div>
  );
}

export function TopicGraph({
  graph,
  courseId,
  focusRequest,
  highlightedIds = [],
  highlightedTopicId = null,
  visibleTopicIds = null,
  lessonTopicIds = null,
  onAllTopics,
  onTopicHover,
  onTopicSelect,
  onLayoutBounds,
  fitPadding = GRAPH_FIT_PADDING,
  fullGraph = false,
  lessons,
  entrance = false,
  hold = false,
  leaving = false,
  onPrepared,
}: MapInteractions & {
  graph: InstructorGraph;
  courseId: string;
  /** Zoom in from slightly further out the first time this graph is shown. */
  entrance?: boolean;
  /** Prepared off-screen: lay out and fit, but wait to play the entrance. */
  hold?: boolean;
  /** Being replaced: zoom out while the layer fades. */
  leaving?: boolean;
  /** Called once the layout is fitted and the graph is ready to be revealed. */
  onPrepared?: () => void;
}) {
  const surface = useRef<HTMLDivElement>(null);
  const visibleIds = useMemo(
    () => (visibleTopicIds ? new Set(visibleTopicIds) : null),
    [visibleTopicIds],
  );
  const ownedIds = useMemo(
    () => new Set(lessonTopicIds ?? visibleTopicIds ?? []),
    [lessonTopicIds, visibleTopicIds],
  );
  const {
    homeNodes,
    ready: layoutReady,
    error: layoutError,
    viewport: layoutViewport,
    bounds: layoutBounds,
    preferredBounds,
  } = useFocusedGraphLayout(graph, visibleIds, surface, fitPadding);
  const [nodes, setNodes, onNodesChange] = useNodesState<TopicNode>(
    homeNodes.map((node) => ({ ...node, draggable: true })),
  );
  const { onNodeDragStart, onNodeDragStop } = useReturningGraphNodes(
    homeNodes,
    setNodes,
    surface,
  );
  const [flow, setFlow] = useState<ReactFlowInstance<TopicNode> | null>(null);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);
  const [fitted, setFitted] = useState<{
    homes: typeof homeNodes;
    ids: typeof visibleIds;
    focus: typeof focusRequest;
  } | null>(null);
  // The entrance plays once per graph instance, not on every refit.
  const entered = useRef(false);
  const preparedCallback = useRef(onPrepared);
  preparedCallback.current = onPrepared;
  const pendingEntrance = useRef<Viewport | null>(null);
  const fittedViewport = useRef<Viewport | null>(null);
  const [entranceReady, setEntranceReady] = useState(0);
  const cameraReady =
    layoutReady &&
    fitted?.homes === homeNodes &&
    fitted?.ids === visibleIds &&
    fitted?.focus === focusRequest;
  useEffect(() => {
    if (visibleIds && layoutReady && !leaving) onLayoutBounds?.(preferredBounds ?? null);
  }, [visibleIds, layoutReady, preferredBounds, leaving, onLayoutBounds]);
  useEffect(() => setHoveredNodeId(null), [visibleIds]);
  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReducedMotion(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  useEffect(() => {
    if (visibleIds?.size === 0) preparedCallback.current?.();
    if (!flow || !layoutReady || visibleIds?.size === 0) return;
    // Wait for the new homes and React Flow's node store to commit before fitting.
    let secondFrame = 0,
      active = true;
    const frame = requestAnimationFrame(() => {
      secondFrame = requestAnimationFrame(() => {
        const move =
          visibleIds && !focusRequest && layoutBounds
            ? fitTopicBounds(flow, surface.current, layoutBounds, fitPadding, 0)
            : flow.fitView({
                ...(focusRequest
                  ? { nodes: [{ id: focusRequest.nodeId }] }
                  : visibleIds
                    ? { nodes: [...visibleIds].map((id) => ({ id })) }
                    : {}),
                includeHiddenNodes: !!visibleIds || !!focusRequest,
                padding: fitPadding,
                minZoom: TOPIC_MIN_ZOOM,
                maxZoom: focusRequest || visibleIds ? 1.25 : TOPIC_MAX_ZOOM,
                duration: 0,
              });
        void move.then(async () => {
          if (!active) return;
          const element = surface.current;
          const fit = flow.getViewport?.() ?? null;
          fittedViewport.current = fit;
          const enter = entrance && !entered.current && !focusRequest && !!element && !!fit && !prefersReducedMotion();
          entered.current = true;
          if (enter) {
            // Start a little further out than the fit; the entrance effect glides in once revealed.
            await flow.setViewport(
              scaledAboutCenter(fit!, GRAPH_ENTRANCE_SCALE, element!.clientWidth, element!.clientHeight),
              { duration: 0 },
            );
            if (!active) return;
            pendingEntrance.current = fit;
          }
          setFitted({
            homes: homeNodes,
            ids: visibleIds,
            focus: focusRequest,
          });
          preparedCallback.current?.();
          if (enter) setEntranceReady((value) => value + 1);
        });
      });
    });
    return () => {
      active = false;
      cancelAnimationFrame(frame);
      cancelAnimationFrame(secondFrame);
    };
    // Hover changes only emphasis. It never changes the viewport.
  }, [
    flow,
    focusRequest,
    reducedMotion,
    visibleIds,
    layoutReady,
    homeNodes,
    layoutBounds,
    layoutViewport,
    fitPadding,
  ]);
  // Reveal: glide in from the prepared start once the parent stops holding this graph.
  useEffect(() => {
    const fit = pendingEntrance.current;
    if (hold || !fit || !flow) return;
    pendingEntrance.current = null;
    void flow.setViewport(fit, { duration: ENTRANCE_MS, interpolate: "linear" });
  }, [hold, entranceReady, flow]);
  // Leaving: zoom out with the same scale the overview uses, or back in if the switch is undone.
  const wasLeaving = useRef(false);
  useEffect(() => {
    const element = surface.current;
    if (!flow || !element || !flow.getViewport) return;
    if (leaving) {
      wasLeaving.current = true;
      if (prefersReducedMotion()) return;
      void flow.setViewport(
        scaledAboutCenter(flow.getViewport(), GRAPH_ENTRANCE_SCALE, element.clientWidth, element.clientHeight),
        { duration: GRAPH_ZOOM_MS, interpolate: "linear" },
      );
      return;
    }
    const fit = fittedViewport.current;
    if (!wasLeaving.current || !fit) return;
    wasLeaving.current = false;
    void flow.setViewport(fit, { duration: prefersReducedMotion() ? 0 : ENTRANCE_MS, interpolate: "linear" });
  }, [leaving, flow]);
  // Graph hover wins; then a topic tag hovered in the sidebar; then the lesson/focus context.
  const emphasized = useMemo(
    () =>
      new Set(
        hoveredNodeId && visibleIds
          ? [hoveredNodeId]
          : highlightedTopicId &&
              (!visibleIds || visibleIds.has(highlightedTopicId))
            ? [highlightedTopicId]
            : visibleIds
              ? focusRequest
                ? [focusRequest.nodeId]
                : []
              : highlightedIds.length
                ? highlightedIds
                : focusRequest
                  ? [focusRequest.nodeId]
                  : [],
      ),
    [
      visibleIds,
      hoveredNodeId,
      highlightedTopicId,
      focusRequest,
      highlightedIds,
    ],
  );
  const upcomingIds = useMemo(() => upcomingTopicIds(lessons), [lessons]);
  const displayedNodes = useMemo(
    () =>
      nodes.map((node) => {
        const owned = !!visibleIds && ownedIds.has(node.id);
        const prerequisite = !!visibleIds && !ownedIds.has(node.id);
        const highlight = emphasized.has(node.id);
        // Topics taught only in lessons dated after today stay grayed unless highlighted.
        const upcoming = upcomingIds.has(node.id);
        const dim = (upcoming && !highlight) || (visibleIds
          ? prerequisite && !highlight
          : emphasized.size
            ? !highlight
            : false);
        return {
          ...node,
          hidden: visibleIds ? !visibleIds.has(node.id) : false,
          className: [
            owned
              ? "topic-lesson-owned"
              : prerequisite
                ? "topic-prerequisite"
                : "",
            upcoming ? "topic-upcoming" : "",
            highlight ? "topic-highlighted" : dim ? "topic-dimmed" : "",
          ]
            .filter(Boolean)
            .join(" "),
          data: {
            ...node.data,
            lessonOwned: owned,
            emphasis: highlight
              ? ("highlight" as const)
              : dim
                ? ("dim" as const)
                : undefined,
          },
        };
      }),
    [nodes, emphasized, visibleIds, ownedIds, upcomingIds],
  );
  const displayedEdges = useMemo(
    () =>
      graph.edges.map((edge) => ({
        ...edge,
        hidden: visibleIds
          ? !visibleIds.has(edge.source) || !visibleIds.has(edge.target)
          : false,
        className: (
          visibleIds
            ? !ownedIds.has(edge.source) || !ownedIds.has(edge.target)
            : emphasized.size &&
              !(emphasized.has(edge.source) && emphasized.has(edge.target))
        )
          ? "topic-edge-dimmed"
          : "",
      })),
    [graph.edges, emphasized, visibleIds, ownedIds],
  );
  return (
    <ReactFlow
      ref={surface}
      style={
        { "--graph-unfocused-opacity": DIMMED_TOPIC_OPACITY } as CSSProperties
      }
      proOptions={{ hideAttribution: true }}
      id={`instructor-graph-${courseId}`}
      aria-label="Instructor course concept map"
      className="topic-graph"
      aria-busy={!cameraReady}
      data-layout-pending={!cameraReady}
      nodes={displayedNodes}
      edges={displayedEdges}
      onInit={setFlow}
      nodeTypes={graphNodeTypes}
      onNodesChange={onNodesChange}
      onNodeDragStart={onNodeDragStart}
      onNodeDragStop={onNodeDragStop}
      onNodeMouseEnter={(_event, node) => {
        const nodeId = visibleIds ? node.id : null;
        setHoveredNodeId(nodeId);
        onTopicHover?.(nodeId);
      }}
      onNodeMouseLeave={() => {
        setHoveredNodeId(null);
        onTopicHover?.(null);
      }}
      onNodeClick={(_event, node) => onTopicSelect?.(node.id)}
      nodesDraggable
      nodesConnectable={false}
      nodesFocusable={false}
      edgesFocusable={false}
      edgesReconnectable={false}
      elementsSelectable={false}
      deleteKeyCode={null}
      selectionKeyCode={null}
      connectOnClick={false}
      zoomOnScroll={false}
      zoomOnPinch
      panOnScroll
      panOnDrag
      minZoom={TOPIC_MIN_ZOOM}
      maxZoom={TOPIC_MAX_ZOOM}
      preventScrolling
    >
      <LiquidGraphLayer enabled={cameraReady} />
      {!cameraReady && (
        <Panel position="top-center" role="status">
          {visibleIds ? "Arranging lesson topics…" : "Fitting graph…"}
        </Panel>
      )}
      {layoutError && (
        <Panel position="bottom-center" role="status">
          {layoutError}
        </Panel>
      )}
      <Background gap={24} size={1.3} color="#aebdcf" />
      <Panel position="top-left" className="graph-toolbar">
        <button
          type="button"
          className="graph-all-topics"
          title={visibleIds && onAllTopics ? "Show all course topics" : "Fit the graph to the canvas"}
          onClick={() => {
            // Clearing the filter restores saved homes, then the effect fits.
            if (visibleIds && onAllTopics) { onAllTopics(); return; }
            onAllTopics?.();
            const duration = reducedMotion ? 0 : 350;
            if (visibleIds && layoutBounds) {
              if (flow) void fitTopicBounds(flow, surface.current, layoutBounds, fitPadding, duration);
              return;
            }
            void flow?.fitView({
              includeHiddenNodes: false,
               padding: fitPadding,
              duration,
            });
          }}
        >
          <span>{visibleIds && onAllTopics ? "All topics" : fullGraph ? "Fit graph" : "Re-Center Graph"}</span>
        </button>
        <Controls
          position="top-left"
          className="graph-zoom-controls"
          showInteractive={false}
          showFitView={false}
        />
      </Panel>
    </ReactFlow>
  );
}

export function InstructorGraphView({
  courseId,
  onGraphLoaded,
  topicMastery,
  ...interactions
}: MapInteractions & {
  courseId: string;
  onGraphLoaded?: (graph: InstructorGraph | null) => void;
  /** Student mastery (0 to 1) per topic; shades each topic's drop. */
  topicMastery?: (nodeId: string) => number | null;
}) {
  const onLoaded = useRef(onGraphLoaded);
  onLoaded.current = onGraphLoaded;
  const [graph, setGraph] = useState<InstructorGraph | null>(null),
    [loading, setLoading] = useState(true),
    [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    setGraph(null);
    onLoaded.current?.(null);
    courseRequest(`/api/courses/${courseId}/graph`)
      .then((result) => {
        if (active) {
          setGraph(result.graph);
          onLoaded.current?.(result.graph);
        }
      })
      .catch((failure) => {
        if (active) setError(failure.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [courseId]);
  const shadedGraph = useMemo(() => graph && topicMastery ? {
    ...graph,
    nodes: graph.nodes.map((node) => ({ ...node, data: { ...node.data, mastery: topicMastery(node.id) } })),
  } : null, [graph, topicMastery]);
  return (
    <section
      className="instructor-graph-section"
      aria-labelledby="instructor-graph-title"
    >
      {loading ? (
        <div className="instructor-graph-message" role="status">
          Loading your instructor’s map…
        </div>
      ) : error ? (
        <div className="instructor-graph-message" role="alert">
          <p>{error}</p>
        </div>
      ) : !graph?.nodes.length ? (
        <div className="instructor-graph-message">
          No concept map is available for this course yet.
        </div>
      ) : (
        <div className="instructor-graph-canvas">
          <CourseGraph
            key={courseId}
            courseId={courseId}
            graph={shadedGraph ?? graph}
            {...interactions}
          />
        </div>
      )}
    </section>
  );
}
