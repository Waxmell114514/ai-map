import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  CheckSuite,
  ROOT_DIR,
  assert,
  fileExists,
  readText,
  runTsTest,
} from './lib/runner.mjs';

export async function runPhase3() {
  const suite = new CheckSuite('Phase 3 — Model-Agnostic AI Copilot & Anti-Hallucination Hydration');
  console.log(`\n=== ${suite.phaseName} ===`);

  await suite.check(
    'P3-PROVIDER-AGNOSTIC',
    'Dynamic AI provider factory supports Gemini, OpenAI, and Anthropic (+ BYOK headers)',
    () => {
      assert(fileExists('src/lib/ai/provider.ts'), 'Missing src/lib/ai/provider.ts');
      const src = readText('src/lib/ai/provider.ts');
      assert(/@ai-sdk\/google/.test(src), 'provider.ts must support @ai-sdk/google (Gemini)');
      assert(/@ai-sdk\/openai/.test(src), 'provider.ts must support @ai-sdk/openai (OpenAI / compatible)');
      assert(/@ai-sdk\/anthropic/.test(src), 'provider.ts must support @ai-sdk/anthropic (Claude)');

      assert(fileExists('src/app/api/chat/route.ts'), 'Missing src/app/api/chat/route.ts');
      const chatSrc = readText('src/app/api/chat/route.ts');
      assert(/x-llm-api-key/i.test(chatSrc), '/api/chat must support BYOK x-llm-api-key header');
      assert(/x-llm-provider/i.test(chatSrc), '/api/chat must support x-llm-provider header');
      assert(/streamText/.test(chatSrc), '/api/chat must use Vercel AI SDK streamText');
    },
    'Implement multi-provider factory in src/lib/ai/provider.ts and BYOK header resolution in src/app/api/chat/route.ts.'
  );

  await suite.check(
    'P3-SYSTEM-PROMPT',
    'buildSystemPrompt injects GPS, viewport bounds, remote-area flag, layers, and anti-hallucination rules',
    () => {
      assert(fileExists('src/lib/ai/system-prompt.ts'), 'Missing src/lib/ai/system-prompt.ts');
      const modUrl = pathToFileURL(path.join(ROOT_DIR, 'src/lib/ai/system-prompt.ts')).href;
      runTsTest(
        'p3-system-prompt',
        `
        import assert from 'node:assert/strict';
        import { buildSystemPrompt } from ${JSON.stringify(modUrl)};

        const prompt = buildSystemPrompt({
          userLocation: { lat: 35.7148, lng: 139.7967, accuracyMeters: 12, timestamp: Date.now() },
          viewport: {
            center: { lat: 35.6895, lng: 139.6917 },
            bounds: { north: 35.70, south: 35.67, east: 139.71, west: 139.67 },
            zoom: 14,
          },
          isViewingRemoteArea: true,
          layers: [
            {
              id: 'layer-1',
              name: 'Day 1 浅草线',
              visible: true,
              pinCount: 1,
              pins: [{ placeId: 'osm:node/1001', name: '浅草寺', location: { lat: 35.7148, lng: 139.7967 }, order: 1 }],
              hasRoute: false,
            },
          ],
          locale: 'zh-CN',
          localTimeIso: '2026-11-29T12:00:00+09:00',
        });

        assert.equal(typeof prompt, 'string');
        assert.ok(prompt.includes('35.7148') && prompt.includes('139.7967'), 'Prompt must inject user GPS coordinates');
        assert.ok(prompt.includes('35.7') && prompt.includes('139.67'), 'Prompt must inject viewport bounds');
        assert.ok(prompt.includes('Day 1 浅草线') && prompt.includes('osm:node/1001'), 'Prompt must inject active layers snapshot');
        assert.ok(
          /rating|评分|星级|star/i.test(prompt),
          'Prompt must explicitly instruct LLM not to fabricate star ratings (OSM has no star ratings)'
        );
        assert.ok(
          /coordinate|坐标|fabricat|编造|hallucinat|placeId/i.test(prompt),
          'Prompt must forbid fabricating coordinates and require tool-verified placeId'
        );

        // Also test GPS-denied null userLocation case (must not crash)
        const promptNoGps = buildSystemPrompt({
          userLocation: null,
          viewport: {
            center: { lat: 35.6895, lng: 139.6917 },
            bounds: { north: 35.70, south: 35.67, east: 139.71, west: 139.67 },
            zoom: 14,
          },
          isViewingRemoteArea: false,
          layers: [],
          locale: 'zh-CN',
          localTimeIso: '2026-11-29T12:00:00+09:00',
        });
        assert.ok(promptNoGps.length > 100, 'Prompt must gracefully handle null userLocation');
        console.log('OK');
        `
      );
    },
    'Ensure buildSystemPrompt injects userLocation, viewport bounds, layers snapshot, and explicit anti-hallucination rules.'
  );

  await suite.check(
    'P3-ANTI-HALLUCINATION-HYDRATION',
    'hydrateCanvasOps hydrates verified & existing places/routes and STRICTLY rejects fabricated IDs',
    () => {
      assert(fileExists('src/lib/ai/tools.ts'), 'Missing src/lib/ai/tools.ts');
      const modUrl = pathToFileURL(path.join(ROOT_DIR, 'src/lib/ai/tools.ts')).href;
      runTsTest(
        'p3-hydration',
        `
        import assert from 'node:assert/strict';
        import { hydrateCanvasOps, createAgentTools } from ${JSON.stringify(modUrl)};

        assert.equal(typeof hydrateCanvasOps, 'function', 'hydrateCanvasOps must be exported');
        assert.equal(typeof createAgentTools, 'function', 'createAgentTools must be exported');

        const verifiedPin = {
          id: 'pin-v1',
          placeId: 'osm:node/555001',
          name: 'Verified Ramen Shop',
          location: { lat: 35.7123, lng: 139.7955 },
          category: 'restaurant',
          cuisine: 'ramen',
          osmUrl: 'https://www.openstreetmap.org/node/555001',
        };
        const existingPin = {
          id: 'pin-e1',
          placeId: 'osm:node/111001',
          name: 'Existing Temple',
          location: { lat: 35.7148, lng: 139.7967 },
          category: 'attraction',
          osmUrl: 'https://www.openstreetmap.org/node/111001',
        };
        const verifiedRoute = {
          id: 'route-verified-1',
          travelMode: 'pedestrian',
          geometry: { type: 'LineString', coordinates: [[139.7955, 35.7123], [139.7967, 35.7148]] },
          totalDistanceMeters: 310,
          totalDurationSeconds: 240,
          orderedPlaceIds: ['osm:node/555001', 'osm:node/111001'],
          legs: [],
        };

        const ctx = {
          verifiedPlaces: new Map([['osm:node/555001', verifiedPin]]),
          verifiedRoutes: new Map([['route-verified-1', verifiedRoute]]),
          existingLayers: [
            {
              id: 'layer-existing',
              tripId: 'trip-1',
              name: 'Day 1',
              color: '#2563EB',
              visible: true,
              pins: [existingPin],
              createdAt: '2026-11-29T00:00:00Z',
              updatedAt: '2026-11-29T00:00:00Z',
            },
          ],
        };

        // Case 1: Valid hydration from both verifiedPlaces AND existingLayers + valid route
        const okRes = hydrateCanvasOps([
          { type: 'upsert_layer', layerId: 'layer-existing', name: 'Day 1 Updated', visible: true },
          {
            type: 'set_layer_pins',
            layerId: 'layer-existing',
            mode: 'replace',
            pins: [
              { placeId: 'osm:node/555001', aiNote: '步行 4 分钟', order: 1 },
              { placeId: 'osm:node/111001', aiNote: '经典地标', order: 2 },
            ],
          },
          { type: 'set_layer_route', layerId: 'layer-existing', routeId: 'route-verified-1' },
        ], ctx);

        assert.equal(okRes.errors.length, 0, \`Unexpected hydration errors: \${okRes.errors.join('; ')}\`);
        const pinOp = okRes.hydratedOps.find((o) => o.type === 'set_layer_pins');
        assert.ok(pinOp && pinOp.pins.length === 2, 'Both verified and existing pins must hydrate');
        assert.equal(pinOp.pins[0].location.lat, 35.7123, 'Must hydrate exact server latitude');
        assert.equal(pinOp.pins[0].aiNote, '步行 4 分钟', 'Must preserve AI note');
        assert.equal(pinOp.pins[1].location.lng, 139.7967, 'Must hydrate existing layer pin');

        const routeOp = okRes.hydratedOps.find((o) => o.type === 'set_layer_route');
        assert.ok(routeOp && routeOp.route?.geometry?.type === 'LineString', 'Must hydrate verified GeoJSON route');

        // Case 2: Hallucinated placeId and hallucinated routeId MUST be rejected
        const badRes = hydrateCanvasOps([
          {
            type: 'set_layer_pins',
            layerId: 'layer-existing',
            mode: 'append',
            pins: [
              { placeId: 'osm:node/999999999999', aiNote: 'Hallucinated cafe' },
              { placeId: 'osm:node/555001', aiNote: 'Real ramen' },
            ],
          },
          { type: 'set_layer_route', layerId: 'layer-existing', routeId: 'route-fake-999' },
        ], ctx);

        assert.ok(badRes.errors.length >= 2, 'Fabricated placeId and routeId must produce errors');
        const badPinOp = badRes.hydratedOps.find((o) => o.type === 'set_layer_pins');
        if (badPinOp) {
          assert.ok(
            !badPinOp.pins.some((p) => p.placeId === 'osm:node/999999999999'),
            'Hallucinated placeId must NEVER appear in hydratedOps'
          );
        }
        const badRouteOp = badRes.hydratedOps.find((o) => o.type === 'set_layer_route');
        assert.ok(!badRouteOp, 'Hallucinated routeId must NOT emit a hydrated set_layer_route op');

        // Case 3: createAgentTools exposes all 4 contract tools
        const tools = createAgentTools({
          spatialContext: {
            userLocation: null,
            viewport: { center: { lat: 35.71, lng: 139.79 }, bounds: { north: 35.72, south: 35.70, east: 139.81, west: 139.78 }, zoom: 14 },
            isViewingRemoteArea: false,
            layers: [],
            locale: 'zh-CN',
            localTimeIso: '2026-11-29T12:00:00Z',
          },
          existingLayers: [],
          verifiedPlaces: new Map(),
          verifiedRoutes: new Map(),
        });
        for (const name of ['search_nearby_pois', 'search_places', 'compute_route', 'update_map_canvas']) {
          assert.ok(tools && tools[name], \`createAgentTools must expose tool: \${name}\`);
        }
        console.log('OK');
        `
      );
    },
    'Implement hydrateCanvasOps and createAgentTools in src/lib/ai/tools.ts rejecting unverified placeId/routeId references.'
  );

  return suite.summary();
}
