import { provideHttpClient, withInterceptors } from '@angular/common/http';
import {
  ApplicationConfig,
  ErrorHandler,
  provideBrowserGlobalErrorListeners,
} from '@angular/core';
import { MAT_SNACK_BAR_DEFAULT_OPTIONS } from '@angular/material/snack-bar';
import { provideRouter } from '@angular/router';
import { routes } from './app.routes';
import { TELEMETRY_SINK } from './contracts/tokens';
import { GlobalErrorHandler } from './core/observability/global-error-handler';
import { LocalTelemetrySink } from './core/observability/local-telemetry-sink';
import { observabilityInterceptor } from './core/observability/observability.interceptor';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(routes),
    provideHttpClient(withInterceptors([observabilityInterceptor])),
    { provide: TELEMETRY_SINK, useExisting: LocalTelemetrySink },
    { provide: ErrorHandler, useClass: GlobalErrorHandler },
    {
      provide: MAT_SNACK_BAR_DEFAULT_OPTIONS,
      useValue: {
        verticalPosition: 'top',
        horizontalPosition: 'center',
      },
    },
  ],
};
