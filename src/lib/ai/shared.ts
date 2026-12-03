export type AIProvider = "gemini" | "openai" | "xai" | "anthropic";
export type AITask = 'chat' | 'notes';
export type AIRoute = 'local' | 'api' | 'off';
export type AISelection = 'local' | 'api' | 'both' | 'off';
export type LocalAIConfig = { model: string };
export type APIAIConfig = { provider: AIProvider; model: string; tier: 'free' | 'paid' };
export type TaskAIConnection = ({ mode: 'local' } & LocalAIConfig) | ({ mode: 'api' } & APIAIConfig);
export type AIPreference = { version: 2; local?: LocalAIConfig; api?: APIAIConfig; routes: Record<AITask, AIRoute>; reviewedAt: string };
export type AIModel = { id: string; size?: number };
export type GPUInfo = {
  name: string;
  vendor: "apple" | "nvidia" | "amd" | "intel" | "unknown";
  memoryKind: "unified" | "dedicated" | "unknown";
  memoryGB?: number;
  freeMemoryGB?: number;
  utilizationPercent?: number;
  source: "system-profiler" | "nvidia-smi" | "windows-cim" | "linux-sysfs";
};
export type LocalHardware = {
  platform: string;
  arch: string;
  memoryGB: number;
  cores: number;
  gpus?: GPUInfo[];
};
export type LocalStatus = {
  localApp: boolean;
  online: boolean;
  defaultModel: string;
  models: AIModel[];
  hardware: LocalHardware | null;
};
export const providerNames: Record<AIProvider, string> = {
  gemini: "Google Gemini",
  openai: "OpenAI",
  xai: "xAI",
  anthropic: "Anthropic",
};
export const providerLinks: Record<
  AIProvider,
  { key: string; privacy: string; pricing: string }
> = {
  gemini: {
    key: "https://aistudio.google.com/api-keys",
    privacy: "https://ai.google.dev/gemini-api/terms",
    pricing: "https://ai.google.dev/gemini-api/docs/pricing",
  },
  openai: {
    key: "https://platform.openai.com/api-keys",
    privacy: "https://platform.openai.com/docs/guides/your-data",
    pricing: "https://openai.com/api/pricing/",
  },
  xai: {
    key: "https://console.x.ai/",
    privacy: "https://docs.x.ai/console/faq/security",
    pricing: "https://docs.x.ai/developers/models",
  },
  anthropic: {
    key: "https://console.anthropic.com/settings/keys",
    privacy:
      "https://privacy.claude.com/en/articles/7996868-is-my-data-used-for-model-training",
    pricing: "https://platform.claude.com/docs/en/about-claude/pricing",
  },
};
export function validModel(model: unknown): model is string {
  return (
    typeof model === "string" &&
    /^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,149}$/.test(model) &&
    !model.includes("..")
  );
}
export function readAIPreference(value: unknown): AIPreference | null {
  if (!value || typeof value !== 'object') return null;
  const data = value as Record<string, unknown>;
  if (typeof data.reviewedAt !== 'string') return null;
  const localConfig = (entry: unknown): LocalAIConfig | null => {
    if (!entry || typeof entry !== 'object' || !validModel((entry as LocalAIConfig).model)) return null;
    return { model: (entry as LocalAIConfig).model };
  };
  const apiConfig = (entry: unknown): APIAIConfig | null => {
    if (!entry || typeof entry !== 'object') return null;
    const config = entry as APIAIConfig;
    if (!validModel(config.model) || !Object.hasOwn(providerNames, config.provider)) return null;
    return { provider: config.provider, model: config.model, tier: config.tier === 'free' ? 'free' : 'paid' };
  };
  if (data.version === 1) {
    if (typeof data.mode !== 'string' || !['local','api','mcp','off'].includes(data.mode)) return null;
    const local = data.mode === 'local' ? localConfig(data) : undefined;
    const api = data.mode === 'api' ? apiConfig(data) : undefined;
    if (local === null || api === null) return null;
    const route = local ? 'local' : api ? 'api' : 'off';
    return { version: 2, ...(local ? { local } : {}), ...(api ? { api } : {}), routes: { chat: route, notes: route }, reviewedAt: data.reviewedAt };
  }
  if (data.version !== 2 || !data.routes || typeof data.routes !== 'object') return null;
  const local = data.local === undefined ? undefined : localConfig(data.local);
  const api = data.api === undefined ? undefined : apiConfig(data.api);
  if (local === null || api === null) return null;
  const routes = data.routes as Record<AITask, AIRoute>;
  for (const task of ['chat','notes'] as const) {
    if (!['local','api','off'].includes(routes[task]) || routes[task] === 'local' && !local || routes[task] === 'api' && !api) return null;
  }
  return { version: 2, ...(local ? { local } : {}), ...(api ? { api } : {}), routes: { chat: routes.chat, notes: routes.notes }, reviewedAt: data.reviewedAt };
}
export function getTaskConnection(preference: AIPreference | null, task: AITask): TaskAIConnection | null {
  const route = preference?.routes[task];
  if (route === 'local' && preference?.local) return { mode: 'local', ...preference.local };
  if (route === 'api' && preference?.api) return { mode: 'api', ...preference.api };
  return null;
}
export function aiSelection(preference: AIPreference | null): AISelection {
  return preference?.local && preference.api ? 'both' : preference?.local ? 'local' : preference?.api ? 'api' : 'off';
}
export function suggestedRoutes(selection: AISelection): Record<AITask, AIRoute> {
  return { chat: selection === 'both' ? 'local' : selection, notes: selection === 'both' ? 'api' : selection };
}
export function connectionLabel(connection: TaskAIConnection | null): string {
  return !connection ? 'AI off' : connection.mode === 'local' ? 'Local AI' : providerNames[connection.provider];
}
export function aiLabel(preference: AIPreference | null): string {
  if (!preference) return 'Set up AI';
  if (Object.values(preference.routes).every((route) => route === 'off')) return 'AI off';
  return preference.local && preference.api ? 'Local + API' : preference.local ? 'Local AI' : providerNames[preference.api!.provider];
}
export function hardwareAdvice(memoryGB: number | null, cores: number | null) {
  if (!memoryGB)
    return {
      title: "Hardware not detected",
      text: "Check system memory in your device settings. Small models are a starting point; performance depends on the model, context, and GPU.",
    };
  if (memoryGB < 8)
    return {
      title: "Local AI may be impractical",
      text: "With less than 8 GB RAM, try an API provider. You can still check an existing local model.",
    };
  if (memoryGB < 16)
    return {
      title: "Start small",
      text: "Try a 1–3B model. CPU-only inference can work, but may be slow. Larger documents need more memory.",
    };
  if (memoryGB < 32)
    return {
      title: "Run bigger models",
      text: "Try a 3–8B quantized model. GPU memory and context length determine what runs comfortably.",
    };
  return {
    title: "Room for larger models",
    text: `Try an 8B model first, then try bigger models if memory allows.${cores && cores < 4 ? " This machine has few CPU cores; expect slower replies." : ""}`,
  };
}

// Studio's entry-level local setup policy, not a GPU benchmark.
export function localAIAvailability(status: LocalStatus | null): {
  available: boolean;
  recommendedMode: "local" | "api";
  reason: string;
  summary: string;
} {
  const unavailable = (reason: string) => ({
    available: false,
    recommendedMode: "api" as const,
    reason,
    summary: reason,
  });
  if (!status)
    return unavailable(
      "Hardware could not be verified. Retry the check, or use an API key.",
    );
  if (!status.localApp)
    return unavailable(
      "Local AI needs Studio running on this computer. A hosted-site device connection is not available yet.",
    );
  const hardware = status.hardware;
  if (
    !hardware ||
    !Number.isFinite(hardware.memoryGB) ||
    !Number.isFinite(hardware.cores) ||
    hardware.memoryGB <= 0 ||
    hardware.cores <= 0
  )
    return unavailable(
      "Hardware could not be verified. Retry the check, or use an API key.",
    );
  if (
    !["darwin", "linux", "win32"].includes(hardware.platform) ||
    !["arm64", "x64"].includes(hardware.arch)
  )
    return unavailable(
      "This system is outside Studio’s supported local setup. Use an API key.",
    );
  if (hardware.memoryGB < 8 || hardware.cores < 4)
    return unavailable(
      "This computer is below Studio’s local setup requirements: 8 GB RAM and 4 CPU cores.",
    );
  const gpus = hardware.gpus || [];
  const accelerated = gpus.find(
    (gpu) =>
      (gpu.vendor === "apple" && gpu.memoryKind === "unified") ||
      (hardware.platform !== "darwin" &&
        ["nvidia", "amd"].includes(gpu.vendor) &&
        gpu.memoryKind === "dedicated" &&
        (gpu.memoryGB || 0) >= 4 &&
        (gpu.freeMemoryGB === undefined || gpu.freeMemoryGB >= 2)),
  );
  const base = `${hardware.memoryGB} GB RAM · ${hardware.cores} CPU cores.`;
  if (accelerated)
    return {
      available: true,
      recommendedMode: "local",
      reason: "",
      summary: `${base} A suitable GPU was detected. Setup will test model compatibility.`,
    };
  return {
    available: true,
    recommendedMode: "api",
    reason: "",
    summary: `${base} ${gpus.length ? "GPU capacity for local AI was not confirmed." : "GPU details could not be verified."} An API key is recommended for now. You can still try a small local model on the CPU.`,
  };
}

export function suggestedLocalModel(
  status: LocalStatus,
  preferred?: string,
): string {
  // Download size estimates weights, so leave headroom for context and the OS.
  const memory = status.hardware?.memoryGB;
  if (!memory) return "";
  const dedicated = status.hardware?.gpus
    ?.filter(
      (gpu) => gpu.memoryKind === "dedicated" && (gpu.memoryGB || 0) >= 4,
    )
    .map((gpu) => gpu.freeMemoryGB ?? gpu.memoryGB!);
  const budget = Math.min(
    memory * 0.65,
    dedicated?.length ? Math.max(...dedicated) * 0.75 : Infinity,
  );
  const candidates = status.models
    .filter(
      (model) =>
        typeof model.size === "number" &&
        model.size > 0 &&
        model.size < budget * 1024 ** 3,
    )
    .sort((a, b) => a.size! - b.size!);
  return (
    candidates.find((model) => model.id === preferred)?.id ||
    candidates.find((model) => model.id === status.defaultModel)?.id ||
    candidates[0]?.id ||
    ""
  );
}

export function gpuDescription(gpu: GPUInfo): string {
  const memory =
    gpu.memoryGB !== undefined
      ? `${Number(gpu.memoryGB.toFixed(1))} GB ${gpu.memoryKind === "unified" ? "unified system memory" : "VRAM"}`
      : "VRAM not reported";
  const free =
    gpu.freeMemoryGB !== undefined
      ? ` · ${Number(gpu.freeMemoryGB.toFixed(1))} GB free`
      : "";
  const utilization =
    gpu.utilizationPercent !== undefined
      ? ` · ${gpu.utilizationPercent}% GPU use`
      : "";
  return `${gpu.name} · ${memory}${free}${utilization}`;
}
