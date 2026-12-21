import { HttpContextToken } from '@angular/common/http';
import { InjectionToken } from '@angular/core';
import { API_BASE_PATH } from './constants';
import { TelemetrySink } from './observability';

/**
 * Shared correlation ID passed across multi-step flows such as:
 * - POST /appointments -> 201 -> navigate / -> GET /appointments
 * - POST /appointments -> 409 -> GET /availability
 */
export const CORRELATION_ID_CTX = new HttpContextToken<string | null>(() => null);

/**
 * Swappable base URL for the REST API (defaults to "/api/v1" for MSW v2 in v1).
 */
export const API_BASE_URL = new InjectionToken<string>('API_BASE_URL', {
  providedIn: 'root',
  factory: () => API_BASE_PATH,
});

/**
 * Pluggable observability sink (v1: local console + dev ring buffer; prod: OpenTelemetry).
 */
export const TELEMETRY_SINK = new InjectionToken<TelemetrySink>('TELEMETRY_SINK');

/**
 * Injectable clock provider enabling deterministic time-based UI tests.
 */
export const APP_CLOCK = new InjectionToken<() => Date>('APP_CLOCK', {
  providedIn: 'root',
  factory: () => () => new Date(),
});
