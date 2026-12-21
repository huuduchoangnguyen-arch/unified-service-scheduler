import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  ApiErrorResponse,
  AppointmentCard,
  AvailabilityResponse,
  ServiceBayOption,
} from '../contracts/api';
import { HTTP_HEADERS } from '../contracts/constants';
import { Dealership, ServiceType, Technician } from '../contracts/entities';
import { TelemetryEvent, TelemetrySink } from '../contracts/observability';
import { setMockServerTelemetrySink } from './mock-server-telemetry';
import { createTestMockEnvironment } from './server';

const FIXED_NOW = new Date('2026-12-20T12:00:00.000Z'); // Sunday 2026-12-20
const BASE = 'http://localhost/api/v1';

describe('MSW v2 Mock REST API (/api/v1/*)', () => {
  const { store, server } = createTestMockEnvironment(FIXED_NOW);
  const capturedTelemetry: TelemetryEvent[] = [];

  const testSink: TelemetrySink = {
    log: (entry) => capturedTelemetry.push(entry),
    metric: (entry) => capturedTelemetry.push(entry),
  };

  beforeAll(() => {
    server.listen({ onUnhandledRequest: 'error' });
  });

  beforeEach(() => {
    store.reset(FIXED_NOW);
    capturedTelemetry.length = 0;
    setMockServerTelemetrySink(testSink);
  });

  afterEach(() => {
    server.resetHandlers();
  });

  afterAll(() => {
    setMockServerTelemetrySink(null);
    server.close();
  });

  it('serves bootstrap catalogs and self-contained AppointmentCards sorted chronologically', async () => {
    const corrId = 'corr-bootstrap-1';
    const custRes = await fetch(`${BASE}/customers`, {
      headers: { [HTTP_HEADERS.CORRELATION_ID]: corrId },
    });
    expect(custRes.status).toBe(200);
    expect(custRes.headers.get(HTTP_HEADERS.CORRELATION_ID)).toBe(corrId);

    const aptRes = await fetch(`${BASE}/appointments?customerId=cust_001`);
    expect(aptRes.status).toBe(200);
    const cards = (await aptRes.json()) as AppointmentCard[];
    // Alex has 1 past + 2 upcoming seeded appointments
    expect(cards).toHaveLength(3);
    expect(cards[0].startTime < cards[1].startTime).toBe(true);
    expect(cards[1].startTime < cards[2].startTime).toBe(true);
    expect(cards[1]).toMatchObject({
      status: 'CONFIRMED',
      localDate: '2026-12-21',
      localStartTime: '11:00',
      localEndTime: '12:00',
      vehicle: {
        id: 'veh_ev_101',
        label: '2024 Hyundai IONIQ 5',
        licensePlate: 'LD24 EVX',
        vehicleTypeCode: 'EV',
      },
      dealership: {
        id: 'dlr_london_west',
        address: '140 Great West Rd, Brentford, London TW8 9BW',
      },
    });

    // Priya (cust_002) has 0 appointments to verify empty state
    const emptyRes = await fetch(`${BASE}/appointments?customerId=cust_002`);
    expect(await emptyRes.json()).toEqual([]);
  });

  it('filters compatible services, searches dealerships by name only, and annotates bays with qualifiedTechnicianCount', async () => {
    const evServicesRes = await fetch(`${BASE}/service-types?vehicleTypeId=vt_ev`);
    const evServices = (await evServicesRes.json()) as ServiceType[];
    expect(evServices.some((s) => s.id === 'svc_hv_battery_check')).toBe(true);
    expect(evServices.some((s) => s.id === 'svc_oil_change')).toBe(false);

    // Name-only search: matches dealership.name ("West London"), does NOT match dealership.address ("Brentford")
    const byNameRes = await fetch(`${BASE}/dealerships?q=west%20london`);
    const byName = (await byNameRes.json()) as Dealership[];
    expect(byName).toHaveLength(1);
    expect(byName[0].id).toBe('dlr_london_west');

    const byAddressRes = await fetch(`${BASE}/dealerships?q=Brentford`);
    const byAddress = (await byAddressRes.json()) as Dealership[];
    expect(byAddress).toHaveLength(0);

    // Bays annotated with qualifiedTechnicianCount for HV Battery Check
    const baysRes = await fetch(
      `${BASE}/dealerships/dlr_london_west/service-bays?serviceTypeId=svc_hv_battery_check`,
    );
    const bays = (await baysRes.json()) as ServiceBayOption[];
    const evNorth = bays.find((b) => b.id === 'bay_ev_north');
    const expressWest = bays.find((b) => b.id === 'bay_express_west');
    expect(evNorth?.qualifiedTechnicianCount).toBe(2);
    expect(expressWest?.qualifiedTechnicianCount).toBe(0);

    // Technicians strictly scoped to bay and required qualifications
    const techRes = await fetch(
      `${BASE}/service-bays/bay_ev_north/technicians?serviceTypeId=svc_hv_battery_check&q=Sarah`,
    );
    const techs = (await techRes.json()) as Technician[];
    expect(techs.map((t) => t.id)).toEqual(['tech_sarah_04']);

    // Verify route-only server logging (no "?q=Sarah" leaked into logs)
    const techLog = capturedTelemetry.find(
      (e) => e.kind === 'log' && e.event === 'TECHNICIANS_FETCHED',
    );
    expect(techLog && techLog.kind === 'log' ? techLog.route : '').toBe(
      'GET /api/v1/service-bays/:serviceBayId/technicians',
    );
    expect(JSON.stringify(capturedTelemetry)).not.toContain('?q=Sarah');
  });

  it('computes weekly availability with X-Demo-Customer-Id anonymization and handles atomic POST + Idempotency + 409', async () => {
    // 1. Check availability for Mon 2026-12-21..Sun 2026-12-27 as cust_001
    const availRes = await fetch(
      `${BASE}/availability?dealershipId=dlr_london_west&serviceTypeId=svc_hv_battery_check&serviceBayId=bay_ev_north&technicianId=tech_sarah_04&from=2026-12-21&to=2026-12-27`,
      { headers: { [HTTP_HEADERS.DEMO_CUSTOMER_ID]: 'cust_001' } },
    );
    expect(availRes.status).toBe(200);
    const avail = (await availRes.json()) as AvailabilityResponse;
    const monday = avail.days[0];
    expect(monday.date).toBe('2026-12-21');
    // Marcus (09:00) is "Bay Stall Occupied" and Alex (11:00) is "Your Booking"
    expect(monday.events.find((e) => e.localStartTime === '09:00')).toMatchObject({
      isOwnBooking: false,
      label: 'Bay Stall Occupied',
    });
    expect(monday.events.find((e) => e.localStartTime === '11:00')).toMatchObject({
      isOwnBooking: true,
      label: 'Your Booking',
    });

    // 09:00 is still bookable for Sarah (1 stall remaining out of 2)
    const targetSlot = monday.slots.find((s) => s.localStartTime === '09:00');
    expect(targetSlot?.remainingBayCapacity).toBe(1);

    // 2. Create appointment at 09:00 with Idempotency-Key
    const idempotencyKey = 'idem-booking-001';
    const correlationId = 'corr-booking-001';
    const body = {
      customerId: 'cust_001',
      vehicleId: 'veh_ev_101',
      dealershipId: 'dlr_london_west',
      serviceTypeId: 'svc_hv_battery_check',
      serviceBayId: 'bay_ev_north',
      technicianId: 'tech_sarah_04',
      startTime: targetSlot!.startTime,
    };

    const createRes = await fetch(`${BASE}/appointments`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        [HTTP_HEADERS.IDEMPOTENCY_KEY]: idempotencyKey,
        [HTTP_HEADERS.CORRELATION_ID]: correlationId,
      },
      body: JSON.stringify(body),
    });
    expect(createRes.status).toBe(201);
    expect(createRes.headers.get(HTTP_HEADERS.IDEMPOTENCY_REPLAYED)).toBeNull();
    const createdCard = (await createRes.json()) as AppointmentCard;
    expect(createdCard.localDate).toBe('2026-12-21');
    expect(createdCard.localStartTime).toBe('09:00');
    expect(createdCard.localEndTime).toBe('10:00');

    // 3. Replay identical Idempotency-Key -> 201 + X-Idempotency-Replayed: true (same ID, no duplicate)
    const replayRes = await fetch(`${BASE}/appointments`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        [HTTP_HEADERS.IDEMPOTENCY_KEY]: idempotencyKey,
        [HTTP_HEADERS.CORRELATION_ID]: correlationId,
      },
      body: JSON.stringify(body),
    });
    expect(replayRes.status).toBe(201);
    expect(replayRes.headers.get(HTTP_HEADERS.IDEMPOTENCY_REPLAYED)).toBe('true');
    const replayedCard = (await replayRes.json()) as AppointmentCard;
    expect(replayedCard.id).toBe(createdCard.id);

    // 4. New Idempotency-Key for same slot -> 409 Conflict (BOTH: bay now 2/2 AND Sarah booked!)
    const conflictRes = await fetch(`${BASE}/appointments`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        [HTTP_HEADERS.IDEMPOTENCY_KEY]: 'idem-booking-002',
        [HTTP_HEADERS.CORRELATION_ID]: 'corr-conflict-002',
      },
      body: JSON.stringify(body),
    });
    expect(conflictRes.status).toBe(409);
    const conflictErr = (await conflictRes.json()) as ApiErrorResponse;
    expect(conflictErr).toMatchObject({
      code: 'SLOT_UNAVAILABLE',
      correlationId: 'corr-conflict-002',
      details: { conflictSource: 'BOTH' },
    });

    // 5. Availability immediately reflects newly booked 09:00 slot (now gone from slots[])
    const refreshedAvailRes = await fetch(
      `${BASE}/availability?dealershipId=dlr_london_west&serviceTypeId=svc_hv_battery_check&serviceBayId=bay_ev_north&technicianId=tech_sarah_04&from=2026-12-21&to=2026-12-21`,
      { headers: { [HTTP_HEADERS.DEMO_CUSTOMER_ID]: 'cust_001' } },
    );
    const refreshedAvail = (await refreshedAvailRes.json()) as AvailabilityResponse;
    expect(refreshedAvail.days[0].slots.some((s) => s.localStartTime === '09:00')).toBe(false);
  });

  it('reflects intersecting unknown-user bookings on a 3-stall bay (partial remaining capacity vs full block)', async () => {
    // bay_ev_hub_central has maxConcurrentVehicles: 3
    // Mon 2026-12-21:
    //  - 09:00-10:15 (Raj) & 09:30-10:45 (Lucas) intersect -> 2/3 occupied, 1/3 left for Nina at 09:00 & 09:30
    //  - 13:00-14:15 (Raj), 13:30-14:45 (Lucas), 13:30-14:45 (Nina) -> 3/3 full capacity & Nina busy
    const availRes = await fetch(
      `${BASE}/availability?dealershipId=dlr_london_west&serviceTypeId=svc_hv_battery_check&serviceBayId=bay_ev_hub_central&technicianId=tech_nina_13&from=2026-12-21&to=2026-12-21`,
      { headers: { [HTTP_HEADERS.DEMO_CUSTOMER_ID]: 'cust_001' } },
    );
    expect(availRes.status).toBe(200);
    const avail = (await availRes.json()) as AvailabilityResponse;
    const monday = avail.days[0];

    expect(avail.maxConcurrentVehicles).toBe(3);
    expect(monday.events).toHaveLength(5);
    expect(monday.events.every((e) => !e.isOwnBooking)).toBe(true);

    // 09:00 and 09:30 remain bookable for Nina with 1 of 3 stalls remaining during the 2-way overlap
    expect(monday.slots.find((s) => s.localStartTime === '09:00')?.remainingBayCapacity).toBe(1);
    expect(monday.slots.find((s) => s.localStartTime === '09:30')?.remainingBayCapacity).toBe(1);

    // 13:00 and 13:30 are completely unavailable during the 3-way intersection
    expect(monday.slots.some((s) => s.localStartTime === '13:00')).toBe(false);
    expect(monday.slots.some((s) => s.localStartTime === '13:30')).toBe(false);
  });

  it('enforces multi-qualification filtering, NO_SLOTS_AVAILABLE on fully-booked open days, and America/New_York timezone', async () => {
    // 1. Multi-qualification AND filter: Comprehensive Brake Service requires qual_general + qual_brake_tire.
    // On bay_ev_north: Sarah holds both (included); Liam holds only qual_ev_hv + qual_brake_tire (excluded!).
    const brakeTechsRes = await fetch(
      `${BASE}/service-bays/bay_ev_north/technicians?serviceTypeId=svc_brake_inspection`,
    );
    const brakeTechs = (await brakeTechsRes.json()) as Technician[];
    expect(brakeTechs.map((t) => t.id)).toEqual(['tech_sarah_04']);

    // 2. Open day with 0 slots (NO_SLOTS_AVAILABLE) on bay_precision_south on Mon 2026-12-21
    const fullDayRes = await fetch(
      `${BASE}/availability?dealershipId=dlr_london_west&serviceTypeId=svc_hv_battery_check&serviceBayId=bay_precision_south&technicianId=tech_oliver_07&from=2026-12-21&to=2026-12-22`,
    );
    const fullDayAvail = (await fullDayRes.json()) as AvailabilityResponse;
    expect(fullDayAvail.days[0].operatingHours).not.toBeNull();
    expect(fullDayAvail.days[0].slots).toEqual([]);
    expect(fullDayAvail.days[0].unavailableReason).toBe('NO_SLOTS_AVAILABLE');
    expect(fullDayAvail.days[1].slots.length).toBeGreaterThan(0);

    // 3. Multi-timezone (America/New_York) availability at Keyloop Midtown Manhattan
    const nycRes = await fetch(
      `${BASE}/availability?dealershipId=dlr_nyc_midtown&serviceTypeId=svc_hv_battery_check&serviceBayId=bay_nyc_express&technicianId=tech_jordan_11&from=2026-12-21&to=2026-12-21`,
    );
    const nycAvail = (await nycRes.json()) as AvailabilityResponse;
    expect(nycAvail.timezone).toBe('America/New_York');
    // 09:00 EST = 14:00 UTC in December
    const nyc0900 = nycAvail.days[0].slots.find((s) => s.localStartTime === '09:00');
    expect(nyc0900?.startTime).toBe('2026-12-21T14:00:00.000Z');
    expect(nyc0900?.remainingBayCapacity).toBe(1); // Samira occupied 1 of 2 stalls at 09:00 EST
  });
});
