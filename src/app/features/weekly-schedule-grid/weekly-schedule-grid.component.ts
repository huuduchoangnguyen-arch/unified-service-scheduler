import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { provideNativeDateAdapter } from '@angular/material/core';
import { MatDatepickerInputEvent, MatDatepickerModule } from '@angular/material/datepicker';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatTooltipModule } from '@angular/material/tooltip';
import {
  AvailabilityEvent,
  AvailabilityResponse,
  BookableSlot,
} from '../../contracts/api';
import {
  formatLocalDateShort,
  formatWeekRangeLabel,
  getCurrentDealershipWeek,
  getMondayOfWeek,
  shiftWeek,
} from '../../core/helpers/date-display.helpers';
import {
  formatCalendarDate,
  formatMinutesToHhMm,
  formatUtcToLocalDate,
  parseHhMm,
} from '../../scheduling-engine/timezone-utils';
import {
  DayColumnViewModel,
  GridRowLabel,
  GridSlotSelection,
  PositionedEvent,
  PreviewBlock,
} from './weekly-schedule-grid.model';

const ROW_HEIGHT_PX = 44;

function assignEventLanes(
  events: readonly AvailabilityEvent[],
): Map<string, { lane: number; count: number }> {
  const result = new Map<string, { lane: number; count: number }>();
  if (events.length === 0) {
    return result;
  }

  const sorted = [...events].sort((a, b) => a.startTime.localeCompare(b.startTime));
  const laneEndTimes: number[] = [];
  const assignments: { id: string; startMs: number; endMs: number; lane: number }[] = [];

  for (const evt of sorted) {
    const startMs = Date.parse(evt.startTime);
    const endMs = Date.parse(evt.blockedUntil);
    let assignedLane = laneEndTimes.findIndex((end) => end <= startMs);
    if (assignedLane === -1) {
      assignedLane = laneEndTimes.length;
      laneEndTimes.push(endMs);
    } else {
      laneEndTimes[assignedLane] = endMs;
    }
    assignments.push({ id: evt.id, startMs, endMs, lane: assignedLane });
  }

  for (const item of assignments) {
    let maxLane = item.lane;
    for (const other of assignments) {
      if (other.startMs < item.endMs && other.endMs > item.startMs) {
        if (other.lane > maxLane) {
          maxLane = other.lane;
        }
      }
    }
    result.set(item.id, { lane: item.lane, count: maxLane + 1 });
  }

  return result;
}

@Component({
  selector: 'app-weekly-schedule-grid',
  imports: [
    MatButtonModule,
    MatDatepickerModule,
    MatIconModule,
    MatProgressBarModule,
    MatTooltipModule,
  ],
  providers: [provideNativeDateAdapter()],
  templateUrl: './weekly-schedule-grid.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    class: 'block',
  },
})
export class WeeklyScheduleGridComponent {
  readonly availability = input.required<AvailabilityResponse>();
  readonly selectedSlot = input<BookableSlot | null>(null);
  readonly selectedLocalDate = input<string | null>(null);
  readonly isLoading = input<boolean>(false);
  readonly weekFrom = input.required<string>();
  readonly weekTo = input.required<string>();

  readonly slotSelected = output<GridSlotSelection>();
  readonly weekChange = output<string>();

  protected readonly Math = Math;
  protected readonly rowHeightPx = ROW_HEIGHT_PX;

  private readonly hoveredState = signal<GridSlotSelection | null>(null);

  protected readonly weekRangeLabel = computed(() =>
    formatWeekRangeLabel(this.weekFrom(), this.weekTo()),
  );

  private readonly earliestOpenMinutes = computed(
    () => parseHhMm(this.availability().weekTimeBounds.earliestOpen).totalMinutes,
  );

  private readonly latestCloseMinutes = computed(
    () => parseHhMm(this.availability().weekTimeBounds.latestClose).totalMinutes,
  );

  protected readonly rowLabels = computed<readonly GridRowLabel[]>(() => {
    const start = this.earliestOpenMinutes();
    const end = this.latestCloseMinutes();
    const step = this.availability().slotGranularityMinutes;
    const rows: GridRowLabel[] = [];
    for (let m = start; m < end; m += step) {
      rows.push({ minute: m, label: formatMinutesToHhMm(m) });
    }
    return rows;
  });

  protected readonly gridHeightPx = computed(() => this.rowLabels().length * ROW_HEIGHT_PX);

  protected readonly dayColumns = computed<readonly DayColumnViewModel[]>(() => {
    const avail = this.availability();
    const earliest = this.earliestOpenMinutes();
    const step = avail.slotGranularityMinutes;
    const todayLocal = formatUtcToLocalDate(new Date(), avail.timezone);

    return avail.days.map((day) => {
      const openMinutes = day.operatingHours ? parseHhMm(day.operatingHours.open).totalMinutes : null;
      const closeMinutes = day.operatingHours ? parseHhMm(day.operatingHours.close).totalMinutes : null;
      const shortLabel = formatLocalDateShort(day.date);
      const slotsByTime = new Map(day.slots.map((s) => [s.localStartTime, s]));
      const slotAriaLabels = new Map(
        day.slots.map((s) => [
          s.localStartTime,
          `Book ${shortLabel} from ${s.localStartTime} to ${s.localEndTime}, ${s.remainingBayCapacity} of ${avail.maxConcurrentVehicles} bay stalls remaining`,
        ]),
      );
      const laneMap = assignEventLanes(day.events);

      const positionedEvents: PositionedEvent[] = day.events.map((event) => {
        const startMin = parseHhMm(event.localStartTime).totalMinutes;
        const endMin = parseHhMm(event.localEndTime).totalMinutes;
        const blockedMin = parseHhMm(event.localBlockedUntil).totalMinutes;
        const laneInfo = laneMap.get(event.id) ?? { lane: 0, count: 1 };

        return {
          event,
          topPx: ((startMin - earliest) / step) * ROW_HEIGHT_PX,
          serviceHeightPx: ((endMin - startMin) / step) * ROW_HEIGHT_PX,
          bufferHeightPx: Math.max(0, ((blockedMin - endMin) / step) * ROW_HEIGHT_PX),
          laneIndex: laneInfo.lane,
          laneCount: laneInfo.count,
        };
      });

      return {
        day,
        shortLabel,
        isToday: day.date === todayLocal,
        openMinutes,
        closeMinutes,
        slotsByTime,
        slotAriaLabels,
        positionedEvents,
      };
    });
  });

  protected readonly selectedBlock = computed<PreviewBlock | null>(() => {
    const slot = this.selectedSlot();
    const localDate = this.selectedLocalDate();
    if (!slot || !localDate) {
      return null;
    }
    return this.buildOverlayBlock(localDate, slot);
  });

  protected readonly hoveredBlock = computed<PreviewBlock | null>(() => {
    const hovered = this.hoveredState();
    if (!hovered) {
      return null;
    }
    if (
      this.selectedLocalDate() === hovered.localDate &&
      this.selectedSlot()?.startTime === hovered.slot.startTime
    ) {
      return null;
    }
    return this.buildOverlayBlock(hovered.localDate, hovered.slot);
  });

  protected onHoverSlot(localDate: string, slot: BookableSlot): void {
    this.hoveredState.set({ localDate, slot });
  }

  protected onLeaveSlot(): void {
    this.hoveredState.set(null);
  }

  protected onSelectSlot(localDate: string, slot: BookableSlot): void {
    this.hoveredState.set(null);
    this.slotSelected.emit({ localDate, slot });
  }

  protected onShiftWeek(deltaWeeks: number): void {
    const next = shiftWeek(this.weekFrom(), deltaWeeks);
    this.weekChange.emit(next.from);
  }

  protected onJumpToday(): void {
    const current = getCurrentDealershipWeek(this.availability().timezone);
    this.weekChange.emit(current.from);
  }

  protected onDateJump(event: MatDatepickerInputEvent<Date>): void {
    const picked = event.value;
    if (!picked) {
      return;
    }
    const localDate = formatCalendarDate(
      picked.getFullYear(),
      picked.getMonth() + 1,
      picked.getDate(),
    );
    this.weekChange.emit(getMondayOfWeek(localDate));
  }

  private buildOverlayBlock(localDate: string, slot: BookableSlot): PreviewBlock {
    const avail = this.availability();
    const earliest = this.earliestOpenMinutes();
    const step = avail.slotGranularityMinutes;
    const startMin = parseHhMm(slot.localStartTime).totalMinutes;

    return {
      localDate,
      slot,
      topPx: ((startMin - earliest) / step) * ROW_HEIGHT_PX,
      serviceHeightPx: (avail.serviceDurationMinutes / step) * ROW_HEIGHT_PX,
      bufferHeightPx: (avail.turnaroundBufferMinutes / step) * ROW_HEIGHT_PX,
    };
  }
}
