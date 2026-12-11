export interface LatLng {
  lat: number;
  lng: number;
}

export interface ViewportBounds {
  north: number;
  south: number;
  east: number;
  west: number;
}

export type TravelMode = 'pedestrian' | 'bicycle' | 'auto';

export interface UserLocation {
  lat: number;
  lng: number;
  accuracyMeters: number;
  timestamp: number;
}

export interface ViewportState {
  center: LatLng;
  bounds: ViewportBounds;
  zoom: number;
}

export interface SpatialContextLayer {
  id: string;
  name: string;
  visible: boolean;
  pinCount: number;
  pins: Array<{
    placeId: string;
    name: string;
    location: LatLng;
    order?: number;
  }>;
  hasRoute: boolean;
  travelMode?: TravelMode;
}

export interface SpatialContext {
  userLocation: UserLocation | null;
  viewport: ViewportState;
  /** True when viewport center is > 1.5km from userLocation */
  isViewingRemoteArea: boolean;
  layers: SpatialContextLayer[];
  locale: string;
  localTimeIso: string;
}
