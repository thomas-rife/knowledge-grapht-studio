import { aiHeaders } from '@/lib/ai/client';
export async function noteRequest(path: string, body?: object) {
  const response = await fetch(path, { method: body ? 'POST' : 'GET', cache: 'no-store', headers: await aiHeaders(!!body, 'notes'), ...(body ? { body: JSON.stringify(body) } : {}) });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'Notes request failed.');
  return result;
}
