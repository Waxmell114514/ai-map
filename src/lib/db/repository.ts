import type { ChatMessageRecord, MapLayer, Trip } from '@/types/canvas';
import { SCHEMA_VERSION } from '@/types/canvas';
import { nowIso, uuid } from '@/lib/id';
import { getDb } from './schema';

const ACTIVE_TRIP_KEY = 'activeTripId';

export function newTrip(title: string): Trip {
  const now = nowIso();
  return { id: uuid(), title, activeLayerIds: [], createdAt: now, updatedAt: now, schemaVersion: SCHEMA_VERSION };
}

async function safe<T>(fn: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    console.warn('[ai-map] IndexedDB operation failed', err);
    return fallback;
  }
}

/* ---------- Trips ---------- */

export function listTrips(): Promise<Trip[]> {
  const db = getDb();
  if (!db) return Promise.resolve([]);
  return safe(() => db.trips.orderBy('updatedAt').reverse().toArray(), []);
}

export function saveTrip(trip: Trip): Promise<void> {
  const db = getDb();
  if (!db) return Promise.resolve();
  return safe(async () => {
    await db.trips.put({ ...trip, schemaVersion: SCHEMA_VERSION });
  }, undefined);
}

export function deleteTrip(tripId: string): Promise<void> {
  const db = getDb();
  if (!db) return Promise.resolve();
  return safe(async () => {
    await db.transaction('rw', db.trips, db.layers, db.messages, async () => {
      await db.trips.delete(tripId);
      await db.layers.where('tripId').equals(tripId).delete();
      await db.messages.where('tripId').equals(tripId).delete();
    });
  }, undefined);
}

export async function getActiveTripId(): Promise<string | null> {
  const db = getDb();
  if (!db) return null;
  return safe(async () => ((await db.kv.get(ACTIVE_TRIP_KEY))?.value as string | undefined) ?? null, null);
}

export function setActiveTripId(tripId: string): Promise<void> {
  const db = getDb();
  if (!db) return Promise.resolve();
  return safe(async () => {
    await db.kv.put({ key: ACTIVE_TRIP_KEY, value: tripId, updatedAt: nowIso() });
  }, undefined);
}

/** Ensure at least one trip exists and return [trips, activeTrip]. */
export async function bootstrapTrips(defaultTitle = '默认探索'): Promise<{ trips: Trip[]; active: Trip }> {
  let trips = await listTrips();
  if (trips.length === 0) {
    const trip = newTrip(defaultTitle);
    await saveTrip(trip);
    trips = [trip];
  }
  const activeId = await getActiveTripId();
  const active = trips.find((t) => t.id === activeId) ?? trips[0];
  await setActiveTripId(active.id);
  return { trips, active };
}

/* ---------- Layers ---------- */

export function loadLayers(tripId: string): Promise<MapLayer[]> {
  const db = getDb();
  if (!db) return Promise.resolve([]);
  return safe(async () => {
    const rows = await db.layers.where('tripId').equals(tripId).toArray();
    return rows.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }, []);
}

/** Replace the persisted layer set of a trip with `layers` (upsert + delete removed). */
export function syncLayers(tripId: string, layers: MapLayer[]): Promise<void> {
  const db = getDb();
  if (!db) return Promise.resolve();
  return safe(async () => {
    await db.transaction('rw', db.layers, db.trips, async () => {
      const existingIds = (await db.layers.where('tripId').equals(tripId).primaryKeys()) as string[];
      const keep = new Set(layers.map((l) => l.id));
      const stale = existingIds.filter((id) => !keep.has(id));
      if (stale.length) await db.layers.bulkDelete(stale);
      if (layers.length) {
        await db.layers.bulkPut(layers.map((l) => ({ ...l, tripId, schemaVersion: SCHEMA_VERSION })));
      }
      const trip = await db.trips.get(tripId);
      if (trip) {
        await db.trips.put({
          ...trip,
          activeLayerIds: layers.filter((l) => l.visible).map((l) => l.id),
          updatedAt: nowIso(),
        });
      }
    });
  }, undefined);
}

/* ---------- Messages ---------- */

export function loadMessages(tripId: string): Promise<ChatMessageRecord[]> {
  const db = getDb();
  if (!db) return Promise.resolve([]);
  return safe(async () => {
    const rows = await db.messages.where('tripId').equals(tripId).toArray();
    return rows.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }, []);
}

export function saveMessages(tripId: string, records: ChatMessageRecord[]): Promise<void> {
  const db = getDb();
  if (!db) return Promise.resolve();
  return safe(async () => {
    await db.transaction('rw', db.messages, async () => {
      await db.messages.where('tripId').equals(tripId).delete();
      if (records.length) await db.messages.bulkPut(records);
    });
  }, undefined);
}

export function clearMessages(tripId: string): Promise<void> {
  const db = getDb();
  if (!db) return Promise.resolve();
  return safe(async () => {
    await db.messages.where('tripId').equals(tripId).delete();
  }, undefined);
}
