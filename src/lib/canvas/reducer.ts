import type { FocusTarget, HydratedCanvasOp, MapLayer, MapPin } from '@/types/canvas';
import { SCHEMA_VERSION } from '@/types/canvas';
import { uuid, nowIso } from '@/lib/id';
import { normalizeColor, pickLayerColor } from './palette';

export interface ApplyCanvasOptions {
  /** Trip id assigned to newly created layers */
  tripId?: string;
  /** Override the timestamp used for createdAt / updatedAt (useful for tests) */
  now?: string;
}

export interface ApplyCanvasResult {
  layers: MapLayer[];
  focusTarget?: FocusTarget;
}

/** Stable sort by explicit `order` (pins without one keep their relative position at the end), then renumber 1..n. */
function normalizePinOrder(pins: MapPin[]): MapPin[] {
  const indexed = pins.map((pin, index) => ({ pin, index }));
  indexed.sort((a, b) => {
    const oa = a.pin.order ?? Number.POSITIVE_INFINITY;
    const ob = b.pin.order ?? Number.POSITIVE_INFINITY;
    if (oa !== ob) return oa - ob;
    return a.index - b.index;
  });
  return indexed.map(({ pin }, i) => (pin.order === i + 1 ? pin : { ...pin, order: i + 1 }));
}

function dedupeByPlaceId(pins: MapPin[]): MapPin[] {
  const seen = new Map<string, number>();
  const out: MapPin[] = [];
  for (const pin of pins) {
    const idx = seen.get(pin.placeId);
    if (idx === undefined) {
      seen.set(pin.placeId, out.length);
      out.push(pin);
    } else {
      // Later occurrence wins for data, but keeps the earlier position & id.
      out[idx] = { ...out[idx], ...pin, id: out[idx].id };
    }
  }
  return out;
}

/**
 * Pure, idempotent canvas mutation engine.
 * Never mutates `layers` or any nested object; returns new arrays/objects only where changed.
 */
export function applyCanvasOps(
  layers: MapLayer[],
  ops: HydratedCanvasOp[],
  options: ApplyCanvasOptions = {}
): ApplyCanvasResult {
  const now = options.now ?? nowIso();
  let next: MapLayer[] = layers.slice();
  let focusTarget: FocusTarget | undefined;

  const indexOf = (layerId: string) => next.findIndex((l) => l.id === layerId);
  const replaceAt = (idx: number, layer: MapLayer) => {
    next = next.slice();
    next[idx] = layer;
  };

  for (const op of ops) {
    switch (op.type) {
      case 'upsert_layer': {
        let idx = op.layerId ? indexOf(op.layerId) : -1;
        if (idx === -1 && !op.layerId) {
          idx = next.findIndex((l) => l.name === op.name);
        }
        const color = normalizeColor(op.color);
        if (idx >= 0) {
          const current = next[idx];
          replaceAt(idx, {
            ...current,
            name: op.name || current.name,
            color: color ?? current.color,
            visible: op.visible ?? current.visible,
            updatedAt: now,
          });
        } else {
          const layer: MapLayer = {
            id: op.layerId || uuid(),
            tripId: options.tripId ?? next[0]?.tripId ?? 'default',
            name: op.name,
            color: color ?? pickLayerColor(next.map((l) => l.color)),
            visible: op.visible ?? true,
            pins: [],
            route: null,
            createdAt: now,
            updatedAt: now,
            schemaVersion: SCHEMA_VERSION,
          };
          next = [...next, layer];
        }
        break;
      }

      case 'set_layer_pins': {
        const idx = indexOf(op.layerId);
        if (idx === -1) break;
        const current = next[idx];
        let pins: MapPin[];
        if (op.mode === 'replace') {
          const previous = new Map(current.pins.map((p) => [p.placeId, p]));
          pins = dedupeByPlaceId(
            op.pins.map((p) => {
              const prev = previous.get(p.placeId);
              return prev ? { ...prev, ...p, id: prev.id, order: p.order } : { ...p };
            })
          );
        } else if (op.mode === 'append') {
          const maxOrder = current.pins.reduce((m, p) => Math.max(m, p.order ?? 0), 0);
          const incoming = op.pins.map((p, i) => {
            const existing = current.pins.find((e) => e.placeId === p.placeId);
            if (existing) return { ...p, order: p.order ?? existing.order };
            return { ...p, order: p.order ?? maxOrder + i + 1 };
          });
          pins = dedupeByPlaceId([...current.pins, ...incoming]);
        } else {
          const removeIds = new Set(op.pins.map((p) => p.placeId));
          pins = current.pins.filter((p) => !removeIds.has(p.placeId));
          // The route (if any) is kept; the AI is expected to recompute it via compute_route.
        }
        replaceAt(idx, { ...current, pins: normalizePinOrder(pins), updatedAt: now });
        break;
      }

      case 'set_layer_route': {
        const idx = indexOf(op.layerId);
        if (idx === -1) break;
        replaceAt(idx, { ...next[idx], route: op.route ? { ...op.route } : null, updatedAt: now });
        break;
      }

      case 'toggle_layer': {
        const idx = indexOf(op.layerId);
        if (idx === -1) break;
        if (next[idx].visible !== op.visible) {
          replaceAt(idx, { ...next[idx], visible: op.visible, updatedAt: now });
        }
        break;
      }

      case 'delete_layer': {
        next = next.filter((l) => l.id !== op.layerId);
        break;
      }

      case 'focus_map': {
        focusTarget = op.target;
        break;
      }
    }
  }

  return focusTarget ? { layers: next, focusTarget } : { layers: next };
}
