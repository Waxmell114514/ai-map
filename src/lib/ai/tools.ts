import { tool } from 'ai';
import { z } from 'zod';
import type { FocusTarget, HydratedCanvasOp, MapLayer, MapPin, MapRoute, RawCanvasOp } from '@/types/canvas';
import type { LatLng, SpatialContext, TravelMode } from '@/types/spatial';
import { applyCanvasOps } from '@/lib/canvas/reducer';
import { normalizeColor } from '@/lib/canvas/palette';
import { searchNearbyPois } from '@/lib/geo/overpass';
import { searchPlaces } from '@/lib/geo/photon';
import { computeRoute } from '@/lib/geo/valhalla';
import type { VerifiedPlace } from '@/lib/geo/types';
import { uuid } from '@/lib/id';

/* ------------------------------------------------------------------ */
/* Anti-hallucination hydration                                        */
/* ------------------------------------------------------------------ */

export interface HydrationContext {
  verifiedPlaces: Map<string, MapPin>;
  verifiedRoutes: Map<string, MapRoute>;
  existingLayers: MapLayer[];
}

/** Strip provider-only fields so hydrated pins are clean MapPin objects. */
function toMapPin(p: MapPin & Partial<Pick<VerifiedPlace, 'distanceMeters' | 'hasWikipedia' | 'score' | 'source'>>): MapPin {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { distanceMeters, hasWikipedia, score, source, ...pin } = p;
  return pin;
}

function findExistingPin(layers: MapLayer[], placeId: string): MapPin | undefined {
  for (const l of layers) {
    const pin = l.pins.find((p) => p.placeId === placeId);
    if (pin) return pin;
  }
  return undefined;
}

/**
 * Resolve every placeId / routeId referenced by LLM canvas ops against the request-scoped verified
 * registries (plus pins already on the user's canvas). Unknown references are rejected into
 * `errors` and never reach `hydratedOps` — the LLM cannot put an unverified coordinate on the map.
 */
export function hydrateCanvasOps(
  ops: RawCanvasOp[],
  ctx: HydrationContext
): { hydratedOps: HydratedCanvasOp[]; errors: string[] } {
  const hydratedOps: HydratedCanvasOp[] = [];
  const errors: string[] = [];

  // Known layers: id → name. Ops may reference a layer by id OR by exact name.
  const known = new Map<string, string>(ctx.existingLayers.map((l) => [l.id, l.name]));
  const deleted = new Set<string>();

  const resolveLayer = (ref: string | undefined): string | null => {
    if (!ref) return null;
    if (known.has(ref) && !deleted.has(ref)) return ref;
    for (const [id, name] of known) if (name === ref && !deleted.has(id)) return id;
    return null;
  };

  ops.forEach((op, i) => {
    const where = `op[${i}] ${op?.type ?? 'unknown'}`;
    switch (op?.type) {
      case 'upsert_layer': {
        const name = typeof op.name === 'string' ? op.name.trim().slice(0, 60) : '';
        let layerId = op.layerId ? resolveLayer(op.layerId) : null;
        if (!layerId && !op.layerId && name) layerId = resolveLayer(name);
        if (!layerId) {
          if (!name) {
            errors.push(`${where}: a new layer needs a name`);
            return;
          }
          const slug = op.layerId && /^[\w-]{1,64}$/.test(op.layerId) ? op.layerId : null;
          layerId = slug ?? `layer_${uuid().slice(0, 8)}`;
        }
        known.set(layerId, name || known.get(layerId) || 'Layer');
        deleted.delete(layerId);
        hydratedOps.push({
          type: 'upsert_layer',
          layerId,
          name: name || known.get(layerId)!,
          ...(normalizeColor(op.color) ? { color: normalizeColor(op.color) } : {}),
          ...(typeof op.visible === 'boolean' ? { visible: op.visible } : {}),
        });
        return;
      }

      case 'set_layer_pins': {
        const layerId = resolveLayer(op.layerId);
        if (!layerId) {
          errors.push(`${where}: unknown layerId "${op.layerId}" (create it with upsert_layer first)`);
          return;
        }
        const mode = op.mode === 'append' || op.mode === 'remove' ? op.mode : 'replace';
        const pins: MapPin[] = [];
        const rejected: string[] = [];
        for (const ref of Array.isArray(op.pins) ? op.pins : []) {
          const placeId = typeof ref?.placeId === 'string' ? ref.placeId : '';
          const base = ctx.verifiedPlaces.get(placeId) ?? findExistingPin(ctx.existingLayers, placeId);
          if (!base) {
            rejected.push(placeId || '(empty)');
            continue;
          }
          const aiNote = typeof ref.aiNote === 'string' ? ref.aiNote.slice(0, 120) : undefined;
          const order = typeof ref.order === 'number' && Number.isFinite(ref.order) ? Math.round(ref.order) : undefined;
          pins.push({
            ...toMapPin(base as MapPin),
            id: uuid(),
            aiNote: aiNote ?? base.aiNote,
            order,
          });
        }
        if (rejected.length) {
          errors.push(
            `${where}: rejected unverified placeId(s) ${rejected.join(', ')} — only placeIds returned by search tools in this turn or already on the map are allowed`
          );
        }
        if (pins.length === 0 && (mode !== 'replace' || rejected.length > 0)) return;
        hydratedOps.push({ type: 'set_layer_pins', layerId, mode, pins });
        return;
      }

      case 'set_layer_route': {
        const layerId = resolveLayer(op.layerId);
        if (!layerId) {
          errors.push(`${where}: unknown layerId "${op.layerId}"`);
          return;
        }
        if (op.routeId === null) {
          hydratedOps.push({ type: 'set_layer_route', layerId, route: null });
          return;
        }
        const route = typeof op.routeId === 'string' ? ctx.verifiedRoutes.get(op.routeId) : undefined;
        if (!route) {
          errors.push(`${where}: rejected unknown routeId "${String(op.routeId)}" — call compute_route first and use its routeId`);
          return;
        }
        hydratedOps.push({
          type: 'set_layer_route',
          layerId,
          route: { ...route, geometry: { type: 'LineString', coordinates: route.geometry.coordinates.map((c) => [c[0], c[1]] as [number, number]) } },
        });
        return;
      }

      case 'toggle_layer': {
        const layerId = resolveLayer(op.layerId);
        if (!layerId) {
          errors.push(`${where}: unknown layerId "${op.layerId}"`);
          return;
        }
        hydratedOps.push({ type: 'toggle_layer', layerId, visible: Boolean(op.visible) });
        return;
      }

      case 'delete_layer': {
        const layerId = resolveLayer(op.layerId);
        if (!layerId) {
          errors.push(`${where}: unknown layerId "${op.layerId}"`);
          return;
        }
        deleted.add(layerId);
        hydratedOps.push({ type: 'delete_layer', layerId });
        return;
      }

      case 'focus_map': {
        const t = op.target as FocusTarget | undefined;
        if (t?.type === 'user_location') {
          hydratedOps.push({ type: 'focus_map', target: { type: 'user_location' } });
        } else if (t?.type === 'layer') {
          const layerId = resolveLayer(t.layerId);
          if (!layerId) errors.push(`${where}: unknown layerId "${t.layerId}"`);
          else hydratedOps.push({ type: 'focus_map', target: { type: 'layer', layerId } });
        } else if (t?.type === 'pin') {
          const known = ctx.verifiedPlaces.has(t.placeId) || findExistingPin(ctx.existingLayers, t.placeId);
          const inBatch = hydratedOps.some((h) => h.type === 'set_layer_pins' && h.pins.some((p) => p.placeId === t.placeId));
          if (!known && !inBatch) errors.push(`${where}: unknown placeId "${t.placeId}"`);
          else hydratedOps.push({ type: 'focus_map', target: { type: 'pin', placeId: t.placeId } });
        } else {
          errors.push(`${where}: invalid focus target`);
        }
        return;
      }

      default:
        errors.push(`${where}: unsupported operation`);
    }
  });

  return { hydratedOps, errors };
}

/* ------------------------------------------------------------------ */
/* Agent tools                                                         */
/* ------------------------------------------------------------------ */

export interface AgentToolDeps {
  spatialContext: SpatialContext;
  /** Full layers currently on the user's canvas (pins already verified in earlier turns) */
  existingLayers: MapLayer[];
  /** Request-scoped registries — filled by search / route tools, read by update_map_canvas */
  verifiedPlaces: Map<string, MapPin>;
  verifiedRoutes: Map<string, MapRoute>;
  endpoints?: { overpassUrl?: string; photonUrl?: string; valhallaUrl?: string };
  signal?: AbortSignal;
}

const latLng = z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) });

const CATEGORY = z.enum([
  'food',
  'cafe',
  'bar',
  'attraction',
  'museum',
  'park',
  'shopping',
  'convenience',
  'transit_station',
  'hotel',
  'custom',
]);

const TRAVEL_MODE = z.enum(['pedestrian', 'bicycle', 'auto']);

const pinRef = z.object({
  placeId: z.string().describe('Canonical id from a tool result or an existing layer, e.g. "osm:node/123"'),
  aiNote: z.string().max(120).optional().describe('Very short rationale shown on the pin card, e.g. "营业中 · 步行 5 分钟"'),
  order: z.number().int().min(1).max(50).optional().describe('1-based stop order for itineraries'),
});

const focusTarget = z.union([
  z.object({ type: z.literal('layer'), layerId: z.string() }),
  z.object({ type: z.literal('pin'), placeId: z.string() }),
  z.object({ type: z.literal('user_location') }),
]);

const canvasOp = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('upsert_layer'),
    layerId: z.string().optional().describe('Existing layerId to update, or your own short slug for a new layer'),
    name: z.string().min(1).max(60).describe('Freeform layer name, e.g. "附近拉面", "Day 1 浅草线"'),
    color: z.string().optional().describe('Optional hex color like #F97316'),
    visible: z.boolean().optional(),
  }),
  z.object({
    type: z.literal('set_layer_pins'),
    layerId: z.string(),
    mode: z.enum(['replace', 'append', 'remove']),
    pins: z.array(pinRef).max(25),
  }),
  z.object({
    type: z.literal('set_layer_route'),
    layerId: z.string(),
    routeId: z.string().nullable().describe('routeId from compute_route, or null to clear'),
  }),
  z.object({ type: z.literal('toggle_layer'), layerId: z.string(), visible: z.boolean() }),
  z.object({ type: z.literal('delete_layer'), layerId: z.string() }),
  z.object({ type: z.literal('focus_map'), target: focusTarget }),
]);

const updateCanvasInput = z.object({ operations: z.array(canvasOp).min(1).max(20) });
type UpdateCanvasInput = z.infer<typeof updateCanvasInput>;

/** Compact place summary returned to the LLM (no coordinates needed for reasoning). */
function compactPlace(p: VerifiedPlace) {
  return {
    placeId: p.placeId,
    name: p.name,
    ...(p.localName ? { localName: p.localName } : {}),
    category: p.category,
    ...(p.cuisine ? { cuisine: p.cuisine } : {}),
    openNow: p.openNow ?? null,
    ...(p.openingHoursRaw ? { openingHours: p.openingHoursRaw.slice(0, 80) } : {}),
    ...(typeof p.distanceMeters === 'number' ? { distanceMeters: p.distanceMeters } : {}),
    hasWikipedia: p.hasWikipedia,
    ...(p.formattedAddress ? { address: p.formattedAddress.slice(0, 80) } : {}),
    ...(p.website ? { hasWebsite: true } : {}),
  };
}

function errMsg(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function rememberPlaces(deps: AgentToolDeps, places: VerifiedPlace[]) {
  for (const p of places) deps.verifiedPlaces.set(p.placeId, toMapPin(p));
}

export interface LayerSummary {
  layerId: string;
  name: string;
  color: string;
  visible: boolean;
  pinCount: number;
  deleted?: boolean;
  route?: { travelMode: TravelMode; totalDistanceMeters: number; totalDurationSeconds: number } | null;
}

export interface UpdateCanvasOutput {
  ok: boolean;
  hydratedOps: HydratedCanvasOp[];
  layers: LayerSummary[];
  errors: string[];
}

/**
 * Create the 4 contract tools bound to a request-scoped verified registry.
 * Tool results flow: search/route → registry → update_map_canvas hydration → client store.
 */
export function createAgentTools(deps: AgentToolDeps) {
  const ctx = deps.spatialContext;
  // Working copy of the canvas so multiple update_map_canvas calls in one turn compose correctly.
  let workingLayers: MapLayer[] = deps.existingLayers.slice();

  const anchorFor = (
    anchor: 'user_location' | 'viewport' | 'coordinates',
    coordinates?: LatLng
  ): { center?: LatLng; bounds?: SpatialContext['viewport']['bounds']; used: string } | { error: string } => {
    if (anchor === 'coordinates') {
      if (!coordinates) return { error: 'anchor "coordinates" requires coordinates (take them from a search_places result).' };
      return { center: coordinates, used: 'coordinates' };
    }
    if (anchor === 'user_location') {
      if (ctx.userLocation) return { center: { lat: ctx.userLocation.lat, lng: ctx.userLocation.lng }, used: 'user_location' };
      return { bounds: ctx.viewport.bounds, used: 'viewport (GPS unavailable, fell back to visible map area)' };
    }
    return { bounds: ctx.viewport.bounds, used: 'viewport' };
  };

  return {
    search_nearby_pois: tool({
      description:
        'Discover real OpenStreetMap POIs by category around the user GPS, inside the visible viewport, or around given coordinates (Overpass API). Returns verified placeIds with openNow (from OSM opening_hours), distance and notability signals. OSM has no star ratings.',
      inputSchema: z.object({
        category: CATEGORY,
        cuisineOrKeyword: z
          .string()
          .max(80)
          .optional()
          .describe('Optional filter on cuisine/name tags, e.g. "ramen", "sushi", "coffee", "ramen|ラーメン"'),
        anchor: z.enum(['user_location', 'viewport', 'coordinates']),
        coordinates: latLng.optional().describe('Required when anchor is "coordinates" — copy from a search_places result'),
        radiusMeters: z.number().min(50).max(10000).optional().describe('Default 1200, max 10000 (ignored for viewport)'),
        openNowOnly: z.boolean().optional(),
        maxResults: z.number().int().min(1).max(15).optional().describe('Default 10, max 15'),
      }),
      execute: async (input) => {
        const a = anchorFor(input.anchor, input.coordinates);
        if ('error' in a) return { error: a.error };
        try {
          const places = await searchNearbyPois({
            category: input.category,
            cuisineOrKeyword: input.cuisineOrKeyword,
            center: a.center,
            bounds: a.center ? undefined : a.bounds,
            radiusMeters: input.radiusMeters ?? 1200,
            maxResults: input.maxResults ?? 10,
            openNowOnly: input.openNowOnly,
            localTimeIso: ctx.localTimeIso,
            locale: ctx.locale,
            overpassUrl: deps.endpoints?.overpassUrl,
            signal: deps.signal,
          });
          rememberPlaces(deps, places);
          return {
            anchorUsed: a.used,
            count: places.length,
            places: places.map(compactPlace),
            ...(places.length === 0 ? { hint: 'No results: try a larger radius, a broader category, or a different keyword.' } : {}),
            ...(places.some((p) => p.source === 'nominatim')
              ? { note: 'Overpass was unavailable; results come from a bounded Nominatim fallback (still real OSM data, fewer tags).' }
              : {}),
          };
        } catch (err) {
          return { error: `POI search failed: ${errMsg(err)}` };
        }
      },
    }),

    search_places: tool({
      description:
        'Find specific named places (landmarks, stations, streets, districts, businesses) via Photon with Nominatim fallback. Returns verified placeIds plus their coordinates (use them only as search anchors, never invent your own).',
      inputSchema: z.object({
        query: z.string().min(1).max(200),
        biasAnchor: z.enum(['user_location', 'viewport', 'none']).optional(),
        limit: z.number().int().min(1).max(10).optional().describe('Default 6, max 10'),
      }),
      execute: async (input) => {
        const anchor = input.biasAnchor ?? (ctx.isViewingRemoteArea || !ctx.userLocation ? 'viewport' : 'user_location');
        try {
          const places = await searchPlaces({
            query: input.query,
            limit: input.limit ?? 6,
            bias: anchor === 'user_location' && ctx.userLocation ? { lat: ctx.userLocation.lat, lng: ctx.userLocation.lng } : undefined,
            biasBounds: anchor === 'viewport' ? ctx.viewport.bounds : undefined,
            locale: ctx.locale,
            localTimeIso: ctx.localTimeIso,
            photonUrl: deps.endpoints?.photonUrl,
            signal: deps.signal,
          });
          rememberPlaces(deps, places);
          return {
            count: places.length,
            places: places.map((p) => ({
              ...compactPlace(p),
              location: { lat: Number(p.location.lat.toFixed(5)), lng: Number(p.location.lng.toFixed(5)) },
            })),
          };
        } catch (err) {
          return { error: `Place search failed: ${errMsg(err)}` };
        }
      },
    }),

    compute_route: tool({
      description:
        'Compute a real multi-stop route (Valhalla, OSRM fallback) between verified placeIds. Returns a routeId to attach with update_map_canvas set_layer_route, plus distance/duration per leg.',
      inputSchema: z.object({
        origin: z.union([
          z.object({ type: z.literal('user_location') }),
          z.object({ type: z.literal('place_id'), placeId: z.string() }),
        ]),
        destination: z.object({ type: z.literal('place_id'), placeId: z.string() }),
        intermediates: z.array(z.object({ placeId: z.string() })).max(18).optional(),
        travelMode: TRAVEL_MODE.optional().describe('Default "pedestrian"'),
        optimizeWaypointOrder: z.boolean().optional(),
      }),
      execute: async (input) => {
        const resolve = (placeId: string) =>
          deps.verifiedPlaces.get(placeId) ?? findExistingPin(workingLayers, placeId) ?? findExistingPin(deps.existingLayers, placeId);
        const waypoints: Array<{ placeId: string; lat: number; lng: number }> = [];
        const unknown: string[] = [];
        if (input.origin.type === 'user_location') {
          if (!ctx.userLocation) return { error: 'User GPS is unavailable; use a place_id origin instead.' };
          waypoints.push({ placeId: 'user_location', lat: ctx.userLocation.lat, lng: ctx.userLocation.lng });
        } else {
          const p = resolve(input.origin.placeId);
          if (p) waypoints.push({ placeId: p.placeId, ...p.location });
          else unknown.push(input.origin.placeId);
        }
        for (const w of input.intermediates ?? []) {
          const p = resolve(w.placeId);
          if (p) waypoints.push({ placeId: p.placeId, ...p.location });
          else unknown.push(w.placeId);
        }
        const dest = resolve(input.destination.placeId);
        if (dest) waypoints.push({ placeId: dest.placeId, ...dest.location });
        else unknown.push(input.destination.placeId);

        if (unknown.length) {
          return { error: `Unknown placeId(s): ${unknown.join(', ')}. Search for them first; never invent ids.` };
        }
        try {
          const route = await computeRoute({
            waypoints,
            travelMode: input.travelMode ?? 'pedestrian',
            optimizeWaypointOrder: input.optimizeWaypointOrder,
            valhallaUrl: deps.endpoints?.valhallaUrl,
            language: ctx.locale,
            signal: deps.signal,
          });
          deps.verifiedRoutes.set(route.id, route);
          return {
            routeId: route.id,
            travelMode: route.travelMode,
            totalDistanceMeters: route.totalDistanceMeters,
            totalDurationSeconds: route.totalDurationSeconds,
            orderedPlaceIds: route.orderedPlaceIds,
            legs: route.legs.map((l) => ({
              from: l.fromPlaceId,
              to: l.toPlaceId,
              distanceMeters: l.distanceMeters,
              durationSeconds: l.durationSeconds,
            })),
            engine: route.engine,
          };
        } catch (err) {
          return { error: `Routing failed: ${errMsg(err)}` };
        }
      },
    }),

    update_map_canvas: tool<UpdateCanvasInput, UpdateCanvasOutput>({
      description:
        'Atomically update the map canvas: create/rename layers, set numbered pins, attach routes, toggle/delete layers and move the camera. Reference places ONLY by placeId and routes ONLY by routeId — the server hydrates real coordinates and rejects anything unverified.',
      inputSchema: updateCanvasInput,
      execute: async ({ operations }): Promise<UpdateCanvasOutput> => {
        const { hydratedOps, errors } = hydrateCanvasOps(operations as RawCanvasOp[], {
          verifiedPlaces: deps.verifiedPlaces,
          verifiedRoutes: deps.verifiedRoutes,
          existingLayers: workingLayers,
        });
        const before = new Set(workingLayers.map((l) => l.id));
        workingLayers = applyCanvasOps(workingLayers, hydratedOps).layers;
        const touched = new Set(
          hydratedOps.filter((o) => o.type !== 'focus_map').map((o) => (o as { layerId: string }).layerId)
        );
        const layers: LayerSummary[] = [];
        for (const id of touched) {
          const l = workingLayers.find((x) => x.id === id);
          if (!l) {
            if (before.has(id)) {
              const old = deps.existingLayers.find((x) => x.id === id);
              layers.push({ layerId: id, name: old?.name ?? id, color: old?.color ?? '#64748B', visible: false, pinCount: 0, deleted: true });
            }
            continue;
          }
          layers.push({
            layerId: l.id,
            name: l.name,
            color: l.color,
            visible: l.visible,
            pinCount: l.pins.length,
            route: l.route
              ? {
                  travelMode: l.route.travelMode,
                  totalDistanceMeters: l.route.totalDistanceMeters,
                  totalDurationSeconds: l.route.totalDurationSeconds,
                }
              : null,
          });
        }
        return { ok: errors.length === 0, hydratedOps, layers, errors };
      },
      // The LLM only needs a compact summary — full GeoJSON goes to the client, not back into context.
      // History replays may carry client-stripped outputs (no hydratedOps), so read defensively.
      toModelOutput: (output: UpdateCanvasOutput) => {
        const o = (output ?? {}) as Partial<UpdateCanvasOutput> & { appliedOps?: number };
        const layers = Array.isArray(o.layers) ? o.layers : [];
        return {
          type: 'json' as const,
          // JSON round-trip guarantees a plain JSONValue for the provider.
          value: JSON.parse(
            JSON.stringify({
              ok: Boolean(o.ok),
              appliedOps: Array.isArray(o.hydratedOps) ? o.hydratedOps.length : (o.appliedOps ?? undefined),
              layers: layers.map((l) => ({
                layerId: l?.layerId,
                name: l?.name,
                pinCount: l?.pinCount,
                deleted: l?.deleted || undefined,
                route: l?.route ?? undefined,
              })),
              errors: Array.isArray(o.errors) ? o.errors.map(String) : [],
            })
          ),
        };
      },
    }),
  };
}

export type AgentTools = ReturnType<typeof createAgentTools>;
