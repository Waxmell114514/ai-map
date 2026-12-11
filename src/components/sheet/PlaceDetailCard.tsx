'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { X, Globe, Phone, MapPin as MapPinIcon, Navigation, Star, ExternalLink, Sparkles, Route } from 'lucide-react';
import { useMapStore } from '@/store/useMapStore';
import { getOpeningInfo } from '@/lib/geo/opening-hours';
import {
  buildAppleMapsNavUrl,
  buildGeoUri,
  buildGoogleMapsMultiStopUrl,
  buildGoogleMapsNavUrl,
  buildGoogleMapsSearchUrl,
} from '@/lib/geo/nav-links';
import { formatDistance, haversineMeters } from '@/lib/spatial/geo-math';
import { categoryLabel, cuisineLabel } from '@/lib/geo/category-labels';

interface WikiSummary {
  title: string;
  summary: string;
  thumbnail: string | null;
  url: string | null;
}

function useWikipedia(wikipediaTag?: string, wikidataId?: string) {
  const [data, setData] = useState<WikiSummary | null>(null);
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    setData(null);
    if (!wikipediaTag && !wikidataId) return;
    const ctrl = new AbortController();
    const lang = typeof navigator !== 'undefined' ? navigator.language : 'en';
    const qs = wikipediaTag
      ? `wikipedia=${encodeURIComponent(wikipediaTag)}`
      : `wikidata=${encodeURIComponent(wikidataId!)}&lang=${encodeURIComponent(lang)}`;
    setLoading(true);
    fetch(`/api/places/enrich?${qs}`, { signal: ctrl.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => setData(j && typeof j.summary === 'string' ? j : null))
      .catch(() => undefined)
      .finally(() => setLoading(false));
    return () => ctrl.abort();
  }, [wikipediaTag, wikidataId]);
  return { data, loading };
}

function timeLabel(d: Date): string {
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/** Tapped-pin detail sheet with parsed open-now hours and external navigation / review handoff. */
export function PlaceDetailCard() {
  // Select primitives / stable references only (Zustand v5 selectors must not build new objects).
  const selectedPin = useMapStore((s) => s.selectedPin);
  const layers = useMapStore((s) => s.layers);
  const selection = useMemo(() => {
    if (!selectedPin) return null;
    const layer = layers.find((l) => l.id === selectedPin.layerId);
    const pin = layer?.pins.find((p) => p.placeId === selectedPin.placeId);
    return layer && pin ? { layer, pin } : null;
  }, [selectedPin, layers]);
  const selectPin = useMapStore((s) => s.selectPin);
  const userLocation = useMapStore((s) => s.userLocation);
  const setDetailHeightPx = useMapStore((s) => s.setDetailHeightPx);
  const requestFocus = useMapStore((s) => s.requestFocus);
  const cardRef = useRef<HTMLDivElement>(null);
  const pin = selection?.pin;
  const layer = selection?.layer;
  const { data: wiki, loading: wikiLoading } = useWikipedia(pin?.wikipediaTag, pin?.wikidataId);

  const hours = useMemo(() => getOpeningInfo(pin?.openingHoursRaw, new Date()), [pin?.openingHoursRaw]);

  // Measure the card, then frame the selected pin in the map area left above it.
  const focusKey = selection ? `${selection.layer.id}:${selection.pin.placeId}` : null;
  useEffect(() => {
    const el = cardRef.current;
    if (!el || !focusKey) {
      setDetailHeightPx(0);
      return;
    }
    setDetailHeightPx(Math.round(el.getBoundingClientRect().height));
    const [layerId, placeId] = [focusKey.slice(0, focusKey.indexOf(':')), focusKey.slice(focusKey.indexOf(':') + 1)];
    requestFocus({ type: 'pin', placeId, layerId });
    const ro = new ResizeObserver(() => setDetailHeightPx(Math.round(el.getBoundingClientRect().height)));
    ro.observe(el);
    return () => {
      ro.disconnect();
      setDetailHeightPx(0);
    };
  }, [focusKey, requestFocus, setDetailHeightPx]);

  if (!pin || !layer) return null;

  const mode = layer.route?.travelMode ?? 'pedestrian';
  const distance = userLocation ? haversineMeters(userLocation, pin.location) : null;
  const cat = categoryLabel(pin.category);
  const stops = layer.pins.map((p) => p.location);
  const navPin = { lat: pin.location.lat, lng: pin.location.lng, name: pin.name };

  return (
    <div
      ref={cardRef}
      className="safe-bottom absolute inset-x-0 bottom-0 z-50 max-h-[58dvh] overflow-y-auto rounded-t-2xl bg-white shadow-[0_-8px_30px_rgba(15,23,42,0.18)] ring-1 ring-black/5"
      role="dialog"
      aria-label={`${pin.name} 详情`}
      data-testid="place-detail"
    >
      <div className="sticky top-0 flex items-start gap-3 bg-white/95 px-4 pb-2 pt-3 backdrop-blur">
        <span
          className="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-full text-xs font-bold text-white"
          style={{ background: layer.color }}
        >
          {pin.order ?? layer.pins.indexOf(pin) + 1}
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-base font-semibold leading-tight">{pin.name}</h2>
          {pin.localName && <p className="truncate text-xs text-slate-500">{pin.localName}</p>}
        </div>
        <button type="button" onClick={() => selectPin(null)} className="rounded-full p-1.5 text-slate-500 hover:bg-slate-100" aria-label="关闭">
          <X size={18} />
        </button>
      </div>

      <div className="space-y-3 px-4 pb-4">
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <span className="rounded-full bg-slate-100 px-2 py-0.5">
            {cat.emoji} {cat.label}
          </span>
          {pin.cuisine && <span className="rounded-full bg-orange-50 px-2 py-0.5 text-orange-700">{cuisineLabel(pin.cuisine)}</span>}
          {hours.openNow === true && (
            <span className="rounded-full bg-green-50 px-2 py-0.5 font-medium text-green-700">
              营业中{hours.nextChange ? ` · ${timeLabel(hours.nextChange)} 打烊` : ''}
            </span>
          )}
          {hours.openNow === false && (
            <span className="rounded-full bg-red-50 px-2 py-0.5 font-medium text-red-700">
              已打烊{hours.nextChange ? ` · ${timeLabel(hours.nextChange)} 开门` : ''}
            </span>
          )}
          {hours.openNow === null && pin.openingHoursRaw && (
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-slate-600">营业时间需确认</span>
          )}
          {distance !== null && <span className="text-slate-500">距你 {formatDistance(distance)}</span>}
        </div>

        {pin.aiNote && (
          <p className="flex gap-1.5 rounded-xl bg-blue-50 px-3 py-2 text-sm text-blue-900">
            <Sparkles size={15} className="mt-0.5 shrink-0" aria-hidden />
            <span>{pin.aiNote}</span>
          </p>
        )}

        <dl className="space-y-1.5 text-sm text-slate-700">
          {pin.formattedAddress && (
            <div className="flex gap-2">
              <MapPinIcon size={15} className="mt-0.5 shrink-0 text-slate-400" aria-hidden />
              <dd className="min-w-0 break-words">{pin.formattedAddress}</dd>
            </div>
          )}
          {pin.openingHoursRaw && (
            <div className="flex gap-2">
              <span className="w-[15px] shrink-0 text-center text-slate-400" aria-hidden>
                🕘
              </span>
              <dd className="min-w-0 break-words font-mono text-xs leading-5">{pin.openingHoursRaw}</dd>
            </div>
          )}
          {pin.website && (
            <div className="flex gap-2">
              <Globe size={15} className="mt-0.5 shrink-0 text-slate-400" aria-hidden />
              <a href={pin.website} target="_blank" rel="noopener noreferrer" className="min-w-0 truncate text-blue-600">
                {pin.website.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')}
              </a>
            </div>
          )}
          {pin.phone && (
            <div className="flex gap-2">
              <Phone size={15} className="mt-0.5 shrink-0 text-slate-400" aria-hidden />
              <a href={`tel:${pin.phone.replace(/[^\d+]/g, '')}`} className="text-blue-600">
                {pin.phone}
              </a>
            </div>
          )}
        </dl>

        {(wiki || wikiLoading) && (
          <div className="flex gap-3 rounded-xl bg-slate-50 p-3">
            {wiki?.thumbnail && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={wiki.thumbnail}
                alt=""
                className="h-16 w-16 shrink-0 rounded-lg object-cover"
                loading="lazy"
                referrerPolicy="no-referrer"
                onError={(e) => (e.currentTarget.style.display = 'none')}
              />
            )}
            <div className="min-w-0 text-xs leading-5 text-slate-600">
              {wikiLoading && !wiki ? (
                <p className="animate-pulse">正在加载维基百科简介…</p>
              ) : (
                <>
                  <p className="line-clamp-4">{wiki?.summary}</p>
                  {wiki?.url && (
                    <a href={wiki.url} target="_blank" rel="noopener noreferrer" className="mt-1 inline-flex items-center gap-1 text-blue-600">
                      Wikipedia <ExternalLink size={11} />
                    </a>
                  )}
                </>
              )}
            </div>
          </div>
        )}

        <div className="grid grid-cols-2 gap-2 text-sm">
          <a
            href={buildGoogleMapsNavUrl(navPin, mode)}
            target="_blank"
            rel="noopener noreferrer"
            className="col-span-2 flex items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-3 py-2.5 font-medium text-white"
          >
            <Navigation size={15} /> Google Maps 导航
          </a>
          <a
            href={buildGoogleMapsSearchUrl(navPin)}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center justify-center gap-1.5 rounded-xl bg-slate-100 px-3 py-2"
          >
            <Star size={14} /> 看评价
          </a>
          <a
            href={buildAppleMapsNavUrl(navPin, mode)}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center justify-center gap-1.5 rounded-xl bg-slate-100 px-3 py-2"
          >
            🍎 Apple Maps 导航
          </a>
          <a href={buildGeoUri(navPin)} className="flex items-center justify-center gap-1.5 rounded-xl bg-slate-100 px-3 py-2">
            📱 Organic Maps
          </a>
          <a
            href={pin.osmUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center justify-center gap-1.5 rounded-xl bg-slate-100 px-3 py-2"
          >
            🗺️ OSM 查看
          </a>
          {stops.length >= 2 && (
            <a
              href={buildGoogleMapsMultiStopUrl(stops, mode)}
              target="_blank"
              rel="noopener noreferrer"
              className="col-span-2 flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 text-slate-700"
            >
              <Route size={14} /> 整条「{layer.name}」路线在 Google Maps 打开
            </a>
          )}
        </div>
        <p className="text-center text-[10px] text-slate-400">数据 © OpenStreetMap contributors (ODbL)</p>
      </div>
    </div>
  );
}
