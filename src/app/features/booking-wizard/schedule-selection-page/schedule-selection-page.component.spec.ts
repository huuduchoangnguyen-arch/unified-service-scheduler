import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { MatAutocompleteHarness } from '@angular/material/autocomplete/testing';
import { MatSnackBarHarness } from '@angular/material/snack-bar/testing';
import { provideRouter } from '@angular/router';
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
import { ScheduleSelectionPageComponent } from './schedule-selection-page.component';

const FIXED_NOW = new Date('2026-12-20T12:00:00.000Z');

describe('ScheduleSelectionPageComponent (Page 2 /book/schedule + MatAutocompleteHarness)', () => {
  const { store: mockStore, server } = createTestMockEnvironment(FIXED_NOW);
  const quietSink: TelemetrySink = { log: () => undefined, metric: () => undefined };

  beforeAll(() => {
    server.listen({ onUnhandledRequest: 'error' });
  });

  beforeEach(async () => {
    mockStore.reset(FIXED_NOW);
    await TestBed.configureTestingModule({
      imports: [ScheduleSelectionPageComponent],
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

  async function settle(
    fixture: ReturnType<typeof TestBed.createComponent>,
    delayMs = 320,
  ): Promise<void> {
    await fixture.whenStable();
    await new Promise((r) => setTimeout(r, delayMs));
    await fixture.whenStable();
  }

  it('leaves Dealership blank and keeps Bay, Tech & Weekly Grid gated when purchasedAtDealershipId is null', async () => {
    const catalogs = TestBed.inject(ReferenceCatalogStore);
    const api = TestBed.inject(SchedulerApiService);
    const booking = TestBed.inject(BookingStore);

    await catalogs.ensureCustomersLoaded();
    const vehicles = await firstValueFrom(api.getCustomerVehicles('cust_001'));
    const hybridNoDealer = vehicles.find((v) => v.id === 'veh_hybrid_103')!;
    const hvService = (await firstValueFrom(api.getServiceTypes('vt_hybrid'))).find(
      (s) => s.id === 'svc_hv_battery_check',
    )!;

    booking.selectVehicle(hybridNoDealer);
    booking.selectServiceType(hvService);

    const fixture = TestBed.createComponent(ScheduleSelectionPageComponent);
    await settle(fixture);

    const loader = TestbedHarnessEnvironment.loader(fixture);
    const autocompletes = await loader.getAllHarnesses(MatAutocompleteHarness);
    expect(autocompletes).toHaveLength(3);

    expect(await autocompletes[0].getValue()).toBe('');
    expect(await autocompletes[0].isDisabled()).toBe(false);
    expect(await autocompletes[1].isDisabled()).toBe(true);
    expect(await autocompletes[2].isDisabled()).toBe(true);

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('[data-testid="grid-gated-placeholder"]')).not.toBeNull();
  });

  it('auto-prefills purchasing dealership, disables 0-qualified bays, unlocks Technician and Weekly Grid in sequence, and cascade-resets on clear', async () => {
    const catalogs = TestBed.inject(ReferenceCatalogStore);
    const api = TestBed.inject(SchedulerApiService);
    const booking = TestBed.inject(BookingStore);

    await catalogs.ensureCustomersLoaded();
    const vehicles = await firstValueFrom(api.getCustomerVehicles('cust_001'));
    const evVehicle = vehicles.find((v) => v.id === 'veh_ev_101')!;
    const hvService = (await firstValueFrom(api.getServiceTypes('vt_ev'))).find(
      (s) => s.id === 'svc_hv_battery_check',
    )!;

    booking.selectVehicle(evVehicle);
    booking.selectServiceType(hvService);

    const fixture = TestBed.createComponent(ScheduleSelectionPageComponent);
    await settle(fixture);

    const loader = TestbedHarnessEnvironment.loader(fixture);
    const [dealerAuto, bayAuto, techAuto] = await loader.getAllHarnesses(MatAutocompleteHarness);

    // 1. Dealership pre-filled -> ServiceBay enabled, Technician still disabled
    expect(await dealerAuto.getValue()).toBe('Keyloop West London');
    expect(await bayAuto.isDisabled()).toBe(false);
    expect(await techAuto.isDisabled()).toBe(true);

    // 2. Open ServiceBay dropdown -> verify Express Maintenance Bay - West (0 qualified) is disabled
    await bayAuto.focus();
    await settle(fixture);
    const bayOptions = await bayAuto.getOptions();
    expect(bayOptions.length).toBeGreaterThanOrEqual(2);

    let foundDisabledExpressBay = false;
    for (const opt of bayOptions) {
      const text = await opt.getText();
      if (text.includes('Express Maintenance Bay - West')) {
        expect(await opt.isDisabled()).toBe(true);
        foundDisabledExpressBay = true;
      }
    }
    expect(foundDisabledExpressBay).toBe(true);

    // 3. Select eligible EV Diagnostic Bay - North -> unlocks Technician
    await bayAuto.selectOption({ text: /EV Diagnostic Bay - North/ });
    await settle(fixture);
    expect(await techAuto.isDisabled()).toBe(false);

    // 4. Select Sarah Jenkins -> unlocks Weekly Grid & renders availability
    await techAuto.focus();
    await settle(fixture);
    await techAuto.selectOption({ text: /Sarah Jenkins/ });
    await settle(fixture);

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('[data-testid="grid-gated-placeholder"]')).toBeNull();
    expect(el.querySelector('app-weekly-schedule-grid')).not.toBeNull();

    // 5. Clear Dealership -> cascade resets & disables Bay, Tech, and re-gates Weekly Grid
    const clearBtn = el.querySelector<HTMLButtonElement>('[data-testid="clear-dealership-btn"]')!;
    clearBtn.click();
    await settle(fixture, 50);

    expect(await bayAuto.isDisabled()).toBe(true);
    expect(await techAuto.isDisabled()).toBe(true);
    expect(el.querySelector('[data-testid="grid-gated-placeholder"]')).not.toBeNull();
  });

  it('cascade-resets when typing over a selected dealership and recovers from availability API failure on Retry', async () => {
    const catalogs = TestBed.inject(ReferenceCatalogStore);
    const api = TestBed.inject(SchedulerApiService);
    const booking = TestBed.inject(BookingStore);

    await catalogs.ensureCustomersLoaded();
    const vehicles = await firstValueFrom(api.getCustomerVehicles('cust_001'));
    const evVehicle = vehicles.find((v) => v.id === 'veh_ev_101')!;
    const hvService = (await firstValueFrom(api.getServiceTypes('vt_ev'))).find(
      (s) => s.id === 'svc_hv_battery_check',
    )!;

    booking.selectVehicle(evVehicle);
    booking.selectServiceType(hvService);

    const fixture = TestBed.createComponent(ScheduleSelectionPageComponent);
    await settle(fixture);

    const loader = TestbedHarnessEnvironment.loader(fixture);
    const [dealerAuto, bayAuto, techAuto] = await loader.getAllHarnesses(MatAutocompleteHarness);

    // 1. Typing free text over pre-filled Dealership immediately clears & disables Bay/Tech
    await dealerAuto.enterText('Keyloop M');
    await settle(fixture, 320);
    expect(await bayAuto.isDisabled()).toBe(true);
    expect(await techAuto.isDisabled()).toBe(true);
    expect(booking.selectedDealership()).toBeNull();

    // 2. Re-select Keyloop West London -> Bay -> Tech, but force GET /availability to fail once
    let failOnce = true;
    server.use(
      http.get('*/api/v1/availability', () => {
        if (failOnce) {
          failOnce = false;
          return HttpResponse.json(
            { code: 'BAD_REQUEST', message: 'Availability service temporarily unavailable', correlationId: 'corr-avail-err' },
            { status: 500 },
          );
        }
        return undefined;
      }),
    );

    await dealerAuto.clear();
    await dealerAuto.enterText('West London');
    await settle(fixture, 320);
    await dealerAuto.selectOption({ text: /Keyloop West London/ });
    await settle(fixture, 320);
    await bayAuto.focus();
    await settle(fixture, 320);
    await bayAuto.selectOption({ text: /EV Diagnostic Bay - North/ });
    await settle(fixture, 320);
    await techAuto.focus();
    await settle(fixture, 320);
    await techAuto.selectOption({ text: /Sarah Jenkins/ });
    await settle(fixture, 200);

    const el = fixture.nativeElement as HTMLElement;
    const alert = el.querySelector('[role="alert"]');
    expect(alert?.textContent).toContain('Availability service temporarily unavailable');

    const rootLoader = TestbedHarnessEnvironment.documentRootLoader(fixture);
    const snackBars = await rootLoader.getAllHarnesses(MatSnackBarHarness);
    expect(snackBars.length).toBeGreaterThan(0);
    expect(await snackBars[0].getMessage()).toContain('Availability service temporarily unavailable');
    expect(await (await snackBars[0].host()).hasClass('toast-error')).toBe(true);

    // Click Retry -> restores normal MSW handler and renders Weekly Grid
    server.resetHandlers();
    alert?.querySelector<HTMLButtonElement>('button')!.click();
    await settle(fixture, 200);

    expect(el.querySelector('[role="alert"]')).toBeNull();
    expect(el.querySelector('app-weekly-schedule-grid')).not.toBeNull();
  });
});
