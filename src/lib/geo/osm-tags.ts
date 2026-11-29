import type { LatLng } from '@/types/spatial';
import { buildOsmUrl } from './nav-links';
import type { VerifiedPlace } from './types';
import { uuid } from '@/lib/id';

export type OsmTags = Record<string, string | undefined>;

export function osmPlaceId(type: string, id: number | string): string | null {
  const t = type === 'N' || type === 'node' ? 'node' : type === 'W' || type === 'way' ? 'way' : type === 'R' || type === 'relation' ? 'relation' : null;
  if (!t) return null;
  const idStr = String(id);
  if (!/^\d+$/.test(idStr)) return null;
  return `osm:${t}/${idStr}`;
}

/** Map raw OSM tags onto the normalized MapPin category vocabulary. */
export function normalizeCategory(tags: OsmTags): string {
  const a = tags.amenity;
  const t = tags.tourism;
  const l = tags.leisure;
  const s = tags.shop;
  if (a === 'restaurant' || a === 'food_court') return 'restaurant';
  if (a === 'fast_food') return 'fast_food';
  if (a === 'cafe') return 'cafe';
  if (a === 'bar' || a === 'pub' || a === 'biergarten') return 'bar';
  if (a === 'ice_cream') return 'dessert';
  if (t === 'museum' || t === 'gallery') return 'museum';
  if (t === 'hotel' || t === 'hostel' || t === 'guest_house' || t === 'motel' || t === 'apartment') return 'hotel';
  if (t === 'attraction' || t === 'viewpoint' || t === 'theme_park' || t === 'zoo' || t === 'aquarium' || t === 'artwork')
    return 'attraction';
  if (tags.historic) return 'attraction';
  if (a === 'place_of_worship') return 'attraction';
  if (l === 'park' || l === 'garden' || l === 'nature_reserve') return 'park';
  if (s === 'convenience' || s === 'supermarket') return 'convenience';
  if (s) return 'shopping';
  if (tags.railway === 'station' || tags.public_transport === 'station' || tags.railway === 'halt' || tags.railway === 'subway_entrance')
    return 'transit_station';
  if (tags.place) return 'area';
  return a || t || l || 'place';
}

function langCode(locale?: string): string {
  return (locale || 'en').toLowerCase().split(/[-_]/)[0];
}

/** Pick a display name in the user's language, keeping the native name separately. */
export function pickNames(tags: OsmTags, locale?: string): { name: string | null; localName?: string } {
  const lang = langCode(locale);
  const native = tags.name;
  const candidates =
    lang === 'zh'
      ? [tags['name:zh-Hans'], tags['name:zh'], tags['name:zh-Hant']]
      : [tags[`name:${lang}`]];
  const first = (v: string | undefined) => v?.split(';')[0]?.trim() || undefined;
  const nativeName = first(native);
  const name = first(candidates.find(Boolean)) || first(tags['name:en']) || nativeName || first(tags.brand) || null;
  return { name, localName: nativeName && nativeName !== name ? nativeName : undefined };
}

export function formatAddress(tags: OsmTags): string | undefined {
  if (tags['addr:full']) return tags['addr:full'];
  const parts = [
    tags['addr:province'] || tags['addr:state'],
    tags['addr:city'],
    tags['addr:suburb'] || tags['addr:quarter'],
    tags['addr:neighbourhood'],
    tags['addr:street'],
    tags['addr:block_number'],
    tags['addr:housenumber'],
  ].filter(Boolean);
  return parts.length ? parts.join(' ') : undefined;
}

function safeUrl(u: string | undefined): string | undefined {
  if (!u) return undefined;
  const v = u.trim().split(';')[0];
  const withProto = /^https?:\/\//i.test(v) ? v : /^[\w.-]+\.[a-z]{2,}(\/.*)?$/i.test(v) ? `https://${v}` : null;
  if (!withProto) return undefined;
  try {
    return new URL(withProto).toString();
  } catch {
    return undefined;
  }
}

/** Tag richness used for ranking: well-tagged POIs are more likely real & useful. */
export function tagRichness(tags: OsmTags): number {
  const keys = ['opening_hours', 'website', 'contact:website', 'phone', 'contact:phone', 'cuisine', 'addr:street', 'addr:housenumber', 'image', 'wheelchair', 'name:en'];
  return keys.reduce((n, k) => n + (tags[k] ? 1 : 0), 0);
}

export function tagsToPlace(
  placeId: string,
  location: LatLng,
  tags: OsmTags,
  source: VerifiedPlace['source'],
  locale?: string
): VerifiedPlace | null {
  const { name, localName } = pickNames(tags, locale);
  if (!name) return null;
  return {
    id: uuid(),
    placeId,
    name,
    localName,
    location: { lat: Number(location.lat.toFixed(7)), lng: Number(location.lng.toFixed(7)) },
    category: normalizeCategory(tags),
    cuisine: tags.cuisine?.split(';')[0]?.trim() || undefined,
    formattedAddress: formatAddress(tags),
    openingHoursRaw: tags.opening_hours?.trim() || undefined,
    website: safeUrl(tags.website || tags['contact:website'] || tags.url),
    phone: (tags.phone || tags['contact:phone'])?.split(';')[0]?.trim() || undefined,
    wikipediaTag: tags.wikipedia || undefined,
    wikidataId: tags.wikidata && /^Q\d+$/.test(tags.wikidata) ? tags.wikidata : undefined,
    osmUrl: buildOsmUrl(placeId, location),
    hasWikipedia: Boolean(tags.wikipedia || tags.wikidata),
    source,
  };
}
