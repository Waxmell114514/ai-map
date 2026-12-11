import Dexie, { type Table } from 'dexie';
import type { ChatMessageRecord, MapLayer, Trip } from '@/types/canvas';
import { SCHEMA_VERSION } from '@/types/canvas';

export { SCHEMA_VERSION };

export interface KvRecord {
  key: string;
  value: unknown;
  updatedAt: string;
}

/**
 * Local-first IndexedDB store.
 * Every entity carries id (UUID v4) + createdAt/updatedAt (ISO-8601) + schemaVersion so a
 * future cloud sync engine (e.g. Supabase/Postgres) can upsert rows without local migrations.
 */
export class AiMapDatabase extends Dexie {
  trips!: Table<Trip, string>;
  layers!: Table<MapLayer, string>;
  messages!: Table<ChatMessageRecord, string>;
  kv!: Table<KvRecord, string>;

  constructor() {
    super('ai-map');
    this.version(SCHEMA_VERSION).stores({
      trips: 'id, updatedAt, schemaVersion',
      layers: 'id, tripId, updatedAt, schemaVersion',
      messages: 'id, tripId, createdAt, schemaVersion',
      kv: 'key',
    });
  }
}

let instance: AiMapDatabase | null = null;

/** Lazily open the database (browser only; returns null during SSR or when IndexedDB is unavailable). */
export function getDb(): AiMapDatabase | null {
  if (typeof window === 'undefined' || typeof indexedDB === 'undefined') return null;
  if (!instance) instance = new AiMapDatabase();
  return instance;
}
