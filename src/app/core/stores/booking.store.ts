import { computed, inject, Injectable, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import {
  AppointmentCard,
  BookableSlot,
  ConflictSource,
  ServiceBayOption,
} from '../../contracts/api';
import { BOOKING_FUNNEL_STEPS } from '../../contracts/constants';
import { Dealership, ServiceType, Technician, Vehicle } from '../../contracts/entities';
import { addCalendarDays } from '../../scheduling-engine/timezone-utils';
import { SchedulerApiError } from '../api/scheduler-api-error';
import { SchedulerApiService } from '../api/scheduler-api.service';
import { getConflictBannerMessage } from '../helpers/conflict-message.helpers';
import { getCurrentDealershipWeek } from '../helpers/date-display.helpers';
import { ObservabilityService } from '../observability/observability.service';
import { ReferenceCatalogStore } from './reference-catalog.store';

export interface ConflictBannerState {
  readonly message: string;
  readonly conflictSource?: ConflictSource;
  readonly correlationId: string;
}

export type ConfirmBookingOutcome =
  | {
      readonly status: 'confirmed';
      readonly appointment: AppointmentCard;
      readonly idempotencyReplayed: boolean;
      readonly correlationId: string;
    }
  | {
      readonly status: 'conflict';
      readonly error: SchedulerApiError;
      readonly correlationId: string;
    }
  | {
      readonly status: 'error';
      readonly error: SchedulerApiError;
    };

export type NextRequiredScheduleInput = 'dealership' | 'serviceBay' | 'technician' | 'ready';

@Injectable({ providedIn: 'root' })
export class BookingStore {
  private readonly api = inject(SchedulerApiService);
  private readonly catalogs = inject(ReferenceCatalogStore);
  private readonly observability = inject(ObservabilityService);

  private readonly _selectedVehicle = signal<Vehicle | null>(null);
  private readonly _selectedServiceType = signal<ServiceType | null>(null);
  private readonly _stagedDealershipId = signal<string | null>(null);
  private readonly _selectedDealership = signal<Dealership | null>(null);
  private readonly _selectedServiceBay = signal<ServiceBayOption | null>(null);
  private readonly _selectedTechnician = signal<Technician | null>(null);
  private readonly _selectedSlot = signal<BookableSlot | null>(null);
  private readonly _selectedSlotLocalDate = signal<string | null>(null);
  private readonly _activeWeekFrom = signal<string | null>(null);

  private readonly _idempotencyKey = signal<string>(crypto.randomUUID());
  private readonly _isSubmitting = signal<boolean>(false);
  private readonly _conflictBanner = signal<ConflictBannerState | null>(null);
  private pendingAvailabilityCorrelationId: string | null = null;
  private readonly _liveAnnouncement = signal<string>('');

  readonly selectedVehicle = this._selectedVehicle.asReadonly();
  readonly selectedServiceType = this._selectedServiceType.asReadonly();
  readonly stagedDealershipId = this._stagedDealershipId.asReadonly();
  readonly selectedDealership = this._selectedDealership.asReadonly();
  readonly selectedServiceBay = this._selectedServiceBay.asReadonly();
  readonly selectedTechnician = this._selectedTechnician.asReadonly();
  readonly selectedSlot = this._selectedSlot.asReadonly();
  readonly selectedSlotLocalDate = this._selectedSlotLocalDate.asReadonly();
  readonly activeWeekFrom = this._activeWeekFrom.asReadonly();

  readonly idempotencyKey = this._idempotencyKey.asReadonly();
  readonly isSubmitting = this._isSubmitting.asReadonly();
  readonly conflictBanner = this._conflictBanner.asReadonly();
  readonly liveAnnouncement = this._liveAnnouncement.asReadonly();

  readonly activeCustomerId = this.catalogs.activeCustomerId;
  readonly activeCustomer = this.catalogs.activeCustomer;

  readonly canProceedToSchedule = computed<boolean>(
    () => this._selectedVehicle() !== null && this._selectedServiceType() !== null,
  );

  readonly isServiceBayEnabled = computed<boolean>(() => this._selectedDealership() !== null);

  readonly isTechnicianEnabled = computed<boolean>(
    () => this._selectedDealership() !== null && this._selectedServiceBay() !== null,
  );

  readonly isWeeklyGridUnlocked = computed<boolean>(
    () =>
      this._selectedDealership() !== null &&
      this._selectedServiceBay() !== null &&
      this._selectedTechnician() !== null,
  );

  readonly canProceedToReview = computed<boolean>(
    () =>
      this.canProceedToSchedule() &&
      this.isWeeklyGridUnlocked() &&
      this._selectedSlot() !== null &&
      this._selectedSlotLocalDate() !== null,
  );

  readonly nextRequiredScheduleInput = computed<NextRequiredScheduleInput>(() => {
    if (!this._selectedDealership()) {
      return 'dealership';
    }
    if (!this._selectedServiceBay()) {
      return 'serviceBay';
    }
    if (!this._selectedTechnician()) {
      return 'technician';
    }
    return 'ready';
  });

  /**
   * Called when user clicks "Create Appointment" on My Appointments (/).
   * Resets any abandoned draft and mints a fresh Idempotency-Key.
   */
  startNewBooking(): void {
    this.resetDraft();
    this.regenerateIdempotencyKey();
    this.observability.trackFunnelStep(BOOKING_FUNNEL_STEPS.CREATE_APPOINTMENT_CLICKED);
  }

  /**
   * Switches active demo customer, clears all draft state, and regenerates Idempotency-Key.
   */
  switchDemoCustomer(customerId: string): void {
    if (this.catalogs.activeCustomerId() === customerId) {
      return;
    }
    this.catalogs.setActiveCustomerId(customerId);
    this.resetDraft();
    this.regenerateIdempotencyKey();
    this.observability.trackCascadeReset('customer');
    this.announce('Demo customer changed. Booking selections were cleared.');
  }

  /**
   * Page 1: Selecting or changing Vehicle resets ServiceType, Dealership, Bay, Technician, and Slot,
   * and stages default Dealership from vehicle.purchasedAtDealershipId (or null).
   */
  selectVehicle(vehicle: Vehicle | null): void {
    const prev = this._selectedVehicle();
    if (prev?.id === vehicle?.id) {
      return;
    }

    this._selectedVehicle.set(vehicle);
    this._selectedServiceType.set(null);
    this._selectedDealership.set(null);
    this._selectedServiceBay.set(null);
    this._selectedTechnician.set(null);
    this._selectedSlot.set(null);
    this._selectedSlotLocalDate.set(null);
    this._activeWeekFrom.set(null);
    this._conflictBanner.set(null);
    this._stagedDealershipId.set(vehicle?.purchasedAtDealershipId ?? null);
    this.regenerateIdempotencyKey();

    if (prev !== null) {
      this.observability.trackCascadeReset('vehicle');
      this.announce('Vehicle changed. Service type and schedule selections were reset.');
    }
  }

  /**
   * Page 1: Selecting or changing ServiceType clears ServiceBay, Technician, and Slot
   * while preserving Dealership (Section 4.3 matrix).
   */
  selectServiceType(serviceType: ServiceType | null): void {
    const prev = this._selectedServiceType();
    if (prev?.id === serviceType?.id) {
      return;
    }

    this._selectedServiceType.set(serviceType);
    this._selectedServiceBay.set(null);
    this._selectedTechnician.set(null);
    this._selectedSlot.set(null);
    this._selectedSlotLocalDate.set(null);
    this._conflictBanner.set(null);
    this.regenerateIdempotencyKey();

    if (prev !== null) {
      this.observability.trackCascadeReset('serviceType');
      this.announce('Service type changed. Service bay, technician, and time slot were reset.');
    }
  }

  /**
   * Page 2 Step 2.1: Changing or clearing Dealership immediately clears & disables
   * ServiceBay, Technician, and Selected Slot, returning the weekly grid to its gated state.
   */
  selectDealership(
    dealership: Dealership | null,
    options?: { readonly isAutoPrefill?: boolean },
  ): void {
    const prev = this._selectedDealership();
    if (prev?.id === dealership?.id) {
      return;
    }

    this._selectedDealership.set(dealership);
    this._stagedDealershipId.set(null);
    this._selectedServiceBay.set(null);
    this._selectedTechnician.set(null);
    this._selectedSlot.set(null);
    this._selectedSlotLocalDate.set(null);
    this._conflictBanner.set(null);
    this._activeWeekFrom.set(
      dealership ? getCurrentDealershipWeek(dealership.timezone).from : null,
    );
    this.regenerateIdempotencyKey();

    if (prev !== null && !options?.isAutoPrefill) {
      this.observability.trackCascadeReset('dealership');
      this.announce('Dealership changed. Service bay, technician, and time slot were reset.');
    }
  }

  /**
   * Page 2 Step 2.2: Changing or clearing ServiceBay immediately clears & disables
   * Technician and Selected Slot, returning the weekly grid to its gated state.
   */
  selectServiceBay(bay: ServiceBayOption | null): void {
    if (bay !== null && bay.qualifiedTechnicianCount === 0) {
      return;
    }
    const prev = this._selectedServiceBay();
    if (prev?.id === bay?.id) {
      return;
    }

    this._selectedServiceBay.set(bay);
    this._selectedTechnician.set(null);
    this._selectedSlot.set(null);
    this._selectedSlotLocalDate.set(null);
    this._conflictBanner.set(null);
    this.regenerateIdempotencyKey();

    if (prev !== null) {
      this.observability.trackCascadeReset('serviceBay');
      this.announce('Service bay changed. Technician and time slot were reset.');
    }
  }

  /**
   * Page 2 Step 2.3: Changing or clearing Technician clears Selected Slot and refreshes/re-gates the grid.
   */
  selectTechnician(technician: Technician | null): void {
    const prev = this._selectedTechnician();
    if (prev?.id === technician?.id) {
      return;
    }

    this._selectedTechnician.set(technician);
    this._selectedSlot.set(null);
    this._selectedSlotLocalDate.set(null);
    this._conflictBanner.set(null);
    this.regenerateIdempotencyKey();

    if (prev !== null) {
      this.observability.trackCascadeReset('technician');
      this.announce('Technician changed. Selected time slot was reset.');
    }
  }

  /**
   * Page 2 Step 2.4: Navigating weeks preserves resources and clears selectedSlot only if outside the active week.
   */
  setActiveWeekFrom(mondayLocalDate: string): void {
    this._activeWeekFrom.set(mondayLocalDate);
    const slotDate = this._selectedSlotLocalDate();
    if (slotDate) {
      const weekEnd = addCalendarDays(mondayLocalDate, 6);
      if (slotDate < mondayLocalDate || slotDate > weekEnd) {
        this._selectedSlot.set(null);
        this._selectedSlotLocalDate.set(null);
      }
    }
  }

  /**
   * Page 2 Step 2.4: Selecting a start slot on the weekly grid updates selection & regenerates Idempotency-Key.
   */
  selectSlot(slot: BookableSlot | null, localDate: string | null): void {
    const prev = this._selectedSlot();
    if (prev?.startTime === slot?.startTime && this._selectedSlotLocalDate() === localDate) {
      return;
    }

    this._selectedSlot.set(slot);
    this._selectedSlotLocalDate.set(slot ? localDate : null);
    this._conflictBanner.set(null);
    this.regenerateIdempotencyKey();
  }

  clearConflictBanner(): void {
    this._conflictBanner.set(null);
  }

  /**
   * Consumes the one-shot correlation ID produced by a 409 Conflict so Page 2's
   * automatic GET /availability refresh shares the exact same X-Correlation-Id.
   */
  consumePendingAvailabilityCorrelationId(): string | undefined {
    const id = this.pendingAvailabilityCorrelationId;
    if (id !== null) {
      this.pendingAvailabilityCorrelationId = null;
      return id;
    }
    return undefined;
  }

  /**
   * Page 3: Atomically confirms the active booking draft.
   * - Reuses the current Idempotency-Key for safe retries/double-clicks.
   * - Shares one CORRELATION_ID_CTX UUID with the follow-up GET /appointments (201) or GET /availability (409).
   */
  async confirmBooking(): Promise<ConfirmBookingOutcome> {
    if (this._isSubmitting()) {
      throw new Error('Booking confirmation is already in progress.');
    }

    const customerId = this.catalogs.activeCustomerId();
    const vehicle = this._selectedVehicle();
    const serviceType = this._selectedServiceType();
    const dealership = this._selectedDealership();
    const serviceBay = this._selectedServiceBay();
    const technician = this._selectedTechnician();
    const slot = this._selectedSlot();

    if (
      !customerId ||
      !vehicle ||
      !serviceType ||
      !dealership ||
      !serviceBay ||
      !technician ||
      !slot
    ) {
      throw new Error('Cannot confirm booking: required booking details are incomplete.');
    }

    const correlationId = crypto.randomUUID();
    const key = this._idempotencyKey();

    this._isSubmitting.set(true);
    try {
      const result = await firstValueFrom(
        this.api.createAppointment(
          {
            customerId,
            vehicleId: vehicle.id,
            dealershipId: dealership.id,
            serviceTypeId: serviceType.id,
            serviceBayId: serviceBay.id,
            technicianId: technician.id,
            startTime: slot.startTime,
          },
          key,
          correlationId,
        ),
      );

      this.observability.trackFunnelStep(BOOKING_FUNNEL_STEPS.PAGE_3_CONFIRMED, correlationId, {
        idempotencyReplayed: result.idempotencyReplayed,
      });

      this.resetDraft();
      this.regenerateIdempotencyKey();

      return {
        status: 'confirmed',
        appointment: result.appointment,
        idempotencyReplayed: result.idempotencyReplayed,
        correlationId,
      };
    } catch (err: unknown) {
      const apiError =
        err instanceof SchedulerApiError
          ? err
          : new SchedulerApiError(0, 'NETWORK_ERROR', 'Unexpected error confirming booking.', correlationId);

      if (apiError.isConflict) {
        // Section 4.3: preserve Page 1 & resource choices, clear only slot, regenerate Idempotency-Key
        this._selectedSlot.set(null);
        this._selectedSlotLocalDate.set(null);
        this.regenerateIdempotencyKey();
        this.pendingAvailabilityCorrelationId = correlationId;

        const message = getConflictBannerMessage(apiError.conflictSource, apiError.message);
        this._conflictBanner.set({
          message,
          conflictSource: apiError.conflictSource,
          correlationId,
        });
        this.announce(message);

        return {
          status: 'conflict',
          error: apiError,
          correlationId,
        };
      }

      // On transient/network failure, keep Idempotency-Key intact for safe retry
      return {
        status: 'error',
        error: apiError,
      };
    } finally {
      this._isSubmitting.set(false);
    }
  }

  announce(message: string): void {
    this._liveAnnouncement.set(message);
  }

  resetDraft(): void {
    this._selectedVehicle.set(null);
    this._selectedServiceType.set(null);
    this._stagedDealershipId.set(null);
    this._selectedDealership.set(null);
    this._selectedServiceBay.set(null);
    this._selectedTechnician.set(null);
    this._selectedSlot.set(null);
    this._selectedSlotLocalDate.set(null);
    this._activeWeekFrom.set(null);
    this._conflictBanner.set(null);
    this.pendingAvailabilityCorrelationId = null;
  }

  private regenerateIdempotencyKey(): void {
    this._idempotencyKey.set(crypto.randomUUID());
  }
}
