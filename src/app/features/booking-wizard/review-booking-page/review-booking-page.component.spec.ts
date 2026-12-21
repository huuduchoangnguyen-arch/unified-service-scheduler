import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { MatSnackBarHarness } from '@angular/material/snack-bar/testing';
import { provideRouter, Router } from '@angular/router';
import { http, HttpResponse } from 'msw';
import { firstValueFrom } from 'rxjs';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { routes } from '../../../app.routes';
import { TelemetrySink } from '../../../contracts/observability';
import { TELEMETRY_SINK } from '../../../contracts/tokens';
import { SchedulerApiService } from '../../../core/api/scheduler-api.service';
import { observabilityInterceptor } from '../../../core/observability/observability.interceptor';
import { BookingStore } from '../../../core/stores/booking.store';
import { ReferenceCatalogStore } from '../../../core/stores/reference-catalog.store';
import { createTestMockEnvironment } from '../../../mocks/server';
import { ReviewBookingPageComponent } from './review-booking-page.component';

const FIXED_NOW = new Date('2026-12-20T12:00:00.000Z');

describe('ReviewBookingPageComponent (Page 3 /book/review)', () => {
  const { store: mockStore, server } = createTestMockEnvironment(FIXED_NOW);
  const quietSink: TelemetrySink = { log: () => undefined, metric: () => undefined };

  beforeAll(() => {
    server.listen({ onUnhandledRequest: 'error' });
  });

  beforeEach(async () => {
    mockStore.reset(FIXED_NOW);
    await TestBed.configureTestingModule({
      imports: [ReviewBookingPageComponent],
      providers: [
        provideRouter(routes),
        provideHttpClient(withInterceptors([observabilityInterceptor])),
        { provide: TELEMETRY_SINK, useValue: quietSink },
      ],
    }).compileComponents();
  });

  afterEach(() => {
    server.resetHandlers();
  });

  afterAll(() => {
    server.close();
  });

  async function seedCompleteDraft() {
    const catalogs = TestBed.inject(ReferenceCatalogStore);
    const api = TestBed.inject(SchedulerApiService);
    const booking = TestBed.inject(BookingStore);

    await catalogs.ensureCustomersLoaded();
    await catalogs.ensureBookingCatalogsLoaded();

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

    booking.selectVehicle(evVehicle);
    booking.selectServiceType(hvService);
    booking.selectDealership(londonWest, { isAutoPrefill: true });
    booking.selectServiceBay(evNorth);
    booking.selectTechnician(sarah);
    booking.selectSlot(slot0900, '2026-12-21');

    return { booking, slot0900 };
  }

  it('shows MatSnackBar success toast and navigates to / with replaceUrl on 201 Created', async () => {
    await seedCompleteDraft();

    const fixture = TestBed.createComponent(ReviewBookingPageComponent);
    await fixture.whenStable();

    const rootLoader = TestbedHarnessEnvironment.documentRootLoader(fixture);
    const router = TestBed.inject(Router);
    const navSpy = vi.spyOn(router, 'navigate');

    const confirmBtn = (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>(
      '[data-testid="confirm-booking-btn"]',
    )!;
    confirmBtn.click();

    await fixture.whenStable();
    await new Promise((r) => setTimeout(r, 30));
    await fixture.whenStable();

    const snackBars = await rootLoader.getAllHarnesses(MatSnackBarHarness);
    expect(snackBars.length).toBeGreaterThan(0);
    const toastText = await snackBars[0].getMessage();
    expect(toastText).toContain('Booking confirmed for Mon, Dec 21 at 09:00 (Europe/London)');
    const toastHost = await snackBars[0].host();
    expect(await toastHost.hasClass('toast-success')).toBe(true);
    expect(await toastHost.hasClass('toast-error')).toBe(false);

    expect(navSpy).toHaveBeenCalledWith(
      ['/'],
      expect.objectContaining({
        replaceUrl: true,
        state: expect.objectContaining({
          highlightAppointmentId: expect.any(String),
          correlationId: expect.any(String),
        }),
      }),
    );
  });

  it('prevents duplicate submissions on rapid double-click and handles idempotent replay identically to 201 Created', async () => {
    const { booking } = await seedCompleteDraft();
    const initialCount = mockStore.getAppointments().length;

    // Hold POST response via a deferred gate so we can assert the in-flight disabled state deterministically
    let postHits = 0;
    let releasePost!: () => void;
    const postGate = new Promise<void>((resolve) => {
      releasePost = resolve;
    });

    server.use(
      http.post('*/api/v1/appointments', async ({ request }) => {
        postHits += 1;
        await postGate;
        const body = (await request.json()) as { startTime: string };
        return HttpResponse.json(
          {
            id: 'apt_replayed_01',
            status: 'CONFIRMED',
            startTime: body.startTime,
            endTime: '2026-12-21T10:00:00.000Z',
            blockedUntil: '2026-12-21T10:15:00.000Z',
            localDate: '2026-12-21',
            localStartTime: '09:00',
            localEndTime: '10:00',
            customer: { id: 'cust_001', fullName: 'Alex Nguyen' },
            vehicle: {
              id: 'veh_ev_101',
              label: '2024 Hyundai IONIQ 5',
              make: 'Hyundai',
              model: 'IONIQ 5',
              year: 2024,
              licensePlate: 'LD24 EVX',
              vehicleTypeCode: 'EV',
              vehicleTypeName: 'Electric Vehicle',
            },
            dealership: {
              id: 'dlr_london_west',
              name: 'Keyloop West London',
              address: '140 Great West Rd',
              timezone: 'Europe/London',
            },
            serviceType: { id: 'svc_hv_battery_check', name: 'High-Voltage Battery Check', durationMinutes: 60 },
            serviceBay: { id: 'bay_ev_north', name: 'EV Diagnostic Bay - North', maxConcurrentVehicles: 2 },
            technician: { id: 'tech_sarah_04', fullName: 'Sarah Jenkins' },
            createdAt: FIXED_NOW.toISOString(),
          },
          {
            status: 201,
            headers: {
              'X-Idempotency-Replayed': 'true',
              'X-Correlation-Id': request.headers.get('X-Correlation-Id') ?? 'corr-replay',
            },
          },
        );
      }),
    );

    const fixture = TestBed.createComponent(ReviewBookingPageComponent);
    await fixture.whenStable();

    const router = TestBed.inject(Router);
    const navSpy = vi.spyOn(router, 'navigate');
    const rootLoader = TestbedHarnessEnvironment.documentRootLoader(fixture);
    const confirmBtn = (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>(
      '[data-testid="confirm-booking-btn"]',
    )!;

    // Rapid double click while POST is pending
    confirmBtn.click();
    confirmBtn.click();
    expect(booking.isSubmitting()).toBe(true);
    await new Promise((r) => setTimeout(r, 20));
    expect(confirmBtn.disabled).toBe(true);

    // Release POST response and verify toast + replaceUrl navigation
    releasePost();
    await new Promise((r) => setTimeout(r, 50));
    await fixture.whenStable();

    // Only 1 request sent, toast shown, draft cleared, and replaceUrl redirect fired on idempotent replay
    expect(postHits).toBe(1);
    expect(mockStore.getAppointments().length).toBe(initialCount);
    expect(booking.selectedVehicle()).toBeNull();
    const snackBars = await rootLoader.getAllHarnesses(MatSnackBarHarness);
    expect(snackBars.length).toBeGreaterThan(0);
    expect(navSpy).toHaveBeenCalledWith(
      ['/'],
      expect.objectContaining({
        replaceUrl: true,
        state: expect.objectContaining({ highlightAppointmentId: 'apt_replayed_01' }),
      }),
    );
  });

  it('displays inline error alert with correlation ID on 500 error while preserving draft and Idempotency-Key for retry', async () => {
    const { booking } = await seedCompleteDraft();
    const originalKey = booking.idempotencyKey();

    server.use(
      http.post('*/api/v1/appointments', () =>
        HttpResponse.json(
          { code: 'BAD_REQUEST', message: 'Upstream gateway error', correlationId: 'corr-500-ui' },
          { status: 500 },
        ),
      ),
    );

    const fixture = TestBed.createComponent(ReviewBookingPageComponent);
    await fixture.whenStable();

    const el = fixture.nativeElement as HTMLElement;
    el.querySelector<HTMLButtonElement>('[data-testid="confirm-booking-btn"]')!.click();
    await new Promise((r) => setTimeout(r, 50));
    await fixture.whenStable();

    const alert = el.querySelector('[data-testid="review-error-alert"]');
    expect(alert?.textContent).toContain('Upstream gateway error');
    expect(alert?.textContent).toContain('corr-500-ui');
    expect(booking.selectedSlot()).not.toBeNull();
    expect(booking.idempotencyKey()).toBe(originalKey);

    const rootLoader = TestbedHarnessEnvironment.documentRootLoader(fixture);
    const snackBars = await rootLoader.getAllHarnesses(MatSnackBarHarness);
    expect(snackBars.length).toBeGreaterThan(0);
    expect(await snackBars[0].getMessage()).toContain('Upstream gateway error');
    const toastHost = await snackBars[0].host();
    expect(await toastHost.hasClass('toast-error')).toBe(true);
    expect(await toastHost.hasClass('toast-success')).toBe(false);
  });
});
