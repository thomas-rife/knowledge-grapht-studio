"use client";

import { useCallback, useEffect, useRef, type Dispatch, type RefObject, type SetStateAction } from "react";
import type { NodeMouseHandler } from "@xyflow/react";
import type { TopicNode } from "@/lib/courses/graph";
import { advanceSpring, GRAPH_FRAME_MS, MAX_NODES, type SpringPosition } from "@/lib/graph/liquid-drops";

/** One position source for drops, labels and edges; instructor coordinates stay saved. */
export function useReturningGraphNodes(initial: TopicNode[], setNodes: Dispatch<SetStateAction<TopicNode[]>>, surface: RefObject<HTMLDivElement | null>) {
  const homes = useRef(new Map(initial.map((node, index) => [node.id, { ...node.position, phase: index * 2.4 }])));
  const springs = useRef(new Map<string, SpringPosition>());
  const dragging = useRef(new Set<string>());
  const wake = useRef<() => void>(() => {});

  useEffect(() => {
    homes.current = new Map(initial.map((node, index) => [node.id, { ...node.position, phase: index * 2.4 }]));
    springs.current.clear();
    dragging.current.clear();
    setNodes(initial.map(node => ({ ...node, draggable: true })));
  }, [initial, setNodes]);

  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    const hoverSurface = surface.current?.closest<HTMLElement>('.instructor-graph-section') || surface.current;
    let hovered = window.matchMedia('(any-hover: hover)').matches && !!hoverSurface?.matches(':hover');
    const canIdle = homes.current.size <= MAX_NODES;
    let frame = 0, visible = true, disposed = false;
    let previousTime = performance.now(), lastAnimationFrame = 0;
    let animationTime = 0;
    const pause = () => {
      cancelAnimationFrame(frame);
      frame = 0;
    };
    const reset = () => {
      springs.current.clear();
      setNodes((current) => current.map((node) => {
        const home = homes.current.get(node.id);
        return home && !dragging.current.has(node.id) ? { ...node, position: { x: home.x, y: home.y } } : node;
      }));
    };
    const schedule = () => {
      if (disposed || frame || !hovered || !visible || document.hidden || reduced.matches) return;
      if (!canIdle && !springs.current.size) return;
      previousTime = performance.now();
      frame = requestAnimationFrame(tick);
    };
    const tick = (now: number) => {
      frame = 0;
      if (disposed || !hovered || !visible || document.hidden || reduced.matches) return;
      // Cap idle drift and spring returns alike. Accumulate time across skipped
      // display frames so the spring keeps its speed on high-refresh screens.
      if (now - lastAnimationFrame >= GRAPH_FRAME_MS - 0.1) {
        const elapsed = Math.min((now - previousTime) / (1000 / 60), 3);
        animationTime += Math.min(now - previousTime, 50);
        previousTime = now;
        lastAnimationFrame = now;
        const t = animationTime / 1000;
        const fade = Math.min(1, t);
        const positions = new Map<string, { x: number; y: number }>();
        for (const [id, home] of homes.current) {
          if (dragging.current.has(id)) continue;
          const target = {
            x: home.x + (canIdle ? Math.sin(t * 0.7 + home.phase) * 12 * fade : 0),
            y: home.y + (canIdle ? Math.cos(t * 0.55 + home.phase) * 10 * fade : 0),
          };
          const spring = springs.current.get(id);
          if (spring) {
            const next = advanceSpring(spring, target, elapsed);
            const resting = Math.hypot(next.x - target.x, next.y - target.y) < 0.12 && Math.hypot(next.vx, next.vy) < 0.08;
            positions.set(id, resting ? target : { x: next.x, y: next.y });
            if (resting) springs.current.delete(id);
            else springs.current.set(id, next);
          } else if (canIdle) positions.set(id, target);
        }
        if (positions.size) setNodes((current) => current.map((node) => {
          const position = positions.get(node.id);
          return position ? { ...node, position, dragging: false } : node;
        }));
      }
      if (canIdle || springs.current.size) frame = requestAnimationFrame(tick);
    };
    wake.current = schedule;
    const enter = (event: PointerEvent) => {
      if (event.pointerType === 'touch') return;
      hovered = true;
      schedule();
    };
    const leave = () => {
      hovered = false;
      pause();
    };
    const visibilityChanged = () => {
      if (document.hidden) pause();
      else {
        hovered = window.matchMedia('(any-hover: hover)').matches && !!hoverSurface?.matches(':hover');
        schedule();
      }
    };
    const motionChanged = () => {
      if (reduced.matches) {
        pause();
        animationTime = 0;
        reset();
      } else schedule();
    };
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      if (visible) schedule();
      else pause();
    });
    if (surface.current) observer.observe(surface.current);
    hoverSurface?.addEventListener('pointerenter', enter);
    hoverSurface?.addEventListener('pointerleave', leave);
    hoverSurface?.addEventListener('pointercancel', leave);
    reduced.addEventListener("change", motionChanged);
    document.addEventListener("visibilitychange", visibilityChanged);
    schedule();
    return () => {
      disposed = true;
      cancelAnimationFrame(frame);
      observer.disconnect();
      hoverSurface?.removeEventListener('pointerenter', enter);
      hoverSurface?.removeEventListener('pointerleave', leave);
      hoverSurface?.removeEventListener('pointercancel', leave);
      reduced.removeEventListener("change", motionChanged);
      document.removeEventListener("visibilitychange", visibilityChanged);
      wake.current = () => {};
      springs.current.clear();
      dragging.current.clear();
    };
  }, [initial, setNodes, surface]);

  const onNodeDragStart: NodeMouseHandler<TopicNode> = useCallback((_event, node) => {
    dragging.current.add(node.id);
    springs.current.delete(node.id);
  }, []);

  const onNodeDragStop: NodeMouseHandler<TopicNode> = useCallback((_event, node) => {
    dragging.current.delete(node.id);
    const home = homes.current.get(node.id);
    if (!home) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setNodes((current) => current.map((item) => item.id === node.id ? { ...item, position: { x: home.x, y: home.y }, dragging: false } : item));
      return;
    }
    springs.current.set(node.id, { ...node.position, vx: 0, vy: 0 });
    wake.current();
  }, [setNodes]);

  return { onNodeDragStart, onNodeDragStop };
}
