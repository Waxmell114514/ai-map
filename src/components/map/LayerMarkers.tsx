'use client';

import { Marker } from 'react-map-gl/maplibre';
import type { MapLayer } from '@/types/canvas';
import { useMapStore } from '@/store/useMapStore';

export function LayerMarkers({ layers }: { layers: MapLayer[] }) {
  const selected = useMapStore((s) => s.selectedPin);
  const selectPin = useMapStore((s) => s.selectPin);
  const requestFocus = useMapStore((s) => s.requestFocus);

  return (
    <>
      {layers
        .filter((l) => l.visible)
        .flatMap((layer) =>
          layer.pins.map((pin, i) => {
            const isSelected = selected?.layerId === layer.id && selected.placeId === pin.placeId;
            return (
              <Marker
                key={`${layer.id}:${pin.placeId}`}
                longitude={pin.location.lng}
                latitude={pin.location.lat}
                anchor="bottom"
                style={{ zIndex: isSelected ? 20 : 10 }}
                onClick={(e) => {
                  e.originalEvent.stopPropagation();
                  selectPin({ layerId: layer.id, placeId: pin.placeId });
                  requestFocus({ type: 'pin', placeId: pin.placeId, layerId: layer.id });
                }}
              >
                <button
                  type="button"
                  className={`map-pin ${isSelected ? 'map-pin--selected' : ''}`}
                  style={{ ['--pin-color' as string]: layer.color }}
                  aria-label={`${layer.name} · ${pin.order ?? i + 1}. ${pin.name}`}
                  title={pin.name}
                >
                  <span className="map-pin__badge">{pin.order ?? i + 1}</span>
                </button>
              </Marker>
            );
          })
        )}
    </>
  );
}
