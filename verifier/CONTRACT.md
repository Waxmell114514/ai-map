# AI-Map Implementer & Verifier Contract

> **Audience**: Implementing Agent (e.g., Claude Opus 5.5) or Human Developer  
> **Source of Truth**: [SPEC.md](../SPEC.md) + This Contract  
> **Verifier Command**: `node verifier/verify.mjs --phase=<1|2|3|4|all> [--live] [--e2e]`

---

## Non-Negotiable Rules for the Implementer

1. **DO NOT modify any file inside `verifier/`**. If a check fails, fix your implementation, never weaken or bypass the verifier.
2. **100% Open-Source Map Stack Only**:
   - Use `maplibre-gl` (+ `react-map-gl`) and OpenFreeMap (or configurable open vector tile URL).
   - **NEVER** install or import commercial/key-gated map SDKs (`@vis.gl/react-google-maps`, `@googlemaps/*`, `mapbox-gl`, `maps.googleapis.com`).
   - Only external **deep links** (`https://www.google.com/maps/...`, `https://maps.apple.com/...`, `geo:...`) are allowed for navigation/review handoff.
3. **Zero Hallucinated Coordinates**:
   - The LLM must never output raw `lat`/`lng` or polylines into canvas mutations.
   - `update_map_canvas` must only accept `placeId` / `routeId` references and hydrate them server-side via `hydrateCanvasOps`.
4. **Stay Pragmatic (No Rabbit Holes)**:
   - Complete one phase at a time and run `node verifier/verify.mjs --phase=<N>` until it exits `0` before moving to the next phase.
   - Install `tsx` in `devDependencies` (e.g. `npm i -D tsx`) so the verifier can directly execute TypeScript contract tests with `@/*` path aliases.

---

## Required Exported Contracts (Tested Automatically by Verifier)

Keep UI internals and helper decomposition clean and idiomatic, while preserving these exact file paths and exported function signatures so the automated verifier can validate behavior objectively.

### Phase 1 — MapLibre Shell, GPS & Canvas State

1. **`public/manifest.webmanifest`**: Valid PWA manifest JSON (`name`, `short_name`, `display: "standalone"`, `start_url`, `icons`).
2. **`public/sw.js`**: Lightweight service worker that caches app shell assets and **explicitly bypasses** `/api/*` and cross-origin tile/API requests.
3. **`src/lib/db/schema.ts`**: Dexie IndexedDB schema defining `trips`, `layers`, and `messages` tables with `schemaVersion`.
4. **`src/lib/canvas/reducer.ts`** (pure canvas mutation engine, used by `src/store/useMapStore.ts`):
   ```ts
   export function applyCanvasOps(
     layers: MapLayer[],
     ops: HydratedCanvasOp[]
   ): { layers: MapLayer[]; focusTarget?: FocusTarget };
   ```
   - Must handle all 6 operations idempotently without mutating input arrays:
     - `upsert_layer` (create new layer if `layerId` missing/not found, or update `name`/`color`/`visible` if found)
     - `set_layer_pins` (`mode: 'replace' | 'append' | 'remove'`, deduplicating by `placeId` on `append`)
     - `set_layer_route` (attach or clear `route` on target layer)
     - `toggle_layer` (set `visible`)
     - `delete_layer` (remove layer)
     - `focus_map` (set returned `focusTarget`)

### Phase 2 — Open-Source GeoProvider Adapters & Deep Links

1. **`src/lib/geo/nav-links.ts`**:
   ```ts
   export function buildGoogleMapsNavUrl(
     pin: { lat: number; lng: number; name?: string },
     travelMode?: TravelMode | 'transit'
   ): string;
   export function buildGoogleMapsSearchUrl(
     pin: { lat: number; lng: number; name: string }
   ): string;
   export function buildGoogleMapsMultiStopUrl(
     stops: Array<{ lat: number; lng: number }>,
     travelMode?: TravelMode
   ): string;
   export function buildAppleMapsNavUrl(
     pin: { lat: number; lng: number; name?: string },
     travelMode?: TravelMode | 'transit'
   ): string;
   export function buildGeoUri(
     pin: { lat: number; lng: number; name?: string }
   ): string;
   ```
2. **`src/lib/geo/opening-hours.ts`**:
   ```ts
   export function evaluateOpenNow(
     openingHoursRaw: string | undefined | null,
     atDate?: Date
   ): boolean | null;
   ```
   - Must return `true` for `"24/7"`, accurate boolean for standard OSM hours (e.g. `"Mo-Su 11:00-22:00"`), and `null` (never throw!) for empty or malformed inputs.
3. **`src/lib/geo/overpass.ts`**:
   ```ts
   export function buildOverpassQuery(params: {
     category: string;
     cuisineOrKeyword?: string;
     bounds?: { north: number; south: number; east: number; west: number };
     center?: { lat: number; lng: number };
     radiusMeters?: number;
     limit?: number;
   }): string;
   export function searchNearbyPois(params: any): Promise<any[]>;
   ```
   - Must enforce `[out:json]`, a bounded `[timeout:N]` (`<= 25`), clamped radius (`<= 10000`), and sanitize/escape `cuisineOrKeyword` so special characters (`"`, `;`, `]`, `)`, `\n`) cannot break out of or inject Overpass QL statements.
   - Must configure at least one mirror fallback URL and send a descriptive `User-Agent` header.
4. **`src/lib/geo/valhalla.ts`**:
   ```ts
   export function decodePolyline6ToGeoJson(encoded: string): {
     type: 'LineString';
     coordinates: [number, number][];
   };
   export function computeRoute(params: any): Promise<any>;
   ```
   - **Critical**: GeoJSON coordinates MUST be `[longitude, latitude]` (`[lng, lat]`), NOT `[lat, lng]`, decoded with precision `1e6` (Valhalla polyline6).
   - Must include OSRM fallback and send `X-Client-Id` header.
5. **`src/lib/geo/photon.ts`**:
   ```ts
   export function searchPlaces(params: any): Promise<any[]>;
   ```
   - Must query Photon with Nominatim fallback and send a descriptive `User-Agent` header.
6. **`src/app/api/places/enrich/route.ts`**: `GET` endpoint accepting `?wikipedia=en:Senso-ji` (or `?tag=...`), returning JSON with `summary` / `thumbnail` (and HTTP 400 when missing required params).

### Phase 3 — Model-Agnostic AI Copilot & Anti-Hallucination Hydration

1. **`src/lib/ai/system-prompt.ts`**:
   ```ts
   export function buildSystemPrompt(spatialContext: SpatialContext): string;
   ```
   - Must inject user location (or explicit note when GPS unavailable), viewport bounds, `isViewingRemoteArea`, active layers snapshot, and explicit rules forbidding fabricated coordinates or star ratings.
2. **`src/lib/ai/tools.ts`**:
   ```ts
   export function hydrateCanvasOps(
     ops: RawCanvasOp[],
     ctx: {
       verifiedPlaces: Map<string, MapPin>;
       verifiedRoutes: Map<string, MapRoute>;
       existingLayers: MapLayer[];
     }
   ): { hydratedOps: HydratedCanvasOp[]; errors: string[] };

   export function createAgentTools(deps: any): Record<string, any>;
   ```
   - `hydrateCanvasOps` MUST:
     - Hydrate `set_layer_pins` entries whose `placeId` exists in `ctx.verifiedPlaces` OR in any layer of `ctx.existingLayers` (so editing existing itineraries works).
     - Reject any `placeId` not found in either source, recording a descriptive message in `errors` and **never** letting an unverified pin slip into `hydratedOps`.
     - Hydrate `set_layer_route` entries whose `routeId` exists in `ctx.verifiedRoutes` (or `null` to clear); reject unknown `routeId`s into `errors`.
   - `createAgentTools` MUST expose all 4 tools: `search_nearby_pois`, `search_places`, `compute_route`, `update_map_canvas`.
3. **`src/app/api/chat/route.ts`**:
   - `POST` handler supporting Vercel AI SDK streaming, `.env` keys + BYOK headers (`x-llm-api-key`, `x-llm-provider`, `x-llm-model`), returning HTTP 400 on invalid body and a clean JSON error (401/400/503, never an unhandled 500 stack trace) when no LLM key is configured.

### Phase 4 — Release Readiness, Security & E2E

1. **`src/app/api/config/route.ts`**:
   - `GET` returning JSON with `{ defaultMapStyleUrl, supportedProviders, hasServerLlmKey, demoMode }` — **must never leak any API key or secret value**.
2. **`.env.example`**: Documents LLM keys + optional open geospatial endpoint overrides (`NEXT_PUBLIC_MAP_STYLE_URL`, `OVERPASS_URL`, `PHOTON_URL`, `VALHALLA_URL`).
3. **`README.md`**: Documents quickstart, Vercel deploy, ODbL / OpenStreetMap attribution, and optional self-hosting.
4. **Production Build & Smoke Checks**: `npm run build` exits `0`; built server serves `/`, `/api/config`, `/api/places/enrich`, `/api/chat` cleanly.
5. **Mobile E2E (`--e2e`)**: In a `390×844` mobile viewport with mocked GPS, MapLibre `<canvas>` renders with non-zero size, zero uncaught page errors, Bottom Sheet composer & Settings modal are interactive.

---

## Recommended Workflow for Opus 5.5

```bash
# After Phase 1
node verifier/verify.mjs --phase=1

# After Phase 2
node verifier/verify.mjs --phase=2

# After Phase 3
node verifier/verify.mjs --phase=3

# Final full gate (add --live to hit real OSM/Valhalla, --e2e for Playwright mobile check)
node verifier/verify.mjs --all
node verifier/verify.mjs --all --live --e2e
```
