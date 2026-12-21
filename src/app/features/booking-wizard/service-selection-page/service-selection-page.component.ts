import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  OnInit,
  signal,
} from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { Router, RouterLink } from '@angular/router';
import { APP_ROUTES, BOOKING_FUNNEL_STEPS } from '../../../contracts/constants';
import { ServiceType, Vehicle } from '../../../contracts/entities';
import { SchedulerApiError } from '../../../core/api/scheduler-api-error';
import { SchedulerApiService } from '../../../core/api/scheduler-api.service';
import { ToastService } from '../../../core/notifications/toast.service';
import { ObservabilityService } from '../../../core/observability/observability.service';
import { BookingStore } from '../../../core/stores/booking.store';
import { ReferenceCatalogStore } from '../../../core/stores/reference-catalog.store';
import { DurationPipe } from '../../../shared/pipes/duration.pipe';
import { ServiceOptionViewModel } from './service-selection-page.model';

@Component({
  selector: 'app-service-selection-page',
  imports: [MatButtonModule, MatIconModule, MatProgressSpinnerModule, RouterLink, DurationPipe],
  templateUrl: './service-selection-page.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ServiceSelectionPageComponent implements OnInit {
  private readonly api = inject(SchedulerApiService);
  protected readonly catalogs = inject(ReferenceCatalogStore);
  protected readonly bookingStore = inject(BookingStore);
  private readonly observability = inject(ObservabilityService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);

  private readonly catalogError = signal<string | null>(null);

  private readonly vehiclesResource = rxResource<
    readonly Vehicle[],
    { readonly customerId: string } | undefined
  >({
    params: () => {
      const customerId = this.catalogs.activeCustomerId();
      return customerId ? { customerId } : undefined;
    },
    stream: ({ params }) => this.api.getCustomerVehicles(params.customerId),
  });

  private readonly servicesResource = rxResource<
    readonly ServiceType[],
    { readonly vehicleTypeId: string } | undefined
  >({
    params: () => {
      const vehicle = this.bookingStore.selectedVehicle();
      return vehicle ? { vehicleTypeId: vehicle.vehicleTypeId } : undefined;
    },
    stream: ({ params }) => this.api.getServiceTypes(params.vehicleTypeId),
  });

  protected readonly vehicles = computed<readonly Vehicle[]>(() =>
    this.vehiclesResource.hasValue() ? this.vehiclesResource.value() : [],
  );

  protected readonly serviceViewModels = computed<readonly ServiceOptionViewModel[]>(() => {
    const services = this.servicesResource.hasValue() ? this.servicesResource.value() : [];
    return services.map((service) => ({
      service,
      qualificationNames: this.catalogs.getQualificationNames(service.requiredQualifications),
    }));
  });

  protected readonly isLoadingVehicles = this.vehiclesResource.isLoading;
  protected readonly isLoadingServices = this.servicesResource.isLoading;

  protected readonly errorMessage = computed<string | null>(() => {
    const catErr = this.catalogError();
    if (catErr) {
      return catErr;
    }
    const err = this.vehiclesResource.error() ?? this.servicesResource.error();
    if (!err) {
      return null;
    }
    return err instanceof SchedulerApiError ? err.message : 'Unable to load booking options.';
  });

  constructor() {
    effect(() => {
      const message = this.errorMessage();
      if (message) {
        this.toast.showError(message);
      }
    });
  }

  ngOnInit(): void {
    void Promise.all([
      this.catalogs.ensureCustomersLoaded(),
      this.catalogs.ensureBookingCatalogsLoaded(),
    ]).catch((err: unknown) => {
      this.catalogError.set(
        err instanceof SchedulerApiError ? err.message : 'Unable to load booking catalogs.',
      );
    });
  }

  protected onSelectVehicle(vehicle: Vehicle): void {
    this.bookingStore.selectVehicle(vehicle);
  }

  protected onSelectService(service: ServiceType): void {
    this.bookingStore.selectServiceType(service);
  }

  protected onNext(): void {
    if (!this.bookingStore.canProceedToSchedule()) {
      return;
    }
    this.observability.trackFunnelStep(BOOKING_FUNNEL_STEPS.PAGE_1_VEHICLE_SERVICE, undefined, {
      vehicleTypeId: this.bookingStore.selectedVehicle()!.vehicleTypeId,
      serviceTypeId: this.bookingStore.selectedServiceType()!.id,
    });
    void this.router.navigate(['/', ...APP_ROUTES.BOOK_SCHEDULE.split('/')]);
  }
}
