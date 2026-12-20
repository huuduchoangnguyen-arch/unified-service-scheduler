import {
  AvailabilityEvent,
  AvailabilityEventLabel,
  AvailabilityEventScope,
  AvailabilityResponse,
  BookableSlot,
  DayAvailability,
  WeekTimeBounds,
} from '../contracts/api';
import {
  Appointment,
  DayOfWeek,
  Dealership,
  OperatingHours,
  ServiceBay,
  ServiceType,
  Technician,
} from '../contracts/entities';
import { evaluateBayCapacity } from './bay-capacity-evaluator';
import {
  isTechnicianAvailable,
  isTechnicianEligibleForBayService,
} from './technician-checker';
import {
  addCalendarDays,
  enumerateLocalDates,
  formatUtcToLocalDate,
  formatUtcToLocalHhMm,
  getDayOfWeek,
  intervalsOverlap,
  localDateTimeToUtcMs,
  parseHhMm,
} from './timezone-utils';

const ALL_DAYS: readonly DayOfWeek[] = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const MS_PER_MINUTE = 60_000;

export interface ComputeAvailabilityInput {
  readonly dealership: Dealership;
  readonly serviceBay: ServiceBay;
  readonly technician: Technician;
  readonly serviceType: ServiceType;
  readonly appointments: readonly Appointment[];
  /** Local start date (YYYY-MM-DD) in dealership timezone. */
  readonly from: string;
  /** Local end date (YYYY-MM-DD) in dealership timezone. */
  readonly to: string;
  /** Caller customer ID for marking isOwnBooking: true (X-Demo-Customer-Id in v1, JWT sub in prod). */
  readonly callerCustomerId?: string | null;
  /** Injectable current clock for deterministic testing. */
  readonly now?: Date;
}

function resolveWeekTimeBounds(
  dates: readonly string[],
  operatingHours: OperatingHours,
): WeekTimeBounds {
  const daysToScan = dates.map((d) => operatingHours[getDayOfWeek(d)]).filter((h) => h !== null);
  const hoursList =
    daysToScan.length > 0
      ? daysToScan
      : ALL_DAYS.map((day) => operatingHours[day]).filter((h) => h !== null);

  if (hoursList.length === 0) {
    return { earliestOpen: '08:00', latestClose: '17:00' };
  }

  let earliestOpen = hoursList[0].open;
  let latestClose = hoursList[0].close;

  for (const h of hoursList) {
    if (h.open < earliestOpen) {
      earliestOpen = h.open;
    }
    if (h.close > latestClose) {
      latestClose = h.close;
    }
  }

  return { earliestOpen, latestClose };
}

function resolveEventLabel(
  isOwnBooking: boolean,
  scope: AvailabilityEventScope,
): AvailabilityEventLabel {
  if (isOwnBooking) {
    return 'Your Booking';
  }
  return scope === 'SERVICE_BAY' ? 'Bay Stall Occupied' : 'Technician Unavailable';
}

function projectDayEvents(
  confirmedAppointments: readonly Appointment[],
  serviceBayId: string,
  technicianId: string,
  date: string,
  timezone: string,
  callerCustomerId: string | null | undefined,
): AvailabilityEvent[] {
  const dayStartUtcMs = localDateTimeToUtcMs(date, 0, 0, timezone);
  const nextDate = addCalendarDays(date, 1);
  const dayEndUtcMs = localDateTimeToUtcMs(nextDate, 0, 0, timezone);

  const events: AvailabilityEvent[] = [];

  for (const apt of confirmedAppointments) {
    const matchesBay = apt.serviceBayId === serviceBayId;
    const matchesTech = apt.technicianId === technicianId;

    if (!matchesBay && !matchesTech) {
      continue;
    }

    const aptStartMs = Date.parse(apt.startTime);
    const aptBlockedUntilMs = Date.parse(apt.blockedUntil);

    if (!intervalsOverlap(aptStartMs, aptBlockedUntilMs, dayStartUtcMs, dayEndUtcMs)) {
      continue;
    }

    const scope: AvailabilityEventScope =
      matchesBay && matchesTech ? 'BOTH' : matchesBay ? 'SERVICE_BAY' : 'TECHNICIAN';
    const isOwnBooking = Boolean(callerCustomerId && apt.customerId === callerCustomerId);

    events.push({
      id: `evt_${apt.id}`,
      scope,
      startTime: apt.startTime,
      endTime: apt.endTime,
      blockedUntil: apt.blockedUntil,
      localStartTime: formatUtcToLocalHhMm(aptStartMs, timezone),
      localEndTime: formatUtcToLocalHhMm(Date.parse(apt.endTime), timezone),
      localBlockedUntil: formatUtcToLocalHhMm(aptBlockedUntilMs, timezone),
      isOwnBooking,
      label: resolveEventLabel(isOwnBooking, scope),
    });
  }

  events.sort((a, b) =>
    a.startTime !== b.startTime ? a.startTime.localeCompare(b.startTime) : a.id.localeCompare(b.id),
  );

  return events;
}

/**
 * Pure, stateless availability calculator intersecting:
 * ServiceBay operatingHours (dealership timezone) ∩ Sweep-Line Bay Capacity ∩ Technician Exclusivity.
 */
export function computeAvailability(input: ComputeAvailabilityInput): AvailabilityResponse {
  const {
    dealership,
    serviceBay,
    technician,
    serviceType,
    appointments,
    from,
    to,
    callerCustomerId,
    now = new Date(),
  } = input;

  const timezone = dealership.timezone;
  const granularity = dealership.slotGranularityMinutes;
  const durationMinutes = serviceType.durationMinutes;
  const bufferMinutes = dealership.turnaroundBufferMinutes;
  const nowMs = now.getTime();
  const todayLocalDate = formatUtcToLocalDate(nowMs, timezone);

  const confirmedAppointments = appointments.filter((apt) => apt.status === 'CONFIRMED');
  const dates = enumerateLocalDates(from, to);
  const weekTimeBounds = resolveWeekTimeBounds(dates, serviceBay.operatingHours);

  const resourceEligible =
    serviceBay.isActive &&
    serviceBay.dealershipId === dealership.id &&
    technician.dealershipId === dealership.id &&
    isTechnicianEligibleForBayService(technician, serviceBay.id, serviceType);

  const days: DayAvailability[] = dates.map((date) => {
    const dayOfWeek = getDayOfWeek(date);
    const operatingHours = serviceBay.operatingHours[dayOfWeek];
    const events = projectDayEvents(
      confirmedAppointments,
      serviceBay.id,
      technician.id,
      date,
      timezone,
      callerCustomerId,
    );

    if (date < todayLocalDate) {
      return {
        date,
        operatingHours,
        events,
        slots: [],
        unavailableReason: 'PAST_DATE',
      };
    }

    if (!operatingHours || !serviceBay.isActive) {
      return {
        date,
        operatingHours: serviceBay.isActive ? operatingHours : null,
        events,
        slots: [],
        unavailableReason: 'BAY_CLOSED',
      };
    }

    if (!resourceEligible) {
      return {
        date,
        operatingHours,
        events,
        slots: [],
        unavailableReason: 'NO_SLOTS_AVAILABLE',
      };
    }

    const openParsed = parseHhMm(operatingHours.open);
    const closeParsed = parseHhMm(operatingHours.close);
    const closeUtcMs = localDateTimeToUtcMs(
      date,
      closeParsed.hours,
      closeParsed.minutes,
      timezone,
    );

    // Align first candidate minute on dealership.slotGranularityMinutes clock boundaries >= open
    const remainder = openParsed.totalMinutes % granularity;
    const firstSlotMinute =
      remainder === 0 ? openParsed.totalMinutes : openParsed.totalMinutes + (granularity - remainder);

    const slots: BookableSlot[] = [];
    const seenStartMs = new Set<number>();

    for (
      let candMinute = firstSlotMinute;
      candMinute < closeParsed.totalMinutes;
      candMinute += granularity
    ) {
      const candHours = Math.floor(candMinute / 60);
      const candMins = candMinute % 60;
      const candStartMs = localDateTimeToUtcMs(date, candHours, candMins, timezone);

      if (seenStartMs.has(candStartMs)) {
        continue;
      }
      seenStartMs.add(candStartMs);

      const candEndMs = candStartMs + durationMinutes * MS_PER_MINUTE;
      const candBlockedUntilMs = candEndMs + bufferMinutes * MS_PER_MINUTE;

      if (candBlockedUntilMs > closeUtcMs) {
        break;
      }

      // Omit past hours on today's column
      if (candStartMs <= nowMs) {
        continue;
      }

      const bayEval = evaluateBayCapacity(
        confirmedAppointments,
        serviceBay.id,
        serviceBay.maxConcurrentVehicles,
        candStartMs,
        candBlockedUntilMs,
      );

      if (!bayEval.hasCapacity) {
        continue;
      }

      const techAvailable = isTechnicianAvailable(
        confirmedAppointments,
        technician.id,
        candStartMs,
        candBlockedUntilMs,
      );

      if (!techAvailable) {
        continue;
      }

      slots.push({
        startTime: new Date(candStartMs).toISOString(),
        endTime: new Date(candEndMs).toISOString(),
        localStartTime: formatUtcToLocalHhMm(candStartMs, timezone),
        localEndTime: formatUtcToLocalHhMm(candEndMs, timezone),
        remainingBayCapacity: bayEval.remainingBayCapacity,
      });
    }

    if (slots.length === 0) {
      return {
        date,
        operatingHours,
        events,
        slots,
        unavailableReason: 'NO_SLOTS_AVAILABLE',
      };
    }

    return {
      date,
      operatingHours,
      events,
      slots,
    };
  });

  return {
    dealershipId: dealership.id,
    serviceBayId: serviceBay.id,
    technicianId: technician.id,
    timezone,
    maxConcurrentVehicles: serviceBay.maxConcurrentVehicles,
    serviceDurationMinutes: durationMinutes,
    turnaroundBufferMinutes: bufferMinutes,
    slotGranularityMinutes: granularity,
    weekTimeBounds,
    days,
  };
}
