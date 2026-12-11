import type { MapRoute, RouteLeg } from '@/types/canvas';
import type { TravelMode } from '@/types/spatial';
import { CACHE_TTL, UpstreamError, cacheKey, fetchWithTimeout, getCache, USER_AGENT } from './cache';
import { osrmBase, valhallaEndpoint, type OsrmProfile } from './endpoints';
import type { RouteParams, RouteWaypoint } from './types';
import { uuid } from '@/lib/id';

const VALHALLA_TIMEOUT_MS = 6000;
const OSRM_TIMEOUT_MS = 8000;
export const MAX_WAYPOINTS = 20;

/**
 * Decode a Valhalla / OSRM precision-6 encoded polyline into a GeoJSON LineString.
 * GeoJSON order is [lng, lat] — NOT [lat, lng].
 */
export function decodePolyline6ToGeoJson(encoded: string): { type: 'LineString'; coordinates: [number, number][] } {
  const coordinates: [number, number][] = [];
  const factor = 1e6;
  let index = 0;
  let lat = 0;
  let lng = 0;
  const len = encoded?.length ?? 0;

  const next = (): number | null => {
    let result = 0;
    let shift = 0;
    let byte: number;
    do {
      if (index >= len) return null;
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20 && shift < 35);
    return result & 1 ? ~(result >> 1) : result >> 1;
  };

  while (index < len) {
    const dLat = next();
    const dLng = next();
    if (dLat === null || dLng === null) break;
    lat += dLat;
    lng += dLng;
    coordinates.push([Number((lng / factor).toFixed(6)), Number((lat / factor).toFixed(6))]);
  }
  return { type: 'LineString', coordinates };
}

function appendCoords(target: [number, number][], coords: [number, number][]) {
  for (const c of coords) {
    const last = target[target.length - 1];
    if (last && last[0] === c[0] && last[1] === c[1]) continue;
    target.push(c);
  }
}

const VALHALLA_COSTING: Record<TravelMode, string> = { pedestrian: 'pedestrian', bicycle: 'bicycle', auto: 'auto' };
const OSRM_PROFILE: Record<TravelMode, OsrmProfile> = { pedestrian: 'foot', bicycle: 'bike', auto: 'driving' };

interface ValhallaLeg {
  shape: string;
  summary: { length: number; time: number };
}
interface ValhallaResponse {
  trip?: {
    legs?: ValhallaLeg[];
    summary?: { length: number; time: number };
    locations?: Array<{ original_index?: number }>;
    status?: number;
    status_message?: string;
  };
  error?: string;
  error_code?: number;
}

async function routeValhalla(
  waypoints: RouteWaypoint[],
  mode: TravelMode,
  optimize: boolean,
  p: RouteParams
): Promise<Omit<MapRoute, 'id'>> {
  const base = valhallaEndpoint(p.valhallaUrl);
  const service = optimize && waypoints.length > 2 ? 'optimized_route' : 'route';
  const body = {
    // `break` on every stop so Valhalla returns one leg per stop pair.
    locations: waypoints.map((w) => ({ lat: Number(w.lat.toFixed(6)), lon: Number(w.lng.toFixed(6)), type: 'break' })),
    costing: VALHALLA_COSTING[mode],
    units: 'kilometers',
    directions_type: 'none',
    ...(p.language ? { language: p.language } : {}),
  };

  const res = await fetchWithTimeout(`${base}/${service}`, {
    method: 'POST',
    timeoutMs: VALHALLA_TIMEOUT_MS,
    signal: p.signal,
    headers: { 'User-Agent': USER_AGENT, 'X-Client-Id': 'ai-map', 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const json = (await res.json().catch(() => ({}))) as ValhallaResponse;
  if (!res.ok || !json.trip?.legs?.length) {
    throw new UpstreamError(`Valhalla ${service} failed: HTTP ${res.status} ${json.error ?? ''}`.trim(), res.status, base);
  }

  // Optimized order: trip.locations[i].original_index maps visit order → input index.
  const order =
    service === 'optimized_route' && json.trip.locations?.every((l) => typeof l.original_index === 'number')
      ? json.trip.locations.map((l) => l.original_index as number)
      : waypoints.map((_, i) => i);
  const ordered = order.map((i) => waypoints[i]);

  const coordinates: [number, number][] = [];
  const legs: RouteLeg[] = json.trip.legs.map((leg, i) => {
    appendCoords(coordinates, decodePolyline6ToGeoJson(leg.shape).coordinates);
    return {
      fromPlaceId: ordered[i]?.placeId ?? '',
      toPlaceId: ordered[i + 1]?.placeId ?? '',
      distanceMeters: Math.round(leg.summary.length * 1000),
      durationSeconds: Math.round(leg.summary.time),
    };
  });

  return {
    travelMode: mode,
    geometry: { type: 'LineString', coordinates },
    totalDistanceMeters: legs.reduce((s, l) => s + l.distanceMeters, 0),
    totalDurationSeconds: legs.reduce((s, l) => s + l.durationSeconds, 0),
    orderedPlaceIds: ordered.map((w) => w.placeId),
    legs,
    engine: 'valhalla',
  };
}

interface OsrmResponse {
  code?: string;
  message?: string;
  routes?: Array<{ geometry: string; distance: number; duration: number; legs: Array<{ distance: number; duration: number }> }>;
  trips?: Array<{ geometry: string; distance: number; duration: number; legs: Array<{ distance: number; duration: number }> }>;
  waypoints?: Array<{ waypoint_index?: number }>;
}

/** Typical speeds used when an OSRM instance only supports a car profile. */
const FALLBACK_SPEED_MPS: Record<TravelMode, number> = { pedestrian: 1.3, bicycle: 4.2, auto: 0 };

async function routeOsrm(
  waypoints: RouteWaypoint[],
  mode: TravelMode,
  optimize: boolean,
  p: RouteParams
): Promise<Omit<MapRoute, 'id'>> {
  const { base, profilePath } = osrmBase(OSRM_PROFILE[mode]);
  const coords = waypoints.map((w) => `${w.lng.toFixed(6)},${w.lat.toFixed(6)}`).join(';');
  const useTrip = optimize && waypoints.length > 2;
  const url = useTrip
    ? `${base}/trip/v1/${profilePath}/${coords}?source=first&destination=last&roundtrip=false&overview=full&geometries=polyline6`
    : `${base}/route/v1/${profilePath}/${coords}?overview=full&geometries=polyline6&steps=false`;

  const res = await fetchWithTimeout(url, {
    timeoutMs: OSRM_TIMEOUT_MS,
    signal: p.signal,
    headers: { 'User-Agent': USER_AGENT, 'X-Client-Id': 'ai-map' },
  });
  const json = (await res.json().catch(() => ({}))) as OsrmResponse;
  const r = useTrip ? json.trips?.[0] : json.routes?.[0];
  if (!res.ok || json.code !== 'Ok' || !r) {
    throw new UpstreamError(`OSRM failed: HTTP ${res.status} ${json.code ?? ''} ${json.message ?? ''}`.trim(), res.status, base);
  }

  let ordered = waypoints;
  if (useTrip && json.waypoints?.every((w) => typeof w.waypoint_index === 'number')) {
    ordered = new Array(waypoints.length);
    json.waypoints.forEach((w, inputIdx) => (ordered[w.waypoint_index as number] = waypoints[inputIdx]));
  }

  const legs: RouteLeg[] = r.legs.map((leg, i) => ({
    fromPlaceId: ordered[i]?.placeId ?? '',
    toPlaceId: ordered[i + 1]?.placeId ?? '',
    distanceMeters: Math.round(leg.distance),
    durationSeconds: Math.round(
      // Custom OSRM_URL instances may only have a car profile; re-estimate time from distance.
      process.env.OSRM_URL && FALLBACK_SPEED_MPS[mode] ? leg.distance / FALLBACK_SPEED_MPS[mode] : leg.duration
    ),
  }));

  return {
    travelMode: mode,
    geometry: decodePolyline6ToGeoJson(r.geometry),
    totalDistanceMeters: legs.reduce((s, l) => s + l.distanceMeters, 0),
    totalDurationSeconds: legs.reduce((s, l) => s + l.durationSeconds, 0),
    orderedPlaceIds: ordered.map((w) => w.placeId),
    legs,
    engine: 'osrm',
  };
}

function validWaypoint(w: RouteWaypoint): boolean {
  return (
    !!w &&
    typeof w.placeId === 'string' &&
    Number.isFinite(w.lat) &&
    Number.isFinite(w.lng) &&
    Math.abs(w.lat) <= 90 &&
    Math.abs(w.lng) <= 180
  );
}

/**
 * Real multi-stop routing: Valhalla (/route or /optimized_route) with automatic OSRM fallback.
 * Returns a full MapRoute with GeoJSON [lng, lat] geometry and per-leg summaries (12h cache).
 */
export async function computeRoute(params: RouteParams): Promise<MapRoute> {
  const waypoints = (params.waypoints ?? []).filter(validWaypoint);
  if (waypoints.length < 2) throw new Error('computeRoute needs at least 2 valid waypoints');
  if (waypoints.length > MAX_WAYPOINTS) throw new Error(`computeRoute supports at most ${MAX_WAYPOINTS} waypoints`);
  const mode: TravelMode = params.travelMode && params.travelMode in VALHALLA_COSTING ? params.travelMode : 'pedestrian';
  const optimize = Boolean(params.optimizeWaypointOrder);

  const key = cacheKey({
    w: waypoints.map((w) => [w.placeId, w.lat.toFixed(5), w.lng.toFixed(5)]),
    m: mode,
    o: optimize,
    e: params.valhallaUrl ?? '',
  });
  const cache = getCache<Omit<MapRoute, 'id'>>('route');
  let route = cache.get(key);

  if (!route) {
    try {
      route = await routeValhalla(waypoints, mode, optimize, params);
    } catch (valhallaErr) {
      if (params.signal?.aborted) throw valhallaErr;
      try {
        route = await routeOsrm(waypoints, mode, optimize, params);
      } catch (osrmErr) {
        const a = valhallaErr instanceof Error ? valhallaErr.message : String(valhallaErr);
        const b = osrmErr instanceof Error ? osrmErr.message : String(osrmErr);
        throw new UpstreamError(`Routing failed (Valhalla: ${a}; OSRM fallback: ${b})`);
      }
    }
    if (route.geometry.coordinates.length < 2) throw new UpstreamError('Routing returned empty geometry');
    cache.set(key, route, CACHE_TTL.route);
  }

  return { id: `route_${uuid().slice(0, 8)}`, ...route };
}
