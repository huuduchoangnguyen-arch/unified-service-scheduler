import { inject, Injectable } from '@angular/core';
import { BookingFunnelStep, CascadeResetTrigger } from '../../contracts/constants';
import {
  TelemetryEvent,
  TelemetryLogEntry,
  TelemetryLogLevel,
  TelemetryMetricEntry,
  TelemetrySink,
} from '../../contracts/observability';
import { TELEMETRY_SINK } from '../../contracts/tokens';
import { LocalTelemetrySink } from './local-telemetry-sink';
import { scrubTelemetryContext } from './pii-scrubber';

@Injectable({ providedIn: 'root' })
export class ObservabilityService {
  private readonly sink: TelemetrySink =
    inject(TELEMETRY_SINK, { optional: true }) ?? inject(LocalTelemetrySink);

  log(params: {
    readonly level: TelemetryLogLevel;
    readonly event: string;
    readonly correlationId?: string;
    readonly route?: string;
    readonly httpStatus?: number;
    readonly durationMs?: number;
    readonly aborted?: boolean;
    readonly context?: Readonly<Record<string, unknown>>;
  }): void {
    const entry: TelemetryLogEntry = {
      kind: 'log',
      timestamp: new Date().toISOString(),
      level: params.level,
      source: 'scheduler-ui',
      event: params.event,
      ...(params.correlationId !== undefined ? { correlationId: params.correlationId } : {}),
      ...(params.route !== undefined ? { route: params.route } : {}),
      ...(params.httpStatus !== undefined ? { httpStatus: params.httpStatus } : {}),
      ...(params.durationMs !== undefined ? { durationMs: Math.round(params.durationMs) } : {}),
      ...(params.aborted !== undefined ? { aborted: params.aborted } : {}),
      ...(params.context !== undefined ? { context: scrubTelemetryContext(params.context) } : {}),
    };
    this.sink.log(entry);
  }

  trackFunnelStep(
    step: BookingFunnelStep,
    correlationId?: string,
    tags?: Readonly<Record<string, string | number | boolean>>,
  ): void {
    const metric: TelemetryMetricEntry = {
      kind: 'metric',
      timestamp: new Date().toISOString(),
      source: 'scheduler-ui',
      name: 'ui_funnel_step_completed',
      value: 1,
      ...(correlationId ? { correlationId } : {}),
      tags: { step, ...tags },
    };
    this.sink.metric(metric);

    this.log({
      level: 'INFO',
      event: 'FUNNEL_STEP_COMPLETED',
      correlationId,
      context: { step, ...tags },
    });
  }

  trackCascadeReset(trigger: CascadeResetTrigger, correlationId?: string): void {
    this.sink.metric({
      kind: 'metric',
      timestamp: new Date().toISOString(),
      source: 'scheduler-ui',
      name: 'ui_cascade_reset_total',
      value: 1,
      ...(correlationId ? { correlationId } : {}),
      tags: { trigger },
    });

    this.log({
      level: 'INFO',
      event: 'CASCADE_RESET',
      correlationId,
      context: { trigger },
    });
  }

  trackPerceivedApiDuration(
    route: string,
    durationMs: number,
    httpStatus: number,
    correlationId?: string,
  ): void {
    this.sink.metric({
      kind: 'metric',
      timestamp: new Date().toISOString(),
      source: 'scheduler-ui',
      name: 'ui_perceived_api_duration_ms',
      value: Math.round(durationMs),
      ...(correlationId ? { correlationId } : {}),
      tags: { route, httpStatus },
    });
  }

  trackUnhandledError(error: unknown): void {
    const message = error instanceof Error ? error.message : String(error);
    const name = error instanceof Error ? error.name : 'UnknownError';

    this.sink.metric({
      kind: 'metric',
      timestamp: new Date().toISOString(),
      source: 'scheduler-ui',
      name: 'ui_unhandled_error_total',
      value: 1,
      tags: { errorName: name },
    });

    this.log({
      level: 'ERROR',
      event: 'UNHANDLED_UI_ERROR',
      context: { errorName: name, errorMessage: message },
    });
  }

  getBufferedEvents(): readonly TelemetryEvent[] {
    return this.sink.getBufferedEvents?.() ?? [];
  }
}
