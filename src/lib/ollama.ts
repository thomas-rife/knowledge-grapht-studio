// Server-side configuration shared by chat and connection checks.
export function ollamaConfig() {
  return {
    baseUrl: (process.env.OLLAMA_BASE_URL || "http://127.0.0.1:11434").replace(/\/$/, ""),
    model: process.env.OLLAMA_MODEL || "qwen3.8:27b-mlx",
  };
}
