'use client';

import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';

export type LlmProviderId = 'google' | 'openai' | 'anthropic' | 'openai-compatible';

export interface SettingsState {
  /** BYOK: empty string means "use the server .env key" */
  llmProvider: LlmProviderId | '';
  llmModel: string;
  llmApiKey: string;
  llmBaseUrl: string;
  customTileStyleUrl: string;
  overpassUrl: string;
  valhallaUrl: string;
  photonUrl: string;
}

interface SettingsActions {
  update(patch: Partial<SettingsState>): void;
  reset(): void;
}

const DEFAULTS: SettingsState = {
  llmProvider: '',
  llmModel: '',
  llmApiKey: '',
  llmBaseUrl: '',
  customTileStyleUrl: '',
  overpassUrl: '',
  valhallaUrl: '',
  photonUrl: '',
};

/** Stored in browser localStorage only (BYOK keys never touch the server's disk or logs). */
export const useSettingsStore = create<SettingsState & SettingsActions>()(
  persist(
    (set) => ({
      ...DEFAULTS,
      update: (patch) => set(patch),
      reset: () => set(DEFAULTS),
    }),
    {
      name: 'ai-map-settings',
      version: 1,
      storage: createJSONStorage(() => localStorage),
      partialize: ({ update: _u, reset: _r, ...rest }) => rest,
    }
  )
);

/** Build BYOK + endpoint override headers for /api/chat. */
export function buildLlmHeaders(s: SettingsState): Record<string, string> {
  const h: Record<string, string> = {};
  if (s.llmApiKey.trim()) h['x-llm-api-key'] = s.llmApiKey.trim();
  if (s.llmProvider) h['x-llm-provider'] = s.llmProvider;
  if (s.llmModel.trim()) h['x-llm-model'] = s.llmModel.trim();
  if (s.llmBaseUrl.trim()) h['x-llm-base-url'] = s.llmBaseUrl.trim();
  if (s.overpassUrl.trim()) h['x-overpass-url'] = s.overpassUrl.trim();
  if (s.valhallaUrl.trim()) h['x-valhalla-url'] = s.valhallaUrl.trim();
  if (s.photonUrl.trim()) h['x-photon-url'] = s.photonUrl.trim();
  return h;
}
