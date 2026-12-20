import { PII_BLOCKED_FIELDS } from '../../contracts/constants';

const BLOCKED_KEYS = new Set<string>(PII_BLOCKED_FIELDS);

function scrubValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => scrubValue(item));
  }
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = BLOCKED_KEYS.has(k) ? '[REDACTED]' : scrubValue(v);
    }
    return out;
  }
  return value;
}

export function scrubTelemetryContext(
  context?: Readonly<Record<string, unknown>>,
): Record<string, unknown> | undefined {
  if (!context) {
    return undefined;
  }
  return scrubValue(context) as Record<string, unknown>;
}

/**
 * Strips protocol, host, and query strings (e.g. "?q=Sarah") and normalizes dynamic
 * path parameters so telemetry logs only ever contain clean route templates.
 */
export function sanitizeRouteTemplate(method: string, rawUrl: string): string {
  let pathname = rawUrl;
  try {
    pathname = new URL(rawUrl, 'http://localhost').pathname;
  } catch {
    pathname = rawUrl.split('?')[0] ?? rawUrl;
  }

  const normalizedPath = pathname
    .replace(/\/customers\/[^/]+\/vehicles\b/, '/customers/:customerId/vehicles')
    .replace(/\/dealerships\/[^/]+\/service-bays\b/, '/dealerships/:dealershipId/service-bays')
    .replace(/\/service-bays\/[^/]+\/technicians\b/, '/service-bays/:serviceBayId/technicians');

  return `${method.toUpperCase()} ${normalizedPath}`;
}
