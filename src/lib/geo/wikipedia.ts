import { CACHE_TTL, UpstreamError, fetchWithTimeout, getCache, USER_AGENT } from './cache';

export interface WikipediaSummary {
  title: string;
  summary: string;
  thumbnail: string | null;
  url: string | null;
  lang: string;
  description?: string;
}

const LANG_RE = /^[a-z]{2,3}(?:-[a-z]{2,8})?$/i;

/** Parse an OSM `wikipedia=*` tag value ("en:Senso-ji") into language + title. */
export function parseWikipediaTag(tag: string | null | undefined, defaultLang = 'en'): { lang: string; title: string } | null {
  if (!tag) return null;
  const v = tag.trim();
  if (!v || v.length > 300) return null;
  const m = /^([a-z]{2,3}(?:-[a-z]{2,8})?):(.+)$/i.exec(v);
  const lang = (m ? m[1] : defaultLang).toLowerCase();
  const title = (m ? m[2] : v).trim();
  if (!LANG_RE.test(lang) || !title) return null;
  return { lang, title };
}

/** Fetch a Wikipedia REST page summary (24h cache). Returns null when the page doesn't exist. */
export async function fetchWikipediaSummary(tag: string, opts: { signal?: AbortSignal } = {}): Promise<WikipediaSummary | null> {
  const parsed = parseWikipediaTag(tag);
  if (!parsed) throw new Error(`Invalid wikipedia tag: ${tag}`);
  const cacheKey = `${parsed.lang}:${parsed.title}`;
  const cache = getCache<WikipediaSummary | null>('wikipedia');
  const hit = cache.get(cacheKey);
  if (hit !== undefined) return hit;

  const title = encodeURIComponent(parsed.title.replace(/ /g, '_'));
  const url = `https://${parsed.lang}.wikipedia.org/api/rest_v1/page/summary/${title}?redirect=true`;
  const res = await fetchWithTimeout(url, { timeoutMs: 6000, signal: opts.signal, headers: { 'User-Agent': USER_AGENT } });
  if (res.status === 404) {
    cache.set(cacheKey, null, CACHE_TTL.wikipedia);
    return null;
  }
  if (!res.ok) throw new UpstreamError(`Wikipedia HTTP ${res.status}`, res.status, url);
  const json = (await res.json()) as {
    title?: string;
    extract?: string;
    description?: string;
    thumbnail?: { source?: string };
    content_urls?: { desktop?: { page?: string }; mobile?: { page?: string } };
    type?: string;
  };
  const summary: WikipediaSummary = {
    title: json.title ?? parsed.title,
    summary: (json.extract ?? '').slice(0, 1200),
    thumbnail: json.thumbnail?.source ?? null,
    url: json.content_urls?.mobile?.page ?? json.content_urls?.desktop?.page ?? null,
    lang: parsed.lang,
    description: json.description,
  };
  cache.set(cacheKey, summary, CACHE_TTL.wikipedia);
  return summary;
}

/** Resolve a Wikidata QID to a Wikipedia tag in the preferred language (falls back to en). */
export async function wikidataToWikipediaTag(qid: string, preferredLang = 'en', opts: { signal?: AbortSignal } = {}): Promise<string | null> {
  if (!/^Q\d{1,12}$/.test(qid)) throw new Error(`Invalid Wikidata id: ${qid}`);
  const cache = getCache<string | null>('wikipedia');
  const key = `wd:${qid}:${preferredLang}`;
  const hit = cache.get(key);
  if (hit !== undefined) return hit;

  const url = `https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${qid}&props=sitelinks&format=json`;
  const res = await fetchWithTimeout(url, { timeoutMs: 6000, signal: opts.signal, headers: { 'User-Agent': USER_AGENT } });
  if (!res.ok) throw new UpstreamError(`Wikidata HTTP ${res.status}`, res.status, url);
  const json = (await res.json()) as { entities?: Record<string, { sitelinks?: Record<string, { title: string }> }> };
  const links = json.entities?.[qid]?.sitelinks ?? {};
  const langs = Array.from(new Set([preferredLang, 'en', 'ja', 'zh']));
  let tag: string | null = null;
  for (const l of langs) {
    const link = links[`${l.replace('-', '_')}wiki`];
    if (link) {
      tag = `${l}:${link.title}`;
      break;
    }
  }
  cache.set(key, tag, CACHE_TTL.wikipedia);
  return tag;
}
