'use client';

import { Layers } from 'lucide-react';
import { useMapStore } from '@/store/useMapStore';

/** Horizontal scrollable freeform layer toggles (SPEC §3.1). */
export function LayerPillBar() {
  const layers = useMapStore((s) => s.layers);
  const setLayerVisible = useMapStore((s) => s.setLayerVisible);
  const setAllLayersVisible = useMapStore((s) => s.setAllLayersVisible);
  const requestFocus = useMapStore((s) => s.requestFocus);

  if (layers.length === 0) return null;
  const allVisible = layers.every((l) => l.visible);

  return (
    <div className="no-scrollbar pointer-events-auto flex gap-2 overflow-x-auto px-3 pb-1" role="toolbar" aria-label="图层">
      <button
        type="button"
        className={`pill ${allVisible ? 'pill--on' : ''}`}
        onClick={() => setAllLayersVisible(!allVisible)}
        aria-pressed={allVisible}
      >
        <Layers size={14} aria-hidden /> 全部
      </button>
      {layers.map((layer) => (
        <button
          key={layer.id}
          type="button"
          className={`pill ${layer.visible ? 'pill--on' : ''}`}
          aria-pressed={layer.visible}
          onClick={() => {
            const visible = !layer.visible;
            setLayerVisible(layer.id, visible);
            if (visible) requestFocus({ type: 'layer', layerId: layer.id });
          }}
          title={`${layer.name} · ${layer.pins.length} 个地点`}
        >
          <span className="pill__dot" style={{ background: layer.color, opacity: layer.visible ? 1 : 0.35 }} />
          <span className="max-w-[9rem] truncate">{layer.name}</span>
          <span className="pill__count">{layer.pins.length}</span>
        </button>
      ))}
    </div>
  );
}
