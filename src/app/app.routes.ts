import { Routes } from '@angular/router';
import { APP_ROUTES } from './contracts/constants';
import { canActivateReviewStep, canActivateScheduleStep } from './core/guards/booking-step.guards';
import { MyAppointmentsPageComponent } from './features/my-appointments/my-appointments-page/my-appointments-page.component';

export const routes: Routes = [
  {
    path: APP_ROUTES.MY_APPOINTMENTS,
    component: MyAppointmentsPageComponent,
    title: 'My Appointments | Unified Service Scheduler',
  },
  {
    path: APP_ROUTES.BOOK_SERVICE,
    loadComponent: () =>
      import(
        './features/booking-wizard/service-selection-page/service-selection-page.component'
      ).then((m) => m.ServiceSelectionPageComponent),
    title: 'Select Vehicle & Service | Unified Service Scheduler',
  },
  {
    path: APP_ROUTES.BOOK_SCHEDULE,
    canActivate: [canActivateScheduleStep],
    loadComponent: () =>
      import(
        './features/booking-wizard/schedule-selection-page/schedule-selection-page.component'
      ).then((m) => m.ScheduleSelectionPageComponent),
    title: 'Schedule Appointment | Unified Service Scheduler',
  },
  {
    path: APP_ROUTES.BOOK_REVIEW,
    canActivate: [canActivateReviewStep],
    loadComponent: () =>
      import(
        './features/booking-wizard/review-booking-page/review-booking-page.component'
      ).then((m) => m.ReviewBookingPageComponent),
    title: 'Review & Confirm | Unified Service Scheduler',
  },
  {
    path: '**',
    redirectTo: APP_ROUTES.MY_APPOINTMENTS,
  },
];
