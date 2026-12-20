import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { routes } from '../../../app.routes';
import { TelemetrySink } from '../../../contracts/observability';
import { TELEMETRY_SINK } from '../../../contracts/tokens';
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
});
