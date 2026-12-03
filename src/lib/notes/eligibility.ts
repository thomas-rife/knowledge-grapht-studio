import type { Material } from "@/lib/types";
import { isExternalMaterial } from "@/lib/courses/shared";
export function isTranscriptSource(material: Material) {
  return (
    !isExternalMaterial(material) &&
    material.kind === "transcript" &&
    /\.(vtt|srt|txt|md|json)$/i.test(material.original_filename)
  );
}
export function isSlideSource(material: Material) {
  return (
    !isExternalMaterial(material) &&
    /\.pdf$/i.test(material.original_filename) &&
    ["slides", "annotated_slides", "notes"].includes(material.kind) &&
    !material.is_ai_generated
  );
}
export function noteInputs(materials: Material[]) {
  return {
    transcripts: materials.filter(isTranscriptSource),
    slides: materials.filter(isSlideSource),
  };
}
