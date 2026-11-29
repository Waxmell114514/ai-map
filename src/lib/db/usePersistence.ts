'use client';

import { useEffect } from 'react';
import { useMapStore } from '@/store/useMapStore';
import { bootstrapTrips, loadLayers, syncLayers } from './repository';

/** Hydrates trips/layers from IndexedDB on mount and writes layer changes back (debounced). */
export function usePersistence(): void {
  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let unsubscribe: (() => void) | null = null;

    (async () => {
      const { trips, active } = await bootstrapTrips();
      const layers = await loadLayers(active.id);
      if (cancelled) return;
      useMapStore.getState().setHydrated(trips, active.id, layers);

      unsubscribe = useMapStore.subscribe((state, prev) => {
        if (!state.hydrated || !state.activeTripId) return;
        if (state.layers === prev.layers && state.activeTripId === prev.activeTripId) return;
        if (state.activeTripId !== prev.activeTripId) return; // trip switch: layers were just loaded
        const tripId = state.activeTripId;
        const layers = state.layers;
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => void syncLayers(tripId, layers), 250);
      });
    })();

    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
      unsubscribe?.();
    };
  }, []);
}
