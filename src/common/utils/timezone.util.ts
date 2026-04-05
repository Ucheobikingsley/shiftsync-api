import { toDate, toZonedTime } from 'date-fns-tz';

const YMD = /^\d{4}-\d{2}-\d{2}$/;
/** HH:mm 24h, hour 00–23 */
const HM = /^([01]\d|2[0-3]):([0-5]\d)$/;

/**
 * Interpret shiftDate + clock time as wall time in `timeZone` (IANA), return UTC instant.
 */
export function wallDateTimeInZoneToUtc(
  shiftDateYmd: string,
  hourMinute: string,
  timeZone: string,
): Date {
  if (!YMD.test(shiftDateYmd)) {
    throw new RangeError(`Invalid shiftDate (expected YYYY-MM-DD): ${shiftDateYmd}`);
  }
  const m = hourMinute.match(HM);
  if (!m) {
    throw new RangeError(`Invalid time (expected HH:mm): ${hourMinute}`);
  }
  const hh = m[1].padStart(2, '0');
  const mm = m[2].padStart(2, '0');
  const d = toDate(`${shiftDateYmd}T${hh}:${mm}:00`, { timeZone });
  if (Number.isNaN(d.getTime())) {
    throw new RangeError(
      `Invalid datetime in time zone ${timeZone}: ${shiftDateYmd}T${hh}:${mm}`,
    );
  }
  return d;
}

export function zonedWallClock(utc: Date, timeZone: string) {
  const z = toZonedTime(utc, timeZone);
  const pad = (n: number) => String(n).padStart(2, '0');
  const localDate = `${z.getFullYear()}-${pad(z.getMonth() + 1)}-${pad(z.getDate())}`;
  return {
    dayOfWeek: z.getDay(),
    minutesFromMidnight: z.getHours() * 60 + z.getMinutes(),
    localDate,
  };
}

/** Shift fully inside [startMinute, endMinute] same calendar day */
export function intervalContainedInWindow(
  startM: number,
  endM: number,
  winStart: number,
  winEnd: number,
): boolean {
  return startM >= winStart && endM <= winEnd && endM > startM;
}

export function intervalsOverlapUtc(
  aStart: Date,
  aEnd: Date,
  bStart: Date,
  bEnd: Date,
): boolean {
  return aStart < bEnd && bStart < aEnd;
}

export function hoursBetween(a: Date, b: Date): number {
  return Math.abs(b.getTime() - a.getTime()) / (1000 * 60 * 60);
}
