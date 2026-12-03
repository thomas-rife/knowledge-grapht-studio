import { getViewportForBounds, type Rect } from "@xyflow/react";
import type { ElkNode } from "elkjs/lib/elk.bundled.js";
import { GRAPH_FIT_PADDING } from "./lesson-overview";
import type { InstructorGraph } from "./graph";

export const FOCUSED_NODE_WIDTH = 160;
export const FOCUSED_NODE_HEIGHT = 166;
export type FocusedGraph = InstructorGraph & { bounds?: Rect };

/** Reserve screen-sized label space as well as bubble space before fitting. */
export async function layoutFocusedGraph(
  graph: InstructorGraph,
  visibleIds: ReadonlySet<string>,
  viewport = { width: 800, height: 600 },
): Promise<FocusedGraph> {
  const nodes = graph.nodes.filter((node) => visibleIds.has(node.id));
  const known = new Set(nodes.map((node) => node.id));
  const edges = graph.edges.filter(
    (edge) => known.has(edge.source) && known.has(edge.target),
  );
  if (!nodes.length) return { nodes: [], edges: [] };
  const { default: ELK } = await import("elkjs/lib/elk.bundled.js");
  const engine = new ELK();
  const labelWidth = Math.min(160, Math.max(80, viewport.width / 4));
  let zoom = 1;
  let result: ElkNode | undefined;
  // Re-estimate the fit because labels keep a minimum screen size as bubbles shrink.
  for (let pass = 0; pass < 10; pass++) {
    const scale = Math.min(1, zoom);
    result = await engine.layout({
      id: "focused-lesson",
      layoutOptions: {
        "elk.algorithm": "layered",
        "elk.direction": "DOWN",
        "elk.spacing.nodeNode": "36",
        "elk.layered.spacing.nodeNodeBetweenLayers": "44",
        "elk.spacing.componentComponent": "48",
        "elk.padding": "[top=16,left=16,bottom=16,right=16]",
      },
      children: nodes.map((node) => ({
        id: node.id,
        width: Math.max(FOCUSED_NODE_WIDTH, labelWidth / scale),
        height: Math.max(
          FOCUSED_NODE_HEIGHT,
          106 +
            (Math.ceil(
              node.data.label.length / Math.max(8, Math.floor(labelWidth / 8)),
            ) *
              22) /
              scale,
        ),
      })),
      edges: edges.map((edge) => ({
        id: edge.id,
        sources: [edge.source],
        targets: [edge.target],
      })),
    });
    const fit = getViewportForBounds(
      { x: 0, y: 0, width: result.width ?? 1, height: result.height ?? 1 },
      viewport.width,
      viewport.height,
      0.05,
      1.25,
      GRAPH_FIT_PADDING,
    ).zoom;
    if (Math.abs(fit - zoom) < 0.005) break;
    zoom = fit;
  }
  const positions = new Map(
    result!.children?.map((node) => [
      node.id,
      { x: (node.x ?? 0) + ((node.width ?? 160) - 160) / 2, y: node.y ?? 0 },
    ]),
  );
  return {
    nodes: nodes.map((node) => ({
      ...node,
      origin: [0, 0],
      position: positions.get(node.id)!,
      data: { ...node.data, labelWidth },
    })),
    edges,
    bounds: {
      x: 0,
      y: 0,
      width: result!.width ?? 1,
      height: result!.height ?? 1,
    },
  };
}
