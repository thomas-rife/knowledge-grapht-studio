import { NextRequest } from 'next/server';
import { detectLocalHardware } from '@/lib/ai/hardware';
import { authenticatedClient } from '@/lib/notes/server-auth';
import { ollamaConfig } from '@/lib/ollama';
import { availableModels, completeAI, loopback } from '@/lib/ai/server';
import { validModel, type AIProvider } from '@/lib/ai/shared';
export const runtime = 'nodejs';
function failure(error: unknown) {
  const message = error instanceof Error ? error.message : 'Connection check failed.';
  return Response.json({ error: message }, { status: /Sign in|session expired/.test(message) ? 401 : 400, headers: { 'Cache-Control': 'no-store' } });
}
export async function GET(request: NextRequest) {
  try {
    await authenticatedClient(request, 'set up AI');
    const { baseUrl, model } = ollamaConfig();
    const localApp = loopback(request.nextUrl.hostname) && loopback(new URL(baseUrl).hostname);
    const [hardware, runtimeStatus] = await Promise.all([
      localApp ? detectLocalHardware() : Promise.resolve(null),
      (async () => {
        if (!localApp) return { online: false, models: [] };
        try {
          const response = await fetch(`${baseUrl}/api/tags`, { signal: AbortSignal.timeout(4000), cache: 'no-store' });
          const data = await response.json();
          const models = (data.models || []).filter((item: { name: string; remote_host?: string }) => validModel(item.name) && !item.remote_host && !/-cloud$/.test(item.name)).map((item: { name: string; size: number }) => ({ id: item.name, size: item.size }));
          return { online: response.ok, models };
        } catch { return { online: false, models: [] }; }
      })(),
    ]);
    const { online, models } = runtimeStatus;
    return Response.json({ localApp, hardware, online, models, defaultModel: model }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) { return failure(error); }
}
export async function POST(request: NextRequest) {
  try {
    await authenticatedClient(request, 'set up AI');
    const body = await request.json();
    if (body.action === 'test_local') {
      const { baseUrl } = ollamaConfig();
      if (!loopback(request.nextUrl.hostname) || !loopback(new URL(baseUrl).hostname) || !validModel(body.model) || /-cloud$/.test(body.model)) throw new Error('Choose a downloaded local model on this computer.');
      const response = await fetch(`${baseUrl}/api/tags`, { signal: AbortSignal.timeout(4000), cache: 'no-store' });
      const data = await response.json();
      if (!response.ok || !data.models?.some((item: { name: string; remote_host?: string }) => item.name === body.model && !item.remote_host)) throw new Error('This model is not installed locally. Refresh the model list.');
      await completeAI({ mode: 'local', model: body.model, contextLimit: body.model.startsWith('qwen3.8') ? 32768 : 8192, outputLimit: 32 }, [{ role: 'user', content: 'Reply with the word OK.' }], undefined, AbortSignal.any([request.signal, AbortSignal.timeout(60000)]));
      return Response.json({ ready: true }, { headers: { 'Cache-Control': 'no-store' } });
    }
    if (body.action !== 'check_key') throw new Error('Choose a connection check.');
    return Response.json({ models: await availableModels(body.provider as AIProvider, body.apiKey) }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) { return failure(error); }
}
