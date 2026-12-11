import { z } from 'zod';
import type { MapLayer } from '@/types/canvas';
import type { SpatialContext } from '@/types/spatial';
import { FALLBACK_VIEWPORT, localIsoWithOffset } from '@/lib/spatial/context';
import { buildOsmUrl } from '@/lib/geo/nav-links';

const lat = z.number().finite().min(-90).max(90);
const lng = z.number().finite().min(-180).max(180);
const latLng = z.object({ lat, lng });
const travelMode = z.enum(['pedestrian', 'bicycle', 'auto']);
const placeId = z.string().regex(/^osm:(node|way|relation)\/\d+$/);

export const spatialContextSchema = z.object({
  userLocation: z
    .object({ lat, lng, accuracyMeters: z.number().nonnegative().max(1e6), timestamp: z.number() })
    .nullable(),
  viewport: z.object({
    center: latLng,
    bounds: z.object({ north: lat, south: lat, east: lng, west: lng }),
    zoom: z.number().min(0).max(24),
  }),
  isViewingRemoteArea: z.boolean(),
  layers: z
    .array(
      z.object({
        id: z.string().max(80),
        name: z.string().max(80),
        visible: z.boolean(),
        pinCount: z.number().int().nonnegative(),
        pins: z
          .array(z.object({ placeId: z.string().max(80), name: z.string().max(200), location: latLng, order: z.number().optional() }))
          .max(50),
        hasRoute: z.boolean(),
        travelMode: travelMode.optional(),
      })
    )
    .max(30),
  locale: z.string().max(35),
  localTimeIso: z.string().max(40),
});

/** Full pins of layers already on the canvas (verified in earlier turns, persisted client-side). */
const canvasPinSchema = z.object({
  id: z.string().max(80),
  placeId,
  name: z.string().max(200),
  localName: z.string().max(200).optional(),
  location: latLng,
  category: z.string().max(60),
  cuisine: z.string().max(80).optional(),
  formattedAddress: z.string().max(400).optional(),
  openingHoursRaw: z.string().max(512).optional(),
  openNow: z.boolean().nullable().optional(),
  website: z.string().max(500).optional(),
  phone: z.string().max(80).optional(),
  wikipediaTag: z.string().max(300).optional(),
  wikidataId: z.string().max(20).optional(),
  osmUrl: z.string().max(300),
  aiNote: z.string().max(200).optional(),
  order: z.number().optional(),
});

const canvasLayerSchema = z.object({
  id: z.string().max(80),
  name: z.string().max(80),
  color: z.string().max(20),
  visible: z.boolean(),
  pins: z.array(canvasPinSchema).max(50),
});

const messageSchema = z
  .object({
    id: z.string().max(200).optional(),
    role: z.enum(['user', 'assistant', 'system']),
    parts: z.array(z.record(z.string(), z.unknown())).max(200).optional(),
    content: z.string().max(8000).optional(),
  })
  .refine((m) => Array.isArray(m.parts) || typeof m.content === 'string', 'message needs parts or content');

export const chatRequestSchema = z.object({
  id: z.string().max(200).optional(),
  messages: z.array(messageSchema).min(1).max(200),
  spatialContext: spatialContextSchema.optional(),
  canvasLayers: z.array(canvasLayerSchema).max(30).optional(),
  trigger: z.string().optional(),
  messageId: z.string().optional(),
});

export type ChatRequest = z.infer<typeof chatRequestSchema>;

export function defaultSpatialContext(): SpatialContext {
  return {
    userLocation: null,
    viewport: FALLBACK_VIEWPORT,
    isViewingRemoteArea: false,
    layers: [],
    locale: 'zh-CN',
    localTimeIso: localIsoWithOffset(),
  };
}

/**
 * Existing canvas layers used for hydration of edits. Prefer the full pins the client sends;
 * fall back to the SpatialContext pin snapshot (placeId / name / location) when absent.
 */
export function existingLayersFrom(req: ChatRequest, ctx: SpatialContext): MapLayer[] {
  const now = new Date().toISOString();
  if (req.canvasLayers?.length) {
    return req.canvasLayers.map((l) => ({
      id: l.id,
      tripId: 'request',
      name: l.name,
      color: l.color,
      visible: l.visible,
      pins: l.pins,
      route: null,
      createdAt: now,
      updatedAt: now,
    }));
  }
  return ctx.layers.map((l) => ({
    id: l.id,
    tripId: 'request',
    name: l.name,
    color: '#2563EB',
    visible: l.visible,
    pins: l.pins
      .filter((p) => /^osm:(node|way|relation)\/\d+$/.test(p.placeId))
      .map((p) => ({
        id: p.placeId,
        placeId: p.placeId,
        name: p.name,
        location: p.location,
        category: 'place',
        osmUrl: buildOsmUrl(p.placeId, p.location),
        order: p.order,
      })),
    route: null,
    createdAt: now,
    updatedAt: now,
  }));
}
