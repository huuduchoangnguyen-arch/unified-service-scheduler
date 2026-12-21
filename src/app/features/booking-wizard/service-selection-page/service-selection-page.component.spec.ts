import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { routes } from '../../../app.routes';
import { TelemetrySink } from '../../../contracts/observability';
import { TELEMETRY_SINK } from '../../../contracts/tokens';
import { observabilityInterceptor } from '../../../core/observability/observability.interceptor';
import { createTestMockEnvironment } from '../../../mocks/server';
import { ServiceSelectionPageComponent } from './service-selection-page.component';

const FIXED_NOW = new Date('2026-12-20T12:00:00.000Z');

describe('ServiceSelectionPageComponent (Page 1 /book/service)', () => {
  const { store: mockStore, server } = createTestMockEnvironment(FIXED_NOW);
  const quietSink: TelemetrySink = { log: () => undefined, metric: () => undefined };

  beforeAll(() => {
    server.listen({ onUnhandledRequest: 'error' });
  });

  beforeEach(async () => {
    mockStore.reset(FIXED_NOW);
    await TestBed.configureTestingModule({
      imports: [ServiceSelectionPageComponent],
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

  async function flush(fixture: ReturnType<typeof TestBed.createComponent>): Promise<void> {
    for (let i = 0; i < 15; i++) {
      await fixture.whenStable();
      await new Promise((r) => setTimeout(r, 15));
    }
    await fixture.whenStable();
  }

  it('dynamically filters compatible services per vehicle type and gates the Next button', async () => {
    const fixture = TestBed.createComponent(ServiceSelectionPageComponent);
    await flush(fixture);

    const el = fixture.nativeElement as HTMLElement;
    const nextBtn = () => el.querySelector<HTMLButtonElement>('[data-testid="page1-next-btn"]')!;

    // Initially Next is disabled and services show gated placeholder
    expect(nextBtn().disabled).toBe(true);
    expect(el.querySelector('[data-testid="service-gated-placeholder"]')).not.toBeNull();

    // Select EV vehicle -> HV Battery Check shown, Oil Change hidden
    el.querySelector<HTMLButtonElement>('[data-testid="vehicle-option-veh_ev_101"]')!.click();
    await flush(fixture);

    expect(el.querySelector('[data-testid="service-option-svc_hv_battery_check"]')).not.toBeNull();
    expect(el.querySelector('[data-testid="service-option-svc_oil_change"]')).toBeNull();
    expect(nextBtn().disabled).toBe(true);

    // Select HV Battery Check -> Next enabled
    el.querySelector<HTMLButtonElement>('[data-testid="service-option-svc_hv_battery_check"]')!.click();
    await fixture.whenStable();
    expect(nextBtn().disabled).toBe(false);

    // Switch to ICE vehicle -> clears selected service, disables Next, shows Oil Change and hides HV Battery Check
    el.querySelector<HTMLButtonElement>('[data-testid="vehicle-option-veh_ice_102"]')!.click();
    await flush(fixture);

    expect(nextBtn().disabled).toBe(true);
    expect(el.querySelector('[data-testid="service-option-svc_oil_change"]')).not.toBeNull();
    expect(el.querySelector('[data-testid="service-option-svc_hv_battery_check"]')).toBeNull();

    // Switch to HYBRID vehicle -> shows BOTH Oil Change and HV Battery Check with duration & qualification badges
    el.querySelector<HTMLButtonElement>('[data-testid="vehicle-option-veh_hybrid_103"]')!.click();
    await flush(fixture);

    const oilCard = el.querySelector('[data-testid="service-option-svc_oil_change"]');
    const hvCard = el.querySelector('[data-testid="service-option-svc_hv_battery_check"]');
    expect(oilCard).not.toBeNull();
    expect(hvCard).not.toBeNull();
    expect(hvCard?.textContent).toContain('1 hr');
    expect(hvCard?.textContent).toContain('High-Voltage EV Certified');
  });
});
