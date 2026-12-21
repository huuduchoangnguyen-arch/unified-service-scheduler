import { describe, expect, it } from 'vitest';
import {
  Appointment,
  Dealership,
  ServiceBay,
  ServiceType,
  Technician,
} from '../contracts/entities';
import { computeAvailability } from './availability-composer';

const londonDealership: Dealership = {
  id: 'dlr_london_west',
  name: 'Keyloop West London',
  address: '140 Great West Rd, London',
  timezone: 'Europe/London',
  slotGranularityMinutes: 30,
  turnaroundBufferMinutes: 15,
};

const evBay: ServiceBay = {
  id: 'bay_ev_north',
  dealershipId: 'dlr_london_west',
  name: 'EV Diagnostic Bay - North',
  maxConcurrentVehicles: 2,
  operatingHours: {
    mon: { open: '08:00', close: '17:00' },
    tue: { open: '08:00', close: '17:00' },
    wed: { open: '08:00', close: '17:00' },
    thu: { open: '08:00', close: '17:00' },
    fri: { open: '08:00', close: '17:00' },
    sat: null,
    sun: null,
  },
  isActive: true,
};

const techSarah: Technician = {
  id: 'tech_sarah_04',
  dealershipId: 'dlr_london_west',
  serviceBayId: 'bay_ev_north',
  fullName: 'Sarah Jenkins',
  qualifications: ['qual_ev_hv', 'qual_general'],
  isActive: true,
};

const hvBatteryService: ServiceType = {
  id: 'svc_hv_battery_check',
  name: 'High-Voltage Battery Check',
  description: 'Full HV diagnostics',
  durationMinutes: 60,
  compatibleVehicleTypes: ['vt_ev', 'vt_hybrid'],
  requiredQualifications: ['qual_ev_hv'],
};

describe('computeAvailability', () => {
  it('enforces bay operating hours, turnaround buffer cutoff, past dates, closed days, and today past-hour omission', () => {
    // Today is Tue 2026-12-22 at 10:10 UTC (Europe/London = GMT+0)
    const now = new Date('2026-12-22T10:10:00.000Z');

    const result = computeAvailability({
      dealership: londonDealership,
      serviceBay: evBay,
      technician: techSarah,
      serviceType: hvBatteryService,
      appointments: [],
      from: '2026-12-21',
      to: '2026-12-27',
      now,
    });

    expect(result.weekTimeBounds).toEqual({ earliestOpen: '08:00', latestClose: '17:00' });
    expect(result.days).toHaveLength(7);

    // Mon 2026-12-21 -> PAST_DATE
    const monday = result.days[0];
    expect(monday.date).toBe('2026-12-21');
    expect(monday.slots).toEqual([]);
    expect(monday.unavailableReason).toBe('PAST_DATE');

    // Tue 2026-12-22 -> omits <= 10:10; first slot is 10:30, last slot is 15:30 (15:30 + 60m + 15m = 16:45 <= 17:00)
    // 16:00 + 60m + 15m = 17:15 > 17:00 -> excluded!
    const tuesday = result.days[1];
    expect(tuesday.slots[0]?.localStartTime).toBe('10:30');
    expect(tuesday.slots[tuesday.slots.length - 1]?.localStartTime).toBe('15:30');
    expect(tuesday.slots.every((s) => s.remainingBayCapacity === 2)).toBe(true);

    // Sat & Sun -> BAY_CLOSED
    expect(result.days[5].unavailableReason).toBe('BAY_CLOSED');
    expect(result.days[6].unavailableReason).toBe('BAY_CLOSED');
  });

  it('intersects bay capacity and technician exclusivity while anonymizing events with isOwnBooking', () => {
    const now = new Date('2026-12-20T12:00:00.000Z');

    const appointments: Appointment[] = [
      // Another customer on same bay, different tech: 09:00 - 10:00 (blocked until 10:15)
      {
        id: 'apt_other_bay',
        customerId: 'cust_other',
        vehicleId: 'veh_other',
        dealershipId: 'dlr_london_west',
        serviceTypeId: 'svc_hv_battery_check',
        serviceBayId: 'bay_ev_north',
        technicianId: 'tech_mark_02',
        startTime: '2026-12-21T09:00:00.000Z',
        endTime: '2026-12-21T10:00:00.000Z',
        blockedUntil: '2026-12-21T10:15:00.000Z',
        status: 'CONFIRMED',
        createdAt: '2026-12-19T12:00:00.000Z',
      },
      // Active customer's own booking on same bay & selected tech: 11:00 - 12:00 (blocked until 12:15)
      {
        id: 'apt_own',
        customerId: 'cust_001',
        vehicleId: 'veh_ev_101',
        dealershipId: 'dlr_london_west',
        serviceTypeId: 'svc_hv_battery_check',
        serviceBayId: 'bay_ev_north',
        technicianId: 'tech_sarah_04',
        startTime: '2026-12-21T11:00:00.000Z',
        endTime: '2026-12-21T12:00:00.000Z',
        blockedUntil: '2026-12-21T12:15:00.000Z',
        status: 'CONFIRMED',
        createdAt: '2026-12-19T12:00:00.000Z',
      },
      // Two other techs fill the bay completely at 14:00 - 15:15
      {
        id: 'apt_full_1',
        customerId: 'cust_other_2',
        vehicleId: 'veh_other_2',
        dealershipId: 'dlr_london_west',
        serviceTypeId: 'svc_hv_battery_check',
        serviceBayId: 'bay_ev_north',
        technicianId: 'tech_mark_02',
        startTime: '2026-12-21T14:00:00.000Z',
        endTime: '2026-12-21T15:00:00.000Z',
        blockedUntil: '2026-12-21T15:15:00.000Z',
        status: 'CONFIRMED',
        createdAt: '2026-12-19T12:00:00.000Z',
      },
      {
        id: 'apt_full_2',
        customerId: 'cust_other_3',
        vehicleId: 'veh_other_3',
        dealershipId: 'dlr_london_west',
        serviceTypeId: 'svc_hv_battery_check',
        serviceBayId: 'bay_ev_north',
        technicianId: 'tech_elena_03',
        startTime: '2026-12-21T14:00:00.000Z',
        endTime: '2026-12-21T15:00:00.000Z',
        blockedUntil: '2026-12-21T15:15:00.000Z',
        status: 'CONFIRMED',
        createdAt: '2026-12-19T12:00:00.000Z',
      },
    ];

    const result = computeAvailability({
      dealership: londonDealership,
      serviceBay: evBay,
      technician: techSarah,
      serviceType: hvBatteryService,
      appointments,
      from: '2026-12-21',
      to: '2026-12-21',
      callerCustomerId: 'cust_001',
      now,
    });

    const monday = result.days[0];
    // Verify anonymized event projections
    expect(monday.events).toHaveLength(4);
    expect(monday.events[0]).toMatchObject({
      scope: 'SERVICE_BAY',
      localStartTime: '09:00',
      localBlockedUntil: '10:15',
      isOwnBooking: false,
      label: 'Bay Stall Occupied',
    });
    expect(monday.events[1]).toMatchObject({
      scope: 'BOTH',
      localStartTime: '11:00',
      localBlockedUntil: '12:15',
      isOwnBooking: true,
      label: 'Your Booking',
    });
    // Ensure zero PII leaked onto event objects
    for (const evt of monday.events) {
      expect('customerId' in evt).toBe(false);
      expect('vehicleId' in evt).toBe(false);
    }

    const slotTimes = monday.slots.map((s) => s.localStartTime);
    // 09:00 is STILL bookable (partial bay capacity = 1, Sarah free)
    const slot0900 = monday.slots.find((s) => s.localStartTime === '09:00');
    expect(slot0900?.remainingBayCapacity).toBe(1);

    // 10:00 (blockedUntil 11:15) overlaps Sarah's 11:00 booking -> excluded!
    expect(slotTimes).not.toContain('10:00');
    expect(slotTimes).not.toContain('11:00');
    expect(slotTimes).not.toContain('12:00');
    // 12:30 is open after Sarah's 12:15 blockedUntil
    expect(slotTimes).toContain('12:30');

    // 13:00 (blockedUntil 14:15), 13:30, 14:00, 14:30, 15:00 all overlap full 2/2 bay 14:00-15:15 -> excluded!
    expect(slotTimes).not.toContain('13:00');
    expect(slotTimes).not.toContain('14:00');
    expect(slotTimes).not.toContain('15:00');
    // 15:30 is open (starts after 15:15 blockedUntil)
    expect(slotTimes).toContain('15:30');
  });

  it('handles spring-forward and fall-back DST transitions without shifting local grid hours', () => {
    const sevenDayBay: ServiceBay = {
      ...evBay,
      operatingHours: {
        mon: { open: '08:00', close: '12:00' },
        tue: { open: '08:00', close: '12:00' },
        wed: { open: '08:00', close: '12:00' },
        thu: { open: '08:00', close: '12:00' },
        fri: { open: '08:00', close: '12:00' },
        sat: { open: '08:00', close: '12:00' },
        sun: { open: '08:00', close: '12:00' },
      },
    };

    // Europe/London springs forward on Sunday 2026-03-29 (GMT+0 -> BST UTC+1)
    const springResult = computeAvailability({
      dealership: londonDealership,
      serviceBay: sevenDayBay,
      technician: techSarah,
      serviceType: hvBatteryService,
      appointments: [],
      from: '2026-03-28',
      to: '2026-03-29',
      now: new Date('2026-03-20T00:00:00.000Z'),
    });

    const satBeforeSpring = springResult.days[0].slots[0];
    const sunSpringForward = springResult.days[1].slots[0];
    expect(satBeforeSpring?.localStartTime).toBe('08:00');
    expect(satBeforeSpring?.startTime).toBe('2026-03-28T08:00:00.000Z');
    expect(sunSpringForward?.localStartTime).toBe('08:00');
    expect(sunSpringForward?.startTime).toBe('2026-03-29T07:00:00.000Z');

    // Europe/London falls back on Sunday 2026-10-25 (BST UTC+1 -> GMT+0)
    const fallResult = computeAvailability({
      dealership: londonDealership,
      serviceBay: sevenDayBay,
      technician: techSarah,
      serviceType: hvBatteryService,
      appointments: [],
      from: '2026-10-24',
      to: '2026-10-25',
      now: new Date('2026-10-20T00:00:00.000Z'),
    });

    const satBeforeFall = fallResult.days[0].slots[0];
    const sunFallBack = fallResult.days[1].slots[0];
    expect(satBeforeFall?.localStartTime).toBe('08:00');
    expect(satBeforeFall?.startTime).toBe('2026-10-24T07:00:00.000Z');
    expect(sunFallBack?.localStartTime).toBe('08:00');
    expect(sunFallBack?.startTime).toBe('2026-10-25T08:00:00.000Z');
  });

  it('marks an open day with zero remaining bookable slots as NO_SLOTS_AVAILABLE', () => {
    const shortDayBay: ServiceBay = {
      ...evBay,
      maxConcurrentVehicles: 1,
      operatingHours: {
        ...evBay.operatingHours,
        mon: { open: '08:00', close: '10:30' },
      },
    };

    const fullDayBooking: Appointment = {
      id: 'apt_blocks_all',
      customerId: 'cust_other',
      vehicleId: 'veh_other',
      dealershipId: londonDealership.id,
      serviceTypeId: hvBatteryService.id,
      serviceBayId: shortDayBay.id,
      technicianId: techSarah.id,
      startTime: '2026-12-21T08:30:00.000Z',
      endTime: '2026-12-21T09:30:00.000Z',
      blockedUntil: '2026-12-21T09:45:00.000Z',
      status: 'CONFIRMED',
      createdAt: '2026-12-20T00:00:00.000Z',
    };

    const result = computeAvailability({
      dealership: londonDealership,
      serviceBay: shortDayBay,
      technician: techSarah,
      serviceType: hvBatteryService,
      appointments: [fullDayBooking],
      from: '2026-12-21',
      to: '2026-12-21',
      now: new Date('2026-12-20T12:00:00.000Z'),
    });

    expect(result.days[0].operatingHours).toEqual({ open: '08:00', close: '10:30' });
    expect(result.days[0].slots).toEqual([]);
    expect(result.days[0].unavailableReason).toBe('NO_SLOTS_AVAILABLE');
  });
});
