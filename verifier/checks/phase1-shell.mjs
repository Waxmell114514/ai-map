import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  CheckSuite,
  ROOT_DIR,
  assert,
  fileExists,
  readJson,
  readText,
  runCommand,
  runTsTest,
  walkFiles,
} from './lib/runner.mjs';

const FORBIDDEN_MAP_PACKAGES = [
  '@vis.gl/react-google-maps',
  '@googlemaps/js-api-loader',
  '@googlemaps/google-maps-services-js',
  '@react-google-maps/api',
  'mapbox-gl',
];

const FORBIDDEN_MAP_SDK_PATTERNS = [
  /maps\.googleapis\.com\/maps\/api\/js/i,
  /places\.googleapis\.com/i,
  /routes\.googleapis\.com/i,
  /api\.mapbox\.com/i,
];

export async function runPhase1() {
  const suite = new CheckSuite('Phase 1 — MapLibre Shell, GPS & Local-First Layers');
  console.log(`\n=== ${suite.phaseName} ===`);

  await suite.check(
    'P1-PKG',
    'package.json exists with required open-source map & PWA dependencies',
    () => {
      assert(fileExists('package.json'), 'Missing package.json');
      const pkg = readJson('package.json');
      const deps = { ...pkg.dependencies, ...pkg.devDependencies };

      for (const required of ['next', 'react', 'maplibre-gl', 'zustand', 'dexie', 'zod', 'ai']) {
        assert(Boolean(deps[required]), `Missing required dependency: ${required}`);
      }
      for (const forbidden of FORBIDDEN_MAP_PACKAGES) {
        assert(!deps[forbidden], `Forbidden commercial map SDK found in package.json: ${forbidden}`);
      }
    },
    'Install maplibre-gl, react-map-gl, zustand, dexie, zod, ai and remove any Google Maps / Mapbox SDK packages.'
  );

  await suite.check(
    'P1-OSS-POLICY',
    'Source code contains zero commercial map SDK imports or paid map tile/API endpoints',
    () => {
      const files = walkFiles('src');
      assert(files.length > 0, 'No files found in src/');
      for (const rel of files) {
        const content = readText(rel);
        for (const pkg of FORBIDDEN_MAP_PACKAGES) {
          assert(!content.includes(pkg), `Forbidden import "${pkg}" in ${rel}`);
        }
        for (const pat of FORBIDDEN_MAP_SDK_PATTERNS) {
          assert(!pat.test(content), `Forbidden commercial map API reference (${pat}) in ${rel}`);
        }
      }
    },
    'Only external navigation deep links (google.com/maps/dir, google.com/maps/search, maps.apple.com) are allowed; all map tiles & APIs must be open-source.'
  );

  await suite.check(
    'P1-MAPLIBRE',
    'MapLibre GL canvas uses OpenFreeMap/open vector style and preserves OSM attribution',
    () => {
      const files = walkFiles('src');
      const allSrc = files.map((f) => readText(f)).join('\n');
      assert(
        /maplibre-gl|react-map-gl/.test(allSrc),
        'No MapLibre GL integration found in src/'
      );
      assert(
        /openfreemap\.org|NEXT_PUBLIC_MAP_STYLE_URL/i.test(allSrc),
        'Expected OpenFreeMap default style or NEXT_PUBLIC_MAP_STYLE_URL override'
      );
      assert(
        !/attributionControl\s*[:=]\s*\{?\s*false\s*\}?/.test(allSrc),
        'Do not disable MapLibre attributionControl (ODbL requires OpenStreetMap attribution)'
      );
    },
    'Keep MapLibre attribution enabled and default to OpenFreeMap vector tiles with NEXT_PUBLIC_MAP_STYLE_URL override.'
  );

  await suite.check(
    'P1-MOBILE-PWA',
    'PWA manifest, safe Service Worker, and mobile 100dvh + safe-area handling exist',
    () => {
      assert(fileExists('public/manifest.webmanifest'), 'Missing public/manifest.webmanifest');
      const manifest = readJson('public/manifest.webmanifest');
      assert(typeof manifest.name === 'string' && manifest.name.length > 0, 'manifest.name missing');
      assert(manifest.display === 'standalone', 'manifest.display must be "standalone"');
      assert(Array.isArray(manifest.icons) && manifest.icons.length > 0, 'manifest.icons must be non-empty');

      assert(fileExists('public/sw.js'), 'Missing public/sw.js');
      const sw = readText('public/sw.js');
      assert(/\/api\//.test(sw), 'public/sw.js must explicitly bypass /api/ requests');

      const uiFiles = walkFiles('src', ['.tsx', '.css']);
      const uiContent = uiFiles.map((f) => readText(f)).join('\n');
      assert(/100dvh|h-dvh/.test(uiContent), 'Missing 100dvh / h-dvh mobile viewport layout');
      assert(/safe-area-inset/.test(uiContent), 'Missing env(safe-area-inset-*) handling for mobile notch/home bar');
      assert(/watchPosition/.test(uiContent), 'Missing navigator.geolocation.watchPosition live GPS watcher');
    },
    'Ensure manifest.webmanifest, API-bypassing sw.js, 100dvh/h-dvh, safe-area-inset, and geolocation.watchPosition are implemented.'
  );

  await suite.check(
    'P1-DEXIE',
    'IndexedDB Dexie schema defines trips, layers, messages with schemaVersion',
    () => {
      assert(fileExists('src/lib/db/schema.ts'), 'Missing src/lib/db/schema.ts');
      const schemaSrc = readText('src/lib/db/schema.ts');
      assert(/dexie/i.test(schemaSrc), 'src/lib/db/schema.ts must use Dexie');
      assert(/trips/.test(schemaSrc), 'Dexie schema missing trips table');
      assert(/layers/.test(schemaSrc), 'Dexie schema missing layers table');
      assert(/messages/.test(schemaSrc), 'Dexie schema missing messages table');
    },
    'Define Dexie tables for trips, layers, and messages in src/lib/db/schema.ts.'
  );

  await suite.check(
    'P1-CANVAS-REDUCER',
    'Pure canvas reducer applyCanvasOps handles all 6 operations idempotently',
    () => {
      assert(fileExists('src/lib/canvas/reducer.ts'), 'Missing src/lib/canvas/reducer.ts');
      const modUrl = pathToFileURL(path.join(ROOT_DIR, 'src/lib/canvas/reducer.ts')).href;
      runTsTest(
        'p1-canvas-reducer',
        `
        import assert from 'node:assert/strict';
        import { applyCanvasOps } from ${JSON.stringify(modUrl)};

        assert.equal(typeof applyCanvasOps, 'function', 'applyCanvasOps must be exported');

        const pinA = {
          id: 'pin-1',
          placeId: 'osm:node/1001',
          name: 'Ichiran Asakusa',
          location: { lat: 35.712, lng: 139.796 },
          category: 'restaurant',
          osmUrl: 'https://www.openstreetmap.org/node/1001',
        };
        const pinB = {
          id: 'pin-2',
          placeId: 'osm:node/1002',
          name: 'Senso-ji',
          location: { lat: 35.7148, lng: 139.7967 },
          category: 'attraction',
          osmUrl: 'https://www.openstreetmap.org/node/1002',
        };

        const initial = [];
        const r1 = applyCanvasOps(initial, [
          { type: 'upsert_layer', layerId: 'layer-day1', name: 'Day 1 浅草', color: '#2563EB', visible: true },
          { type: 'set_layer_pins', layerId: 'layer-day1', mode: 'replace', pins: [pinA] },
          { type: 'set_layer_pins', layerId: 'layer-day1', mode: 'append', pins: [pinA, pinB] },
          { type: 'focus_map', target: { type: 'layer', layerId: 'layer-day1' } },
        ]);

        assert.equal(initial.length, 0, 'applyCanvasOps must not mutate input array');
        assert.equal(r1.layers.length, 1, 'Should create 1 layer');
        assert.equal(r1.layers[0].name, 'Day 1 浅草');
        assert.equal(r1.layers[0].pins.length, 2, 'append must deduplicate by placeId');
        assert.ok(r1.focusTarget, 'focus_map must populate focusTarget');

        const route = {
          id: 'route-1',
          travelMode: 'pedestrian',
          geometry: { type: 'LineString', coordinates: [[139.796, 35.712], [139.7967, 35.7148]] },
          totalDistanceMeters: 350,
          totalDurationSeconds: 260,
          orderedPlaceIds: ['osm:node/1001', 'osm:node/1002'],
          legs: [],
        };

        const r2 = applyCanvasOps(r1.layers, [
          { type: 'set_layer_route', layerId: 'layer-day1', route },
          { type: 'toggle_layer', layerId: 'layer-day1', visible: false },
          { type: 'set_layer_pins', layerId: 'layer-day1', mode: 'remove', pins: [pinA] },
        ]);
        assert.equal(r2.layers[0].visible, false, 'toggle_layer must update visible');
        assert.equal(r2.layers[0].pins.length, 1, 'remove must delete matching placeId');
        assert.equal(r2.layers[0].pins[0].placeId, 'osm:node/1002');
        assert.equal(r2.layers[0].route?.id, 'route-1', 'set_layer_route must attach route');

        const r3 = applyCanvasOps(r2.layers, [
          { type: 'delete_layer', layerId: 'layer-day1' },
        ]);
        assert.equal(r3.layers.length, 0, 'delete_layer must remove the layer');
        console.log('OK');
        `
      );
    },
    'Implement pure applyCanvasOps(layers, ops) in src/lib/canvas/reducer.ts per verifier/CONTRACT.md.'
  );

  await suite.check(
    'P1-TYPECHECK',
    'TypeScript typecheck (tsc --noEmit) passes cleanly',
    () => {
      assert(
        fileExists('node_modules/.bin/tsc'),
        'TypeScript compiler not installed (missing node_modules/.bin/tsc). Run npm install.'
      );
      const tscBin = path.join(ROOT_DIR, 'node_modules', '.bin', 'tsc');
      const res = runCommand(tscBin, ['--noEmit']);
      assert(res.status === 0, (res.stdout + '\n' + res.stderr).trim().slice(0, 1500));
    },
    'Install typescript and fix all compiler errors without suppressing them via @ts-ignore.'
  );

  return suite.summary();
}
