"use client";

import type { Material } from "@/lib/types";
import { isInstructorMaterial } from "@/lib/courses/shared";
import { MaterialRow } from "./material-row";

export type MaterialActions = {
  onOpenMaterial: (material: Material) => void;
  onPreviewMaterial: (material: Material) => void;
  onRemoveMaterial: (material: Material) => void;
};

export function MaterialList({ materials, ownerId, onOpenMaterial, onPreviewMaterial, onRemoveMaterial }: MaterialActions & {
  materials: Material[];
  ownerId: string;
}) {
  return materials.map((material) => (
    <MaterialRow
      key={material.id}
      material={material}
      onOpen={() => onOpenMaterial(material)}
      onPreview={() => onPreviewMaterial(material)}
      onRemove={!isInstructorMaterial(material) && material.owner_id === ownerId
        ? () => onRemoveMaterial(material)
        : undefined}
    />
  ));
}
