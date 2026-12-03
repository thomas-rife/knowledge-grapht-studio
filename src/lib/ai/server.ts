import "server-only";
import type { User } from "@supabase/supabase-js";
import type { NextRequest } from "next/server";
import { ollamaConfig } from "@/lib/ollama";
import { readAIPreference, getTaskConnection, validModel, type AITask, type AIProvider } from "./shared";
export type AIConnection = {
  mode: "local" | "api";
  model: string;
  provider?: AIProvider;
  apiKey?: string;
  contextLimit: number;
  outputLimit?: number;
};
export type AIMessage = { role: string; content: string; images?: string[] };
export function loopback(host: string) {
  return ["localhost", "127.0.0.1", "[::1]", "::1"].includes(host);
}
export function resolveAI(
  request: NextRequest,
  user: User,
  requireKey = true,
  task: AITask = 'chat',
): AIConnection {
  const preference = getTaskConnection(readAIPreference(user.user_metadata?.desk_ai), task);
  if (!preference) throw new Error(`${task === 'notes' ? 'Note generation' : 'Chat'} AI is off. You can enable it in AI settings; Studio works without AI.`);
  if (
    requireKey &&
    (request.headers.get("x-desk-ai-mode") !== preference.mode ||
      request.headers.get("x-desk-ai-model") !== preference.model)
  )
    throw new Error("AI settings changed. Reopen AI settings before sending.");
  if (preference.mode === "local") {
    if (/-cloud$/.test(preference.model!))
      throw new Error(
        "Choose a downloaded local model, not an Ollama cloud model.",
      );
    if (!loopback(request.nextUrl.hostname))
      throw new Error(
        "Local AI requires Studio running on your computer. A hosted-site device bridge is not available yet.",
      );
    const { baseUrl } = ollamaConfig();
    if (!loopback(new URL(baseUrl).hostname))
      throw new Error("Local AI requires an Ollama address on this computer.");
    return {
      mode: "local",
      model: preference.model!,
      contextLimit: preference.model!.startsWith("qwen3.8") ? 32768 : 8192,
    };
  }
  if (
    requireKey &&
    request.headers.get("x-desk-ai-provider") !== preference.provider
  )
    throw new Error(
      "AI provider changed. Reopen AI settings before sending a key.",
    );
  const apiKey = request.headers.get("x-desk-ai-key") || "";
  if (requireKey && (!apiKey || apiKey.length > 1024 || /[\r\n]/.test(apiKey)))
    throw new Error(
      "Add your API key in AI settings. Keys are cleared when this tab reloads.",
    );
  return {
    mode: "api",
    provider: preference.provider!,
    model: preference.model!,
    apiKey,
    contextLimit: 32768,
  };
}
function providerRequest(
  connection: AIConnection,
  messages: AIMessage[],
  stream: boolean,
  format?: object,
): { url: string; headers: Record<string, string>; body: object } {
  const { model, apiKey } = connection;
  if (!validModel(model)) throw new Error("Choose a valid model.");
  if (connection.mode === "local")
    return {
      url: `${ollamaConfig().baseUrl}/api/chat`,
      headers: { "Content-Type": "application/json" },
      body: {
        model,
        messages,
        stream,
        think: false,
        ...(format ? { format } : {}),
        options: {
          temperature: 0.1,
          num_ctx: connection.contextLimit,
          num_predict: connection.outputLimit || 4096,
        },
      },
    };
  const system = messages
    .filter((message) => message.role === "system")
    .map((message) => message.content)
    .join("\n\n");
  const turns = messages.filter((message) => message.role !== "system");
  if (connection.provider === "gemini")
    return {
      url: `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:${stream ? "streamGenerateContent?alt=sse" : "generateContent"}`,
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey!,
      },
      body: {
        systemInstruction: { parts: [{ text: system }] },
        contents: turns.map((message) => ({
          role: message.role === "assistant" ? "model" : "user",
          parts: [
            { text: message.content },
            ...(message.images || []).map((data) => ({
              inlineData: { mimeType: "image/png", data },
            })),
          ],
        })),
        generationConfig: {
          maxOutputTokens: connection.outputLimit || 4096,
          ...(format ? { responseMimeType: "application/json" } : {}),
        },
      },
    };
  if (connection.provider === "anthropic")
    return {
      url: "https://api.anthropic.com/v1/messages",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": apiKey!,
        "anthropic-version": "2023-06-01",
      },
      body: {
        model,
        system,
        max_tokens: connection.outputLimit || 4096,
        stream,
        messages: turns.map((message) => ({
          role: message.role,
          content: [
            ...(message.images || []).map((data) => ({
              type: "image",
              source: { type: "base64", media_type: "image/png", data },
            })),
            { type: "text", text: message.content },
          ],
        })),
      },
    };
  return {
    url:
      connection.provider === "xai"
        ? "https://api.x.ai/v1/chat/completions"
        : "https://api.openai.com/v1/chat/completions",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: {
      model,
      stream,
      ...(connection.provider === "xai" ? {} : { store: false }),
      max_completion_tokens: connection.outputLimit || 4096,
      messages: messages.map((message) => ({
        role: message.role,
        content: message.images?.length
          ? [
              { type: "text", text: message.content },
              ...message.images.map((image) => ({
                type: "image_url",
                image_url: { url: `data:image/png;base64,${image}` },
              })),
            ]
          : message.content,
      })),
      ...(format ? { response_format: { type: "json_object" } } : {}),
    },
  };
}
async function call(
  connection: AIConnection,
  messages: AIMessage[],
  stream: boolean,
  signal: AbortSignal,
  format?: object,
) {
  const request = providerRequest(connection, messages, stream, format);
  let response: Response;
  try {
    response = await fetch(request.url, {
      method: "POST",
      headers: request.headers,
      body: JSON.stringify(request.body),
      signal,
      cache: "no-store",
    });
  } catch (error) {
    if (signal.aborted) throw error;
    throw new Error(
      "Cannot reach the AI provider. Check your connection and AI settings.",
    );
  }
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(
      `AI provider returned HTTP ${response.status}. Check model access, key, quota, and billing in AI settings.`,
    );
  }
  return response;
}
export async function completeAI(
  connection: AIConnection,
  messages: AIMessage[],
  format?: object,
  signal = AbortSignal.timeout(20 * 60 * 1000),
) {
  const response = await call(connection, messages, false, signal, format);
  const data = await response.json();
  const content =
    connection.mode === "local"
      ? data.message?.content
      : connection.provider === "gemini"
        ? data.candidates?.[0]?.content?.parts
            ?.filter((part: { thought?: boolean }) => !part.thought)
            .map((part: { text?: string }) => part.text || "")
            .join("")
        : connection.provider === "anthropic"
          ? data.content
              ?.filter((part: { type: string }) => part.type === "text")
              .map((part: { text: string }) => part.text)
              .join("")
          : data.choices?.[0]?.message?.content;
  if (typeof content !== "string" || !content.trim())
    throw new Error(
      "The model returned no text. Check model compatibility or try again.",
    );
  return content;
}
export async function* streamAI(
  connection: AIConnection,
  messages: AIMessage[],
  signal: AbortSignal,
) {
  const response = await call(
    connection,
    messages,
    true,
    AbortSignal.any([signal, AbortSignal.timeout(20 * 60 * 1000)]),
  );
  if (!response.body)
    throw new Error("The AI provider returned no response stream.");
  const reader = response.body.getReader(),
    decoder = new TextDecoder();
  let pending = "",
    completed = false;
  try {
    while (true) {
      const { done, value } = await reader.read();
      pending += decoder.decode(value, { stream: !done });
      const lines = pending.split("\n");
      pending = lines.pop() || "";
      if (done && pending.trim()) {
        lines.push(pending);
        pending = "";
      }
      for (const raw of lines) {
        const line = raw.trim();
        if (!line || (connection.mode !== "local" && !line.startsWith("data:")))
          continue;
        const payload =
          connection.mode === "local" ? line : line.slice(5).trim();
        if (payload === "[DONE]") {
          completed = true;
          continue;
        }
        const data = JSON.parse(payload);
        if (data.error || data.type === "error")
          throw new Error(
            "The AI provider interrupted the response. Check quota and model access.",
          );
        const reason =
          data.done_reason ||
          data.delta?.stop_reason ||
          data.choices?.[0]?.finish_reason ||
          data.candidates?.[0]?.finishReason;
        if (
          [
            "length",
            "max_tokens",
            "MAX_TOKENS",
            "content_filter",
            "SAFETY",
          ].includes(reason)
        )
          throw new Error(
            "The reply was limited by the provider. Partial text was saved.",
          );
        if (
          data.done ||
          data.type === "message_stop" ||
          data.choices?.[0]?.finish_reason ||
          data.candidates?.[0]?.finishReason
        )
          completed = true;
        const text =
          connection.mode === "local"
            ? data.message?.content
            : connection.provider === "gemini"
              ? data.candidates?.[0]?.content?.parts
                  ?.filter((part: { thought?: boolean }) => !part.thought)
                  .map((part: { text?: string }) => part.text || "")
                  .join("")
              : connection.provider === "anthropic"
                ? data.delta?.text
                : data.choices?.[0]?.delta?.content;
        if (typeof text === "string" && text) yield text;
      }
      if (done) break;
    }
    if (!completed)
      throw new Error("The model stream ended early. Partial text was saved.");
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}
export async function availableModels(provider: AIProvider, key: string) {
  if (
    !["gemini", "openai", "xai", "anthropic"].includes(provider) ||
    typeof key !== "string" ||
    !key ||
    key.length > 1024 ||
    /[\r\n]/.test(key)
  )
    throw new Error("Choose a provider and enter an API key.");
  const url =
    provider === "gemini"
      ? "https://generativelanguage.googleapis.com/v1beta/models"
      : provider === "anthropic"
        ? "https://api.anthropic.com/v1/models"
        : provider === "xai"
          ? "https://api.x.ai/v1/models"
          : "https://api.openai.com/v1/models";
  const headers: Record<string, string> =
    provider === "gemini"
      ? { "x-goog-api-key": key }
      : provider === "anthropic"
        ? { "x-api-key": key, "anthropic-version": "2023-06-01" }
        : { Authorization: `Bearer ${key}` };
  let response: Response;
  try {
    response = await fetch(url, {
      headers,
      signal: AbortSignal.timeout(15000),
      cache: "no-store",
    });
  } catch {
    throw new Error(
      "Cannot reach this provider. Check your connection and try again.",
    );
  }
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(
      `Key check returned HTTP ${response.status}. Check your key and provider account.`,
    );
  }
  const data = await response.json();
  const models = (
    provider === "gemini"
      ? (data.models || [])
          .filter((model: { supportedGenerationMethods?: string[] }) =>
            model.supportedGenerationMethods?.includes("generateContent"),
          )
          .map((model: { name: string }) => model.name.replace(/^models\//, ""))
      : (data.data || []).map((model: { id: string }) => model.id)
  )
    .filter(
      (id: string) =>
        validModel(id) &&
        (provider !== "xai" ||
          (/^grok-/i.test(id) &&
            !/image|imagine|video|voice|audio|tts|transcrib/.test(id))) &&
        (provider !== "openai" ||
          (/^gpt-/i.test(id) &&
            !/audio|realtime|transcrib|image|tts|instruct|search/.test(id))),
    )
    .sort();
  if (!models.length)
    throw new Error("No compatible chat models were returned for this key.");
  return models.slice(0, 100).map((id: string) => ({ id }));
}
