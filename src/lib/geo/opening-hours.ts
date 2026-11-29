import OpeningHours from 'opening_hours';

type OhInstance = InstanceType<typeof OpeningHours>;

const OH_OPTIONS = { mode: 0, tag_key: 'opening_hours', warnings_severity: 0 } as const;

function parse(raw: string | undefined | null): OhInstance | null {
  if (typeof raw !== 'string') return null;
  const value = raw.trim();
  if (!value || value.length > 512) return null;
  try {
    // No nominatim object: public-holiday (PH) rules can't be resolved and will throw → null.
    return new OpeningHours(value, null, OH_OPTIONS as never);
  } catch {
    return null;
  }
}

/**
 * Evaluate an OSM `opening_hours` string locally.
 * Returns true/false when determinable, and null (never throws) for empty, malformed or
 * "unknown" states.
 */
export function evaluateOpenNow(openingHoursRaw: string | undefined | null, atDate: Date = new Date()): boolean | null {
  const oh = parse(openingHoursRaw);
  if (!oh) return null;
  try {
    if (oh.getUnknown(atDate)) return null;
    return Boolean(oh.getState(atDate));
  } catch {
    return null;
  }
}

export interface OpeningInfo {
  openNow: boolean | null;
  /** Wall-clock time of the next state change (same frame as the input date) */
  nextChange: Date | null;
  comment: string | null;
}

export function getOpeningInfo(openingHoursRaw: string | undefined | null, atDate: Date = new Date()): OpeningInfo {
  const oh = parse(openingHoursRaw);
  if (!oh) return { openNow: null, nextChange: null, comment: null };
  try {
    const unknown = oh.getUnknown(atDate);
    const next = oh.getNextChange(atDate);
    return {
      openNow: unknown ? null : Boolean(oh.getState(atDate)),
      nextChange: next instanceof Date ? next : null,
      comment: oh.getComment(atDate) ?? null,
    };
  } catch {
    return { openNow: null, nextChange: null, comment: null };
  }
}

/**
 * Convert an ISO timestamp with offset (e.g. the client's `localTimeIso`
 * "2026-11-29T12:00:00+09:00") into a Date whose *local* wall-clock fields equal the place's
 * local time — opening_hours evaluates using local getters, regardless of server timezone.
 */
export function wallClockDate(localTimeIso: string | undefined | null): Date {
  if (localTimeIso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?/.exec(localTimeIso);
    if (m) {
      const d = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], m[6] ? +m[6] : 0);
      if (!Number.isNaN(d.getTime())) return d;
    }
  }
  return new Date();
}
