/**
 * Sliding-window in-memory IP rate limiter for public demo deployments.
 * (Per server instance; for multi-region deployments put a shared limiter in front.)
 */

interface Bucket {
  hits: number[];
}

const g = globalThis as unknown as { __aiMapRate?: Map<string, Bucket> };
const buckets: Map<string, Bucket> = (g.__aiMapRate ??= new Map());
let lastSweep = Date.now();

export interface RateLimitResult {
  ok: boolean;
  remaining: number;
  retryAfterMs: number;
}

export function checkRateLimit(key: string, opts: { limit: number; windowMs: number }): RateLimitResult {
  const now = Date.now();
  const cutoff = now - opts.windowMs;

  if (now - lastSweep > 60_000) {
    lastSweep = now;
    for (const [k, b] of buckets) {
      if (!b.hits.length || b.hits[b.hits.length - 1] < cutoff) buckets.delete(k);
    }
  }

  const bucket = buckets.get(key) ?? { hits: [] };
  bucket.hits = bucket.hits.filter((t) => t > cutoff);
  if (bucket.hits.length >= opts.limit) {
    buckets.set(key, bucket);
    return { ok: false, remaining: 0, retryAfterMs: Math.max(0, bucket.hits[0] + opts.windowMs - now) };
  }
  bucket.hits.push(now);
  buckets.set(key, bucket);
  return { ok: true, remaining: opts.limit - bucket.hits.length, retryAfterMs: 0 };
}

export function clientIp(req: { headers: Headers }): string {
  const fwd = req.headers.get('x-forwarded-for');
  if (fwd) return fwd.split(',')[0].trim();
  return req.headers.get('x-real-ip') ?? 'local';
}
