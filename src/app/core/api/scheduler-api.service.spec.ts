import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { TelemetryEvent, TelemetrySink } from '../../contracts/observability';
import { TELEMETRY_SINK } from '../../contracts/tokens';
import { createTestMockEnvironment } from '../../mocks/server';
import { observabilityInterceptor } from '../observability/observability.interceptor';
import { SchedulerApiError } from './scheduler-api-error';
import { SchedulerApiService } from './scheduler-api.service';

const FIXED_NOW = new Date('2026-12-20T12:00:00.000Z');

describe('SchedulerApiService + observabilityInterceptor + MSW v2', () => {
  const { store, server } = createTestMockEnvironment(FIXED_NOW);
  const events: TelemetryEvent[] = [];
  const sink: TelemetrySink = {
    log: (entry) => events.push(entry),
    metric: (entry) => events.push(entry),
  };

  let api: SchedulerApiService;

  beforeAll(() => {
    server.listen({ onUnhandledRequest: 'error' });
  });

  beforeEach(() => {
    store.reset(FIXED_NOW);
    events.length = 0;

    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([observabilityInterceptor])),
        { provide: TELEMETRY_SINK, useValue: sink },
      ],
    });
    api = TestBed.inject(SchedulerApiService);
  });

  afterEach(() => {
    server.resetHandlers();
  });

  afterAll(() => {
    server.close();
  });

  it('propagates shared X-Correlation-Id, handles idempotent replay, and maps 409 into SchedulerApiError', async () => {
    const sharedCorrId = 'corr-api-flow-99';
    const idemKey = 'idem-api-flow-99';

    // 1. Fetch availability with X-Demo-Customer-Id
    const avail = await firstValueFrom(
      api.getAvailability(
        {
          dealershipId: 'dlr_london_west',
          serviceTypeId: 'svc_hv_battery_check',
          serviceBayId: 'bay_ev_north',
          technicianId: 'tech_sarah_04',
          from: '2026-12-21',
          to: '2026-12-27',
        },
        'cust_001',
        sharedCorrId,
      ),
    );
    const slot0900 = avail.days[0].slots.find((s) => s.localStartTime === '09:00');
    expect(slot0900).toBeDefined();

    const payload = {
      customerId: 'cust_001',
      vehicleId: 'veh_ev_101',
      dealershipId: 'dlr_london_west',
      serviceTypeId: 'svc_hv_battery_check',
      serviceBayId: 'bay_ev_north',
      technicianId: 'tech_sarah_04',
      startTime: slot0900!.startTime,
    };

    // 2. Create appointment -> 201 Created
    const created = await firstValueFrom(api.createAppointment(payload, idemKey, sharedCorrId));
    expect(created.idempotencyReplayed).toBe(false);
    expect(created.correlationId).toBe(sharedCorrId);
    expect(created.appointment.localStartTime).toBe('09:00');

    // 3. Replay identical Idempotency-Key -> idempotencyReplayed: true
    const replayed = await firstValueFrom(api.createAppointment(payload, idemKey, sharedCorrId));
    expect(replayed.idempotencyReplayed).toBe(true);
    expect(replayed.appointment.id).toBe(created.appointment.id);

    // 4. Refresh appointments using same sharedCorrId
    const cards = await firstValueFrom(api.getAppointments('cust_001', undefined, sharedCorrId));
    expect(cards.some((c) => c.id === created.appointment.id)).toBe(true);

    // 5. Submit with new Idempotency-Key -> typed 409 SchedulerApiError
    let caughtError: unknown;
    try {
      await firstValueFrom(api.createAppointment(payload, 'idem-new-key', 'corr-conflict-1'));
    } catch (err) {
      caughtError = err;
    }

    expect(caughtError).toBeInstanceOf(SchedulerApiError);
    const apiErr = caughtError as SchedulerApiError;
    expect(apiErr.isConflict).toBe(true);
    expect(apiErr.code).toBe('SLOT_UNAVAILABLE');
    expect(apiErr.conflictSource).toBe('BOTH');
    expect(apiErr.correlationId).toBe('corr-conflict-1');
  });
});
