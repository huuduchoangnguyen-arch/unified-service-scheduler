import { HttpErrorResponse } from '@angular/common/http';
import {
  ApiErrorCode,
  ApiErrorDetails,
  ConflictSource,
  isApiErrorResponse,
} from '../../contracts/api';
import { HTTP_HEADERS } from '../../contracts/constants';

export class SchedulerApiError extends Error {
  constructor(
    public readonly httpStatus: number,
    public readonly code: ApiErrorCode | 'NETWORK_ERROR',
    message: string,
    public readonly correlationId: string,
    public readonly details?: ApiErrorDetails,
  ) {
    super(message);
    this.name = 'SchedulerApiError';
  }

  get isConflict(): boolean {
    return this.httpStatus === 409 && this.code === 'SLOT_UNAVAILABLE';
  }

  get conflictSource(): ConflictSource | undefined {
    return this.details?.conflictSource;
  }
}

export function normalizeHttpError(
  error: unknown,
  fallbackCorrelationId?: string,
): SchedulerApiError {
  if (error instanceof SchedulerApiError) {
    return error;
  }

  if (error instanceof HttpErrorResponse) {
    const headerCorrId = error.headers?.get(HTTP_HEADERS.CORRELATION_ID) ?? undefined;
    if (isApiErrorResponse(error.error)) {
      return new SchedulerApiError(
        error.status,
        error.error.code,
        error.error.message,
        error.error.correlationId || headerCorrId || fallbackCorrelationId || 'unknown',
        error.error.details,
      );
    }

    return new SchedulerApiError(
      error.status,
      'NETWORK_ERROR',
      error.message || 'Unable to reach the scheduling service. Please try again.',
      headerCorrId || fallbackCorrelationId || 'unknown',
    );
  }

  return new SchedulerApiError(
    0,
    'NETWORK_ERROR',
    error instanceof Error ? error.message : 'Unexpected scheduling error.',
    fallbackCorrelationId || 'unknown',
  );
}
