import { describe, expect, it } from 'vitest';
import { Appointment } from '../contracts/entities';
import { evaluateBayCapacity } from './bay-capacity-evaluator';

function makeAppointment(overrides: Partial<Appointment>): Appointment {
  return {
    id: 'apt_1',
    customerId: 'cust_1',
    vehicleId: 'veh_1',
    dealershipId: 'dlr_1',
    serviceTypeId: 'svc_1',
    serviceBayId: 'bay_1',
    technicianId: 'tech_1',
    startTime: '2026-12-21T09:00:00.000Z',
    endTime: '2026-12-21T10:00:00.000Z',
    blockedUntil: '2026-12-21T10:15:00.000Z',
    status: 'CONFIRMED',
    createdAt: '2026-12-20T10:00:00.000Z',
    ...overrides,
  };
}

describe('evaluateBayCapacity (sweep-line)', () => {
  it('permits booking in an empty single-stall bay and blocks when occupied', () => {
    const start = Date.parse('2026-12-21T09:00:00.000Z');
    const blockedUntil = Date.parse('2026-12-21T10:15:00.000Z');

    const empty = evaluateBayCapacity([], 'bay_1', 1, start, blockedUntil);
    expect(empty).toEqual({ hasCapacity: true, peakOccupancy: 0, remainingBayCapacity: 1 });

    const full = evaluateBayCapacity([makeAppointment({})], 'bay_1', 1, start, blockedUntil);
    expect(full).toEqual({ hasCapacity: false, peakOccupancy: 1, remainingBayCapacity: 0 });
  });

  it('allows partial overlap in a multi-stall bay and blocks at maxConcurrentVehicles', () => {
    const start = Date.parse('2026-12-21T09:00:00.000Z');
    const blockedUntil = Date.parse('2026-12-21T10:15:00.000Z');

    const oneBooking = [makeAppointment({ id: 'apt_1' })];
    const partial = evaluateBayCapacity(oneBooking, 'bay_1', 2, start, blockedUntil);
    expect(partial).toEqual({ hasCapacity: true, peakOccupancy: 1, remainingBayCapacity: 1 });

    const twoBookings = [
      makeAppointment({ id: 'apt_1', technicianId: 'tech_1' }),
      makeAppointment({ id: 'apt_2', technicianId: 'tech_2' }),
    ];
    const full = evaluateBayCapacity(twoBookings, 'bay_1', 2, start, blockedUntil);
    expect(full).toEqual({ hasCapacity: false, peakOccupancy: 2, remainingBayCapacity: 0 });
  });

  it('processes -1 before +1 at identical timestamps so sequential back-to-back bookings do not double-count', () => {
    // Booking A: 09:00 - 10:15, Booking B: 10:15 - 11:30
    // Candidate: 09:30 - 10:45 overlaps both, but peak concurrency is 1, never 2.
    const bookings = [
      makeAppointment({
        id: 'apt_a',
        startTime: '2026-12-21T09:00:00.000Z',
        endTime: '2026-12-21T10:00:00.000Z',
        blockedUntil: '2026-12-21T10:15:00.000Z',
      }),
      makeAppointment({
        id: 'apt_b',
        startTime: '2026-12-21T10:15:00.000Z',
        endTime: '2026-12-21T11:15:00.000Z',
        blockedUntil: '2026-12-21T11:30:00.000Z',
      }),
    ];

    const result = evaluateBayCapacity(
      bookings,
      'bay_1',
      2,
      Date.parse('2026-12-21T09:30:00.000Z'),
      Date.parse('2026-12-21T10:45:00.000Z'),
    );

    expect(result).toEqual({ hasCapacity: true, peakOccupancy: 1, remainingBayCapacity: 1 });
  });

  it('treats intervals as half-open [startTime, blockedUntil) and ignores CANCELLED or other-bay bookings', () => {
    const bookings = [
      // Ends exactly when candidate starts
      makeAppointment({
        id: 'apt_before',
        startTime: '2026-12-21T08:00:00.000Z',
        endTime: '2026-12-21T08:45:00.000Z',
        blockedUntil: '2026-12-21T09:00:00.000Z',
      }),
      // Starts exactly when candidate ends
      makeAppointment({
        id: 'apt_after',
        startTime: '2026-12-21T10:15:00.000Z',
        endTime: '2026-12-21T11:00:00.000Z',
        blockedUntil: '2026-12-21T11:15:00.000Z',
      }),
      // Cancelled overlap
      makeAppointment({
        id: 'apt_cancelled',
        status: 'CANCELLED',
      }),
      // Other bay overlap
      makeAppointment({
        id: 'apt_other_bay',
        serviceBayId: 'bay_other',
      }),
    ];

    const result = evaluateBayCapacity(
      bookings,
      'bay_1',
      1,
      Date.parse('2026-12-21T09:00:00.000Z'),
      Date.parse('2026-12-21T10:15:00.000Z'),
    );

    expect(result).toEqual({ hasCapacity: true, peakOccupancy: 0, remainingBayCapacity: 1 });
  });
});
