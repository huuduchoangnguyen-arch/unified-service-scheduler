export type VehicleTypeCode = 'ICE' | 'HYBRID' | 'EV';

export type DayOfWeek = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun';

export type AppointmentStatus = 'CONFIRMED' | 'CANCELLED';

export interface DailyOperatingHours {
  /** Local opening time in 24-hour HH:mm format (e.g. "08:00"). */
  readonly open: string;
  /** Local closing time in 24-hour HH:mm format (e.g. "17:00"). */
  readonly close: string;
}

export type OperatingHours = Record<DayOfWeek, DailyOperatingHours | null>;

export interface Customer {
  readonly id: string;
  readonly fullName: string;
  readonly email: string;
  readonly phone: string;
}

export interface VehicleType {
  readonly id: string;
  readonly code: VehicleTypeCode;
  readonly name: string;
}

export interface Vehicle {
  readonly id: string;
  readonly customerId: string;
  readonly vehicleTypeId: string;
  readonly purchasedAtDealershipId: string | null;
  readonly vin: string;
  readonly make: string;
  readonly model: string;
  readonly year: number;
  readonly licensePlate: string;
}

export interface Dealership {
  readonly id: string;
  readonly name: string;
  readonly address: string;
  /** IANA timezone identifier (e.g. "Europe/London"). */
  readonly timezone: string;
  readonly slotGranularityMinutes: number;
  readonly turnaroundBufferMinutes: number;
}

export interface QualificationType {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly description: string;
}

export interface ServiceType {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly durationMinutes: number;
  /** Array of VehicleType IDs compatible with this service. */
  readonly compatibleVehicleTypes: readonly string[];
  /** Array of QualificationType IDs required to perform this service. */
  readonly requiredQualifications: readonly string[];
}

export interface ServiceBay {
  readonly id: string;
  readonly dealershipId: string;
  readonly name: string;
  readonly maxConcurrentVehicles: number;
  readonly operatingHours: OperatingHours;
  readonly isActive: boolean;
}

export interface Technician {
  readonly id: string;
  readonly dealershipId: string;
  /** Single bay assignment in v1 (1 ServiceBay : N Technicians). */
  readonly serviceBayId: string;
  readonly fullName: string;
  /** Array of QualificationType IDs held by this technician. */
  readonly qualifications: readonly string[];
  readonly isActive: boolean;
}

export interface Appointment {
  readonly id: string;
  readonly customerId: string;
  readonly vehicleId: string;
  readonly dealershipId: string;
  readonly serviceTypeId: string;
  readonly serviceBayId: string;
  readonly technicianId: string;
  /** ISO-8601 UTC timestamp. */
  readonly startTime: string;
  /** ISO-8601 UTC timestamp (startTime + serviceType.durationMinutes). */
  readonly endTime: string;
  /** ISO-8601 UTC timestamp (endTime + dealership.turnaroundBufferMinutes). */
  readonly blockedUntil: string;
  readonly status: AppointmentStatus;
  /** ISO-8601 UTC timestamp. */
  readonly createdAt: string;
}
