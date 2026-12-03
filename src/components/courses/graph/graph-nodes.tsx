"use client";

import type { CSSProperties } from "react";
import { Handle, Position, useStore, type NodeProps } from "@xyflow/react";
import type { TopicNode } from "@/lib/courses/graph";
import { graphLabelSize, COUNT_LABEL_MIN_PX, GRAPH_LABEL_MIN_PX, LESSON_HEADER_PADDING_EM, LESSON_LABEL_MIN_PX, OPEN_LESSON_TITLE_PX, type LessonNode } from "@/lib/courses/lesson-overview";
import { masteryBlue, DROP_CENTER, DROP_RADIUS } from "@/lib/graph/liquid-drops";

/** Zoom steps of ~10%, so a free-form graph re-renders labels a few times per gesture, not every frame. */
const steppedZoom = (zoom: number) => Math.pow(1.1, Math.round(Math.log(Math.min(1, Math.max(0.05, zoom))) / Math.log(1.1)));

/**
 * Text size is fixed (in graph units) for the scale it was laid out at, so zooming is a
 * pure transform: no per-frame re-render, re-measure or edge recompute.
 */
export function Topic({ data }: NodeProps<TopicNode>) {
  // Laid-out topics (lesson overview) never subscribe to zoom; free-form graphs use stepped zoom.
  const scale = useStore(state => data.scale ?? steppedZoom(state.transform[2]));
  return <div className={`instructor-graph-topic${data.lessonOwned ? " is-lesson-topic" : ""}`} style={{opacity:data.reveal ?? 1}}>
    <Handle type="target" position={Position.Top} isConnectable={false} />
    <div className="instructor-graph-bubble" style={{left:DROP_CENTER.x-DROP_RADIUS,top:DROP_CENTER.y-DROP_RADIUS,width:DROP_RADIUS*2,height:DROP_RADIUS*2}} aria-hidden="true">
      <div className="instructor-graph-drop" style={{"--drop":masteryBlue(data.mastery)} as CSSProperties} />
      <div className="instructor-graph-halo" />
    </div>
    <span className="instructor-graph-topic-label" style={{fontSize:graphLabelSize(scale,data.lessonOwned ? LESSON_LABEL_MIN_PX : GRAPH_LABEL_MIN_PX), width:(data.labelWidth ?? 160)/scale,maxWidth:"none"}}>{data.label}</span>
    <Handle type="source" position={Position.Bottom} id="a" isConnectable={false} />
  </div>;
}

export function Lesson({ data }: NodeProps<LessonNode>) {
  const scale = data.scale ?? 1;
  const count = data.topicIds.length;
  return <div className={`graph-lesson${data.expanded ? " graph-lesson-expanded" : ""}`}>
    <Handle type="target" position={Position.Top} isConnectable={false} />
    {!data.expanded && <span className="graph-lesson-count" style={{fontSize:graphLabelSize(scale,COUNT_LABEL_MIN_PX)}} title={`${count} ${count === 1 ? "topic" : "topics"}`} aria-label={`${count} ${count === 1 ? "topic" : "topics"}`}>{count}</span>}
    <div className="graph-lesson-header" style={{fontSize:graphLabelSize(scale,data.expanded ? OPEN_LESSON_TITLE_PX : LESSON_LABEL_MIN_PX),padding:`${LESSON_HEADER_PADDING_EM}em`}} title={data.label}>
      <span className="graph-lesson-label">{data.label}</span>
    </div>
    <Handle type="source" position={Position.Bottom} id="a" isConnectable={false} />
  </div>;
}

export const graphNodeTypes = { studioTopic: Topic, studioLesson: Lesson };
