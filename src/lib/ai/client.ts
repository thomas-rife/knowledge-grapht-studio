import { supabase } from "@/lib/supabase";
import {
  readAIPreference,
  getTaskConnection,
  type AITask,
  type AIProvider,
} from "./shared";
// Keys live only in this tab's module memory, scoped to the signed-in account.
let credential: { ownerId: string; provider: AIProvider; key: string } | null =
  null;
export function keepAIKey(ownerId: string, provider: AIProvider, key: string) {
  credential = { ownerId, provider, key };
}
export function forgetAIKey() {
  credential = null;
}
export function hasAIKey(ownerId: string, provider: AIProvider) {
  return credential?.ownerId === ownerId && credential.provider === provider;
}
export async function aiHeaders(
  includeKey = false,
  task: AITask = "chat",
): Promise<Record<string, string>> {
  const { data, error } = await supabase!.auth.getSession();
  if (error || !data.session) throw new Error("Sign in to use AI.");
  if (credential && credential.ownerId !== data.session.user.id) forgetAIKey();
  const headers: Record<string, string> = {
    Authorization: `Bearer ${data.session.access_token}`,
    "Content-Type": "application/json",
  };
  if (includeKey) {
    const preference = getTaskConnection(
      readAIPreference(data.session.user.user_metadata?.desk_ai),
      task,
    );
    headers["X-Desk-AI-Mode"] = preference?.mode || "off";
    if (preference?.model) headers["X-Desk-AI-Model"] = preference.model;
    if (preference?.mode === "api") {
      if (!credential || credential.provider !== preference.provider)
        throw new Error("Add your API key in AI settings.");
      headers["X-Desk-AI-Key"] = credential.key;
      headers["X-Desk-AI-Provider"] = credential.provider;
    }
  }
  return headers;
}
export async function setupRequest(body?: object, signal?: AbortSignal) {
  const response = await fetch("/api/ai/setup", {
    method: body ? "POST" : "GET",
    signal,
    headers: await aiHeaders(),
    cache: "no-store",
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Connection check failed.");
  return data;
}
