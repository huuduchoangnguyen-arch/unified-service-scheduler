import {
  ApiErrorCode,
  ApiErrorDetails,
  ConflictSource,
  CreateAppointmentRequest,
} from '../contracts/api';
import {
  Appointment,
  Customer,
  Dealership,
  ServiceBay,
  ServiceType,
  Technician,
  Vehicle,
} from '../contracts/entities';
import { evaluateBayCapacity } from './bay-capacity-evaluator';
import {
  hasRequiredQualifications,
  isServiceCompatibleWithVehicle,
  isTechnicianAssignedToBay,
  isTechnicianAvailable,
} from './technician-checker';
import {
  formatAppointmentLocalTimes,
  formatUtcToLocalDate,
  getDayOfWeek,
  getLocalMinutesOfDay,
  localDateTimeToUtcMs,
  parseHhMm,
} from './timezone-utils';

const MS_PER_MINUTE = 60_000;

export interface ValidateBookingInput {
  readonly request: CreateAppointmentRequest;
  readonly customer: Customer | undefined;
  readonly vehicle: Vehicle | undefined;
  readonly dealership: Dealership | undefined;
  readonly serviceType: ServiceType | undefined;
  readonly serviceBay: ServiceBay | undefined;
  readonly technician: Technician | undefined;
  readonly appointments: readonly Appointment[];
  /** Injectable clock for deterministic testing. */
  readonly now?: Date;
}

export interface BookingValidationSuccess {
  readonly ok: true;
  readonly startTime: string;
  readonly endTime: string;
  readonly blockedUntil: string;
  readonly localDate: string;
  readonly localStartTime: string;
  readonly localEndTime: string;
}

export interface BookingValidationFailure {
  readonly ok: false;
  readonly httpStatus: 400 | 404 | 409;
  readonly code: ApiErrorCode;
  readonly message: string;
  readonly details?: ApiErrorDetails;
}

export type BookingValidationVerdict = BookingValidationSuccess | BookingValidationFailure;

function fail(
  httpStatus: 400 | 404 | 409,
  code: ApiErrorCode,
  message: string,
  details?: ApiErrorDetails,
): BookingValidationFailure {
  return details ? { ok: false, httpStatus, code, message, details } : { ok: false, httpStatus, code, message };
}

/**
 * Pure, stateless atomic booking validator executed on POST /api/v1/appointments.
 * Re-verifies existence, dealership hierarchy, bay-technician pairing, vehicle-service
 * compatibility, technician qualifications, bay operating window, sweep-line bay capacity,
 * and technician exclusivity.
 */
export function validateAndCheckConflict(input: ValidateBookingInput): BookingValidationVerdict {
  const {
    request,
    customer,
    vehicle,
    dealership,
    serviceType,
    serviceBay,
    technician,
    appointments,
    now = new Date(),
  } = input;

  if (!customer) {
    return fail(404, 'RESOURCE_NOT_FOUND', 'Customer was not found.', { field: 'customerId' });
  }
  if (!vehicle || vehicle.customerId !== customer.id) {
    return fail(404, 'RESOURCE_NOT_FOUND', 'Vehicle was not found for this customer.', {
      field: 'vehicleId',
    });
  }
  if (!dealership) {
    return fail(404, 'RESOURCE_NOT_FOUND', 'Dealership was not found.', { field: 'dealershipId' });
  }
  if (!serviceType) {
    return fail(404, 'RESOURCE_NOT_FOUND', 'Service type was not found.', {
      field: 'serviceTypeId',
    });
  }
  if (!serviceBay) {
    return fail(404, 'RESOURCE_NOT_FOUND', 'Service bay was not found.', {
      field: 'serviceBayId',
    });
  }
  if (!technician) {
    return fail(404, 'RESOURCE_NOT_FOUND', 'Technician was not found.', { field: 'technicianId' });
  }

  if (serviceBay.dealershipId !== dealership.id || technician.dealershipId !== dealership.id) {
    return fail(
      400,
      'DEALERSHIP_MISMATCH',
      'The selected service bay or technician does not belong to the chosen dealership.',
    );
  }

  if (!isTechnicianAssignedToBay(technician, serviceBay.id)) {
    return fail(
      400,
      'INVALID_BAY_TECHNICIAN_PAIR',
      'The selected technician is not assigned to the chosen service bay.',
    );
  }

  if (!isServiceCompatibleWithVehicle(vehicle, serviceType)) {
    return fail(
      400,
      'INCOMPATIBLE_SERVICE',
      'The selected service is not compatible with this vehicle type.',
    );
  }

  if (!hasRequiredQualifications(technician, serviceType)) {
    return fail(
      400,
      'UNQUALIFIED_TECHNICIAN',
      'The selected technician does not hold all qualifications required for this service.',
    );
  }

  if (!serviceBay.isActive || !technician.isActive) {
    return fail(
      400,
      'INVALID_SLOT',
      'The selected service bay or technician is not currently active.',
    );
  }

  const startTimeMs = Date.parse(request.startTime);
  if (Number.isNaN(startTimeMs)) {
    return fail(400, 'INVALID_SLOT', 'The requested start time is not a valid ISO-8601 timestamp.');
  }

  if (startTimeMs <= now.getTime()) {
    return fail(400, 'INVALID_SLOT', 'Appointments must be scheduled for a future time slot.');
  }

  if (startTimeMs % MS_PER_MINUTE !== 0) {
    return fail(
      400,
      'INVALID_SLOT',
      'The requested start time must align to whole minutes and dealership slot granularity.',
    );
  }

  const timezone = dealership.timezone;
  const localDate = formatUtcToLocalDate(startTimeMs, timezone);
  const localMinutes = getLocalMinutesOfDay(startTimeMs, timezone);

  if (localMinutes % dealership.slotGranularityMinutes !== 0) {
    return fail(
      400,
      'INVALID_SLOT',
      `Start time must align to ${dealership.slotGranularityMinutes}-minute intervals in ${timezone}.`,
    );
  }

  const dayHours = serviceBay.operatingHours[getDayOfWeek(localDate)];
  if (!dayHours) {
    return fail(400, 'INVALID_SLOT', 'The selected service bay is closed on this day.');
  }

  const openParsed = parseHhMm(dayHours.open);
  const closeParsed = parseHhMm(dayHours.close);
  const openUtcMs = localDateTimeToUtcMs(localDate, openParsed.hours, openParsed.minutes, timezone);
  const closeUtcMs = localDateTimeToUtcMs(
    localDate,
    closeParsed.hours,
    closeParsed.minutes,
    timezone,
  );

  const endTimeMs = startTimeMs + serviceType.durationMinutes * MS_PER_MINUTE;
  const blockedUntilMs = endTimeMs + dealership.turnaroundBufferMinutes * MS_PER_MINUTE;

  if (startTimeMs < openUtcMs || blockedUntilMs > closeUtcMs) {
    return fail(
      400,
      'INVALID_SLOT',
      'The service duration including turnaround buffer falls outside the service bay operating hours.',
    );
  }

  const bayEval = evaluateBayCapacity(
    appointments,
    serviceBay.id,
    serviceBay.maxConcurrentVehicles,
    startTimeMs,
    blockedUntilMs,
  );
  const techAvailable = isTechnicianAvailable(
    appointments,
    technician.id,
    startTimeMs,
    blockedUntilMs,
  );

  if (!bayEval.hasCapacity || !techAvailable) {
    const conflictSource: ConflictSource =
      !bayEval.hasCapacity && !techAvailable
        ? 'BOTH'
        : !bayEval.hasCapacity
          ? 'SERVICE_BAY_CAPACITY_FULL'
          : 'TECHNICIAN_UNAVAILABLE';

    const message =
      conflictSource === 'BOTH'
        ? 'The selected service bay is at maximum capacity and the technician is already booked for this time window.'
        : conflictSource === 'SERVICE_BAY_CAPACITY_FULL'
          ? 'The selected service bay has reached maximum concurrent capacity for this time window.'
          : 'The selected technician is no longer available for this time window.';

    return fail(409, 'SLOT_UNAVAILABLE', message, { conflictSource });
  }

  const startTimeIso = new Date(startTimeMs).toISOString();
  const endTimeIso = new Date(endTimeMs).toISOString();
  const blockedUntilIso = new Date(blockedUntilMs).toISOString();
  const localTimes = formatAppointmentLocalTimes(startTimeIso, endTimeIso, timezone);

  return {
    ok: true,
    startTime: startTimeIso,
    endTime: endTimeIso,
    blockedUntil: blockedUntilIso,
    ...localTimes,
  };
}
