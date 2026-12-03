import { ollamaConfig } from "@/lib/ollama";

export async function GET() {
  const { baseUrl, model } = ollamaConfig();
  try {
    const response = await fetch(`${baseUrl}/api/tags`, { signal: AbortSignal.timeout(5000), cache: "no-store" });
    const data = await response.json();
    return Response.json({ online: response.ok, model, installed: data.models?.some((m: { name: string }) => m.name === model) || false });
  } catch { return Response.json({ online: false, model, installed: false }); }
}
