import { computed, inject, Injectable, signal } from '@angular/core';
import { firstValueFrom, forkJoin } from 'rxjs';
import {
  Customer,
  QualificationType,
  VehicleType,
  VehicleTypeCode,
} from '../../contracts/entities';
import { SchedulerApiService } from '../api/scheduler-api.service';

@Injectable({ providedIn: 'root' })
export class ReferenceCatalogStore {
  private readonly api = inject(SchedulerApiService);

  private readonly _customers = signal<readonly Customer[]>([]);
  private readonly _activeCustomerId = signal<string | null>(null);
  private readonly _customersLoaded = signal<boolean>(false);

  private readonly _vehicleTypes = signal<readonly VehicleType[]>([]);
  private readonly _qualificationTypes = signal<readonly QualificationType[]>([]);
  private readonly _bookingCatalogsLoaded = signal<boolean>(false);

  private customersInFlight: Promise<readonly Customer[]> | null = null;
  private bookingCatalogsInFlight: Promise<void> | null = null;

  readonly customers = this._customers.asReadonly();
  readonly activeCustomerId = this._activeCustomerId.asReadonly();
  readonly customersLoaded = this._customersLoaded.asReadonly();
  readonly vehicleTypes = this._vehicleTypes.asReadonly();
  readonly qualificationTypes = this._qualificationTypes.asReadonly();
  readonly bookingCatalogsLoaded = this._bookingCatalogsLoaded.asReadonly();

  readonly activeCustomer = computed<Customer | null>(() => {
    const id = this._activeCustomerId();
    if (!id) {
      return null;
    }
    return this._customers().find((c) => c.id === id) ?? null;
  });

  readonly vehicleTypeMap = computed<ReadonlyMap<string, VehicleType>>(() => {
    return new Map(this._vehicleTypes().map((vt) => [vt.id, vt]));
  });

  readonly qualificationTypeMap = computed<ReadonlyMap<string, QualificationType>>(() => {
    return new Map(this._qualificationTypes().map((qt) => [qt.id, qt]));
  });

  /**
   * Minimal landing-page bootstrap: loads ONLY /customers so My Appointments (/) boots fast.
   */
  async ensureCustomersLoaded(correlationId?: string): Promise<readonly Customer[]> {
    if (this._customersLoaded()) {
      return this._customers();
    }
    if (this.customersInFlight) {
      return this.customersInFlight;
    }

    this.customersInFlight = firstValueFrom(this.api.getCustomers(correlationId))
      .then((customers) => {
        this._customers.set(customers);
        this._customersLoaded.set(true);
        if (!this._activeCustomerId() && customers.length > 0) {
          this._activeCustomerId.set(customers[0].id);
        }
        return customers;
      })
      .finally(() => {
        this.customersInFlight = null;
      });

    return this.customersInFlight;
  }

  /**
   * Deferred Page 1 catalog loader: fetches /vehicle-types and /qualification-types once per session.
   */
  async ensureBookingCatalogsLoaded(correlationId?: string): Promise<void> {
    if (this._bookingCatalogsLoaded()) {
      return;
    }
    if (this.bookingCatalogsInFlight) {
      return this.bookingCatalogsInFlight;
    }

    this.bookingCatalogsInFlight = firstValueFrom(
      forkJoin({
        vehicleTypes: this.api.getVehicleTypes(correlationId),
        qualificationTypes: this.api.getQualificationTypes(correlationId),
      }),
    )
      .then(({ vehicleTypes, qualificationTypes }) => {
        this._vehicleTypes.set(vehicleTypes);
        this._qualificationTypes.set(qualificationTypes);
        this._bookingCatalogsLoaded.set(true);
      })
      .finally(() => {
        this.bookingCatalogsInFlight = null;
      });

    return this.bookingCatalogsInFlight;
  }

  setActiveCustomerId(customerId: string): void {
    this._activeCustomerId.set(customerId);
  }

  getVehicleTypeName(vehicleTypeId: string): string {
    return this.vehicleTypeMap().get(vehicleTypeId)?.name ?? vehicleTypeId;
  }

  getVehicleTypeCode(vehicleTypeId: string): VehicleTypeCode | string {
    return this.vehicleTypeMap().get(vehicleTypeId)?.code ?? vehicleTypeId;
  }

  getQualificationName(qualificationId: string): string {
    return this.qualificationTypeMap().get(qualificationId)?.name ?? qualificationId;
  }

  getQualificationNames(qualificationIds: readonly string[]): readonly string[] {
    return qualificationIds.map((id) => this.getQualificationName(id));
  }
}
