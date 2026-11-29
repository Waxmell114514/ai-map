import type { LatLng, ViewportBounds } from '@/types/spatial';
import { CACHE_TTL, UpstreamError, cacheKey, fetchWithTimeout, getCache, gridRound, USER_AGENT } from './cache';
import { overpassEndpoints } from './endpoints';
import { evaluateOpenNow, wallClockDate } from './opening-hours';
import { osmPlaceId, tagRichness, tagsToPlace, type OsmTags } from './osm-tags';
import { searchNominatimInBounds } from './photon';
import type { NearbySearchParams, VerifiedPlace } from './types';
import { haversineMeters } from '@/lib/spatial/geo-math';

export const OVERPASS_TIMEOUT_S = 12;
export const MAX_RADIUS_M = 10_000;
export const DEFAULT_RADIUS_M = 1200;
const MIN_RADIUS_M = 50;
const MAX_BBOX_SPAN_DEG = 0.35;
const OVERPASS_HTTP_TIMEOUT_MS = 10_000;
/** Overall budget across primary + mirrors before falling back to Nominatim. */
const OVERPASS_TOTAL_BUDGET_MS = 12_000;

/**
 * Category → safe Overpass tag filters. The LLM only picks a category key; it can never
 * write Overpass QL itself.
 */
const CATEGORY_FILTERS: Record<string, string[]> = {
  food: ['["amenity"~"^(restaurant|fast_food|food_court)$"]'],
  cafe: ['["amenity"="cafe"]'],
  bar: ['["amenity"~"^(bar|pub|biergarten)$"]'],
  attraction: [
    '["tourism"~"^(attraction|viewpoint|theme_park|zoo|aquarium)$"]',
    '["historic"~"^(monument|memorial|castle|ruins|archaeological_site|temple|shrine|building)$"]',
  ],
  museum: ['["tourism"~"^(museum|gallery)$"]'],
  park: ['["leisure"~"^(park|garden|nature_reserve)$"]'],
  shopping: ['["shop"~"^(mall|department_store|gift|books|clothes|electronics|shoes|cosmetics|variety_store|anime|games|toys|second_hand)$"]'],
  convenience: ['["shop"~"^(convenience|supermarket)$"]'],
  transit_station: ['["railway"~"^(station|halt)$"]', '["public_transport"="station"]'],
  hotel: ['["tourism"~"^(hotel|hostel|guest_house|motel|apartment)$"]'],
  custom: ['["amenity"]', '["shop"]', '["tourism"]', '["leisure"]', '["historic"]'],
};

export const SUPPORTED_CATEGORIES = Object.keys(CATEGORY_FILTERS);

/**
 * Sanitize a free-text cuisine/keyword filter so it can be embedded in an Overpass regex literal.
 * Keeps letters/numbers (any script), spaces, `_`, `-`, and `|` (alternation); strips everything
 * else — quotes, brackets, parentheses, semicolons, backslashes, newlines — so the value can never
 * break out of the string literal or inject extra QL statements.
 */
export function sanitizeKeyword(raw: string | undefined | null): string | undefined {
  if (!raw) return undefined;
  const cleaned = raw
    .normalize('NFKC')
    .replace(/[^\p{L}\p{N}\p{M} _|-]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .split('|')
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 6)
    .join('|')
    .slice(0, 80)
    .trim();
  return cleaned || undefined;
}

function num(n: number): string {
  return String(Number(n.toFixed(6)));
}

function finite(...ns: number[]): boolean {
  return ns.every((n) => typeof n === 'number' && Number.isFinite(n));
}

export function clampRadius(r: number | undefined): number {
  const v = typeof r === 'number' && Number.isFinite(r) ? r : DEFAULT_RADIUS_M;
  return Math.round(Math.min(MAX_RADIUS_M, Math.max(MIN_RADIUS_M, v)));
}

/** Shrink oversized viewports around their center so public servers aren't hammered. */
export function clampBounds(b: ViewportBounds): ViewportBounds {
  const clampLat = (v: number) => Math.max(-85, Math.min(85, v));
  const clampLng = (v: number) => Math.max(-180, Math.min(180, v));
  let { north, south, east, west } = b;
  if (south > north) [south, north] = [north, south];
  if (west > east) [west, east] = [east, west];
  const cLat = (north + south) / 2;
  const cLng = (east + west) / 2;
  const half = MAX_BBOX_SPAN_DEG / 2;
  if (north - south > MAX_BBOX_SPAN_DEG) {
    north = cLat + half;
    south = cLat - half;
  }
  if (east - west > MAX_BBOX_SPAN_DEG) {
    east = cLng + half;
    west = cLng - half;
  }
  return { north: clampLat(north), south: clampLat(south), east: clampLng(east), west: clampLng(west) };
}

export function buildOverpassQuery(params: {
  category: string;
  cuisineOrKeyword?: string;
  bounds?: { north: number; south: number; east: number; west: number };
  center?: { lat: number; lng: number };
  radiusMeters?: number;
  limit?: number;
}): string {
  const filters = CATEGORY_FILTERS[params.category] ?? CATEGORY_FILTERS.custom;
  const keyword = sanitizeKeyword(params.cuisineOrKeyword);

  let area: string;
  if (params.center && finite(params.center.lat, params.center.lng)) {
    const lat = Math.max(-90, Math.min(90, params.center.lat));
    const lng = Math.max(-180, Math.min(180, params.center.lng));
    area = `(around:${clampRadius(params.radiusMeters)},${num(lat)},${num(lng)})`;
  } else if (params.bounds && finite(params.bounds.north, params.bounds.south, params.bounds.east, params.bounds.west)) {
    const b = clampBounds(params.bounds);
    area = `(${num(b.south)},${num(b.west)},${num(b.north)},${num(b.east)})`;
  } else {
    throw new Error('buildOverpassQuery requires either center or bounds');
  }

  const limit = Math.min(60, Math.max(10, Math.round((params.limit ?? 15) * 3)));
  const statements: string[] = [];
  for (const f of filters) {
    if (keyword) {
      const kwFilters =
        params.category === 'food' || params.category === 'cafe' || params.category === 'bar'
          ? [`["cuisine"~"${keyword}",i]`, `["name"~"${keyword}",i]`]
          : [`["name"~"${keyword}",i]`];
      // For custom searches also match on the primary feature tag value (e.g. "onsen").
      if (params.category === 'custom') {
        const key = /\["(\w+)"\]/.exec(f)?.[1];
        if (key) kwFilters.push(`["${key}"~"${keyword}",i]`);
      }
      for (const kf of kwFilters) statements.push(`  nwr${f}["name"]${kf}${area}`);
    } else {
      statements.push(`  nwr${f}["name"]${area}`);
    }
  }

  return `[out:json][timeout:${OVERPASS_TIMEOUT_S}][maxsize:16777216];\n(\n${statements.join(';\n')};\n);\nout center tags ${limit};`;
}

interface OverpassElement {
  type: 'node' | 'way' | 'relation';
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: OsmTags;
}

async function runOverpass(query: string, endpointOverride?: string, signal?: AbortSignal): Promise<OverpassElement[]> {
  const endpoints = overpassEndpoints(endpointOverride);
  const errors: string[] = [];
  const deadline = Date.now() + OVERPASS_TOTAL_BUDGET_MS;
  for (const endpoint of endpoints) {
    const remaining = deadline - Date.now();
    if (remaining < 1500) {
      errors.push('overall Overpass time budget exhausted');
      break;
    }
    try {
      const res = await fetchWithTimeout(endpoint, {
        method: 'POST',
        timeoutMs: Math.min(OVERPASS_HTTP_TIMEOUT_MS, remaining),
        signal,
        headers: {
          'User-Agent': USER_AGENT,
          'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        },
        body: `data=${encodeURIComponent(query)}`,
      });
      if (!res.ok) {
        errors.push(`${new URL(endpoint).host} HTTP ${res.status}`);
        continue; // 429 / 504 / 5xx → try next mirror
      }
      const json = (await res.json()) as { elements?: OverpassElement[]; remark?: string };
      if (!Array.isArray(json.elements)) {
        errors.push(`${new URL(endpoint).host}: malformed response`);
        continue;
      }
      if (json.remark && /runtime error|timed out/i.test(json.remark) && json.elements.length === 0) {
        errors.push(`${new URL(endpoint).host}: ${json.remark.slice(0, 120)}`);
        continue;
      }
      return json.elements;
    } catch (err) {
      if (signal?.aborted) throw err;
      errors.push(err instanceof Error ? err.message : String(err));
    }
  }
  throw new UpstreamError(`All Overpass endpoints failed: ${errors.join('; ')}`);
}

function elementsToPlaces(elements: OverpassElement[], locale?: string): VerifiedPlace[] {
  const seen = new Set<string>();
  const out: VerifiedPlace[] = [];
  for (const el of elements) {
    const placeId = osmPlaceId(el.type, el.id);
    const loc = elementLocation(el);
    if (!placeId || !loc || !el.tags || seen.has(placeId)) continue;
    seen.add(placeId);
    const place = tagsToPlace(placeId, loc, el.tags, 'overpass', locale);
    if (!place) continue;
    place.score = (el.tags.wikipedia ? 3 : 0) + (el.tags.wikidata ? 2 : 0) + tagRichness(el.tags) * 0.5;
    out.push(place);
  }
  return out;
}

function elementLocation(el: OverpassElement): LatLng | null {
  const lat = el.lat ?? el.center?.lat;
  const lng = el.lon ?? el.center?.lon;
  return typeof lat === 'number' && typeof lng === 'number' ? { lat, lng } : null;
}

/**
 * Structured nearby / bounding-box POI discovery via Overpass (with mirror failover + 6h cache).
 * Results are deduplicated, opening_hours-evaluated, and ranked by notability & distance.
 */
export async function searchNearbyPois(params: NearbySearchParams): Promise<VerifiedPlace[]> {
  const maxResults = Math.min(15, Math.max(1, Math.round(params.maxResults ?? params.limit ?? 10)));
  const radius = clampRadius(params.radiusMeters);
  const center = params.center;
  const bounds = !center && params.bounds ? clampBounds(params.bounds) : undefined;
  if (!center && !bounds) throw new Error('searchNearbyPois requires center or bounds');

  const query = buildOverpassQuery({
    category: params.category,
    cuisineOrKeyword: params.cuisineOrKeyword,
    center,
    bounds,
    radiusMeters: radius,
    limit: maxResults,
  });

  const key = cacheKey({
    c: params.category,
    k: sanitizeKeyword(params.cuisineOrKeyword) ?? '',
    lat: center ? gridRound(center.lat) : null,
    lng: center ? gridRound(center.lng) : null,
    r: center ? radius : null,
    b: bounds ? [gridRound(bounds.south), gridRound(bounds.west), gridRound(bounds.north), gridRound(bounds.east)] : null,
    l: params.locale ?? '',
    e: params.overpassUrl ?? '',
  });
  const cache = getCache<VerifiedPlace[]>('overpass');
  let places = cache.get(key);

  if (!places) {
    try {
      const elements = await runOverpass(query, params.overpassUrl, params.signal);
      places = elementsToPlaces(elements, params.locale);
      cache.set(key, places, CACHE_TTL.overpass);
    } catch (err) {
      if (params.signal?.aborted) throw err;
      const fallback = await nominatimFallback(params, center, radius, bounds).catch(() => null);
      if (!fallback) throw err;
      places = fallback;
      // Cache degraded results only briefly so Overpass is retried soon.
      cache.set(key, places, 10 * 60 * 1000);
    }
  }

  // opening_hours are evaluated per request (never cached) against the traveller's local time.
  const at = wallClockDate(params.localTimeIso);
  const origin: LatLng = center ?? {
    lat: (bounds!.north + bounds!.south) / 2,
    lng: (bounds!.east + bounds!.west) / 2,
  };

  let ranked = places.map((p) => {
    const openNow = evaluateOpenNow(p.openingHoursRaw, at);
    const distanceMeters = Math.round(haversineMeters(origin, p.location));
    const openBonus = openNow === true ? 1 : openNow === false ? -2 : 0;
    // Each ~400 m (radius search) costs one notability point; bbox searches care less about distance.
    const distPenalty = distanceMeters / (center ? 400 : 1500);
    return { ...p, openNow, distanceMeters, score: (p.score ?? 0) + openBonus - distPenalty };
  });

  if (center) ranked = ranked.filter((p) => p.distanceMeters <= radius * 1.05);
  if (params.openNowOnly) {
    const open = ranked.filter((p) => p.openNow === true);
    ranked = open.length > 0 ? open : ranked.filter((p) => p.openNow !== false);
  }

  ranked.sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
  return ranked.slice(0, maxResults);
}

/** Search phrase per category for the Nominatim fallback. */
const NOMINATIM_PHRASE: Record<string, string> = {
  food: 'restaurant',
  cafe: 'cafe',
  bar: 'bar',
  attraction: 'attraction',
  museum: 'museum',
  park: 'park',
  shopping: 'shop',
  convenience: 'convenience store',
  transit_station: 'station',
  hotel: 'hotel',
  custom: '',
};

const CATEGORY_ACCEPT: Record<string, string[] | null> = {
  food: ['restaurant', 'fast_food'],
  cafe: ['cafe'],
  bar: ['bar', 'restaurant'],
  attraction: ['attraction'],
  museum: ['museum'],
  park: ['park'],
  shopping: ['shopping'],
  convenience: ['convenience'],
  transit_station: ['transit_station'],
  hotel: ['hotel'],
  custom: null,
};

/**
 * Degraded fallback when all Overpass endpoints are down: bounded Nominatim text search inside the
 * same area. Results are still real OSM objects (osm:node/... ids), just with less complete tags.
 */
async function nominatimFallback(
  params: NearbySearchParams,
  center: LatLng | undefined,
  radius: number,
  bounds: ViewportBounds | undefined
): Promise<VerifiedPlace[] | null> {
  const keyword = sanitizeKeyword(params.cuisineOrKeyword)?.split('|')[0];
  const query = keyword || NOMINATIM_PHRASE[params.category] || '';
  if (!query) return null;
  const box =
    bounds ??
    (center
      ? {
          north: center.lat + radius / 111_320,
          south: center.lat - radius / 111_320,
          east: center.lng + radius / (111_320 * Math.cos((center.lat * Math.PI) / 180)),
          west: center.lng - radius / (111_320 * Math.cos((center.lat * Math.PI) / 180)),
        }
      : null);
  if (!box) return null;
  const rows = await searchNominatimInBounds({ query, bounds: box, limit: 40, locale: params.locale, signal: params.signal });
  const accept = CATEGORY_ACCEPT[params.category] ?? null;
  return rows
    .filter((p) => !accept || accept.includes(p.category))
    .map((p) => ({ ...p, score: (p.hasWikipedia ? 3 : 0) + (p.openingHoursRaw ? 0.5 : 0) + (p.website ? 0.5 : 0) }));
}
