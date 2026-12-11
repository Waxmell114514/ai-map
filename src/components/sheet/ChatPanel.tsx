'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useChat } from '@ai-sdk/react';
import { DefaultChatTransport, type UIMessage } from 'ai';
import { KeyRound, Trash2 } from 'lucide-react';
import { useMapStore } from '@/store/useMapStore';
import { buildLlmHeaders, useSettingsStore } from '@/store/useSettingsStore';
import { buildSpatialContext, computeIsRemote } from '@/lib/spatial/context';
import { asToolPart, stripHeavyOutputs, type CanvasToolOutput } from '@/lib/ai/ui-parts';
import { clearMessages, loadMessages, saveMessages } from '@/lib/db/repository';
import { SCHEMA_VERSION, type ChatMessageRecord } from '@/types/canvas';
import { nowIso } from '@/lib/id';
import { useRuntimeConfig } from '@/lib/useRuntimeConfig';
import { BottomSheet } from './BottomSheet';
import { ChatComposer, QuickChips, type QuickChip } from './ChatComposer';
import { ChatThread } from './ChatThread';

const HISTORY_SENT = 30;

function parseError(err: Error | undefined): string | null {
  if (!err) return null;
  try {
    const j = JSON.parse(err.message) as { message?: string };
    if (j.message) return j.message;
  } catch {
    /* plain text */
  }
  return err.message || '请求失败，请重试。';
}

function toRecords(tripId: string, messages: UIMessage[]): ChatMessageRecord[] {
  const base = Date.now();
  return stripHeavyOutputs(messages).map((m, i) => ({
    id: m.id,
    tripId,
    role: m.role,
    parts: m.parts as unknown[],
    createdAt: new Date(base - (messages.length - i)).toISOString(),
    updatedAt: nowIso(),
    schemaVersion: SCHEMA_VERSION,
  }));
}

export function ChatPanel() {
  const activeTripId = useMapStore((s) => s.activeTripId);
  const hydrated = useMapStore((s) => s.hydrated);
  const setSheetDetent = useMapStore((s) => s.setSheetDetent);
  const setSettingsOpen = useMapStore((s) => s.setSettingsOpen);
  const userLocation = useMapStore((s) => s.userLocation);
  const viewport = useMapStore((s) => s.viewport);
  const layers = useMapStore((s) => s.layers);
  const hasByokKey = useSettingsStore((s) => Boolean(s.llmApiKey.trim()) || s.llmProvider === 'openai-compatible');
  const runtime = useRuntimeConfig();
  const [draft, setDraft] = useState('');
  const applied = useRef(new Set<string>());
  const tripRef = useRef<string | null>(null);

  const transport = useMemo(
    () =>
      new DefaultChatTransport<UIMessage>({
        api: '/api/chat',
        prepareSendMessagesRequest: ({ id, messages }) => {
          const st = useMapStore.getState();
          const spatialContext = buildSpatialContext({ userLocation: st.userLocation, viewport: st.viewport, layers: st.layers });
          return {
            headers: buildLlmHeaders(useSettingsStore.getState()),
            body: {
              id,
              messages: stripHeavyOutputs(messages.slice(-HISTORY_SENT)),
              spatialContext,
              canvasLayers: st.layers.map((l) => ({ id: l.id, name: l.name, color: l.color, visible: l.visible, pins: l.pins })),
            },
          };
        },
      }),
    []
  );

  const { messages, sendMessage, status, stop, setMessages, error, clearError } = useChat({
    transport,
    onFinish: ({ messages: finished }) => {
      const tripId = tripRef.current;
      if (tripId) void saveMessages(tripId, toRecords(tripId, finished));
    },
  });
  const busy = status === 'submitted' || status === 'streaming';

  // Load the active trip's conversation (already-applied canvas ops are never re-applied).
  useEffect(() => {
    if (!hydrated || !activeTripId || tripRef.current === activeTripId) return;
    tripRef.current = activeTripId;
    stop();
    void loadMessages(activeTripId).then((rows) => {
      if (tripRef.current !== activeTripId) return;
      const restored = rows.map((r) => ({ id: r.id, role: r.role, parts: r.parts }) as UIMessage);
      for (const m of restored) for (const p of m.parts) {
        const tp = asToolPart(p);
        if (tp) applied.current.add(tp.toolCallId);
      }
      setMessages(restored);
    });
  }, [hydrated, activeTripId, setMessages, stop]);

  // Live hydrated canvas ops → Zustand store (+ IndexedDB via persistence hook) as the AI streams.
  useEffect(() => {
    for (const m of messages) {
      if (m.role !== 'assistant') continue;
      for (const p of m.parts) {
        const tp = asToolPart(p);
        if (!tp || tp.toolName !== 'update_map_canvas' || tp.state !== 'output-available') continue;
        if (applied.current.has(tp.toolCallId)) continue;
        applied.current.add(tp.toolCallId);
        const out = tp.output as unknown as CanvasToolOutput | undefined;
        if (out?.hydratedOps?.length) useMapStore.getState().applyOps(out.hydratedOps);
      }
    }
  }, [messages]);

  const send = useCallback(
    (text: string) => {
      if (busy) return;
      clearError();
      setDraft('');
      if (useMapStore.getState().sheetDetent === 'collapsed') setSheetDetent('half');
      void sendMessage({ text });
    },
    [busy, clearError, sendMessage, setSheetDetent]
  );

  const remote = computeIsRemote(userLocation, viewport);
  const chips = useMemo<QuickChip[]>(() => {
    const out: QuickChip[] = [];
    out.push({
      id: 'area',
      label: '🔍 搜这片区域',
      prompt: '这片区域有哪些值得去的景点、博物馆和适合休息的咖啡馆？',
    });
    out.push({
      id: 'food',
      label: '🍜 附近美食',
      prompt: userLocation && !remote ? '我现在饿了，附近步行 10 分钟内有什么拉面或居酒屋？' : '这片区域有什么好吃的？',
    });
    const itinerary = [...layers].reverse().find((l) => l.pins.length >= 2);
    out.push({
      id: 'plan',
      label: '🧭 规划',
      prompt: itinerary
        ? `把「${itinerary.name}」里的地点按合理顺序串成步行路线`
        : '帮我在这附近规划一条半日步行路线，顺路吃个午饭，单独放一个图层',
    });
    out.push({ id: 'coffee', label: '☕ 咖啡', prompt: '附近有什么现在营业的咖啡馆？' });
    return out;
  }, [layers, remote, userLocation]);

  const noKey = runtime !== null && !runtime.hasServerLlmKey && !hasByokKey;
  const errText = parseError(error);

  const empty = (
    <div className="space-y-3 text-sm text-slate-600">
      <p className="text-base font-semibold text-slate-800">👋 想去哪儿？</p>
      <p>我会直接在地图上标出真实的 OpenStreetMap 地点和路线。试试：</p>
      <ul className="space-y-1.5">
        {['附近步行 10 分钟内有什么拉面？', '这片区域有哪些博物馆和咖啡馆？', '从浅草寺出发，顺路吃早午餐再去晴空塔，单独放一个图层'].map((q) => (
          <li key={q}>
            <button type="button" className="text-left text-blue-600" onClick={() => send(q)}>
              “{q}”
            </button>
          </li>
        ))}
      </ul>
      {noKey && (
        <button
          type="button"
          onClick={() => setSettingsOpen(true)}
          className="flex w-full items-center gap-2 rounded-xl bg-amber-50 px-3 py-2 text-left text-amber-800"
        >
          <KeyRound size={16} className="shrink-0" /> 服务器未配置 LLM Key —— 点此在设置中填入你自己的 Key（仅保存在本机浏览器）。
        </button>
      )}
    </div>
  );

  return (
    <BottomSheet
      header={<QuickChips chips={chips} onPick={(c) => send(c.prompt)} disabled={busy} />}
      footer={
        <>
          {errText && (
            <div className="mx-3 mb-1 flex items-start gap-2 rounded-xl bg-red-50 px-3 py-2 text-xs text-red-700" role="alert">
              <span className="min-w-0 flex-1">{errText}</span>
              <button type="button" className="shrink-0 font-medium underline" onClick={() => setSettingsOpen(true)}>
                设置
              </button>
            </div>
          )}
          <ChatComposer
            value={draft}
            onChange={setDraft}
            onSubmit={send}
            onStop={stop}
            busy={busy}
            onFocus={() => useMapStore.getState().sheetDetent === 'collapsed' && setSheetDetent('half')}
          />
        </>
      }
    >
      <div className="relative h-full">
        {messages.length > 0 && !busy && (
          <button
            type="button"
            className="absolute right-3 top-1 z-10 rounded-full bg-white/90 p-1.5 text-slate-400 shadow-sm hover:text-slate-600"
            aria-label="清空对话"
            title="清空对话（图层会保留）"
            onClick={() => {
              setMessages([]);
              if (activeTripId) void clearMessages(activeTripId);
            }}
          >
            <Trash2 size={14} />
          </button>
        )}
        <ChatThread messages={messages} busy={busy} empty={empty} />
      </div>
    </BottomSheet>
  );
}
