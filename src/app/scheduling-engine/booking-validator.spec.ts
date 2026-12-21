import { describe, expect, it } from 'vitest';
import { CreateAppointmentRequest } from '../contracts/api';
import {
  Appointment,
  Customer,
  Dealership,
  ServiceBay,
  ServiceType,
  Technician,
  Vehicle,
} from '../contracts/entities';
import { validateAndCheckConflict } from './booking-validator';

const customer: Customer = {
  id: 'cust_001',
  fullName: 'Alex Nguyen',
  email: 'alex@example.com',
  phone: '+44 7700 900001',
};

const evVehicle: Vehicle = {
  id: 'veh_ev_101',
  customerId: 'cust_001',
  vehicleTypeId: 'vt_ev',
  purchasedAtDealershipId: 'dlr_london_west',
  vin: 'KM8K33AG8RU000101',
  make: 'Hyundai',
  model: 'IONIQ 5',
  year: 2024,
  licensePlate: 'LD24 EVX',
};

const dealership: Dealership = {
  id: 'dlr_london_west',
  name: 'Keyloop West London',
  address: '140 Great West Rd, London',
  timezone: 'Europe/London',
  slotGranularityMinutes: 30,
  turnaroundBufferMinutes: 15,
};

const serviceBay: ServiceBay = {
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

const technician: Technician = {
  id: 'tech_sarah_04',
  dealershipId: 'dlr_london_west',
  serviceBayId: 'bay_ev_north',
  fullName: 'Sarah Jenkins',
  qualifications: ['qual_ev_hv', 'qual_general'],
  isActive: true,
};

const serviceType: ServiceType = {
  id: 'svc_hv_battery_check',
  name: 'High-Voltage Battery Check',
  description: 'Full HV diagnostics',
  durationMinutes: 60,
  compatibleVehicleTypes: ['vt_ev', 'vt_hybrid'],
  requiredQualifications: ['qual_ev_hv'],
};

const baseRequest: CreateAppointmentRequest = {
  customerId: customer.id,
  vehicleId: evVehicle.id,
  dealershipId: dealership.id,
  serviceTypeId: serviceType.id,
  serviceBayId: serviceBay.id,
  technicianId: technician.id,
  startTime: '2026-12-21T09:00:00.000Z',
};

const now = new Date('2026-12-20T12:00:00.000Z');

describe('validateAndCheckConflict', () => {
  it('succeeds and computes authoritative endTime, blockedUntil, and local display times', () => {
    const verdict = validateAndCheckConflict({
      request: baseRequest,
      customer,
      vehicle: evVehicle,
      dealership,
      serviceType,
      serviceBay,
      technician,
      appointments: [],
      now,
    });

    expect(verdict).toEqual({
      ok: true,
      startTime: '2026-12-21T09:00:00.000Z',
      endTime: '2026-12-21T10:00:00.000Z',
      blockedUntil: '2026-12-21T10:15:00.000Z',
      localDate: '2026-12-21',
      localStartTime: '09:00',
      localEndTime: '10:00',
    });
  });

  it('returns 404 RESOURCE_NOT_FOUND when a required entity is missing or vehicle is owned by another customer', () => {
    const missingTech = validateAndCheckConflict({
      request: baseRequest,
      customer,
      vehicle: evVehicle,
      dealership,
      serviceType,
      serviceBay,
      technician: undefined,
      appointments: [],
      now,
    });
    expect(missingTech).toMatchObject({ ok: false, httpStatus: 404, code: 'RESOURCE_NOT_FOUND' });

    const wrongOwner = validateAndCheckConflict({
      request: baseRequest,
      customer,
      vehicle: { ...evVehicle, customerId: 'cust_other' },
      dealership,
      serviceType,
      serviceBay,
      technician,
      appointments: [],
      now,
    });
    expect(wrongOwner).toMatchObject({ ok: false, httpStatus: 404, code: 'RESOURCE_NOT_FOUND' });
  });

  it('returns 400 domain errors for dealership mismatch, invalid bay-tech pair, incompatible service, and unqualified tech', () => {
    expect(
      validateAndCheckConflict({
        request: baseRequest,
        customer,
        vehicle: evVehicle,
        dealership,
        serviceType,
        serviceBay: { ...serviceBay, dealershipId: 'dlr_other' },
        technician,
        appointments: [],
        now,
      }),
    ).toMatchObject({ ok: false, httpStatus: 400, code: 'DEALERSHIP_MISMATCH' });

    expect(
      validateAndCheckConflict({
        request: baseRequest,
        customer,
        vehicle: evVehicle,
        dealership,
        serviceType,
        serviceBay,
        technician: { ...technician, serviceBayId: 'bay_other' },
        appointments: [],
        now,
      }),
    ).toMatchObject({ ok: false, httpStatus: 400, code: 'INVALID_BAY_TECHNICIAN_PAIR' });

    expect(
      validateAndCheckConflict({
        request: baseRequest,
        customer,
        vehicle: { ...evVehicle, vehicleTypeId: 'vt_ice' },
        dealership,
        serviceType,
        serviceBay,
        technician,
        appointments: [],
        now,
      }),
    ).toMatchObject({ ok: false, httpStatus: 400, code: 'INCOMPATIBLE_SERVICE' });

    expect(
      validateAndCheckConflict({
        request: baseRequest,
        customer,
        vehicle: evVehicle,
        dealership,
        serviceType,
        serviceBay,
        technician: { ...technician, qualifications: ['qual_general'] },
        appointments: [],
        now,
      }),
    ).toMatchObject({ ok: false, httpStatus: 400, code: 'UNQUALIFIED_TECHNICIAN' });
  });

  it('returns 400 INVALID_SLOT for past slots, misaligned granularity, closed bay days, and buffer overflow', () => {
    const cases = [
      '2026-12-20T09:00:00.000Z', // past
      '2026-12-21T09:15:00.000Z', // misaligned with 30m granularity
      '2026-12-26T09:00:00.000Z', // Saturday bay closed
      '2026-12-21T16:00:00.000Z', // 16:00 + 60m + 15m = 17:15 > 17:00 close
    ];

    for (const startTime of cases) {
      expect(
        validateAndCheckConflict({
          request: { ...baseRequest, startTime },
          customer,
          vehicle: evVehicle,
          dealership,
          serviceType,
          serviceBay,
          technician,
          appointments: [],
          now,
        }),
      ).toMatchObject({ ok: false, httpStatus: 400, code: 'INVALID_SLOT' });
    }
  });

  it('returns 409 SLOT_UNAVAILABLE with exact conflictSource (SERVICE_BAY_CAPACITY_FULL, TECHNICIAN_UNAVAILABLE, BOTH)', () => {
    const existingApt = (id: string, techId: string): Appointment => ({
      id,
      customerId: 'cust_other',
      vehicleId: 'veh_other',
      dealershipId: dealership.id,
      serviceTypeId: serviceType.id,
      serviceBayId: serviceBay.id,
      technicianId: techId,
      startTime: '2026-12-21T09:00:00.000Z',
      endTime: '2026-12-21T10:00:00.000Z',
      blockedUntil: '2026-12-21T10:15:00.000Z',
      status: 'CONFIRMED',
      createdAt: '2026-12-19T12:00:00.000Z',
    });

    // Only technician busy (bay has capacity 2, only 1 occupied)
    expect(
      validateAndCheckConflict({
        request: baseRequest,
        customer,
        vehicle: evVehicle,
        dealership,
        serviceType,
        serviceBay,
        technician,
        appointments: [existingApt('a1', technician.id)],
        now,
      }),
    ).toMatchObject({
      ok: false,
      httpStatus: 409,
      code: 'SLOT_UNAVAILABLE',
      details: { conflictSource: 'TECHNICIAN_UNAVAILABLE' },
    });

    // Only bay full (2 other technicians occupy both stalls)
    expect(
      validateAndCheckConflict({
        request: baseRequest,
        customer,
        vehicle: evVehicle,
        dealership,
        serviceType,
        serviceBay,
        technician,
        appointments: [existingApt('a1', 'tech_other_1'), existingApt('a2', 'tech_other_2')],
        now,
      }),
    ).toMatchObject({
      ok: false,
      httpStatus: 409,
      code: 'SLOT_UNAVAILABLE',
      details: { conflictSource: 'SERVICE_BAY_CAPACITY_FULL' },
    });

    // Both bay full and selected technician booked
    expect(
      validateAndCheckConflict({
        request: baseRequest,
        customer,
        vehicle: evVehicle,
        dealership,
        serviceType,
        serviceBay,
        technician,
        appointments: [existingApt('a1', technician.id), existingApt('a2', 'tech_other_2')],
        now,
      }),
    ).toMatchObject({
      ok: false,
      httpStatus: 409,
      code: 'SLOT_UNAVAILABLE',
      details: { conflictSource: 'BOTH' },
    });
  });

  it('enforces multi-qualification AND subset matching (rejects technician holding only 1 of 2 required qualifications)', () => {
    const multiQualService: ServiceType = {
      ...serviceType,
      id: 'svc_brake_inspection',
      name: 'Comprehensive Brake Service',
      requiredQualifications: ['qual_general', 'qual_brake_tire'],
    };

    const partialTech: Technician = {
      ...technician,
      qualifications: ['qual_ev_hv', 'qual_brake_tire'], // missing qual_general
    };
    const fullyQualifiedTech: Technician = {
      ...technician,
      qualifications: ['qual_ev_hv', 'qual_general', 'qual_brake_tire'],
    };

    expect(
      validateAndCheckConflict({
        request: baseRequest,
        customer,
        vehicle: evVehicle,
        dealership,
        serviceType: multiQualService,
        serviceBay,
        technician: partialTech,
        appointments: [],
        now,
      }),
    ).toMatchObject({ ok: false, httpStatus: 400, code: 'UNQUALIFIED_TECHNICIAN' });

    expect(
      validateAndCheckConflict({
        request: baseRequest,
        customer,
        vehicle: evVehicle,
        dealership,
        serviceType: multiQualService,
        serviceBay,
        technician: fullyQualifiedTech,
        appointments: [],
        now,
      }),
    ).toMatchObject({ ok: true });
  });
});
