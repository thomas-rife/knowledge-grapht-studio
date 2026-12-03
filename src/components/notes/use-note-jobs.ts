'use client';
import { useEffect, useRef, useState } from 'react';
import type { Material, NoteGenerationJob } from '@/lib/types';
import { noteRequest } from '@/lib/notes/client';
export function useNoteJobs(courseId: string | undefined, userId: string | undefined, onMaterials: (materials: Material[]) => void) {
  const [jobs, setJobs] = useState<NoteGenerationJob[]>([]);
  const [error, setError] = useState('');
  const callback = useRef(onMaterials); callback.current = onMaterials;
  const hasActive = jobs.some((job) => ['queued', 'running'].includes(job.status));
  useEffect(() => { setJobs([]); setError(''); }, [courseId, userId]);
  useEffect(() => {
    if (!courseId || !userId) return;
    let alive = true; let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        const result = await noteRequest(`/api/notes?courseId=${courseId}`);
        if (!alive) return;
        setJobs(result.jobs); setError(''); callback.current(result.materials);
        if (result.jobs.some((job: NoteGenerationJob) => ['queued', 'running'].includes(job.status))) timer = setTimeout(poll, 2500);
      } catch (failure) {
        if (alive) { setError((failure as Error).message); if (hasActive) timer = setTimeout(poll, 5000); }
      }
    }
    void poll();
    return () => { alive = false; clearTimeout(timer); };
  }, [courseId, userId, hasActive]);
  async function start(lectureId: string, transcriptId: string, slideIds: string[]) {
    const result = await noteRequest('/api/notes', { lectureId, transcriptId, slideIds });
    setJobs((previous) => [result.job, ...previous]); setError('');
  }
  return { jobs, error, start, busy: hasActive };
}
