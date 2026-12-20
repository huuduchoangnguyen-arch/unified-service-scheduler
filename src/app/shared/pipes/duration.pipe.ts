import { Pipe, PipeTransform } from '@angular/core';
import { formatDurationLabel } from '../../core/helpers/date-display.helpers';

@Pipe({ name: 'duration' })
export class DurationPipe implements PipeTransform {
  transform(minutes: number): string {
    return formatDurationLabel(minutes);
  }
}
