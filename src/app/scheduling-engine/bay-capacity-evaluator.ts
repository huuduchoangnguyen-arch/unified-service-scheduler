import { Appointment } from '../contracts/entities';
import { intervalsOverlap } from './timezone-utils';

export interface BayCapacityEvaluation {
  readonly hasCapacity: boolean;
  readonly peakOccupancy: number;
  readonly remainingBayCapacity: number;
}

interface SweepEvent {
  readonly timeMs: number;
  readonly delta: 1 | -1;
}

/**
 * Evaluates peak concurrent CONFIRMED bookings in a ServiceBay across [candStartMs, candBlockedUntilMs)
 * using a chronological sweep-line (-1 processed before +1 at identical timestamps).
 *
 * A bay can accept the candidate booking iff peakOccupancy < maxConcurrentVehicles.
 */
export function evaluateBayCapacity(
  appointments: readonly Appointment[],
  serviceBayId: string,
  maxConcurrentVehicles: number,
  candStartMs: number,
  candBlockedUntilMs: number,
): BayCapacityEvaluation {
  if (maxConcurrentVehicles <= 0) {
    return {
      hasCapacity: false,
      peakOccupancy: 0,
      remainingBayCapacity: 0,
    };
  }

  const events: SweepEvent[] = [];

  for (const apt of appointments) {
    if (apt.status !== 'CONFIRMED' || apt.serviceBayId !== serviceBayId) {
      continue;
    }

    const aptStartMs = Date.parse(apt.startTime);
    const aptBlockedUntilMs = Date.parse(apt.blockedUntil);

    if (!intervalsOverlap(aptStartMs, aptBlockedUntilMs, candStartMs, candBlockedUntilMs)) {
      continue;
    }

    const clampedStart = Math.max(aptStartMs, candStartMs);
    const clampedEnd = Math.min(aptBlockedUntilMs, candBlockedUntilMs);

    if (clampedStart < clampedEnd) {
      events.push({ timeMs: clampedStart, delta: 1 });
      events.push({ timeMs: clampedEnd, delta: -1 });
    }
  }

  events.sort((a, b) => (a.timeMs !== b.timeMs ? a.timeMs - b.timeMs : a.delta - b.delta));

  let running = 0;
  let peakOccupancy = 0;

  for (const event of events) {
    running += event.delta;
    if (running > peakOccupancy) {
      peakOccupancy = running;
    }
  }

  const hasCapacity = peakOccupancy < maxConcurrentVehicles;
  const remainingBayCapacity = Math.max(0, maxConcurrentVehicles - peakOccupancy);

  return {
    hasCapacity,
    peakOccupancy,
    remainingBayCapacity,
  };
}
