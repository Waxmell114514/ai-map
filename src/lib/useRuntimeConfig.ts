'use client';

import { useEffect, useState } from 'react';

export interface RuntimeConfig {
  defaultMapStyleUrl: string;
  supportedProviders: Array<{ id: string; label: string; defaultModel: string }>;
  hasServerLlmKey: boolean;
  serverProvider: string | null;
  demoMode: boolean;
  allowEndpointOverrides: boolean;
}

let cached: Promise<RuntimeConfig | null> | null = null;

export function fetchRuntimeConfig(): Promise<RuntimeConfig | null> {
  cached ??= fetch('/api/config')
    .then((r) => (r.ok ? (r.json() as Promise<RuntimeConfig>) : null))
    .catch(() => null);
  return cached;
}

export function useRuntimeConfig(): RuntimeConfig | null {
  const [cfg, setCfg] = useState<RuntimeConfig | null>(null);
  useEffect(() => {
    let alive = true;
    void fetchRuntimeConfig().then((c) => alive && setCfg(c));
    return () => {
      alive = false;
    };
  }, []);
  return cfg;
}
