import { Injectable, isDevMode } from '@angular/core';
import { DEV_TELEMETRY_RING_BUFFER_SIZE } from '../../contracts/constants';
import {
  TelemetryEvent,
  TelemetryLogEntry,
  TelemetryMetricEntry,
  TelemetrySink,
} from '../../contracts/observability';

@Injectable({ providedIn: 'root' })
export class LocalTelemetrySink implements TelemetrySink {
  private readonly buffer: TelemetryEvent[] = [];

  log(entry: TelemetryLogEntry): void {
    this.pushToBuffer(entry);

    if (!isDevMode()) {
      return;
    }

    const payload = JSON.stringify(entry);
    switch (entry.level) {
      case 'DEBUG':
        console.debug(payload);
        break;
      case 'INFO':
        console.info(payload);
        break;
      case 'WARN':
        console.warn(payload);
        break;
      case 'ERROR':
        console.error(payload);
        break;
    }
  }

  metric(entry: TelemetryMetricEntry): void {
    this.pushToBuffer(entry);
  }

  getBufferedEvents(): readonly TelemetryEvent[] {
    return [...this.buffer];
  }

  clear(): void {
    this.buffer.length = 0;
  }

  private pushToBuffer(event: TelemetryEvent): void {
    if (!isDevMode()) {
      return;
    }
    this.buffer.push(event);
    if (this.buffer.length > DEV_TELEMETRY_RING_BUFFER_SIZE) {
      this.buffer.shift();
    }
  }
}
