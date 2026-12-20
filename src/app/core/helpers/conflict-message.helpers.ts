import { ConflictSource } from '../../contracts/api';

export function getConflictBannerMessage(
  source?: ConflictSource,
  fallbackMessage?: string,
): string {
  switch (source) {
    case 'SERVICE_BAY_CAPACITY_FULL':
      return 'That time slot is no longer available because the service bay reached full capacity. The schedule has been refreshed—please choose another open slot.';
    case 'TECHNICIAN_UNAVAILABLE':
      return 'That time slot is no longer available because the selected technician was just booked. The schedule has been refreshed—please choose another open slot.';
    case 'BOTH':
      return 'That time slot is no longer available because both the service bay and technician were just booked. The schedule has been refreshed—please choose another open slot.';
    default:
      return (
        fallbackMessage ??
        'That time slot was just taken. The schedule has been refreshed—please choose another open slot.'
      );
  }
}
