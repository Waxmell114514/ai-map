'use client';

import { useEffect, useRef, type FormEvent, type KeyboardEvent } from 'react';
import { ArrowUp, Square } from 'lucide-react';

export interface QuickChip {
  id: string;
  label: string;
  prompt: string;
}

export function QuickChips({ chips, onPick, disabled }: { chips: QuickChip[]; onPick: (c: QuickChip) => void; disabled?: boolean }) {
  return (
    <div className="no-scrollbar flex gap-2 overflow-x-auto px-3 pb-2" role="toolbar" aria-label="快捷操作">
      {chips.map((c) => (
        <button key={c.id} type="button" className="chip disabled:opacity-50" disabled={disabled} onClick={() => onPick(c)}>
          {c.label}
        </button>
      ))}
    </div>
  );
}

/** Fixed chat composer: auto-growing textarea + send / stop button. */
export function ChatComposer({
  value,
  onChange,
  onSubmit,
  onStop,
  busy,
  placeholder = '问问 AI：附近有什么评价高的拉面？',
  onFocus,
}: {
  value: string;
  onChange: (v: string) => void;
  onSubmit: (text: string) => void;
  onStop?: () => void;
  busy?: boolean;
  placeholder?: string;
  onFocus?: () => void;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);

  // Shrink back to one line after the draft is sent / cleared.
  useEffect(() => {
    if (!value && ref.current) ref.current.style.height = '';
  }, [value]);

  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    const text = value.trim();
    if (!text || busy) return;
    onSubmit(text);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      submit();
    }
  };

  return (
    <form onSubmit={submit} className="flex items-end gap-2 border-t border-slate-100 px-3 pb-2 pt-2">
      <label htmlFor="chat-input" className="sr-only">
        给 AI 发消息
      </label>
      <textarea
        id="chat-input"
        ref={ref}
        rows={1}
        value={value}
        onChange={(e) => {
          onChange(e.target.value);
          const el = e.target;
          el.style.height = 'auto';
          el.style.height = `${Math.min(el.scrollHeight, 120)}px`;
        }}
        onKeyDown={onKeyDown}
        onFocus={onFocus}
        placeholder={placeholder}
        enterKeyHint="send"
        className="max-h-[120px] min-h-[40px] min-w-0 flex-1 resize-none rounded-2xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-[15px] leading-6 outline-none focus:border-blue-400 focus:bg-white"
        data-testid="chat-input"
      />
      {busy && onStop ? (
        <button
          type="button"
          onClick={onStop}
          className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-slate-800 text-white"
          aria-label="停止生成"
        >
          <Square size={14} fill="currentColor" />
        </button>
      ) : (
        <button
          type="submit"
          disabled={!value.trim() || busy}
          className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-blue-600 text-white disabled:bg-slate-300"
          aria-label="发送"
        >
          <ArrowUp size={18} />
        </button>
      )}
    </form>
  );
}
