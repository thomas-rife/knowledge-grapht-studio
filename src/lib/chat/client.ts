export { aiHeaders as chatHeaders } from '@/lib/ai/client';
import { aiHeaders } from '@/lib/ai/client';
export async function chatJSON(queryOrBody: string | object) {
  const response = await fetch(typeof queryOrBody === 'string' ? `/api/chat?${queryOrBody}` : '/api/chat', { method: typeof queryOrBody === 'string' ? 'GET' : 'POST', headers: await aiHeaders(), cache: 'no-store', ...(typeof queryOrBody === 'object' ? { body: JSON.stringify(queryOrBody) } : {}) });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Chat request failed.');
  return data;
}
