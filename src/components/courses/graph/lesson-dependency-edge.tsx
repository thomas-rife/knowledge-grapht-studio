"use client";

import { BaseEdge, getBezierPath, type EdgeProps } from "@xyflow/react";

type Point = { x: number; y: number };

/** Smooth curve through every point (Catmull-Rom converted to cubic Béziers). */
function smoothPath(points: Point[]) {
  let path = `M${points[0].x},${points[0].y}`;
  for (let index = 0; index < points.length - 1; index++) {
    const p0 = points[Math.max(0, index - 1)], p1 = points[index], p2 = points[index + 1], p3 = points[Math.min(points.length - 1, index + 2)];
    const c1 = { x: p1.x + (p2.x - p0.x) / 6, y: p1.y + (p2.y - p0.y) / 6 };
    const c2 = { x: p2.x - (p3.x - p1.x) / 6, y: p2.y - (p3.y - p1.y) / 6 };
    path += ` C${c1.x},${c1.y} ${c2.x},${c2.y} ${p2.x},${p2.y}`;
  }
  return path;
}

/**
 * Lessons are layered by prerequisite, so most links drop to the next row as a plain
 * curve. A link that skips a row follows the gap ELK reserved for it in between; a link
 * into the next wrapped column is an S-curve.
 */
export function LessonDependencyEdge(props: EdgeProps) {
  const { sourceX, sourceY, targetX, targetY, data } = props;
  const route = Array.isArray(data?.route) ? (data.route as Point[]) : undefined;
  let path: string;
  if (data?.wrap) {
    // Into the next column: leave downward, swing up through the column gap, enter from above.
    const reach = Math.max(140, Math.abs(targetX - sourceX) * 0.45, (sourceY - targetY) * 0.25);
    path = `M${sourceX},${sourceY} C${sourceX},${sourceY + reach} ${targetX},${targetY - reach} ${targetX},${targetY}`;
  } else path = route?.length
    ? smoothPath([{ x: sourceX, y: sourceY }, ...route, { x: targetX, y: targetY }])
    : getBezierPath(props)[0];
  return <BaseEdge id={props.id} path={path} style={props.style} markerStart={props.markerStart} markerEnd={props.markerEnd} interactionWidth={props.interactionWidth} />;
}

export const lessonEdgeTypes = { lessonDependency: LessonDependencyEdge };
