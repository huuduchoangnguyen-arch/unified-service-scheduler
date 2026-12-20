import { AvailabilityEvent, BookableSlot, DayAvailability } from '../../contracts/api';

export interface GridSlotSelection {
  readonly slot: BookableSlot;
  readonly localDate: string;
}

export interface GridRowLabel {
  readonly minute: number;
  readonly label: string;
}

export interface PositionedEvent {
  readonly event: AvailabilityEvent;
  readonly topPx: number;
  readonly serviceHeightPx: number;
  readonly bufferHeightPx: number;
  readonly laneIndex: number;
  readonly laneCount: number;
}

export interface PreviewBlock {
  readonly localDate: string;
  readonly slot: BookableSlot;
  readonly topPx: number;
  readonly serviceHeightPx: number;
  readonly bufferHeightPx: number;
}

export interface DayColumnViewModel {
  readonly day: DayAvailability;
  readonly shortLabel: string;
  readonly isToday: boolean;
  readonly openMinutes: number | null;
  readonly closeMinutes: number | null;
  readonly slotsByTime: ReadonlyMap<string, BookableSlot>;
  readonly slotAriaLabels: ReadonlyMap<string, string>;
  readonly positionedEvents: readonly PositionedEvent[];
}
