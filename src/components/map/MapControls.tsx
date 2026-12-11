'use client';

import { useState } from 'react';
import { LocateFixed, Map as MapIcon } from 'lucide-react';
import { useMapStore } from '@/store/useMapStore';
import { MAP_STYLES } from '@/lib/map/styles';

export function MapControls() {
  const userLocation = useMapStore((s) => s.userLocation);
  const requestFocus = useMapStore((s) => s.requestFocus);
  const mapStyleId = useMapStore((s) => s.mapStyleId);
  const setMapStyleId = useMapStore((s) => s.setMapStyleId);
  const sheetHeightPx = useMapStore((s) => s.sheetHeightPx);
  const [styleOpen, setStyleOpen] = useState(false);

  return (
    <div
      className="pointer-events-none absolute right-3 z-20 flex flex-col items-end gap-2 transition-[bottom] duration-200"
      style={{ bottom: sheetHeightPx + 40 }}
    >
      {styleOpen && (
        <div className="glass pointer-events-auto flex flex-col overflow-hidden rounded-xl text-sm" role="menu">
          {MAP_STYLES.map((s) => (
            <button
              key={s.id}
              type="button"
              role="menuitemradio"
              aria-checked={s.id === mapStyleId}
              className={`px-4 py-2 text-left ${s.id === mapStyleId ? 'font-semibold text-blue-600' : ''}`}
              onClick={() => {
                setMapStyleId(s.id);
                setStyleOpen(false);
              }}
            >
              {s.label}
            </button>
          ))}
        </div>
      )}
      <button
        type="button"
        className="fab pointer-events-auto"
        aria-label="切换地图样式"
        onClick={() => setStyleOpen((v) => !v)}
      >
        <MapIcon size={20} />
      </button>
      <button
        type="button"
        className="fab pointer-events-auto disabled:opacity-40"
        aria-label="回到我的位置"
        disabled={!userLocation}
        onClick={() => requestFocus({ type: 'user_location' })}
      >
        <LocateFixed size={20} />
      </button>
    </div>
  );
}
