"use client";
import { useEffect, useRef, useState } from "react";
import type {
  ChatThread,
  ChatUsage,
  Course,
  Lecture,
  Material,
  SavedChatMessage,
} from "@/lib/types";
import { chatHeaders, chatJSON } from "@/lib/chat/client";
import { defaultChatSources, isChatSource } from "@/lib/chat/shared";
import { Icon } from "@/components/ui/icon";
import { AIPrivacy } from "@/components/ai/ai-privacy";
import { setupRequest } from "@/lib/ai/client";
import type { TaskAIConnection } from "@/lib/ai/shared";

type Props = {
  preference: TaskAIConnection;
  course: Course;
  lecture?: Lecture;
  materials: Material[];
  onClose: () => void;
  onOpenMaterial: (id: string) => void;
};
function mergeMessages(
  previous: SavedChatMessage[],
  incoming: SavedChatMessage[],
) {
  const merged = new Map(previous.map((message) => [message.id, message]));
  incoming.forEach((message) => merged.set(message.id, message));
  return [...merged.values()].sort((a, b) => a.position - b.position);
}
export function ChatSidebar({
  preference,
  course,
  lecture,
  materials,
  onClose,
  onOpenMaterial,
}: Props) {
  const [threads, setThreads] = useState<ChatThread[]>([]);
  const [threadId, setThreadId] = useState<string | null>(null);
  const [messages, setMessages] = useState<SavedChatMessage[]>([]);
  const [sourceIds, setSourceIds] = useState<string[]>(() =>
    defaultChatSources(materials),
  );
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(true);
  const [streaming, setStreaming] = useState(false);
  const [error, setError] = useState("");
  const [hasMore, setHasMore] = useState(false);
  const [connection, setConnection] = useState<{
    online: boolean;
    installed: boolean;
    model: string;
  } | null>(null);
  const [usage, setUsage] = useState<ChatUsage | null>(null);
  const [measuring, setMeasuring] = useState(false);
  const [usageError, setUsageError] = useState("");
  const [olderMessages, setOlderMessages] = useState(false);
  const [position, setPosition] = useState<{ x: number; y: number } | null>(
    null,
  );
  const controller = useRef<AbortController | null>(null);
  const epoch = useRef(0);
  const bottom = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLElement>(null);
  const drag = useRef<{
    x: number;
    y: number;
    left: number;
    top: number;
  } | null>(null);
  const sources = materials.filter(isChatSource);
  const pending = messages.find((message) =>
    ["pending", "streaming"].includes(message.status),
  );
  const busy = streaming || !!pending;
  const scopeQuery = `courseId=${course.id}${lecture ? `&lectureId=${lecture.id}` : ""}`;
  async function refreshThreads() {
    const result = await chatJSON(scopeQuery);
    setThreads(result.threads);
  }
  async function chooseThread(id: string) {
    const version = ++epoch.current;
    controller.current?.abort();
    setStreaming(false);
    setLoading(true);
    setError("");
    try {
      const result = await chatJSON(`threadId=${id}`);
      if (epoch.current !== version) return;
      setThreadId(id);
      setMessages(result.messages);
      setHasMore(result.hasMore);
      setSourceIds(
        result.thread.source_material_ids.filter((sourceId: string) =>
          sources.some((source) => source.id === sourceId),
        ),
      );
    } catch (failure) {
      if (epoch.current === version) setError((failure as Error).message);
    } finally {
      if (epoch.current === version) setLoading(false);
    }
  }
  useEffect(() => {
    let alive = true;
    chatJSON(scopeQuery)
      .then(async (result) => {
        if (!alive) return;
        setThreads(result.threads);
        if (result.threads.length) await chooseThread(result.threads[0].id);
        else setLoading(false);
      })
      .catch((failure) => {
        if (alive) {
          setError(failure.message);
          setLoading(false);
        }
      });
    if (preference.mode === "local")
      setupRequest()
        .then((data) => {
          if (alive)
            setConnection({
              online: data.online,
              installed: data.models.some(
                (item: { id: string }) => item.id === preference.model,
              ),
              model: preference.model!,
            });
        })
        .catch(() => {});
    else
      setConnection({
        online: true,
        installed: true,
        model: preference.model!,
      });
    return () => {
      alive = false;
      epoch.current++;
      controller.current?.abort();
    };
  }, [scopeQuery]);
  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [messages]);
  useEffect(() => {
    if (loading || streaming || !!pending || sourceIds.length > 20) return;
    const abort = new AbortController();
    setMeasuring(true);
    setUsageError("");
    const timer = setTimeout(async () => {
      try {
        const response = await fetch("/api/chat", {
          method: "POST",
          headers: await chatHeaders(),
          signal: abort.signal,
          cache: "no-store",
          body: JSON.stringify({
            action: "preview",
            threadId,
            courseId: course.id,
            lectureId: lecture?.id || null,
            materialIds: sourceIds,
            content: input,
          }),
        });
        const data = await response.json();
        if (!response.ok)
          throw new Error(data.error || "Could not measure context.");
        if (!abort.signal.aborted) {
          setUsage(data.usage);
          setOlderMessages(!!data.olderMessages);
        }
      } catch (failure) {
        if (!abort.signal.aborted) {
          setUsage(null);
          setUsageError((failure as Error).message);
        }
      } finally {
        if (!abort.signal.aborted) setMeasuring(false);
      }
    }, 450);
    return () => {
      abort.abort();
      clearTimeout(timer);
    };
  }, [
    threadId,
    sourceIds,
    input,
    loading,
    streaming,
    pending?.id,
    course.id,
    lecture?.id,
  ]);
  useEffect(() => {
    if (streaming || !pending || !threadId) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;
    const version = epoch.current;
    async function poll() {
      try {
        const result = await chatJSON(`threadId=${threadId}`);
        if (!alive || epoch.current !== version) return;
        setMessages((previous) => mergeMessages(previous, result.messages));
        if (
          result.messages.some((message: SavedChatMessage) =>
            ["pending", "streaming"].includes(message.status),
          )
        )
          timer = setTimeout(poll, 1200);
        else {
          setError("");
          void refreshThreads();
        }
      } catch (failure) {
        if (alive) {
          setError((failure as Error).message);
          timer = setTimeout(poll, 3000);
        }
      }
    }
    void poll();
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [streaming, pending?.id, threadId]);
  function newChat() {
    epoch.current++;
    controller.current?.abort();
    setStreaming(false);
    setThreadId(null);
    setMessages([]);
    setError("");
    setHasMore(false);
    setInput("");
    setLoading(false);
    setSourceIds(defaultChatSources(materials));
  }
  async function send(event: React.FormEvent) {
    event.preventDefault();
    if (
      !input.trim() ||
      busy ||
      loading ||
      measuring ||
      !usage?.fits ||
      sourceIds.length > 20
    )
      return;
    const version = epoch.current;
    const text = input.trim();
    const original = messages;
    const requestId = crypto.randomUUID();
    let id = threadId;
    let saved = false;
    setError("");
    setInput("");
    setMeasuring(false);
    setStreaming(true);
    controller.current = new AbortController();
    try {
      if (!id) {
        const result = await chatJSON({
          action: "create_thread",
          courseId: course.id,
          lectureId: lecture?.id || null,
        });
        if (epoch.current !== version) return;
        id = result.thread.id;
        setThreadId(id);
        setThreads((previous) => [result.thread, ...previous]);
      }
      const optimistic: SavedChatMessage = {
        id: requestId,
        owner_id: "",
        thread_id: id!,
        position: (messages.at(-1)?.position || 0) + 1,
        role: "user",
        content: text,
        status: "complete",
      };
      setMessages([...original, optimistic]);
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: await chatHeaders(true),
        signal: controller.current.signal,
        body: JSON.stringify({
          action: "send",
          threadId: id,
          requestId,
          content: text,
          materialIds: sourceIds,
        }),
      });
      if (!response.ok) {
        const failure = await response.json();
        if (failure.usage) setUsage(failure.usage);
        throw new Error(failure.error || "Chat request failed.");
      }
      const responseModel =
        response.headers.get("X-AI-Model") || connection?.model || "AI model";
      const reader = response.body!.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let assistantId = "";
      function apply(message: {
        type: string;
        thread?: ChatThread;
        user?: SavedChatMessage;
        assistant?: SavedChatMessage;
        message?: SavedChatMessage;
        text?: string;
        sources?: NonNullable<SavedChatMessage["context"]>["sources"];
        usage?: ChatUsage;
        error?: string;
      }) {
        if (epoch.current !== version) return;
        if (
          message.type === "turn" &&
          message.assistant &&
          message.user &&
          message.thread
        ) {
          saved = true;
          assistantId = message.assistant.id;
          setMessages(
            mergeMessages(original, [message.user, message.assistant]),
          );
          setThreads((previous) => [
            message.thread!,
            ...previous.filter((thread) => thread.id !== message.thread!.id),
          ]);
        } else if (message.type === "delta") {
          setConnection({
            online: true,
            installed: true,
            model: responseModel,
          });
          setMessages((previous) =>
            previous.map((item) =>
              item.id === assistantId
                ? {
                    ...item,
                    content: item.content + (message.text || ""),
                    status: "streaming",
                  }
                : item,
            ),
          );
        } else if (message.type === "context") {
          if (message.usage) setUsage(message.usage);
          setMessages((previous) =>
            previous.map((item) =>
              item.id === assistantId
                ? {
                    ...item,
                    context: { sources: message.sources || [] },
                    status: "streaming",
                  }
                : item,
            ),
          );
        } else if (message.type === "done" || message.type === "error") {
          if (message.message)
            setMessages((previous) =>
              mergeMessages(previous, [message.message!]),
            );
          if (message.error) setError(message.error);
        }
      }
      try {
        while (true) {
          const { done, value } = await reader.read();
          buffer += decoder.decode(value, { stream: !done });
          const lines = buffer.split("\n");
          buffer = lines.pop() || "";
          if (done && buffer.trim()) {
            lines.push(buffer);
            buffer = "";
          }
          for (const line of lines) if (line.trim()) apply(JSON.parse(line));
          if (done) break;
        }
      } finally {
        reader.releaseLock();
      }
      if (epoch.current === version) void refreshThreads();
    } catch (failure) {
      if (epoch.current !== version) return;
      if (!(failure instanceof DOMException && failure.name === "AbortError"))
        setError((failure as Error).message);
      if (!saved && id) {
        try {
          const result = await chatJSON(`threadId=${id}`);
          if (epoch.current !== version) return;
          if (
            result.messages.some(
              (message: SavedChatMessage) => message.id === requestId,
            )
          ) {
            saved = true;
            setMessages(result.messages);
            setHasMore(result.hasMore);
            void refreshThreads();
          }
        } catch {
          /* Keep the draft when the server cannot confirm this send. */
        }
      }
      if (!saved) {
        setMessages(original);
        setInput(text);
      }
    } finally {
      if (epoch.current === version) setStreaming(false);
    }
  }
  async function stop() {
    if (!pending) return;
    try {
      await chatJSON({ action: "stop", messageId: pending.id });
    } catch (failure) {
      setError((failure as Error).message);
    }
  }
  function messageText(message: SavedChatMessage) {
    const pattern = /\[S(\d+)(?:\s+(?:p\.?|page)\s*\d+)?\]/g;
    const parts: React.ReactNode[] = [];
    let start = 0;
    let match;
    while ((match = pattern.exec(message.content))) {
      parts.push(message.content.slice(start, match.index));
      const source = message.context?.sources.find(
        (item) => item.label === `S${match![1]}`,
      );
      parts.push(
        source ? (
          <button
            key={match.index}
            className="chat-source-reference"
            onClick={() => onOpenMaterial(source.material_id)}
            title={source.title}
          >
            {match[0]}
          </button>
        ) : (
          match[0]
        ),
      );
      start = pattern.lastIndex;
    }
    parts.push(message.content.slice(start));
    return parts;
  }
  return (
    <aside
      ref={panel}
      className="chat-popout"
      role="dialog"
      aria-modal="false"
      aria-label={
        lecture
          ? `Lecture chat: ${lecture.title}`
          : `Course chat: ${course.code}`
      }
      style={
        position
          ? { left: position.x, top: position.y, right: "auto", bottom: "auto" }
          : undefined
      }
    >
      <header
        className="chat-heading chat-drag-handle"
        onPointerDown={(event) => {
          if ((event.target as HTMLElement).closest("button,select")) return;
          const bounds = panel.current!.getBoundingClientRect();
          drag.current = {
            x: event.clientX,
            y: event.clientY,
            left: bounds.left,
            top: bounds.top,
          };
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={(event) => {
          if (!drag.current) return;
          const bounds = panel.current!.getBoundingClientRect();
          setPosition({
            x: Math.max(
              8,
              Math.min(
                window.innerWidth - bounds.width - 8,
                drag.current.left + event.clientX - drag.current.x,
              ),
            ),
            y: Math.max(
              84,
              Math.min(
                window.innerHeight - bounds.height - 8,
                drag.current.top + event.clientY - drag.current.y,
              ),
            ),
          });
        }}
        onPointerUp={() => {
          drag.current = null;
        }}
        onPointerCancel={() => {
          drag.current = null;
        }}
      >
        <span className="ai-mark">
          <Icon name={lecture ? "chat" : "sparkle"} size={19} />
        </span>
        <div>
          <strong>{lecture ? "Lecture chat" : "Course chat"}</strong>
          <span>
            {lecture
              ? `${course.code} · ${lecture.title}`
              : `${course.code} · All lectures`}
          </span>
        </div>
        <button
          className="icon-button"
          title="Reset window position"
          aria-label="Reset chat window position"
          onClick={() => setPosition(null)}
        >
          <Icon name="focus" size={16} />
        </button>
        <button
          className="icon-button"
          aria-label="Close chat"
          onClick={onClose}
        >
          <Icon name="close" size={18} />
        </button>
      </header>
      <div className="chat-history">
        <select
          aria-label="Saved conversations"
          value={threadId || ""}
          disabled={loading}
          onChange={(event) =>
            event.target.value
              ? void chooseThread(event.target.value)
              : newChat()
          }
        >
          <option value="">New chat</option>
          {threads.map((thread) => (
            <option key={thread.id} value={thread.id}>
              {thread.title}
            </option>
          ))}
        </select>
        <button className="secondary-button" onClick={newChat}>
          <Icon name="plus" size={14} /> New chat
        </button>
      </div>
      <details className="chat-sources">
        <summary>
          Sources <span>{sourceIds.length} selected</span>
        </summary>
        <div>
          {sources.length ? (
            sources.map((source) => (
              <label key={source.id}>
                <input
                  type="checkbox"
                  disabled={busy}
                  checked={sourceIds.includes(source.id)}
                  onChange={(event) =>
                    setSourceIds(
                      event.target.checked
                        ? [...sourceIds, source.id]
                        : sourceIds.filter((id) => id !== source.id),
                    )
                  }
                />
                <span>
                  {source.title}
                  {source.is_ai_generated && (
                    <span className="ai-badge">AI generated</span>
                  )}
                </span>
              </label>
            ))
          ) : (
            <p>No readable material in this context.</p>
          )}
          <p>
            PDF text only. Handwriting and diagrams are available through
            generated notes.
          </p>
        </div>
      </details>
      <AIPrivacy preference={preference} />
      <div className="chat-messages">
        {hasMore && (
          <button
            className="text-button"
            onClick={async () => {
              try {
                const result = await chatJSON(
                  `threadId=${threadId}&before=${messages[0].position}`,
                );
                setMessages((previous) =>
                  mergeMessages(result.messages, previous),
                );
                setHasMore(result.hasMore);
              } catch (failure) {
                setError((failure as Error).message);
              }
            }}
          >
            Load earlier messages
          </button>
        )}
        {loading ? (
          <p className="chat-empty">Loading conversation…</p>
        ) : (
          !messages.length && (
            <div className="chat-welcome">
              <Icon name="chat" size={28} />
              <h3>New conversation</h3>
            </div>
          )
        )}
        {messages.map((message) => (
          <div className={`message ${message.role}`} key={message.id}>
            {message.role === "assistant" && (
              <span className="message-label">
                <Icon name="sparkle" size={13} /> Studio
              </span>
            )}
            <p>
              {message.content
                ? messageText(message)
                : message.status === "pending"
                  ? "Reading sources…"
                  : message.status === "streaming"
                    ? "Thinking…"
                    : message.status === "stopped"
                      ? "Response stopped."
                      : message.status === "failed"
                        ? "Response failed."
                        : ""}
            </p>
            {message.status === "stopped" && !!message.content && (
              <span className="chat-message-status">
                Stopped · partial reply saved
              </span>
            )}
            {message.error && (
              <p className="chat-message-status">{message.error}</p>
            )}
            {!!message.context?.sources.length && (
              <div className="chat-used-sources">
                {message.context.sources.map((source) => (
                  <button
                    key={source.label}
                    title={source.mode}
                    onClick={() => onOpenMaterial(source.material_id)}
                  >
                    {source.label} · {source.title}
                    {!source.included ? " (unreadable)" : ""}
                  </button>
                ))}
              </div>
            )}
          </div>
        ))}
        {error && (
          <div className="inline-error" role="alert">
            {error}
          </div>
        )}
        <div ref={bottom} />
      </div>
      <form className="chat-compose" onSubmit={send}>
        <div className={`context-meter ${usage && !usage.fits ? "over" : ""}`}>
          <div className="context-meter-heading">
            <span>{usage?.estimated ? "Context estimate" : "Context"}</span>
            <strong>
              {measuring
                ? "Counting tokens…"
                : usage
                  ? `${usage.estimated ? "~ " : ""}${usage.total.toLocaleString()} / ${usage.limit.toLocaleString()} tokens`
                  : usageError
                    ? "Unavailable"
                    : "Counting tokens…"}
            </strong>
          </div>
          {usage && (
            <>
              <div
                className="context-meter-track"
                role="meter"
                aria-label="Context usage"
                aria-valuenow={Math.min(usage.total, usage.limit)}
                aria-valuemin={0}
                aria-valuemax={usage.limit}
              >
                <span
                  className="context-meter-input"
                  style={{
                    width: `${Math.min(100, (usage.input / usage.limit) * 100)}%`,
                  }}
                />
                <span
                  className="context-meter-reply"
                  style={{
                    width: `${Math.min(100 - Math.min(100, (usage.input / usage.limit) * 100), (usage.reply / usage.limit) * 100)}%`,
                  }}
                />
              </div>
              <details>
                <summary>Breakdown</summary>
                {usage.estimated && (
                  <p>
                    Conservative UTF-8 byte estimate, not a provider token
                    count. Previewing never sends text to the provider.
                  </p>
                )}
                <p>
                  Sources {usage.sources.toLocaleString()} · History{" "}
                  {usage.history.toLocaleString()} · Your message{" "}
                  {usage.draft.toLocaleString()} · Instructions{" "}
                  {usage.instructions.toLocaleString()} · Reply space{" "}
                  {usage.reply.toLocaleString()}
                </p>
                {usage.historyOmitted > 0 && (
                  <p>
                    {usage.historyOmitted} older messages left out to fit this
                    window; they remain saved.
                  </p>
                )}
                {olderMessages && (
                  <p>
                    History uses the most recent 100 messages. Earlier messages
                    remain saved.
                  </p>
                )}
                {!usage.fits && (
                  <p>Choose fewer sources or shorten your message to send.</p>
                )}
              </details>
            </>
          )}
          {usageError && <p className="context-meter-error">{usageError}</p>}
        </div>
        <textarea
          aria-label="Chat message"
          placeholder={
            lecture ? "Ask about this lecture…" : "Ask about this course…"
          }
          value={input}
          onChange={(event) => setInput(event.target.value)}
          maxLength={12000}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              event.currentTarget.form?.requestSubmit();
            }
          }}
          rows={3}
        />
        <div>
          <span className="chat-model-status">
            <span
              className={`status-dot ${connection?.online && connection.installed ? "online" : ""}`}
            />
            {busy
              ? "Replying · saving"
              : connection?.online
                ? connection.model
                : connection
                  ? "Local model unavailable"
                  : "Connecting…"}
          </span>
          {busy ? (
            <button
              type="button"
              className="send-button"
              aria-label="Stop response"
              disabled={!pending}
              onClick={() => void stop()}
            >
              ■
            </button>
          ) : (
            <button
              className="send-button"
              disabled={
                !input.trim() ||
                loading ||
                measuring ||
                !usage?.fits ||
                sourceIds.length > 20
              }
              aria-label="Send message"
            >
              <Icon name="send" size={17} />
            </button>
          )}
        </div>
      </form>
    </aside>
  );
}
