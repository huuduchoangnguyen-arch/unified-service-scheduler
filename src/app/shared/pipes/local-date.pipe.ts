import { Pipe, PipeTransform } from '@angular/core';
import { formatLocalDateFull, formatLocalDateShort } from '../../core/helpers/date-display.helpers';

@Pipe({ name: 'localDate' })
export class LocalDatePipe implements PipeTransform {
  transform(value: string, style: 'full' | 'short' = 'full'): string {
    return style === 'short' ? formatLocalDateShort(value) : formatLocalDateFull(value);
  }
}
