"use client";

import { useEffect, useMemo, useState, type RefObject } from "react";
import type { Rect } from "@xyflow/react";
import type { InstructorGraph, TopicNode } from "@/lib/courses/graph";
import { layoutFocusedGraph } from "@/lib/courses/focused-graph-layout";

// Toggling the same lesson again reuses its layout instead of running ELK again.
const layouts = new WeakMap<InstructorGraph, Map<string, ReturnType<typeof layoutFocusedGraph>>>();
function cachedLayout(graph: InstructorGraph, ids: Set<string>, viewport?: { width: number; height: number }) {
  const key = `${[...ids].sort().join(",")}@${viewport ? `${Math.round(viewport.width / 40)}x${Math.round(viewport.height / 40)}` : "default"}`;
  let byKey = layouts.get(graph);
  if (!byKey) layouts.set(graph, byKey = new Map());
  let request = byKey.get(key);
  if (!request) {
    request = layoutFocusedGraph(graph, ids, viewport);
    byKey.set(key, request);
    request.catch(() => byKey.delete(key));
  }
  return request;
}

export function useFocusedGraphLayout(graph: InstructorGraph, visibleIds: Set<string> | null, surface?: RefObject<HTMLDivElement | null>) {
  const [layout, setLayout] = useState<{ graph: InstructorGraph; ids: Set<string>; nodes: TopicNode[]; bounds?: Rect; error?: string } | null>(null);
  useEffect(() => {
    if (!visibleIds) return;
    let active = true;
    const rect = surface?.current?.getBoundingClientRect();
    const viewport = rect?.width && rect?.height ? { width: rect.width, height: rect.height } : undefined;
    void cachedLayout(graph, visibleIds, viewport).then(result => {
      if (active) setLayout({ graph, ids: visibleIds, nodes: result.nodes, bounds: result.bounds });
    }).catch(error => {
      console.warn("Focused graph layout failed", error);
      if (active) setLayout({ graph, ids: visibleIds, nodes: [], error: "Couldn’t arrange these topics. Showing their saved positions." });
    });
    return () => { active = false; };
  }, [graph, visibleIds, surface]);
  const ready = !visibleIds || (layout?.graph === graph && layout.ids === visibleIds);
  const homeNodes = useMemo(() => {
    if (!visibleIds || !ready || !layout || layout.error) return graph.nodes;
    const arranged = new Map(layout.nodes.map(node => [node.id, node]));
    return graph.nodes.map(node => arranged.get(node.id) ?? node);
  }, [graph, visibleIds, ready, layout]);
  return { homeNodes, ready, bounds: ready && visibleIds ? layout?.bounds : undefined, error: ready && visibleIds ? layout?.error : undefined };
}
