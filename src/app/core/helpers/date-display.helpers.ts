import { AppointmentCard } from '../../contracts/api';
import { DayOfWeek, ServiceBay } from '../../contracts/entities';
import {
  addCalendarDays,
  formatUtcToLocalDate,
  getDayOfWeek,
  parseLocalDate,
} from '../../scheduling-engine/timezone-utils';

const DAY_INDEX_FROM_MONDAY: Record<DayOfWeek, number> = {
  mon: 0,
  tue: 1,
  wed: 2,
  thu: 3,
  fri: 4,
  sat: 5,
  sun: 6,
};

const DAY_SHORT_LABELS: readonly { readonly key: DayOfWeek; readonly label: string }[] = [
  { key: 'mon', label: 'Mon' },
  { key: 'tue', label: 'Tue' },
  { key: 'wed', label: 'Wed' },
  { key: 'thu', label: 'Thu' },
  { key: 'fri', label: 'Fri' },
  { key: 'sat', label: 'Sat' },
  { key: 'sun', label: 'Sun' },
];

export interface WeekRange {
  readonly from: string;
  readonly to: string;
}

/**
 * Returns the Monday (YYYY-MM-DD) of the ISO week containing `localDate`,
 * using purely calendar-date arithmetic (DST-safe).
 */
export function getMondayOfWeek(localDate: string): string {
  const offset = DAY_INDEX_FROM_MONDAY[getDayOfWeek(localDate)];
  return addCalendarDays(localDate, -offset);
}

export function getWeekRange(mondayDate: string): WeekRange {
  return {
    from: mondayDate,
    to: addCalendarDays(mondayDate, 6),
  };
}

export function getCurrentDealershipWeek(
  timezone: string,
  now: Date = new Date(),
): WeekRange & { readonly todayLocalDate: string } {
  const todayLocalDate = formatUtcToLocalDate(now, timezone);
  const monday = getMondayOfWeek(todayLocalDate);
  return {
    todayLocalDate,
    ...getWeekRange(monday),
  };
}

export function shiftWeek(mondayDate: string, deltaWeeks: number): WeekRange {
  const nextMonday = addCalendarDays(mondayDate, deltaWeeks * 7);
  return getWeekRange(nextMonday);
}

function localDateToUtcNoon(localDate: string): Date {
  const { year, month, day } = parseLocalDate(localDate);
  return new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
}

export function formatLocalDateShort(localDate: string): string {
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(localDateToUtcNoon(localDate));
}

export function formatLocalDateFull(localDate: string): string {
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(localDateToUtcNoon(localDate));
}

export function formatWeekRangeLabel(from: string, to: string): string {
  const fromDate = localDateToUtcNoon(from);
  const toDate = localDateToUtcNoon(to);
  const sameMonth = fromDate.getUTCMonth() === toDate.getUTCMonth();
  const sameYear = fromDate.getUTCFullYear() === toDate.getUTCFullYear();

  const startFmt = new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    ...(sameYear ? {} : { year: 'numeric' }),
    timeZone: 'UTC',
  }).format(fromDate);

  const endFmt = new Intl.DateTimeFormat('en-US', {
    ...(sameMonth ? {} : { month: 'short' }),
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(toDate);

  return `${startFmt} – ${endFmt}`;
}

export function formatBookingConfirmedToast(
  localDate: string,
  localStartTime: string,
  timezone?: string,
): string {
  const tzSuffix = timezone ? ` (${timezone})` : '';
  return `Booking confirmed for ${formatLocalDateShort(localDate)} at ${localStartTime}${tzSuffix}`;
}

export function formatDurationLabel(minutes: number): string {
  if (minutes < 60) {
    return `${minutes} min`;
  }
  const hrs = Math.floor(minutes / 60);
  const rem = minutes % 60;
  return rem === 0 ? `${hrs} hr` : `${hrs} hr ${rem} min`;
}

export function formatOperatingHoursSummary(bay: ServiceBay): string {
  const groups: { days: string[]; hours: string }[] = [];

  for (const { key, label } of DAY_SHORT_LABELS) {
    const h = bay.operatingHours[key];
    if (!h) {
      continue;
    }
    const hoursStr = `${h.open}–${h.close}`;
    const prev = groups[groups.length - 1];
    if (prev && prev.hours === hoursStr) {
      prev.days.push(label);
    } else {
      groups.push({ days: [label], hours: hoursStr });
    }
  }

  if (groups.length === 0) {
    return 'Closed';
  }

  return groups
    .map((g) => {
      const dayLabel =
        g.days.length > 1 ? `${g.days[0]}–${g.days[g.days.length - 1]}` : g.days[0];
      return `${dayLabel} ${g.hours}`;
    })
    .join(' · ');
}

export function partitionAppointments(
  cards: readonly AppointmentCard[],
  now: Date = new Date(),
): {
  readonly upcoming: readonly AppointmentCard[];
  readonly past: readonly AppointmentCard[];
} {
  const nowMs = now.getTime();
  const upcoming: AppointmentCard[] = [];
  const past: AppointmentCard[] = [];

  for (const card of cards) {
    if (Date.parse(card.endTime) > nowMs) {
      upcoming.push(card);
    } else {
      past.push(card);
    }
  }

  upcoming.sort((a, b) => a.startTime.localeCompare(b.startTime));
  past.sort((a, b) => b.startTime.localeCompare(a.startTime));

  return { upcoming, past };
}
