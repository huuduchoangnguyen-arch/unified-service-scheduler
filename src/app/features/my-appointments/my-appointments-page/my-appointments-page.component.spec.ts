import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { MatSnackBarHarness } from '@angular/material/snack-bar/testing';
import { provideRouter, Router } from '@angular/router';
import { http, HttpResponse } from 'msw';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { routes } from '../../../app.routes';
import { TelemetrySink } from '../../../contracts/observability';
import { APP_CLOCK, TELEMETRY_SINK } from '../../../contracts/tokens';
import { observabilityInterceptor } from '../../../core/observability/observability.interceptor';
import { BookingStore } from '../../../core/stores/booking.store';
import { ReferenceCatalogStore } from '../../../core/stores/reference-catalog.store';
import { createTestMockEnvironment } from '../../../mocks/server';
import { MyAppointmentsPageComponent } from './my-appointments-page.component';

const FIXED_NOW = new Date('2026-12-20T12:00:00.000Z');

describe('MyAppointmentsPageComponent (Landing Page /)', () => {
  const { store: mockStore, server } = createTestMockEnvironment(FIXED_NOW);
  const quietSink: TelemetrySink = { log: () => undefined, metric: () => undefined };

  beforeAll(() => {
    server.listen({ onUnhandledRequest: 'error' });
  });

  beforeEach(async () => {
    mockStore.reset(FIXED_NOW);
    await TestBed.configureTestingModule({
      imports: [MyAppointmentsPageComponent],
      providers: [
        provideRouter(routes),
        provideHttpClient(withInterceptors([observabilityInterceptor])),
        { provide: TELEMETRY_SINK, useValue: quietSink },
        { provide: APP_CLOCK, useValue: () => FIXED_NOW },
      ],
    }).compileComponents();
  });

  afterEach(() => {
    server.resetHandlers();
  });

  afterAll(() => {
    server.close();
  });

  async function waitUntilLoaded(fixture: ReturnType<typeof TestBed.createComponent>): Promise<void> {
    for (let i = 0; i < 40; i++) {
      await fixture.whenStable();
      await new Promise((r) => setTimeout(r, 15));
      await fixture.whenStable();
      const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
      if (!text.includes('Loading your appointments')) {
        break;
      }
    }
    await fixture.whenStable();
  }

  it('renders chronological upcoming cards and muted past appointments for default customer without fetching Page 1 catalogs', async () => {
    const fixture = TestBed.createComponent(MyAppointmentsPageComponent);
    await waitUntilLoaded(fixture);

    const catalogs = TestBed.inject(ReferenceCatalogStore);
    expect(catalogs.bookingCatalogsLoaded()).toBe(false);

    const el = fixture.nativeElement as HTMLElement;
    const upcomingCards = el.querySelectorAll('[data-testid="upcoming-appointments-list"] article');
    const pastCards = el.querySelectorAll('[data-testid="past-appointments-list"] article');

    expect(upcomingCards.length).toBe(2);
    expect(pastCards.length).toBe(1);

    // Verify self-contained card details
    const firstCardText = upcomingCards[0].textContent ?? '';
    expect(firstCardText).toContain('High-Voltage Battery Check');
    expect(firstCardText).toContain('2024 Hyundai IONIQ 5');
    expect(firstCardText).toContain('LD24 EVX');
    expect(firstCardText).toContain('Keyloop West London');
    expect(firstCardText).toContain('EV Diagnostic Bay - North');
    expect(firstCardText).toContain('Sarah Jenkins');
  });

  it('shows the explicit empty state for a customer with 0 bookings and navigates to /book/service on Create', async () => {
    const fixture = TestBed.createComponent(MyAppointmentsPageComponent);
    await waitUntilLoaded(fixture);

    const bookingStore = TestBed.inject(BookingStore);
    bookingStore.switchDemoCustomer('cust_002');
    await waitUntilLoaded(fixture);

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('[data-testid="empty-appointments-state"]')).not.toBeNull();

    const router = TestBed.inject(Router);
    const createBtn = el.querySelector<HTMLButtonElement>(
      '[data-testid="empty-create-appointment-btn"]',
    )!;
    createBtn.click();
    await fixture.whenStable();

    expect(router.url).toBe('/book/service');
  });

  it('displays inline error alert when GET /appointments fails and recovers cleanly on Retry', async () => {
    let failNext = true;
    server.use(
      http.get('*/api/v1/appointments', () => {
        if (failNext) {
          failNext = false;
          return HttpResponse.json(
            { code: 'BAD_REQUEST', message: 'Temporary appointments outage', correlationId: 'corr-err-1' },
            { status: 500 },
          );
        }
        return undefined;
      }),
    );

    const fixture = TestBed.createComponent(MyAppointmentsPageComponent);
    await waitUntilLoaded(fixture);

    const el = fixture.nativeElement as HTMLElement;
    const alert = el.querySelector('[role="alert"]');
    expect(alert?.textContent).toContain('Temporary appointments outage');

    const rootLoader = TestbedHarnessEnvironment.documentRootLoader(fixture);
    const snackBars = await rootLoader.getAllHarnesses(MatSnackBarHarness);
    expect(snackBars.length).toBeGreaterThan(0);
    expect(await snackBars[0].getMessage()).toContain('Temporary appointments outage');
    expect(await (await snackBars[0].host()).hasClass('toast-error')).toBe(true);

    // Click Retry -> restores normal MSW handler and renders upcoming cards
    server.resetHandlers();
    const retryBtn = alert?.querySelector<HTMLButtonElement>('button')!;
    retryBtn.click();
    await waitUntilLoaded(fixture);

    expect(el.querySelector('[role="alert"]')).toBeNull();
    expect(el.querySelectorAll('[data-testid="upcoming-appointments-list"] article').length).toBe(2);
  });
});
