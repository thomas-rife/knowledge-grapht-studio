"use client";

import { useEffect, useRef, useState } from "react";
import type { OverviewNode } from "@/lib/courses/lesson-overview";

export const OVERVIEW_TRANSITION_MS = 280;

/** Animate actual Flow coordinates/dimensions so edge endpoints move with the cards. */
export function useOverviewTransition(target: OverviewNode[]) {
  const [nodes, setNodes] = useState<OverviewNode[]>(target);
  const [animating, setAnimating] = useState(false);
  const current = useRef(nodes);
  useEffect(() => {
    const previous = current.current;
    if (previous === target || !previous.length || !target.length || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      current.current = target; setNodes(target); setAnimating(false); return;
    }
    const byId = new Map(previous.map(node => [node.id,node]));
    let frame = 0;
    const started = performance.now();
    setAnimating(true);
    const tick = (now: number) => {
      const progress = Math.min(1,(now-started)/OVERVIEW_TRANSITION_MS);
      const eased = progress*progress*(3-2*progress);
      const next = target.map(node => {
        const from = byId.get(node.id);
        const sameParent = from?.parentId === node.parentId;
        const start = sameParent ? from?.position ?? node.position : node.position;
        const width = node.width === undefined ? undefined : (from?.width ?? node.width)+(node.width-(from?.width ?? node.width))*eased;
        const height = node.height === undefined ? undefined : (from?.height ?? node.height)+(node.height-(from?.height ?? node.height))*eased;
        return {
          ...node,
          position:{x:start.x+(node.position.x-start.x)*eased,y:start.y+(node.position.y-start.y)*eased},
          ...(width !== undefined && height !== undefined ? { width,height,style:{...node.style,width,height} } : {}),
          data:{...node.data,...(node.type === "studioTopic" ? {reveal:from && sameParent ? (from.type === "studioTopic" ? from.data.reveal ?? 1 : 1) : Math.max(0,(progress-.2)/.8)} : {})},
          ...(node.parentId && progress<1 ? {extent:undefined} : {}),
        } as OverviewNode;
      });
      const targetIds = new Set(target.map(node => node.id));
      const exiting = previous.filter(node => node.type === "studioTopic" && !targetIds.has(node.id)).map(node => ({
        ...node, extent:undefined, data:{...node.data,reveal:(node.type === "studioTopic" ? node.data.reveal ?? 1 : 1)*(1-eased)},
      } as OverviewNode));
      current.current = [...next,...exiting]; setNodes(current.current);
      if (progress < 1) frame = requestAnimationFrame(tick);
      else { current.current = target; setNodes(target); setAnimating(false); }
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [target]);
  return { nodes, animating };
}
