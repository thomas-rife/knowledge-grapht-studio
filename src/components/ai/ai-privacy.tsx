import { connectionLabel, type TaskAIConnection } from "@/lib/ai/shared";
import { Icon } from "@/components/ui/icon";
export function AIPrivacy({ preference }: { preference: TaskAIConnection }) {
  return (
    <details className="ai-privacy">
      <summary>
        <Icon
          name={preference.mode === "local" ? "laptop" : "external"}
          size={13}
        />
        {connectionLabel(preference)}
        <span>
          {preference.mode === "local"
            ? "On-device inference"
            : "Sends selected content"}
        </span>
      </summary>
      <p>
        {preference.mode === "local"
          ? "The model runs through local Ollama. Files, notes, and saved chat history still sync to Supabase."
          : "Selected source text, course context, and conversation history pass through Studio’s server to your provider. Note generation also sends PDF text or page images. Saved chats and notes sync to Supabase. The API key is kept in this tab’s memory."}
      </p>
      {preference.mode === "api" &&
        preference.provider === "gemini" &&
        preference.tier === "free" && (
          <p>
            Google’s unpaid-service terms allow product improvement and human
            review. Do not send personal or confidential information.
          </p>
        )}
    </details>
  );
}
