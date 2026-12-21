import {
  afterRenderEffect,
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  OnInit,
  signal,
  viewChild,
} from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { Router } from '@angular/router';
import { AppointmentCard, MyAppointmentsNavigationState } from '../../../contracts/api';
import { APP_ROUTES } from '../../../contracts/constants';
import { APP_CLOCK } from '../../../contracts/tokens';
import { SchedulerApiError } from '../../../core/api/scheduler-api-error';
import { SchedulerApiService } from '../../../core/api/scheduler-api.service';
import { partitionAppointments } from '../../../core/helpers/date-display.helpers';
import { ToastService } from '../../../core/notifications/toast.service';
import { BookingStore } from '../../../core/stores/booking.store';
import { ReferenceCatalogStore } from '../../../core/stores/reference-catalog.store';
import { AppointmentCardComponent } from '../appointment-card/appointment-card.component';

@Component({
  selector: 'app-my-appointments-page',
  imports: [MatButtonModule, MatIconModule, MatProgressSpinnerModule, AppointmentCardComponent],
  templateUrl: './my-appointments-page.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MyAppointmentsPageComponent implements OnInit {
  private readonly api = inject(SchedulerApiService);
  private readonly catalogs = inject(ReferenceCatalogStore);
  private readonly bookingStore = inject(BookingStore);
  private readonly router = inject(Router);
  private readonly hostEl = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly clock = inject(APP_CLOCK);
  private readonly toast = inject(ToastService);

  private readonly pageHeading = viewChild<ElementRef<HTMLElement>>('pageHeading');

  protected readonly highlightedId = signal<string | null>(null);
  private readonly bootstrapError = signal<string | null>(null);
  private readonly pendingFocus = signal<boolean>(false);

  private pendingCorrelationId: string | undefined;

  private readonly appointmentsResource = rxResource<
    readonly AppointmentCard[],
    { readonly customerId: string } | undefined
  >({
    params: () => {
      const customerId = this.catalogs.activeCustomerId();
      return customerId ? { customerId } : undefined;
    },
    stream: ({ params }) => {
      const correlationId = this.pendingCorrelationId;
      this.pendingCorrelationId = undefined;
      return this.api.getAppointments(params.customerId, 'CONFIRMED', correlationId);
    },
  });

  protected readonly isLoading = computed<boolean>(
    () =>
      (!this.catalogs.customersLoaded() && !this.bootstrapError()) ||
      this.appointmentsResource.isLoading(),
  );

  protected readonly errorMessage = computed<string | null>(() => {
    const bootErr = this.bootstrapError();
    if (bootErr) {
      return bootErr;
    }
    const err = this.appointmentsResource.error();
    if (!err) {
      return null;
    }
    return err instanceof SchedulerApiError
      ? err.message
      : 'Unable to load your appointments right now.';
  });

  private readonly partitioned = computed(() => {
    const cards = this.appointmentsResource.hasValue() ? this.appointmentsResource.value() : [];
    return partitionAppointments(cards, this.clock());
  });

  protected readonly upcomingAppointments = computed(() => this.partitioned().upcoming);
  protected readonly pastAppointments = computed(() => this.partitioned().past);

  constructor() {
    const navState = (this.router.currentNavigation()?.extras.state ??
      (typeof history !== 'undefined' ? history.state : undefined)) as
      | MyAppointmentsNavigationState
      | undefined;

    if (navState?.highlightAppointmentId) {
      this.highlightedId.set(navState.highlightAppointmentId);
      this.pendingFocus.set(true);
    }
    if (navState?.correlationId) {
      this.pendingCorrelationId = navState.correlationId;
    }

    // Shift focus after Angular finishes rendering the highlighted card (WCAG 2.1 AA)
    afterRenderEffect({
      write: () => {
        if (!this.pendingFocus() || this.isLoading() || !this.appointmentsResource.hasValue()) {
          return;
        }
        this.pendingFocus.set(false);
        const highlight = this.highlightedId();
        const highlightedCard = highlight
          ? this.hostEl.nativeElement.querySelector<HTMLElement>(
              `[data-appointment-id="${highlight}"]`,
            )
          : null;

        if (highlightedCard) {
          highlightedCard.focus();
        } else {
          this.pageHeading()?.nativeElement.focus();
        }
      },
    });

    effect(() => {
      const message = this.errorMessage();
      if (message) {
        this.toast.showError(message);
      }
    });
  }

  ngOnInit(): void {
    // Fast landing boot: only fetches /customers (appointmentsResource reacts once activeCustomerId resolves)
    void this.catalogs.ensureCustomersLoaded(this.pendingCorrelationId).catch((err: unknown) => {
      this.bootstrapError.set(
        err instanceof SchedulerApiError ? err.message : 'Unable to load customer profile.',
      );
    });
  }

  protected onCreateAppointment(): void {
    this.bookingStore.startNewBooking();
    void this.router.navigate(['/', ...APP_ROUTES.BOOK_SERVICE.split('/')]);
  }

  protected reloadAppointments(): void {
    this.bootstrapError.set(null);
    if (!this.catalogs.customersLoaded()) {
      void this.catalogs.ensureCustomersLoaded().catch((err: unknown) => {
        this.bootstrapError.set(
          err instanceof SchedulerApiError ? err.message : 'Unable to load customer profile.',
        );
      });
      return;
    }
    this.appointmentsResource.reload();
  }
}
