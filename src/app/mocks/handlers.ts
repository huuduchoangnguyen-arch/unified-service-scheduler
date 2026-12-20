import { delay, http, HttpResponse, JsonBodyType } from 'msw';
import {
  ApiErrorCode,
  ApiErrorDetails,
  ApiErrorResponse,
  CreateAppointmentRequest,
  ServiceBayOption,
} from '../contracts/api';
import { API_BASE_PATH, HTTP_HEADERS } from '../contracts/constants';
import { Appointment, AppointmentStatus } from '../contracts/entities';
import { computeAvailability } from '../scheduling-engine/availability-composer';
import { validateAndCheckConflict } from '../scheduling-engine/booking-validator';
import { isTechnicianEligibleForBayService } from '../scheduling-engine/technician-checker';
import { emitServerLog, emitServerMetric } from './mock-server-telemetry';
import { MockStore } from './mock-store';

export interface MockHandlerOptions {
  /** Simulated network latency in ms (executed BEFORE atomic critical sections). */
  readonly simulatedDelayMs?: number;
  /** Injectable clock getter for deterministic tests. */
  readonly getNow?: () => Date;
}

function getCorrelationId(request: Request): string {
  return request.headers.get(HTTP_HEADERS.CORRELATION_ID) ?? crypto.randomUUID();
}

function jsonWithCorrelation<T>(
  body: T,
  correlationId: string,
  status = 200,
  extraHeaders?: Record<string, string>,
): HttpResponse<JsonBodyType> {
  return HttpResponse.json(body as JsonBodyType, {
    status,
    headers: {
      [HTTP_HEADERS.CORRELATION_ID]: correlationId,
      ...extraHeaders,
    },
  });
}

function errorResponse(
  status: 400 | 404 | 409 | 500,
  code: ApiErrorCode,
  message: string,
  correlationId: string,
  details?: ApiErrorDetails,
): HttpResponse<JsonBodyType> {
  const payload: ApiErrorResponse = details
    ? { code, message, correlationId, details }
    : { code, message, correlationId };
  return jsonWithCorrelation(payload, correlationId, status);
}

function generateAppointmentId(localDate: string): string {
  const compactDate = localDate.replaceAll('-', '');
  const suffix = crypto.randomUUID().slice(0, 6);
  return `apt_${compactDate}_${suffix}`;
}

export function createHandlers(store: MockStore, options: MockHandlerOptions = {}) {
  const simulatedDelayMs = options.simulatedDelayMs ?? 0;
  const getNow = options.getNow ?? (() => new Date());

  const maybeDelay = async () => {
    if (simulatedDelayMs > 0) {
      await delay(simulatedDelayMs);
    }
  };

  const apiUrl = (path: string) => `*${API_BASE_PATH}${path}`;

  return [
    // 1. Bootstrap: GET /api/v1/customers
    http.get(apiUrl('/customers'), async ({ request }) => {
      const start = performance.now();
      const correlationId = getCorrelationId(request);
      await maybeDelay();

      const customers = store.getCustomers();
      emitServerLog({
        level: 'INFO',
        event: 'CUSTOMERS_FETCHED',
        correlationId,
        route: 'GET /api/v1/customers',
        httpStatus: 200,
        durationMs: performance.now() - start,
        context: { count: customers.length },
      });

      return jsonWithCorrelation(customers, correlationId);
    }),

    // 2. Bootstrap / Page 1: GET /api/v1/vehicle-types
    http.get(apiUrl('/vehicle-types'), async ({ request }) => {
      const start = performance.now();
      const correlationId = getCorrelationId(request);
      await maybeDelay();

      const vehicleTypes = store.getVehicleTypes();
      emitServerLog({
        level: 'INFO',
        event: 'VEHICLE_TYPES_FETCHED',
        correlationId,
        route: 'GET /api/v1/vehicle-types',
        httpStatus: 200,
        durationMs: performance.now() - start,
        context: { count: vehicleTypes.length },
      });

      return jsonWithCorrelation(vehicleTypes, correlationId);
    }),

    // 3. Bootstrap / Page 1: GET /api/v1/qualification-types
    http.get(apiUrl('/qualification-types'), async ({ request }) => {
      const start = performance.now();
      const correlationId = getCorrelationId(request);
      await maybeDelay();

      const qualificationTypes = store.getQualificationTypes();
      emitServerLog({
        level: 'INFO',
        event: 'QUALIFICATION_TYPES_FETCHED',
        correlationId,
        route: 'GET /api/v1/qualification-types',
        httpStatus: 200,
        durationMs: performance.now() - start,
        context: { count: qualificationTypes.length },
      });

      return jsonWithCorrelation(qualificationTypes, correlationId);
    }),

    // 4. Page 1: GET /api/v1/customers/:customerId/vehicles
    http.get(apiUrl('/customers/:customerId/vehicles'), async ({ request, params }) => {
      const start = performance.now();
      const correlationId = getCorrelationId(request);
      await maybeDelay();

      const customerId = String(params['customerId']);
      const customer = store.getCustomerById(customerId);
      if (!customer) {
        emitServerLog({
          level: 'WARN',
          event: 'CUSTOMER_NOT_FOUND',
          correlationId,
          route: 'GET /api/v1/customers/:customerId/vehicles',
          httpStatus: 404,
          durationMs: performance.now() - start,
          context: { customerId },
        });
        return errorResponse(404, 'RESOURCE_NOT_FOUND', 'Customer not found.', correlationId, {
          field: 'customerId',
        });
      }

      const vehicles = store.getVehiclesByCustomerId(customerId);
      emitServerLog({
        level: 'INFO',
        event: 'CUSTOMER_VEHICLES_FETCHED',
        correlationId,
        route: 'GET /api/v1/customers/:customerId/vehicles',
        httpStatus: 200,
        durationMs: performance.now() - start,
        context: { customerId, count: vehicles.length },
      });

      return jsonWithCorrelation(vehicles, correlationId);
    }),

    // 5. Page 1: GET /api/v1/service-types?vehicleTypeId=...
    http.get(apiUrl('/service-types'), async ({ request }) => {
      const start = performance.now();
      const correlationId = getCorrelationId(request);
      await maybeDelay();

      const url = new URL(request.url);
      const vehicleTypeId = url.searchParams.get('vehicleTypeId');

      if (!vehicleTypeId) {
        return errorResponse(
          400,
          'BAD_REQUEST',
          'Query parameter "vehicleTypeId" is required.',
          correlationId,
          { field: 'vehicleTypeId' },
        );
      }

      if (!store.getVehicleTypeById(vehicleTypeId)) {
        return errorResponse(404, 'RESOURCE_NOT_FOUND', 'Vehicle type not found.', correlationId, {
          field: 'vehicleTypeId',
        });
      }

      const compatible = store
        .getServiceTypes()
        .filter((svc) => svc.compatibleVehicleTypes.includes(vehicleTypeId));

      emitServerLog({
        level: 'INFO',
        event: 'SERVICE_TYPES_FETCHED',
        correlationId,
        route: 'GET /api/v1/service-types',
        httpStatus: 200,
        durationMs: performance.now() - start,
        context: { vehicleTypeId, count: compatible.length },
      });

      return jsonWithCorrelation(compatible, correlationId);
    }),

    // 6. Page 2: GET /api/v1/dealerships?q=... (name-only search!)
    http.get(apiUrl('/dealerships'), async ({ request }) => {
      const start = performance.now();
      const correlationId = getCorrelationId(request);
      await maybeDelay();

      const url = new URL(request.url);
      const q = (url.searchParams.get('q') ?? '').trim().toLowerCase();

      const dealerships = store
        .getDealerships()
        .filter((d) => (q.length === 0 ? true : d.name.toLowerCase().includes(q)));

      emitServerLog({
        level: 'INFO',
        event: 'DEALERSHIPS_SEARCHED',
        correlationId,
        route: 'GET /api/v1/dealerships',
        httpStatus: 200,
        durationMs: performance.now() - start,
        context: { resultCount: dealerships.length, hasQuery: q.length > 0 },
      });

      return jsonWithCorrelation(dealerships, correlationId);
    }),

    // 7. Page 2: GET /api/v1/dealerships/:dealershipId/service-bays?serviceTypeId=&q=
    http.get(
      apiUrl('/dealerships/:dealershipId/service-bays'),
      async ({ request, params }) => {
        const start = performance.now();
        const correlationId = getCorrelationId(request);
        await maybeDelay();

        const dealershipId = String(params['dealershipId']);
        if (!store.getDealershipById(dealershipId)) {
          return errorResponse(404, 'RESOURCE_NOT_FOUND', 'Dealership not found.', correlationId, {
            field: 'dealershipId',
          });
        }

        const url = new URL(request.url);
        const serviceTypeId = url.searchParams.get('serviceTypeId');
        const q = (url.searchParams.get('q') ?? '').trim().toLowerCase();

        const serviceType = serviceTypeId ? store.getServiceTypeById(serviceTypeId) : undefined;
        if (serviceTypeId && !serviceType) {
          return errorResponse(
            404,
            'RESOURCE_NOT_FOUND',
            'Service type not found.',
            correlationId,
            { field: 'serviceTypeId' },
          );
        }

        const bays = store
          .getServiceBaysByDealershipId(dealershipId)
          .filter((bay) => (q.length === 0 ? true : bay.name.toLowerCase().includes(q)));

        const result: ServiceBayOption[] = bays.map((bay) => {
          const bayTechs = store.getTechniciansByServiceBayId(bay.id);
          const qualifiedCount = serviceType
            ? bayTechs.filter((tech) => isTechnicianEligibleForBayService(tech, bay.id, serviceType))
                .length
            : bayTechs.length;

          return {
            ...bay,
            qualifiedTechnicianCount: qualifiedCount,
          };
        });

        if (serviceType && result.length > 0) {
          const zeroQualified = result.filter((b) => b.qualifiedTechnicianCount === 0).length;
          emitServerMetric({
            name: 'api_zero_qualified_bay_ratio',
            value: zeroQualified / result.length,
            correlationId,
            tags: { dealershipId, serviceTypeId: serviceType.id },
          });
        }

        emitServerLog({
          level: 'INFO',
          event: 'SERVICE_BAYS_FETCHED',
          correlationId,
          route: 'GET /api/v1/dealerships/:dealershipId/service-bays',
          httpStatus: 200,
          durationMs: performance.now() - start,
          context: { dealershipId, serviceTypeId: serviceTypeId ?? null, resultCount: result.length },
        });

        return jsonWithCorrelation(result, correlationId);
      },
    ),

    // 8. Page 2: GET /api/v1/service-bays/:serviceBayId/technicians?serviceTypeId=&q=
    http.get(
      apiUrl('/service-bays/:serviceBayId/technicians'),
      async ({ request, params }) => {
        const start = performance.now();
        const correlationId = getCorrelationId(request);
        await maybeDelay();

        const serviceBayId = String(params['serviceBayId']);
        const serviceBay = store.getServiceBayById(serviceBayId);
        if (!serviceBay) {
          return errorResponse(404, 'RESOURCE_NOT_FOUND', 'Service bay not found.', correlationId, {
            field: 'serviceBayId',
          });
        }

        const url = new URL(request.url);
        const serviceTypeId = url.searchParams.get('serviceTypeId');
        const q = (url.searchParams.get('q') ?? '').trim().toLowerCase();

        if (!serviceTypeId) {
          return errorResponse(
            400,
            'BAD_REQUEST',
            'Query parameter "serviceTypeId" is required.',
            correlationId,
            { field: 'serviceTypeId' },
          );
        }

        const serviceType = store.getServiceTypeById(serviceTypeId);
        if (!serviceType) {
          return errorResponse(
            404,
            'RESOURCE_NOT_FOUND',
            'Service type not found.',
            correlationId,
            { field: 'serviceTypeId' },
          );
        }

        const technicians = store
          .getTechniciansByServiceBayId(serviceBayId)
          .filter(
            (tech) =>
              isTechnicianEligibleForBayService(tech, serviceBayId, serviceType) &&
              (q.length === 0 ? true : tech.fullName.toLowerCase().includes(q)),
          );

        emitServerLog({
          level: 'INFO',
          event: 'TECHNICIANS_FETCHED',
          correlationId,
          route: 'GET /api/v1/service-bays/:serviceBayId/technicians',
          httpStatus: 200,
          durationMs: performance.now() - start,
          context: { serviceBayId, serviceTypeId, resultCount: technicians.length },
        });

        return jsonWithCorrelation(technicians, correlationId);
      },
    ),

    // 9. Page 2: GET /api/v1/availability
    http.get(apiUrl('/availability'), async ({ request }) => {
      const start = performance.now();
      const correlationId = getCorrelationId(request);
      await maybeDelay();

      const url = new URL(request.url);
      const dealershipId = url.searchParams.get('dealershipId');
      const serviceTypeId = url.searchParams.get('serviceTypeId');
      const serviceBayId = url.searchParams.get('serviceBayId');
      const technicianId = url.searchParams.get('technicianId');
      const from = url.searchParams.get('from');
      const to = url.searchParams.get('to');
      const callerCustomerId = request.headers.get(HTTP_HEADERS.DEMO_CUSTOMER_ID);

      if (!dealershipId || !serviceTypeId || !serviceBayId || !technicianId || !from || !to) {
        return errorResponse(
          400,
          'BAD_REQUEST',
          'Missing required query parameters for availability lookup.',
          correlationId,
        );
      }

      const dealership = store.getDealershipById(dealershipId);
      const serviceType = store.getServiceTypeById(serviceTypeId);
      const serviceBay = store.getServiceBayById(serviceBayId);
      const technician = store.getTechnicianById(technicianId);

      if (!dealership || !serviceType || !serviceBay || !technician) {
        return errorResponse(
          404,
          'RESOURCE_NOT_FOUND',
          'One or more scheduling resources were not found.',
          correlationId,
        );
      }

      if (serviceBay.dealershipId !== dealership.id || technician.dealershipId !== dealership.id) {
        return errorResponse(
          400,
          'DEALERSHIP_MISMATCH',
          'Service bay or technician does not belong to the requested dealership.',
          correlationId,
        );
      }

      if (technician.serviceBayId !== serviceBay.id) {
        return errorResponse(
          400,
          'INVALID_BAY_TECHNICIAN_PAIR',
          'Technician is not assigned to the requested service bay.',
          correlationId,
        );
      }

      // Mock REST API is sole reader of store; passes plain arrays into pure Scheduling Engine
      const availability = computeAvailability({
        dealership,
        serviceBay,
        technician,
        serviceType,
        appointments: store.getAppointments(),
        from,
        to,
        callerCustomerId,
        now: getNow(),
      });

      const durationMs = performance.now() - start;
      emitServerMetric({
        name: 'api_availability_duration_ms',
        value: Math.round(durationMs),
        correlationId,
        tags: { dealershipId, serviceBayId },
      });
      emitServerLog({
        level: 'INFO',
        event: 'AVAILABILITY_COMPUTED',
        correlationId,
        route: 'GET /api/v1/availability',
        httpStatus: 200,
        durationMs,
        context: { dealershipId, serviceBayId, technicianId, serviceTypeId, days: availability.days.length },
      });

      return jsonWithCorrelation(availability, correlationId);
    }),

    // 10. Page 3: POST /api/v1/appointments (Idempotent + Atomic Critical Section)
    http.post(apiUrl('/appointments'), async ({ request }) => {
      const start = performance.now();
      const correlationId = getCorrelationId(request);
      const idempotencyKey = request.headers.get(HTTP_HEADERS.IDEMPOTENCY_KEY);

      if (!idempotencyKey) {
        return errorResponse(
          400,
          'BAD_REQUEST',
          'Header "Idempotency-Key" is required.',
          correlationId,
          { field: HTTP_HEADERS.IDEMPOTENCY_KEY },
        );
      }

      const payload = (await request.json()) as CreateAppointmentRequest;

      // Simulated network delay ALWAYS runs BEFORE the atomic read -> validate -> write section (Section 6.1)
      await maybeDelay();

      // --- Synchronous Atomic Critical Section ---
      const replayedCard = store.getIdempotentResponse(idempotencyKey);
      if (replayedCard) {
        const durationMs = performance.now() - start;
        emitServerMetric({
          name: 'api_idempotent_replay_total',
          value: 1,
          correlationId,
          tags: { dealershipId: replayedCard.dealership.id },
        });
        emitServerLog({
          level: 'INFO',
          event: 'BOOKING_IDEMPOTENT_REPLAY',
          correlationId,
          route: 'POST /api/v1/appointments',
          httpStatus: 201,
          durationMs,
          context: {
            appointmentId: replayedCard.id,
            dealershipId: replayedCard.dealership.id,
            serviceBayId: replayedCard.serviceBay.id,
            technicianId: replayedCard.technician.id,
          },
        });

        return jsonWithCorrelation(replayedCard, correlationId, 201, {
          [HTTP_HEADERS.IDEMPOTENCY_REPLAYED]: 'true',
        });
      }

      const now = getNow();
      const verdict = validateAndCheckConflict({
        request: payload,
        customer: store.getCustomerById(payload.customerId),
        vehicle: store.getVehicleById(payload.vehicleId),
        dealership: store.getDealershipById(payload.dealershipId),
        serviceType: store.getServiceTypeById(payload.serviceTypeId),
        serviceBay: store.getServiceBayById(payload.serviceBayId),
        technician: store.getTechnicianById(payload.technicianId),
        appointments: store.getAppointments(),
        now,
      });

      const durationMs = performance.now() - start;

      if (!verdict.ok) {
        if (verdict.httpStatus === 409) {
          emitServerMetric({
            name: 'api_booking_conflict_ratio',
            value: 1,
            correlationId,
            tags: {
              dealershipId: payload.dealershipId,
              conflictSource: verdict.details?.conflictSource ?? 'UNKNOWN',
            },
          });
        }

        emitServerLog({
          level: 'WARN',
          event: verdict.httpStatus === 409 ? 'BOOKING_CONFLICT' : 'BOOKING_VALIDATION_FAILED',
          correlationId,
          route: 'POST /api/v1/appointments',
          httpStatus: verdict.httpStatus,
          durationMs,
          context: {
            dealershipId: payload.dealershipId,
            serviceTypeId: payload.serviceTypeId,
            serviceBayId: payload.serviceBayId,
            technicianId: payload.technicianId,
            code: verdict.code,
            conflictSource: verdict.details?.conflictSource,
            slotStartUtc: payload.startTime,
          },
        });

        return errorResponse(
          verdict.httpStatus,
          verdict.code,
          verdict.message,
          correlationId,
          verdict.details,
        );
      }

      const newAppointment: Appointment = {
        id: generateAppointmentId(verdict.localDate),
        customerId: payload.customerId,
        vehicleId: payload.vehicleId,
        dealershipId: payload.dealershipId,
        serviceTypeId: payload.serviceTypeId,
        serviceBayId: payload.serviceBayId,
        technicianId: payload.technicianId,
        startTime: verdict.startTime,
        endTime: verdict.endTime,
        blockedUntil: verdict.blockedUntil,
        status: 'CONFIRMED',
        createdAt: now.toISOString(),
      };

      const card = store.saveAppointmentAtomically(newAppointment, idempotencyKey);
      // --- End Synchronous Atomic Critical Section ---

      emitServerMetric({
        name: 'api_booking_confirm_duration_ms',
        value: Math.round(durationMs),
        correlationId,
        tags: { dealershipId: payload.dealershipId },
      });
      emitServerMetric({
        name: 'api_booking_conflict_ratio',
        value: 0,
        correlationId,
        tags: { dealershipId: payload.dealershipId },
      });
      emitServerLog({
        level: 'INFO',
        event: 'BOOKING_CONFIRMED',
        correlationId,
        route: 'POST /api/v1/appointments',
        httpStatus: 201,
        durationMs,
        context: {
          appointmentId: card.id,
          dealershipId: payload.dealershipId,
          serviceTypeId: payload.serviceTypeId,
          serviceBayId: payload.serviceBayId,
          technicianId: payload.technicianId,
          slotStartUtc: card.startTime,
        },
      });

      return jsonWithCorrelation(card, correlationId, 201);
    }),

    // 11. Landing Page (/): GET /api/v1/appointments?customerId=&status=
    http.get(apiUrl('/appointments'), async ({ request }) => {
      const start = performance.now();
      const correlationId = getCorrelationId(request);
      await maybeDelay();

      const url = new URL(request.url);
      const customerId = url.searchParams.get('customerId');
      const status = url.searchParams.get('status') as AppointmentStatus | null;

      if (!customerId) {
        return errorResponse(
          400,
          'BAD_REQUEST',
          'Query parameter "customerId" is required.',
          correlationId,
          { field: 'customerId' },
        );
      }

      if (!store.getCustomerById(customerId)) {
        return errorResponse(404, 'RESOURCE_NOT_FOUND', 'Customer not found.', correlationId, {
          field: 'customerId',
        });
      }

      const cards = store
        .getAppointments()
        .filter((apt) => apt.customerId === customerId && (!status || apt.status === status))
        .slice()
        .sort((a, b) => a.startTime.localeCompare(b.startTime))
        .map((apt) => store.buildAppointmentCard(apt));

      emitServerLog({
        level: 'INFO',
        event: 'APPOINTMENTS_FETCHED',
        correlationId,
        route: 'GET /api/v1/appointments',
        httpStatus: 200,
        durationMs: performance.now() - start,
        context: { customerId, count: cards.length },
      });

      return jsonWithCorrelation(cards, correlationId);
    }),
  ];
}
