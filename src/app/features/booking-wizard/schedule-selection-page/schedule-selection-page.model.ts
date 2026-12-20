import { Technician } from '../../../contracts/entities';

export interface TechnicianOptionViewModel {
  readonly technician: Technician;
  readonly qualificationsSummary: string;
}

export interface AvailabilityResourceParams {
  readonly dealershipId: string;
  readonly serviceTypeId: string;
  readonly serviceBayId: string;
  readonly technicianId: string;
  readonly from: string;
  readonly to: string;
  readonly customerId: string | null;
}
