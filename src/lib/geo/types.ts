import type { MapPin, MapRoute } from '@/types/canvas';
import type { LatLng, TravelMode, ViewportBounds } from '@/types/spatial';

/** A place returned by a GeoProvider, verified against OSM data (never LLM-generated). */
export interface VerifiedPlace extends MapPin {
  distanceMeters?: number;
  hasWikipedia: boolean;
  /** Notability / tag-richness score used for ranking */
  score?: number;
  source: 'overpass' | 'photon' | 'nominatim';
}

export type PoiCategory =
  | 'food'
  | 'cafe'
  | 'bar'
  | 'attraction'
  | 'museum'
  | 'park'
  | 'shopping'
  | 'convenience'
  | 'transit_station'
  | 'hotel'
  | 'custom';

export interface NearbySearchParams {
  category: PoiCategory | string;
  cuisineOrKeyword?: string;
  center?: LatLng;
  bounds?: ViewportBounds;
  radiusMeters?: number;
  maxResults?: number;
  limit?: number;
  openNowOnly?: boolean;
  /** Client wall-clock time for opening_hours evaluation */
  localTimeIso?: string;
  locale?: string;
  /** Optional validated endpoint override */
  overpassUrl?: string;
  signal?: AbortSignal;
}

export interface PlaceSearchParams {
  query: string;
  limit?: number;
  bias?: LatLng;
  biasBounds?: ViewportBounds;
  locale?: string;
  localTimeIso?: string;
  photonUrl?: string;
  signal?: AbortSignal;
}

export interface RouteWaypoint {
  placeId: string;
  lat: number;
  lng: number;
}

export interface RouteParams {
  waypoints: RouteWaypoint[];
  travelMode?: TravelMode;
  optimizeWaypointOrder?: boolean;
  valhallaUrl?: string;
  language?: string;
  signal?: AbortSignal;
}

/** Provider-agnostic GeoProvider interface (Overpass / Photon / Valhalla are the default impls). */
export interface GeoProvider {
  searchNearbyPois(params: NearbySearchParams): Promise<VerifiedPlace[]>;
  searchPlaces(params: PlaceSearchParams): Promise<VerifiedPlace[]>;
  computeRoute(params: RouteParams): Promise<MapRoute>;
}
