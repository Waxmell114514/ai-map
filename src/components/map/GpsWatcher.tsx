'use client';

import { useEffect } from 'react';
import { useMapStore } from '@/store/useMapStore';
import { haversineMeters } from '@/lib/spatial/geo-math';

const MIN_INTERVAL_MS = 3000;
const MIN_DISPLACEMENT_M = 5;

/**
 * Live GPS watcher (SPEC §9.2): high accuracy, maximumAge 10s, timeout 15s,
 * throttled to one update per 3 s or > 5 m displacement.
 */
export function useGeolocation(): void {
  const setUserLocation = useMapStore((s) => s.setUserLocation);
  const setGpsStatus = useMapStore((s) => s.setGpsStatus);

  useEffect(() => {
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      setGpsStatus('unavailable');
      return;
    }
    setGpsStatus('locating');
    let last: { lat: number; lng: number; t: number } | null = null;

    const id = navigator.geolocation.watchPosition(
      (pos) => {
        const next = { lat: pos.coords.latitude, lng: pos.coords.longitude, t: Date.now() };
        if (last) {
          const moved = haversineMeters(last, next);
          if (next.t - last.t < MIN_INTERVAL_MS && moved < MIN_DISPLACEMENT_M) return;
        }
        last = next;
        setUserLocation({
          lat: next.lat,
          lng: next.lng,
          accuracyMeters: pos.coords.accuracy ?? 0,
          timestamp: pos.timestamp || next.t,
        });
        setGpsStatus('active');
      },
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
          setGpsStatus('denied');
          setUserLocation(null);
        } else if (!useMapStore.getState().userLocation) {
          setGpsStatus('unavailable');
        }
      },
      { enableHighAccuracy: true, maximumAge: 10_000, timeout: 15_000 }
    );

    return () => navigator.geolocation.clearWatch(id);
  }, [setUserLocation, setGpsStatus]);
}

/** Mount-only component wrapper around {@link useGeolocation}. */
export function GpsWatcher(): null {
  useGeolocation();
  return null;
}
