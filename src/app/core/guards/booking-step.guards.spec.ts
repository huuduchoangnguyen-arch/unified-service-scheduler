import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router, UrlTree } from '@angular/router';
import { beforeEach, describe, expect, it } from 'vitest';
import { ServiceBayOption } from '../../contracts/api';
import { Dealership, ServiceType, Technician, Vehicle } from '../../contracts/entities';
import { BookingStore } from '../stores/booking.store';
import { canActivateReviewStep, canActivateScheduleStep } from './booking-step.guards';

@Component({ template: '' })
class DummyComponent {}

const mockVehicle: Vehicle = {
  id: 'veh_1',
  customerId: 'cust_001',
  vehicleTypeId: 'vt_ev',
  purchasedAtDealershipId: 'dlr_1',
  vin: 'VIN1',
  make: 'Hyundai',
  model: 'IONIQ 5',
  year: 2024,
  licensePlate: 'LD24 EVX',
};

const mockService: ServiceType = {
  id: 'svc_1',
  name: 'HV Battery Check',
  description: 'Check',
  durationMinutes: 60,
  compatibleVehicleTypes: ['vt_ev'],
  requiredQualifications: ['qual_ev_hv'],
};

const mockDealership: Dealership = {
  id: 'dlr_1',
  name: 'Keyloop West London',
  address: '140 Great West Rd',
  timezone: 'Europe/London',
  slotGranularityMinutes: 30,
  turnaroundBufferMinutes: 15,
};

const mockBay: ServiceBayOption = {
  id: 'bay_1',
  dealershipId: 'dlr_1',
  name: 'EV Bay',
  maxConcurrentVehicles: 2,
  operatingHours: {
    mon: { open: '08:00', close: '17:00' },
    tue: null,
    wed: null,
    thu: null,
    fri: null,
    sat: null,
    sun: null,
  },
  isActive: true,
  qualifiedTechnicianCount: 1,
};

const mockTech: Technician = {
  id: 'tech_1',
  dealershipId: 'dlr_1',
  serviceBayId: 'bay_1',
  fullName: 'Sarah Jenkins',
  qualifications: ['qual_ev_hv'],
  isActive: true,
};

describe('Booking Step Route Guards', () => {
  let store: BookingStore;
  let router: Router;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([
          { path: 'book/service', component: DummyComponent },
          { path: 'book/schedule', component: DummyComponent },
          { path: 'book/review', component: DummyComponent },
        ]),
      ],
    });
    store = TestBed.inject(BookingStore);
    router = TestBed.inject(Router);
  });

  it('redirects /book/schedule to /book/service when Vehicle or ServiceType is missing', () => {
    const result = TestBed.runInInjectionContext(() =>
      canActivateScheduleStep({} as never, {} as never),
    );
    expect(result instanceof UrlTree).toBe(true);
    expect(router.serializeUrl(result as UrlTree)).toBe('/book/service');

    store.selectVehicle(mockVehicle);
    store.selectServiceType(mockService);

    const allowed = TestBed.runInInjectionContext(() =>
      canActivateScheduleStep({} as never, {} as never),
    );
    expect(allowed).toBe(true);
  });

  it('redirects /book/review appropriately based on completed steps', () => {
    // Nothing selected -> /book/service
    const resEmpty = TestBed.runInInjectionContext(() =>
      canActivateReviewStep({} as never, {} as never),
    );
    expect(router.serializeUrl(resEmpty as UrlTree)).toBe('/book/service');

    // Page 1 done, Page 2 incomplete -> /book/schedule
    store.selectVehicle(mockVehicle);
    store.selectServiceType(mockService);
    const resPage1 = TestBed.runInInjectionContext(() =>
      canActivateReviewStep({} as never, {} as never),
    );
    expect(router.serializeUrl(resPage1 as UrlTree)).toBe('/book/schedule');

    // Full draft complete -> true
    store.selectDealership(mockDealership);
    store.selectServiceBay(mockBay);
    store.selectTechnician(mockTech);
    store.selectSlot(
      {
        startTime: '2026-12-21T09:00:00.000Z',
        endTime: '2026-12-21T10:00:00.000Z',
        localStartTime: '09:00',
        localEndTime: '10:00',
        remainingBayCapacity: 1,
      },
      '2026-12-21',
    );
    const allowed = TestBed.runInInjectionContext(() =>
      canActivateReviewStep({} as never, {} as never),
    );
    expect(allowed).toBe(true);
  });
});
