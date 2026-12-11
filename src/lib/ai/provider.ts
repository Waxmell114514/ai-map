import type { LanguageModel } from 'ai';
import { createGoogleGenerativeAI } from '@ai-sdk/google';
import { createOpenAI } from '@ai-sdk/openai';
import { createAnthropic } from '@ai-sdk/anthropic';
import { sanitizeEndpointOverride } from '@/lib/geo/endpoints';

/**
 * Model-agnostic LLM factory (Vercel AI SDK).
 * Providers: Gemini (@ai-sdk/google), OpenAI (@ai-sdk/openai), Claude (@ai-sdk/anthropic),
 * and any OpenAI-compatible endpoint (Ollama, DeepSeek, OpenRouter, vLLM…) via OPENAI_BASE_URL.
 */
export type LlmProviderId = 'google' | 'openai' | 'anthropic' | 'openai-compatible';

export const SUPPORTED_PROVIDERS: Array<{ id: LlmProviderId; label: string; defaultModel: string }> = [
  { id: 'google', label: 'Google Gemini', defaultModel: 'gemini-2.5-flash' },
  { id: 'openai', label: 'OpenAI', defaultModel: 'gpt-5-mini' },
  { id: 'anthropic', label: 'Anthropic Claude', defaultModel: 'claude-opus-5-5' },
  { id: 'openai-compatible', label: 'OpenAI-compatible (Ollama / DeepSeek / OpenRouter)', defaultModel: 'llama3.1' },
];

const DEFAULT_MODEL: Record<LlmProviderId, string> = Object.fromEntries(
  SUPPORTED_PROVIDERS.map((p) => [p.id, p.defaultModel])
) as Record<LlmProviderId, string>;

export function isProviderId(v: unknown): v is LlmProviderId {
  return typeof v === 'string' && SUPPORTED_PROVIDERS.some((p) => p.id === v);
}

export interface ResolvedLlmConfig {
  provider: LlmProviderId;
  model: string;
  apiKey: string;
  baseURL?: string;
  /** Where the key came from: user's BYOK header or the server's .env */
  source: 'byok' | 'env';
}

export type LlmResolution =
  | { ok: true; config: ResolvedLlmConfig }
  | { ok: false; status: 400 | 401 | 503; error: string; message: string };

type Env = Record<string, string | undefined>;

function envVal(env: Env, ...names: string[]): string | undefined {
  for (const n of names) {
    const v = env[n]?.trim();
    if (v) return v;
  }
  return undefined;
}

function envKeyFor(provider: LlmProviderId, env: Env): string | undefined {
  switch (provider) {
    case 'google':
      return envVal(env, 'GEMINI_API_KEY', 'GOOGLE_GENERATIVE_AI_API_KEY');
    case 'openai':
      return envVal(env, 'OPENAI_API_KEY');
    case 'anthropic':
      return envVal(env, 'ANTHROPIC_API_KEY');
    case 'openai-compatible':
      return envVal(env, 'OPENAI_COMPATIBLE_API_KEY', 'OPENAI_API_KEY') ?? (envVal(env, 'OPENAI_BASE_URL') ? 'not-needed' : undefined);
  }
}

/** Which provider the server .env is configured for (explicit LLM_PROVIDER wins). */
export function detectServerProvider(env: Env = process.env): LlmProviderId | null {
  const explicit = envVal(env, 'LLM_PROVIDER');
  if (isProviderId(explicit) && envKeyFor(explicit, env)) return explicit;
  if (envVal(env, 'OPENAI_BASE_URL')) return 'openai-compatible';
  if (envVal(env, 'GEMINI_API_KEY', 'GOOGLE_GENERATIVE_AI_API_KEY')) return 'google';
  if (envVal(env, 'OPENAI_API_KEY')) return 'openai';
  if (envVal(env, 'ANTHROPIC_API_KEY')) return 'anthropic';
  return null;
}

export function hasServerLlmKey(env: Env = process.env): boolean {
  return detectServerProvider(env) !== null;
}

function inferProviderFromKey(key: string): LlmProviderId | null {
  if (key.startsWith('sk-ant-')) return 'anthropic';
  if (key.startsWith('AIza')) return 'google';
  if (key.startsWith('sk-')) return 'openai';
  return null;
}

const MODEL_RE = /^[\w.:/@-]{1,120}$/;

/**
 * Resolve provider / model / key from BYOK headers (x-llm-api-key, x-llm-provider, x-llm-model,
 * x-llm-base-url) or the server environment. BYOK keys live only in this request's memory.
 */
export function resolveLlmConfig(headers: Headers, env: Env = process.env): LlmResolution {
  const byokKey = headers.get('x-llm-api-key')?.trim() || '';
  const headerProvider = headers.get('x-llm-provider')?.trim() || '';
  const headerModel = headers.get('x-llm-model')?.trim() || '';
  const headerBaseUrl = headers.get('x-llm-base-url')?.trim() || '';

  if (headerProvider && !isProviderId(headerProvider)) {
    return {
      ok: false,
      status: 400,
      error: 'invalid_provider',
      message: `Unsupported x-llm-provider "${headerProvider}". Use one of: ${SUPPORTED_PROVIDERS.map((p) => p.id).join(', ')}.`,
    };
  }
  if (headerModel && !MODEL_RE.test(headerModel)) {
    return { ok: false, status: 400, error: 'invalid_model', message: 'Invalid x-llm-model value.' };
  }

  if (byokKey) {
    if (byokKey.length > 400 || /\s/.test(byokKey)) {
      return { ok: false, status: 400, error: 'invalid_api_key', message: 'Malformed x-llm-api-key header.' };
    }
    const provider = (headerProvider as LlmProviderId) || inferProviderFromKey(byokKey);
    if (!provider) {
      return {
        ok: false,
        status: 400,
        error: 'provider_required',
        message: 'Could not infer the provider from your key — set x-llm-provider (Settings → AI 模型).',
      };
    }
    let baseURL: string | undefined;
    if (provider === 'openai-compatible') {
      baseURL = sanitizeEndpointOverride(headerBaseUrl);
      if (!baseURL) {
        return {
          ok: false,
          status: 400,
          error: 'base_url_required',
          message: 'OpenAI-compatible BYOK needs a public https Base URL (x-llm-base-url).',
        };
      }
    }
    return {
      ok: true,
      config: { provider, model: headerModel || DEFAULT_MODEL[provider], apiKey: byokKey, baseURL, source: 'byok' },
    };
  }

  // No BYOK → server .env
  const provider = (headerProvider && envKeyFor(headerProvider as LlmProviderId, env) ? (headerProvider as LlmProviderId) : null) ?? detectServerProvider(env);
  if (!provider) {
    return {
      ok: false,
      status: 401,
      error: 'missing_llm_key',
      message:
        'No LLM API key configured. Add GEMINI_API_KEY / OPENAI_API_KEY / ANTHROPIC_API_KEY (or OPENAI_BASE_URL for Ollama) to .env, or enter your own key in Settings (BYOK).',
    };
  }
  const apiKey = envKeyFor(provider, env)!;
  const model =
    headerModel || (envVal(env, 'LLM_PROVIDER') === provider || !envVal(env, 'LLM_PROVIDER') ? envVal(env, 'LLM_MODEL') : undefined) || DEFAULT_MODEL[provider];
  return {
    ok: true,
    config: {
      provider,
      model,
      apiKey,
      baseURL: provider === 'openai-compatible' ? envVal(env, 'OPENAI_BASE_URL') : undefined,
      source: 'env',
    },
  };
}

/** Build a Vercel AI SDK LanguageModel for the resolved configuration. */
export function createLanguageModel(cfg: ResolvedLlmConfig): LanguageModel {
  switch (cfg.provider) {
    case 'google':
      return createGoogleGenerativeAI({ apiKey: cfg.apiKey, ...(cfg.baseURL ? { baseURL: cfg.baseURL } : {}) })(cfg.model);
    case 'openai':
      return createOpenAI({ apiKey: cfg.apiKey, ...(cfg.baseURL ? { baseURL: cfg.baseURL } : {}) })(cfg.model);
    case 'anthropic':
      return createAnthropic({ apiKey: cfg.apiKey, ...(cfg.baseURL ? { baseURL: cfg.baseURL } : {}) })(cfg.model);
    case 'openai-compatible':
      // Chat Completions API is what Ollama / DeepSeek / OpenRouter implement.
      return createOpenAI({ apiKey: cfg.apiKey, baseURL: cfg.baseURL, name: 'openai-compatible' }).chat(cfg.model);
  }
}
