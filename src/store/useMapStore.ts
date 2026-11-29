'use client';

import { create } from 'zustand';
import type { FocusTarget, HydratedCanvasOp, MapLayer, MapPin, Trip } from '@/types/canvas';
import type { UserLocation, ViewportState } from '@/types/spatial';
import { applyCanvasOps } from '@/lib/canvas/reducer';
import type { MapStyleId } from '@/lib/map/styles';

export type GpsStatus = 'idle' | 'locating' | 'active' | 'denied' | 'unavailable';
export type SheetDetent = 'collapsed' | 'half' | 'expanded';

export const SHEET_DETENT_RATIO: Record<SheetDetent, number> = {
  collapsed: 0.16,
  half: 0.48,
  expanded: 0.88,
};

export type FocusRequestTarget =
  | FocusTarget
  | { type: 'bounds'; points: Array<{ lat: number; lng: number }> };

export interface FocusRequest {
  target: FocusRequestTarget;
  nonce: number;
}

export interface SelectedPin {
  layerId: string;
  placeId: string;
}

interface MapState {
  hydrated: boolean;
  trips: Trip[];
  activeTripId: string | null;
  layers: MapLayer[];

  userLocation: UserLocation | null;
  gpsStatus: GpsStatus;
  /** Whether the camera has auto-centered on the first GPS lock already */
  hasCenteredOnGps: boolean;
  viewport: ViewportState | null;

  sheetDetent: SheetDetent;
  sheetHeightPx: number;
  selectedPin: SelectedPin | null;
  focusRequest: FocusRequest | null;

  mapStyleId: MapStyleId;
  settingsOpen: boolean;
}

interface MapActions {
  setHydrated(trips: Trip[], activeTripId: string, layers: MapLayer[]): void;
  setTrips(trips: Trip[]): void;
  switchTrip(tripId: string, layers: MapLayer[]): void;

  applyOps(ops: HydratedCanvasOp[]): void;
  setLayerVisible(layerId: string, visible: boolean): void;
  setAllLayersVisible(visible: boolean): void;
  deleteLayer(layerId: string): void;

  setUserLocation(loc: UserLocation | null): void;
  setGpsStatus(status: GpsStatus): void;
  markCenteredOnGps(): void;
  setViewport(viewport: ViewportState): void;

  setSheetDetent(detent: SheetDetent): void;
  setSheetHeightPx(px: number): void;
  selectPin(sel: SelectedPin | null): void;
  requestFocus(target: FocusRequestTarget): void;

  setMapStyleId(id: MapStyleId): void;
  setSettingsOpen(open: boolean): void;
}

export type MapStore = MapState & MapActions;

let focusNonce = 0;

export const useMapStore = create<MapStore>()((set, get) => ({
  hydrated: false,
  trips: [],
  activeTripId: null,
  layers: [],

  userLocation: null,
  gpsStatus: 'idle',
  hasCenteredOnGps: false,
  viewport: null,

  sheetDetent: 'collapsed',
  sheetHeightPx: 0,
  selectedPin: null,
  focusRequest: null,

  mapStyleId: 'liberty',
  settingsOpen: false,

  setHydrated: (trips, activeTripId, layers) => set({ hydrated: true, trips, activeTripId, layers }),
  setTrips: (trips) => set({ trips }),
  switchTrip: (tripId, layers) => set({ activeTripId: tripId, layers, selectedPin: null }),

  applyOps: (ops) => {
    const { layers, activeTripId } = get();
    const result = applyCanvasOps(layers, ops, { tripId: activeTripId ?? undefined });
    const update: Partial<MapState> = { layers: result.layers };
    if (result.focusTarget) {
      update.focusRequest = { target: result.focusTarget, nonce: ++focusNonce };
    }
    const sel = get().selectedPin;
    if (sel) {
      const layer = result.layers.find((l) => l.id === sel.layerId);
      if (!layer || !layer.pins.some((p) => p.placeId === sel.placeId)) update.selectedPin = null;
    }
    set(update);
  },

  setLayerVisible: (layerId, visible) => get().applyOps([{ type: 'toggle_layer', layerId, visible }]),
  setAllLayersVisible: (visible) =>
    get().applyOps(get().layers.map((l) => ({ type: 'toggle_layer' as const, layerId: l.id, visible }))),
  deleteLayer: (layerId) => get().applyOps([{ type: 'delete_layer', layerId }]),

  setUserLocation: (userLocation) => set({ userLocation }),
  setGpsStatus: (gpsStatus) => set({ gpsStatus }),
  markCenteredOnGps: () => set({ hasCenteredOnGps: true }),
  setViewport: (viewport) => set({ viewport }),

  setSheetDetent: (sheetDetent) => set({ sheetDetent }),
  setSheetHeightPx: (sheetHeightPx) => set({ sheetHeightPx }),
  selectPin: (selectedPin) => set({ selectedPin }),
  requestFocus: (target) => set({ focusRequest: { target, nonce: ++focusNonce } }),

  setMapStyleId: (mapStyleId) => set({ mapStyleId }),
  setSettingsOpen: (settingsOpen) => set({ settingsOpen }),
}));

/** Look up the full pin for the current selection. */
export function selectSelectedPin(state: MapStore): { layer: MapLayer; pin: MapPin } | null {
  const sel = state.selectedPin;
  if (!sel) return null;
  const layer = state.layers.find((l) => l.id === sel.layerId);
  const pin = layer?.pins.find((p) => p.placeId === sel.placeId);
  return layer && pin ? { layer, pin } : null;
}
