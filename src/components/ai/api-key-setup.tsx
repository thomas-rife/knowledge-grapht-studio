"use client";

import { useState } from "react";
import {
  providerLinks,
  providerNames,
  type AIModel,
  type AIProvider,
} from "@/lib/ai/shared";
import { Icon } from "@/components/ui/icon";

export function GeminiKeyGuide() {
  return (
    <div className="ai-key-guide" id="gemini-key-guide">
      <p>
        <strong>Free with a Google account, no credit card required</strong>
      </p>
      <ol>
        <li>
          <a href={providerLinks.gemini.key} target="_blank" rel="noreferrer">
            Open Google AI Studio <Icon name="external" size={12} />
          </a>
          .
        </li>
        <li>Sign in with your Google account</li>
        <li>
          Click <strong>Create API key</strong> in the top right corner
        </li>
        <li>
          Choose <strong>Create a new project</strong> from the drop down menu
          and name it "Knowledge Grapht"
        </li>
        <li>
          Click the button that says <strong>Copy API Key</strong> and paste it
          below
        </li>
      </ol>
    </div>
  );
}

type Props = {
  provider: AIProvider;
  apiKey: string;
  apiModel: string;
  tier: "free" | "paid";
  models: AIModel[];
  busy: boolean;
  checking: boolean;
  checked: boolean;
  hasStoredKey: boolean;
  onProviderChange: (provider: AIProvider) => void;
  onKeyChange: (key: string) => void;
  onModelChange: (model: string) => void;
  onTierChange: (tier: "free" | "paid") => void;
};

export function APIKeySetup({
  provider,
  apiKey,
  apiModel,
  tier,
  models,
  busy,
  checking,
  checked,
  hasStoredKey,
  onProviderChange,
  onKeyChange,
  onModelChange,
  onTierChange,
}: Props) {
  const [showKey, setShowKey] = useState(false);

  return (
    <section className="ai-connection-section" aria-label="API connection">
      <h2>
        <Icon name="key" size={19} /> Use an AI service
      </h2>
      <div className="ai-api-fields">
        <label>
          Provider
          <select
            aria-label="AI API provider"
            value={provider}
            disabled={busy}
            onChange={(event) => {
              onProviderChange(event.target.value as AIProvider);
              setShowKey(false);
            }}
          >
            {(Object.keys(providerNames) as AIProvider[]).map((name) => (
              <option key={name} value={name}>
                {providerNames[name]}
              </option>
            ))}
          </select>
        </label>
        {provider === "gemini" && <GeminiKeyGuide />}
        <label>
          API key
          <a
            href={providerLinks[provider].key}
            target="_blank"
            rel="noreferrer"
          >
            Get a key <Icon name="external" size={12} />
          </a>
          <div className="ai-key-field">
            <input
              aria-label={`${providerNames[provider]} API key`}
              type={showKey ? "text" : "password"}
              value={apiKey}
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              disabled={busy}
              placeholder={
                hasStoredKey
                  ? "Key already available in this tab"
                  : "Paste your API key"
              }
              onChange={(event) => onKeyChange(event.target.value)}
            />
            <button
              type="button"
              disabled={busy}
              onClick={() => setShowKey((visible) => !visible)}
            >
              {showKey ? "Hide" : "Show"}
            </button>
          </div>
        </label>
        {provider === "gemini" && tier === "free" && (
          <div className="ai-notice ai-gemini-disclosure">
            <p>
              <strong>Usage limits:</strong> Free Gemini has limits, they reset
              at midnight
            </p>
            <p>
              <strong>Privacy:</strong> Google may use what you send and the
              AI’s replies to improve its products, including human review.
              Avoid private or sensitive information.{" "}
              <a
                href={providerLinks.gemini.privacy}
                target="_blank"
                rel="noreferrer"
              >
                Google’s terms
              </a>
            </p>
          </div>
        )}
        <div className="ai-key-check-status" role="status" aria-live="polite">
          {checking ? (
            "Checking key…"
          ) : checked ? (
            <>
              <Icon name="check" size={14} /> Key checked
            </>
          ) : (
            "Paste your key and Studio will check it automatically."
          )}
        </div>
        {(models.length > 0 || apiModel) && (
          <label>
            Model
            <select
              aria-label="API model"
              disabled={busy}
              value={apiModel}
              onChange={(event) => onModelChange(event.target.value)}
            >
              {!models.length && apiModel && (
                <option value={apiModel}>{apiModel}</option>
              )}
              {models.map((model) => (
                <option key={model.id} value={model.id}>
                  {model.id}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      <div className="ai-storage-note">
        <Icon name="lock" size={15} />
        <span>
          Your key stays in this tab and clears when you reload, saving
          functionality not implemented
        </span>
      </div>
      <details className="ai-details">
        <summary>Costs and settings</summary>
        {provider === "gemini" && (
          <label>
            Gemini usage
            <select
              aria-label="Gemini usage"
              value={tier}
              disabled={busy}
              onChange={(event) =>
                onTierChange(event.target.value as "free" | "paid")
              }
            >
              <option value="free">Free usage</option>
              <option value="paid">Paid usage</option>
            </select>
          </label>
        )}
        <p>
          Providers set their own prices and limits. Gemini’s free tier has age
          and country requirements.
        </p>
        <a
          href={providerLinks[provider].pricing}
          target="_blank"
          rel="noreferrer"
        >
          Pricing
        </a>
        <a
          href={providerLinks[provider].privacy}
          target="_blank"
          rel="noreferrer"
        >
          Privacy policy
        </a>
      </details>
    </section>
  );
}
