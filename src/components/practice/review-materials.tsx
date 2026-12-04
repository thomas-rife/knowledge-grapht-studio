"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { MaterialPreview } from "@/components/materials/material-dialogs";
import { Icon } from "@/components/ui/icon";
import { courseRequest } from "@/lib/courses/client";
import type { Material, ReviewMaterial } from "@/lib/types";

export function ReviewMaterials({ courseId, topicId, reviewId, emptyMessage }: {
  courseId: string;
  emptyMessage: string;
} & ({ topicId: string; reviewId?: never } | { reviewId: string; topicId?: never })) {
  const [result, setResult] = useState<{ materials: ReviewMaterial[] } | { error: string } | null>(null);
  const [preview, setPreview] = useState<Material | null>(null);
  useEffect(() => {
    let active = true;
    const params = new URLSearchParams({ courseId });
    if (topicId) params.set("topicId", topicId);
    if (reviewId) params.set("reviewId", reviewId);
    courseRequest(`/api/practice/review-materials?${params}`)
      .then((data: { materials: ReviewMaterial[] }) => { if (active) setResult(data); })
      .catch((error: Error) => { if (active) setResult({ error: error.message }); });
    return () => { active = false; };
  }, [courseId, topicId, reviewId]);

  if (!result) return <p className="practice-panel-message" role="status">Loading review materials…</p>;
  if ("error" in result) return <p className="practice-panel-message" role="alert">{result.error}</p>;
  if (!result.materials.length) return <p className="practice-panel-message">{emptyMessage}</p>;
  return (
    <>
      <ul className="exam-review-questions">
        {result.materials.map(({ material, reviewName }) => (
          <li key={material.id}>
            <button type="button" className="exam-review-question" onClick={() => setPreview(material)}>
              <span className="exam-review-question-copy">
                <strong>{material.title}</strong>
                <span className="practice-panel-note">{reviewName}</span>
              </span>
              <span className="exam-review-question-action"><Icon name="preview" size={16} /> Preview</span>
            </button>
          </li>
        ))}
      </ul>
      {preview && createPortal(
        <MaterialPreview material={preview} materials={result.materials.map(({ material }) => material)} onClose={() => setPreview(null)} />,
        document.body,
      )}
    </>
  );
}
