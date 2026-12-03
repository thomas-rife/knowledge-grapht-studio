import type { Material } from "@/lib/types";
export function enrollmentCode(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 40) return null;
  const code = value.replace(/[\s-]/g, "").toUpperCase();
  return /^[A-Z0-9]{6}$/.test(code) ? code : null;
}
export function isInstructorMaterial(material: Material): boolean {
  return material.source?.type === "instructor";
}
export function materialBucket(
  material: Material,
): "lesson-materials" | "course-materials" {
  return isInstructorMaterial(material)
    ? "lesson-materials"
    : "course-materials";
}
export function isExternalMaterial(material: Material): boolean {
  return material.source?.source_type === "link";
}
