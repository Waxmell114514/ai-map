import type { UIMessage } from 'ai';
import type { HydratedCanvasOp } from '@/types/canvas';
import type { TravelMode } from '@/types/spatial';

/** Client-side view of tool UI parts streamed by /api/chat (AI SDK v5 `tool-<name>` parts). */
export interface ToolPartView {
  toolName: string;
  toolCallId: string;
  state: 'input-streaming' | 'input-available' | 'output-available' | 'output-error';
  input?: Record<string, unknown>;
  output?: Record<string, unknown>;
  errorText?: string;
}

export interface CanvasLayerSummary {
  layerId: string;
  name: string;
  color: string;
  visible: boolean;
  pinCount: number;
  deleted?: boolean;
  route?: { travelMode: TravelMode; totalDistanceMeters: number; totalDurationSeconds: number } | null;
}

export interface CanvasToolOutput {
  ok: boolean;
  hydratedOps?: HydratedCanvasOp[];
  layers: CanvasLayerSummary[];
  errors: string[];
}

export function asToolPart(part: UIMessage['parts'][number]): ToolPartView | null {
  const p = part as { type: string; toolCallId?: string; state?: string; toolName?: string };
  if (typeof p.type !== 'string') return null;
  if (p.type.startsWith('tool-') && p.toolCallId) {
    return { ...(part as object), toolName: p.type.slice(5) } as ToolPartView;
  }
  if (p.type === 'dynamic-tool' && p.toolCallId && p.toolName) {
    return part as unknown as ToolPartView;
  }
  return null;
}

/** Remove heavy hydrated GeoJSON from tool outputs (for request history / persistence). */
export function stripHeavyOutputs(messages: UIMessage[]): UIMessage[] {
  return messages.map((m) => {
    if (m.role !== 'assistant') return m;
    let changed = false;
    const parts = m.parts.map((part) => {
      const tp = asToolPart(part);
      if (tp?.toolName === 'update_map_canvas' && tp.state === 'output-available' && tp.output && 'hydratedOps' in tp.output) {
        changed = true;
        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        const { hydratedOps, ...rest } = tp.output;
        const appliedOps = Array.isArray(hydratedOps) ? hydratedOps.length : 0;
        return { ...(part as object), output: { ...rest, appliedOps } } as typeof part;
      }
      return part;
    });
    return changed ? { ...m, parts } : m;
  });
}
