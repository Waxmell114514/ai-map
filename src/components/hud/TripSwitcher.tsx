'use client';

import { useEffect, useRef, useState } from 'react';
import { ChevronDown, Plus, Check } from 'lucide-react';
import { useMapStore } from '@/store/useMapStore';
import { createTrip, switchToTrip } from '@/lib/db/trip-actions';

export function TripSwitcher() {
  const trips = useMapStore((s) => s.trips);
  const activeTripId = useMapStore((s) => s.activeTripId);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const active = trips.find((t) => t.id === activeTripId);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener('pointerdown', onDown);
    return () => window.removeEventListener('pointerdown', onDown);
  }, [open]);

  return (
    <div ref={ref} className="pointer-events-auto relative">
      <button
        type="button"
        className="glass flex h-9 max-w-[9.5rem] items-center gap-1 rounded-full px-3 text-xs font-medium"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="truncate">{active?.title ?? 'Trip'}</span>
        <ChevronDown size={14} aria-hidden className="shrink-0" />
      </button>
      {open && (
        <div className="glass absolute right-0 top-11 w-56 overflow-hidden rounded-xl py-1 text-sm" role="listbox">
          {trips.map((t) => (
            <button
              key={t.id}
              type="button"
              role="option"
              aria-selected={t.id === activeTripId}
              className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left hover:bg-black/5"
              onClick={async () => {
                setOpen(false);
                if (t.id !== activeTripId) await switchToTrip(t.id);
              }}
            >
              <span className="truncate">{t.title}</span>
              {t.id === activeTripId && <Check size={14} className="text-blue-600" />}
            </button>
          ))}
          <button
            type="button"
            className="flex w-full items-center gap-2 border-t border-black/5 px-3 py-2 text-left text-blue-600 hover:bg-black/5"
            onClick={async () => {
              setOpen(false);
              const title = window.prompt('新行程名称', '新行程');
              if (title !== null) await createTrip(title);
            }}
          >
            <Plus size={14} /> 新建行程
          </button>
        </div>
      )}
    </div>
  );
}
