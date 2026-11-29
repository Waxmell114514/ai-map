/**
 * Server-side LRU cache with per-entry TTL + polite per-host throttle for public OSM servers.
 * ODbL lets us cache search/route results; this keeps us friendly to community infrastructure.
 */

interface Entry<V> {
  value: V;
  expiresAt: number;
}

export class LruCache<V> {
  private map = new Map<string, Entry<V>>();

  constructor(
    private readonly maxEntries: number,
    private readonly defaultTtlMs: number
  ) {}

  get(key: string): V | undefined {
    const e = this.map.get(key);
    if (!e) return undefined;
    if (e.expiresAt <= Date.now()) {
      this.map.delete(key);
      return undefined;
    }
    // refresh recency
    this.map.delete(key);
    this.map.set(key, e);
    return e.value;
  }

  set(key: string, value: V, ttlMs = this.defaultTtlMs): void {
    if (this.map.has(key)) this.map.delete(key);
    this.map.set(key, { value, expiresAt: Date.now() + ttlMs });
    while (this.map.size > this.maxEntries) {
      const oldest = this.map.keys().next().value;
      if (oldest === undefined) break;
      this.map.delete(oldest);
    }
  }

  delete(key: string): void {
    this.map.delete(key);
  }

  clear(): void {
    this.map.clear();
  }

  get size(): number {
    return this.map.size;
  }
}

const HOUR = 60 * 60 * 1000;

export const CACHE_TTL = {
  overpass: 6 * HOUR,
  photon: 24 * HOUR,
  route: 12 * HOUR,
  wikipedia: 24 * HOUR,
} as const;

// Survive Next.js dev hot-reloads by parking caches on globalThis.
const g = globalThis as unknown as { __aiMapCaches?: Record<string, LruCache<unknown>> };
g.__aiMapCaches ??= {};

export function getCache<V>(name: keyof typeof CACHE_TTL, maxEntries = 500): LruCache<V> {
  const store = g.__aiMapCaches!;
  if (!store[name]) store[name] = new LruCache<unknown>(maxEntries, CACHE_TTL[name]);
  return store[name] as LruCache<V>;
}

/** Round a coordinate to 3 decimals (~110 m grid) for cache keys. */
export function gridRound(n: number, decimals = 3): number {
  const f = 10 ** decimals;
  return Math.round(n * f) / f;
}

export function cacheKey(parts: Record<string, unknown>): string {
  const sorted = Object.keys(parts)
    .sort()
    .map((k) => [k, parts[k]]);
  return JSON.stringify(sorted);
}

/* ---------- Polite throttle ---------- */

const lastHit = new Map<string, Promise<void>>();

/** Serialize requests per host with a minimum spacing (e.g. Nominatim's 1 req/s policy). */
export async function politeThrottle(host: string, minIntervalMs: number): Promise<void> {
  const prev = lastHit.get(host) ?? Promise.resolve();
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  lastHit.set(host, prev.then(() => gate));
  await prev;
  setTimeout(release, minIntervalMs);
}

/* ---------- Fetch helpers ---------- */

export const USER_AGENT = 'ai-map/1.0 (https://github.com/Waxmell114514/ai-map)';

export class UpstreamError extends Error {
  constructor(
    message: string,
    readonly status?: number,
    readonly endpoint?: string
  ) {
    super(message);
    this.name = 'UpstreamError';
  }
}

/** fetch() with an AbortController timeout and descriptive identifying headers. */
export async function fetchWithTimeout(
  url: string,
  init: RequestInit & { timeoutMs?: number } = {}
): Promise<Response> {
  const { timeoutMs = 8000, headers, signal, ...rest } = init;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(new Error(`Timeout after ${timeoutMs}ms`)), timeoutMs);
  const onAbort = () => ctrl.abort(signal?.reason);
  signal?.addEventListener('abort', onAbort, { once: true });
  try {
    return await fetch(url, {
      ...rest,
      signal: ctrl.signal,
      headers: { 'User-Agent': USER_AGENT, Accept: 'application/json', ...(headers as Record<string, string>) },
      cache: 'no-store',
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new UpstreamError(`${new URL(url).host}: ${msg}`, undefined, url);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}
