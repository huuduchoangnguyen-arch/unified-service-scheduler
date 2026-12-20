import { Appointment, ServiceType, Technician, Vehicle } from '../contracts/entities';
import { intervalsOverlap } from './timezone-utils';

export function isServiceCompatibleWithVehicle(
  vehicle: Vehicle,
  serviceType: ServiceType,
): boolean {
  return serviceType.compatibleVehicleTypes.includes(vehicle.vehicleTypeId);
}

export function isTechnicianAssignedToBay(
  technician: Technician,
  serviceBayId: string,
): boolean {
  return technician.serviceBayId === serviceBayId;
}

export function hasRequiredQualifications(
  technician: Technician,
  serviceType: ServiceType,
): boolean {
  return serviceType.requiredQualifications.every((requiredId) =>
    technician.qualifications.includes(requiredId),
  );
}

export function isTechnicianEligibleForBayService(
  technician: Technician,
  serviceBayId: string,
  serviceType: ServiceType,
): boolean {
  return (
    technician.isActive &&
    isTechnicianAssignedToBay(technician, serviceBayId) &&
    hasRequiredQualifications(technician, serviceType)
  );
}

/**
 * Verifies the technician has zero overlapping CONFIRMED bookings across [candStartMs, candBlockedUntilMs).
 */
export function isTechnicianAvailable(
  appointments: readonly Appointment[],
  technicianId: string,
  candStartMs: number,
  candBlockedUntilMs: number,
): boolean {
  for (const apt of appointments) {
    if (apt.status !== 'CONFIRMED' || apt.technicianId !== technicianId) {
      continue;
    }

    const aptStartMs = Date.parse(apt.startTime);
    const aptBlockedUntilMs = Date.parse(apt.blockedUntil);

    if (intervalsOverlap(aptStartMs, aptBlockedUntilMs, candStartMs, candBlockedUntilMs)) {
      return false;
    }
  }

  return true;
}
