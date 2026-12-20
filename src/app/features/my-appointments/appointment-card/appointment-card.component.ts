import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { AppointmentCard } from '../../../contracts/api';
import { formatDurationLabel, formatLocalDateFull } from '../../../core/helpers/date-display.helpers';

@Component({
  selector: 'app-appointment-card',
  imports: [MatIconModule],
  templateUrl: './appointment-card.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    class: 'block',
  },
})
export class AppointmentCardComponent {
  readonly appointment = input.required<AppointmentCard>();
  readonly isPast = input<boolean>(false);
  readonly isHighlighted = input<boolean>(false);

  protected readonly formattedDate = computed(() =>
    formatLocalDateFull(this.appointment().localDate),
  );

  protected readonly durationLabel = computed(() =>
    formatDurationLabel(this.appointment().serviceType.durationMinutes),
  );
}
