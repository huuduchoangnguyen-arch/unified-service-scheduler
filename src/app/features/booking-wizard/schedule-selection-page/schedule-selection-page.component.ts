import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  inject,
  OnInit,
  signal,
} from '@angular/core';
import { rxResource, takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import {
  MatAutocompleteModule,
  MatAutocompleteSelectedEvent,
} from '@angular/material/autocomplete';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { Router, RouterLink } from '@angular/router';
import {
  catchError,
  debounceTime,
  distinctUntilChanged,
  firstValueFrom,
  of,
  Subject,
  switchMap,
  tap,
} from 'rxjs';
import { AvailabilityResponse, ServiceBayOption } from '../../../contracts/api';
import {
  APP_ROUTES,
  AUTOCOMPLETE_DEBOUNCE_MS,
  BOOKING_FUNNEL_STEPS,
} from '../../../contracts/constants';
import { Dealership, Technician } from '../../../contracts/entities';
import { SchedulerApiError } from '../../../core/api/scheduler-api-error';
import { SchedulerApiService } from '../../../core/api/scheduler-api.service';
import { getCurrentDealershipWeek, getWeekRange } from '../../../core/helpers/date-display.helpers';
import { ToastService } from '../../../core/notifications/toast.service';
import { ObservabilityService } from '../../../core/observability/observability.service';
import { BookingStore } from '../../../core/stores/booking.store';
import { ReferenceCatalogStore } from '../../../core/stores/reference-catalog.store';
import { DurationPipe } from '../../../shared/pipes/duration.pipe';
import { LocalDatePipe } from '../../../shared/pipes/local-date.pipe';
import { OperatingHoursPipe } from '../../../shared/pipes/operating-hours.pipe';
import { WeeklyScheduleGridComponent } from '../../weekly-schedule-grid/weekly-schedule-grid.component';
import { GridSlotSelection } from '../../weekly-schedule-grid/weekly-schedule-grid.model';
import {
  AvailabilityResourceParams,
  TechnicianOptionViewModel,
} from './schedule-selection-page.model';

@Component({
  selector: 'app-schedule-selection-page',
  imports: [
    ReactiveFormsModule,
    RouterLink,
    MatAutocompleteModule,
    MatButtonModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatProgressSpinnerModule,
    DurationPipe,
    LocalDatePipe,
    OperatingHoursPipe,
    WeeklyScheduleGridComponent,
  ],
  templateUrl: './schedule-selection-page.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ScheduleSelectionPageComponent implements OnInit {
  private readonly api = inject(SchedulerApiService);
  protected readonly catalogs = inject(ReferenceCatalogStore);
  protected readonly bookingStore = inject(BookingStore);
  private readonly observability = inject(ObservabilityService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly dealershipControl = new FormControl<string | Dealership | null>('');
  protected readonly serviceBayControl = new FormControl<string | ServiceBayOption | null>({
    value: '',
    disabled: true,
  });
  protected readonly technicianControl = new FormControl<string | Technician | null>({
    value: '',
    disabled: true,
  });

  protected readonly dealershipOptions = signal<readonly Dealership[]>([]);
  protected readonly serviceBayOptions = signal<readonly ServiceBayOption[]>([]);
  private readonly technicianOptions = signal<readonly Technician[]>([]);

  protected readonly technicianViewModels = computed<readonly TechnicianOptionViewModel[]>(() =>
    this.technicianOptions().map((technician) => ({
      technician,
      qualificationsSummary: this.catalogs
        .getQualificationNames(technician.qualifications)
        .join(' · '),
    })),
  );

  protected readonly isLoadingDealerships = signal<boolean>(false);
  protected readonly isLoadingBays = signal<boolean>(false);
  protected readonly isLoadingTechnicians = signal<boolean>(false);
  protected readonly dealershipPrefilledHint = signal<boolean>(false);

  private readonly dealershipQuery$ = new Subject<string>();
  private readonly bayQuery$ = new Subject<string>();
  private readonly techQuery$ = new Subject<string>();

  protected readonly activeWeekRange = computed(() => {
    const from = this.bookingStore.activeWeekFrom();
    const tz = this.bookingStore.selectedDealership()?.timezone ?? 'Europe/London';
    if (from) {
      return getWeekRange(from);
    }
    return getCurrentDealershipWeek(tz);
  });

  private readonly availabilityResource = rxResource<
    AvailabilityResponse,
    AvailabilityResourceParams | undefined
  >({
    params: () => {
      const dealership = this.bookingStore.selectedDealership();
      const serviceType = this.bookingStore.selectedServiceType();
      const serviceBay = this.bookingStore.selectedServiceBay();
      const technician = this.bookingStore.selectedTechnician();
      const weekRange = this.activeWeekRange();

      if (!dealership || !serviceType || !serviceBay || !technician) {
        return undefined;
      }

      return {
        dealershipId: dealership.id,
        serviceTypeId: serviceType.id,
        serviceBayId: serviceBay.id,
        technicianId: technician.id,
        from: weekRange.from,
        to: weekRange.to,
        customerId: this.catalogs.activeCustomerId(),
      };
    },
    stream: ({ params }) => {
      const correlationId = this.bookingStore.consumePendingAvailabilityCorrelationId();
      return this.api.getAvailability(
        {
          dealershipId: params.dealershipId,
          serviceTypeId: params.serviceTypeId,
          serviceBayId: params.serviceBayId,
          technicianId: params.technicianId,
          from: params.from,
          to: params.to,
        },
        params.customerId,
        correlationId,
      );
    },
  });

  protected readonly availability = computed<AvailabilityResponse | null>(() =>
    this.availabilityResource.hasValue() ? this.availabilityResource.value() : null,
  );

  protected readonly isLoadingAvailability = this.availabilityResource.isLoading;

  protected readonly availabilityError = computed<string | null>(() => {
    const err = this.availabilityResource.error();
    if (!err) {
      return null;
    }
    return err instanceof SchedulerApiError
      ? err.message
      : 'Unable to load weekly schedule availability.';
  });

  constructor() {
    this.setupAutocompletes();
    this.setupImperativeControlGating();

    effect(() => {
      const message = this.availabilityError();
      if (message) {
        this.toast.showError(message);
      }
    });
  }

  ngOnInit(): void {
    void this.catalogs.ensureBookingCatalogsLoaded();
    void this.initializeDealershipState();
  }

  protected displayDealership = (dlr: Dealership | string | null): string => {
    if (!dlr) {
      return '';
    }
    return typeof dlr === 'string' ? dlr : dlr.name;
  };

  protected displayServiceBay = (bay: ServiceBayOption | string | null): string => {
    if (!bay) {
      return '';
    }
    return typeof bay === 'string' ? bay : bay.name;
  };

  protected displayTechnician = (tech: Technician | string | null): string => {
    if (!tech) {
      return '';
    }
    return typeof tech === 'string' ? tech : tech.fullName;
  };

  protected onDealershipFocus(): void {
    const val = this.dealershipControl.value;
    const term = typeof val === 'string' ? val : '';
    this.dealershipQuery$.next(term);
  }

  protected onServiceBayFocus(): void {
    if (!this.bookingStore.isServiceBayEnabled()) {
      return;
    }
    const val = this.serviceBayControl.value;
    const term = typeof val === 'string' ? val : '';
    this.bayQuery$.next(term);
  }

  protected onTechnicianFocus(): void {
    if (!this.bookingStore.isTechnicianEnabled()) {
      return;
    }
    const val = this.technicianControl.value;
    const term = typeof val === 'string' ? val : '';
    this.techQuery$.next(term);
  }

  protected onDealershipSelected(event: MatAutocompleteSelectedEvent): void {
    const dlr = event.option.value as Dealership;
    this.dealershipPrefilledHint.set(false);
    this.bookingStore.selectDealership(dlr);
    this.bayQuery$.next('');
  }

  protected onServiceBaySelected(event: MatAutocompleteSelectedEvent): void {
    const bay = event.option.value as ServiceBayOption;
    if (bay.qualifiedTechnicianCount === 0) {
      return;
    }
    this.bookingStore.selectServiceBay(bay);
    this.techQuery$.next('');
  }

  protected onTechnicianSelected(event: MatAutocompleteSelectedEvent): void {
    const tech = event.option.value as Technician;
    this.bookingStore.selectTechnician(tech);
  }

  protected clearDealership(): void {
    this.dealershipPrefilledHint.set(false);
    this.dealershipControl.setValue('', { emitEvent: false });
    this.bookingStore.selectDealership(null);
    this.dealershipQuery$.next('');
  }

  protected clearServiceBay(): void {
    this.serviceBayControl.setValue('', { emitEvent: false });
    this.bookingStore.selectServiceBay(null);
    this.bayQuery$.next('');
  }

  protected clearTechnician(): void {
    this.technicianControl.setValue('', { emitEvent: false });
    this.bookingStore.selectTechnician(null);
    this.techQuery$.next('');
  }

  protected onSlotSelected(event: GridSlotSelection): void {
    this.bookingStore.selectSlot(event.slot, event.localDate);
  }

  protected onWeekChange(nextMonday: string): void {
    this.bookingStore.setActiveWeekFrom(nextMonday);
  }

  protected triggerAvailabilityReload(): void {
    this.availabilityResource.reload();
  }

  protected onProceedToReview(): void {
    if (!this.bookingStore.canProceedToReview()) {
      return;
    }
    this.observability.trackFunnelStep(BOOKING_FUNNEL_STEPS.PAGE_2_SCHEDULE, undefined, {
      dealershipId: this.bookingStore.selectedDealership()!.id,
      serviceBayId: this.bookingStore.selectedServiceBay()!.id,
      technicianId: this.bookingStore.selectedTechnician()!.id,
    });
    void this.router.navigate(['/', ...APP_ROUTES.BOOK_REVIEW.split('/')]);
  }

  private async initializeDealershipState(): Promise<void> {
    const existingDealer = this.bookingStore.selectedDealership();
    const stagedId = this.bookingStore.stagedDealershipId();

    if (existingDealer) {
      this.dealershipControl.setValue(existingDealer, { emitEvent: false });
      const existingBay = this.bookingStore.selectedServiceBay();
      if (existingBay) {
        this.serviceBayControl.setValue(existingBay, { emitEvent: false });
      }
      const existingTech = this.bookingStore.selectedTechnician();
      if (existingTech) {
        this.technicianControl.setValue(existingTech, { emitEvent: false });
      }
      this.dealershipQuery$.next('');
      this.bayQuery$.next('');
      if (existingBay) {
        this.techQuery$.next('');
      }
      return;
    }

    this.isLoadingDealerships.set(true);
    try {
      const dealerships = await firstValueFrom(this.api.searchDealerships());
      this.dealershipOptions.set(dealerships);

      if (stagedId) {
        const matched = dealerships.find((d) => d.id === stagedId) ?? null;
        if (matched) {
          this.dealershipPrefilledHint.set(true);
          this.dealershipControl.setValue(matched, { emitEvent: false });
          this.bookingStore.selectDealership(matched, { isAutoPrefill: true });
          this.bayQuery$.next('');
        }
      }
    } catch {
      // Errors logged by observabilityInterceptor; user can retry typing
    } finally {
      this.isLoadingDealerships.set(false);
    }
  }

  private setupAutocompletes(): void {
    this.dealershipControl.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((value) => {
        if (typeof value === 'string') {
          const current = this.bookingStore.selectedDealership();
          if (current && value !== current.name) {
            this.dealershipPrefilledHint.set(false);
            this.bookingStore.selectDealership(null);
          }
          this.dealershipQuery$.next(value);
        }
      });

    this.dealershipQuery$
      .pipe(
        debounceTime(AUTOCOMPLETE_DEBOUNCE_MS),
        distinctUntilChanged(),
        tap(() => this.isLoadingDealerships.set(true)),
        switchMap((term) =>
          this.api.searchDealerships(term).pipe(
            catchError(() => of<readonly Dealership[]>([])),
          ),
        ),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((list) => {
        this.dealershipOptions.set(list);
        this.isLoadingDealerships.set(false);
      });

    this.serviceBayControl.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((value) => {
        if (typeof value === 'string') {
          const current = this.bookingStore.selectedServiceBay();
          if (current && value !== current.name) {
            this.bookingStore.selectServiceBay(null);
          }
          if (this.bookingStore.isServiceBayEnabled()) {
            this.bayQuery$.next(value);
          }
        }
      });

    this.bayQuery$
      .pipe(
        debounceTime(AUTOCOMPLETE_DEBOUNCE_MS),
        tap(() => this.isLoadingBays.set(true)),
        switchMap((term) => {
          const dealership = this.bookingStore.selectedDealership();
          const serviceType = this.bookingStore.selectedServiceType();
          if (!dealership || !serviceType) {
            return of<readonly ServiceBayOption[]>([]);
          }
          return this.api
            .getDealershipServiceBays(dealership.id, {
              serviceTypeId: serviceType.id,
              q: term,
            })
            .pipe(catchError(() => of<readonly ServiceBayOption[]>([])));
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((list) => {
        this.serviceBayOptions.set(list);
        this.isLoadingBays.set(false);
      });

    this.technicianControl.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((value) => {
        if (typeof value === 'string') {
          const current = this.bookingStore.selectedTechnician();
          if (current && value !== current.fullName) {
            this.bookingStore.selectTechnician(null);
          }
          if (this.bookingStore.isTechnicianEnabled()) {
            this.techQuery$.next(value);
          }
        }
      });

    this.techQuery$
      .pipe(
        debounceTime(AUTOCOMPLETE_DEBOUNCE_MS),
        tap(() => this.isLoadingTechnicians.set(true)),
        switchMap((term) => {
          const bay = this.bookingStore.selectedServiceBay();
          const serviceType = this.bookingStore.selectedServiceType();
          if (!bay || !serviceType) {
            return of<readonly Technician[]>([]);
          }
          return this.api
            .getServiceBayTechnicians(bay.id, serviceType.id, term)
            .pipe(catchError(() => of<readonly Technician[]>([])));
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((list) => {
        this.technicianOptions.set(list);
        this.isLoadingTechnicians.set(false);
      });
  }

  /** Syncs reactive gating signals to imperative FormControl disabled states. */
  private setupImperativeControlGating(): void {
    effect(() => {
      const enabled = this.bookingStore.isServiceBayEnabled();
      const selectedBay = this.bookingStore.selectedServiceBay();

      if (!enabled) {
        this.serviceBayControl.setValue('', { emitEvent: false });
        if (this.serviceBayControl.enabled) {
          this.serviceBayControl.disable({ emitEvent: false });
        }
        this.serviceBayOptions.set([]);
      } else {
        if (this.serviceBayControl.disabled) {
          this.serviceBayControl.enable({ emitEvent: false });
        }
        if (selectedBay === null && typeof this.serviceBayControl.value !== 'string') {
          this.serviceBayControl.setValue('', { emitEvent: false });
        }
      }
    });

    effect(() => {
      const enabled = this.bookingStore.isTechnicianEnabled();
      const selectedTech = this.bookingStore.selectedTechnician();

      if (!enabled) {
        this.technicianControl.setValue('', { emitEvent: false });
        if (this.technicianControl.enabled) {
          this.technicianControl.disable({ emitEvent: false });
        }
        this.technicianOptions.set([]);
      } else {
        if (this.technicianControl.disabled) {
          this.technicianControl.enable({ emitEvent: false });
        }
        if (selectedTech === null && typeof this.technicianControl.value !== 'string') {
          this.technicianControl.setValue('', { emitEvent: false });
        }
      }
    });
  }
}
