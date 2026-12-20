import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { APP_ROUTES } from '../../contracts/constants';
import { BookingStore } from '../stores/booking.store';

/**
 * Protects Page 2 (/book/schedule): if Vehicle or Service Type is missing
 * (e.g. after a browser refresh), redirects cleanly to Page 1 (/book/service).
 */
export const canActivateScheduleStep: CanActivateFn = () => {
  const store = inject(BookingStore);
  const router = inject(Router);

  if (store.canProceedToSchedule()) {
    return true;
  }
  return router.parseUrl(`/${APP_ROUTES.BOOK_SERVICE}`);
};

/**
 * Protects Page 3 (/book/review): if Dealership, ServiceBay, Technician, or Selected Slot
 * is missing, redirects to /book/schedule (or /book/service if Page 1 is also incomplete).
 */
export const canActivateReviewStep: CanActivateFn = () => {
  const store = inject(BookingStore);
  const router = inject(Router);

  if (store.canProceedToReview()) {
    return true;
  }
  if (store.canProceedToSchedule()) {
    return router.parseUrl(`/${APP_ROUTES.BOOK_SCHEDULE}`);
  }
  return router.parseUrl(`/${APP_ROUTES.BOOK_SERVICE}`);
};
