import {
  HttpErrorResponse,
  HttpEventType,
  HttpInterceptorFn,
} from '@angular/common/http';
import { inject } from '@angular/core';
import { catchError, finalize, tap, throwError } from 'rxjs';
import { isApiErrorResponse } from '../../contracts/api';
import { HTTP_HEADERS } from '../../contracts/constants';
import { CORRELATION_ID_CTX } from '../../contracts/tokens';
import { ObservabilityService } from './observability.service';
import { sanitizeRouteTemplate } from './pii-scrubber';

export const observabilityInterceptor: HttpInterceptorFn = (req, next) => {
  const observability = inject(ObservabilityService);
  const correlationId =
    req.context.get(CORRELATION_ID_CTX) ??
    req.headers.get(HTTP_HEADERS.CORRELATION_ID) ??
    crypto.randomUUID();

  const tracedReq = req.headers.has(HTTP_HEADERS.CORRELATION_ID)
    ? req
    : req.clone({
        setHeaders: {
          [HTTP_HEADERS.CORRELATION_ID]: correlationId,
        },
      });

  const route = sanitizeRouteTemplate(req.method, req.url);
  const start = performance.now();
  let settled = false;

  return next(tracedReq).pipe(
    tap((event) => {
      if (event.type === HttpEventType.Response) {
        settled = true;
        const durationMs = performance.now() - start;
        const replayed = event.headers.get(HTTP_HEADERS.IDEMPOTENCY_REPLAYED) === 'true';

        observability.trackPerceivedApiDuration(route, durationMs, event.status, correlationId);
        observability.log({
          level: 'INFO',
          event: 'HTTP_REQUEST_COMPLETED',
          correlationId,
          route,
          httpStatus: event.status,
          durationMs,
          ...(replayed ? { context: { idempotencyReplayed: true } } : {}),
        });
      }
    }),
    catchError((err: unknown) => {
      settled = true;
      const durationMs = performance.now() - start;

      if (err instanceof HttpErrorResponse) {
        const apiErr = isApiErrorResponse(err.error) ? err.error : null;
        const level = err.status >= 500 || err.status === 0 ? 'ERROR' : 'WARN';

        observability.log({
          level,
          event: 'HTTP_REQUEST_FAILED',
          correlationId: apiErr?.correlationId ?? correlationId,
          route,
          httpStatus: err.status,
          durationMs,
          context: {
            ...(apiErr ? { code: apiErr.code } : {}),
            ...(apiErr?.details?.conflictSource
              ? { conflictSource: apiErr.details.conflictSource }
              : {}),
          },
        });
      } else {
        observability.log({
          level: 'ERROR',
          event: 'HTTP_REQUEST_FAILED',
          correlationId,
          route,
          durationMs,
        });
      }

      return throwError(() => err);
    }),
    finalize(() => {
      if (!settled) {
        observability.log({
          level: 'DEBUG',
          event: 'HTTP_REQUEST_ABORTED',
          correlationId,
          route,
          durationMs: performance.now() - start,
          aborted: true,
        });
      }
    }),
  );
};
