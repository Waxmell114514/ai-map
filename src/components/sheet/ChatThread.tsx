'use client';

import { useEffect, useRef } from 'react';
import type { UIMessage } from 'ai';
import { AlertTriangle, Loader2, MapPin, Route as RouteIcon, Search, Trash2, Check } from 'lucide-react';
import { useMapStore } from '@/store/useMapStore';
import { asToolPart, type CanvasToolOutput, type ToolPartView } from '@/lib/ai/ui-parts';
import { formatDistance, formatDuration } from '@/lib/spatial/geo-math';
import { categoryLabel } from '@/lib/geo/category-labels';
import { Markdown } from './Markdown';

const MODE_LABEL: Record<string, string> = { pedestrian: '步行', bicycle: '骑行', auto: '驾车' };

const SEARCH_CATEGORY: Record<string, string> = {
  food: '美食',
  cafe: '咖啡馆',
  bar: '酒吧',
  attraction: '景点',
  museum: '博物馆',
  park: '公园',
  shopping: '购物',
  convenience: '便利店',
  transit_station: '车站',
  hotel: '住宿',
  custom: '地点',
};

/** Clickable inline operation badge: tapping re-focuses the map on that layer. */
function CanvasBadges({ output }: { output: CanvasToolOutput }) {
  const requestFocus = useMapStore((s) => s.requestFocus);
  const setLayerVisible = useMapStore((s) => s.setLayerVisible);
  const layers = useMapStore((s) => s.layers);
  return (
    <div className="flex flex-col items-start gap-1.5">
      {output.layers.map((l) => {
        const exists = layers.some((x) => x.id === l.layerId);
        if (l.deleted) {
          return (
            <span key={l.layerId} className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1 text-xs text-slate-500">
              <Trash2 size={12} /> 已删除图层 [{l.name}]
            </span>
          );
        }
        const route = l.route
          ? ` · ${MODE_LABEL[l.route.travelMode] ?? ''} ${formatDuration(l.route.totalDurationSeconds)}`
          : '';
        return (
          <button
            key={l.layerId}
            type="button"
            disabled={!exists}
            onClick={() => {
              setLayerVisible(l.layerId, true);
              requestFocus({ type: 'layer', layerId: l.layerId });
            }}
            className="inline-flex max-w-full items-center gap-1.5 rounded-full border px-3 py-1 text-left text-xs font-medium shadow-sm active:scale-[0.98] disabled:opacity-60"
            style={{ borderColor: `${l.color}55`, background: `${l.color}12`, color: '#0f172a' }}
            data-testid="canvas-badge"
          >
            <MapPin size={12} style={{ color: l.color }} className="shrink-0" />
            <span className="truncate">
              已更新图层 [{l.name}] · {l.pinCount} 站{route}
            </span>
          </button>
        );
      })}
      {output.errors.length > 0 && (
        <span className="inline-flex items-start gap-1.5 rounded-lg bg-amber-50 px-2.5 py-1 text-[11px] text-amber-800" title={output.errors.join('\n')}>
          <AlertTriangle size={12} className="mt-0.5 shrink-0" /> 已拦截 {output.errors.length} 项未经验证的操作（不会出现在地图上）
        </span>
      )}
    </div>
  );
}

function ToolStatus({ part }: { part: ToolPartView }) {
  const input = part.input ?? {};
  const output = part.output ?? {};
  const running = part.state === 'input-streaming' || part.state === 'input-available';
  const failed = part.state === 'output-error' || typeof output.error === 'string';

  if (part.toolName === 'update_map_canvas') {
    if (part.state === 'output-available' && Array.isArray(output.layers)) return <CanvasBadges output={output as unknown as CanvasToolOutput} />;
    if (failed) return <Status icon="error" text={`地图更新失败：${part.errorText ?? ''}`} />;
    return <Status icon="spin" text="正在更新地图…" />;
  }

  let label = '';
  let done = '';
  if (part.toolName === 'search_nearby_pois') {
    const kw = typeof input.cuisineOrKeyword === 'string' && input.cuisineOrKeyword ? input.cuisineOrKeyword.split('|')[0] : '';
    const cat = SEARCH_CATEGORY[String(input.category ?? '')] ?? '地点';
    const where = input.anchor === 'viewport' ? '当前视野内' : input.anchor === 'coordinates' ? '目标区域' : '附近';
    label = `在${where}搜索${kw ? `「${kw}」` : cat}`;
    if (typeof output.count === 'number') done = `${label} · 找到 ${output.count} 个 OSM 地点`;
  } else if (part.toolName === 'search_places') {
    label = `查找「${String(input.query ?? '')}」`;
    if (typeof output.count === 'number') {
      const first = (output.places as Array<{ name: string; category: string }> | undefined)?.[0];
      done = `${label} · ${output.count ? `${categoryLabel(first?.category ?? '').emoji} ${first?.name ?? ''}` : '没有结果'}`;
    }
  } else if (part.toolName === 'compute_route') {
    label = `计算${MODE_LABEL[String(input.travelMode ?? 'pedestrian')] ?? ''}路线`;
    if (typeof output.totalDistanceMeters === 'number') {
      done = `${label} · ${formatDistance(output.totalDistanceMeters)} · ${formatDuration(Number(output.totalDurationSeconds))}`;
    }
  } else {
    label = part.toolName;
  }

  if (failed) return <Status icon="error" text={`${label}失败${typeof output.error === 'string' ? `：${output.error.slice(0, 80)}` : ''}`} />;
  if (running || !done) return <Status icon="spin" text={`${label}…`} tool={part.toolName} />;
  return <Status icon="done" text={done} tool={part.toolName} />;
}

function Status({ icon, text, tool }: { icon: 'spin' | 'done' | 'error'; text: string; tool?: string }) {
  const Icon = tool === 'compute_route' ? RouteIcon : Search;
  return (
    <div className={`flex items-center gap-1.5 text-xs ${icon === 'error' ? 'text-amber-700' : 'text-slate-500'}`}>
      {icon === 'spin' ? (
        <Loader2 size={12} className="animate-spin" />
      ) : icon === 'error' ? (
        <AlertTriangle size={12} />
      ) : tool ? (
        <Icon size={12} />
      ) : (
        <Check size={12} />
      )}
      <span className="min-w-0 truncate">{text}</span>
    </div>
  );
}

export function ChatThread({
  messages,
  busy,
  empty,
}: {
  messages: UIMessage[];
  busy: boolean;
  empty?: React.ReactNode;
}) {
  const endRef = useRef<HTMLDivElement>(null);
  const last = messages[messages.length - 1];
  const lastLen = last ? JSON.stringify(last.parts).length : 0;

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end', behavior: 'smooth' });
  }, [messages.length, lastLen]);

  if (messages.length === 0) return <div className="h-full overflow-y-auto px-4 py-3">{empty}</div>;

  return (
    <div className="h-full overflow-y-auto overscroll-contain px-3 py-2" aria-live="polite" data-testid="chat-thread">
      <div className="flex flex-col gap-3">
        {messages.map((m) =>
          m.role === 'user' ? (
            <div key={m.id} className="ml-10 self-end rounded-2xl rounded-br-md bg-blue-600 px-3.5 py-2 text-[15px] leading-6 text-white">
              {m.parts.map((p, i) => (p.type === 'text' ? <span key={i}>{p.text}</span> : null))}
            </div>
          ) : (
            <div key={m.id} className="mr-4 flex flex-col gap-1.5 text-[15px] leading-6 text-slate-800">
              {m.parts.map((p, i) => {
                if (p.type === 'text') return p.text.trim() ? <Markdown key={i} text={p.text} /> : null;
                const tp = asToolPart(p);
                return tp ? <ToolStatus key={tp.toolCallId} part={tp} /> : null;
              })}
            </div>
          )
        )}
        {busy && last?.role === 'user' && (
          <div className="flex items-center gap-1.5 text-xs text-slate-500">
            <Loader2 size={12} className="animate-spin" /> 思考中…
          </div>
        )}
        <div ref={endRef} />
      </div>
    </div>
  );
}
