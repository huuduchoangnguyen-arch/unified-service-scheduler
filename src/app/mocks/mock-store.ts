import { AppointmentCard } from '../contracts/api';
import {
  Appointment,
  Customer,
  Dealership,
  QualificationType,
  ServiceBay,
  ServiceType,
  Technician,
  Vehicle,
  VehicleType,
} from '../contracts/entities';
import { formatAppointmentLocalTimes } from '../scheduling-engine/timezone-utils';
import { createSeedDataset, SeedDataset } from './seed-data';

const STORAGE_KEY = 'uss_mock_store_v1';
const STORAGE_SCHEMA_VERSION = 3;

export interface PersistedMockPayload {
  readonly version: number;
  readonly appointments: readonly Appointment[];
  readonly idempotencyCache: Readonly<Record<string, AppointmentCard>>;
}

export interface StorageAdapter {
  load(): PersistedMockPayload | null;
  save(payload: PersistedMockPayload): void;
  clear(): void;
}

export class InMemoryStorageAdapter implements StorageAdapter {
  private snapshot: PersistedMockPayload | null = null;

  load(): PersistedMockPayload | null {
    return this.snapshot ? structuredClone(this.snapshot) : null;
  }

  save(payload: PersistedMockPayload): void {
    this.snapshot = structuredClone(payload);
  }

  clear(): void {
    this.snapshot = null;
  }
}

export class LocalStorageAdapter implements StorageAdapter {
  constructor(private readonly key: string = STORAGE_KEY) {}

  load(): PersistedMockPayload | null {
    try {
      const raw = window.localStorage.getItem(this.key);
      if (!raw) {
        return null;
      }
      const parsed = JSON.parse(raw) as Partial<PersistedMockPayload>;
      if (
        parsed.version !== STORAGE_SCHEMA_VERSION ||
        !Array.isArray(parsed.appointments) ||
        typeof parsed.idempotencyCache !== 'object' ||
        parsed.idempotencyCache === null
      ) {
        return null;
      }
      return {
        version: STORAGE_SCHEMA_VERSION,
        appointments: parsed.appointments,
        idempotencyCache: parsed.idempotencyCache as Record<string, AppointmentCard>,
      };
    } catch {
      return null;
    }
  }

  save(payload: PersistedMockPayload): void {
    try {
      window.localStorage.setItem(this.key, JSON.stringify(payload));
    } catch {
      // Ignore storage quota errors in restricted browsing contexts
    }
  }

  clear(): void {
    try {
      window.localStorage.removeItem(this.key);
    } catch {
      // Ignore storage access errors
    }
  }
}

export class MockStore {
  private dataset: SeedDataset;
  private appointments: Appointment[];
  private idempotencyCache: Record<string, AppointmentCard>;

  constructor(
    private readonly adapter: StorageAdapter,
    referenceNow: Date = new Date(),
  ) {
    this.dataset = createSeedDataset(referenceNow);
    const persisted = this.adapter.load();

    if (persisted) {
      this.appointments = [...persisted.appointments];
      this.idempotencyCache = { ...persisted.idempotencyCache };
    } else {
      this.appointments = [...this.dataset.appointments];
      this.idempotencyCache = {};
      this.persist();
    }
  }

  reset(referenceNow: Date = new Date()): void {
    this.adapter.clear();
    this.dataset = createSeedDataset(referenceNow);
    this.appointments = [...this.dataset.appointments];
    this.idempotencyCache = {};
    this.persist();
  }

  getCustomers(): readonly Customer[] {
    return this.dataset.customers;
  }

  getCustomerById(id: string): Customer | undefined {
    return this.dataset.customers.find((c) => c.id === id);
  }

  getVehicleTypes(): readonly VehicleType[] {
    return this.dataset.vehicleTypes;
  }

  getVehicleTypeById(id: string): VehicleType | undefined {
    return this.dataset.vehicleTypes.find((vt) => vt.id === id);
  }

  getQualificationTypes(): readonly QualificationType[] {
    return this.dataset.qualificationTypes;
  }

  getDealerships(): readonly Dealership[] {
    return this.dataset.dealerships;
  }

  getDealershipById(id: string): Dealership | undefined {
    return this.dataset.dealerships.find((d) => d.id === id);
  }

  getVehiclesByCustomerId(customerId: string): readonly Vehicle[] {
    return this.dataset.vehicles.filter((v) => v.customerId === customerId);
  }

  getVehicleById(id: string): Vehicle | undefined {
    return this.dataset.vehicles.find((v) => v.id === id);
  }

  getServiceTypes(): readonly ServiceType[] {
    return this.dataset.serviceTypes;
  }

  getServiceTypeById(id: string): ServiceType | undefined {
    return this.dataset.serviceTypes.find((s) => s.id === id);
  }

  getServiceBaysByDealershipId(dealershipId: string): readonly ServiceBay[] {
    return this.dataset.serviceBays.filter((b) => b.dealershipId === dealershipId && b.isActive);
  }

  getServiceBayById(id: string): ServiceBay | undefined {
    return this.dataset.serviceBays.find((b) => b.id === id);
  }

  getTechniciansByServiceBayId(serviceBayId: string): readonly Technician[] {
    return this.dataset.technicians.filter((t) => t.serviceBayId === serviceBayId && t.isActive);
  }

  getTechnicianById(id: string): Technician | undefined {
    return this.dataset.technicians.find((t) => t.id === id);
  }

  getAppointments(): readonly Appointment[] {
    return this.appointments;
  }

  getIdempotentResponse(idempotencyKey: string): AppointmentCard | undefined {
    return this.idempotencyCache[idempotencyKey];
  }

  saveAppointmentAtomically(appointment: Appointment, idempotencyKey: string): AppointmentCard {
    this.appointments = [...this.appointments, appointment];
    const card = this.buildAppointmentCard(appointment);
    this.idempotencyCache = {
      ...this.idempotencyCache,
      [idempotencyKey]: card,
    };
    this.persist();
    return card;
  }

  buildAppointmentCard(appointment: Appointment): AppointmentCard {
    const customer = this.getCustomerById(appointment.customerId);
    const vehicle = this.getVehicleById(appointment.vehicleId);
    const vehicleType = vehicle ? this.getVehicleTypeById(vehicle.vehicleTypeId) : undefined;
    const dealership = this.getDealershipById(appointment.dealershipId);
    const serviceType = this.getServiceTypeById(appointment.serviceTypeId);
    const serviceBay = this.getServiceBayById(appointment.serviceBayId);
    const technician = this.getTechnicianById(appointment.technicianId);

    if (!customer || !vehicle || !vehicleType || !dealership || !serviceType || !serviceBay || !technician) {
      throw new Error(`Unable to join appointment "${appointment.id}": missing referenced entity.`);
    }

    const localTimes = formatAppointmentLocalTimes(
      appointment.startTime,
      appointment.endTime,
      dealership.timezone,
    );

    return {
      id: appointment.id,
      status: appointment.status,
      startTime: appointment.startTime,
      endTime: appointment.endTime,
      blockedUntil: appointment.blockedUntil,
      localDate: localTimes.localDate,
      localStartTime: localTimes.localStartTime,
      localEndTime: localTimes.localEndTime,
      customer: {
        id: customer.id,
        fullName: customer.fullName,
      },
      vehicle: {
        id: vehicle.id,
        label: `${vehicle.year} ${vehicle.make} ${vehicle.model}`,
        make: vehicle.make,
        model: vehicle.model,
        year: vehicle.year,
        licensePlate: vehicle.licensePlate,
        vehicleTypeCode: vehicleType.code,
        vehicleTypeName: vehicleType.name,
      },
      dealership: {
        id: dealership.id,
        name: dealership.name,
        address: dealership.address,
        timezone: dealership.timezone,
      },
      serviceType: {
        id: serviceType.id,
        name: serviceType.name,
        durationMinutes: serviceType.durationMinutes,
      },
      serviceBay: {
        id: serviceBay.id,
        name: serviceBay.name,
        maxConcurrentVehicles: serviceBay.maxConcurrentVehicles,
      },
      technician: {
        id: technician.id,
        fullName: technician.fullName,
      },
      createdAt: appointment.createdAt,
    };
  }

  private persist(): void {
    this.adapter.save({
      version: STORAGE_SCHEMA_VERSION,
      appointments: this.appointments,
      idempotencyCache: this.idempotencyCache,
    });
  }
}

export function createMockStore(
  adapter?: StorageAdapter,
  referenceNow: Date = new Date(),
): MockStore {
  const isBrowser =
    typeof window !== 'undefined' && typeof window.localStorage !== 'undefined';
  const resolvedAdapter = adapter ?? (isBrowser ? new LocalStorageAdapter() : new InMemoryStorageAdapter());
  return new MockStore(resolvedAdapter, referenceNow);
}
