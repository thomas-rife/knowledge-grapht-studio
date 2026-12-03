"use client";

import { useCallback, useState } from "react";
import type { InstructorGraph } from "@/lib/courses/graph";

/** Coordinates sidebar interactions with the map; hover never requests a camera move. */
export function useCourseMap() {
  const [graph, setGraph] = useState<InstructorGraph | null>(null);
  const [focusRequest, setFocusRequest] = useState<{ nodeId: string; nonce: number } | null>(null);
  const [highlightedIds, setHighlightedIds] = useState<string[]>([]);
  const [highlightedLessonId, setHighlightedLessonId] = useState<string | null>(null);
  const [highlightedTopicId, setHighlightedTopicId] = useState<string | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [activeLessonId, setActiveLessonId] = useState<string | null>(null);
  const [fullGraph, setFullGraph] = useState(false);
  const clearHighlight = useCallback(() => { setHighlightedIds([]); setHighlightedLessonId(null); setHighlightedTopicId(null); }, []);
  const highlightLesson = useCallback((lessonId: string, topicIds: string[]) => {
    setHighlightedLessonId(lessonId);
    setHighlightedIds(topicIds);
  }, []);
  const toggleSidebar = useCallback(() => setSidebarOpen((open) => !open), []);
  const focusTopic = useCallback((nodeId: string, preserveLessonFilter = false) => {
    if (!preserveLessonFilter) setActiveLessonId(null);
    setFocusRequest({ nodeId, nonce: Date.now() });
    setHighlightedIds([]);
    setSidebarOpen(false);
    document.getElementById("instructor-graph-title")?.scrollIntoView({
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
      block: "start",
    });
  }, []);
  const toggleLessonGraph = useCallback((lessonId: string) => {
    setFullGraph(false);
    setActiveLessonId((current) => current === lessonId ? null : lessonId);
    setFocusRequest(null);
    setHighlightedIds([]);
    setSidebarOpen(false);
    document.getElementById("instructor-graph-title")?.scrollIntoView({
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
      block: "start",
    });
  }, []);
  const showAllTopics = useCallback(() => {
    setActiveLessonId(null);
    setFocusRequest(null);
    clearHighlight();
  }, [clearHighlight]);
  const toggleFullGraph = useCallback(() => {
    setFullGraph((current) => !current);
    showAllTopics();
  }, [showAllTopics]);

  return { graph, setGraph, focusRequest, highlightedIds, highlightedLessonId, highlightedTopicId, hoverTopic: setHighlightedTopicId, highlightTopics: setHighlightedIds, highlightLesson, clearHighlight, sidebarOpen, toggleSidebar, focusTopic, showAllTopics, activeLessonId, toggleLessonGraph, fullGraph, toggleFullGraph };
}
