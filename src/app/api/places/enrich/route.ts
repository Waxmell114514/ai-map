import { NextResponse, type NextRequest } from 'next/server';
import { fetchWikipediaSummary, parseWikipediaTag, wikidataToWikipediaTag } from '@/lib/geo/wikipedia';
import { checkRateLimit, clientIp } from '@/lib/security/rate-limit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * GET /api/places/enrich?wikipedia=en:Senso-ji   (alias: ?tag=en:Senso-ji)
 * GET /api/places/enrich?wikidata=Q615183&lang=zh
 * → { title, summary, thumbnail, url, lang }
 */
export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const wikipedia = sp.get('wikipedia') ?? sp.get('tag');
  const wikidata = sp.get('wikidata');
  const lang = (sp.get('lang') ?? 'en').toLowerCase().split(/[-_]/)[0];

  if (!wikipedia && !wikidata) {
    return NextResponse.json(
      { error: 'missing_params', message: 'Provide ?wikipedia=<lang>:<Title> (or ?tag=) or ?wikidata=Q<id>.' },
      { status: 400 }
    );
  }
  if (wikipedia && !parseWikipediaTag(wikipedia)) {
    return NextResponse.json({ error: 'invalid_params', message: 'Invalid wikipedia tag.' }, { status: 400 });
  }
  if (!wikipedia && wikidata && !/^Q\d{1,12}$/.test(wikidata)) {
    return NextResponse.json({ error: 'invalid_params', message: 'Invalid wikidata id.' }, { status: 400 });
  }

  const limit = checkRateLimit(`enrich:${clientIp(req)}`, { limit: 60, windowMs: 60_000 });
  if (!limit.ok) {
    return NextResponse.json(
      { error: 'rate_limited', message: 'Too many requests.' },
      { status: 429, headers: { 'Retry-After': String(Math.ceil(limit.retryAfterMs / 1000)) } }
    );
  }

  try {
    let tag = wikipedia;
    if (!tag && wikidata) tag = await wikidataToWikipediaTag(wikidata, lang);
    if (!tag) return NextResponse.json({ error: 'not_found', message: 'No Wikipedia article linked.' }, { status: 404 });
    const summary = await fetchWikipediaSummary(tag);
    if (!summary) return NextResponse.json({ error: 'not_found', message: 'Wikipedia page not found.' }, { status: 404 });
    return NextResponse.json(summary, {
      headers: { 'Cache-Control': 'public, max-age=3600, s-maxage=86400, stale-while-revalidate=86400' },
    });
  } catch (err) {
    return NextResponse.json(
      { error: 'upstream_error', message: err instanceof Error ? err.message : 'Enrichment failed' },
      { status: 502 }
    );
  }
}
