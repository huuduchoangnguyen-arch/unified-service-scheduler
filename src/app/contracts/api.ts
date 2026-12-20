import {
  AppointmentStatus,
  DailyOperatingHours,
  ServiceBay,
  VehicleTypeCode,
} from './entities';

export interface ServiceBayOption extends ServiceBay {
  readonly qualifiedTechnicianCount: number;
}

export type AvailabilityEventScope = 'SERVICE_BAY' | 'BOTH' | 'TECHNICIAN';

export type AvailabilityEventLabel =
  | 'Your Booking'
  | 'Bay Stall Occupied'
  | 'Technician Unavailable';

export interface AvailabilityEvent {
  readonly id: string;
  readonly scope: AvailabilityEventScope;
  /** ISO-8601 UTC timestamp. */
  readonly startTime: string;
  /** ISO-8601 UTC timestamp. */
  readonly endTime: string;
  /** ISO-8601 UTC timestamp. */
  readonly blockedUntil: string;
  /** Dealership-local start time (HH:mm). */
  readonly localStartTime: string;
  /** Dealership-local end time (HH:mm). */
  readonly localEndTime: string;
  /** Dealership-local blockedUntil time (HH:mm). */
  readonly localBlockedUntil: string;
  readonly isOwnBooking: boolean;
  readonly label: AvailabilityEventLabel;
}

export interface BookableSlot {
  /** ISO-8601 UTC timestamp. */
  readonly startTime: string;
  /** ISO-8601 UTC timestamp. */
  readonly endTime: string;
  /** Dealership-local start time (HH:mm). */
  readonly localStartTime: string;
  /** Dealership-local end time (HH:mm). */
  readonly localEndTime: string;
  readonly remainingBayCapacity: number;
}

export type DayUnavailableReason = 'PAST_DATE' | 'BAY_CLOSED' | 'NO_SLOTS_AVAILABLE';

export interface DayAvailability {
  /** Local date in dealership timezone (YYYY-MM-DD). */
  readonly date: string;
  readonly operatingHours: DailyOperatingHours | null;
  readonly events: readonly AvailabilityEvent[];
  readonly slots: readonly BookableSlot[];
  readonly unavailableReason?: DayUnavailableReason;
}

export interface WeekTimeBounds {
  readonly earliestOpen: string;
  readonly latestClose: string;
}

export interface AvailabilityQueryParams {
  readonly dealershipId: string;
  readonly serviceTypeId: string;
  readonly serviceBayId: string;
  readonly technicianId: string;
  /** Local start date (YYYY-MM-DD) in dealership timezone. */
  readonly from: string;
  /** Local end date (YYYY-MM-DD) in dealership timezone. */
  readonly to: string;
}

export interface AvailabilityResponse {
  readonly dealershipId: string;
  readonly serviceBayId: string;
  readonly technicianId: string;
  readonly timezone: string;
  readonly maxConcurrentVehicles: number;
  readonly serviceDurationMinutes: number;
  readonly turnaroundBufferMinutes: number;
  readonly slotGranularityMinutes: number;
  readonly weekTimeBounds: WeekTimeBounds;
  readonly days: readonly DayAvailability[];
}

export interface CreateAppointmentRequest {
  readonly customerId: string;
  readonly vehicleId: string;
  readonly dealershipId: string;
  readonly serviceTypeId: string;
  readonly serviceBayId: string;
  readonly technicianId: string;
  /** ISO-8601 UTC timestamp. */
  readonly startTime: string;
}

export interface AppointmentCardCustomer {
  readonly id: string;
  readonly fullName: string;
}

export interface AppointmentCardVehicle {
  readonly id: string;
  readonly label: string;
  readonly make: string;
  readonly model: string;
  readonly year: number;
  readonly licensePlate: string;
  readonly vehicleTypeCode: VehicleTypeCode;
  readonly vehicleTypeName: string;
}

export interface AppointmentCardDealership {
  readonly id: string;
  readonly name: string;
  readonly address: string;
  readonly timezone: string;
}

export interface AppointmentCardServiceType {
  readonly id: string;
  readonly name: string;
  readonly durationMinutes: number;
}

export interface AppointmentCardServiceBay {
  readonly id: string;
  readonly name: string;
  readonly maxConcurrentVehicles: number;
}

export interface AppointmentCardTechnician {
  readonly id: string;
  readonly fullName: string;
}

/**
 * Self-contained card shape returned by both POST /api/v1/appointments (201 Created)
 * and GET /api/v1/appointments?customerId={id}.
 */
export interface AppointmentCard {
  readonly id: string;
  readonly status: AppointmentStatus;
  /** ISO-8601 UTC timestamp. */
  readonly startTime: string;
  /** ISO-8601 UTC timestamp. */
  readonly endTime: string;
  /** ISO-8601 UTC timestamp. */
  readonly blockedUntil: string;
  /** Dealership-local date (YYYY-MM-DD). */
  readonly localDate: string;
  /** Dealership-local start time (HH:mm). */
  readonly localStartTime: string;
  /** Dealership-local end time (HH:mm). */
  readonly localEndTime: string;
  readonly customer: AppointmentCardCustomer;
  readonly vehicle: AppointmentCardVehicle;
  readonly dealership: AppointmentCardDealership;
  readonly serviceType: AppointmentCardServiceType;
  readonly serviceBay: AppointmentCardServiceBay;
  readonly technician: AppointmentCardTechnician;
  /** ISO-8601 UTC timestamp. */
  readonly createdAt: string;
}

export interface CreateAppointmentResult {
  readonly appointment: AppointmentCard;
  readonly idempotencyReplayed: boolean;
  readonly correlationId: string;
}

export type ApiErrorCode =
  | 'INCOMPATIBLE_SERVICE'
  | 'UNQUALIFIED_TECHNICIAN'
  | 'INVALID_BAY_TECHNICIAN_PAIR'
  | 'DEALERSHIP_MISMATCH'
  | 'INVALID_SLOT'
  | 'RESOURCE_NOT_FOUND'
  | 'SLOT_UNAVAILABLE'
  | 'BAD_REQUEST';

export type ConflictSource =
  | 'SERVICE_BAY_CAPACITY_FULL'
  | 'TECHNICIAN_UNAVAILABLE'
  | 'BOTH';

export interface ApiErrorDetails {
  readonly conflictSource?: ConflictSource;
  readonly field?: string;
  readonly reason?: string;
}

export interface ApiErrorResponse {
  readonly code: ApiErrorCode;
  readonly message: string;
  readonly correlationId: string;
  readonly details?: ApiErrorDetails;
}

export interface MyAppointmentsNavigationState {
  readonly highlightAppointmentId?: string;
  readonly correlationId?: string;
}

export function isApiErrorResponse(value: unknown): value is ApiErrorResponse {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate['code'] === 'string' &&
    typeof candidate['message'] === 'string' &&
    typeof candidate['correlationId'] === 'string'
  );
}
