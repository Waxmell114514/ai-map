import type { LatLng } from '@/types/spatial';
import { CACHE_TTL, UpstreamError, cacheKey, fetchWithTimeout, getCache, gridRound, politeThrottle, USER_AGENT } from './cache';
import { nominatimEndpoint, photonEndpoint } from './endpoints';
import { evaluateOpenNow, wallClockDate } from './opening-hours';
import { osmPlaceId, tagsToPlace, type OsmTags } from './osm-tags';
import type { PlaceSearchParams, VerifiedPlace } from './types';
import { haversineMeters } from '@/lib/spatial/geo-math';

const PHOTON_TIMEOUT_MS = 6000;
const NOMINATIM_TIMEOUT_MS = 8000;
/** Photon only ships a few UI languages; others fall back to the default (local) names. */
const PHOTON_LANGS = new Set(['en', 'de', 'fr', 'it']);

interface PhotonFeature {
  geometry?: { type: string; coordinates?: [number, number] };
  properties?: {
    osm_type?: string;
    osm_id?: number;
    osm_key?: string;
    osm_value?: string;
    name?: string;
    street?: string;
    housenumber?: string;
    postcode?: string;
    city?: string;
    district?: string;
    locality?: string;
    state?: string;
    country?: string;
    type?: string;
    extra?: Record<string, string>;
  };
}

interface NominatimResult {
  osm_type?: string;
  osm_id?: number;
  lat?: string;
  lon?: string;
  name?: string;
  display_name?: string;
  category?: string;
  type?: string;
  importance?: number;
  extratags?: Record<string, string> | null;
  namedetails?: Record<string, string> | null;
}

function lang(locale?: string): string {
  return (locale || 'en').toLowerCase().split(/[-_]/)[0];
}

async function searchPhoton(p: PlaceSearchParams, limit: number): Promise<VerifiedPlace[]> {
  const url = new URL(photonEndpoint(p.photonUrl));
  url.searchParams.set('q', p.query);
  url.searchParams.set('limit', String(limit));
  const l = lang(p.locale);
  if (PHOTON_LANGS.has(l)) url.searchParams.set('lang', l);
  if (p.bias) {
    url.searchParams.set('lat', String(Number(p.bias.lat.toFixed(4))));
    url.searchParams.set('lon', String(Number(p.bias.lng.toFixed(4))));
  } else if (p.biasBounds) {
    const b = p.biasBounds;
    url.searchParams.set('lat', String(Number(((b.north + b.south) / 2).toFixed(4))));
    url.searchParams.set('lon', String(Number(((b.east + b.west) / 2).toFixed(4))));
  }

  const res = await fetchWithTimeout(url.toString(), {
    timeoutMs: PHOTON_TIMEOUT_MS,
    signal: p.signal,
    headers: { 'User-Agent': USER_AGENT },
  });
  if (!res.ok) throw new UpstreamError(`Photon HTTP ${res.status}`, res.status, url.host);
  const json = (await res.json()) as { features?: PhotonFeature[] };
  const out: VerifiedPlace[] = [];
  for (const f of json.features ?? []) {
    const props = f.properties ?? {};
    const coords = f.geometry?.coordinates;
    const placeId = props.osm_type && props.osm_id != null ? osmPlaceId(props.osm_type, props.osm_id) : null;
    if (!placeId || !coords || coords.length < 2) continue;
    const tags: OsmTags = {
      ...(props.extra ?? {}),
      name: props.name,
      'addr:street': props.street,
      'addr:housenumber': props.housenumber,
      'addr:city': props.city,
      'addr:suburb': props.district || props.locality,
      'addr:state': props.state,
    };
    if (props.osm_key && props.osm_value) tags[props.osm_key] = props.osm_value;
    const place = tagsToPlace(placeId, { lat: coords[1], lng: coords[0] }, tags, 'photon', p.locale);
    if (place) out.push(place);
  }
  return out;
}

async function searchNominatim(p: PlaceSearchParams & { bounded?: boolean }, limit: number): Promise<VerifiedPlace[]> {
  const base = nominatimEndpoint();
  const url = new URL(`${base}/search`);
  url.searchParams.set('q', p.query);
  url.searchParams.set('format', 'jsonv2');
  url.searchParams.set('limit', String(limit));
  if (p.bounded) url.searchParams.set('bounded', '1');
  url.searchParams.set('addressdetails', '0');
  url.searchParams.set('extratags', '1');
  url.searchParams.set('namedetails', '1');
  if (p.locale) url.searchParams.set('accept-language', p.locale);
  const b = p.biasBounds;
  if (b) {
    url.searchParams.set('viewbox', [b.west, b.north, b.east, b.south].map((n) => n.toFixed(5)).join(','));
  } else if (p.bias) {
    const d = 0.25;
    url.searchParams.set(
      'viewbox',
      [p.bias.lng - d, p.bias.lat + d, p.bias.lng + d, p.bias.lat - d].map((n) => n.toFixed(5)).join(',')
    );
  }

  // Nominatim usage policy: max 1 request / second.
  await politeThrottle(url.host, 1100);
  const res = await fetchWithTimeout(url.toString(), {
    timeoutMs: NOMINATIM_TIMEOUT_MS,
    signal: p.signal,
    headers: { 'User-Agent': USER_AGENT },
  });
  if (!res.ok) throw new UpstreamError(`Nominatim HTTP ${res.status}`, res.status, url.host);
  const rows = (await res.json()) as NominatimResult[];
  const out: VerifiedPlace[] = [];
  for (const r of Array.isArray(rows) ? rows : []) {
    const placeId = r.osm_type && r.osm_id != null ? osmPlaceId(r.osm_type, r.osm_id) : null;
    const lat = Number(r.lat);
    const lng = Number(r.lon);
    if (!placeId || !Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    const tags: OsmTags = {
      ...(r.extratags ?? {}),
      ...(r.namedetails ?? {}),
    };
    tags.name = tags.name || r.name || r.display_name?.split(',')[0];
    if (r.category && r.type) tags[r.category] = tags[r.category] ?? r.type;
    if (!tags['addr:full'] && r.display_name) tags['addr:full'] = r.display_name;
    const place = tagsToPlace(placeId, { lat, lng }, tags, 'nominatim', p.locale);
    if (place) out.push(place);
  }
  return out;
}

/**
 * Bounded Nominatim free-text search inside a bbox — used as a degraded (but still 100% OSM-verified)
 * fallback for category discovery when every Overpass endpoint is unavailable.
 */
export async function searchNominatimInBounds(p: {
  query: string;
  bounds: { north: number; south: number; east: number; west: number };
  limit?: number;
  locale?: string;
  signal?: AbortSignal;
}): Promise<VerifiedPlace[]> {
  return searchNominatim(
    { query: p.query, biasBounds: p.bounds, locale: p.locale, signal: p.signal, bounded: true },
    Math.min(40, Math.max(1, p.limit ?? 20))
  );
}

/**
 * Named place / landmark search: Photon first (fast, typo tolerant), Nominatim fallback.
 * Results are cached for 24h keyed on query + ~110 m bias grid.
 */
export async function searchPlaces(params: PlaceSearchParams): Promise<VerifiedPlace[]> {
  const query = (params.query ?? '').trim().slice(0, 200);
  if (!query) return [];
  const limit = Math.min(10, Math.max(1, Math.round(params.limit ?? 6)));
  const p: PlaceSearchParams = { ...params, query };
  const biasPt: LatLng | undefined =
    params.bias ??
    (params.biasBounds
      ? { lat: (params.biasBounds.north + params.biasBounds.south) / 2, lng: (params.biasBounds.east + params.biasBounds.west) / 2 }
      : undefined);

  const key = cacheKey({
    q: query.toLowerCase(),
    n: limit,
    lat: biasPt ? gridRound(biasPt.lat, 2) : null,
    lng: biasPt ? gridRound(biasPt.lng, 2) : null,
    l: lang(params.locale),
    e: params.photonUrl ?? '',
  });
  const cache = getCache<VerifiedPlace[]>('photon');
  let places = cache.get(key);

  if (!places) {
    const errors: string[] = [];
    try {
      places = await searchPhoton(p, limit);
    } catch (err) {
      if (params.signal?.aborted) throw err;
      errors.push(err instanceof Error ? err.message : String(err));
    }
    if (!places || places.length === 0) {
      try {
        places = await searchNominatim(p, limit);
      } catch (err) {
        if (params.signal?.aborted) throw err;
        errors.push(err instanceof Error ? err.message : String(err));
        if (!places) throw new UpstreamError(`Photon and Nominatim both failed: ${errors.join('; ')}`);
      }
    }
    // Deduplicate by placeId while preserving relevance order.
    const seen = new Set<string>();
    places = places.filter((pl) => (seen.has(pl.placeId) ? false : (seen.add(pl.placeId), true)));
    cache.set(key, places, CACHE_TTL.photon);
  }

  const at = wallClockDate(params.localTimeIso);
  return places.map((pl) => ({
    ...pl,
    openNow: evaluateOpenNow(pl.openingHoursRaw, at),
    distanceMeters: biasPt ? Math.round(haversineMeters(biasPt, pl.location)) : undefined,
  }));
}
