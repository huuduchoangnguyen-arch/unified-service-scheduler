import { ServiceType } from '../../../contracts/entities';

export interface ServiceOptionViewModel {
  readonly service: ServiceType;
  readonly qualificationNames: readonly string[];
}
