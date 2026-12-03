"use client";
import { useEffect, useRef, useState } from "react";
import { getFileUrl } from "@/lib/library";
import type { Material, PdfFocus, Segment, TranscriptFocus } from "@/lib/types";
import { slideReferences } from "@/lib/notes/slide-references";
import { Icon } from "@/components/ui/icon";
import { GeneratedNoteContent } from "@/components/materials/content/generated-note-content";
import { TranscriptContent } from "@/components/materials/content/transcript-content";
import { MarkdownNote } from "@/components/notes/markdown-note";
import { StudyButton, type StudyAssistant } from "@/components/study/study-button";
import { isExternalMaterial, isInstructorMaterial } from "@/lib/courses/shared";
import { InstructorResource } from "@/components/materials/instructor-resource";
import { MarkdownPreview } from "@/components/materials/content/markdown-preview";

export function timestamp(seconds: number) {
  return `${Math.floor(seconds / 60)
    .toString()
    .padStart(2, "0")}:${Math.floor(seconds % 60)
    .toString()
    .padStart(2, "0")}`;
}
export function MaterialPanel({
  material,
  onClose,
  onSave,
  onSeek,
  seek,
  onMove,
  onDrop,
  onOpenTranscript,
  transcriptFocus,
  pdfFocus,
  onOpenSlide,
  embedded = false,
  readOnly = false,
  studyAssistant = "claude",
  onStudy,
}: {
  embedded?: boolean;
  readOnly?: boolean;
  studyAssistant?: StudyAssistant;
  onStudy?: () => void;
  material: Material;
  onClose: () => void;
  onSave: (text: string, title?: string) => Promise<void>;
  onSeek: (time: number, lectureId: string) => void;
  transcriptFocus?: TranscriptFocus | null;
  onOpenTranscript: (
    id: string,
    start: number,
    end: number,
    segments?: Segment[],
  ) => void;
  pdfFocus?: PdfFocus | null;
  onOpenSlide: (id: string, page: number) => void;
  seek: { time: number; lectureId: string; tick: number } | null;
  onMove: () => void;
  onDrop: (id: string) => void;
}) {
  const [url, setUrl] = useState<string>();
  const [missing, setMissing] = useState(false);
  const [instructorText, setInstructorText] = useState<string | null>(null);
  const video = useRef<HTMLVideoElement>(null);
  const audio = useRef<HTMLAudioElement>(null);
  useEffect(() => {
    let active = true;
    setMissing(false);
    setUrl(undefined);
    setInstructorText(null);
    const controller = new AbortController();
    if (isExternalMaterial(material)) return;
    const needsFile =
      isInstructorMaterial(material) ||
      /\.pdf$/i.test(material.original_filename) ||
      material.kind === "video" ||
      material.kind === "audio" ||
      (!material.content && material.kind !== "notes");
    if (!needsFile) {
      const localUrl = URL.createObjectURL(
        new Blob([material.content], {
          type: material.kind === "notes" ? "text/markdown" : "text/plain",
        }),
      );
      setUrl(localUrl);
      return () => {
        URL.revokeObjectURL(localUrl);
      };
    }
    getFileUrl(material)
      .then(async (signedUrl) => {
        if (!active) return;
        setUrl(signedUrl);
        if (
          isInstructorMaterial(material) &&
          /\.(md|txt|vtt|srt|json)$/i.test(material.original_filename)
        ) {
          const response = await fetch(signedUrl, {
            signal: controller.signal,
          });
          if (!response.ok)
            throw new Error("Could not read instructor material.");
          const text = await response.text();
          if (active) setInstructorText(text);
        }
      })
      .catch(() => {
        if (active) setMissing(true);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [
    material.id,
    material.storage_key,
    material.content,
    material.original_filename,
    material.kind,
  ]);
  useEffect(() => {
    if (seek?.lectureId === material.lecture_id) {
      const media = video.current || audio.current;
      if (media) media.currentTime = seek.time;
    }
  }, [seek, material.lecture_id, url]);
  const pdf = material.original_filename?.toLowerCase().endsWith(".pdf");
  const focusedPage = pdfFocus?.materialId === material.id ? pdfFocus : null;
  const viewerUrl =
    pdf && url && focusedPage
      ? `${url.split("#")[0]}#page=${focusedPage.page}`
      : url;
  const pages = slideReferences(material.generation_metadata?.pages);
  return (
    <section
      className="material-panel"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        onDrop(e.dataTransfer.getData("text/lecturn-material"));
      }}
    >
      <header
        className="panel-header"
        hidden={embedded}
        draggable
        onDragStart={(e) =>
          e.dataTransfer.setData("text/lecturn-material", material.id)
        }
      >
        <span className={`file-icon ${material.kind}`}>
          <Icon
            name={
              material.kind === "annotated_slides" ? "notes" : material.kind
            }
            size={16}
          />
        </span>
        <strong>{material.title}</strong>
        {material.is_ai_generated && (
          <span className="ai-badge" title={material.generated_by || undefined}>
            AI generated
          </span>
        )}
        <div className="panel-actions">
          {material.kind === "notes" && onStudy && (
            <StudyButton
              assistant={studyAssistant}
              title={material.title}
              compact
              onClick={onStudy}
            />
          )}
          <button
            className="icon-button"
            title="Move tile to first position"
            aria-label={`Move ${material.title} to first position`}
            onClick={onMove}
          >
            <Icon name="back" size={15} />
          </button>
          {viewerUrl && (
            <a
              href={viewerUrl}
              target="_blank"
              rel="noreferrer"
              className="icon-button"
              aria-label={`Open ${material.title} in new tab`}
            >
              <Icon name="focus" size={15} />
            </a>
          )}
          <button
            className="icon-button"
            aria-label={`Close ${material.title}`}
            onClick={onClose}
          >
            <Icon name="close" size={16} />
          </button>
        </div>
      </header>
      <div className="panel-content">
        {isExternalMaterial(material) ? (
          <InstructorResource material={material} />
        ) : missing ? (
          <div className="viewer-empty">
            <Icon name="document" size={34} />
            <h3>Unable to open file</h3>
            <p>Check your connection and sign-in, then reopen this material.</p>
          </div>
        ) : pdf ? (
          viewerUrl ? (
            <iframe
              key={focusedPage?.nonce || 0}
              className="pdf-viewer"
              src={viewerUrl}
              title={material.title}
            />
          ) : (
            <p className="muted">Opening PDF…</p>
          )
        ) : material.kind === "video" ? (
          url ? (
            <video
              ref={video}
              src={url}
              controls
              className="video-viewer"
              onLoadedMetadata={() => {
                if (seek?.lectureId === material.lecture_id) {
                  const media = video.current || audio.current;
                  if (media) media.currentTime = seek.time;
                }
              }}
            />
          ) : (
            <div className="viewer-empty">
              <span className="play-circle">
                <Icon name="video" size={32} />
              </span>
              <h3>No recording attached</h3>
            </div>
          )
        ) : material.kind === "audio" ? (
          url ? (
            <div className="audio-viewer">
              <Icon name="audio" size={48} />
              <audio
                ref={audio}
                src={url}
                controls
                onLoadedMetadata={() => {
                  if (seek?.lectureId === material.lecture_id && audio.current)
                    audio.current.currentTime = seek.time;
                }}
              />
            </div>
          ) : (
            <div className="viewer-empty">No audio attached.</div>
          )
        ) : material.kind === "transcript" ? (
          <TranscriptContent
            material={
              instructorText === null
                ? material
                : { ...material, content: instructorText }
            }
            focus={transcriptFocus}
            onSeek={(time) => {
              if (material.lecture_id) onSeek(time, material.lecture_id);
            }}
          />
        ) : material.is_ai_generated ? (
          <GeneratedNoteContent
            content={material.content}
            pages={pages}
            onSlide={(id, page) => {
              if (
                pages.some(
                  (source) => source.material_id === id && source.page === page,
                )
              )
                onOpenSlide(id, page);
            }}
            onSeek={(time) => {
              if (material.lecture_id) onSeek(time, material.lecture_id);
            }}
            onLine={(start, end) => {
              const metadata = material.generation_metadata;
              const id = metadata?.transcript_material_id;
              const snapshot = metadata?.transcript_segments;
              if (typeof id === "string")
                onOpenTranscript(
                  id,
                  start,
                  end,
                  Array.isArray(snapshot)
                    ? snapshot.filter(
                        (segment): segment is Segment =>
                          !!segment &&
                          typeof segment.text === "string" &&
                          typeof segment.line_start === "number",
                      )
                    : undefined,
                );
            }}
          />
        ) : isInstructorMaterial(material) ? (
          <div className="instructor-text">
            <span className="instructor-badge">
              Instructor material · Read only
            </span>
            {instructorText !== null ? (
              <div className="markdown-preview">
                <MarkdownPreview content={instructorText} />
              </div>
            ) : /\.(md|txt|vtt|srt|json)$/i.test(material.original_filename) ? (
              <p>Loading material…</p>
            ) : (
              <p>
                {url && (
                  <a href={url} target="_blank" rel="noreferrer">
                    Open original file <Icon name="external" size={13} />
                  </a>
                )}
              </p>
            )}
          </div>
        ) : material.kind === "notes" ? (
          readOnly ? (
            <div className="markdown-preview">
              <MarkdownPreview content={material.content} />
            </div>
          ) : (
            <MarkdownNote material={material} onSave={onSave} />
          )
        ) : (
          <div className="plain-content">
            {material.content || "This file is ready to open."}
            {url && !material.content && (
              <p>
                <a href={url} download={material.original_filename}>
                  Download file
                </a>
              </p>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
