import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AvailabilityResponse } from '../../contracts/api';
import { WeeklyScheduleGridComponent } from './weekly-schedule-grid.component';

const mockAvailability: AvailabilityResponse = {
  dealershipId: 'dlr_london_west',
  serviceBayId: 'bay_ev_north',
  technicianId: 'tech_sarah_04',
  timezone: 'Europe/London',
  maxConcurrentVehicles: 2,
  serviceDurationMinutes: 60,
  turnaroundBufferMinutes: 15,
  slotGranularityMinutes: 30,
  weekTimeBounds: {
    earliestOpen: '08:00',
    latestClose: '12:00',
  },
  days: [
    {
      date: '2026-12-21',
      operatingHours: { open: '08:00', close: '12:00' },
      events: [
        {
          id: 'evt_bay_1',
          scope: 'SERVICE_BAY',
          startTime: '2026-12-21T09:00:00.000Z',
          endTime: '2026-12-21T10:00:00.000Z',
          blockedUntil: '2026-12-21T10:15:00.000Z',
          localStartTime: '09:00',
          localEndTime: '10:00',
          localBlockedUntil: '10:15',
          isOwnBooking: false,
          label: 'Bay Stall Occupied',
        },
        {
          id: 'evt_own_1',
          scope: 'BOTH',
          startTime: '2026-12-21T10:30:00.000Z',
          endTime: '2026-12-21T11:30:00.000Z',
          blockedUntil: '2026-12-21T11:45:00.000Z',
          localStartTime: '10:30',
          localEndTime: '11:30',
          localBlockedUntil: '11:45',
          isOwnBooking: true,
          label: 'Your Booking',
        },
      ],
      slots: [
        {
          startTime: '2026-12-21T09:00:00.000Z',
          endTime: '2026-12-21T10:00:00.000Z',
          localStartTime: '09:00',
          localEndTime: '10:00',
          remainingBayCapacity: 1,
        },
      ],
    },
    {
      date: '2026-12-22',
      operatingHours: null,
      events: [],
      slots: [],
      unavailableReason: 'BAY_CLOSED',
    },
  ],
};

describe('WeeklyScheduleGridComponent', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [WeeklyScheduleGridComponent],
    }).compileComponents();
  });

  it('renders anonymized occupancy blocks, closed days, hover preview, slot selection, and week navigation', async () => {
    const fixture = TestBed.createComponent(WeeklyScheduleGridComponent);
    fixture.componentRef.setInput('availability', mockAvailability);
    fixture.componentRef.setInput('weekFrom', '2026-12-21');
    fixture.componentRef.setInput('weekTo', '2026-12-27');
    await fixture.whenStable();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('Bay Stall Occupied');
    expect(el.textContent).toContain('Your Booking');
    expect(el.textContent).toContain('Bay Closed');

    // Hovering open 09:00 slot shows local preview overlay with buffer
    const slotBtn = el.querySelector<HTMLButtonElement>('[data-testid="slot-2026-12-21-09:00"]')!;
    expect(slotBtn).not.toBeNull();
    slotBtn.dispatchEvent(new Event('mouseenter'));
    await fixture.whenStable();

    const preview = el.querySelector('[data-testid="slot-hover-preview"]');
    expect(preview).not.toBeNull();
    expect(preview?.textContent).toContain('09:00–10:00');
    expect(preview?.textContent).toContain('+15m buffer');

    // Clicking emits slotSelected
    const selectedSpy = vi.fn();
    fixture.componentInstance.slotSelected.subscribe(selectedSpy);
    slotBtn.click();
    expect(selectedSpy).toHaveBeenCalledWith({
      localDate: '2026-12-21',
      slot: mockAvailability.days[0].slots[0],
    });

    // Clicking Next Week emits shifted Monday
    const weekSpy = vi.fn();
    fixture.componentInstance.weekChange.subscribe(weekSpy);
    el.querySelector<HTMLButtonElement>('[data-testid="week-next-btn"]')!.click();
    expect(weekSpy).toHaveBeenCalledWith('2026-12-28');
  });

  it('renders intersecting multi-stall unknown-user bookings in side-by-side lanes, keeps open cells clickable, and shows No Slots badge', async () => {
    const intersectingAvailability: AvailabilityResponse = {
      ...mockAvailability,
      maxConcurrentVehicles: 3,
      days: [
        {
          date: '2026-12-21',
          operatingHours: { open: '08:00', close: '12:00' },
          events: [
            {
              id: 'evt_overlap_a',
              scope: 'SERVICE_BAY',
              startTime: '2026-12-21T09:00:00.000Z',
              endTime: '2026-12-21T10:00:00.000Z',
              blockedUntil: '2026-12-21T10:15:00.000Z',
              localStartTime: '09:00',
              localEndTime: '10:00',
              localBlockedUntil: '10:15',
              isOwnBooking: false,
              label: 'Bay Stall Occupied',
            },
            {
              id: 'evt_overlap_b',
              scope: 'SERVICE_BAY',
              startTime: '2026-12-21T09:30:00.000Z',
              endTime: '2026-12-21T10:30:00.000Z',
              blockedUntil: '2026-12-21T10:45:00.000Z',
              localStartTime: '09:30',
              localEndTime: '10:30',
              localBlockedUntil: '10:45',
              isOwnBooking: false,
              label: 'Bay Stall Occupied',
            },
          ],
          slots: [
            {
              startTime: '2026-12-21T09:00:00.000Z',
              endTime: '2026-12-21T10:00:00.000Z',
              localStartTime: '09:00',
              localEndTime: '10:00',
              remainingBayCapacity: 1,
            },
          ],
        },
        {
          date: '2026-12-22',
          operatingHours: { open: '08:00', close: '12:00' },
          events: [],
          slots: [],
          unavailableReason: 'NO_SLOTS_AVAILABLE',
        },
      ],
    };

    const fixture = TestBed.createComponent(WeeklyScheduleGridComponent);
    fixture.componentRef.setInput('availability', intersectingAvailability);
    fixture.componentRef.setInput('weekFrom', '2026-12-21');
    fixture.componentRef.setInput('weekTo', '2026-12-27');
    await fixture.whenStable();

    const el = fixture.nativeElement as HTMLElement;
    const laneA = el.querySelector<HTMLElement>('[data-testid="event-evt_overlap_a"]')!;
    const laneB = el.querySelector<HTMLElement>('[data-testid="event-evt_overlap_b"]')!;

    // Two intersecting events split cleanly into 2 side-by-side 50% lanes
    expect(laneA.style.left).toBe('0%');
    expect(laneA.style.width).toBe('50%');
    expect(laneB.style.left).toBe('50%');
    expect(laneB.style.width).toBe('50%');
    expect(laneA.className).toContain('pointer-events-none');

    // Open slot underneath with 1/3 capacity remains clickable
    const selectedSpy = vi.fn();
    fixture.componentInstance.slotSelected.subscribe(selectedSpy);
    const slotBtn = el.querySelector<HTMLButtonElement>('[data-testid="slot-2026-12-21-09:00"]')!;
    expect(slotBtn.textContent).toContain('1/3');
    slotBtn.click();
    expect(selectedSpy).toHaveBeenCalledTimes(1);

    // NO_SLOTS_AVAILABLE open day renders "No Slots" badge
    const dayHeader = el.querySelector('[data-testid="grid-day-header-2026-12-22"]');
    expect(dayHeader?.textContent).toContain('No Slots');
  });
});
