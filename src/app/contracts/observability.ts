export type TelemetryLogLevel = 'DEBUG' | 'INFO' | 'WARN' | 'ERROR';

export type TelemetrySource = 'scheduler-ui' | 'scheduler-api';

export type FrontendMetricName =
  | 'ui_funnel_step_completed'
  | 'ui_cascade_reset_total'
  | 'ui_perceived_api_duration_ms'
  | 'ui_unhandled_error_total';

export type BackendMetricName =
  | 'api_availability_duration_ms'
  | 'api_booking_confirm_duration_ms'
  | 'api_booking_conflict_ratio'
  | 'api_idempotent_replay_total'
  | 'api_http_5xx_ratio'
  | 'api_zero_qualified_bay_ratio';

export type TelemetryMetricName = FrontendMetricName | BackendMetricName;

export interface TelemetryLogEntry {
  readonly kind: 'log';
  readonly timestamp: string;
  readonly level: TelemetryLogLevel;
  readonly source: TelemetrySource;
  readonly event: string;
  readonly correlationId?: string;
  readonly route?: string;
  readonly httpStatus?: number;
  readonly durationMs?: number;
  readonly aborted?: boolean;
  readonly context?: Readonly<Record<string, unknown>>;
}

export interface TelemetryMetricEntry {
  readonly kind: 'metric';
  readonly timestamp: string;
  readonly source: TelemetrySource;
  readonly name: TelemetryMetricName;
  readonly value: number;
  readonly correlationId?: string;
  readonly tags?: Readonly<Record<string, string | number | boolean>>;
}

export type TelemetryEvent = TelemetryLogEntry | TelemetryMetricEntry;

export interface TelemetrySink {
  log(entry: TelemetryLogEntry): void;
  metric(entry: TelemetryMetricEntry): void;
  getBufferedEvents?(): readonly TelemetryEvent[];
  clear?(): void;
}
