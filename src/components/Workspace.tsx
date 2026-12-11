'use client';

import dynamic from 'next/dynamic';
import type { CSSProperties } from 'react';
import { useMapStore } from '@/store/useMapStore';
import { usePersistence } from '@/lib/db/usePersistence';
import { GpsWatcher } from '@/components/map/GpsWatcher';
import { TopHud } from '@/components/hud/TopHud';
import { MapControls } from '@/components/map/MapControls';
import { PlaceDetailCard } from '@/components/sheet/PlaceDetailCard';
import { ChatPanel } from '@/components/sheet/ChatPanel';

const MapCanvas = dynamic(() => import('@/components/map/MapCanvas'), {
  ssr: false,
  loading: () => <div className="absolute inset-0 bg-slate-100" aria-hidden />,
});

const SettingsModal = dynamic(() => import('@/components/settings/SettingsModal'), { ssr: false });

export default function Workspace() {
  usePersistence();
  const sheetHeightPx = useMapStore((s) => s.sheetHeightPx);
  const settingsOpen = useMapStore((s) => s.settingsOpen);

  return (
    <main className="app-root h-[100dvh]" style={{ '--map-ctrl-bottom': `${sheetHeightPx}px` } as CSSProperties}>
      <GpsWatcher />
      <MapCanvas />
      <TopHud />
      <MapControls />
      <ChatPanel />
      <PlaceDetailCard />
      {settingsOpen && <SettingsModal />}
    </main>
  );
}
