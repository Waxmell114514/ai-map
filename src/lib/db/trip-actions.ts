'use client';

import { useMapStore } from '@/store/useMapStore';
import type { Trip } from '@/types/canvas';
import { nowIso } from '@/lib/id';
import {
  deleteTrip as dbDeleteTrip,
  listTrips,
  loadLayers,
  newTrip,
  saveTrip,
  setActiveTripId,
} from './repository';

/** Trip CRUD helpers that keep the Zustand store and IndexedDB in sync. */
export async function switchToTrip(tripId: string): Promise<void> {
  const layers = await loadLayers(tripId);
  await setActiveTripId(tripId);
  useMapStore.getState().switchTrip(tripId, layers);
}

export async function createTrip(title: string): Promise<Trip> {
  const trip = newTrip(title.trim() || '新行程');
  await saveTrip(trip);
  useMapStore.getState().setTrips(await listTrips());
  await switchToTrip(trip.id);
  return trip;
}

export async function renameTrip(tripId: string, title: string): Promise<void> {
  const trip = useMapStore.getState().trips.find((t) => t.id === tripId);
  if (!trip || !title.trim()) return;
  await saveTrip({ ...trip, title: title.trim(), updatedAt: nowIso() });
  useMapStore.getState().setTrips(await listTrips());
}

export async function removeTrip(tripId: string): Promise<void> {
  await dbDeleteTrip(tripId);
  let trips = await listTrips();
  if (trips.length === 0) {
    const t = newTrip('默认探索');
    await saveTrip(t);
    trips = [t];
  }
  useMapStore.getState().setTrips(trips);
  if (useMapStore.getState().activeTripId === tripId) await switchToTrip(trips[0].id);
}
