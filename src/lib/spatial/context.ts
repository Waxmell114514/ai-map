import type { MapLayer } from '@/types/canvas';
import type { SpatialContext, UserLocation, ViewportState } from '@/types/spatial';
import { REMOTE_AREA_THRESHOLD_M, haversineMeters } from './geo-math';

/** Local wall-clock ISO-8601 string with numeric UTC offset, e.g. 2026-11-29T12:00:00+09:00 */
export function localIsoWithOffset(date = new Date()): string {
  const pad = (n: number) => String(Math.trunc(Math.abs(n))).padStart(2, '0');
  const offsetMin = -date.getTimezoneOffset();
  const sign = offsetMin >= 0 ? '+' : '-';
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
    `T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}` +
    `${sign}${pad(offsetMin / 60)}:${pad(offsetMin % 60)}`
  );
}

export function computeIsRemote(userLocation: UserLocation | null, viewport: ViewportState | null): boolean {
  if (!userLocation || !viewport) return false;
  return haversineMeters(userLocation, viewport.center) > REMOTE_AREA_THRESHOLD_M;
}

export const FALLBACK_VIEWPORT: ViewportState = {
  // Asakusa, Tokyo — a friendly default when GPS is unavailable.
  center: { lat: 35.7148, lng: 139.7967 },
  bounds: { north: 35.7268, south: 35.7028, east: 139.8117, west: 139.7817 },
  zoom: 14,
};

export function buildSpatialContext(input: {
  userLocation: UserLocation | null;
  viewport: ViewportState | null;
  layers: MapLayer[];
  locale?: string;
  now?: Date;
}): SpatialContext {
  const viewport = input.viewport ?? FALLBACK_VIEWPORT;
  return {
    userLocation: input.userLocation,
    viewport,
    isViewingRemoteArea: computeIsRemote(input.userLocation, viewport),
    layers: input.layers.map((l) => ({
      id: l.id,
      name: l.name,
      visible: l.visible,
      pinCount: l.pins.length,
      pins: l.pins.map((p) => ({ placeId: p.placeId, name: p.name, location: p.location, order: p.order })),
      hasRoute: Boolean(l.route),
      travelMode: l.route?.travelMode,
    })),
    locale: input.locale ?? (typeof navigator !== 'undefined' ? navigator.language : 'zh-CN'),
    localTimeIso: localIsoWithOffset(input.now),
  };
}
