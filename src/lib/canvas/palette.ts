/** High-contrast layer colors that read well on Liberty / Bright / Positron / Dark styles. */
export const LAYER_COLORS = [
  '#F97316', // orange
  '#2563EB', // blue
  '#16A34A', // green
  '#DB2777', // pink
  '#7C3AED', // violet
  '#0891B2', // cyan
  '#DC2626', // red
  '#CA8A04', // amber
] as const;

export function pickLayerColor(usedColors: string[]): string {
  const used = new Set(usedColors.map((c) => c.toLowerCase()));
  const free = LAYER_COLORS.find((c) => !used.has(c.toLowerCase()));
  return free ?? LAYER_COLORS[usedColors.length % LAYER_COLORS.length];
}

const HEX_RE = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;

export function normalizeColor(color: string | undefined | null): string | undefined {
  if (!color) return undefined;
  const c = color.trim();
  return HEX_RE.test(c) ? c.toUpperCase() : undefined;
}
