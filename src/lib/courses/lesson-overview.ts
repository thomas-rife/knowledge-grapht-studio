import type { Edge, MarkerType, Node, XYPosition } from "@xyflow/react";
import type { ElkNode } from "elkjs/lib/elk.bundled.js";
import type { InstructorGraph, TopicNode } from "./graph";

export type MapLesson = {
  id: string;
  title: string;
  topicIds: string[];
  /** Dated after today: shown grayed out on the map. */
  upcoming?: boolean;
};

/** Topics that only appear in upcoming lessons. */
export function upcomingTopicIds(lessons: MapLesson[] | undefined) {
  const available = new Set<string>(), upcoming = new Set<string>();
  for (const lesson of lessons ?? []) for (const id of lesson.topicIds) (lesson.upcoming ? upcoming : available).add(id);
  for (const id of available) upcoming.delete(id);
  return upcoming;
}
export type LessonGroup = MapLesson & { nodeId: string; ownedIds: string[] };
export type LessonNode = Node<
  {
    label: string;
    lessonId: string;
    topicIds: string[];
    expanded: boolean;
    /** Zoom the card text was laid out for; see layoutScales. */
    scale?: number;
    emphasis?: "highlight" | "dim";
  },
  "studioLesson"
>;
export type OverviewNode = LessonNode | TopicNode;
/**
 * A lesson-to-lesson dependency: topic links lifted to the topics' home lessons.
 * `weight` is how many topic links it carries. `redundant` links are implied by a longer
 * path (1 → 2 → 3 makes 1 → 3 redundant): kept here, but not drawn or used for layout.
 */
export type LessonLink = { source: string; target: string; weight: number; redundant: boolean };
export type LessonOverview = {
  nodes: OverviewNode[];
  edges: Edge[];
  centers: Map<string, XYPosition>;
  /** Every lifted lesson dependency, including the redundant ones hidden from the drawing. */
  lessonLinks: LessonLink[];
};

/** Keeps a lesson's top edge fixed while cards around it grow or shrink. */
export type LessonAnchor = { lessonId: string; x: number; y: number };

export const GRAPH_LABEL_MIN_PX = 11;
export const LESSON_LABEL_MIN_PX = 13;
// An open lesson's title, a step above its 13px topic labels.
export const OPEN_LESSON_TITLE_PX = 17;
export const COUNT_LABEL_MIN_PX = 11;
export const LESSON_CARD_WIDTH = 440;
export const LESSON_CARD_MIN_HEIGHT = 96;
/** Header padding, in ems of the (screen-compensated) title font. */
export const LESSON_HEADER_PADDING_EM = 1.1;
export const LESSON_TITLE_LINE_HEIGHT = 1.3;
export const TOPIC_NODE_WIDTH = 160;
export const TOPIC_LABEL_SCREEN_WIDTH = 150;
export const TOPIC_LABEL_LINE_HEIGHT = 1.45;
export const EXPANDED_SIDE_PADDING = 48;
export const EXPANDED_BOTTOM_PADDING = 40;

// Expansion is relative to the fitted overview zoom: "zoom in a little" opens lessons.
export const EXPAND_ZOOM_FACTOR = 1.9;
// ...but never so far out that a whole long course opens at once.
export const MIN_EXPAND_ZOOM = 0.6;
// Keep collapse below expansion so the threshold does not flicker.
export const COLLAPSE_ZOOM_RATIO = 1.16;
// Collapsed titles stop growing (in world units) below this zoom.
export const CARD_TEXT_MIN_SCALE = 0.4;
// Text scale inside open lessons (1 = 13px labels at 100% zoom).
export const OPEN_LESSON_TEXT_SCALE = 1;

export const OVERVIEW_MAX_ZOOM = 1;
/** Every switch between graph views uses this zoom: out of the old view and into the new one. */
export const GRAPH_ZOOM_MS = 520;
/** Incoming graphs start this fraction of their fitted zoom out; outgoing ones zoom out to it. */
export const GRAPH_ENTRANCE_SCALE = 0.8;

/** Viewport scaled about the panel centre. */
export function scaledAboutCenter(
  viewport: { x: number; y: number; zoom: number },
  factor: number,
  width: number,
  height: number,
) {
  return {
    x: width / 2 - (width / 2 - viewport.x) * factor,
    y: height / 2 - (height / 2 - viewport.y) * factor,
    zoom: viewport.zoom * factor,
  };
}
export const GRAPH_FIT_PADDING = 0.04;
export const GRAPH_VIEWPORT_PADDING_PX = 12;
export const GRAPH_TOOLBAR_HEIGHT_PX = 40;
// Horizontal gap between lessons that share a row.
export const LESSON_SIDE_GAP = 90;
// Gap between wrapped columns; the S-curve between columns runs through it.
export const LESSON_COLUMN_GAP = 260;
export const DEFAULT_PANEL_ASPECT = 1.6;

/**
 * Split consecutive rows into columns so the whole layout's width/height is closest to
 * the panel's. Returns the column index for each row; one column when that fits best.
 */
export function wrapRows(rows: { width: number; height: number }[], rowGap: number, aspect: number) {
  let best = rows.map(() => 0), bestScore = Infinity;
  const total = rows.reduce((sum, row) => sum + row.height + rowGap, 0);
  for (let columns = 1; columns <= rows.length; columns++) {
    const assignment: number[] = [];
    let column = 0, used = 0;
    rows.forEach((row, index) => {
      const remainingRows = rows.length - index, remainingColumns = columns - column;
      // Start a new column once this one is full, but leave at least one row per column.
      if (used > 0 && (used + row.height / 2 > total / columns || remainingRows < remainingColumns) && column < columns - 1) { column++; used = 0; }
      assignment.push(column);
      used += row.height + rowGap;
    });
    const count = Math.max(...assignment) + 1;
    let width = 0, height = 0;
    for (let index = 0; index < count; index++) {
      const members = rows.filter((_, row) => assignment[row] === index);
      width += Math.max(...members.map((row) => row.width)) + (index ? LESSON_COLUMN_GAP : 0);
      height = Math.max(height, members.reduce((sum, row) => sum + row.height, 0) + (members.length - 1) * rowGap);
    }
    const score = Math.abs(Math.log(width / height / aspect));
    // Prefer fewer columns unless wrapping is clearly closer to the panel's shape.
    if (score < bestScore - 0.15) { best = assignment; bestScore = score; }
  }
  return best;
}

const clampScale = (zoom: number) => Math.min(1, Math.max(0.05, zoom));
const CHAR_EM = 0.56;

/** Font sizes are world units: multiplying by zoom always yields >= the screen minimum. */
export function graphLabelSize(zoom: number, minimum = GRAPH_LABEL_MIN_PX) {
  return minimum / clampScale(zoom);
}

/** Zoom at which lessons open, given the fitted overview zoom. */
export function expandZoom(baseZoom: number) {
  return Math.max(baseZoom * EXPAND_ZOOM_FACTOR, MIN_EXPAND_ZOOM);
}
export function collapseZoom(baseZoom: number) {
  return expandZoom(baseZoom) / COLLAPSE_ZOOM_RATIO;
}

/**
 * Layout is computed once per fit, never per zoom step, so scrolling never reflows.
 * Text keeps a screen minimum by growing in world units, but only down to these
 * scales: below them it shrinks with the map instead of outgrowing its box.
 */
export function layoutScales(baseZoom: number) {
  return {
    card: Math.min(1, Math.max(CARD_TEXT_MIN_SCALE, baseZoom)),
    // Open lessons use plain-size text, so their topic graphs stay compact; it reads
    // small right as lessons open and grows as you zoom in.
    topic: OPEN_LESSON_TEXT_SCALE,
  };
}

/** Greedy word wrap; only words longer than a line are broken. */
export function wrappedLines(text: string, width: number, fontSize: number) {
  const perLine = Math.max(1, Math.floor(width / (fontSize * CHAR_EM)));
  let lines = 1,
    used = 0;
  for (const word of text.split(/\s+/).filter(Boolean)) {
    if (used && used + 1 + word.length <= perLine) {
      used += 1 + word.length;
      continue;
    }
    if (used) lines++;
    lines += Math.floor((word.length - 1) / perLine);
    used = ((word.length - 1) % perLine) + 1;
  }
  return lines;
}

/** Height of a lesson title block (world units) at a given layout zoom and card width. */
export function lessonHeaderHeight(title: string, scale: number, width = LESSON_CARD_WIDTH, minimum = LESSON_LABEL_MIN_PX) {
  const font = minimum / clampScale(scale);
  const padding = LESSON_HEADER_PADDING_EM * font;
  const lines = wrappedLines(title, width - 2 * padding, font);
  return Math.ceil(2 * padding + lines * font * LESSON_TITLE_LINE_HEIGHT);
}

/** Vertical room between cards for links and the half-outside topic count. */
export function lessonRowGap(scale: number) {
  return Math.ceil(48 + (COUNT_LABEL_MIN_PX * 1.6) / clampScale(scale));
}

/** Fit every lesson card into the panel, centered. */
export function overviewViewport(view: LessonOverview, width: number, height: number) {
  const roots = view.nodes.filter((node) => !node.parentId);
  if (!roots.length) return { x: 0, y: 0, zoom: 1 };
  // The count badge pokes out past each card's top-right corner.
  const badge = COUNT_LABEL_MIN_PX * 1.2;
  const top = Math.min(...roots.map((node) => node.position.y)) - badge;
  const bottom = Math.max(...roots.map((node) => node.position.y + (node.height ?? LESSON_CARD_MIN_HEIGHT)));
  const left = Math.min(...roots.map((node) => node.position.x));
  const right = Math.max(...roots.map((node) => node.position.x + (node.width ?? LESSON_CARD_WIDTH))) + badge;
  const availableWidth = Math.max(1, width - 2 * GRAPH_VIEWPORT_PADDING_PX);
  const availableHeight = Math.max(1, height - 2 * GRAPH_VIEWPORT_PADDING_PX - GRAPH_TOOLBAR_HEIGHT_PX);
  const zoom = Math.min(OVERVIEW_MAX_ZOOM, Math.max(0.05, Math.min(availableWidth / (right - left), availableHeight / (bottom - top))));
  return {
    x: width / 2 - ((left + right) / 2) * zoom,
    y: GRAPH_VIEWPORT_PADDING_PX + GRAPH_TOOLBAR_HEIGHT_PX + availableHeight / 2 - ((top + bottom) / 2) * zoom,
    zoom,
  };
}

function lessonNumber(title: string) {
  const match = title.match(
    /^\s*(?:(?:lesson|lecture)\s*)?(\d+)(?=\s|[.—:)\-]|$)/i,
  );
  return match ? Number(match[1]) : Number.POSITIVE_INFINITY;
}

/** Numbered lessons first; keep the supplied order for ties and unnumbered lessons. */
export function sortMapLessons<T extends MapLesson>(lessons: T[]): T[] {
  return lessons
    .map((lesson, index) => ({ lesson, index }))
    .sort((a, b) => {
      const an = lessonNumber(a.lesson.title),
        bn = lessonNumber(b.lesson.title);
      return an === bn ? a.index - b.index : an - bn;
    })
    .map((item) => item.lesson);
}

/** Reduce summary links only. Open topic relationships are kept intact. */
export function reduceClusterEdges(
  edges: Edge[],
  collapsedIds: Set<string>,
): Edge[] {
  const remaining = new Set(edges);
  for (const candidate of edges) {
    if (
      !collapsedIds.has(candidate.source) ||
      !collapsedIds.has(candidate.target)
    )
      continue;
    const seen = new Set([candidate.source]),
      pending = [candidate.source];
    let reachable = false;
    while (pending.length && !reachable) {
      const source = pending.pop()!;
      for (const edge of remaining) {
        if (
          edge === candidate ||
          edge.source !== source ||
          !collapsedIds.has(edge.target)
        )
          continue;
        if (edge.target === candidate.target) {
          reachable = true;
          break;
        }
        if (!seen.has(edge.target)) {
          seen.add(edge.target);
          pending.push(edge.target);
        }
      }
    }
    // Sequential removal also preserves reachability in cyclic lesson projections.
    if (reachable) remaining.delete(candidate);
  }
  return edges.filter((edge) => remaining.has(edge));
}

/** Shared topics have one visual home; original lesson tags remain authoritative. */
export function groupLessonTopics(
  graph: InstructorGraph,
  lessons: MapLesson[],
): LessonGroup[] {
  const known = new Set(graph.nodes.map((node) => node.id)),
    assigned = new Set<string>();
  const groups = sortMapLessons(lessons).flatMap((lesson) => {
    const topicIds = [...new Set(lesson.topicIds)].filter((id) =>
      known.has(id),
    );
    if (!topicIds.length) return [];
    const ownedIds = topicIds.filter((id) => !assigned.has(id));
    ownedIds.forEach((id) => assigned.add(id));
    return [{ ...lesson, topicIds, ownedIds, nodeId: `lesson:${lesson.id}` }];
  });
  const ownedIds = graph.nodes
    .map((node) => node.id)
    .filter((id) => !assigned.has(id));
  if (ownedIds.length)
    groups.push({
      id: "__other-topics",
      title: "Other topics",
      topicIds: ownedIds,
      ownedIds,
      nodeId: "lesson:__other-topics",
    });
  return groups;
}

function normalizeExpanded(expanded: Iterable<string> | string | null | undefined) {
  if (!expanded) return new Set<string>();
  return new Set(typeof expanded === "string" ? [expanded] : expanded);
}

type InnerLayout = { width: number; height: number; children: { id: string; x: number; y: number; width: number }[] };

/** ELK lays out one open lesson's topics as a small top-down graph. */
async function layoutLessonTopics(
  members: TopicNode[],
  edges: Edge[],
  scale: number,
): Promise<InnerLayout> {
  if (!members.length) return { width: 0, height: 0, children: [] };
  const { default: ELK } = await import("elkjs/lib/elk.bundled.js");
  const font = LESSON_LABEL_MIN_PX / clampScale(scale);
  // The label is TOPIC_LABEL_SCREEN_WIDTH on screen, so it is wider in world units when zoomed out.
  const labelWidth = TOPIC_LABEL_SCREEN_WIDTH / clampScale(scale);
  const width = Math.max(TOPIC_NODE_WIDTH, labelWidth + 16);
  const ids = new Set(members.map((node) => node.id));
  const result: ElkNode = await new ELK().layout({
    id: "lesson",
    layoutOptions: {
      "elk.algorithm": "layered",
      "elk.direction": "DOWN",
      "elk.layered.considerModelOrder.strategy": "NODES_AND_EDGES",
      "elk.separateConnectedComponents": "true",
      "elk.aspectRatio": "1.1",
      "elk.spacing.componentComponent": "36",
      "elk.spacing.nodeNode": "28",
      "elk.layered.spacing.nodeNodeBetweenLayers": "36",
      "elk.padding": "[top=0,left=0,bottom=0,right=0]",
    },
    children: members.map((node) => {
      const lines = wrappedLines(node.data.label, labelWidth - 22, font);
      return { id: node.id, width, height: Math.ceil(106 + lines * font * TOPIC_LABEL_LINE_HEIGHT) };
    }),
    edges: edges
      .filter((edge) => ids.has(edge.source) && ids.has(edge.target))
      .map((edge) => ({ id: edge.id, sources: [edge.source], targets: [edge.target] })),
  });
  return {
    width: result.width ?? 0,
    height: result.height ?? 0,
    children: (result.children ?? []).map((child) => ({ id: child.id, x: child.x ?? 0, y: child.y ?? 0, width: child.width ?? width })),
  };
}

/**
 * Lessons are stacked top to bottom in lesson order. Every expanded lesson grows to
 * hold its own topic graph; the anchor lesson keeps its y so content in view stays put.
 */
export async function layoutLessonOverview(
  graph: InstructorGraph,
  groups: LessonGroup[],
  expandedIds: Iterable<string> | string | null = null,
  baseZoom = 1,
  anchor: LessonAnchor | null = null,
  cache?: Map<string, Promise<InnerLayout>>,
  /** Panel width / height; tall layouts wrap into columns to roughly match it. */
  aspect = DEFAULT_PANEL_ASPECT,
): Promise<LessonOverview> {
  groups = sortMapLessons(groups);
  const expanded = normalizeExpanded(expandedIds);
  const owners = new Map(
    groups.flatMap((group) => group.ownedIds.map((id) => [id, group] as const)),
  );
  // A shared topic is shown in an open lesson that tags it when its home lesson is closed.
  for (const group of groups) {
    if (!expanded.has(group.id)) continue;
    for (const id of group.topicIds) {
      const owner = owners.get(id);
      if (!owner || !expanded.has(owner.id)) owners.set(id, group);
    }
  }
  const aggregated = new Map<string, { edge: Edge; links: Set<string> }>();
  for (const edge of graph.edges) {
    const sourceOwner = owners.get(edge.source),
      targetOwner = owners.get(edge.target);
    const internal = sourceOwner?.id === targetOwner?.id;
    if (internal && !expanded.has(sourceOwner?.id ?? "")) continue;
    // External links end at lesson boundaries so they do not cross open topics.
    const source = internal ? edge.source : (sourceOwner?.nodeId ?? edge.source);
    const target = internal ? edge.target : (targetOwner?.nodeId ?? edge.target);
    const key = JSON.stringify([source, target]);
    if (source === target) continue;
    const bucket = aggregated.get(key) ?? {
      edge: { ...edge, id: `overview:${key}`, source, target, sourceHandle: "a" },
      links: new Set<string>(),
    };
    bucket.links.add(JSON.stringify([edge.source, edge.target]));
    aggregated.set(key, bucket);
  }
  const collapsedIds = new Set(groups.map((group) => group.nodeId));
  const order = new Map(groups.map((group, index) => [group.id, index]));
  const groupIds = new Map(groups.map((group) => [group.nodeId, group.id]));
  const endpointOrder = (id: string) =>
    order.get(groupIds.get(id) ?? owners.get(id)?.id ?? "") ?? groups.length;
  const lifted = [...aggregated.values()]
      .map(({ edge, links }) => ({
        ...edge,
        data: { ...edge.data, topicLinkCount: links.size },
        // Every link reads prerequisite -> dependent, so every link gets the same arrow.
        markerStart: undefined,
        markerEnd: { type: "arrowclosed" as MarkerType, width: 16, height: 16, color: "#98a9c1" },
        ariaLabel: `${links.size} topic ${links.size === 1 ? "link" : "links"}`,
      }))
      .sort(
        (a, b) =>
          endpointOrder(a.source) - endpointOrder(b.source) ||
          endpointOrder(a.target) - endpointOrder(b.target),
      );
  // Draw (and lay out by) the transitive reduction; keep every lifted link in the data.
  const edges = reduceClusterEdges(lifted, collapsedIds);
  const drawn = new Set(edges);
  const liftedLinks: LessonLink[] = lifted
    .filter((edge) => collapsedIds.has(edge.source) && collapsedIds.has(edge.target))
    .map((edge) => ({
      source: groupIds.get(edge.source)!,
      target: groupIds.get(edge.target)!,
      weight: Number(edge.data?.topicLinkCount ?? 1),
      redundant: !drawn.has(edge),
    }));

  const scales = layoutScales(baseZoom);
  const zoomKey = `${scales.card.toFixed(3)}/${scales.topic.toFixed(3)}`;
  const inner = new Map<string, InnerLayout>();
  await Promise.all(groups.filter((group) => expanded.has(group.id)).map(async (group) => {
    const members = graph.nodes.filter((node) => owners.get(node.id)?.id === group.id);
    const key = `${group.id}|${zoomKey}|${members.map((node) => node.id).join(",")}`;
    let request = cache?.get(key);
    if (!request) {
      request = layoutLessonTopics(members, edges, scales.topic);
      cache?.set(key, request);
      request.catch(() => cache?.delete(key));
    }
    inner.set(group.id, await request);
  }));

  const sizes = groups.map((group) => {
    const layout = inner.get(group.id);
    if (!layout) {
      const height = Math.max(LESSON_CARD_MIN_HEIGHT, lessonHeaderHeight(group.title, scales.card));
      return { width: LESSON_CARD_WIDTH, height, header: height };
    }
    const width = Math.max(LESSON_CARD_WIDTH, layout.width + 2 * EXPANDED_SIDE_PADDING);
    const header = lessonHeaderHeight(group.title, scales.topic, width, OPEN_LESSON_TITLE_PX);
    return { width, height: Math.max(LESSON_CARD_MIN_HEIGHT, header + layout.height + EXPANDED_BOTTOM_PADDING), header };
  });
  // Lessons are layered by prerequisite: each row depends on rows above it, and lessons
  // that do not depend on each other share a row. Links therefore run row to row.
  const { default: ELK } = await import("elkjs/lib/elk.bundled.js");
  const lessonLinks = edges.filter((edge) => collapsedIds.has(edge.source) && collapsedIds.has(edge.target));
  const linked = new Set(lessonLinks.flatMap((edge) => [edge.source, edge.target]));
  // An unlinked lesson is tied (invisibly) to the lesson before it so it keeps its place in the course order.
  const hidden = groups.flatMap((group, index) =>
    index > 0 && !linked.has(group.nodeId) ? [{ id: `order:${group.nodeId}`, sources: [groups[index - 1].nodeId], targets: [group.nodeId] }] : []);
  const placed: ElkNode = await new ELK().layout({
    id: "lessons",
    layoutOptions: {
      "elk.algorithm": "layered",
      "elk.direction": "DOWN",
      "elk.layered.considerModelOrder.strategy": "NODES_AND_EDGES",
      "elk.layered.crossingMinimization.forceNodeModelOrder": "true",
      "elk.layered.nodePlacement.strategy": "BRANDES_KOEPF",
      "elk.layered.nodePlacement.bk.fixedAlignment": "BALANCED",
      "elk.edgeRouting": "POLYLINE",
      "elk.separateConnectedComponents": "false",
      "elk.spacing.nodeNode": String(LESSON_SIDE_GAP),
      "elk.spacing.edgeNode": "40",
      "elk.layered.spacing.nodeNodeBetweenLayers": String(lessonRowGap(scales.card)),
      "elk.layered.spacing.edgeNodeBetweenLayers": "30",
      "elk.alignment": "TOP",
    },
    children: groups.map((group, index) => ({ id: group.nodeId, width: sizes[index].width, height: sizes[index].height, layoutOptions: { "elk.alignment": "TOP" } })),
    edges: [
      ...lessonLinks.map((edge) => ({ id: edge.id, sources: [edge.source], targets: [edge.target] })),
      ...hidden,
    ],
  });
  const elk = new Map((placed.children ?? []).map((child) => [child.id, { x: child.x ?? 0, y: child.y ?? 0 }]));
  const sizeOf = new Map(groups.map((group, index) => [group.nodeId, sizes[index]]));
  const closedSize = new Map(groups.map((group) => [group.nodeId, {
    width: LESSON_CARD_WIDTH, height: Math.max(LESSON_CARD_MIN_HEIGHT, lessonHeaderHeight(group.title, scales.card)),
  }]));
  const rowGap = lessonRowGap(scales.card);
  // ELK's layers (cards in a layer share a top edge), left to right.
  const layerTops = [...new Set([...elk.values()].map((box) => Math.round(box.y)))].sort((a, b) => a - b);
  const layers = layerTops.map((top) => [...elk].filter(([, box]) => Math.round(box.y) === top).sort((a, b) => a[1].x - b[1].x).map(([id]) => id));
  const layerOf = new Map(layers.flatMap((ids, index) => ids.map((id) => [id, index] as const)));
  // Wrap rows too tall for the panel's shape into columns. The decision uses closed card
  // sizes, so opening lessons never rearranges them.
  const rows = layers.map((members) => ({ members }));
  const rowOf = new Map(rows.flatMap((row, index) => row.members.map((id) => [id, index] as const)));
  const closedRow = (row: typeof rows[number]) => ({
    width: row.members.length * LESSON_CARD_WIDTH + (row.members.length - 1) * LESSON_SIDE_GAP,
    height: Math.max(...row.members.map((id) => closedSize.get(id)!.height)),
  });
  const columnOfRow = wrapRows(rows.map(closedRow), rowGap, aspect);
  const columnOf = (id: string) => columnOfRow[rowOf.get(id) ?? 0];
  // Rows keep ELK's x (cards sit under what they depend on); each column restacks from the top.
  const raw = new Map<string, XYPosition>();
  let y = 0;
  rows.forEach((row, index) => {
    if (index && columnOfRow[index] !== columnOfRow[index - 1]) y = 0;
    row.members.forEach((id) => raw.set(id, { x: elk.get(id)!.x, y }));
    y += Math.max(...row.members.map((id) => sizeOf.get(id)!.height)) + rowGap;
  });
  // Place each column beside the previous one, top-aligned, using the actual (maybe open) sizes.
  const columnShift: XYPosition[] = [];
  let nextX = 0;
  for (let column = 0; column <= Math.max(...columnOfRow); column++) {
    const members = [...raw].filter(([id]) => columnOf(id) === column);
    const left = Math.min(...members.map(([, box]) => box.x));
    const right = Math.max(...members.map(([id, box]) => box.x + (sizeOf.get(id)?.width ?? LESSON_CARD_WIDTH)));
    columnShift.push({ x: nextX - left, y: 0 });
    nextX += right - left + LESSON_COLUMN_GAP;
  }
  const boxes = new Map([...raw].map(([id, box]) => {
    const offset = columnShift[columnOf(id)];
    return [id, { x: box.x + offset.x, y: box.y + offset.y }];
  }));
  // Keep the anchor lesson where it was, so reflow happens around what you are looking at.
  const anchorBox = anchor ? boxes.get(`lesson:${anchor.lessonId}`) : undefined;
  const shift = anchor && anchorBox ? { x: anchor.x - anchorBox.x, y: anchor.y - anchorBox.y } : { x: 0, y: 0 };

  const byId = new Map(graph.nodes.map((node) => [node.id, node]));
  const nodes: OverviewNode[] = [],
    centers = new Map<string, XYPosition>();
  groups.forEach((group, index) => {
    const { width, height, header } = sizes[index];
    const box = boxes.get(group.nodeId) ?? { x: 0, y: 0 };
    const position = { x: box.x + shift.x, y: box.y + shift.y };
    const layout = inner.get(group.id);
    centers.set(group.id, { x: position.x + width / 2, y: position.y + height / 2 });
    nodes.push({
      id: group.nodeId,
      type: "studioLesson",
      position,
      style: { width, height },
      width,
      height,
      zIndex: 0,
      data: { label: group.title, lessonId: group.id, topicIds: group.topicIds, expanded: !!layout, scale: layout ? scales.topic : scales.card },
      draggable: false,
      selectable: false,
    });
    if (!layout) return;
    const offsetX = (width - layout.width) / 2;
    for (const child of layout.children) {
      const topic = byId.get(child.id)!;
      nodes.push({
        ...topic,
        origin: [0, 0],
        parentId: group.nodeId,
        extent: "parent",
        position: { x: offsetX + child.x + (child.width - TOPIC_NODE_WIDTH) / 2, y: header + child.y },
        draggable: false,
        // Always above the (translucent) lesson card they sit in.
        zIndex: 2,
        data: { ...topic.data, lessonOwned: true, labelWidth: TOPIC_LABEL_SCREEN_WIDTH, scale: scales.topic },
      });
    }
  });

  // Links that skip a row follow ELK's route through the gap it reserved for them.
  // ELK's own route for a link that skips a layer is only valid while its rows are unchanged.
  const keepRoutes = columnOfRow.every((column) => column === 0);
  const elkTop = (id: string) => elk.get(id)?.y ?? 0;
  const routes = new Map((keepRoutes ? placed.edges ?? [] : []).map((edge) => {
    const points = (edge as { sections?: { bendPoints?: XYPosition[] }[] }).sections?.[0]?.bendPoints ?? [];
    // Rows were re-stacked from y=0 with open sizes; follow the source row's offset.
    const source = (edge as { sources?: string[] }).sources?.[0] ?? "";
    const dy = (raw.get(source)?.y ?? 0) - elkTop(source);
    return [edge.id, points.map((point) => ({ x: point.x + shift.x, y: point.y + dy + shift.y }))];
  }));
  const skipsRow = (edge: Edge) => (layerOf.get(edge.target) ?? 0) - (layerOf.get(edge.source) ?? 0) > 1;
  return {
    nodes,
    edges: edges.map((edge) => {
      // Topic links draw above their (translucent) lesson card, beside the topics.
      if (!collapsedIds.has(edge.source) || !collapsedIds.has(edge.target)) return { ...edge, zIndex: 1 };
      // A link into the next column is drawn as an S-curve; within a column, a link that
      // skips a row follows ELK's route through the gap it reserved.
      if (columnOf(edge.source) !== columnOf(edge.target)) return { ...edge, type: "lessonDependency", data: { ...edge.data, wrap: true } };
      const route = skipsRow(edge) ? routes.get(edge.id) : undefined;
      return { ...edge, type: "lessonDependency", data: { ...edge.data, route: route?.length ? route : undefined } };
    }),
    centers,
    lessonLinks: liftedLinks,
  };
}

const lessonNodes = (view: LessonOverview) =>
  view.nodes.filter((node): node is LessonNode => node.type === "studioLesson");

/** The lesson under (or nearest to) a world point; used to anchor reflow. */
export function lessonAnchorAt(view: LessonOverview, point: XYPosition): LessonAnchor | null {
  let best: LessonNode | null = null,
    distance = Infinity;
  for (const node of lessonNodes(view)) {
    const { x, y } = node.position, width = node.width ?? LESSON_CARD_WIDTH, height = node.height ?? LESSON_CARD_MIN_HEIGHT;
    const dx = point.x < x ? x - point.x : point.x > x + width ? point.x - x - width : 0;
    const dy = point.y < y ? y - point.y : point.y > y + height ? point.y - y - height : 0;
    const away = Math.hypot(dx, dy);
    if (away < distance) {
      distance = away;
      best = node;
    }
  }
  return best ? { lessonId: best.data.lessonId, x: best.position.x, y: best.position.y } : null;
}

/**
 * All-or-nothing: past the expand zoom every lesson is open, below the (lower) collapse
 * zoom every lesson is closed. Panning never changes the layout.
 */
export function lessonsToExpand(
  view: LessonOverview,
  expanded: ReadonlySet<string>,
  zoom: number,
  baseZoom: number,
): string[] {
  const open = expanded.size ? zoom >= collapseZoom(baseZoom) : zoom >= expandZoom(baseZoom);
  return open ? lessonNodes(view).map((node) => node.data.lessonId) : [];
}
