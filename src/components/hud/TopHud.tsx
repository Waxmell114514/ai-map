'use client';

import { useMemo } from 'react';
import { Navigation, Eye, Settings, LocateOff } from 'lucide-react';
import { useMapStore } from '@/store/useMapStore';
import { computeIsRemote } from '@/lib/spatial/context';
import { LayerPillBar } from '@/components/map/LayerPillBar';
import { TripSwitcher } from './TripSwitcher';

export function TopHud() {
  const gpsStatus = useMapStore((s) => s.gpsStatus);
  const userLocation = useMapStore((s) => s.userLocation);
  const viewport = useMapStore((s) => s.viewport);
  const setSettingsOpen = useMapStore((s) => s.setSettingsOpen);
  const remote = useMemo(() => computeIsRemote(userLocation, viewport), [userLocation, viewport]);

  let modeLabel: string;
  let ModeIcon = Navigation;
  if (gpsStatus === 'active' && !remote) modeLabel = 'GPS 定位中';
  else if (gpsStatus === 'active' && remote) {
    modeLabel = '当前视野：远离我的位置';
    ModeIcon = Eye;
  } else if (gpsStatus === 'locating') modeLabel = '正在定位…';
  else {
    modeLabel = '视野模式';
    ModeIcon = LocateOff;
  }

  return (
    <header className="safe-top pointer-events-none absolute inset-x-0 top-0 z-30 flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2 px-3">
        <div
          className={`glass pointer-events-auto flex min-w-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium ${
            remote ? 'text-amber-700' : gpsStatus === 'active' ? 'text-blue-700' : 'text-slate-600'
          }`}
          aria-live="polite"
          data-testid="hud-mode"
        >
          <span
            className={`h-2 w-2 shrink-0 rounded-full ${
              gpsStatus === 'active' ? (remote ? 'bg-amber-500' : 'bg-blue-500') : 'bg-slate-400'
            }`}
          />
          <ModeIcon size={13} aria-hidden className="shrink-0" />
          <span className="truncate">{modeLabel}</span>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <TripSwitcher />
          <button
            type="button"
            className="glass pointer-events-auto grid h-9 w-9 place-items-center rounded-full"
            aria-label="设置"
            data-testid="open-settings"
            onClick={() => setSettingsOpen(true)}
          >
            <Settings size={18} />
          </button>
        </div>
      </div>
      <LayerPillBar />
      {(gpsStatus === 'denied' || gpsStatus === 'unavailable') && (
        <div className="pointer-events-auto mx-3 rounded-xl bg-amber-50/95 px-3 py-2 text-xs text-amber-800 shadow" role="status">
          未开启定位，可拖动地图探索任意区域
        </div>
      )}
    </header>
  );
}

