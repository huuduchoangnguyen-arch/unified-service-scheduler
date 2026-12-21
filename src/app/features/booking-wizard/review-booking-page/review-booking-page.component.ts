import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { Router, RouterLink } from '@angular/router';
import { MyAppointmentsNavigationState } from '../../../contracts/api';
import { APP_ROUTES } from '../../../contracts/constants';
import { formatBookingConfirmedToast } from '../../../core/helpers/date-display.helpers';
import { ToastService } from '../../../core/notifications/toast.service';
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
  private readonly toast = inject(ToastService);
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
        outcome.appointment.dealership.timezone,
      );
      this.toast.showSuccess(toastMessage);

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
      this.toast.showError(this.bookingStore.conflictBanner()?.message ?? outcome.error.message);
      await this.router.navigate(['/', ...APP_ROUTES.BOOK_SCHEDULE.split('/')], {
        replaceUrl: true,
      });
      return;
    }

    this.toast.showError(outcome.error.message);
    this.submitError.set({
      message: outcome.error.message,
      correlationId: outcome.error.correlationId,
    });
  }
}
