"use client";

import {
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import type {
  Lecture,
  Material,
  PdfFocus,
  Segment,
  TranscriptFocus,
} from "@/lib/types";
import {
  edgeSnap,
  fitRect,
  fitWorkspaceHeight,
  readWorkspaceHeight,
  MIN_WORKSPACE_HEIGHT,
  MAX_WORKSPACE_HEIGHT,
  readWindows,
  snapRect,
  snaps,
  type DeskSize,
  type DeskWindow,
  type Rect,
  type Snap,
} from "@/lib/workspace";
import { Icon } from "@/components/ui/icon";
import { MaterialPanel } from "@/components/materials/material-panel";
import { MarkdownNote } from "@/components/notes/markdown-note";
import { StudyButton, type StudyAssistant } from "@/components/study/study-button";
import { WorkspacePDF } from "@/components/workspace/workspace-pdf";
import { isExternalMaterial, isInstructorMaterial } from "@/lib/courses/shared";
import { InstructorResource } from "@/components/materials/instructor-resource";
import { MaterialRow } from "@/components/materials/material-row";

type Props = {
  ownerId: string;
  courseId: string;
  materials: Material[];
  lectures: Lecture[];
  request: { id: string; nonce: number } | null;
  onCreateNote: (title: string) => Promise<Material>;
  onSaveNote: (
    material: Material,
    content: string,
    title: string,
  ) => Promise<void>;
  onUpload: () => void;
  studyAssistant: StudyAssistant;
  onStudy: (material: Material) => void;
  onPreview: (material: Material) => void;
  onRemove: (material: Material) => void;
};
type Interaction = {
  id: string;
  action: string;
  x: number;
  y: number;
  rect: Rect;
};
const snapLabels: Record<Snap, string> = {
  left: "Left half",
  right: "Right half",
  full: "Maximize",
  "top-left": "Top left",
  "top-right": "Top right",
  "bottom-left": "Bottom left",
  "bottom-right": "Bottom right",
};

export function DesktopWorkspace({
  ownerId,
  courseId,
  materials,
  lectures,
  request,
  onCreateNote,
  onSaveNote,
  onUpload,
  studyAssistant,
  onStudy,
  onPreview,
  onRemove,
}: Props) {
  const [windows, setWindows] = useState<DeskWindow[]>([]);
  const [ready, setReady] = useState(false);
  const [workspaceHeight, setWorkspaceHeight] = useState<number | null>(null);
  const [measuredHeight, setMeasuredHeight] = useState(650);
  const [resizingWorkspace, setResizingWorkspace] = useState(false);
  const [size, setSize] = useState<DeskSize>({ width: 1000, height: 650 });
  const [drawer, setDrawer] = useState(false);
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState("all");
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState("");
  const [arrange, setArrange] = useState<string | null>(null);
  const [interaction, setInteraction] = useState<Interaction | null>(null);
  const [preview, setPreview] = useState<Snap>();
  const [storageError, setStorageError] = useState(false);
  const [pdfFocus, setPdfFocus] = useState<PdfFocus | null>(null);
  const [transcriptFocus, setTranscriptFocus] =
    useState<TranscriptFocus | null>(null);
  const [seek, setSeek] = useState<{
    time: number;
    lectureId: string;
    tick: number;
  } | null>(null);
  const canvas = useRef<HTMLDivElement>(null);
  const workspace = useRef<HTMLElement>(null);
  const heightDrag = useRef<{ y: number; height: number } | null>(null);
  const newNoteButton = useRef<HTMLButtonElement>(null);
  const storageKey = `lecturn:desktop:v1:${ownerId}:${courseId}`;
  const activeId = windows.filter((item) => !item.minimized).at(-1)?.materialId;
  const idsRef = useRef(new Set(materials.map((item) => item.id)));
  idsRef.current = new Set(materials.map((item) => item.id));

  useEffect(() => {
    setWindows((current) => {
      const next = current.filter((item) =>
        idsRef.current.has(item.materialId),
      );
      return next.length === current.length ? current : next;
    });
  }, [materials]);

  useEffect(() => {
    try {
      setWindows(readWindows(localStorage.getItem(storageKey), idsRef.current));
      setWorkspaceHeight(
        readWorkspaceHeight(localStorage.getItem(`${storageKey}:height`)),
      );
    } catch {
      setStorageError(true);
    }
    setReady(true);
  }, [storageKey]);
  useEffect(() => {
    if (!ready) return;
    try {
      localStorage.setItem(storageKey, JSON.stringify(windows));
    } catch {
      setStorageError(true);
    }
  }, [windows, ready, storageKey]);
  useEffect(() => {
    if (!ready) return;
    try {
      if (workspaceHeight === null)
        localStorage.removeItem(`${storageKey}:height`);
      else
        localStorage.setItem(`${storageKey}:height`, String(workspaceHeight));
    } catch {
      setStorageError(true);
    }
  }, [workspaceHeight, ready, storageKey]);
  useEffect(() => {
    if (!canvas.current) return;
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        if (
          entry.target === canvas.current &&
          entry.contentRect.width > 0 &&
          entry.contentRect.height > 0
        )
          setSize({
            width: entry.contentRect.width,
            height: entry.contentRect.height,
          });
        if (entry.target === workspace.current)
          setMeasuredHeight(
            Math.round(workspace.current.getBoundingClientRect().height),
          );
      }
    });
    observer.observe(canvas.current);
    if (workspace.current) observer.observe(workspace.current);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (ready && request && idsRef.current.has(request.id)) open(request.id);
    // Open requests are explicit events, not a response to every material edit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request?.nonce, ready]);
  useEffect(() => {
    if (!arrange) return;
    const dismiss = (event: globalThis.PointerEvent) => {
      if (!(event.target as HTMLElement).closest(".window-layout-wrap"))
        setArrange(null);
    };
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, [arrange]);

  function open(id: string) {
    setWindows((current) => {
      const existing = current.find((item) => item.materialId === id);
      const offset = (current.length % 7) * 28;
      const visibleTop = Math.max(
        16,
        98 - (canvas.current?.getBoundingClientRect().top ?? 98),
      );
      return [
        ...current.filter((item) => item.materialId !== id),
        existing
          ? { ...existing, minimized: false }
          : {
              materialId: id,
              rect: fitRect(
                {
                  x: 16 + offset,
                  y: visibleTop + offset,
                  width: 580,
                  height: 500,
                },
                size,
              ),
            },
      ];
    });
  }
  function focus(id: string) {
    setWindows((current) =>
      current.at(-1)?.materialId === id
        ? current
        : [
            ...current.filter((item) => item.materialId !== id),
            ...current.filter((item) => item.materialId === id),
          ],
    );
  }
  function update(id: string, patch: Partial<DeskWindow>) {
    setWindows((current) =>
      current.map((item) =>
        item.materialId === id ? { ...item, ...patch } : item,
      ),
    );
  }
  function applySnap(id: string, snap: Snap) {
    setWindows((current) =>
      current.map((item) =>
        item.materialId === id
          ? {
              ...item,
              snap,
              restoreRect: item.snap ? item.restoreRect : item.rect,
            }
          : item,
      ),
    );
    setArrange(null);
  }
  function maximize(item: DeskWindow) {
    if (item.snap === "full")
      update(item.materialId, {
        snap: undefined,
        rect: fitRect(item.restoreRect || item.rect, size),
      });
    else applySnap(item.materialId, "full");
  }
  function start(
    event: ReactPointerEvent<HTMLElement>,
    item: DeskWindow,
    action: string,
  ) {
    if (
      event.button !== 0 ||
      (action === "move" &&
        (event.target as HTMLElement).closest("button, input, a"))
    )
      return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    focus(item.materialId);
    setArrange(null);
    let rect = item.snap ? snapRect(item.snap, size) : fitRect(item.rect, size);
    if (action === "move" && item.snap) {
      const bounds = canvas.current!.getBoundingClientRect();
      const restored = fitRect(item.restoreRect || item.rect, size);
      rect = fitRect(
        {
          ...restored,
          x: event.clientX - bounds.left - restored.width / 2,
          y: event.clientY - bounds.top - 14,
        },
        size,
      );
      update(item.materialId, { rect, snap: undefined });
    }
    setInteraction({
      id: item.materialId,
      action,
      x: event.pageX,
      y: event.pageY,
      rect,
    });
  }
  function move(event: ReactPointerEvent<HTMLElement>) {
    if (!interaction || !canvas.current) return;
    const dx = event.pageX - interaction.x,
      dy = event.pageY - interaction.y;
    const original = interaction.rect;
    const next = { ...original };
    if (interaction.action === "move") {
      next.x += dx;
      next.y += dy;
      const bounds = canvas.current.getBoundingClientRect();
      setPreview(
        event.shiftKey
          ? undefined
          : edgeSnap(
              event.clientX - bounds.left,
              event.clientY - bounds.top,
              size,
            ),
      );
    } else {
      const minWidth = Math.min(280, size.width - 8),
        minHeight = Math.min(220, size.height - 8);
      if (interaction.action.includes("e"))
        next.width = Math.max(minWidth, original.width + dx);
      if (interaction.action.includes("s"))
        next.height = Math.max(minHeight, original.height + dy);
      if (interaction.action.includes("w")) {
        next.x = Math.min(
          original.x + dx,
          original.x + original.width - minWidth,
        );
        next.width = original.x + original.width - next.x;
      }
      if (interaction.action.includes("n")) {
        next.y = Math.min(
          original.y + dy,
          original.y + original.height - minHeight,
        );
        next.height = original.y + original.height - next.y;
      }
    }
    update(interaction.id, { rect: fitRect(next, size), snap: undefined });
  }
  function end(event: ReactPointerEvent<HTMLElement>, cancelled = false) {
    if (!interaction) return;
    if (preview && !cancelled && interaction.action === "move")
      applySnap(interaction.id, preview);
    setPreview(undefined);
    setInteraction(null);
    if (event.currentTarget.hasPointerCapture(event.pointerId))
      event.currentTarget.releasePointerCapture(event.pointerId);
  }
  function keyboardMove(event: React.KeyboardEvent, item: DeskWindow) {
    if (event.target !== event.currentTarget || !event.key.startsWith("Arrow"))
      return;
    event.preventDefault();
    const rect = item.snap
      ? snapRect(item.snap, size)
      : fitRect(item.rect, size);
    const step = event.shiftKey ? 32 : 12;
    const dx =
      event.key === "ArrowLeft" ? -step : event.key === "ArrowRight" ? step : 0;
    const dy =
      event.key === "ArrowUp" ? -step : event.key === "ArrowDown" ? step : 0;
    update(item.materialId, {
      snap: undefined,
      rect: fitRect(
        event.altKey
          ? { ...rect, width: rect.width + dx, height: rect.height + dy }
          : { ...rect, x: rect.x + dx, y: rect.y + dy },
        size,
      ),
    });
  }
  async function createNote() {
    setCreating(true);
    setError("");
    try {
      const existingTitles = new Set(
        materials.flatMap((item) => [
          item.title,
          item.original_filename.replace(/\.md$/i, ""),
        ]),
      );
      let title = "Untitled note",
        n = 2;
      while (existingTitles.has(title)) title = `Untitled note ${n++}`;
      const material = await onCreateNote(title);
      open(material.id);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to create a note.");
    } finally {
      setCreating(false);
    }
  }
  function openSlide(id: string, page: number) {
    if (
      !materials.some(
        (item) => item.id === id && /\.pdf$/i.test(item.original_filename),
      ) ||
      !Number.isSafeInteger(page) ||
      page < 1
    ) {
      setError("This source slide is no longer available.");
      return;
    }
    setPdfFocus({ materialId: id, page, nonce: Date.now() });
    open(id);
  }
  function openTranscript(
    id: string,
    start: number,
    end: number,
    segments?: Segment[],
  ) {
    if (
      !materials.some((item) => item.id === id && item.kind === "transcript")
    ) {
      setError("This transcript is no longer available.");
      return;
    }
    setTranscriptFocus({
      materialId: id,
      start,
      end,
      segments,
      nonce: Date.now(),
    });
    open(id);
  }
  const filtered = materials.filter(
    (item) =>
      (kind === "all" ||
        (kind === "notes" ? item.kind === "notes" : item.kind !== "notes")) &&
      `${item.title} ${lectures.find((lecture) => lecture.id === item.lecture_id)?.title || ""}`
        .toLowerCase()
        .includes(query.toLowerCase()),
  );
  return (
    <section
      ref={workspace}
      className={`desktop-workspace${resizingWorkspace ? " is-resizing-workspace" : ""}`}
      style={workspaceHeight === null ? undefined : { height: workspaceHeight }}
      aria-label="Student workspace"
    >
      <div className="desktop-toolbar">
        <button
          className={`secondary-button ${drawer ? "selected" : ""}`}
          aria-expanded={drawer}
          aria-controls="workspace-materials"
          onClick={() => setDrawer(!drawer)}
        >
          <Icon name="book" size={16} /> Materials{" "}
          <span className="desktop-count">{materials.length}</span>
        </button>
        <div className="desktop-toolbar-end">
          <button
            ref={newNoteButton}
            className="primary-button"
            disabled={creating}
            onClick={() => void createNote()}
          >
            <Icon name="plus" size={16} />
            {creating ? "Creating…" : "New note"}
          </button>
        </div>
      </div>
      {(error || storageError) && (
        <div className="desktop-error" role="alert">
          {error || "Window positions cannot be saved in this browser."}
          <button
            aria-label="Dismiss workspace error"
            onClick={() => {
              setError("");
              setStorageError(false);
            }}
          >
            <Icon name="close" size={14} />
          </button>
        </div>
      )}
      <div className="desktop-body">
        {drawer && (
          <aside
            id="workspace-materials"
            className="desktop-materials"
            aria-label="Course materials"
          >
            <header>
              <div>
                <strong>Your materials</strong>
                <span>Open anything on your desk</span>
              </div>
              <button
                className="icon-button"
                aria-label="Close materials drawer"
                onClick={() => setDrawer(false)}
              >
                <Icon name="close" size={16} />
              </button>
            </header>
            <label className="desktop-material-search">
              <Icon name="search" size={15} />
              <input
                aria-label="Find workspace material"
                placeholder="Find a material…"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            </label>
            <div
              className="desktop-material-filters"
              role="group"
              aria-label="Filter workspace materials"
            >
              {["all", "notes", "files"].map((filter) => (
                <button
                  key={filter}
                  aria-pressed={filter === kind}
                  onClick={() => setKind(filter)}
                >
                  {filter === "all"
                    ? "All"
                    : filter === "notes"
                      ? "Notes"
                      : "Files"}
                </button>
              ))}
            </div>
            <div className="desktop-material-list">
              {filtered.map((material) => (
                <MaterialRow
                  key={material.id}
                  material={material}
                  subtitle={
                    lectures.find(
                      (lecture) => lecture.id === material.lecture_id,
                    )?.title || "Course material"
                  }
                  onOpen={() => {
                    open(material.id);
                    if (size.width < 620) setDrawer(false);
                  }}
                  onPreview={() => onPreview(material)}
                  onRemove={
                    !isInstructorMaterial(material) &&
                    material.owner_id === ownerId
                      ? () => onRemove(material)
                      : undefined
                  }
                />
              ))}
              {!filtered.length && (
                <p className="desktop-no-results">
                  {materials.length
                    ? "No matching materials."
                    : "Add your first note or upload a material."}
                </p>
              )}
            </div>
            <button className="desktop-upload" onClick={onUpload}>
              <Icon name="upload" size={16} /> Upload material
            </button>
          </aside>
        )}
        <div
          ref={canvas}
          className={`desktop-canvas ${interaction ? "is-interacting" : ""}`}
        >
          {!windows.some((item) => !item.minimized) && (
            <div className="desktop-empty">
              <div className="desktop-empty-icon">
                <Icon name="workspace" size={33} />
              </div>
              <h2>{windows.length ? "A clear desk." : "Your workspace"}</h2>
              <p>
                {windows.length
                  ? "Your windows are waiting in the dock below."
                  : "Open materials or start a note."}
              </p>
              <div>
                <button
                  className="primary-button"
                  disabled={creating}
                  onClick={() => void createNote()}
                >
                  <Icon name="plus" size={16} /> Create a note
                </button>
                <button
                  className="secondary-button"
                  onClick={() => setDrawer(true)}
                >
                  Browse materials <Icon name="arrow" size={14} />
                </button>
              </div>
            </div>
          )}
          {preview && (
            <div
              className="desktop-snap-preview"
              style={(() => {
                const rect = snapRect(preview, size);
                return {
                  left: rect.x,
                  top: rect.y,
                  width: rect.width,
                  height: rect.height,
                };
              })()}
            >
              <span>{snapLabels[preview]}</span>
            </div>
          )}
          {windows.map((item, index) => {
            const material = materials.find(
              (candidate) => candidate.id === item.materialId,
            );
            if (!material) return null;
            const rect = item.snap
              ? snapRect(item.snap, size)
              : fitRect(item.rect, size);
            return (
              <section
                key={item.materialId}
                className={`desktop-window ${item.materialId === activeId ? "is-active" : ""}`}
                aria-label={`${material.title} window`}
                style={{
                  left: rect.x,
                  top: rect.y,
                  width: rect.width,
                  height: rect.height,
                  zIndex: index + 1,
                  display: item.minimized ? "none" : undefined,
                }}
                onPointerDownCapture={() => focus(item.materialId)}
                onFocusCapture={() => focus(item.materialId)}
              >
                <header
                  className="desktop-window-header"
                  tabIndex={0}
                  aria-label={`Move ${material.title}; arrow keys to move, Alt and arrows to resize`}
                  onKeyDown={(event) => keyboardMove(event, item)}
                  onDoubleClick={(event) => {
                    if (!(event.target as HTMLElement).closest("button"))
                      maximize(item);
                  }}
                  onPointerDown={(event) => start(event, item, "move")}
                  onPointerMove={move}
                  onPointerUp={(event) => end(event)}
                  onPointerCancel={(event) => end(event, true)}
                >
                  <div
                    className="window-traffic-lights"
                    role="group"
                    aria-label="Window controls"
                  >
                    <button
                      className="window-control close"
                      title="Close window; keep material in library"
                      aria-label={`Close ${material.title} window`}
                      onClick={() => {
                        setWindows((current) =>
                          current.filter(
                            (candidate) => candidate.materialId !== material.id,
                          ),
                        );
                        newNoteButton.current?.focus();
                      }}
                    >
                      <span>
                        <Icon name="close" size={8} />
                      </span>
                    </button>
                    <button
                      className="window-control minimize"
                      title="Minimize"
                      aria-label={`Minimize ${material.title}`}
                      onClick={() =>
                        update(item.materialId, { minimized: true })
                      }
                    >
                      <span>
                        <Icon name="minus" size={8} />
                      </span>
                    </button>
                    <button
                      className="window-control zoom"
                      title={item.snap === "full" ? "Restore size" : "Maximize"}
                      aria-label={`${item.snap === "full" ? "Restore" : "Maximize"} ${material.title}`}
                      onClick={() => maximize(item)}
                    >
                      <span>
                        <Icon
                          name={item.snap === "full" ? "restore" : "maximize"}
                          size={8}
                        />
                      </span>
                    </button>
                  </div>
                  <div className="desktop-window-title">
                    <span className={`desktop-window-icon ${material.kind}`}>
                      <Icon
                        name={
                          material.kind === "annotated_slides"
                            ? "notes"
                            : material.kind
                        }
                        size={12}
                      />
                    </span>
                    <strong title={material.title}>{material.title}</strong>
                    {material.is_ai_generated && (
                      <span className="desktop-ai">AI</span>
                    )}
                  </div>
                  <div className="desktop-window-tools">
                    {material.kind === "notes" && (
                      <StudyButton
                        assistant={studyAssistant}
                        title={material.title}
                        compact
                        onClick={() => onStudy(material)}
                      />
                    )}
                    <div className="window-layout-wrap">
                      <button
                        className="icon-button"
                        aria-label={`Snap ${material.title}`}
                        title="Snap window"
                        aria-expanded={arrange === material.id}
                        onClick={() =>
                          setArrange(
                            arrange === material.id ? null : material.id,
                          )
                        }
                      >
                        <Icon name="snap" size={13} />
                      </button>
                      {arrange === material.id && (
                        <div
                          className="window-layout-menu"
                          role="group"
                          aria-label="Window positions"
                        >
                          {snaps.map((snap) => (
                            <button
                              key={snap}
                              title={snapLabels[snap]}
                              aria-label={snapLabels[snap]}
                              disabled={size.width < 620 && snap !== "full"}
                              onClick={() => applySnap(item.materialId, snap)}
                            >
                              <span className={`snap-diagram ${snap}`}>
                                <i />
                              </span>
                              <span>{snapLabels[snap]}</span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </header>
                <div className="desktop-window-content">
                  {isExternalMaterial(material) ? (
                    <InstructorResource material={material} />
                  ) : /\.pdf$/i.test(material.original_filename) ? (
                    <WorkspacePDF
                      material={material}
                      focus={
                        pdfFocus?.materialId === material.id ? pdfFocus : null
                      }
                    />
                  ) : material.kind === "notes" &&
                    !material.is_ai_generated &&
                    !isInstructorMaterial(material) ? (
                    <MarkdownNote
                      material={material}
                      onSave={(content, title) =>
                        onSaveNote(material, content, title)
                      }
                    />
                  ) : (
                    <MaterialPanel
                      material={material}
                      embedded
                      onClose={() => {}}
                      onMove={() => {}}
                      onDrop={() => {}}
                      onSave={(content) =>
                        onSaveNote(material, content, material.title)
                      }
                      onSeek={(time, lectureId) => {
                        setSeek({ time, lectureId, tick: Date.now() });
                        const recording =
                          materials.find(
                            (candidate) =>
                              candidate.lecture_id === lectureId &&
                              candidate.kind === "video",
                          ) ||
                          materials.find(
                            (candidate) =>
                              candidate.lecture_id === lectureId &&
                              candidate.kind === "audio",
                          );
                        if (recording) open(recording.id);
                      }}
                      seek={seek}
                      pdfFocus={pdfFocus}
                      transcriptFocus={transcriptFocus}
                      onOpenSlide={openSlide}
                      onOpenTranscript={openTranscript}
                    />
                  )}
                </div>
                {["n", "e", "s", "w", "ne", "nw", "se", "sw"].map(
                  (direction) => (
                    <div
                      key={direction}
                      className={`window-resize ${direction}`}
                      aria-hidden="true"
                      onPointerDown={(event) => start(event, item, direction)}
                      onPointerMove={move}
                      onPointerUp={(event) => end(event)}
                      onPointerCancel={(event) => end(event, true)}
                    />
                  ),
                )}
              </section>
            );
          })}
        </div>
      </div>
      <footer className="desktop-dock">
        <span className="desktop-dock-label">
          <Icon name="workspace" size={15} />
          <span>
            {windows.length} {windows.length === 1 ? "window" : "windows"}
          </span>
        </span>
        <div className="desktop-dock-windows">
          {windows.map((item) => {
            const material = materials.find(
              (candidate) => candidate.id === item.materialId,
            );
            return material ? (
              <button
                key={item.materialId}
                className={`${item.minimized ? "minimized" : ""} ${item.materialId === activeId ? "active" : ""}`}
                aria-label={`Show ${material.title}`}
                aria-pressed={item.materialId === activeId}
                onClick={() => open(item.materialId)}
              >
                <Icon
                  name={material.kind === "notes" ? "notes" : "document"}
                  size={14}
                />
                <span>{material.title}</span>
                <i />
              </button>
            ) : null;
          })}
        </div>
        <span className="desktop-dock-hint">
          {interaction
            ? preview
              ? `Release to snap · ${snapLabels[preview]}`
              : "Shift skips snapping"
            : "Drag to move · Shift skips snapping"}
        </span>
      </footer>
      <div
        className="workspace-height-handle"
        role="separator"
        aria-label="Resize workspace vertically"
        aria-orientation="horizontal"
        aria-valuemin={MIN_WORKSPACE_HEIGHT}
        aria-valuemax={MAX_WORKSPACE_HEIGHT}
        aria-valuenow={workspaceHeight ?? measuredHeight}
        tabIndex={0}
        title="Drag to resize workspace · Arrow keys to adjust · Double-click to reset"
        onDoubleClick={() => setWorkspaceHeight(null)}
        onKeyDown={(event) => {
          if (event.key === "Home") {
            event.preventDefault();
            setWorkspaceHeight(null);
          }
          if (event.key === "ArrowUp" || event.key === "ArrowDown") {
            event.preventDefault();
            setWorkspaceHeight(
              fitWorkspaceHeight(
                (workspaceHeight ?? measuredHeight) +
                  (event.key === "ArrowDown" ? 80 : -80),
              ),
            );
          }
        }}
        onPointerDown={(event) => {
          if (event.button !== 0 || !workspace.current) return;
          event.preventDefault();
          event.currentTarget.setPointerCapture(event.pointerId);
          heightDrag.current = {
            y: event.pageY,
            height: workspace.current.getBoundingClientRect().height,
          };
          setResizingWorkspace(true);
        }}
        onPointerMove={(event) => {
          if (heightDrag.current)
            setWorkspaceHeight(
              fitWorkspaceHeight(
                heightDrag.current.height + event.pageY - heightDrag.current.y,
              ),
            );
        }}
        onPointerUp={(event) => {
          heightDrag.current = null;
          setResizingWorkspace(false);
          if (event.currentTarget.hasPointerCapture(event.pointerId))
            event.currentTarget.releasePointerCapture(event.pointerId);
        }}
        onPointerCancel={() => {
          heightDrag.current = null;
          setResizingWorkspace(false);
        }}
        onLostPointerCapture={() => {
          heightDrag.current = null;
          setResizingWorkspace(false);
        }}
      >
        <span aria-hidden="true" />
        <small>Drag to resize workspace</small>
        <span aria-hidden="true" />
      </div>
    </section>
  );
}
