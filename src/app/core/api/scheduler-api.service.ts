import { HttpClient, HttpContext, HttpHeaders, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { catchError, map, Observable, throwError } from 'rxjs';
import {
  AppointmentCard,
  AvailabilityQueryParams,
  AvailabilityResponse,
  CreateAppointmentRequest,
  CreateAppointmentResult,
  ServiceBayOption,
} from '../../contracts/api';
import { HTTP_HEADERS } from '../../contracts/constants';
import {
  AppointmentStatus,
  Customer,
  Dealership,
  QualificationType,
  ServiceType,
  Technician,
  Vehicle,
  VehicleType,
} from '../../contracts/entities';
import { API_BASE_URL, CORRELATION_ID_CTX } from '../../contracts/tokens';
import { normalizeHttpError } from './scheduler-api-error';

@Injectable({ providedIn: 'root' })
export class SchedulerApiService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = inject(API_BASE_URL);

  getCustomers(correlationId?: string): Observable<readonly Customer[]> {
    return this.http
      .get<readonly Customer[]>(`${this.baseUrl}/customers`, {
        context: this.buildContext(correlationId),
      })
      .pipe(catchError((err) => this.handleError(err, correlationId)));
  }

  getVehicleTypes(correlationId?: string): Observable<readonly VehicleType[]> {
    return this.http
      .get<readonly VehicleType[]>(`${this.baseUrl}/vehicle-types`, {
        context: this.buildContext(correlationId),
      })
      .pipe(catchError((err) => this.handleError(err, correlationId)));
  }

  getQualificationTypes(correlationId?: string): Observable<readonly QualificationType[]> {
    return this.http
      .get<readonly QualificationType[]>(`${this.baseUrl}/qualification-types`, {
        context: this.buildContext(correlationId),
      })
      .pipe(catchError((err) => this.handleError(err, correlationId)));
  }

  getCustomerVehicles(customerId: string, correlationId?: string): Observable<readonly Vehicle[]> {
    return this.http
      .get<readonly Vehicle[]>(
        `${this.baseUrl}/customers/${encodeURIComponent(customerId)}/vehicles`,
        {
          context: this.buildContext(correlationId),
        },
      )
      .pipe(catchError((err) => this.handleError(err, correlationId)));
  }

  getServiceTypes(
    vehicleTypeId: string,
    correlationId?: string,
  ): Observable<readonly ServiceType[]> {
    const params = new HttpParams().set('vehicleTypeId', vehicleTypeId);
    return this.http
      .get<readonly ServiceType[]>(`${this.baseUrl}/service-types`, {
        params,
        context: this.buildContext(correlationId),
      })
      .pipe(catchError((err) => this.handleError(err, correlationId)));
  }

  searchDealerships(q?: string, correlationId?: string): Observable<readonly Dealership[]> {
    let params = new HttpParams();
    const trimmed = q?.trim();
    if (trimmed) {
      params = params.set('q', trimmed);
    }

    return this.http
      .get<readonly Dealership[]>(`${this.baseUrl}/dealerships`, {
        params,
        context: this.buildContext(correlationId),
      })
      .pipe(catchError((err) => this.handleError(err, correlationId)));
  }

  getDealershipServiceBays(
    dealershipId: string,
    options?: { readonly serviceTypeId?: string; readonly q?: string },
    correlationId?: string,
  ): Observable<readonly ServiceBayOption[]> {
    let params = new HttpParams();
    if (options?.serviceTypeId) {
      params = params.set('serviceTypeId', options.serviceTypeId);
    }
    const trimmed = options?.q?.trim();
    if (trimmed) {
      params = params.set('q', trimmed);
    }

    return this.http
      .get<readonly ServiceBayOption[]>(
        `${this.baseUrl}/dealerships/${encodeURIComponent(dealershipId)}/service-bays`,
        {
          params,
          context: this.buildContext(correlationId),
        },
      )
      .pipe(catchError((err) => this.handleError(err, correlationId)));
  }

  getServiceBayTechnicians(
    serviceBayId: string,
    serviceTypeId: string,
    q?: string,
    correlationId?: string,
  ): Observable<readonly Technician[]> {
    let params = new HttpParams().set('serviceTypeId', serviceTypeId);
    const trimmed = q?.trim();
    if (trimmed) {
      params = params.set('q', trimmed);
    }

    return this.http
      .get<readonly Technician[]>(
        `${this.baseUrl}/service-bays/${encodeURIComponent(serviceBayId)}/technicians`,
        {
          params,
          context: this.buildContext(correlationId),
        },
      )
      .pipe(catchError((err) => this.handleError(err, correlationId)));
  }

  getAvailability(
    query: AvailabilityQueryParams,
    demoCustomerId?: string | null,
    correlationId?: string,
  ): Observable<AvailabilityResponse> {
    const params = new HttpParams()
      .set('dealershipId', query.dealershipId)
      .set('serviceTypeId', query.serviceTypeId)
      .set('serviceBayId', query.serviceBayId)
      .set('technicianId', query.technicianId)
      .set('from', query.from)
      .set('to', query.to);

    let headers = new HttpHeaders();
    if (demoCustomerId) {
      headers = headers.set(HTTP_HEADERS.DEMO_CUSTOMER_ID, demoCustomerId);
    }

    return this.http
      .get<AvailabilityResponse>(`${this.baseUrl}/availability`, {
        params,
        headers,
        context: this.buildContext(correlationId),
      })
      .pipe(catchError((err) => this.handleError(err, correlationId)));
  }

  createAppointment(
    request: CreateAppointmentRequest,
    idempotencyKey: string,
    correlationId?: string,
  ): Observable<CreateAppointmentResult> {
    const headers = new HttpHeaders().set(HTTP_HEADERS.IDEMPOTENCY_KEY, idempotencyKey);

    return this.http
      .post<AppointmentCard>(`${this.baseUrl}/appointments`, request, {
        headers,
        context: this.buildContext(correlationId),
        observe: 'response',
      })
      .pipe(
        map((response) => {
          if (!response.body) {
            throw new Error('Empty appointment response body.');
          }
          return {
            appointment: response.body,
            idempotencyReplayed:
              response.headers.get(HTTP_HEADERS.IDEMPOTENCY_REPLAYED) === 'true',
            correlationId:
              response.headers.get(HTTP_HEADERS.CORRELATION_ID) ?? correlationId ?? 'unknown',
          };
        }),
        catchError((err) => this.handleError(err, correlationId)),
      );
  }

  getAppointments(
    customerId: string,
    status?: AppointmentStatus,
    correlationId?: string,
  ): Observable<readonly AppointmentCard[]> {
    let params = new HttpParams().set('customerId', customerId);
    if (status) {
      params = params.set('status', status);
    }

    return this.http
      .get<readonly AppointmentCard[]>(`${this.baseUrl}/appointments`, {
        params,
        context: this.buildContext(correlationId),
      })
      .pipe(catchError((err) => this.handleError(err, correlationId)));
  }

  private buildContext(correlationId?: string): HttpContext {
    const context = new HttpContext();
    if (correlationId) {
      context.set(CORRELATION_ID_CTX, correlationId);
    }
    return context;
  }

  private handleError(err: unknown, correlationId?: string): Observable<never> {
    return throwError(() => normalizeHttpError(err, correlationId));
  }
}
