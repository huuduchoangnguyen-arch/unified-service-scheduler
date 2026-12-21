import { HttpClient, HttpContext, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEV_TELEMETRY_RING_BUFFER_SIZE, HTTP_HEADERS } from '../../contracts/constants';
import { TelemetryEvent, TelemetrySink } from '../../contracts/observability';
import { CORRELATION_ID_CTX, TELEMETRY_SINK } from '../../contracts/tokens';
import { GlobalErrorHandler } from './global-error-handler';
import { LocalTelemetrySink } from './local-telemetry-sink';
import { observabilityInterceptor } from './observability.interceptor';
import { sanitizeRouteTemplate, scrubTelemetryContext } from './pii-scrubber';

describe('Observability Layer (PII Scrubber & Interceptor)', () => {
  const events: TelemetryEvent[] = [];
  const memorySink: TelemetrySink = {
    log: (entry) => events.push(entry),
    metric: (entry) => events.push(entry),
  };

  let http: HttpClient;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    events.length = 0;
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([observabilityInterceptor])),
        provideHttpClientTesting(),
        { provide: TELEMETRY_SINK, useValue: memorySink },
      ],
    });
    http = TestBed.inject(HttpClient);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('scrubs PII fields recursively while keeping non-PII IDs intact', () => {
    const scrubbed = scrubTelemetryContext({
      dealershipId: 'dlr_london_west',
      fullName: 'Alex Nguyen',
      email: 'alex@example.com',
      nested: {
        phone: '+44 7700 900101',
        vin: 'KM8K33AG8RU000101',
        licensePlate: 'LD24 EVX',
        serviceBayId: 'bay_ev_north',
      },
    });

    expect(scrubbed).toEqual({
      dealershipId: 'dlr_london_west',
      fullName: '[REDACTED]',
      email: '[REDACTED]',
      nested: {
        phone: '[REDACTED]',
        vin: '[REDACTED]',
        licensePlate: '[REDACTED]',
        serviceBayId: 'bay_ev_north',
      },
    });
  });

  it('sanitizes route templates by stripping query strings and dynamic resource IDs', () => {
    expect(
      sanitizeRouteTemplate(
        'GET',
        '/api/v1/service-bays/bay_ev_north/technicians?serviceTypeId=svc_1&q=Sarah',
      ),
    ).toBe('GET /api/v1/service-bays/:serviceBayId/technicians');

    expect(
      sanitizeRouteTemplate('GET', '/api/v1/dealerships/dlr_london_west/service-bays?q=EV'),
    ).toBe('GET /api/v1/dealerships/:dealershipId/service-bays');

    expect(
      sanitizeRouteTemplate('GET', '/api/v1/customers/cust_001/vehicles'),
    ).toBe('GET /api/v1/customers/:customerId/vehicles');
  });

  it('attaches CORRELATION_ID_CTX as X-Correlation-Id and records duration + route-only logs', () => {
    const sharedCorrId = 'corr-shared-flow-1';
    const ctx = new HttpContext().set(CORRELATION_ID_CTX, sharedCorrId);

    http.get('/api/v1/dealerships?q=London', { context: ctx }).subscribe();

    const req = httpMock.expectOne('/api/v1/dealerships?q=London');
    expect(req.request.headers.get(HTTP_HEADERS.CORRELATION_ID)).toBe(sharedCorrId);
    req.flush([]);

    const log = events.find((e) => e.kind === 'log' && e.event === 'HTTP_REQUEST_COMPLETED');
    expect(log).toMatchObject({
      level: 'INFO',
      correlationId: sharedCorrId,
      route: 'GET /api/v1/dealerships',
      httpStatus: 200,
    });
    expect(JSON.stringify(events)).not.toContain('?q=London');

    const metric = events.find(
      (e) => e.kind === 'metric' && e.name === 'ui_perceived_api_duration_ms',
    );
    expect(metric).toBeDefined();
  });

  it('logs cancelled in-flight requests as DEBUG with aborted: true and skips error/duration metrics', () => {
    const sub = http.get('/api/v1/dealerships?q=West').subscribe();
    const req = httpMock.expectOne('/api/v1/dealerships?q=West');

    sub.unsubscribe();
    expect(req.cancelled).toBe(true);

    const abortLog = events.find((e) => e.kind === 'log' && e.event === 'HTTP_REQUEST_ABORTED');
    expect(abortLog).toMatchObject({
      level: 'DEBUG',
      aborted: true,
      route: 'GET /api/v1/dealerships',
    });

    const durationMetric = events.find(
      (e) => e.kind === 'metric' && e.name === 'ui_perceived_api_duration_ms',
    );
    expect(durationMetric).toBeUndefined();
  });

  it('captures unhandled UI crashes via GlobalErrorHandler and emits ui_unhandled_error_total', () => {
    const consoleErrSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const handler = TestBed.runInInjectionContext(() => new GlobalErrorHandler());

    handler.handleError(new TypeError('Synthetic UI crash'));

    const metric = events.find(
      (e) => e.kind === 'metric' && e.name === 'ui_unhandled_error_total',
    );
    const log = events.find((e) => e.kind === 'log' && e.event === 'UNHANDLED_UI_ERROR');

    expect(metric).toMatchObject({ name: 'ui_unhandled_error_total', value: 1 });
    expect(log).toMatchObject({
      level: 'ERROR',
      context: { errorName: 'TypeError', errorMessage: 'Synthetic UI crash' },
    });
    consoleErrSpy.mockRestore();
  });

  it('caps LocalTelemetrySink ring buffer at 200 events with FIFO eviction', () => {
    const sink = new LocalTelemetrySink();
    sink.clear();

    for (let i = 1; i <= DEV_TELEMETRY_RING_BUFFER_SIZE + 25; i++) {
      sink.metric({
        kind: 'metric',
        timestamp: new Date().toISOString(),
        source: 'scheduler-ui',
        name: 'ui_cascade_reset_total',
        value: i,
      });
    }

    const buffered = sink.getBufferedEvents();
    expect(buffered).toHaveLength(DEV_TELEMETRY_RING_BUFFER_SIZE);
    const first = buffered[0];
    const last = buffered[buffered.length - 1];
    expect(first.kind === 'metric' ? first.value : 0).toBe(26);
    expect(last.kind === 'metric' ? last.value : 0).toBe(DEV_TELEMETRY_RING_BUFFER_SIZE + 25);
  });
});
