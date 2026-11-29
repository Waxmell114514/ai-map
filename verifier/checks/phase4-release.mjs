import {
  CheckSuite,
  assert,
  fileExists,
  readText,
  runCommand,
  startNextServer,
  walkFiles,
} from './lib/runner.mjs';
import { runMobileE2E } from './e2e-mobile.mjs';

const SECRET_PATTERNS = [
  /AIza[0-9A-Za-z\-_]{35}/, // Google API key
  /sk-[A-Za-z0-9]{20,}/, // OpenAI / Anthropic key
  /sk-ant-[A-Za-z0-9\-_]{20,}/,
  /pk\.eyJ[A-Za-z0-9\-_]{20,}/, // Mapbox token
];

export async function runPhase4({ e2e = false } = {}) {
  const suite = new CheckSuite('Phase 4 — Production Build, API Smoke, Security & Release Readiness');
  console.log(`\n=== ${suite.phaseName} ===`);

  await suite.check(
    'P4-DOCS-ENV',
    '.env.example and README.md document LLM keys, open-source overrides, and ODbL attribution',
    () => {
      assert(fileExists('.env.example'), 'Missing .env.example');
      const envEx = readText('.env.example');
      assert(/GEMINI_API_KEY|OPENAI_API_KEY|ANTHROPIC_API_KEY/.test(envEx), '.env.example must document LLM API keys');
      assert(/NEXT_PUBLIC_MAP_STYLE_URL/.test(envEx), '.env.example must document NEXT_PUBLIC_MAP_STYLE_URL');
      assert(/OVERPASS_URL|VALHALLA_URL/.test(envEx), '.env.example must document self-hostable Overpass/Valhalla overrides');
      assert(!/GOOGLE_MAPS_/.test(envEx), '.env.example must NOT require GOOGLE_MAPS_* API keys');

      assert(fileExists('README.md'), 'Missing README.md');
      const readme = readText('README.md');
      assert(/OpenStreetMap|ODbL/i.test(readme), 'README.md must mention OpenStreetMap / ODbL attribution');
      assert(/MapLibre|OpenFreeMap/i.test(readme), 'README.md must document the open-source map stack');
    },
    'Ensure .env.example and README.md cover LLM keys, open geospatial overrides, and OSM attribution.'
  );

  await suite.check(
    'P4-NO-SECRETS',
    'No hardcoded API keys or secret tokens committed in src/ or public/',
    () => {
      const files = [...walkFiles('src'), ...walkFiles('public', ['.js', '.json', '.webmanifest'])];
      assert(files.length > 0, 'No source files found in src/ or public/ to scan');
      for (const rel of files) {
        const text = readText(rel);
        for (const pat of SECRET_PATTERNS) {
          assert(!pat.test(text), `Possible hardcoded secret matching ${pat} in ${rel}`);
        }
      }
    },
    'Remove any hardcoded API keys from source files and load secrets strictly from environment variables or BYOK headers.'
  );

  let buildPassed = false;
  await suite.check(
    'P4-PROD-BUILD',
    'Next.js production build (npm run build) succeeds cleanly',
    () => {
      const res = runCommand('npm', ['run', 'build'], {
        timeoutMs: 240_000,
        env: { NEXT_TELEMETRY_DISABLED: '1' },
      });
      assert(
        res.status === 0,
        `npm run build failed:\n${(res.stdout + '\n' + res.stderr).trim().slice(-2000)}`
      );
      buildPassed = true;
    },
    'Fix Next.js build / SSR / bundling errors until `npm run build` exits 0.'
  );

  if (buildPassed) {
    let server = null;
    try {
      // Boot with intentionally empty LLM keys to verify graceful missing-key & zero-key map shell
      server = await startNextServer({
        GEMINI_API_KEY: '',
        OPENAI_API_KEY: '',
        ANTHROPIC_API_KEY: '',
        NEXT_TELEMETRY_DISABLED: '1',
      });

      await suite.check(
        'P4-HTTP-HOME',
        'GET / renders map-first PWA shell with HTTP 200 and zero SSR error',
        async () => {
          const res = await fetch(`${server.baseUrl}/`);
          assert(res.status === 200, `Expected 200, got ${res.status}`);
          const html = await res.text();
          assert(html.includes('manifest.webmanifest'), 'HTML head must link manifest.webmanifest');
          assert(!html.includes('__next_error__') || !html.includes('NEXT_HTTP_ERROR_FALLBACK'), 'Unexpected Next.js error boundary');
        }
      );

      await suite.check(
        'P4-HTTP-CONFIG',
        'GET /api/config returns valid runtime metadata and leaks ZERO secrets',
        async () => {
          const res = await fetch(`${server.baseUrl}/api/config`);
          assert(res.status === 200, `Expected 200 from /api/config, got ${res.status}`);
          const text = await res.text();
          for (const pat of SECRET_PATTERNS) {
            assert(!pat.test(text), 'Secret pattern detected in /api/config response!');
          }
          const json = JSON.parse(text);
          assert(typeof json.defaultMapStyleUrl === 'string' && json.defaultMapStyleUrl.startsWith('http'), 'defaultMapStyleUrl must be a valid URL');
          assert(Array.isArray(json.supportedProviders) && json.supportedProviders.length >= 2, 'supportedProviders must list supported LLM providers');
          assert(typeof json.hasServerLlmKey === 'boolean', 'hasServerLlmKey must be boolean');
        },
        'Return { defaultMapStyleUrl, supportedProviders, hasServerLlmKey, demoMode } from GET /api/config.'
      );

      await suite.check(
        'P4-HTTP-ENRICH',
        'GET /api/places/enrich validates query parameters cleanly (400 on missing params)',
        async () => {
          const res = await fetch(`${server.baseUrl}/api/places/enrich`);
          assert(res.status === 400, `Expected 400 when missing params on /api/places/enrich, got ${res.status}`);
        }
      );

      await suite.check(
        'P4-HTTP-CHAT-GUARD',
        'POST /api/chat returns structured 4xx (not 500 crash) on malformed body or missing LLM key',
        async () => {
          const badBodyRes = await fetch(`${server.baseUrl}/api/chat`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ invalid: true }),
          });
          assert(
            badBodyRes.status >= 400 && badBodyRes.status < 500,
            `Malformed /api/chat body should return 4xx, got ${badBodyRes.status}`
          );

          const noKeyRes = await fetch(`${server.baseUrl}/api/chat`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
              messages: [{ role: 'user', content: '附近有什么拉面' }],
              spatialContext: {
                userLocation: { lat: 35.7148, lng: 139.7967, accuracyMeters: 10, timestamp: Date.now() },
                viewport: {
                  center: { lat: 35.7148, lng: 139.7967 },
                  bounds: { north: 35.72, south: 35.70, east: 139.81, west: 139.78 },
                  zoom: 15,
                },
                isViewingRemoteArea: false,
                layers: [],
                locale: 'zh-CN',
                localTimeIso: '2026-11-29T12:00:00Z',
              },
            }),
          });
          assert(
            noKeyRes.status === 400 || noKeyRes.status === 401 || noKeyRes.status === 503,
            `Missing LLM key should return actionable 400/401/503 JSON error, got ${noKeyRes.status}`
          );
          const errText = await noKeyRes.text();
          assert(errText.length > 0 && !errText.includes('<!DOCTYPE html>'), 'Missing key response must be structured JSON, not HTML error page');
        },
        'Validate request schema with Zod and return clean JSON error when neither .env nor x-llm-api-key header provides an LLM key.'
      );

      if (e2e) {
        await runMobileE2E(suite, server.baseUrl);
      } else {
        suite.skip('P4-E2E-MOBILE', 'Playwright mobile 390x844 E2E check (pass --e2e to enable)');
      }
    } finally {
      if (server) await server.stop();
    }
  } else {
    suite.skip('P4-HTTP-SMOKE', 'Skipped runtime HTTP smoke checks because npm run build failed');
  }

  return suite.summary();
}
