/**
 * Open geospatial endpoint configuration. Every upstream is overridable via env so deployments
 * can point at self-hosted Docker containers (Overpass / Photon / Valhalla / OSRM).
 */

function env(name: string): string | undefined {
  const v = typeof process !== 'undefined' ? process.env[name] : undefined;
  return v && v.trim() ? v.trim() : undefined;
}

function list(name: string): string[] | undefined {
  const v = env(name);
  return v ? v.split(/[\s,]+/).filter(Boolean) : undefined;
}

export const DEFAULT_OVERPASS_URL = 'https://overpass-api.de/api/interpreter';
/** Public Overpass mirrors tried in order when the primary is busy / unreachable. */
export const DEFAULT_OVERPASS_MIRRORS = [
  'https://overpass.kumi.systems/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
];
export const DEFAULT_PHOTON_URL = 'https://photon.komoot.io/api';
export const DEFAULT_NOMINATIM_URL = 'https://nominatim.openstreetmap.org';
export const DEFAULT_VALHALLA_URL = 'https://valhalla1.openstreetmap.de';
/** FOSSGIS OSRM: per-profile instances (foot / bike / car). */
export const DEFAULT_OSRM_FOSSGIS = 'https://routing.openstreetmap.de';

export function overpassEndpoints(override?: string): string[] {
  const primary = override || env('OVERPASS_URL') || DEFAULT_OVERPASS_URL;
  const mirrors = list('OVERPASS_MIRROR_URLS') ?? DEFAULT_OVERPASS_MIRRORS;
  return Array.from(new Set([primary, ...mirrors]));
}

export function photonEndpoint(override?: string): string {
  return (override || env('PHOTON_URL') || DEFAULT_PHOTON_URL).replace(/\/+$/, '');
}

export function nominatimEndpoint(): string {
  return (env('NOMINATIM_URL') || DEFAULT_NOMINATIM_URL).replace(/\/+$/, '').replace(/\/search$/, '');
}

/** Valhalla base URL (accepts values ending in /route or /optimized_route too). */
export function valhallaEndpoint(override?: string): string {
  return (override || env('VALHALLA_URL') || DEFAULT_VALHALLA_URL)
    .replace(/\/+$/, '')
    .replace(/\/(route|optimized_route)$/, '');
}

export type OsrmProfile = 'foot' | 'bike' | 'driving';

/** Returns an OSRM base URL ending in `/route/v1/<profile>` style prefix (without service). */
export function osrmBase(profile: OsrmProfile): { base: string; profilePath: string } {
  const custom = env('OSRM_URL');
  if (custom) return { base: custom.replace(/\/+$/, ''), profilePath: profile };
  const instance = profile === 'foot' ? 'routed-foot' : profile === 'bike' ? 'routed-bike' : 'routed-car';
  return { base: `${DEFAULT_OSRM_FOSSGIS}/${instance}`, profilePath: 'driving' };
}

/**
 * Validate a client-supplied endpoint override (Settings → custom endpoints).
 * Only https URLs to public hostnames are accepted, to avoid SSRF into private networks.
 */
export function sanitizeEndpointOverride(raw: string | null | undefined): string | undefined {
  if (!raw) return undefined;
  if (env('ALLOW_CLIENT_ENDPOINT_OVERRIDES') === 'false') return undefined;
  try {
    const u = new URL(raw.trim());
    if (u.protocol !== 'https:') return undefined;
    const host = u.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      /^\d+\.\d+\.\d+\.\d+$/.test(host) ||
      host.includes(':')
    ) {
      return undefined;
    }
    u.hash = '';
    return u.toString().replace(/\/+$/, '');
  } catch {
    return undefined;
  }
}
