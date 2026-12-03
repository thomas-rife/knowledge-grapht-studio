"use client";
import { useEffect, useRef, useState } from "react";
import type { User } from "@supabase/supabase-js";
import { supabase } from "@/lib/supabase";
import {
  forgetAIKey,
  hasAIKey,
  keepAIKey,
  setupRequest,
} from "@/lib/ai/client";
import {
  aiSelection,
  gpuDescription,
  localAIAvailability,
  suggestedLocalModel,
  suggestedRoutes,
  readAIPreference,
  providerLinks,
  providerNames,
  type AIModel,
  type AISelection,
  type AIPreference,
  type AIProvider,
  type AIRoute,
  type AITask,
  type LocalStatus,
} from "@/lib/ai/shared";
import { Icon } from "@/components/ui/icon";
import { StudioLogo } from "@/components/ui/studio-logo";
import { APIKeySetup } from "./api-key-setup";
import { useAPIKeyCheck } from "./use-api-key-check";

type Props = {
  user: User;
  preference: AIPreference | null;
  onDone: (preference: AIPreference, user: User) => void;
  onClose: () => void;
};
const taskNames: Record<AITask, string> = {
  chat: "Chat",
  notes: "Making notes",
};

export function AISetup({ user, preference, onDone, onClose }: Props) {
  const [step, setStep] = useState(0);
  const [preflightDone, setPreflightDone] = useState(false);
  const [local, setLocal] = useState<LocalStatus | null>(null);
  const [loadingLocal, setLoadingLocal] = useState(false);
  const [selection, setSelection] = useState<AISelection>(
    aiSelection(preference),
  );
  const [recommended, setRecommended] = useState<"local" | "api">("api");
  const [localModel, setLocalModel] = useState(preference?.local?.model || "");
  const [localTested, setLocalTested] = useState("");
  const [provider, setProvider] = useState<AIProvider>(
    preference?.api?.provider || "gemini",
  );
  const [apiModel, setAPIModel] = useState(preference?.api?.model || "");
  const [tier, setTier] = useState<"free" | "paid">(
    preference?.api?.tier || "free",
  );
  const [apiKey, setAPIKey] = useState("");
  const [keyChecked, setKeyChecked] = useState<{
    provider: AIProvider;
    key: string;
  } | null>(null);
  const [models, setModels] = useState<AIModel[]>([]);
  const [routes, setRoutes] = useState<Record<AITask, AIRoute>>(
    preference?.routes || suggestedRoutes("off"),
  );
  const [reviewed, setReviewed] = useState(false);
  const [working, setWorking] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const panel = useRef<HTMLElement>(null);
  const alive = useRef(true),
    scan = useRef(0),
    operation = useRef(0);
  const scanAbort = useRef<AbortController | null>(null),
    operationAbort = useRef<AbortController | null>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const savingRef = useRef(saving);
  savingRef.current = saving;
  const availability = localAIAvailability(local);
  const usesLocal = selection === "local" || selection === "both";
  const usesAPI = selection === "api" || selection === "both";
  const localReady =
    availability.available &&
    !!local?.online &&
    !!localModel &&
    local.models.some((model) => model.id === localModel) &&
    (localTested === localModel || preference?.local?.model === localModel);
  const apiReady =
    !!apiModel &&
    (apiKey.trim()
      ? keyChecked?.provider === provider && keyChecked.key === apiKey.trim()
      : preference?.api?.provider === provider && hasAIKey(user.id, provider));
  const canReview = (!usesLocal || localReady) && (!usesAPI || apiReady);
  const downloadCommand = `ollama pull ${local?.hardware && local.hardware.memoryGB >= 16 ? "gemma4:e4b-it-qat" : "qwen3:1.7b"}`;
  const routeLabel = (route: AIRoute) =>
    route === "local" ? "AI on this computer" : providerNames[provider];
  const localVerdict = loadingLocal
    ? "Checking your computer…"
    : !local
      ? "We couldn’t check this computer. Try an AI service for now."
      : !local.localApp
        ? "This option isn’t available here yet. Choose an AI service instead."
        : availability.recommendedMode === "local"
          ? `${local.hardware?.platform === "darwin" ? "Your Mac" : "Your computer"} can run this well.`
          : "This computer might be slow, so an AI service is a better fit.";

  useAPIKeyCheck({
    enabled: preflightDone && step === 1 && usesAPI,
    provider,
    apiKey,
    checked:
      keyChecked?.provider === provider && keyChecked.key === apiKey.trim(),
    busy: !!working || saving,
    onCheck: () => void checkKey(),
  });

  useEffect(() => {
    alive.current = true;
    const previous = document.activeElement as HTMLElement | null;
    panel.current?.focus();
    const keys = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        if (!savingRef.current) closeRef.current();
      }
      if (event.key !== "Tab") return;
      const fields = [
        ...(panel.current?.querySelectorAll<HTMLElement>(
          "button:not(:disabled), input:not(:disabled), select:not(:disabled), a[href], summary",
        ) || []),
      ].filter((field) => field.getClientRects().length > 0);
      if (!fields.length) return;
      const first = fields[0],
        last = fields[fields.length - 1];
      if (
        event.shiftKey &&
        (document.activeElement === first ||
          document.activeElement === panel.current)
      ) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", keys, true);
    return () => {
      alive.current = false;
      scan.current++;
      operation.current++;
      scanAbort.current?.abort();
      operationAbort.current?.abort();
      document.removeEventListener("keydown", keys, true);
      previous?.focus();
    };
  }, []);
  useEffect(() => {
    void checkLocal(true);
  }, []);

  function choose(value: AISelection) {
    if ((value === "local" || value === "both") && !availability.available)
      return;
    setSelection(value);
    setRoutes(suggestedRoutes(value));
    setReviewed(false);
    setError("");
  }
  function toggleChoice(option: "local" | "api", checked: boolean) {
    const localSelected = option === "local" ? checked : usesLocal;
    const apiSelected = option === "api" ? checked : usesAPI;
    choose(
      localSelected
        ? apiSelected
          ? "both"
          : "local"
        : apiSelected
          ? "api"
          : "off",
    );
  }
  async function checkLocal(initial = false) {
    const version = ++scan.current;
    scanAbort.current?.abort();
    const controller = new AbortController();
    scanAbort.current = controller;
    if (initial) setPreflightDone(false);
    setLoadingLocal(true);
    setError("");
    try {
      const result: LocalStatus = await setupRequest(
        undefined,
        AbortSignal.any([controller.signal, AbortSignal.timeout(12000)]),
      );
      if (!alive.current || version !== scan.current) return;
      setLocal(result);
      const assessment = localAIAvailability(result);
      const suggestion: AISelection =
        assessment.recommendedMode === "local"
          ? result.hardware && result.hardware.memoryGB >= 32
            ? "local"
            : "both"
          : "api";
      setRecommended(assessment.recommendedMode);
      if (initial) {
        const saved = preference ? aiSelection(preference) : null;
        const choice =
          saved &&
          (!(saved === "local" || saved === "both") || assessment.available)
            ? saved
            : suggestion;
        setSelection(choice);
        setRoutes(
          saved === choice && preference
            ? preference.routes
            : suggestedRoutes(choice),
        );
      } else if (!assessment.available && usesLocal) {
        setSelection("api");
        setRoutes(suggestedRoutes("api"));
        setStep(0);
      }
      if (!result.models.some((model) => model.id === localModel)) {
        setLocalModel(suggestedLocalModel(result, preference?.local?.model));
        setLocalTested("");
      }
    } catch {
      if (!alive.current || version !== scan.current) return;
      setLocal(null);
      setRecommended("api");
      if (initial || usesLocal) {
        const choice =
          preference && aiSelection(preference) === "off" ? "off" : "api";
        setSelection(choice);
        setRoutes(suggestedRoutes(choice));
        setStep(0);
      }
    } finally {
      if (alive.current && version === scan.current) {
        setLoadingLocal(false);
        setPreflightDone(true);
      }
    }
  }
  async function testLocal() {
    const version = ++operation.current;
    const controller = new AbortController();
    operationAbort.current = controller;
    setWorking("local");
    setLocalTested("");
    setError("");
    try {
      await setupRequest(
        { action: "test_local", model: localModel },
        controller.signal,
      );
      if (alive.current && version === operation.current)
        setLocalTested(localModel);
    } catch (failure) {
      if (alive.current && version === operation.current)
        setError((failure as Error).message);
    } finally {
      if (alive.current && version === operation.current) setWorking("");
    }
  }
  async function checkKey() {
    const version = ++operation.current;
    const controller = new AbortController();
    operationAbort.current = controller;
    setWorking("api");
    setKeyChecked(null);
    setError("");
    try {
      const result = await setupRequest(
        { action: "check_key", provider, apiKey: apiKey.trim() },
        controller.signal,
      );
      if (!alive.current || version !== operation.current) return;
      setModels(result.models);
      setAPIModel(
        result.models.some((model: AIModel) => model.id === apiModel)
          ? apiModel
          : result.models.find((model: AIModel) =>
              /flash|mini|haiku/.test(model.id),
            )?.id ||
              result.models[0]?.id ||
              "",
      );
      setKeyChecked({ provider, key: apiKey.trim() });
    } catch (failure) {
      if (alive.current && version === operation.current)
        setError((failure as Error).message);
    } finally {
      if (alive.current && version === operation.current) setWorking("");
    }
  }
  async function finish(withoutAI = false) {
    if (!withoutAI && (!canReview || !reviewed)) return;
    if (withoutAI) {
      operation.current++;
      scan.current++;
      operationAbort.current?.abort();
      scanAbort.current?.abort();
      setWorking("");
      setLoadingLocal(false);
    }
    const next = readAIPreference({
      version: 2,
      ...(usesLocal && !withoutAI ? { local: { model: localModel } } : {}),
      ...(usesAPI && !withoutAI
        ? { api: { provider, model: apiModel, tier } }
        : {}),
      routes: withoutAI ? suggestedRoutes("off") : routes,
      reviewedAt: new Date().toISOString(),
    });
    if (!next) {
      setError("Finish setting up your selected options.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const { data, error: failure } = await supabase!.auth.updateUser({
        data: { desk_ai: next },
      });
      if (failure) throw failure;
      if (!data.user) throw new Error("Your session expired. Sign in again.");
      if (next.api && apiKey.trim())
        keepAIKey(user.id, provider, apiKey.trim());
      else if (!next.api) forgetAIKey();
      onDone(next, data.user);
    } catch (failure) {
      if (alive.current) {
        setError((failure as Error).message);
        setSaving(false);
        setPreflightDone(true);
      }
    }
  }
  function next() {
    setError("");
    setReviewed(false);
    setStep(step + 1);
    panel.current?.focus();
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(downloadCommand);
      setCopied(true);
    } catch {
      setError("Select and copy the command below.");
    }
  }

  return (
    <div className="ai-setup-backdrop">
      <section
        className="ai-setup"
        role="dialog"
        aria-modal="true"
        aria-labelledby="ai-setup-title"
        tabIndex={-1}
        ref={panel}
      >
        <div className="ai-setup-top">
          <span className="ai-setup-brand">
            <StudioLogo size={26} />
            Knowledge Grapht <b>Studio</b>
          </span>
          <button
            className="icon-button"
            disabled={saving}
            aria-label="Close AI setup"
            onClick={onClose}
          >
            <Icon name="close" size={19} />
          </button>
        </div>
        {preflightDone && (
          <div
            className="ai-setup-progress"
            aria-label={`Step ${step + 1} of 3`}
          >
            {["Choose", "Set up", "Ready"].map((label, index) => (
              <span
                key={label}
                className={
                  index === step ? "active" : index < step ? "complete" : ""
                }
              >
                <i>
                  {index < step ? <Icon name="check" size={12} /> : index + 1}
                </i>
                {label}
              </span>
            ))}
          </div>
        )}
        <div className="ai-setup-content">
          <h1 id="ai-setup-title">
            {step === 0
              ? "Add AI to Studio"
              : step === 1
                ? "Let’s set it up"
                : "Your AI is ready"}
          </h1>

          {!preflightDone ? (
            <div className="ai-device-preflight" role="status">
              <span className="ai-device-spinner" aria-hidden="true" />
              <p>Checking your computer to find the best fit…</p>
              <small>Your notes and chats aren’t used in this check.</small>
            </div>
          ) : step === 0 ? (
            <>
              <p className="ai-selection-hint">
                Choose either option, or select both.
              </p>
              <div
                className="ai-choice-grid ai-studio-choices ai-toggle-choices"
                role="group"
                aria-label="Studio AI setup"
              >
                <div
                  className={`ai-choice ${usesLocal ? "selected" : ""} ${!availability.available ? "ai-choice-unavailable" : ""}`}
                >
                  <label className="ai-choice-select">
                    <input
                      type="checkbox"
                      aria-label="On this computer"
                      checked={usesLocal}
                      disabled={
                        saving || !availability.available || loadingLocal
                      }
                      onChange={(event) =>
                        toggleChoice("local", event.target.checked)
                      }
                    />
                    <span className="ai-choice-art">
                      <img
                        src="/icons/ai-computer-front.png"
                        alt=""
                        width={208}
                        height={172}
                      />
                    </span>
                    <span className="ai-choice-title">
                      On this computer
                      {recommended === "local" && (
                        <i className="recommended">Recommended</i>
                      )}
                    </span>
                    <span className="ai-choice-description">
                      Run a private AI on your computer
                    </span>
                  </label>
                  <p
                    className={`ai-local-verdict ${availability.recommendedMode === "local" ? "good" : ""}`}
                    role="status"
                  >
                    {availability.recommendedMode === "local" &&
                      !loadingLocal && <Icon name="check" size={15} />}
                    <span>{localVerdict}</span>
                  </p>
                  <details className="ai-details ai-computer-details">
                    <summary>Details</summary>
                    <p>{availability.summary}</p>
                    {local?.hardware?.gpus?.map((gpu, index) => (
                      <p key={index}>{gpuDescription(gpu)}</p>
                    ))}
                    <button
                      className="ai-inline-action"
                      disabled={loadingLocal || saving}
                      onClick={() => void checkLocal()}
                    >
                      {loadingLocal ? "Checking…" : "Check again"}
                    </button>
                  </details>
                </div>
                <div className={`ai-choice ${usesAPI ? "selected" : ""}`}>
                  <label className="ai-choice-select">
                    <input
                      type="checkbox"
                      aria-label="Use an AI service"
                      checked={usesAPI}
                      disabled={saving}
                      onChange={(event) =>
                        toggleChoice("api", event.target.checked)
                      }
                    />
                    <span className="ai-choice-art ai-choice-art-key">
                      <img
                        src="/icons/ai-key-front.png"
                        alt=""
                        width={268}
                        height={222}
                      />
                    </span>
                    <span className="ai-choice-title">
                      Use an AI service
                      {recommended === "api" && (
                        <i className="recommended">Recommended</i>
                      )}
                    </span>
                    <span className="ai-choice-description">
                      Connect Gemini, ChatGPT, Grok or Claude to Studio
                    </span>
                  </label>
                </div>
              </div>
            </>
          ) : step === 1 ? (
            <>
              {usesLocal && (
                <section
                  className="ai-connection-section"
                  aria-label="Local AI connection"
                >
                  <h2>
                    <Icon name="laptop" size={19} />
                    On this computer
                  </h2>
                  {local?.online ? (
                    <p className="ai-success">
                      Ollama is ready. It runs AI on your computer.
                    </p>
                  ) : (
                    <p>
                      First, install and open{" "}
                      <a
                        href="https://ollama.com/download"
                        target="_blank"
                        rel="noreferrer"
                      >
                        Ollama
                      </a>
                      . It runs AI on your computer.
                    </p>
                  )}
                  {(!local?.models.length || !localModel) && (
                    <>
                      <p>
                        Next, download an AI model. Copy this command into
                        Terminal or PowerShell.
                      </p>
                      <div className="ai-command">
                        <code>{downloadCommand}</code>
                        <button onClick={() => void copy()}>
                          {copied ? "Copied" : "Copy"}
                        </button>
                      </div>
                    </>
                  )}
                  <div className="ai-model-row">
                    <select
                      aria-label="Local AI model"
                      value={localModel}
                      disabled={!!working || loadingLocal}
                      onChange={(event) => {
                        setLocalModel(event.target.value);
                        setLocalTested("");
                      }}
                    >
                      <option value="">Choose an installed model</option>
                      {local?.models.map((model) => (
                        <option key={model.id} value={model.id}>
                          {model.id}
                          {model.size
                            ? ` · ${(model.size / 1024 ** 3).toFixed(1)} GB`
                            : ""}
                        </option>
                      ))}
                    </select>
                    <button
                      className="secondary-button"
                      disabled={
                        !!working ||
                        !local?.online ||
                        !localModel ||
                        loadingLocal
                      }
                      onClick={() => void testLocal()}
                    >
                      {working === "local"
                        ? "Testing…"
                        : localReady
                          ? "Ready · test again"
                          : "Test model"}
                    </button>
                  </div>
                  <button
                    className="ai-inline-action"
                    disabled={!!working || loadingLocal}
                    onClick={() => void checkLocal()}
                  >
                    {loadingLocal ? "Checking…" : "Refresh installed models"}
                  </button>
                  <details className="ai-details">
                    <summary>Setup help and privacy</summary>
                    <p>
                      The AI runs on this computer. Your files and saved chats
                      still sync to your Studio account. Reading drawings or
                      handwriting in PDFs needs a model that can understand
                      images. The test checks that your AI responds.
                    </p>
                    <a
                      href="https://docs.ollama.com/faq"
                      target="_blank"
                      rel="noreferrer"
                    >
                      Ollama setup help
                    </a>
                  </details>
                </section>
              )}
              {usesAPI && (
                <APIKeySetup
                  provider={provider}
                  apiKey={apiKey}
                  apiModel={apiModel}
                  tier={tier}
                  models={models}
                  busy={!!working}
                  checking={working === "api"}
                  checked={
                    keyChecked?.provider === provider &&
                    keyChecked.key === apiKey.trim()
                  }
                  hasStoredKey={
                    preference?.api?.provider === provider &&
                    hasAIKey(user.id, provider)
                  }
                  onProviderChange={(name) => {
                    setProvider(name);
                    setAPIKey("");
                    setAPIModel("");
                    setModels([]);
                    setKeyChecked(null);
                    setError("");
                  }}
                  onKeyChange={(key) => {
                    setAPIKey(key);
                    setKeyChecked(null);
                    setModels([]);
                  }}
                  onModelChange={setAPIModel}
                  onTierChange={setTier}
                />
              )}
            </>
          ) : (
            <>
              <p className="ai-setup-intro">
                Here’s how Studio will use your choices. You can change them
                later.
              </p>
              <div className="ai-plan-preview" aria-label="Your AI setup">
                <strong>Your setup</strong>
                {(["chat", "notes"] as const).map((task) => (
                  <p key={task}>
                    {routes[task] === "off"
                      ? `${taskNames[task]} won’t use AI.`
                      : `${taskNames[task]} will use ${routeLabel(routes[task])}.`}
                  </p>
                ))}
              </div>
              <details className="ai-details">
                <summary>Change which AI is used</summary>
                <div
                  className="ai-task-routes"
                  aria-label="Task routing settings"
                >
                  {(["chat", "notes"] as const).map((task) => (
                    <label key={task}>
                      <span>
                        <strong>{taskNames[task]}</strong>
                        <small>
                          {task === "chat"
                            ? "Ask questions about your materials"
                            : "Turn lecture materials into notes"}
                        </small>
                      </span>
                      <select
                        aria-label={`${taskNames[task]} connection`}
                        value={routes[task]}
                        onChange={(event) => {
                          setRoutes({
                            ...routes,
                            [task]: event.target.value as AIRoute,
                          });
                          setReviewed(false);
                        }}
                      >
                        <option value="off">Don’t use AI</option>
                        {usesLocal && (
                          <option value="local">
                            This computer · {localModel}
                          </option>
                        )}
                        {usesAPI && (
                          <option value="api">
                            {providerNames[provider]} · {apiModel}
                          </option>
                        )}
                      </select>
                    </label>
                  ))}
                </div>
              </details>
              {Object.values(routes).includes("api") && (
                <div className="ai-notice">
                  Materials you choose for AI are sent to{" "}
                  {providerNames[provider]}, along with course context. Chats
                  also send earlier messages; making notes may send PDF pages.{" "}
                  {provider === "gemini" && tier === "free"
                    ? "Free Gemini usage may be used to improve Google’s products, including review by people."
                    : "Your provider’s privacy terms apply."}{" "}
                  <a
                    href={providerLinks[provider].privacy}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Privacy policy
                  </a>
                </div>
              )}
              <div className="ai-storage-note">
                <Icon name="lock" size={16} />
                <span>
                  Your notes, files and saved chats still sync to your Studio
                  account. Studio only uses the AI you choose here.
                </span>
              </div>
              <label className="ai-checkbox ai-final-consent">
                <input
                  type="checkbox"
                  checked={reviewed}
                  onChange={(event) => setReviewed(event.target.checked)}
                />
                <span>
                  I understand where my materials and messages will be sent.
                </span>
              </label>
            </>
          )}
          {error && (
            <div className="ai-error" role="alert">
              {error}
            </div>
          )}
        </div>
        <footer className="ai-setup-footer">
          <button
            className="ai-later"
            disabled={saving}
            onClick={() => void finish(true)}
          >
            Skip for now
          </button>
          <div className="ai-setup-footer-actions">
            {step > 0 && (
              <button
                className="secondary-button"
                disabled={saving || !!working}
                onClick={() => {
                  setStep(step - 1);
                  setReviewed(false);
                  setError("");
                }}
              >
                Back
              </button>
            )}
            <button
              className="primary-button"
              disabled={
                saving ||
                !preflightDone ||
                !!working ||
                loadingLocal ||
                (step === 1 && !canReview) ||
                (step === 2 && (!reviewed || !canReview)) ||
                (usesLocal && !availability.available)
              }
              onClick={() => {
                if (step === 0 && selection === "off") void finish(true);
                else if (step < 2) next();
                else void finish();
              }}
            >
              {saving ? "Saving…" : "Continue"}
              <Icon name="arrow" size={15} />
            </button>
          </div>
        </footer>
      </section>
    </div>
  );
}
