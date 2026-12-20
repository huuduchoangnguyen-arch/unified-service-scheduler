import { PII_BLOCKED_FIELDS } from '../contracts/constants';
import {
  BackendMetricName,
  TelemetryLogEntry,
  TelemetryLogLevel,
  TelemetryMetricEntry,
  TelemetrySink,
} from '../contracts/observability';

let activeServerTelemetrySink: TelemetrySink | null = null;

export function setMockServerTelemetrySink(sink: TelemetrySink | null): void {
  activeServerTelemetrySink = sink;
}

function scrubPii(context?: Readonly<Record<string, unknown>>): Record<string, unknown> | undefined {
  if (!context) {
    return undefined;
  }
  const blocked = new Set<string>(PII_BLOCKED_FIELDS);
  const cleaned: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(context)) {
    if (blocked.has(key)) {
      cleaned[key] = '[REDACTED]';
    } else {
      cleaned[key] = value;
    }
  }
  return cleaned;
}

export function emitServerLog(params: {
  readonly level: TelemetryLogLevel;
  readonly event: string;
  readonly correlationId: string;
  readonly route: string;
  readonly httpStatus: number;
  readonly durationMs: number;
  readonly context?: Readonly<Record<string, unknown>>;
}): void {
  const entry: TelemetryLogEntry = {
    kind: 'log',
    timestamp: new Date().toISOString(),
    level: params.level,
    source: 'scheduler-api',
    event: params.event,
    correlationId: params.correlationId,
    route: params.route,
    httpStatus: params.httpStatus,
    durationMs: Math.round(params.durationMs),
    context: scrubPii(params.context),
  };

  activeServerTelemetrySink?.log(entry);
}

export function emitServerMetric(params: {
  readonly name: BackendMetricName;
  readonly value: number;
  readonly correlationId: string;
  readonly tags?: Readonly<Record<string, string | number | boolean>>;
}): void {
  const entry: TelemetryMetricEntry = {
    kind: 'metric',
    timestamp: new Date().toISOString(),
    source: 'scheduler-api',
    name: params.name,
    value: params.value,
    correlationId: params.correlationId,
    tags: params.tags,
  };

  activeServerTelemetrySink?.metric(entry);
}
