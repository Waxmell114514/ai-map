import type { TravelMode } from '@/types/spatial';

type Pt = { lat: number; lng: number };

function c(n: number): string {
  return String(Number(n.toFixed(6)));
}

function ll(p: Pt): string {
  return `${c(p.lat)},${c(p.lng)}`;
}

const GOOGLE_MODE: Record<TravelMode | 'transit', string> = {
  pedestrian: 'walking',
  bicycle: 'bicycling',
  auto: 'driving',
  transit: 'transit',
};

/** Apple Maps legacy URL scheme: d = driving, w = walking, r = transit (no cycling flag; walking is closest). */
const APPLE_MODE: Record<TravelMode | 'transit', string> = {
  pedestrian: 'w',
  bicycle: 'w',
  auto: 'd',
  transit: 'r',
};

/** Google Maps turn-by-turn navigation to a single destination. */
export function buildGoogleMapsNavUrl(
  pin: { lat: number; lng: number; name?: string },
  travelMode: TravelMode | 'transit' = 'pedestrian'
): string {
  return `https://www.google.com/maps/dir/?api=1&destination=${ll(pin)}&travelmode=${GOOGLE_MODE[travelMode] ?? 'walking'}`;
}

/** Google Maps place search (handy for checking live reviews / photos). */
export function buildGoogleMapsSearchUrl(pin: { lat: number; lng: number; name: string }): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(pin.name)}%20${ll(pin)}`;
}

/** Google Maps multi-stop route: first = origin, last = destination, rest = waypoints. */
export function buildGoogleMapsMultiStopUrl(stops: Array<{ lat: number; lng: number }>, travelMode: TravelMode = 'pedestrian'): string {
  if (stops.length === 0) return 'https://www.google.com/maps/';
  if (stops.length === 1) return buildGoogleMapsNavUrl(stops[0], travelMode);
  const origin = stops[0];
  const destination = stops[stops.length - 1];
  const waypoints = stops.slice(1, -1);
  let url = `https://www.google.com/maps/dir/?api=1&origin=${ll(origin)}&destination=${ll(destination)}`;
  if (waypoints.length) url += `&waypoints=${waypoints.map(ll).join('%7C')}`;
  return `${url}&travelmode=${GOOGLE_MODE[travelMode] ?? 'walking'}`;
}

export function buildAppleMapsNavUrl(
  pin: { lat: number; lng: number; name?: string },
  travelMode: TravelMode | 'transit' = 'pedestrian'
): string {
  let url = `https://maps.apple.com/?daddr=${ll(pin)}`;
  if (pin.name) url += `&q=${encodeURIComponent(pin.name)}`;
  return `${url}&dirflg=${APPLE_MODE[travelMode] ?? 'w'}`;
}

/** RFC 5870 geo: URI — opens Organic Maps / OsmAnd / system maps on mobile. */
export function buildGeoUri(pin: { lat: number; lng: number; name?: string }): string {
  const base = `geo:${ll(pin)}`;
  return pin.name ? `${base}?q=${ll(pin)}(${encodeURIComponent(pin.name)})` : base;
}

/** https://www.openstreetmap.org/{node|way|relation}/{id} from a canonical placeId. */
export function buildOsmUrl(placeId: string, fallback?: Pt): string {
  const m = /^osm:(node|way|relation)\/(\d+)$/.exec(placeId);
  if (m) return `https://www.openstreetmap.org/${m[1]}/${m[2]}`;
  if (fallback) return `https://www.openstreetmap.org/?mlat=${c(fallback.lat)}&mlon=${c(fallback.lng)}#map=18/${ll(fallback).replace(',', '/')}`;
  return 'https://www.openstreetmap.org/';
}
