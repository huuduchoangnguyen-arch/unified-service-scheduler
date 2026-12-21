import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { http, HttpResponse } from 'msw';
import { firstValueFrom } from 'rxjs';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { TelemetryEvent, TelemetrySink } from '../../contracts/observability';
import { TELEMETRY_SINK } from '../../contracts/tokens';
import { createTestMockEnvironment } from '../../mocks/server';
import { SchedulerApiService } from '../api/scheduler-api.service';
import { observabilityInterceptor } from '../observability/observability.interceptor';
import { BookingStore } from './booking.store';
import { ReferenceCatalogStore } from './reference-catalog.store';

const FIXED_NOW = new Date('2026-12-20T12:00:00.000Z');

describe('ReferenceCatalogStore & BookingStore (Section 4.3 Matrix + MSW v2)', () => {
  const { store: mockStore, server } = createTestMockEnvironment(FIXED_NOW);
  const telemetry: TelemetryEvent[] = [];
  const sink: TelemetrySink = {
    log: (e) => telemetry.push(e),
    metric: (e) => telemetry.push(e),
  };

  let catalogs: ReferenceCatalogStore;
  let booking: BookingStore;
  let api: SchedulerApiService;

  beforeAll(() => {
    server.listen({ onUnhandledRequest: 'error' });
  });

  beforeEach(() => {
    mockStore.reset(FIXED_NOW);
    telemetry.length = 0;

    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([observabilityInterceptor])),
        { provide: TELEMETRY_SINK, useValue: sink },
      ],
    });

    catalogs = TestBed.inject(ReferenceCatalogStore);
    booking = TestBed.inject(BookingStore);
    api = TestBed.inject(SchedulerApiService);
  });

  afterEach(() => {
    server.resetHandlers();
  });

  afterAll(() => {
    server.close();
  });

  it('defers vehicle-types and qualification-types until Page 1 while bootstrapping customers fast', async () => {
    await catalogs.ensureCustomersLoaded();
    expect(catalogs.customersLoaded()).toBe(true);
    expect(catalogs.activeCustomerId()).toBe('cust_001');
    expect(catalogs.bookingCatalogsLoaded()).toBe(false);

    await catalogs.ensureBookingCatalogsLoaded();
    expect(catalogs.bookingCatalogsLoaded()).toBe(true);
    expect(catalogs.getVehicleTypeCode('vt_ev')).toBe('EV');
    expect(catalogs.getQualificationName('qual_ev_hv')).toBe('High-Voltage EV Certified');
  });

  it('enforces strict gating, staged purchasedAtDealershipId, cascade resets, and Idempotency-Key regeneration', async () => {
    await catalogs.ensureCustomersLoaded();
    const vehicles = await firstValueFrom(api.getCustomerVehicles('cust_001'));
    const evVehicle = vehicles.find((v) => v.id === 'veh_ev_101')!;
    const hybridNoDealer = vehicles.find((v) => v.id === 'veh_hybrid_103')!;

    const evServices = await firstValueFrom(api.getServiceTypes('vt_ev'));
    const hvService = evServices.find((s) => s.id === 'svc_hv_battery_check')!;
    const tireService = evServices.find((s) => s.id === 'svc_tire_rotation')!;

    const dealerships = await firstValueFrom(api.searchDealerships());
    const londonWest = dealerships.find((d) => d.id === 'dlr_london_west')!;
    const manchester = dealerships.find((d) => d.id === 'dlr_manchester_central')!;

    const bays = await firstValueFrom(
      api.getDealershipServiceBays(londonWest.id, { serviceTypeId: hvService.id }),
    );
    const evNorth = bays.find((b) => b.id === 'bay_ev_north')!;
    const expressZeroQual = bays.find((b) => b.id === 'bay_express_west')!;

    const techs = await firstValueFrom(
      api.getServiceBayTechnicians(evNorth.id, hvService.id),
    );
    const sarah = techs.find((t) => t.id === 'tech_sarah_04')!;

    // 1. Select EV vehicle -> stages purchasedAtDealershipId
    booking.selectVehicle(evVehicle);
    expect(booking.stagedDealershipId()).toBe('dlr_london_west');
    expect(booking.canProceedToSchedule()).toBe(false);

    // 2. Select ServiceType -> unlocks Page 2
    const keyBeforeService = booking.idempotencyKey();
    booking.selectServiceType(hvService);
    expect(booking.canProceedToSchedule()).toBe(true);
    expect(booking.idempotencyKey()).not.toBe(keyBeforeService);

    // 3. Dealership pre-fill unlocks ServiceBay only (Tech & Grid stay gated)
    expect(booking.isServiceBayEnabled()).toBe(false);
    booking.selectDealership(londonWest, { isAutoPrefill: true });
    expect(booking.isServiceBayEnabled()).toBe(true);
    expect(booking.isTechnicianEnabled()).toBe(false);
    expect(booking.isWeeklyGridUnlocked()).toBe(false);
    expect(booking.nextRequiredScheduleInput()).toBe('serviceBay');

    // 4. Rejects 0-qualified bay defensively
    booking.selectServiceBay(expressZeroQual);
    expect(booking.selectedServiceBay()).toBeNull();

    // 5. Select eligible bay -> unlocks Technician; Grid still gated
    booking.selectServiceBay(evNorth);
    expect(booking.isTechnicianEnabled()).toBe(true);
    expect(booking.isWeeklyGridUnlocked()).toBe(false);
    expect(booking.nextRequiredScheduleInput()).toBe('technician');

    // 6. Select technician -> unlocks Weekly Grid
    booking.selectTechnician(sarah);
    expect(booking.isWeeklyGridUnlocked()).toBe(true);
    expect(booking.nextRequiredScheduleInput()).toBe('ready');

    // 7. Select a slot -> unlocks Page 3 Review
    booking.selectSlot(
      {
        startTime: '2026-12-21T09:00:00.000Z',
        endTime: '2026-12-21T10:00:00.000Z',
        localStartTime: '09:00',
        localEndTime: '10:00',
        remainingBayCapacity: 1,
      },
      '2026-12-21',
    );
    expect(booking.canProceedToReview()).toBe(true);

    // 8. Changing ServiceType keeps Dealership but clears Bay, Tech, Slot (Section 4.3)
    booking.selectServiceType(tireService);
    expect(booking.selectedDealership()?.id).toBe(londonWest.id);
    expect(booking.selectedServiceBay()).toBeNull();
    expect(booking.selectedTechnician()).toBeNull();
    expect(booking.selectedSlot()).toBeNull();

    // 9. Changing Dealership clears Bay, Tech, Slot
    booking.selectServiceBay(evNorth);
    booking.selectDealership(manchester);
    expect(booking.selectedServiceBay()).toBeNull();
    expect(booking.isTechnicianEnabled()).toBe(false);

    // 10. Switching to vehicle with purchasedAtDealershipId: null stages null and clears Dealership
    booking.selectVehicle(hybridNoDealer);
    expect(booking.stagedDealershipId()).toBeNull();
    expect(booking.selectedDealership()).toBeNull();
    expect(booking.selectedServiceType()).toBeNull();
  });

  it('handles 201 confirmation and 409 conflict recovery with shared correlation ID', async () => {
    await catalogs.ensureCustomersLoaded();
    const vehicles = await firstValueFrom(api.getCustomerVehicles('cust_001'));
    const evVehicle = vehicles.find((v) => v.id === 'veh_ev_101')!;
    const hvService = (await firstValueFrom(api.getServiceTypes('vt_ev'))).find(
      (s) => s.id === 'svc_hv_battery_check',
    )!;
    const londonWest = (await firstValueFrom(api.searchDealerships('West London')))[0];
    const evNorth = (
      await firstValueFrom(
        api.getDealershipServiceBays(londonWest.id, { serviceTypeId: hvService.id }),
      )
    ).find((b) => b.id === 'bay_ev_north')!;
    const sarah = (
      await firstValueFrom(api.getServiceBayTechnicians(evNorth.id, hvService.id))
    ).find((t) => t.id === 'tech_sarah_04')!;

    const avail = await firstValueFrom(
      api.getAvailability(
        {
          dealershipId: londonWest.id,
          serviceTypeId: hvService.id,
          serviceBayId: evNorth.id,
          technicianId: sarah.id,
          from: '2026-12-21',
          to: '2026-12-27',
        },
        'cust_001',
      ),
    );
    const slot0900 = avail.days[0].slots.find((s) => s.localStartTime === '09:00')!;

    // Populate draft and confirm -> 201 Created
    booking.selectVehicle(evVehicle);
    booking.selectServiceType(hvService);
    booking.selectDealership(londonWest, { isAutoPrefill: true });
    booking.selectServiceBay(evNorth);
    booking.selectTechnician(sarah);
    booking.selectSlot(slot0900, '2026-12-21');

    const keyBeforeConfirm = booking.idempotencyKey();
    const outcome = await booking.confirmBooking();
    expect(outcome.status).toBe('confirmed');
    expect(booking.selectedVehicle()).toBeNull(); // draft cleared
    expect(booking.idempotencyKey()).not.toBe(keyBeforeConfirm);

    // Attempt to book the exact same now-taken slot with a fresh draft -> 409 Conflict!
    booking.selectVehicle(evVehicle);
    booking.selectServiceType(hvService);
    booking.selectDealership(londonWest, { isAutoPrefill: true });
    booking.selectServiceBay(evNorth);
    booking.selectTechnician(sarah);
    booking.selectSlot(slot0900, '2026-12-21');

    const keyBeforeConflict = booking.idempotencyKey();
    const conflictOutcome = await booking.confirmBooking();
    expect(conflictOutcome.status).toBe('conflict');

    // Preserves Page 1 & resource choices, clears ONLY slot, regenerates Idempotency-Key
    expect(booking.selectedVehicle()?.id).toBe(evVehicle.id);
    expect(booking.selectedServiceType()?.id).toBe(hvService.id);
    expect(booking.selectedDealership()?.id).toBe(londonWest.id);
    expect(booking.selectedServiceBay()?.id).toBe(evNorth.id);
    expect(booking.selectedTechnician()?.id).toBe(sarah.id);
    expect(booking.selectedSlot()).toBeNull();
    expect(booking.idempotencyKey()).not.toBe(keyBeforeConflict);

    expect(booking.conflictBanner()).not.toBeNull();
    if (conflictOutcome.status === 'conflict') {
      expect(booking.consumePendingAvailabilityCorrelationId()).toBe(conflictOutcome.correlationId);
      expect(booking.consumePendingAvailabilityCorrelationId()).toBeUndefined();
    }
  });

  it('handles week navigation slot clearing, slot-change Idempotency-Key regeneration, 500 error retry safety, and UX telemetry metrics', async () => {
    await catalogs.ensureCustomersLoaded();
    const vehicles = await firstValueFrom(api.getCustomerVehicles('cust_001'));
    const evVehicle = vehicles.find((v) => v.id === 'veh_ev_101')!;
    const iceVehicle = vehicles.find((v) => v.id === 'veh_ice_102')!;
    const hvService = (await firstValueFrom(api.getServiceTypes('vt_ev'))).find(
      (s) => s.id === 'svc_hv_battery_check',
    )!;
    const londonWest = (await firstValueFrom(api.searchDealerships('West London')))[0];
    const evNorth = (
      await firstValueFrom(
        api.getDealershipServiceBays(londonWest.id, { serviceTypeId: hvService.id }),
      )
    ).find((b) => b.id === 'bay_ev_north')!;
    const sarah = (
      await firstValueFrom(api.getServiceBayTechnicians(evNorth.id, hvService.id))
    ).find((t) => t.id === 'tech_sarah_04')!;

    booking.startNewBooking();
    booking.selectVehicle(evVehicle);
    booking.selectServiceType(hvService);
    booking.selectDealership(londonWest, { isAutoPrefill: true });
    booking.selectServiceBay(evNorth);
    booking.selectTechnician(sarah);

    // 1. Selecting a slot and changing to another slot regenerates Idempotency-Key with 0 HTTP calls
    booking.setActiveWeekFrom('2026-12-21');
    booking.selectSlot(
      {
        startTime: '2026-12-21T09:00:00.000Z',
        endTime: '2026-12-21T10:00:00.000Z',
        localStartTime: '09:00',
        localEndTime: '10:00',
        remainingBayCapacity: 1,
      },
      '2026-12-21',
    );
    const keyAfterSlot1 = booking.idempotencyKey();
    const httpCountBefore = telemetry.filter(
      (e) => e.kind === 'log' && e.event === 'HTTP_REQUEST_COMPLETED',
    ).length;

    booking.selectSlot(
      {
        startTime: '2026-12-21T12:30:00.000Z',
        endTime: '2026-12-21T13:30:00.000Z',
        localStartTime: '12:30',
        localEndTime: '13:30',
        remainingBayCapacity: 2,
      },
      '2026-12-21',
    );
    expect(booking.idempotencyKey()).not.toBe(keyAfterSlot1);
    const httpCountAfter = telemetry.filter(
      (e) => e.kind === 'log' && e.event === 'HTTP_REQUEST_COMPLETED',
    ).length;
    expect(httpCountAfter).toBe(httpCountBefore);

    // 2. Navigating to another week preserves Dealership/Bay/Tech and clears selectedSlot outside the active week
    const keyBeforeWeekShift = booking.idempotencyKey();
    booking.setActiveWeekFrom('2026-12-28');
    expect(booking.selectedDealership()?.id).toBe(londonWest.id);
    expect(booking.selectedServiceBay()?.id).toBe(evNorth.id);
    expect(booking.selectedTechnician()?.id).toBe(sarah.id);
    expect(booking.selectedSlot()).toBeNull();
    expect(booking.idempotencyKey()).toBe(keyBeforeWeekShift);

    // 3. Server 500 on confirmBooking preserves draft AND keeps identical Idempotency-Key for safe retry
    booking.setActiveWeekFrom('2026-12-21');
    booking.selectSlot(
      {
        startTime: '2026-12-21T12:30:00.000Z',
        endTime: '2026-12-21T13:30:00.000Z',
        localStartTime: '12:30',
        localEndTime: '13:30',
        remainingBayCapacity: 2,
      },
      '2026-12-21',
    );
    const keyBeforeServerError = booking.idempotencyKey();

    server.use(
      http.post('*/api/v1/appointments', () =>
        HttpResponse.json(
          { code: 'BAD_REQUEST', message: 'Temporary failure', correlationId: 'corr-500' },
          { status: 500 },
        ),
      ),
    );
    const errOutcome = await booking.confirmBooking();
    expect(errOutcome.status).toBe('error');
    expect(booking.selectedSlot()).not.toBeNull();
    expect(booking.idempotencyKey()).toBe(keyBeforeServerError);

    // 4. Cascade reset telemetry tags emitted when changing upstream resources
    booking.selectTechnician(null);
    booking.selectServiceBay(null);
    booking.selectDealership(null);
    booking.selectVehicle(iceVehicle);

    const cascadeTriggers = telemetry
      .filter((e) => e.kind === 'metric' && e.name === 'ui_cascade_reset_total')
      .map((e) => (e.kind === 'metric' ? e.tags?.['trigger'] : undefined));

    expect(cascadeTriggers).toContain('technician');
    expect(cascadeTriggers).toContain('serviceBay');
    expect(cascadeTriggers).toContain('dealership');
    expect(cascadeTriggers).toContain('vehicle');

    const funnelSteps = telemetry
      .filter((e) => e.kind === 'metric' && e.name === 'ui_funnel_step_completed')
      .map((e) => (e.kind === 'metric' ? e.tags?.['step'] : undefined));
    expect(funnelSteps).toContain('CREATE_APPOINTMENT_CLICKED');
  });
});
