import { NextResponse, type NextRequest } from 'next/server';
import { convertToModelMessages, stepCountIs, streamText, type UIMessage } from 'ai';
import type { MapPin, MapRoute } from '@/types/canvas';
import { createLanguageModel, resolveLlmConfig } from '@/lib/ai/provider';
import { buildSystemPrompt } from '@/lib/ai/system-prompt';
import { createAgentTools } from '@/lib/ai/tools';
import { chatRequestSchema, defaultSpatialContext, existingLayersFrom } from '@/lib/ai/request-schema';
import { checkRateLimit, clientIp } from '@/lib/security/rate-limit';
import { sanitizeEndpointOverride } from '@/lib/geo/endpoints';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const MAX_HISTORY = 30;

function jsonError(status: number, error: string, message: string, extraHeaders?: Record<string, string>) {
  return NextResponse.json({ error, message }, { status, headers: extraHeaders });
}

/** Turn plain `{ role, content }` messages (curl / tests) into AI SDK UIMessages. */
function toUiMessages(messages: Array<{ id?: string; role: string; parts?: unknown[]; content?: string }>): UIMessage[] {
  return messages.map((m, i) => ({
    id: m.id ?? `msg-${i}`,
    role: m.role as UIMessage['role'],
    parts: (Array.isArray(m.parts) && m.parts.length ? m.parts : [{ type: 'text', text: m.content ?? '' }]) as UIMessage['parts'],
  }));
}

/**
 * POST /api/chat — streaming AI copilot with open geospatial tools.
 * Body: { messages, spatialContext, canvasLayers? }
 * Headers (optional BYOK): x-llm-api-key, x-llm-provider, x-llm-model, x-llm-base-url
 */
export async function POST(req: NextRequest) {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return jsonError(400, 'invalid_json', 'Request body must be valid JSON.');
  }
  const parsed = chatRequestSchema.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return jsonError(400, 'invalid_request', `Invalid request body: ${issue?.path.join('.') || 'body'} — ${issue?.message ?? 'invalid'}`);
  }
  const body = parsed.data;

  // Resolve LLM provider + key (BYOK header first, then .env). Never logged.
  const llm = resolveLlmConfig(req.headers);
  if (!llm.ok) return jsonError(llm.status, llm.error, llm.message);

  // Public demo protection: tighter limit when the server's own key pays for the request.
  const perMin = llm.config.source === 'env' ? Number(process.env.CHAT_RATE_LIMIT_PER_MIN ?? 20) : 60;
  const rl = checkRateLimit(`chat:${clientIp(req)}`, { limit: perMin, windowMs: 60_000 });
  if (!rl.ok) {
    return jsonError(429, 'rate_limited', '请求太频繁了，请稍后再试（或在设置中使用自己的 API Key）。', {
      'Retry-After': String(Math.ceil(rl.retryAfterMs / 1000)),
    });
  }

  const spatialContext = body.spatialContext ?? defaultSpatialContext();
  const existingLayers = existingLayersFrom(body, spatialContext);
  const verifiedPlaces = new Map<string, MapPin>();
  const verifiedRoutes = new Map<string, MapRoute>();

  const tools = createAgentTools({
    spatialContext,
    existingLayers,
    verifiedPlaces,
    verifiedRoutes,
    endpoints: {
      overpassUrl: sanitizeEndpointOverride(req.headers.get('x-overpass-url')),
      photonUrl: sanitizeEndpointOverride(req.headers.get('x-photon-url')),
      valhallaUrl: sanitizeEndpointOverride(req.headers.get('x-valhalla-url')),
    },
    signal: req.signal,
  });

  let modelMessages;
  try {
    const uiMessages = toUiMessages(body.messages.slice(-MAX_HISTORY));
    modelMessages = convertToModelMessages(uiMessages, { tools, ignoreIncompleteToolCalls: true });
  } catch (err) {
    return jsonError(400, 'invalid_messages', `Could not read message history: ${err instanceof Error ? err.message : 'invalid'}`);
  }

  try {
    const model = createLanguageModel(llm.config);
    const result = streamText({
      model,
      system: buildSystemPrompt(spatialContext),
      messages: modelMessages,
      tools,
      stopWhen: stepCountIs(8),
      abortSignal: req.signal,
      maxRetries: 1,
    });

    return result.toUIMessageStreamResponse({
      headers: { 'Cache-Control': 'no-store', 'X-LLM-Provider': llm.config.provider },
      onError: (error) => {
        const msg = error instanceof Error ? error.message : String(error);
        if (/api key|unauthori[sz]ed|401|permission|invalid x-api-key|authentication/i.test(msg)) {
          return 'LLM 鉴权失败：请检查 API Key 是否正确（设置 → AI 模型）。';
        }
        if (/rate|quota|429|overloaded/i.test(msg)) return 'LLM 服务繁忙或额度不足，请稍后再试。';
        if (/model/i.test(msg) && /not found|does not exist|unknown/i.test(msg)) return `模型不可用：${llm.config.model}`;
        return `AI 服务出错：${msg.slice(0, 200)}`;
      },
    });
  } catch (err) {
    return jsonError(503, 'llm_unavailable', `Could not start the AI model: ${err instanceof Error ? err.message : 'unknown error'}`);
  }
}
