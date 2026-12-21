export const API_BASE_PATH = '/api/v1' as const;

export const HTTP_HEADERS = {
  CORRELATION_ID: 'X-Correlation-Id',
  IDEMPOTENCY_KEY: 'Idempotency-Key',
  IDEMPOTENCY_REPLAYED: 'X-Idempotency-Replayed',
  DEMO_CUSTOMER_ID: 'X-Demo-Customer-Id',
} as const;

export const APP_ROUTES = {
  MY_APPOINTMENTS: '',
  BOOK_SERVICE: 'book/service',
  BOOK_SCHEDULE: 'book/schedule',
  BOOK_REVIEW: 'book/review',
} as const;

export const BOOKING_FUNNEL_STEPS = {
  CREATE_APPOINTMENT_CLICKED: 'CREATE_APPOINTMENT_CLICKED',
  PAGE_1_VEHICLE_SERVICE: 'PAGE_1_VEHICLE_SERVICE',
  PAGE_2_SCHEDULE: 'PAGE_2_SCHEDULE',
  PAGE_3_CONFIRMED: 'PAGE_3_CONFIRMED',
} as const;

export type BookingFunnelStep =
  (typeof BOOKING_FUNNEL_STEPS)[keyof typeof BOOKING_FUNNEL_STEPS];

export type CascadeResetTrigger =
  | 'customer'
  | 'vehicle'
  | 'serviceType'
  | 'dealership'
  | 'serviceBay'
  | 'technician';

/** Fields that must never appear in structured telemetry logs (Section 7.2). */
export const PII_BLOCKED_FIELDS = [
  'fullName',
  'email',
  'phone',
  'vin',
  'licensePlate',
] as const;

export const DEFAULT_SLOT_GRANULARITY_MINUTES = 30;
export const DEFAULT_TURNAROUND_BUFFER_MINUTES = 15;
export const AUTOCOMPLETE_DEBOUNCE_MS = 250;
export const SUCCESS_TOAST_DURATION_MS = 5000;
export const ERROR_TOAST_DURATION_MS = 6000;
export const DEV_TELEMETRY_RING_BUFFER_SIZE = 200;
