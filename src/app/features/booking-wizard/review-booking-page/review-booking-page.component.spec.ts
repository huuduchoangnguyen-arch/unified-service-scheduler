import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { MatSnackBarHarness } from '@angular/material/snack-bar/testing';
import { provideRouter, Router } from '@angular/router';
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
    expect(toastText).toContain('Booking confirmed for Mon, Dec 21 at 09:00');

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
});
