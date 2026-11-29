'use client';

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { SHEET_DETENT_RATIO, useMapStore, type SheetDetent } from '@/store/useMapStore';

const DETENTS: SheetDetent[] = ['collapsed', 'half', 'expanded'];

function viewportHeight(): number {
  if (typeof window === 'undefined') return 800;
  return window.visualViewport?.height ?? window.innerHeight;
}

/**
 * 3-detent draggable mobile bottom sheet (collapsed ≈16%, half ≈48%, expanded ≈88%).
 * Reports its live pixel height to the store so camera framing can pad around it.
 */
export function BottomSheet({
  header,
  children,
  footer,
}: {
  header?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
}) {
  const detent = useMapStore((s) => s.sheetDetent);
  const setDetent = useMapStore((s) => s.setSheetDetent);
  const setSheetHeightPx = useMapStore((s) => s.setSheetHeightPx);
  const sheetRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ startY: number; startH: number; lastY: number; lastT: number; v: number } | null>(null);
  const [dragHeight, setDragHeight] = useState<number | null>(null);

  // Report actual rendered height (covers detent changes, drags and keyboard resizes).
  useEffect(() => {
    const el = sheetRef.current;
    if (!el) return;
    const report = () => setSheetHeightPx(Math.round(el.getBoundingClientRect().height));
    report();
    const ro = new ResizeObserver(report);
    ro.observe(el);
    return () => ro.disconnect();
  }, [setSheetHeightPx]);

  const onPointerDown = useCallback((e: React.PointerEvent) => {
    const el = sheetRef.current;
    if (!el) return;
    (e.target as Element).setPointerCapture?.(e.pointerId);
    const h = el.getBoundingClientRect().height;
    drag.current = { startY: e.clientY, startH: h, lastY: e.clientY, lastT: performance.now(), v: 0 };
  }, []);

  const onPointerMove = useCallback((e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const now = performance.now();
    d.v = (e.clientY - d.lastY) / Math.max(1, now - d.lastT);
    d.lastY = e.clientY;
    d.lastT = now;
    const vh = viewportHeight();
    const h = Math.min(vh * 0.94, Math.max(vh * 0.12, d.startH - (e.clientY - d.startY)));
    setDragHeight(h);
  }, []);

  const onPointerUp = useCallback(() => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    const vh = viewportHeight();
    const moved = Math.abs(d.lastY - d.startY);
    if (moved < 6) {
      // Tap on the handle cycles collapsed → half → expanded → collapsed.
      const idx = DETENTS.indexOf(useMapStore.getState().sheetDetent);
      setDetent(DETENTS[(idx + 1) % DETENTS.length]);
      setDragHeight(null);
      return;
    }
    const current = (dragHeight ?? d.startH) / vh;
    let target: SheetDetent;
    if (Math.abs(d.v) > 0.6) {
      const idx = DETENTS.indexOf(useMapStore.getState().sheetDetent);
      target = d.v < 0 ? DETENTS[Math.min(2, idx + 1)] : DETENTS[Math.max(0, idx - 1)];
    } else {
      target = DETENTS.reduce((best, k) =>
        Math.abs(SHEET_DETENT_RATIO[k] - current) < Math.abs(SHEET_DETENT_RATIO[best] - current) ? k : best
      );
    }
    setDetent(target);
    setDragHeight(null);
  }, [dragHeight, setDetent]);

  const height = dragHeight !== null ? `${dragHeight}px` : `${SHEET_DETENT_RATIO[detent] * 100}dvh`;

  return (
    <section
      ref={sheetRef}
      className="sheet absolute inset-x-0 bottom-0 z-40 flex flex-col"
      style={{
        height,
        minHeight: 'calc(124px + env(safe-area-inset-bottom))',
        transition: dragHeight !== null ? 'none' : 'height 260ms cubic-bezier(.2,.8,.2,1)',
      }}
      aria-label="AI 对话面板"
      data-detent={detent}
    >
      <div
        className="flex shrink-0 cursor-grab touch-none justify-center pb-1 pt-2 active:cursor-grabbing"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        role="slider"
        aria-label="拖动调整面板高度"
        aria-valuemin={0}
        aria-valuemax={2}
        aria-valuenow={DETENTS.indexOf(detent)}
        aria-valuetext={detent}
        tabIndex={0}
        onKeyDown={(e) => {
          const idx = DETENTS.indexOf(detent);
          if (e.key === 'ArrowUp') setDetent(DETENTS[Math.min(2, idx + 1)]);
          if (e.key === 'ArrowDown') setDetent(DETENTS[Math.max(0, idx - 1)]);
        }}
      >
        <span className="h-1.5 w-11 rounded-full bg-slate-300" />
      </div>
      {header ? <div className="shrink-0">{header}</div> : null}
      <div className={`min-h-0 flex-1 overflow-hidden ${detent === 'collapsed' && dragHeight === null ? 'invisible' : ''}`}>{children}</div>
      {footer ? <div className="safe-bottom shrink-0">{footer}</div> : null}
    </section>
  );
}
