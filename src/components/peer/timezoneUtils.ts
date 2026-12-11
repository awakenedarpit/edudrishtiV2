export const COMMON_IANA_TIMEZONES = [
  'Asia/Kolkata',
  'UTC',
  'America/New_York',
  'America/Chicago',
  'America/Los_Angeles',
  'Europe/London',
  'Europe/Berlin',
  'Asia/Singapore',
  'Asia/Tokyo',
  'Australia/Sydney',
] as const;

export function getBrowserTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Kolkata';
  } catch {
    return 'Asia/Kolkata';
  }
}

export function getTimezoneOptions(extraZones: Array<string | undefined> = []): string[] {
  const browserTz = getBrowserTimezone();
  const seen = new Set<string>();
  const options: string[] = [];

  for (const tz of [browserTz, ...extraZones, ...COMMON_IANA_TIMEZONES]) {
    if (!tz) continue;
    const trimmed = tz.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    options.push(trimmed);
  }

  return options;
}

interface ZonedParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

function getZonedParts(date: Date, timeZone: string): ZonedParts {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });

  const parts = formatter.formatToParts(date);
  const map: Record<string, number> = {};
  for (const part of parts) {
    if (part.type !== 'literal') {
      map[part.type] = Number(part.value);
    }
  }

  return {
    year: map.year ?? date.getUTCFullYear(),
    month: map.month ?? date.getUTCMonth() + 1,
    day: map.day ?? date.getUTCDate(),
    hour: (map.hour ?? 0) === 24 ? 0 : (map.hour ?? 0),
    minute: map.minute ?? 0,
    second: map.second ?? 0,
  };
}

/**
 * Converts a wall-clock date ("YYYY-MM-DD") and time ("HH:MM") in the specified
 * IANA timezone into an accurate UTC ISO-8601 string using two-pass offset
 * resolution via Intl.DateTimeFormat (handles DST transitions accurately).
 */
export function zonedDateTimeToIso(
  dateStr: string,
  timeStr: string,
  timeZone: string
): string {
  const [yStr, mStr, dStr] = dateStr.split('-');
  const [hStr, minStr] = timeStr.split(':');

  const year = Number(yStr);
  const month = Number(mStr);
  const day = Number(dStr);
  const hour = Number(hStr);
  const minute = Number(minStr);

  if (
    !Number.isFinite(year) ||
    !Number.isFinite(month) ||
    !Number.isFinite(day) ||
    !Number.isFinite(hour) ||
    !Number.isFinite(minute)
  ) {
    throw new Error('Invalid date or time value.');
  }

  const utcGuess = Date.UTC(year, month - 1, day, hour, minute, 0, 0);

  const pass1 = getZonedParts(new Date(utcGuess), timeZone);
  const pass1Utc = Date.UTC(
    pass1.year,
    pass1.month - 1,
    pass1.day,
    pass1.hour,
    pass1.minute,
    pass1.second,
    0
  );
  const offset1 = pass1Utc - utcGuess;
  let resolvedUtc = utcGuess - offset1;

  const pass2 = getZonedParts(new Date(resolvedUtc), timeZone);
  const pass2Utc = Date.UTC(
    pass2.year,
    pass2.month - 1,
    pass2.day,
    pass2.hour,
    pass2.minute,
    pass2.second,
    0
  );
  const offset2 = pass2Utc - resolvedUtc;
  resolvedUtc = utcGuess - offset2;

  return new Date(resolvedUtc).toISOString();
}

export function isoToZonedInputs(
  isoString: string,
  timeZone: string
): { date: string; time: string } {
  const parsed = new Date(isoString);
  if (Number.isNaN(parsed.getTime())) {
    const now = new Date();
    const parts = getZonedParts(now, timeZone);
    return {
      date: `${parts.year}-${String(parts.month).padStart(2, '0')}-${String(parts.day).padStart(2, '0')}`,
      time: `${String(parts.hour).padStart(2, '0')}:${String(parts.minute).padStart(2, '0')}`,
    };
  }
  const parts = getZonedParts(parsed, timeZone);
  return {
    date: `${parts.year}-${String(parts.month).padStart(2, '0')}-${String(parts.day).padStart(2, '0')}`,
    time: `${String(parts.hour).padStart(2, '0')}:${String(parts.minute).padStart(2, '0')}`,
  };
}

export function getDefaultSessionDateInputs(timeZone: string): {
  date: string;
  time: string;
} {
  const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000);
  const parts = getZonedParts(tomorrow, timeZone);
  return {
    date: `${parts.year}-${String(parts.month).padStart(2, '0')}-${String(parts.day).padStart(2, '0')}`,
    time: '18:00',
  };
}

export function formatSessionRange(
  startIso: string,
  endIso: string,
  displayTimeZone: string
): {
  dateLabel: string;
  timeRangeLabel: string;
  tzShort: string;
} {
  const start = new Date(startIso);
  const end = new Date(endIso);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    return {
      dateLabel: 'Invalid date',
      timeRangeLabel: '—',
      tzShort: displayTimeZone,
    };
  }

  try {
    const dateLabel = new Intl.DateTimeFormat('en-US', {
      timeZone: displayTimeZone,
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    }).format(start);

    const timeFmt = new Intl.DateTimeFormat('en-US', {
      timeZone: displayTimeZone,
      hour: 'numeric',
      minute: '2-digit',
    });

    const tzParts = new Intl.DateTimeFormat('en-US', {
      timeZone: displayTimeZone,
      timeZoneName: 'short',
    }).formatToParts(start);
    const tzShort =
      tzParts.find((p) => p.type === 'timeZoneName')?.value ?? displayTimeZone;

    return {
      dateLabel,
      timeRangeLabel: `${timeFmt.format(start)} – ${timeFmt.format(end)}`,
      tzShort,
    };
  } catch {
    return {
      dateLabel: start.toLocaleDateString(),
      timeRangeLabel: `${start.toLocaleTimeString()} – ${end.toLocaleTimeString()}`,
      tzShort: displayTimeZone,
    };
  }
}

export function formatShortDateTime(
  isoString?: string | null,
  timeZone?: string
): string {
  if (!isoString) return '—';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '—';
  try {
    return new Intl.DateTimeFormat('en-US', {
      timeZone: timeZone || getBrowserTimezone(),
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    }).format(date);
  } catch {
    return date.toLocaleString();
  }
}

export function formatShortDate(isoString?: string | null): string {
  if (!isoString) return '—';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(date);
}

export function getMatchExpiryInfo(expiresAt?: string): {
  isExpired: boolean;
  label: string;
} {
  if (!expiresAt) {
    return { isExpired: false, label: 'No expiry set' };
  }
  const ms = Date.parse(expiresAt);
  if (Number.isNaN(ms)) {
    return { isExpired: false, label: 'Pending expiry' };
  }
  const diffMs = ms - Date.now();
  if (diffMs <= 0) {
    return { isExpired: true, label: 'Expired' };
  }
  const diffHours = Math.floor(diffMs / (1000 * 60 * 60));
  if (diffHours < 1) {
    const mins = Math.max(1, Math.floor(diffMs / (1000 * 60)));
    return { isExpired: false, label: `Expires in ${mins}m` };
  }
  if (diffHours < 24) {
    return { isExpired: false, label: `Expires in ${diffHours}h` };
  }
  const days = Math.floor(diffHours / 24);
  return {
    isExpired: false,
    label: `Expires in ${days}d (${formatShortDate(expiresAt)})`,
  };
}
