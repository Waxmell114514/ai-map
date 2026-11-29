'use client';

import { useMemo } from 'react';
import { Layer, Source } from 'react-map-gl/maplibre';
import type { MapLayer } from '@/types/canvas';

const DASH_BY_MODE: Record<string, number[] | undefined> = {
  pedestrian: [1.2, 1.4],
  bicycle: [3, 1.2],
  auto: undefined,
};

const WIDTH_BY_MODE: Record<string, number> = { pedestrian: 4.5, bicycle: 5, auto: 6 };

/** Styled GeoJSON LineString with white casing, travel-mode styling, and direction arrows. */
export function RouteLayer({ layer }: { layer: MapLayer }) {
  const route = layer.route;
  const data = useMemo(
    () =>
      route
        ? {
            type: 'Feature' as const,
            properties: { mode: route.travelMode },
            geometry: route.geometry,
          }
        : null,
    [route]
  );
  if (!route || !data || route.geometry.coordinates.length < 2) return null;

  const mode = route.travelMode;
  const width = WIDTH_BY_MODE[mode] ?? 5;
  const dash = DASH_BY_MODE[mode];
  const visibility = layer.visible ? 'visible' : 'none';
  const id = `route-${layer.id}`;

  return (
    <Source id={id} type="geojson" data={data}>
      <Layer
        id={`${id}-casing`}
        type="line"
        layout={{ 'line-join': 'round', 'line-cap': 'round', visibility }}
        paint={{ 'line-color': '#FFFFFF', 'line-width': width + 4, 'line-opacity': 0.95 }}
      />
      <Layer
        id={`${id}-line`}
        type="line"
        layout={{ 'line-join': 'round', 'line-cap': dash ? 'butt' : 'round', visibility }}
        paint={{
          'line-color': layer.color,
          'line-width': width,
          ...(dash ? { 'line-dasharray': dash } : {}),
        }}
      />
      <Layer
        id={`${id}-arrows`}
        type="symbol"
        layout={{
          visibility,
          'symbol-placement': 'line',
          'symbol-spacing': 90,
          'text-field': '›',
          'text-font': ['Noto Sans Bold'],
          'text-size': 18,
          'text-keep-upright': false,
          'text-allow-overlap': true,
          'text-ignore-placement': true,
          'text-rotation-alignment': 'map',
        }}
        paint={{ 'text-color': layer.color, 'text-halo-color': '#FFFFFF', 'text-halo-width': 1.5 }}
      />
    </Source>
  );
}
