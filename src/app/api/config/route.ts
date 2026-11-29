import { NextResponse } from 'next/server';
import { SUPPORTED_PROVIDERS, detectServerProvider } from '@/lib/ai/provider';
import { DEFAULT_MAP_STYLE_URL, MAP_STYLES } from '@/lib/map/styles';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * GET /api/config — runtime metadata for the client. Exposes ONLY non-secret facts
 * (whether a server key exists, which provider), never key values.
 */
export async function GET() {
  const serverProvider = detectServerProvider();
  return NextResponse.json(
    {
      defaultMapStyleUrl: DEFAULT_MAP_STYLE_URL,
      mapStyles: MAP_STYLES.map((s) => ({ id: s.id, label: s.label, url: s.url })),
      supportedProviders: SUPPORTED_PROVIDERS.map((p) => ({ id: p.id, label: p.label, defaultModel: p.defaultModel })),
      hasServerLlmKey: serverProvider !== null,
      serverProvider,
      /** Demo mode: the server pays for LLM calls (rate-limited); BYOK always available. */
      demoMode: serverProvider !== null && process.env.DEMO_MODE !== 'false',
      byokSupported: true,
      allowEndpointOverrides: process.env.ALLOW_CLIENT_ENDPOINT_OVERRIDES !== 'false',
    },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}
