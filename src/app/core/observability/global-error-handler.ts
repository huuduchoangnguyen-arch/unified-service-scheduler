import { ErrorHandler, inject, Injectable } from '@angular/core';
import { ObservabilityService } from './observability.service';

@Injectable()
export class GlobalErrorHandler implements ErrorHandler {
  private readonly observability = inject(ObservabilityService);

  handleError(error: unknown): void {
    this.observability.trackUnhandledError(error);
    console.error(error);
  }
}
