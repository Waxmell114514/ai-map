'use client';

import 'maplibre-gl/dist/maplibre-gl.css';
import { useCallback, useEffect, useMemo, useRef } from 'react';
import Map, { type MapRef, ScaleControl } from 'react-map-gl/maplibre';
import { useMapStore, type FocusRequestTarget } from '@/store/useMapStore';
import { resolveStyleUrl } from '@/lib/map/styles';
import { FALLBACK_VIEWPORT } from '@/lib/spatial/context';
import { useSettingsStore } from '@/store/useSettingsStore';
import { UserLocationDot } from './UserLocationDot';
import { LayerMarkers } from './LayerMarkers';
import { RouteLayer } from './RouteLayer';

const TOP_PADDING = 140;
const SIDE_PADDING = 36;
const RIGHT_PADDING = 68; // keep pins clear of the floating map buttons

function collectPoints(target: FocusRequestTarget): Array<{ lat: number; lng: number }> {
  const state = useMapStore.getState();
  switch (target.type) {
    case 'bounds':
      return target.points;
    case 'user_location':
      return state.userLocation ? [state.userLocation] : [];
    case 'pin': {
      for (const l of state.layers) {
        if (target.layerId && l.id !== target.layerId) continue;
        const pin = l.pins.find((p) => p.placeId === target.placeId);
        if (pin) return [pin.location];
      }
      return [];
    }
    case 'layer': {
      const layer = state.layers.find((l) => l.id === target.layerId);
      if (!layer) return [];
      const pts = layer.pins.map((p) => p.location);
      if (layer.route) {
        const coords = layer.route.geometry.coordinates;
        const step = Math.max(1, Math.floor(coords.length / 200));
        for (let i = 0; i < coords.length; i += step) pts.push({ lng: coords[i][0], lat: coords[i][1] });
      }
      return pts;
    }
  }
}

export default function MapCanvas() {
  const mapRef = useRef<MapRef>(null);
  const layers = useMapStore((s) => s.layers);
  const userLocation = useMapStore((s) => s.userLocation);
  const focusRequest = useMapStore((s) => s.focusRequest);
  const mapStyleId = useMapStore((s) => s.mapStyleId);
  const customStyleUrl = useSettingsStore((s) => s.customTileStyleUrl);
  const setViewport = useMapStore((s) => s.setViewport);
  const selectPin = useMapStore((s) => s.selectPin);

  const styleUrl = useMemo(() => resolveStyleUrl(mapStyleId, customStyleUrl), [mapStyleId, customStyleUrl]);

  const updateViewport = useCallback(() => {
    const map = mapRef.current;
    if (!map) return;
    const b = map.getBounds();
    const c = map.getCenter();
    setViewport({
      center: { lat: c.lat, lng: c.lng },
      bounds: { north: b.getNorth(), south: b.getSouth(), east: b.getEast(), west: b.getWest() },
      zoom: map.getZoom(),
    });
  }, [setViewport]);

  const padding = useCallback(() => {
    const st = useMapStore.getState();
    const sheet = Math.max(st.sheetHeightPx, st.detailHeightPx);
    const h = typeof window !== 'undefined' ? window.innerHeight : 800;
    const bottom = Math.min(sheet + 24, Math.max(0, h - TOP_PADDING - 80));
    return { top: TOP_PADDING, bottom, left: SIDE_PADDING, right: RIGHT_PADDING };
  }, []);

  const runFocus = useCallback(
    (target: FocusRequestTarget) => {
      const map = mapRef.current;
      if (!map) return;
      const pts = collectPoints(target);
      if (pts.length === 0) return;
      if (pts.length === 1) {
        map.flyTo({
          center: [pts[0].lng, pts[0].lat],
          zoom: Math.max(map.getZoom(), target.type === 'user_location' ? 16 : 16.5),
          padding: padding(),
          duration: 750,
          essential: true,
        });
        return;
      }
      let west = 180, east = -180, south = 90, north = -90;
      for (const p of pts) {
        west = Math.min(west, p.lng);
        east = Math.max(east, p.lng);
        south = Math.min(south, p.lat);
        north = Math.max(north, p.lat);
      }
      map.fitBounds(
        [
          [west, south],
          [east, north],
        ],
        { padding: padding(), duration: 750, maxZoom: 17, essential: true }
      );
    },
    [padding]
  );

  // Camera requests from AI ops, recenter button, pin taps, chat badges.
  useEffect(() => {
    if (focusRequest) runFocus(focusRequest.target);
  }, [focusRequest, runFocus]);

  // Center on the first GPS lock only — never fight manual pan/zoom afterwards.
  useEffect(() => {
    const st = useMapStore.getState();
    if (userLocation && !st.hasCenteredOnGps && mapRef.current) {
      st.markCenteredOnGps();
      mapRef.current.flyTo({ center: [userLocation.lng, userLocation.lat], zoom: 15.5, duration: 900 });
    }
  }, [userLocation]);

  const initial = userLocation ?? FALLBACK_VIEWPORT.center;

  return (
    <Map
      ref={mapRef}
      initialViewState={{ longitude: initial.lng, latitude: initial.lat, zoom: userLocation ? 15.5 : FALLBACK_VIEWPORT.zoom }}
      mapStyle={styleUrl}
      style={{ position: 'absolute', inset: 0 }}
      attributionControl={{ compact: true }}
      dragRotate={false}
      touchPitch={false}
      maxPitch={0}
      onLoad={() => {
        updateViewport();
        const st = useMapStore.getState();
        if (st.userLocation && !st.hasCenteredOnGps) {
          st.markCenteredOnGps();
          mapRef.current?.flyTo({ center: [st.userLocation.lng, st.userLocation.lat], zoom: 15.5, duration: 0 });
        }
      }}
      onMoveEnd={updateViewport}
      onClick={() => selectPin(null)}
      onError={(e) => console.warn('[ai-map] map error', e.error?.message ?? e)}
    >
      <ScaleControl position="bottom-left" unit="metric" />
      {layers.map((layer) => (layer.route ? <RouteLayer key={layer.id} layer={layer} /> : null))}
      {userLocation ? <UserLocationDot location={userLocation} /> : null}
      <LayerMarkers layers={layers} />
    </Map>
  );
}
