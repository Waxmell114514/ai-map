import type { LatLng, TravelMode } from './spatial';

export type { LatLng, TravelMode } from './spatial';

export const SCHEMA_VERSION = 1;

export interface Trip {
  id: string;
  title: string;
  activeLayerIds: string[];
  createdAt: string;
  updatedAt: string;
  schemaVersion: number;
}

export interface MapPin {
  id: string;
  placeId: string;
  name: string;
  localName?: string;
  location: LatLng;
  category: string;
  cuisine?: string;
  formattedAddress?: string;
  openingHoursRaw?: string;
  openNow?: boolean | null;
  website?: string;
  phone?: string;
  wikipediaTag?: string;
  wikidataId?: string;
  osmUrl: string;
  aiNote?: string;
  order?: number;
}

export interface RouteLeg {
  fromPlaceId: string;
  toPlaceId: string;
  distanceMeters: number;
  durationSeconds: number;
  summary?: string;
}

export interface MapRoute {
  id: string;
  travelMode: TravelMode;
  /** GeoJSON LineString coordinates: [lng, lat][] for direct MapLibre rendering */
  geometry: {
    type: 'LineString';
    coordinates: [number, number][];
  };
  totalDistanceMeters: number;
  totalDurationSeconds: number;
  orderedPlaceIds: string[];
  legs: RouteLeg[];
  /** Which engine produced the geometry */
  engine?: 'valhalla' | 'osrm';
}

export interface MapLayer {
  id: string;
  tripId: string;
  name: string;
  color: string;
  visible: boolean;
  pins: MapPin[];
  route?: MapRoute | null;
  createdAt: string;
  updatedAt: string;
  schemaVersion?: number;
}

export type ChatRole = 'user' | 'assistant' | 'system';

export interface ChatMessageRecord {
  id: string;
  tripId: string;
  role: ChatRole;
  /** Serialized AI SDK UIMessage parts */
  parts: unknown[];
  createdAt: string;
  updatedAt: string;
  schemaVersion: number;
}

export type FocusTarget =
  | { type: 'layer'; layerId: string }
  | { type: 'pin'; placeId: string; layerId?: string }
  | { type: 'user_location' };

/* ---------- Canvas operations ---------- */

/** Operations as emitted by the LLM: only references (placeId / routeId), never coordinates. */
export type RawCanvasOp =
  | { type: 'upsert_layer'; layerId?: string; name: string; color?: string; visible?: boolean }
  | {
      type: 'set_layer_pins';
      layerId: string;
      mode: 'replace' | 'append' | 'remove';
      pins: Array<{ placeId: string; aiNote?: string; order?: number }>;
    }
  | { type: 'set_layer_route'; layerId: string; routeId: string | null }
  | { type: 'toggle_layer'; layerId: string; visible: boolean }
  | { type: 'delete_layer'; layerId: string }
  | { type: 'focus_map'; target: FocusTarget };

/** Operations after server-side hydration: full verified MapPin / MapRoute objects. */
export type HydratedCanvasOp =
  | { type: 'upsert_layer'; layerId?: string; name: string; color?: string; visible?: boolean }
  | {
      type: 'set_layer_pins';
      layerId: string;
      mode: 'replace' | 'append' | 'remove';
      pins: MapPin[];
    }
  | { type: 'set_layer_route'; layerId: string; route: MapRoute | null }
  | { type: 'toggle_layer'; layerId: string; visible: boolean }
  | { type: 'delete_layer'; layerId: string }
  | { type: 'focus_map'; target: FocusTarget };

export type CanvasOpType = HydratedCanvasOp['type'];
