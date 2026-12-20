import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { Router, RouterLink } from '@angular/router';
import { MyAppointmentsNavigationState } from '../../../contracts/api';
import { APP_ROUTES, SUCCESS_TOAST_DURATION_MS } from '../../../contracts/constants';
import { formatBookingConfirmedToast } from '../../../core/helpers/date-display.helpers';
import { BookingStore } from '../../../core/stores/booking.store';
import { ReferenceCatalogStore } from '../../../core/stores/reference-catalog.store';
import { DurationPipe } from '../../../shared/pipes/duration.pipe';
import { LocalDatePipe } from '../../../shared/pipes/local-date.pipe';
import { SubmitErrorState } from './review-booking-page.model';

@Component({
  selector: 'app-review-booking-page',
  imports: [
    MatButtonModule,
    MatIconModule,
    MatProgressSpinnerModule,
    MatSnackBarModule,
    RouterLink,
    DurationPipe,
    LocalDatePipe,
  ],
  templateUrl: './review-booking-page.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ReviewBookingPageComponent {
  protected readonly bookingStore = inject(BookingStore);
  protected readonly catalogs = inject(ReferenceCatalogStore);
  private readonly snackBar = inject(MatSnackBar);
  private readonly router = inject(Router);

  protected readonly submitError = signal<SubmitErrorState | null>(null);

  protected async onConfirm(): Promise<void> {
    if (this.bookingStore.isSubmitting()) {
      return;
    }
    this.submitError.set(null);

    const outcome = await this.bookingStore.confirmBooking();

    if (outcome.status === 'confirmed') {
      const toastMessage = formatBookingConfirmedToast(
        outcome.appointment.localDate,
        outcome.appointment.localStartTime,
      );
      this.snackBar.open(toastMessage, 'Dismiss', {
        duration: SUCCESS_TOAST_DURATION_MS,
      });

      const navState: MyAppointmentsNavigationState = {
        highlightAppointmentId: outcome.appointment.id,
        correlationId: outcome.correlationId,
      };
      await this.router.navigate(['/'], {
        replaceUrl: true,
        state: navState,
      });
      return;
    }

    if (outcome.status === 'conflict') {
      await this.router.navigate(['/', ...APP_ROUTES.BOOK_SCHEDULE.split('/')], {
        replaceUrl: true,
      });
      return;
    }

    this.submitError.set({
      message: outcome.error.message,
      correlationId: outcome.error.correlationId,
    });
  }
}
