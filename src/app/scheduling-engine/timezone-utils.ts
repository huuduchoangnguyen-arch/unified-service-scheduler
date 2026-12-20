import { TZDate } from '@date-fns/tz';
import { format } from 'date-fns';
import { DayOfWeek } from '../contracts/entities';

const DAY_OF_WEEK_MAP: readonly DayOfWeek[] = [
  'sun',
  'mon',
  'tue',
  'wed',
  'thu',
  'fri',
  'sat',
];

const LOCAL_DATE_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;
const HHMM_REGEX = /^(\d{2}):(\d{2})$/;

export interface ParsedLocalDate {
  readonly year: number;
  readonly month: number;
  readonly day: number;
}

export interface ParsedTime {
  readonly hours: number;
  readonly minutes: number;
  readonly totalMinutes: number;
}

export function parseLocalDate(dateStr: string): ParsedLocalDate {
  const match = LOCAL_DATE_REGEX.exec(dateStr);
  if (!match) {
    throw new Error(`Invalid local date format (expected YYYY-MM-DD): "${dateStr}"`);
  }
  return {
    year: Number(match[1]),
    month: Number(match[2]),
    day: Number(match[3]),
  };
}

export function formatCalendarDate(year: number, month: number, day: number): string {
  const y = String(year).padStart(4, '0');
  const m = String(month).padStart(2, '0');
  const d = String(day).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Steps a local calendar date by `deltaDays` without adding 86,400s in UTC,
 * keeping spring-forward (23h) and fall-back (25h) DST transitions exact.
 */
export function addCalendarDays(dateStr: string, deltaDays: number): string {
  const { year, month, day } = parseLocalDate(dateStr);
  const utcDate = new Date(Date.UTC(year, month - 1, day + deltaDays));
  return formatCalendarDate(
    utcDate.getUTCFullYear(),
    utcDate.getUTCMonth() + 1,
    utcDate.getUTCDate(),
  );
}

/**
 * Enumerates inclusive local calendar dates from `from` through `to` (YYYY-MM-DD).
 */
export function enumerateLocalDates(from: string, to: string): string[] {
  const dates: string[] = [];
  let current = from;
  // Guard against inverted or runaway ranges (max 31 days for bounded queries)
  let steps = 0;
  while (current <= to && steps < 31) {
    dates.push(current);
    current = addCalendarDays(current, 1);
    steps += 1;
  }
  return dates;
}

/**
 * Resolves the DayOfWeek key ('mon'..'sun') for a YYYY-MM-DD local date,
 * independent of the host machine's timezone.
 */
export function getDayOfWeek(dateStr: string): DayOfWeek {
  const { year, month, day } = parseLocalDate(dateStr);
  const dayIndex = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  return DAY_OF_WEEK_MAP[dayIndex];
}

export function parseHhMm(timeStr: string): ParsedTime {
  const match = HHMM_REGEX.exec(timeStr);
  if (!match) {
    throw new Error(`Invalid HH:mm time format: "${timeStr}"`);
  }
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  return {
    hours,
    minutes,
    totalMinutes: hours * 60 + minutes,
  };
}

export function formatMinutesToHhMm(totalMinutes: number): string {
  const normalized = ((totalMinutes % 1440) + 1440) % 1440;
  const hours = Math.floor(normalized / 60);
  const minutes = normalized % 60;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

/**
 * Converts a local date + time in an IANA timezone to UTC epoch milliseconds.
 */
export function localDateTimeToUtcMs(
  dateStr: string,
  hours: number,
  minutes: number,
  timezone: string,
): number {
  const { year, month, day } = parseLocalDate(dateStr);
  return new TZDate(year, month - 1, day, hours, minutes, 0, timezone).getTime();
}

function toEpochMs(dateOrMs: Date | number | string): number {
  if (typeof dateOrMs === 'number') {
    return dateOrMs;
  }
  return typeof dateOrMs === 'string' ? Date.parse(dateOrMs) : dateOrMs.getTime();
}

export function formatUtcToLocalDate(dateOrMs: Date | number | string, timezone: string): string {
  const zoned = new TZDate(toEpochMs(dateOrMs), timezone);
  return format(zoned, 'yyyy-MM-dd');
}

export function formatUtcToLocalHhMm(dateOrMs: Date | number | string, timezone: string): string {
  const zoned = new TZDate(toEpochMs(dateOrMs), timezone);
  return format(zoned, 'HH:mm');
}

export function getLocalMinutesOfDay(dateOrMs: Date | number | string, timezone: string): number {
  const zoned = new TZDate(toEpochMs(dateOrMs), timezone);
  return zoned.getHours() * 60 + zoned.getMinutes();
}

export function formatAppointmentLocalTimes(
  startTimeIso: string,
  endTimeIso: string,
  timezone: string,
): {
  readonly localDate: string;
  readonly localStartTime: string;
  readonly localEndTime: string;
} {
  return {
    localDate: formatUtcToLocalDate(startTimeIso, timezone),
    localStartTime: formatUtcToLocalHhMm(startTimeIso, timezone),
    localEndTime: formatUtcToLocalHhMm(endTimeIso, timezone),
  };
}

/**
 * Checks whether two half-open intervals [aStart, aEnd) and [bStart, bEnd) intersect.
 */
export function intervalsOverlap(
  aStartMs: number,
  aEndMs: number,
  bStartMs: number,
  bEndMs: number,
): boolean {
  return aStartMs < bEndMs && aEndMs > bStartMs;
}
