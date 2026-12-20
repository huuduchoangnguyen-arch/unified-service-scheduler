import { Pipe, PipeTransform } from '@angular/core';
import { ServiceBay } from '../../contracts/entities';
import { formatOperatingHoursSummary } from '../../core/helpers/date-display.helpers';

@Pipe({ name: 'operatingHours' })
export class OperatingHoursPipe implements PipeTransform {
  transform(bay: ServiceBay): string {
    return formatOperatingHoursSummary(bay);
  }
}
