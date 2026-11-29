# AI-Map — Map-First AI Travel Companion

> 地图优先的开源 AI 旅行助手 · 100% open-source geospatial stack · **$0 map API fees, no credit card**

AI-Map is a mobile-first **PWA** where a full-screen **MapLibre + OpenStreetMap** map is the main surface and an AI copilot draws **verified** pins, named layers and real routes onto it while you chat:

- *"我现在饿了，附近步行 10 分钟内有什么拉面？"* → a `附近拉面` layer with numbered pins, open-now status and distance.
- Pan anywhere and ask *"这片区域有哪些博物馆？"* → searches strictly inside the visible map.
- *"从浅草寺出发，顺路吃早午餐再去晴空塔，单独放一个图层"* → a named itinerary layer with a real Valhalla walking route, editable in natural language (*"把中间那家换成离河边更近的咖啡店"*).

The LLM **never outputs coordinates**. It references `placeId` / `routeId` values returned by tools; the server hydrates real geometry from OpenStreetMap / Valhalla and rejects anything unverified ([anti-hallucination hydration](./SPEC.md#4-system-architecture--data-flow)).

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2FWaxmell114514%2Fai-map&env=GEMINI_API_KEY&envDescription=Only%20one%20LLM%20key%20is%20needed%20(Gemini%2C%20OpenAI%20or%20Anthropic)%20%E2%80%94%20the%20map%20stack%20needs%20no%20keys.&project-name=ai-map)

---

## Quickstart (under 2 minutes)

Requirements: Node.js 20+ and **one** LLM key — or a local [Ollama](https://ollama.com).

```bash
git clone https://github.com/Waxmell114514/ai-map.git
```

```bash
cd ai-map && npm install
```

```bash
cp .env.example .env.local
```

Put one key in `.env.local` (`GEMINI_API_KEY`, `OPENAI_API_KEY` or `ANTHROPIC_API_KEY`), or for Ollama:

```bash
echo "OPENAI_BASE_URL=http://localhost:11434/v1" >> .env.local && echo "LLM_MODEL=llama3.1" >> .env.local
```

```bash
npm run dev
```

Open http://localhost:3000 on your phone or desktop. No server key? The app still runs — open **⚙ 设置 → AI 模型** and paste your own key (**BYOK**). It is stored only in your browser's `localStorage` and sent per request via `x-llm-api-key` / `x-llm-provider` / `x-llm-model` headers; the server holds it in memory for that single request and never logs it.

Production build:

```bash
npm run build && npm start
```

---

## The open-source stack

| Layer | Default (zero key) | Self-hostable |
| :-- | :-- | :-- |
| Map renderer | [MapLibre GL JS](https://maplibre.org) via `react-map-gl/maplibre` | — |
| Vector tiles | [OpenFreeMap](https://openfreemap.org) (`liberty` / `bright` / `positron` / `dark`) | any MapLibre style URL (`NEXT_PUBLIC_MAP_STYLE_URL`, PMTiles) |
| POI discovery | [Overpass API](https://overpass-api.de) + mirror failover → bounded Nominatim fallback | `wiktorn/overpass-api` (`OVERPASS_URL`) |
| Named search | [Photon](https://photon.komoot.io) → [Nominatim](https://nominatim.org) fallback | `rtuszik/photon-docker` (`PHOTON_URL`) |
| Routing | [Valhalla](https://valhalla.github.io/valhalla/) (FOSSGIS) → OSRM fallback | `ghcr.io/gis-ops/docker-valhalla` (`VALHALLA_URL`) |
| Landmark info | Wikipedia REST summaries | — |
| AI | [Vercel AI SDK](https://ai-sdk.dev) — Gemini / OpenAI / Claude / any OpenAI-compatible | Ollama, vLLM… (`OPENAI_BASE_URL`) |
| Storage | IndexedDB via Dexie (trips, layers, chat — offline-capable) | cloud-sync-ready schema |

Public OSM services are community infrastructure. AI-Map is polite by default: descriptive `User-Agent` / `X-Client-Id` headers, request timeouts with failover, Nominatim's 1 req/s limit, and server-side caching (Overpass 6 h, Photon 24 h, routes 12 h, Wikipedia 24 h) keyed on a ~110 m coordinate grid — which OpenStreetMap's ODbL license permits.

Navigation handoff: every pin has one-tap deep links to **Google Maps** (navigate / check reviews), **Apple Maps**, **OpenStreetMap**, and a `geo:` URI for Organic Maps / OsmAnd. Only links — no commercial map SDKs are loaded.

---

## Attribution & license (OpenStreetMap / ODbL)

Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), available under the **Open Database License (ODbL)**. Vector tiles by OpenFreeMap. The MapLibre attribution control stays enabled on the map; keep it visible if you fork the UI. OpenStreetMap has **no star ratings** — the AI is instructed never to invent them and ranks by distance, opening hours, tag richness and Wikipedia notability instead.

---

## Deploy

### Vercel (one click)

Use the button above, set **one** of `GEMINI_API_KEY` / `OPENAI_API_KEY` / `ANTHROPIC_API_KEY` (or none, and let users BYOK). Requests paid by your key are rate-limited per IP (`CHAT_RATE_LIMIT_PER_MIN`, default 20). `/api/chat` declares `maxDuration = 60`.

### Self-hosting the geo services (optional, Docker)

For heavy traffic, run your own Overpass, Photon and Valhalla for your region:

```bash
docker compose -f docker-compose.selfhost.yml up -d
```

Then point AI-Map at them in `.env.local`:

```bash
OVERPASS_URL=http://localhost:12345/api/interpreter
PHOTON_URL=http://localhost:2322/api
VALHALLA_URL=http://localhost:8002
```

Edit the Geofabrik extract URLs in `docker-compose.selfhost.yml` for your region (the example uses Kantō, Japan). Initial imports take from minutes (city) to hours (country). Users can also point their own browser session at custom **https** endpoints in **⚙ 设置 → 开放数据端点** (disable with `ALLOW_CLIENT_ENDPOINT_OVERRIDES=false`).

---

## Configuration reference

See [`.env.example`](./.env.example). Highlights:

| Variable | Purpose |
| :-- | :-- |
| `GEMINI_API_KEY` / `OPENAI_API_KEY` / `ANTHROPIC_API_KEY` | Server LLM key (pick one) |
| `OPENAI_BASE_URL` | Any OpenAI-compatible endpoint (Ollama, DeepSeek, OpenRouter) |
| `LLM_PROVIDER`, `LLM_MODEL` | Force a provider / model |
| `NEXT_PUBLIC_MAP_STYLE_URL` | Default MapLibre style |
| `OVERPASS_URL`, `OVERPASS_MIRROR_URLS`, `PHOTON_URL`, `NOMINATIM_URL`, `VALHALLA_URL`, `OSRM_URL` | Open geo endpoints |
| `CHAT_RATE_LIMIT_PER_MIN` | Per-IP limit for server-paid chat requests |

`GET /api/config` exposes runtime metadata (`defaultMapStyleUrl`, `supportedProviders`, `hasServerLlmKey`, `demoMode`) and never any secret.

---

## Project layout & verification

```text
src/app/            layout (PWA metadata), page, API routes: chat · places/enrich · config
src/components/     map/ (MapCanvas, markers, routes, pills) · sheet/ (BottomSheet, chat, place card) · settings/
src/lib/ai/         provider factory · system prompt · tools + hydrateCanvasOps
src/lib/geo/        overpass · photon · valhalla · opening-hours · wikipedia · nav-links · cache
src/lib/canvas/     pure applyCanvasOps reducer
src/lib/db/         Dexie schema + repository
src/store/          Zustand stores (map canvas, settings)
```

The spec lives in [SPEC.md](./SPEC.md). An automated verifier checks every milestone:

```bash
node verifier/verify.mjs --all --live --e2e
```

(`--live` hits the public Photon/Valhalla APIs; `--e2e` runs a headless 390×844 mobile Chromium check via Playwright.)

## License

MIT for the code. Map data © OpenStreetMap contributors (ODbL).
