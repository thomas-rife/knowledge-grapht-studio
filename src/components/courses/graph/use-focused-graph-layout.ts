"use client";

import { useEffect, useMemo, useState, type RefObject } from "react";
import type { FitViewOptions, Rect } from "@xyflow/react";
import type { InstructorGraph, TopicNode } from "@/lib/courses/graph";
import { layoutFocusedGraph } from "@/lib/courses/focused-graph-layout";

type GraphSize = { width: number; height: number };
const LAYOUT_SIZE_STEP = 24;
const LAYOUT_RESIZE_DELAY = 80;

// Toggling the same lesson again reuses its layout instead of running ELK again.
const layouts = new WeakMap<InstructorGraph, Map<string, ReturnType<typeof layoutFocusedGraph>>>();
function cachedLayout(graph: InstructorGraph, ids: Set<string>, viewport: GraphSize | undefined, padding: FitViewOptions["padding"]) {
  const key = `${[...ids].sort().join(",")}@${viewport ? `${viewport.width}x${viewport.height}` : "default"}:${JSON.stringify(padding)}`;
  let byKey = layouts.get(graph);
  if (!byKey) layouts.set(graph, byKey = new Map());
  let request = byKey.get(key);
  if (!request) {
    request = layoutFocusedGraph(graph, ids, viewport, padding);
    byKey.set(key, request);
    request.catch(() => byKey.delete(key));
  }
  return request;
}

export function useFocusedGraphLayout(graph: InstructorGraph, visibleIds: Set<string> | null, surface?: RefObject<HTMLDivElement | null>, padding?: FitViewOptions["padding"]) {
  const [viewport, setViewport] = useState<GraphSize | null>(null);
  const [layout, setLayout] = useState<{
    graph: InstructorGraph; ids: Set<string>; padding: FitViewOptions["padding"];
    nodes: TopicNode[]; bounds?: Rect; preferredBounds?: Rect; error?: string;
  } | null>(null);
  const focused = !!visibleIds?.size;
  useEffect(() => {
    const element = surface?.current;
    if (!focused || !element) return;
    const measure = () => {
      const { clientWidth: width, clientHeight: height } = element;
      if (width && height) {
        setViewport((previous) => previous?.width === width && previous.height === height ? previous : { width, height });
      }
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [focused, surface]);

  // Fit the camera at the exact size, but reuse layouts across nearby sizes.
  const layoutWidth = viewport && Math.max(1, Math.floor(viewport.width / LAYOUT_SIZE_STEP) * LAYOUT_SIZE_STEP);
  const layoutHeight = viewport && Math.max(1, Math.floor(viewport.height / LAYOUT_SIZE_STEP) * LAYOUT_SIZE_STEP);
  useEffect(() => {
    if (!visibleIds) return;
    const layoutViewport = layoutWidth && layoutHeight ? { width: layoutWidth, height: layoutHeight } : undefined;
    if (focused && surface && !layoutViewport) return;
    let active = true;
    const ids = visibleIds;
    function arrange() {
      void cachedLayout(graph, ids, layoutViewport, padding).then(result => {
        if (active) setLayout({ graph, ids, padding, nodes: result.nodes, bounds: result.bounds, preferredBounds: result.preferredBounds });
      }).catch(error => {
        if (!active) return;
        console.warn("Focused graph layout failed", error);
        setLayout({ graph, ids, padding, nodes: [], error: "Couldn’t arrange these topics. Showing their saved positions." });
      });
    }
    const timer = layoutViewport ? window.setTimeout(arrange, LAYOUT_RESIZE_DELAY) : undefined;
    if (timer === undefined) arrange();
    return () => {
      active = false;
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [graph, visibleIds, focused, surface, padding, layoutWidth, layoutHeight]);
  const ready = !visibleIds || (layout?.graph === graph && layout.ids === visibleIds && layout.padding === padding);
  const homeNodes = useMemo(() => {
    if (!visibleIds || !ready || !layout || layout.error) return graph.nodes;
    const arranged = new Map(layout.nodes.map(node => [node.id, node]));
    return graph.nodes.map(node => arranged.get(node.id) ?? node);
  }, [graph, visibleIds, ready, layout]);
  const current = ready && visibleIds ? layout : null;
  return { homeNodes, ready, viewport, bounds: current?.bounds, preferredBounds: current?.preferredBounds, error: current?.error };
}
