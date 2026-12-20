import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { MatAutocompleteHarness } from '@angular/material/autocomplete/testing';
import { MatSnackBarHarness } from '@angular/material/snack-bar/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { routes } from '../../app.routes';
import { TelemetryEvent, TelemetrySink } from '../../contracts/observability';
import { TELEMETRY_SINK } from '../../contracts/tokens';
import { observabilityInterceptor } from '../../core/observability/observability.interceptor';
import { BookingStore } from '../../core/stores/booking.store';
import { createTestMockEnvironment } from '../../mocks/server';

const FIXED_NOW = new Date('2026-12-20T12:00:00.000Z');

describe('End-to-End Booking Flow Integration (/ -> /book/service -> /book/schedule -> /book/review -> /)', () => {
  const { store: mockStore, server } = createTestMockEnvironment(FIXED_NOW);
  const telemetry: TelemetryEvent[] = [];
  const sink: TelemetrySink = {
    log: (e) => telemetry.push(e),
    metric: (e) => telemetry.push(e),
  };

  let harness: RouterTestingHarness;
  let router: Router;

  beforeAll(() => {
    server.listen({ onUnhandledRequest: 'error' });
  });

  beforeEach(async () => {
    mockStore.reset(FIXED_NOW);
    telemetry.length = 0;

    await TestBed.configureTestingModule({
      providers: [
        provideRouter(routes),
        provideHttpClient(withInterceptors([observabilityInterceptor])),
        { provide: TELEMETRY_SINK, useValue: sink },
      ],
    }).compileComponents();

    router = TestBed.inject(Router);
    harness = await RouterTestingHarness.create();
  });

  afterEach(() => {
    server.resetHandlers();
  });

  afterAll(() => {
    server.close();
  });

  async function settle(delayMs = 300): Promise<void> {
    await harness.fixture.whenStable();
    await new Promise((r) => setTimeout(r, delayMs));
    await harness.fixture.whenStable();
  }

  it(
    'completes the full Car User journey with single post-booking refresh, shared X-Correlation-Id, toast, and highlighted card',
    async () => {
    // 1. Land on My Appointments (/)
    await harness.navigateByUrl('/');
    await settle(150);

    const rootEl = () => harness.routeNativeElement as HTMLElement;
    expect(rootEl().querySelectorAll('[data-testid="upcoming-appointments-list"] article').length).toBe(2);

    // 2. Click Create Appointment -> Page 1 (/book/service)
    rootEl().querySelector<HTMLButtonElement>('[data-testid="create-appointment-btn"]')!.click();
    await settle(150);
    expect(router.url).toBe('/book/service');

    // Select EV vehicle + High-Voltage Battery Check -> Next
    rootEl().querySelector<HTMLButtonElement>('[data-testid="vehicle-option-veh_ev_101"]')!.click();
    await settle(150);
    rootEl()
      .querySelector<HTMLButtonElement>('[data-testid="service-option-svc_hv_battery_check"]')!
      .click();
    await harness.fixture.whenStable();
    rootEl().querySelector<HTMLButtonElement>('[data-testid="page1-next-btn"]')!.click();
    await settle(350);
    expect(router.url).toBe('/book/schedule');

    // 3. Page 2: Dealership pre-filled -> pick Bay -> pick Technician -> pick 09:00 slot
    const loader = TestbedHarnessEnvironment.loader(harness.fixture);
    const [, bayAuto, techAuto] = await loader.getAllHarnesses(MatAutocompleteHarness);

    await bayAuto.focus();
    await settle(320);
    await bayAuto.selectOption({ text: /EV Diagnostic Bay - North/ });
    await settle(320);

    await techAuto.focus();
    await settle(320);
    await techAuto.selectOption({ text: /Sarah Jenkins/ });
    await settle(200);

    // Navigate to week of Mon 2026-12-21 (today 2026-12-20 is Sunday of the prior ISO week)
    if (!rootEl().querySelector('[data-testid="slot-2026-12-21-09:00"]')) {
      const nextWeekBtn = rootEl().querySelector<HTMLButtonElement>('[data-testid="week-next-btn"]');
      if (nextWeekBtn && TestBed.inject(BookingStore).activeWeekFrom() === '2026-12-14') {
        nextWeekBtn.click();
      } else {
        TestBed.inject(BookingStore).setActiveWeekFrom('2026-12-21');
      }
      await settle(200);
    }

    // Click open 09:00 slot on Mon 2026-12-21
    const slotBtn = rootEl().querySelector<HTMLButtonElement>('[data-testid="slot-2026-12-21-09:00"]')!;
    expect(slotBtn).not.toBeNull();
    slotBtn.click();
    await harness.fixture.whenStable();

    rootEl().querySelector<HTMLButtonElement>('[data-testid="page2-review-btn"]')!.click();
    await settle(100);
    expect(router.url).toBe('/book/review');

    // Clear telemetry before final Confirm so we can assert exact POST -> GET correlation & single refresh
    telemetry.length = 0;

    // 4. Page 3: Click Confirm Booking
    rootEl().querySelector<HTMLButtonElement>('[data-testid="confirm-booking-btn"]')!.click();
    await settle(250);

    // Redirected to / with success toast
    expect(router.url).toBe('/');
    const rootLoader = TestbedHarnessEnvironment.documentRootLoader(harness.fixture);
    const snackBars = await rootLoader.getAllHarnesses(MatSnackBarHarness);
    expect(snackBars.length).toBeGreaterThan(0);
    expect(await snackBars[0].getMessage()).toContain('Booking confirmed for Mon, Dec 21 at 09:00');

    // Single GET /appointments refresh on / activation sharing the exact same X-Correlation-Id as POST /appointments
    const postLog = telemetry.find(
      (e) => e.kind === 'log' && e.route === 'POST /api/v1/appointments' && e.httpStatus === 201,
    );
    const getAptsLogs = telemetry.filter(
      (e) => e.kind === 'log' && e.route === 'GET /api/v1/appointments' && e.httpStatus === 200,
    );
    expect(postLog).toBeDefined();
    expect(getAptsLogs).toHaveLength(1);
    expect(getAptsLogs[0].kind === 'log' ? getAptsLogs[0].correlationId : null).toBe(
      postLog?.kind === 'log' ? postLog.correlationId : 'mismatch',
    );

    // Newly booked card rendered and highlighted ("Just Booked")
    const upcomingCards = rootEl().querySelectorAll('[data-testid="upcoming-appointments-list"] article');
    expect(upcomingCards.length).toBe(3);
    expect(rootEl().textContent).toContain('Just Booked');
  }, 15_000);

  it(
    'recovers smoothly from a 409 Conflict race condition back to /book/schedule with shared correlation ID',
    async () => {
    // Navigate through Pages 1 & 2 to reach Page 3
    await harness.navigateByUrl('/book/service');
    await settle(150);

    const rootEl = () => harness.routeNativeElement as HTMLElement;
    rootEl().querySelector<HTMLButtonElement>('[data-testid="vehicle-option-veh_ev_101"]')!.click();
    await settle(150);
    rootEl()
      .querySelector<HTMLButtonElement>('[data-testid="service-option-svc_hv_battery_check"]')!
      .click();
    await harness.fixture.whenStable();
    rootEl().querySelector<HTMLButtonElement>('[data-testid="page1-next-btn"]')!.click();
    await settle(350);

    const loader = TestbedHarnessEnvironment.loader(harness.fixture);
    const [, bayAuto, techAuto] = await loader.getAllHarnesses(MatAutocompleteHarness);
    await bayAuto.focus();
    await settle(320);
    await bayAuto.selectOption({ text: /EV Diagnostic Bay - North/ });
    await settle(320);
    await techAuto.focus();
    await settle(320);
    await techAuto.selectOption({ text: /Sarah Jenkins/ });
    await settle(200);

    if (!rootEl().querySelector('[data-testid="slot-2026-12-21-09:00"]')) {
      const nextWeekBtn = rootEl().querySelector<HTMLButtonElement>('[data-testid="week-next-btn"]');
      if (nextWeekBtn && TestBed.inject(BookingStore).activeWeekFrom() === '2026-12-14') {
        nextWeekBtn.click();
      } else {
        TestBed.inject(BookingStore).setActiveWeekFrom('2026-12-21');
      }
      await settle(200);
    }

    rootEl().querySelector<HTMLButtonElement>('[data-testid="slot-2026-12-21-09:00"]')!.click();
    await harness.fixture.whenStable();
    rootEl().querySelector<HTMLButtonElement>('[data-testid="page2-review-btn"]')!.click();
    await settle(100);
    expect(router.url).toBe('/book/review');

    // Simulate another user grabbing Sarah at 09:00 right before Confirm
    mockStore.saveAppointmentAtomically(
      {
        id: 'apt_race_winner',
        customerId: 'cust_003',
        vehicleId: 'veh_ev_301',
        dealershipId: 'dlr_london_west',
        serviceTypeId: 'svc_hv_battery_check',
        serviceBayId: 'bay_ev_north',
        technicianId: 'tech_sarah_04',
        startTime: '2026-12-21T09:00:00.000Z',
        endTime: '2026-12-21T10:00:00.000Z',
        blockedUntil: '2026-12-21T10:15:00.000Z',
        status: 'CONFIRMED',
        createdAt: FIXED_NOW.toISOString(),
      },
      'idem-race-winner',
    );

    telemetry.length = 0;

    // Click Confirm -> 409 Conflict -> returns to /book/schedule + conflict banner + auto GET /availability
    rootEl().querySelector<HTMLButtonElement>('[data-testid="confirm-booking-btn"]')!.click();
    await settle(300);

    expect(router.url).toBe('/book/schedule');
    expect(rootEl().querySelector('[data-testid="conflict-banner"]')).not.toBeNull();
    // 09:00 slot is no longer bookable on the refreshed grid
    expect(rootEl().querySelector('[data-testid="slot-2026-12-21-09:00"]')).toBeNull();

    // Preserved Page 1 & resource choices
    const bookingStore = TestBed.inject(BookingStore);
    expect(bookingStore.selectedVehicle()?.id).toBe('veh_ev_101');
    expect(bookingStore.selectedServiceType()?.id).toBe('svc_hv_battery_check');
    expect(bookingStore.selectedDealership()?.id).toBe('dlr_london_west');
    expect(bookingStore.selectedServiceBay()?.id).toBe('bay_ev_north');
    expect(bookingStore.selectedTechnician()?.id).toBe('tech_sarah_04');
    expect(bookingStore.selectedSlot()).toBeNull();

    // Shared X-Correlation-Id across POST (409) -> GET /availability (200)
    const conflictLog = telemetry.find(
      (e) => e.kind === 'log' && e.route === 'POST /api/v1/appointments' && e.httpStatus === 409,
    );
    const refreshAvailLog = telemetry.find(
      (e) => e.kind === 'log' && e.route === 'GET /api/v1/availability' && e.httpStatus === 200,
    );
    expect(conflictLog).toBeDefined();
    expect(refreshAvailLog).toBeDefined();
    expect(refreshAvailLog?.kind === 'log' ? refreshAvailLog.correlationId : null).toBe(
      conflictLog?.kind === 'log' ? conflictLog.correlationId : 'mismatch',
    );
  }, 15_000);

  it('guards /book/schedule and /book/review on direct deep-link / refresh with empty state', async () => {
    await harness.navigateByUrl('/book/schedule');
    expect(router.url).toBe('/book/service');

    await harness.navigateByUrl('/book/review');
    expect(router.url).toBe('/book/service');
  });
});
