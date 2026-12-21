import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { MatIconModule } from '@angular/material/icon';
import {
  NavigationEnd,
  Router,
  RouterLink,
  RouterLinkActive,
  RouterOutlet,
} from '@angular/router';
import { filter, map } from 'rxjs';
import { WizardStep } from './app.model';
import { APP_ROUTES } from './contracts/constants';
import { BookingStore } from './core/stores/booking.store';
import { ReferenceCatalogStore } from './core/stores/reference-catalog.store';

const DEMO_SWITCHER_CUSTOMER_IDS = new Set(['cust_001', 'cust_002']);

const WIZARD_STEPS: readonly WizardStep[] = [
  { number: 1, label: 'Vehicle & Service', route: `/${APP_ROUTES.BOOK_SERVICE}` },
  { number: 2, label: 'Dealership & Schedule', route: `/${APP_ROUTES.BOOK_SCHEDULE}` },
  { number: 3, label: 'Review & Confirm', route: `/${APP_ROUTES.BOOK_REVIEW}` },
];

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, MatIconModule],
  templateUrl: './app.html',
  styleUrl: './app.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class App {
  protected readonly catalogs = inject(ReferenceCatalogStore);
  protected readonly bookingStore = inject(BookingStore);
  private readonly router = inject(Router);

  protected readonly wizardSteps = WIZARD_STEPS;

  private readonly currentUrl = toSignal(
    this.router.events.pipe(
      filter((e): e is NavigationEnd => e instanceof NavigationEnd),
      map((e) => e.urlAfterRedirects),
    ),
    { initialValue: this.router.url },
  );

  protected readonly isInWizard = computed<boolean>(() =>
    this.currentUrl().startsWith('/book/'),
  );

  protected readonly activeWizardStep = computed<number>(() => {
    const url = this.currentUrl();
    if (url.startsWith(`/${APP_ROUTES.BOOK_REVIEW}`)) {
      return 3;
    }
    if (url.startsWith(`/${APP_ROUTES.BOOK_SCHEDULE}`)) {
      return 2;
    }
    if (url.startsWith(`/${APP_ROUTES.BOOK_SERVICE}`)) {
      return 1;
    }
    return 0;
  });

  /** Show primary Car Users in the demo switcher (exclude background unknown users). */
  protected readonly demoCustomers = computed(() =>
    this.catalogs.customers().filter((c) => DEMO_SWITCHER_CUSTOMER_IDS.has(c.id)),
  );

  protected onDemoCustomerChange(event: Event): void {
    const select = event.target as HTMLSelectElement;
    const customerId = select.value;
    if (!customerId) {
      return;
    }
    this.bookingStore.switchDemoCustomer(customerId);
    void this.router.navigate(['/']);
  }
}
