"use client";

import { useEffect, useRef } from "react";
import type { AIProvider } from "@/lib/ai/shared";

/** Check a pasted/edited key once after typing pauses; never retry failures in a loop. */
export function useAPIKeyCheck({
  enabled,
  provider,
  apiKey,
  checked,
  busy,
  onCheck,
}: {
  enabled: boolean;
  provider: AIProvider;
  apiKey: string;
  checked: boolean;
  busy: boolean;
  onCheck: () => void;
}) {
  const latestCheck = useRef(onCheck);
  latestCheck.current = onCheck;
  const attempted = useRef<string | null>(null);
  const key = apiKey.trim();

  useEffect(() => {
    if (!key) {
      attempted.current = null;
      return;
    }
    const identity = `${provider}:${key}`;
    if (!enabled || busy || checked || attempted.current === identity) return;
    const timer = setTimeout(() => {
      attempted.current = identity;
      latestCheck.current();
    }, 600);
    return () => clearTimeout(timer);
  }, [enabled, provider, key, checked, busy]);
}
