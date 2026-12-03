import type { Edge, MarkerType, Node } from "@xyflow/react";
import type { InstructorLesson } from "@/lib/types";

// Mastery is a student-specific 0..1 value when supplied by a future progress source.
// Instructor-authored graph data is not a source of student mastery.
export type TopicNode = Node<
  {
    label: string;
    mastery?: number | null;
    emphasis?: "highlight" | "dim";
    lessonOwned?: boolean;
    labelWidth?: number;
    /** Zoom the label was laid out for; the world font stops growing below it. */
    scale?: number;
    reveal?: number;
  },
  "studioTopic"
>;
export type InstructorGraph = { nodes: TopicNode[]; edges: Edge[] };
export type LessonTopic = { nodeId: string | null; label: string };

/** One prerequisite hop only: source -> target means target depends on source. */
export function lessonGraphSubset(
  graph: InstructorGraph,
  topicIds: string[],
): InstructorGraph {
  const known = new Set(graph.nodes.map((node) => node.id));
  const tagged = new Set(topicIds.filter((id) => known.has(id)));
  const visible = new Set(tagged);
  for (const edge of graph.edges) {
    if (tagged.has(edge.target) && known.has(edge.source))
      visible.add(edge.source);
  }
  return {
    nodes: graph.nodes.filter((node) => visible.has(node.id)),
    edges: graph.edges.filter(
      (edge) => visible.has(edge.source) && visible.has(edge.target),
    ),
  };
}

// IDs are authoritative, including when a node has been renamed or deleted.
// Legacy names only resolve when exactly one current node has that label.
export function lessonTopics(
  lesson: InstructorLesson,
  graph: InstructorGraph | null,
): LessonTopic[] {
  const byId = new Map(graph?.nodes.map((node) => [node.id, node]));
  if (lesson.topic_node_ids?.length) {
    return [...new Set(lesson.topic_node_ids)].map((nodeId, index) => {
      const node = byId.get(nodeId);
      return {
        nodeId: node?.id ?? null,
        label: node?.data.label ?? lesson.topics[index] ?? "Unavailable topic",
      };
    });
  }
  return [...new Set(lesson.topics)].map((label) => {
    const matches =
      graph?.nodes.filter((node) => node.data.label === label) ?? [];
    return { nodeId: matches.length === 1 ? matches[0].id : null, label };
  });
}
const object = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
const id = (value: unknown) =>
  typeof value === "string" || typeof value === "number"
    ? String(value).trim()
    : "";
const finite = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

// Preserve the instructor's stable IDs, positions, and relationships. Never send editor callbacks or styles.
export function instructorGraphData(value: unknown): InstructorGraph {
  const flow = object(Array.isArray(value) ? value[0] : value);
  const nodes: TopicNode[] = [];
  const known = new Set<string>();
  for (const raw of Array.isArray(flow?.reactFlowNodes)
    ? flow.reactFlowNodes
    : []) {
    const node = object(raw),
      position = object(node?.position),
      data = object(node?.data);
    const key = id(node?.id);
    if (
      !key ||
      known.has(key) ||
      !position ||
      !finite(position.x) ||
      !finite(position.y)
    )
      continue;
    known.add(key);
    const origin =
      Array.isArray(node?.origin) &&
      node.origin.length === 2 &&
      node.origin.every((part) => finite(part) && part >= 0 && part <= 1)
        ? (node.origin as [number, number])
        : undefined;
    nodes.push({
      id: key,
      type: "studioTopic",
      position: { x: position.x, y: position.y },
      ...(origin ? { origin } : {}),
      data: { label: typeof data?.label === "string" ? data.label : key },
      draggable: false,
      connectable: false,
      deletable: false,
      selectable: false,
    });
  }
  const edges: Edge[] = [];
  const seen = new Set<string>();
  for (const raw of Array.isArray(flow?.reactFlowEdges)
    ? flow.reactFlowEdges
    : []) {
    const edge = object(raw),
      source = id(edge?.source),
      target = id(edge?.target);
    const key = id(edge?.id) || `${source}->${target}`;
    if (!known.has(source) || !known.has(target) || seen.has(key)) continue;
    seen.add(key);
    const marker = (value: unknown) => {
      const item = object(value);
      return item?.type === "arrow" || item?.type === "arrowclosed"
        ? { type: item.type as MarkerType }
        : undefined;
    };
    const type =
      typeof edge?.type === "string" &&
      ["default", "straight", "step", "smoothstep", "simplebezier"].includes(
        edge.type,
      )
        ? edge.type
        : "default";
    edges.push({
      id: key,
      source,
      target,
      sourceHandle: "a",
      type,
      markerStart: marker(edge?.markerStart),
      markerEnd: marker(edge?.markerEnd),
      animated: false,
      deletable: false,
      selectable: false,
      reconnectable: false,
    });
  }
  return { nodes, edges };
}
