# AI-Map — Map-First AI Travel Companion Technical Specification

> **Version**: v1.1 (100% Open-Source Geospatial Stack — Zero Map API Billing)  
> **Status**: Ready for Review & Implementation  
> **Repository**: `Waxmell114514/ai-map`  
> **Automated Verifier**: [verifier/CONTRACT.md](./verifier/CONTRACT.md) — run `node verifier/verify.mjs --phase=<1|2|3|4|all>`

---

## 1. Product Vision & Core Principles

Traditional conversational AI travel tools are **Chat-first**: text is the primary surface and maps appear as static, disconnected cards without live location awareness. When actually traveling, the user's mental model is **Map-first**: *"Where am I right now, what is around me (or in the area I'm looking at), and how do these places connect?"*

**AI-Map** is a 100% open-source, mobile-first **PWA (Progressive Web App)** that flips the paradigm: an interactive **MapLibre + OpenStreetMap** map is the full-screen canvas, and an AI copilot communicates with the user while directly drawing verified pins, multi-stop routes, and named layers onto the map — **with zero commercial map API fees and no credit card required**.

### Core Architectural Principles

1. **Map-First, AI-Driven Canvas**: The map occupies `100dvh`. AI controls layers, pins, routes, and camera focus via structured tool calls; users inspect pins, toggle layers, pan/zoom, and launch external navigation directly from the map.
2. **100% Open-Source Geospatial Stack (\$0 Map Cost)**:
   - **Map Renderer**: **MapLibre GL JS** (GPU-accelerated WebGL vector rendering, superior native GeoJSON layer styling).
   - **Base Vector Tiles**: **OpenFreeMap** (free, open-source OSM vector tiles — no API key, no usage caps, self-hostable via PMTiles/MBTiles).
   - **POI & Geocoding**: **Overpass API** (structured nearby & bounding-box POI queries) + **Photon** (fast OSM text search / geocoding) + optional **Wikipedia REST API** enrichment for landmarks.
   - **Routing Engine**: **Valhalla** (FOSSGIS public instance or self-hosted Docker) with **OSRM** fallback for walking, cycling, and driving multi-stop routes.
3. **Zero-Hallucination Geospatial Data**: The LLM **never** invents latitude/longitude coordinates or route geometries. Every coordinate and GeoJSON route rendered on the canvas is hydrated server-side from verified OSM / Photon / Valhalla tool results.
4. **Offline-Friendly & Aggressive Caching (ODbL Advantage)**: Unlike Google Maps ToS (which forbids caching POI data and routes), OpenStreetMap's ODbL license lets us cache search/route results cleanly and store complete trip layers offline in **IndexedDB** — great for subways and roaming travelers, while being polite to public OSM community servers.
5. **Model-Agnostic AI Layer**: Built on the **Vercel AI SDK**, supporting Gemini, OpenAI, Anthropic Claude, or any OpenAI-compatible / local Ollama endpoint via `.env` or **BYOK**.

---

## 2. Scope: MVP v1 vs. v2 Roadmap

| Capability | MVP v1 (In Scope) | v2+ Roadmap (Deferred) |
| :--- | :--- | :--- |
| **Platform** | Mobile-first Responsive Web / PWA (`Add to Home Screen`) | Native Wrapper (Capacitor / Expo) for background GPS |
| **Map & Tiles** | MapLibre GL JS + OpenFreeMap vector styles (`liberty` / `bright` / `positron`), configurable tile URL | Custom offline PMTiles regional packs |
| **Location Context** | Live GPS blue dot (`watchPosition`) + current viewport `bounds`/`center`/`zoom` sent to AI | Compass heading cone, geofenced proximity alerts |
| **POI Discovery** | Overpass API (category/nearby/bbox search) + Photon (named place search) + local `opening_hours` parsing (`openNow`) + Wikipedia summary on landmarks | Overture Maps Places dataset integration, optional Web Search/review enrichment |
| **Routing** | Valhalla (with OSRM fallback): **Walking (`pedestrian`), Cycling (`bicycle`), Driving (`auto`)** + multi-stop waypoint optimization (`optimized_route`) | Open-source global GTFS public transit routing (Transitous / MOTIS) |
| **AI Map Canvas** | AI creates/renames/recolors/clears **freeform named layers** (e.g. `附近拉面`, `Day 1 浅草线`, `雨天备选`), plots numbered pins, draws styled GeoJSON routes, flies camera | Manual drag-and-drop pin reordering & hand-drawn polygons |
| **Map Interactions** | Tap pin for Place Detail sheet (category, cuisine, parsed open-now hours, address, website, Wikipedia snippet, AI note), toggle layer visibility, recenter GPS, pan/zoom anywhere | Street View / Mapillary open street-level imagery |
| **Navigation Handoff** | One-tap deep link to **Google Maps**, **Apple Maps**, or **OpenStreetMap / Geo URI** (also convenient for checking live crowd reviews or real-time transit timetables) | In-app turn-by-turn voice navigation |
| **Persistence & Keys** | Local-first IndexedDB (`Dexie.js`) with cloud-sync-ready schema + `.env` server proxy + BYOK LLM keys | User accounts (Supabase), cloud sync, shareable trip links |

---

## 3. Mobile UX & Interaction Specification

### 3.1 Screen Anatomy (Mobile Portrait `390×844` Baseline)

```text
┌─────────────────────────────────────┐
│ [● GPS / 视野模式]   [Trip ▾] [⚙]   │  ← Top Floating HUD (glassmorphic)
│ [✦ 全部] [🟠 附近拉面] [🔵 Day1浅草]  │  ← Horizontal Scrollable Layer Pills (toggle visibility)
│                                     │
│       (MapLibre GL Vector Map)      │
│      ● User Live Blue Dot           │
│     ① ── ─ ─ ── ② ── ─ ─ ── ③       │  ← Color-coded numbered pins + GeoJSON route lines
│                                     │
│                         [⌖ Recenter]│  ← Floating Map Controls
│                         [🗺 Style  ] │  ← Switch Liberty / Bright / Positron / Dark
├─────────────────────────────────────┤
│             ━━━━━                   │  ← Draggable 3-Detent Bottom Sheet
│  [🔍 搜这片区域] [🍜 附近美食] [🧭 规划] │  ← Context-aware Quick Chips
│  ┌───────────────────────────────┐  │
│  │ AI 对话流（流式回复 + 操作徽章）  │  │  ← e.g. "✓ 已在 [Day 1 浅草] 标注 4 个地点并画好步行路线"
│  └───────────────────────────────┘  │
│  [ 问问 AI：附近有什么评价高的拉面？ ] [↑]│  ← Fixed Chat Composer
└─────────────────────────────────────┘
```

### 3.2 Bottom Sheet 3-Detent Behavior

- **Collapsed (~16% height)**: Drag handle + quick action chips + chat input bar — maximizes map visibility while walking.
- **Half (~48% height, Default during active chat)**: Map visible above (auto-adjusts `fitBounds` padding so markers stay centered in the upper half) and streaming AI response below.
- **Expanded (~88% height)**: Full conversation reading mode.
- **Pin Detail Sub-sheet**: Tapping any map marker slides up a compact Place Card:
  - Name (localized + original), Category / Cuisine badges, **Parsed Open-Now Status** (computed locally from OSM `opening_hours`), Distance from GPS, Address, Website/Phone links, Wikipedia excerpt (for landmarks), and AI's recommendation note.
  - Action buttons: **"Google Maps 导航/看评价"**, **"Apple Maps 导航"**, **"OSM 查看"**.

### 3.3 Core User Journeys

1. **On-the-Go Nearby Exploration**:
   - User grants GPS permission → Map centers on live blue dot.
   - User asks: *"我现在饿了，附近步行 10 分钟内有什么拉面或居酒屋？"*
   - Frontend attaches `userLocation` + `viewportBounds` → AI calls `search_nearby_pois` (Overpass API with OSM tags `amenity=restaurant|fast_food`, `cuisine~ramen|japanese`) → AI filters/ranks candidates (preferring places currently open & well-tagged) → calls `update_map_canvas` (`upsert_layer("附近拉面")` + `set_layer_pins` + `focus_map`).
2. **Viewport-Aware Exploration ("Search This Area")**:
   - User pans the map away from GPS to another neighborhood or city.
   - Top HUD indicates **"当前视野：远离我的位置"**.
   - User asks: *"这片区域有哪些博物馆和适合休息的咖啡馆？"*
   - AI reads `viewport.bounds` from `SpatialContext`, queries Overpass / Photon strictly inside the visible bounding box, and plots results on a named layer without snapping back to GPS.
3. **Multi-Layer Itinerary Canvas & Natural-Language Editing**:
   - User asks: *"帮我规划明天上午从浅草寺出发，顺路吃个早午餐再去晴空塔的步行路线，单独放一个图层"*
   - AI calls `search_places` (Photon for `浅草寺`, `晴空塔`) + `search_nearby_pois` (Overpass for cafes/brunch between them) → `compute_route(mode="pedestrian", optimizeOrder=false)` (Valhalla) → `update_map_canvas` (`upsert_layer("浅草-晴空塔半日游")` + `set_layer_pins` + `set_layer_route` + `focus_map`).
   - Follow-up edit: *"把中间那家换成一个离河边更近的咖啡店，重画路线"* → AI reads the active layer's pins from `SpatialContext`, queries Overpass near the river, recalculates via Valhalla, and updates the same layer atomically.
4. **GPS Permission Denied / Desktop Fallback**:
   - Non-blocking banner ("未开启定位，可拖动地图探索任意区域"); app relies seamlessly on `viewportBounds` + named location search.

---

## 4. System Architecture & Data Flow

```mermaid
flowchart TD
    subgraph Client ["Mobile PWA Client (Next.js App Router)"]
        UI["MapLibre GL Canvas + Bottom Sheet Chat UI"]
        GPS["Geolocation Watcher + Viewport Bounds Tracker"]
        Store["Zustand Canvas Store"]
        IDB["IndexedDB (Dexie.js) — Trips / Layers / Offline Cache"]
        UI <--> Store
        GPS --> Store
        Store <--> IDB
    end

    subgraph Server ["Next.js Route Handlers (BFF Proxy)"]
        ChatAPI["/api/chat — Vercel AI SDK streamText"]
        Registry["Per-Request Verified Place & Route Registry"]
        GeoAdapter["Open GeoProvider Adapters + Polite Cache/Throttle"]
        PlaceAPI["/api/places/enrich — Wikipedia / OSM Detail Proxy"]
        Guard["Rate Limiter + BYOK LLM Header / .env Resolver"]
    end

    subgraph OpenData ["100% Open-Source Geospatial Services (Public or Self-Hosted)"]
        Tiles["OpenFreeMap Vector Tiles (Direct from Browser)"]
        Overpass["Overpass API (OSM Structured POI Search)"]
        Photon["Photon / Nominatim (OSM Text & Landmark Search)"]
        Valhalla["Valhalla / OSRM (Open Routing Engine)"]
        Wiki["Wikipedia REST API (Landmark Summaries)"]
    end

    subgraph AI ["LLM Provider (Model-Agnostic)"]
        LLM["Gemini / OpenAI / Claude / Ollama"]
    end

    UI -. "Vector Tiles (Zero Key)" .-> Tiles
    UI -- "POST /api/chat (messages + SpatialContext + BYOK)" --> Guard
    Guard --> ChatAPI
    ChatAPI <--> LLM
    ChatAPI --> GeoAdapter
    GeoAdapter <--> Overpass
    GeoAdapter <--> Photon
    GeoAdapter <--> Valhalla
    GeoAdapter --> Registry
    Registry -- "Hydrated verified CanvasOps (SSE)" --> Store
    UI -- "GET /api/places/enrich" --> PlaceAPI
    PlaceAPI <--> Wiki
```

### Turn Execution Sequence (Anti-Hallucination Hydration Flow)

```mermaid
sequenceDiagram
    participant U as User (PWA)
    participant S as /api/chat (Next.js)
    participant L as LLM (Vercel AI SDK)
    participant O as Overpass / Photon / Valhalla

    U->>S: message + SpatialContext (GPS, bounds, layers)
    S->>L: streamText(systemPrompt + context + tools)
    L->>S: tool_call: search_places / search_nearby_pois
    S->>O: Query Photon or Overpass (with cache & mirror fallback)
    O-->>S: Verified OSM POIs (osmId, lat, lng, tags, opening_hours)
    S->>S: Parse opening_hours -> openNow & store in verifiedPlaceMap
    S-->>L: tool_result: compact POI list (with placeId = "osm:node/123")
    opt Route requested
        L->>S: tool_call: compute_route(placeIds, mode="pedestrian")
        S->>O: POST Valhalla /route (fallback: OSRM)
        O-->>S: GeoJSON LineString + legs (distance, duration)
        S->>S: Store in request-scoped verifiedRouteMap
        S-->>L: tool_result: routeId + leg summary
    end
    L->>S: tool_call: update_map_canvas(ops referencing placeId / routeId)
    S->>S: Hydrate exact coordinates & GeoJSON from verified maps
    S-->>U: Stream text tokens + verified CanvasOp payloads
    U->>U: Apply ops to Zustand + IndexedDB & animate MapLibre camera
```

> **Anti-Hallucination Hydration Pattern**: The server resolves every `placeId` (`osm:node/...`, `osm:way/...`) and `routeId` against the request-scoped `verifiedPlaceMap` / `verifiedRouteMap` (plus existing pins in `SpatialContext`) before streaming the result to the client. The LLM never copies raw coordinates or polylines — guaranteeing 100% real map geometry and drastically cutting output tokens.

---

## 5. Tech Stack & Project Structure

### Tech Stack

- **Framework**: Next.js 15+ (App Router, TypeScript strict mode)
- **Styling & Mobile UI**: Tailwind CSS v4 + `lucide-react` + 3-detent mobile bottom sheet
- **Map Engine**: `maplibre-gl` + `react-map-gl` (MapLibre entrypoint) — pure open-source WebGL vector map with native GeoJSON layers, custom HTML markers, smooth `flyTo`/`fitBounds`, and zero vendor lock-in
- **Base Tiles**: OpenFreeMap (`https://tiles.openfreemap.org/styles/liberty`) — configurable via `NEXT_PUBLIC_MAP_STYLE_URL`
- **OSM Utilities**: `opening_hours` (evaluate OSM `opening_hours` strings locally into `openNow`), `@mapbox/polyline` (decode Valhalla precision-6 polylines into GeoJSON `LineString`)
- **AI Orchestration**: `ai` (Vercel AI SDK) + `@ai-sdk/google`, `@ai-sdk/openai`, `@ai-sdk/anthropic` + `zod`
- **State & Local Persistence**: `zustand` + `dexie` (IndexedDB)
- **PWA**: `manifest.webmanifest` + lightweight Service Worker (app-shell caching)

### Directory Layout

```text
ai-map/
├── public/
│   ├── manifest.webmanifest
│   ├── sw.js
│   └── icons/
├── src/
│   ├── app/
│   │   ├── layout.tsx                  # Mobile viewport, safe-area, PWA metadata
│   │   ├── page.tsx                    # Main Map-first workspace
│   │   └── api/
│   │       ├── chat/route.ts           # Streaming AI + open geospatial tools endpoint
│   │       ├── places/enrich/route.ts  # On-demand Wikipedia / OSM tag enrichment + cache
│   │       └── config/route.ts         # Exposes runtime mode (demo vs BYOK, tile style)
│   ├── components/
│   │   ├── map/
│   │   │   ├── MapCanvas.tsx           # MapLibre instance, bounds tracker, camera controller
│   │   │   ├── UserLocationDot.tsx     # Live GPS blue dot + accuracy radius GeoJSON
│   │   │   ├── LayerMarkers.tsx        # Color-coded numbered markers per layer
│   │   │   ├── RouteLayer.tsx          # MapLibre GeoJSON LineString + casing + arrows
│   │   │   └── LayerPillBar.tsx        # Top horizontal freeform layer toggles
│   │   ├── sheet/
│   │   │   ├── BottomSheet.tsx         # 3-detent mobile draggable sheet
│   │   │   ├── ChatThread.tsx          # Streaming markdown + clickable CanvasOp badges
│   │   │   ├── ChatComposer.tsx        # Input + contextual quick spatial chips
│   │   │   └── PlaceDetailCard.tsx     # Tapped pin details + external nav & review handoff
│   │   └── settings/
│   │       └── SettingsModal.tsx       # LLM Provider/BYOK, Map Style, Custom Endpoints, Trips
│   ├── lib/
│   │   ├── ai/
│   │   │   ├── provider.ts             # Dynamic model factory (Gemini / OpenAI / Claude / Custom)
│   │   │   ├── system-prompt.ts        # Spatial-aware travel copilot + OSM tag guidance
│   │   │   └── tools.ts                # Zod schemas & handlers for Open Geo + Canvas tools
│   │   ├── geo/
│   │   │   ├── types.ts                # Provider-agnostic GeoProvider interface
│   │   │   ├── overpass.ts             # Overpass QL builder + mirror failover + tag parser
│   │   │   ├── photon.ts               # Photon geocoder (+ Nominatim fallback)
│   │   │   ├── valhalla.ts             # Valhalla routing (+ OSRM fallback) + polyline6->GeoJSON
│   │   │   ├── opening-hours.ts        # Safe OSM opening_hours -> openNow evaluator
│   │   │   ├── wikipedia.ts            # Wikipedia REST summary/thumbnail fetcher
│   │   │   ├── nav-links.ts            # Google Maps / Apple Maps / OSM deep-link builders
│   │   │   └── cache.ts                # LRU cache + polite rate throttle for public servers
│   │   ├── db/
│   │   │   ├── schema.ts               # Dexie IndexedDB schema (cloud-sync ready)
│   │   │   └── repository.ts           # CRUD helpers for trips, layers, messages
│   │   └── security/
│   │       └── rate-limit.ts           # Sliding-window IP limiter for public demo mode
│   ├── store/
│   │   └── useMapStore.ts              # Zustand store (canvas state, GPS, viewport, sheet state)
│   └── types/
│       ├── canvas.ts                   # Trip, MapLayer, MapPin, MapRoute, CanvasOp
│       └── spatial.ts                  # SpatialContext, LatLng, ViewportBounds
├── .env.example
└── SPEC.md
```

---

## 6. Core Data Models (Cloud-Sync & Offline Ready)

All persisted entities include `id` (UUID v4), `createdAt`, `updatedAt` (ISO-8601), and `schemaVersion` so a future Supabase/Postgres sync engine can upsert cleanly without local migrations.

```ts
export interface LatLng {
  lat: number;
  lng: number;
}

export interface ViewportBounds {
  north: number;
  south: number;
  east: number;
  west: number;
}

export type TravelMode = 'pedestrian' | 'bicycle' | 'auto';

export interface Trip {
  id: string;
  title: string;                // e.g. "东京 2026 秋" or "默认探索"
  activeLayerIds: string[];
  createdAt: string;
  updatedAt: string;
  schemaVersion: number;
}

export interface MapLayer {
  id: string;
  tripId: string;
  name: string;                 // Freeform: "附近拉面", "Day 1 浅草线", "雨天备选"
  color: string;                // High-contrast hex color
  visible: boolean;
  pins: MapPin[];               // Ordered array
  route?: MapRoute | null;
  createdAt: string;
  updatedAt: string;
}

export interface MapPin {
  id: string;                   // Local pin UUID
  placeId: string;              // Canonical OSM ID, e.g. "osm:node/123456" or "osm:way/78901"
  name: string;                 // Preferred localized name
  localName?: string;           // Native script name (e.g. Japanese/Local)
  location: LatLng;
  category: string;             // Normalized: "restaurant", "cafe", "museum", "attraction", etc.
  cuisine?: string;             // e.g. "ramen", "sushi", "coffee_shop"
  formattedAddress?: string;
  openingHoursRaw?: string;     // Raw OSM opening_hours string
  openNow?: boolean | null;     // Evaluated locally via opening_hours lib
  website?: string;
  phone?: string;
  wikipediaTag?: string;        // e.g. "en:Senso-ji" (for on-demand enrichment)
  wikidataId?: string;
  osmUrl: string;               // https://www.openstreetmap.org/node/...
  aiNote?: string;              // Short rationale from AI ("OSM 标注营业中，步行 5 分钟")
  order?: number;               // 1-based stop sequence for itineraries
}

export interface RouteLeg {
  fromPlaceId: string;
  toPlaceId: string;
  distanceMeters: number;
  durationSeconds: number;
  summary?: string;
}

export interface MapRoute {
  id: string;
  travelMode: TravelMode;
  /** GeoJSON LineString coordinates: [lng, lat][] for direct MapLibre rendering */
  geometry: {
    type: 'LineString';
    coordinates: [number, number][];
  };
  totalDistanceMeters: number;
  totalDurationSeconds: number;
  orderedPlaceIds: string[];
  legs: RouteLeg[];
}

export interface SpatialContext {
  userLocation: {
    lat: number;
    lng: number;
    accuracyMeters: number;
    timestamp: number;
  } | null;
  viewport: {
    center: LatLng;
    bounds: ViewportBounds;
    zoom: number;
  };
  /** True when viewport center is > 1.5km from userLocation */
  isViewingRemoteArea: boolean;
  layers: Array<{
    id: string;
    name: string;
    visible: boolean;
    pinCount: number;
    pins: Array<{
      placeId: string;
      name: string;
      location: LatLng;
      order?: number;
    }>;
    hasRoute: boolean;
    travelMode?: TravelMode;
  }>;
  locale: string;
  localTimeIso: string;
}
```

---

## 7. AI Agent & Tool Calling Contract

### 7.1 Spatial & OSM Reasoning Rules (System Prompt)

- **Anchor Selection**:
  - User asks about *"附近 / 我旁边 / 现在走路能到"* + `userLocation` exists → anchor to `userLocation`.
  - User asks about *"这里 / 这片区域 / 屏幕里"* or `isViewingRemoteArea === true` → restrict search to `viewport.bounds`.
  - User names a distant place (*"京都岚山有什么咖啡馆"*) → first call `search_places("岚山, 京都")` to locate the area, then `search_nearby_pois` around its coordinates.
- **Choosing Between Overpass and Photon**:
  - Use **`search_nearby_pois` (Overpass)** for category/discovery queries (*"拉面"*, *"咖啡馆"*, *"便利店"*, *"景点"*, *"公园"*).
  - Use **`search_places` (Photon)** for specific named landmarks, stations, streets, or businesses (*"浅草寺"*, *"Shibuya Sky"*, *"东京塔"*).
- **Honest Handling of Missing Star Ratings**:
  - OSM does not contain Google star ratings. Never hallucinate ratings (e.g., never say *"4.8 分"* unless explicitly returned by a data source). Instead, rank & explain recommendations using real verifiable signals: distance, `openNow` status, cuisine/tag richness, Wikipedia notability, and logical route order.
- **Layer Discipline**:
  - Reuse existing `layerId` when modifying an itinerary; create descriptive freeform layers when exploring a new theme or day.
  - Plot **3–7 curated pins** per query to keep mobile maps readable.

### 7.2 Tool Definitions (Zod Contracts)

#### Server-Executed Open Geospatial Tools

1. **`search_nearby_pois` (Overpass API)**
   - **Purpose**: Structured spatial POI discovery around user GPS, a target coordinate, or inside `viewport.bounds`.
   - **Input**:
     - `category: "food" | "cafe" | "bar" | "attraction" | "museum" | "park" | "shopping" | "convenience" | "transit_station" | "hotel" | "custom"`
     - `cuisineOrKeyword?: string` (optional regex filter on `cuisine` / `name` tags, e.g. `"ramen"`, `"sushi"`, `"coffee"`)
     - `anchor: "user_location" | "viewport" | "coordinates"`
     - `coordinates?: { lat: number, lng: number }` (when `anchor === "coordinates"`)
     - `radiusMeters?: number` (default `1200`, max `10000`)
     - `openNowOnly?: boolean`
     - `maxResults?: number` (default `10`, max `15`)
   - **Server Execution**:
     - Translates `category` + `cuisineOrKeyword` into a safe, bounded Overpass QL query (`[out:json][timeout:12]`, `nwr[...]` with `out center 40;`) — never lets the LLM write raw Overpass QL!
     - Evaluates `opening_hours` locally against `SpatialContext.localTimeIso`.
     - Sorts by notability (`wikipedia`/`wikidata` + tag completeness) & distance, stores verified places in `verifiedPlaceMap`.
   - **Output**: Compact verified list with `placeId`, `name`, `category`, `cuisine`, `openNow`, `distanceMeters`, `hasWikipedia`.

2. **`search_places` (Photon + Nominatim Fallback)**
   - **Purpose**: Find specific named landmarks, addresses, districts, or businesses.
   - **Input**:
     - `query: string`
     - `biasAnchor?: "user_location" | "viewport" | "none"`
     - `limit?: number` (default `6`, max `10`)
   - **Output**: Verified OSM places stored in `verifiedPlaceMap`.

3. **`compute_route` (Valhalla + OSRM Fallback)**
   - **Purpose**: Calculate real multi-stop route geometry, distance, and duration.
   - **Input**:
     - `origin: { type: "user_location" } | { type: "place_id", placeId: string }`
     - `destination: { type: "place_id", placeId: string }`
     - `intermediates?: Array<{ placeId: string }>`
     - `travelMode: "pedestrian" | "bicycle" | "auto"` (default `"pedestrian"`)
     - `optimizeWaypointOrder?: boolean` (uses Valhalla `/optimized_route` when `true`!)
   - **Server Execution**:
     - Resolves all `placeId`s from `verifiedPlaceMap ∪ spatialContextPins`.
     - Calls Valhalla `/route` (or `/optimized_route`); decodes precision-6 polyline to GeoJSON `LineString`. Falls back automatically to OSRM if Valhalla is unreachable.
     - Stores full `MapRoute` in `verifiedRouteMap`.
   - **Output**: `routeId`, `totalDistanceMeters`, `totalDurationSeconds`, `orderedPlaceIds`, and `legs`.

#### Hydrated Map Canvas Tool

4. **`update_map_canvas`** (Atomic batch operation)
   - **Input**: `operations: CanvasOperation[]`:
     - `{ type: "upsert_layer", layerId?: string, name: string, color?: string, visible?: boolean }`
     - `{ type: "set_layer_pins", layerId: string, mode: "replace" | "append" | "remove", pins: Array<{ placeId: string, aiNote?: string, order?: number }> }`
     - `{ type: "set_layer_route", layerId: string, routeId: string | null }`
     - `{ type: "toggle_layer", layerId: string, visible: boolean }`
     - `{ type: "delete_layer", layerId: string }`
     - `{ type: "focus_map", target: { type: "layer", layerId: string } | { type: "pin", placeId: string } | { type: "user_location" } }`
   - **Server Hydration**: Validates every `placeId` / `routeId` against verified registries and hydrates full `MapPin` and GeoJSON `MapRoute` objects into the streamed tool result.
   - **Client Effect**: Applies idempotently to `useMapStore` + IndexedDB and runs MapLibre `fitBounds` with bottom-sheet-aware padding.

---

## 8. Open-Source Infrastructure Reliability, Etiquette & Security

### 8.1 Zero-Cost Defaults & Self-Hostable Overrides (`.env.example`)

Every geospatial upstream is configurable via environment variables so small deployments work out of the box at **\$0**, while high-traffic public deployments can point to self-hosted Docker containers (or paid Stadia/MapTiler endpoints if ever desired):

| Component | Default Public Open Endpoint (Zero Key) | Self-Hostable Option | Server Cache TTL |
| :--- | :--- | :--- | :--- |
| **Vector Base Map** | `https://tiles.openfreemap.org/styles/liberty` | OpenFreeMap / Protomaps PMTiles on S3/R2 | Browser HTTP cache |
| **POI Discovery** | `https://overpass-api.de/api/interpreter` (+ mirror fallback `https://overpass.kumi.systems/api/interpreter`) | Docker `wiktorn/overpass-api` | **6 hours** (rounded grid/bbox key) |
| **Named Geocoding** | `https://photon.komoot.io/api` (fallback: Nominatim) | Docker `rtuszik/photon-docker` | **24 hours** |
| **Routing Engine** | `https://valhalla1.openstreetmap.de/route` (fallback: OSRM) | Docker `ghcr.io/gis-ops/docker-valhalla` | **12 hours** |
| **Landmark Info** | `https://{lang}.wikipedia.org/api/rest_v1/page/summary/...` | — | **24 hours** |

### 8.2 OSM Community Fair-Use Etiquette & Resilience

- **Mandatory Attribution**: Always render `© OpenStreetMap contributors` and `OpenFreeMap` attribution cleanly on the map (MapLibre handles this natively when style attribution is kept visible).
- **Identifying Headers**: Send descriptive `User-Agent: ai-map/1.0 (https://github.com/Waxmell114514/ai-map)` to Overpass/Photon/Nominatim and `X-Client-Id: ai-map` to Valhalla FOSSGIS.
- **Failover & Timeouts**: Every upstream call has an `AbortController` timeout (e.g. 10s for Overpass, 6s for Photon/Valhalla) + automatic mirror/engine failover so a busy public Overpass server never freezes the chat.
- **Coordinate Grid Cache Key**: Round `lat`/`lng` to 3 decimal places (~110m grid) when caching Overpass/Photon queries so nearby repeated searches hit cache instantly.

### 8.3 LLM Key Management & Security (Only Key Needed!)

Because the entire map & data stack requires **zero API keys**, the **only** secret needed to run AI-Map is an LLM key:
- **Self-hosted / Public Demo**: `.env` (`GEMINI_API_KEY`, `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, or `OPENAI_BASE_URL` for Ollama/DeepSeek/OpenRouter) protected by sliding-window IP rate limiting.
- **BYOK Mode**: User enters their own LLM API key in `SettingsModal` → stored locally in browser `localStorage` → sent over HTTPS via headers (`x-llm-api-key`, `x-llm-provider`, `x-llm-model`) → held strictly in memory for the single request and never logged.

### 8.4 External Navigation & Review Handoff (`src/lib/geo/nav-links.ts`)

Even with a 100% open-source map stack, travelers often want turn-by-turn voice navigation, live subway schedules, or crowd photo reviews before stepping into a restaurant. Every pin and routed layer provides 1-tap external deep links:
- **Google Maps (Navigate / Check Reviews)**:
  `https://www.google.com/maps/search/?api=1&query={encodeURIComponent(name)}%20{lat},{lng}` (for reviews) and `https://www.google.com/maps/dir/?api=1&destination={lat},{lng}&travelmode={walking|bicycling|driving|transit}` (for navigation)
- **Google Maps (Multi-Stop Layer Route)**:
  `https://www.google.com/maps/dir/?api=1&origin={oLat},{oLng}&destination={dLat},{dLng}&waypoints={w1Lat},{w1Lng}|{w2Lat},{w2Lng}&travelmode=walking`
- **Apple Maps**: `https://maps.apple.com/?daddr={lat},{lng}&q={encodeURIComponent(name)}&dirflg={w|d|r}`
- **OpenStreetMap / Geo URI**: `geo:{lat},{lng}?q={lat},{lng}({encodeURIComponent(name)})` (opens Organic Maps / OsmAnd natively on mobile!)

---

## 9. PWA & Mobile Engineering Details

1. **Viewport & Virtual Keyboard**: Use `h-[100dvh]`, `env(safe-area-inset-bottom)`, and `overscroll-behavior: none` so iOS Safari's dynamic address bar and software keyboard never clip the chat composer.
2. **Geolocation Battery Strategy**: `navigator.geolocation.watchPosition` with `{ enableHighAccuracy: true, maximumAge: 10000, timeout: 15000 }`, throttled to 3s or >5m displacement. Only center camera on initial lock or explicit **Recenter** tap — never fight user pan/zoom.
3. **Dynamic Camera Framing**: MapLibre `map.fitBounds(bounds, { padding: { top: 110, bottom: sheetHeightPx + 24, left: 36, right: 36 }, duration: 750 })` ensures markers and routes always frame cleanly above the bottom sheet.
4. **Offline-Capable Trips**: Because all `MapLayer` pins and GeoJSON route geometries are stored in IndexedDB, previously planned itineraries remain inspectable even when signal drops underground.

---

## 10. Implementation Milestones & Acceptance Criteria

### Phase 1: MapLibre Shell, Live GPS & Local-First Layers
- Scaffold Next.js App Router + TypeScript + Tailwind + PWA manifest.
- Integrate `maplibre-gl` + `react-map-gl` with OpenFreeMap vector tiles (with Liberty/Bright/Positron style switcher), live GPS blue dot, Recenter button, and `viewportBounds` tracker.
- Build 3-detent mobile `BottomSheet`, `LayerPillBar`, and Dexie IndexedDB persistence (`Trip`, `MapLayer`, `ChatMessage`).
- **Acceptance**: Runs with **zero API keys**, renders vector map smoothly on mobile, tracks live GPS without fighting manual pan, persists layers across reloads.

### Phase 2: Open-Source GeoProvider Adapters & Navigation Handoff
- Implement `overpass.ts` (safe QL builder + mirror failover), `photon.ts` (+ Nominatim fallback), `valhalla.ts` (+ OSRM fallback + polyline6 → GeoJSON), `opening-hours.ts`, `wikipedia.ts`, and server LRU cache.
- Build `RouteLayer` (styled MapLibre GeoJSON lines with white casing & travel-mode styling) and `PlaceDetailCard` with Google Maps / Apple Maps / Organic Maps (`geo:`) deep links.
- **Acceptance**: Searching nearby categories and computing multi-stop walking routes returns real OSM POIs and clean GeoJSON routes; tapping pins shows hours/details and launches external navigation.

### Phase 3: Model-Agnostic AI Copilot & Hydrated Canvas Protocol
- Wire `/api/chat` with Vercel AI SDK (`streamText`), dynamic provider factory (Gemini / OpenAI / Claude / OpenAI-compatible), and request-scoped `verifiedPlaceMap` / `verifiedRouteMap`.
- Implement `search_nearby_pois`, `search_places`, `compute_route`, and `update_map_canvas` tools.
- Connect streaming tool outputs to `useMapStore` so named layers, numbered pins, routes, and camera framing animate live as AI responds.
- **Acceptance**: All 3 core journeys (nearby food, pan-to-remote-area search, multi-stop named layer creation & natural-language editing) pass end-to-end with zero hallucinated coordinates.

### Phase 4: Open-Source Polish, BYOK Settings & Documentation
- Build `SettingsModal` (LLM provider/model/BYOK key, custom Overpass/Valhalla/Tile URL overrides, Trip CRUD).
- Add clickable inline operation badges in chat (tapping *"📍 已更新图层 [Day 1 浅草线] · 4 站 · 步行 24 分钟"* smoothly re-focuses the map).
- Write `README.md` with Vercel one-click deploy, `.env.example`, and optional Docker self-hosting instructions for Overpass/Valhalla.
- **Acceptance**: Clean `npm run build`, PWA installable, and anyone can clone & run locally with **only an LLM API key (or local Ollama)** in under 2 minutes.
