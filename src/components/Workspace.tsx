'use client';

import dynamic from 'next/dynamic';
import { useState, type CSSProperties } from 'react';
import { useMapStore } from '@/store/useMapStore';
import { GpsWatcher } from '@/components/map/GpsWatcher';
import { usePersistence } from '@/lib/db/usePersistence';
import { TopHud } from '@/components/hud/TopHud';
import { MapControls } from '@/components/map/MapControls';
import { BottomSheet } from '@/components/sheet/BottomSheet';
import { ChatComposer, QuickChips, type QuickChip } from '@/components/sheet/ChatComposer';
import { PlaceDetailCard } from '@/components/sheet/PlaceDetailCard';

const MapCanvas = dynamic(() => import('@/components/map/MapCanvas'), {
  ssr: false,
  loading: () => <div className="absolute inset-0 bg-slate-100" aria-hidden />,
});

const CHIPS: QuickChip[] = [
  { id: 'area', label: '🔍 搜这片区域', prompt: '这片区域有哪些值得去的地方？' },
  { id: 'food', label: '🍜 附近美食', prompt: '附近步行 10 分钟内有什么好吃的？' },
  { id: 'plan', label: '🧭 规划', prompt: '帮我把附近的景点串成一条步行路线' },
];

export default function Workspace() {
  usePersistence();
  const [draft, setDraft] = useState('');
  const sheetHeightPx = useMapStore((s) => s.sheetHeightPx);

  return (
    <main className="app-root h-[100dvh]" style={{ '--map-ctrl-bottom': `${sheetHeightPx}px` } as CSSProperties}>
      <GpsWatcher />
      <MapCanvas />
      <TopHud />
      <MapControls />
      <PlaceDetailCard />
      <BottomSheet
        header={<QuickChips chips={CHIPS} onPick={(c) => setDraft(c.prompt)} />}
        footer={<ChatComposer value={draft} onChange={setDraft} onSubmit={() => setDraft('')} />}
      />
    </main>
  );
}
