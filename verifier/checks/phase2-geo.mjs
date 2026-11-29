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

export async function runPhase2({ live = false } = {}) {
  const suite = new CheckSuite('Phase 2 — Open-Source GeoProvider Adapters & Deep Links');
  console.log(`\n=== ${suite.phaseName} ===`);

  await suite.check(
    'P2-NAV-LINKS',
    'External navigation deep links (Google Maps, Apple Maps, Geo URI) format URLs correctly',
    () => {
      assert(fileExists('src/lib/geo/nav-links.ts'), 'Missing src/lib/geo/nav-links.ts');
      const modUrl = pathToFileURL(path.join(ROOT_DIR, 'src/lib/geo/nav-links.ts')).href;
      runTsTest(
        'p2-nav-links',
        `
        import assert from 'node:assert/strict';
        import {
          buildGoogleMapsNavUrl,
          buildGoogleMapsSearchUrl,
          buildGoogleMapsMultiStopUrl,
          buildAppleMapsNavUrl,
          buildGeoUri,
        } from ${JSON.stringify(modUrl)};

        const pin = { lat: 35.7148, lng: 139.7967, name: '浅草寺 Senso-ji' };

        const gNav = buildGoogleMapsNavUrl(pin, 'pedestrian');
        assert.ok(gNav.startsWith('https://www.google.com/maps/dir/?'), 'Google nav URL prefix');
        assert.ok(gNav.includes('35.7148') && gNav.includes('139.7967'), 'Google nav includes coords');
        assert.ok(/travelmode=walking/i.test(gNav), 'pedestrian must map to walking in Google Maps');

        const gSearch = buildGoogleMapsSearchUrl(pin);
        assert.ok(gSearch.startsWith('https://www.google.com/maps/search/?'), 'Google search URL prefix');
        assert.ok(gSearch.includes(encodeURIComponent('浅草寺')), 'Google search encodes place name');

        const gMulti = buildGoogleMapsMultiStopUrl([
          { lat: 35.710, lng: 139.790 },
          { lat: 35.712, lng: 139.795 },
          { lat: 35.715, lng: 139.810 },
        ], 'pedestrian');
        assert.ok(gMulti.includes('origin=35.71'), 'Multi-stop includes origin');
        assert.ok(gMulti.includes('destination=35.715'), 'Multi-stop includes destination');
        assert.ok(gMulti.includes('waypoints='), 'Multi-stop includes intermediate waypoints');

        const apple = buildAppleMapsNavUrl(pin, 'pedestrian');
        assert.ok(apple.startsWith('https://maps.apple.com/?'), 'Apple Maps URL prefix');
        assert.ok(apple.includes('daddr=35.7148,139.7967') || apple.includes('daddr=35.7148%2C139.7967'), 'Apple Maps daddr');
        assert.ok(apple.includes('dirflg=w'), 'Apple Maps walking flag dirflg=w');

        const geo = buildGeoUri(pin);
        assert.ok(geo.startsWith('geo:35.7148,139.7967'), 'Geo URI format');
        console.log('OK');
        `
      );
    },
    'Export all 5 builders in src/lib/geo/nav-links.ts matching verifier/CONTRACT.md.'
  );

  await suite.check(
    'P2-OPENING-HOURS',
    'OSM opening_hours evaluator computes openNow accurately and never throws on invalid input',
    () => {
      assert(fileExists('src/lib/geo/opening-hours.ts'), 'Missing src/lib/geo/opening-hours.ts');
      const modUrl = pathToFileURL(path.join(ROOT_DIR, 'src/lib/geo/opening-hours.ts')).href;
      runTsTest(
        'p2-opening-hours',
        `
        import assert from 'node:assert/strict';
        import { evaluateOpenNow } from ${JSON.stringify(modUrl)};

        assert.equal(evaluateOpenNow('24/7', new Date('2026-11-29T03:00:00Z')), true, '24/7 must return true');
        assert.equal(evaluateOpenNow('', new Date()), null, 'empty string returns null');
        assert.equal(evaluateOpenNow(undefined, new Date()), null, 'undefined returns null');
        assert.equal(evaluateOpenNow(null, new Date()), null, 'null returns null');
        assert.equal(evaluateOpenNow('not valid osm hours ??? ###', new Date()), null, 'malformed string returns null instead of throwing');

        const midDay = new Date(2026, 10, 29, 13, 30, 0); // local 13:30
        const lateNight = new Date(2026, 10, 29, 2, 30, 0); // local 02:30
        assert.equal(evaluateOpenNow('Mo-Su 11:00-22:00', midDay), true, '13:30 within 11:00-22:00');
        assert.equal(evaluateOpenNow('Mo-Su 11:00-22:00', lateNight), false, '02:30 outside 11:00-22:00');
        console.log('OK');
        `
      );
    },
    'Use the opening_hours package wrapped in try/catch in src/lib/geo/opening-hours.ts.'
  );

  await suite.check(
    'P2-OVERPASS-SAFE',
    'Overpass QL builder enforces bounded timeout, radius clamping, and injection escaping',
    () => {
      assert(fileExists('src/lib/geo/overpass.ts'), 'Missing src/lib/geo/overpass.ts');
      const src = readText('src/lib/geo/overpass.ts');
      assert(/User-Agent/i.test(src), 'overpass.ts must send a descriptive User-Agent header');
      assert(
        /kumi\.systems|mail\.ru|private\.coffee|OVERPASS_MIRROR|mirrors|endpoints/i.test(src),
        'overpass.ts must configure at least one mirror fallback URL'
      );

      const modUrl = pathToFileURL(path.join(ROOT_DIR, 'src/lib/geo/overpass.ts')).href;
      runTsTest(
        'p2-overpass-safe',
        `
        import assert from 'node:assert/strict';
        import { buildOverpassQuery } from ${JSON.stringify(modUrl)};

        const q1 = buildOverpassQuery({
          category: 'food',
          cuisineOrKeyword: 'ramen',
          center: { lat: 35.7148, lng: 139.7967 },
          radiusMeters: 999999,
          limit: 50,
        });
        assert.ok(q1.includes('[out:json]'), 'Query must request [out:json]');
        const timeoutMatch = q1.match(/\\[timeout:(\\d+)\\]/);
        assert.ok(timeoutMatch && Number(timeoutMatch[1]) <= 25, 'Query must have bounded [timeout:<=25]');
        assert.ok(!q1.includes('999999'), 'radiusMeters must be clamped to <= 10000');

        // Injection attempt test
        const hostile = 'ramen"]; node(0,0,90,90); out; //';
        const q2 = buildOverpassQuery({
          category: 'food',
          cuisineOrKeyword: hostile,
          bounds: { south: 35.70, west: 139.78, north: 35.72, east: 139.81 },
        });
        assert.ok(!q2.includes('node(0,0,90,90)'), 'Hostile Overpass QL injection must be stripped or escaped');
        assert.ok(!q2.includes('"];'), 'Double-quote breakout must be prevented');
        console.log('OK');
        `
      );
    },
    'Sanitize cuisineOrKeyword (strip/escape quotes, semicolons, brackets) and clamp radiusMeters <= 10000 in buildOverpassQuery.'
  );

  await suite.check(
    'P2-VALHALLA-POLYLINE6',
    'Valhalla polyline6 decoder outputs GeoJSON LineString in strict [lng, lat] order + OSRM fallback configured',
    () => {
      assert(fileExists('src/lib/geo/valhalla.ts'), 'Missing src/lib/geo/valhalla.ts');
      const src = readText('src/lib/geo/valhalla.ts');
      assert(/osrm/i.test(src), 'valhalla.ts must include OSRM fallback routing');
      assert(/X-Client-Id|User-Agent/i.test(src), 'valhalla.ts must send X-Client-Id / User-Agent header');

      const modUrl = pathToFileURL(path.join(ROOT_DIR, 'src/lib/geo/valhalla.ts')).href;
      runTsTest(
        'p2-valhalla-polyline6',
        `
        import assert from 'node:assert/strict';
        import { decodePolyline6ToGeoJson } from ${JSON.stringify(modUrl)};

        // Known precision-6 encoded polyline for two Tokyo points:
        // (lat=35.714800, lng=139.796700) -> (lat=35.710063, lng=139.810700)
        function encode6(pts) {
          let out = '', prevLat = 0, prevLng = 0;
          const encVal = (v) => {
            v = v < 0 ? ~(v << 1) : (v << 1);
            let s = '';
            while (v >= 0x20) { s += String.fromCharCode((0x20 | (v & 0x1f)) + 63); v >>= 5; }
            return s + String.fromCharCode(v + 63);
          };
          for (const [lat, lng] of pts) {
            const ilat = Math.round(lat * 1e6), ilng = Math.round(lng * 1e6);
            out += encVal(ilat - prevLat) + encVal(ilng - prevLng);
            prevLat = ilat; prevLng = ilng;
          }
          return out;
        }

        const encoded = encode6([[35.7148, 139.7967], [35.710063, 139.8107]]);
        const geojson = decodePolyline6ToGeoJson(encoded);

        assert.equal(geojson.type, 'LineString', 'Must return GeoJSON LineString');
        assert.equal(geojson.coordinates.length, 2, 'Must decode 2 coordinates');

        const [lng0, lat0] = geojson.coordinates[0];
        assert.ok(
          Math.abs(lng0 - 139.7967) < 0.0001 && Math.abs(lat0 - 35.7148) < 0.0001,
          \`Expected [lng=139.7967, lat=35.7148] (GeoJSON order), got [\${lng0}, \${lat0}]\`
        );
        const [lng1, lat1] = geojson.coordinates[1];
        assert.ok(
          Math.abs(lng1 - 139.8107) < 0.0001 && Math.abs(lat1 - 35.710063) < 0.0001,
          \`Expected [lng=139.8107, lat=35.710063], got [\${lng1}, \${lat1}]\`
        );
        console.log('OK');
        `
      );
    },
    'Valhalla uses precision 1e6 (6 decimal places) and GeoJSON LineString uses [lng, lat] order — NOT [lat, lng]!'
  );

  await suite.check(
    'P2-PHOTON-CACHE',
    'Photon geocoder (with Nominatim fallback) and server cache module exist',
    () => {
      assert(fileExists('src/lib/geo/photon.ts'), 'Missing src/lib/geo/photon.ts');
      const photonSrc = readText('src/lib/geo/photon.ts');
      assert(/photon/i.test(photonSrc), 'photon.ts must call Photon');
      assert(/nominatim/i.test(photonSrc), 'photon.ts must include Nominatim fallback');
      assert(/User-Agent/i.test(photonSrc), 'photon.ts must set User-Agent header');

      assert(fileExists('src/lib/geo/cache.ts'), 'Missing src/lib/geo/cache.ts');
      assert(fileExists('src/app/api/places/enrich/route.ts'), 'Missing src/app/api/places/enrich/route.ts');
    },
    'Implement src/lib/geo/photon.ts (with Nominatim fallback), src/lib/geo/cache.ts, and src/app/api/places/enrich/route.ts.'
  );

  if (live) {
    await suite.check(
      'P2-LIVE-OPEN-APIS',
      '[LIVE] Photon + Valhalla real open-source calls return valid Tokyo place & walking route',
      () => {
        const photonUrl = pathToFileURL(path.join(ROOT_DIR, 'src/lib/geo/photon.ts')).href;
        const valhallaUrl = pathToFileURL(path.join(ROOT_DIR, 'src/lib/geo/valhalla.ts')).href;
        runTsTest(
          'p2-live-open-apis',
          `
          import assert from 'node:assert/strict';
          import { searchPlaces } from ${JSON.stringify(photonUrl)};
          import { computeRoute } from ${JSON.stringify(valhallaUrl)};

          const places = await searchPlaces({ query: 'Senso-ji Tokyo', limit: 3 });
          assert.ok(Array.isArray(places) && places.length > 0, 'Live Photon search returned no results');
          assert.ok(places[0].location?.lat > 35 && places[0].location?.lng > 139, 'Expected Tokyo coordinates');

          const route = await computeRoute({
            waypoints: [
              { placeId: 'osm:node/start', lat: 35.7148, lng: 139.7967 },
              { placeId: 'osm:node/end', lat: 35.7101, lng: 139.8107 },
            ],
            travelMode: 'pedestrian',
          });
          assert.equal(route.geometry?.type, 'LineString', 'Route must contain GeoJSON LineString');
          assert.ok(route.geometry.coordinates.length >= 2, 'Route must contain polyline vertices');
          assert.ok(route.totalDistanceMeters > 500 && route.totalDistanceMeters < 5000, 'Expected sensible Asakusa->Skytree walking distance');
          console.log('OK');
          `
        );
      },
      'Verify live Photon/Nominatim and Valhalla/OSRM HTTP adapters handle real responses cleanly.'
    );
  } else {
    suite.skip('P2-LIVE-OPEN-APIS', 'Live public Photon/Valhalla smoke check (pass --live to enable)');
  }

  return suite.summary();
}
