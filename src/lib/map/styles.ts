export type MapStyleId = 'liberty' | 'bright' | 'positron' | 'dark';

export const OPENFREEMAP_STYLE_BASE = 'https://tiles.openfreemap.org/styles';

export const MAP_STYLES: Array<{ id: MapStyleId; label: string; url: string }> = [
  { id: 'liberty', label: 'Liberty', url: `${OPENFREEMAP_STYLE_BASE}/liberty` },
  { id: 'bright', label: 'Bright', url: `${OPENFREEMAP_STYLE_BASE}/bright` },
  { id: 'positron', label: 'Positron', url: `${OPENFREEMAP_STYLE_BASE}/positron` },
  { id: 'dark', label: 'Dark', url: `${OPENFREEMAP_STYLE_BASE}/dark` },
];

/** Default style: NEXT_PUBLIC_MAP_STYLE_URL override, otherwise OpenFreeMap Liberty (zero key, no caps). */
export const DEFAULT_MAP_STYLE_URL =
  process.env.NEXT_PUBLIC_MAP_STYLE_URL?.trim() || `${OPENFREEMAP_STYLE_BASE}/liberty`;

export function resolveStyleUrl(styleId: MapStyleId, customUrl?: string | null): string {
  if (customUrl && /^https?:\/\//i.test(customUrl.trim())) return customUrl.trim();
  if (styleId === 'liberty') return DEFAULT_MAP_STYLE_URL;
  return MAP_STYLES.find((s) => s.id === styleId)?.url ?? DEFAULT_MAP_STYLE_URL;
}
