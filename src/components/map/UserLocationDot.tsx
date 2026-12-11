'use client';

import { useMemo } from 'react';
import { Layer, Marker, Source } from 'react-map-gl/maplibre';
import type { UserLocation } from '@/types/spatial';

/** Approximate a geodesic circle as a GeoJSON polygon for the accuracy radius. */
function circlePolygon(lat: number, lng: number, radiusM: number, steps = 48) {
  const coords: [number, number][] = [];
  const dLat = radiusM / 111_320;
  const dLng = radiusM / (111_320 * Math.max(0.01, Math.cos((lat * Math.PI) / 180)));
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * 2 * Math.PI;
    coords.push([lng + dLng * Math.cos(a), lat + dLat * Math.sin(a)]);
  }
  return {
    type: 'Feature' as const,
    properties: {},
    geometry: { type: 'Polygon' as const, coordinates: [coords] },
  };
}

export function UserLocationDot({ location }: { location: UserLocation }) {
  const accuracy = useMemo(
    () => circlePolygon(location.lat, location.lng, Math.min(Math.max(location.accuracyMeters, 5), 2000)),
    [location.lat, location.lng, location.accuracyMeters]
  );

  return (
    <>
      <Source id="user-accuracy" type="geojson" data={accuracy}>
        <Layer
          id="user-accuracy-fill"
          type="fill"
          paint={{ 'fill-color': '#3B82F6', 'fill-opacity': 0.12 }}
        />
        <Layer
          id="user-accuracy-line"
          type="line"
          paint={{ 'line-color': '#3B82F6', 'line-opacity': 0.35, 'line-width': 1 }}
        />
      </Source>
      <Marker longitude={location.lng} latitude={location.lat} anchor="center">
        <div className="user-dot" aria-label="我的位置" role="img">
          <span className="user-dot__pulse" />
          <span className="user-dot__core" />
        </div>
      </Marker>
    </>
  );
}
