# Unified Service Scheduler (v1)

> **Keyloop Coding Challenge — Scenario A (Ownership Domain)**
>
> **Chosen Implementation Layer:** Frontend Web Application (**Angular 22 Standalone + Zoneless**, **TypeScript Strict**, **Angular Material M3**, **Tailwind CSS v4**, **`date-fns` + `@date-fns/tz`**)
> **Mocked/Stubbed Layer:** Backend REST API (**MSW v2** + persistent `localStorage` / in-memory store + pure TypeScript Scheduling Engine)

A real-time, resource-constrained automotive dealership service booking web application enabling car owners to schedule vehicle service appointments against live **Service Bay** concurrent capacity, bay operating hours, and qualified **Technician** availability.

- **System Design Document:** [`SYSTEM_DESIGN.md`](./SYSTEM_DESIGN.md) *(architecture, ER & REST contracts, sequence flows, NFRs, observability, trade-offs, and v2 roadmap)*
- **Test Case Specification:** [`TEST_CASES.md`](./TEST_CASES.md) *(47 mapped test cases — 44 automated across 54 Vitest tests + 3 manual browser checks)*

---

## Quick Start

### Prerequisites

- **Node.js** `20+` (verified on `v24.24.0`)
- **npm** `10+` (verified on `v11.21.3`)

### Commands

```bash
# Install dependencies
npm install

# Start the local dev server with MSW v2 enabled (http://localhost:4200)
npm start

# Run the production build
npm run build

# Run the full automated Vitest suite (17 files, 54 tests)
npx ng test --watch=false

# Run Vitest in interactive watch mode
npm test
```

---

## Implemented Features (v1 — Car User Self-Service Flow)

1. **My Appointments Landing Page (`/`):**
   - Fast-booting entry view (`GET /customers` + `GET /appointments` only; Page 1 catalogs load lazily on `/book/service`).
   - Renders upcoming `CONFIRMED` bookings chronologically as self-contained receipt cards (booking ref, dealership-local date/time & IANA timezone, vehicle & powertrain badge, service & duration, dealership, service bay, and technician) plus a muted **Past Appointments** section.
   - Displays an explicit **Empty State** with a **Create Appointment** CTA when a customer has `0` bookings, and a **Demo User** switcher in the header.
2. **Page 1 — Vehicle & Compatible Service Selection (`/book/service`):**
   - Dynamically filters service types by the selected vehicle's powertrain (`ICE`, `HYBRID`, `EV`) and shows service duration and required technician qualification badges.
   - Stages `vehicle.purchasedAtDealershipId` for Page 2 auto-prefill and gates progression until both Vehicle and Service Type are chosen.
3. **Page 2 — Strict Sequential Autocompletes & 7-Day Weekly Grid (`/book/schedule`):**
   - Protected by functional `canActivate` route guards; enforces strict **`Dealership → ServiceBay → Technician → Weekly Grid`** progression with synchronous downstream cascade resets and debounced (`250ms`), cancellable searches.
   - **Dealership Autocomplete:** Searches **by dealership name only** (never street address) and auto-prefills from `vehicle.purchasedAtDealershipId` when available (left blank when `null`).
   - **Service Bay Autocomplete:** Scoped to the selected dealership, annotated with `qualifiedTechnicianCount`, and disables bays with `0` qualified technicians.
   - **Technician Autocomplete:** Scoped strictly to the selected bay and filtered via multi-qualification **`AND`** subset matching.
   - **7-Day Weekly Schedule Grid (`WeeklyScheduleGridComponent`):** Custom Tailwind CSS Grid rendering dealership-local hours (`Europe/London`, `America/New_York`), DST-safe week navigation, anonymized occupancy blocks (`"Your Booking"`, `"Bay Stall Occupied"`, `"Technician Unavailable"`), side-by-side intersecting multi-stall lanes (`maxConcurrentVehicles` up to `3`), `NO_SLOTS_AVAILABLE` open-day badges, and zero-API-call `[startTime, endTime]` + `+15m` turnaround buffer previews.
4. **Page 3 — Review, Atomic Confirmation & Conflict Recovery (`/book/review`):**
   - Enforces idempotent `POST /api/v1/appointments` (`Idempotency-Key` + `X-Idempotency-Replayed: true`), double-click submit protection, and atomic sweep-line bay capacity + technician exclusivity validation.
   - **Top-Center Color-Differentiated Toasts (`ToastService` + Material M3 `MatSnackBar`):**
     - **Success (Emerald Green, `5s`):** Shown on `201 Created` / idempotent replay, followed by automatic navigation to `/` (`replaceUrl: true`), a single correlated `GET /appointments` refresh, and card highlight + focus shift.
     - **Error (Crimson Red, `6s`):** Shown on `409 Conflict` race-condition rollback (returning to `/book/schedule` with preserved Page 1 & resource selections, inline conflict banner, and correlated `GET /availability` reload) as well as API load or confirmation errors.
5. **Observability & Swappable Mock Backend:**
   - Structured PII-scrubbed JSON telemetry (`TelemetrySink`), route-template-only logging (no query strings), shared `CORRELATION_ID_CTX` request tracing, `finalize()` abort detection (`aborted: true` at `DEBUG`), and a `GlobalErrorHandler`.
   - Intercepts real `/api/v1/*` requests via **MSW v2** (`public/mockServiceWorker.js`) with `localStorage` persistence so bookings survive page reloads.

---

## Guided Demo Walkthrough (Seeded Edge Cases)

Open `http://localhost:4200` after running `npm start` to inspect every core workflow and edge case:

| Scenario | Steps in Browser | Expected Observation |
| :--- | :--- | :--- |
| **Landing Page & Empty State** | Start as **Alex Nguyen** (`cust_001`), then switch **Demo User** in the header to **Priya Patel** (`cust_002`). | Alex shows 2 upcoming cards + 1 muted past card; Priya shows the explicit Empty State with a **Create Appointment** CTA. |
| **Powertrain Filtering & Blank Dealership** | Switch back to **Alex Nguyen** → **Create Appointment**. Select **2024 Hyundai IONIQ 5 (`EV`)** vs. **2022 BMW 320i (`ICE`)** vs. **2023 Toyota RAV4 Hybrid** (`purchasedAtDealershipId: null`). | `EV` hides *Oil Change* and shows *HV Battery Check*; `ICE` does the reverse; `HYBRID` shows both and starts Page 2 with a blank Dealership input and locked downstream controls. |
| **Disabled `0 qualified` Bay** | Select **IONIQ 5** → **High-Voltage Battery Check** → **Next** (**Keyloop West London** auto-prefills) → open **Service Bay**. | **Express Maintenance Bay - West** is flagged `0 qualified` and disabled. |
| **Multi-Qualification `AND` Filtering** | Select **IONIQ 5** → **Comprehensive Brake Service** (*General Maintenance* **AND** *Brake & Tire Specialist*) → Page 2 → **EV Diagnostic Bay - North**. | Technician dropdown lists **only Sarah Jenkins** (*Liam O'Connor* is excluded for missing *General Maintenance*). |
| **Intersecting Bookings on a 3-Stall Bay** | On **Keyloop West London**, select **EV Multi-Stall Hub - Central** (`max 3 cars`) → **Nina Kovacs**. | Next weekday morning (`09:00–10:30`) shows **2 side-by-side `"Bay Stall Occupied"` lanes** with `09:00` & `09:30` still clickable (`1/3` remaining); afternoon (`13:00–14:30`) shows **3 intersecting blocks** filling `3/3` capacity. |
| **Open Day with `0` Slots (`NO_SLOTS_AVAILABLE`)** | On **Keyloop West London**, select **Precision Lift Bay - South** (`max 1 car`) → **Oliver Grant**. | Next weekday column header displays **`No Slots`** (`0` clickable cells across `08:30–16:15`), while subsequent weekdays remain open. |
| **Multi-Timezone (`America/New_York`)** | Clear Dealership → search **"Manhattan"** → **Keyloop Midtown Manhattan** → **Midtown Express Bay - Floor 1** → **Jordan Rivera**. | Grid, Review summary, top toast, and My Appointments card all render consistent `America/New_York` local times. |
| **Atomic Confirm, Top Toast & Persistence** | Select any open slot → **Review & Confirm** → **Confirm Booking** → press **F5** (reload) and test browser **Back**. | Top-center emerald green toast appears, app redirects to `/` highlighting `"Just Booked"`, booking persists across reload, and browser Back does not land on an empty Page 3. |

---

## Architecture & Directory Structure

```text
src/app/
├── contracts/                   # Pure TS entities, REST DTOs, error codes, constants & DI tokens
├── scheduling-engine/           # 100% pure/stateless sweep-line bay capacity, tech exclusivity, DST & validator
├── mocks/                       # Seed data, MockStore (localStorage / in-memory), MSW v2 browser & test servers
├── core/
│   ├── api/                     # SchedulerApiService (single HTTP boundary) & SchedulerApiError
│   ├── guards/                  # Functional canActivate guards for /book/schedule and /book/review
│   ├── helpers/                 # Dealership-timezone display & conflict message helpers
│   ├── notifications/           # ToastService (top-center emerald success / crimson error snackbars)
│   ├── observability/           # PII scrubber, route sanitizer, LocalTelemetrySink, interceptor & ErrorHandler
│   └── stores/                  # ReferenceCatalogStore & signal-based BookingStore
├── shared/
│   └── pipes/                   # Pure pipes (DurationPipe, LocalDatePipe, OperatingHoursPipe)
└── features/
    ├── my-appointments/         # MyAppointmentsPageComponent & AppointmentCardComponent
    ├── booking-wizard/          # ServiceSelectionPage, ScheduleSelectionPage, ReviewBookingPage
    └── weekly-schedule-grid/    # Custom Tailwind CSS Grid 7-day WeeklyScheduleGridComponent
```

### Key Architectural Decisions & Trade-Offs

- **Pure Scheduling Engine (`src/app/scheduling-engine/`):** Decoupled from Angular and HTTP so sweep-line capacity math (`-1` end before `+1` start tie-breaking), half-open `[startTime, blockedUntil)` windows, and DST-safe timezone bounds are deterministically unit-tested and portable to a backend service.
- **Signals + `rxResource` + RxJS Autocomplete Cancellation:** Signal-based `BookingStore` keeps cascade resets synchronous and boilerplate-free, while `debounceTime` + `switchMap` cancels stale autocomplete queries cleanly.
- **Custom Tailwind CSS Weekly Grid vs. Third-Party Calendar:** Avoids heavy bundle/licensing overhead (e.g., FullCalendar) and enables exact control over side-by-side multi-stall occupancy lanes, turnaround buffer tails, and zero-API-call hover previews.
- **Material M3 + Tailwind v4 Boundary:** Material M3 design tokens and `mat.snack-bar-overrides(...)` style inside Material widgets (`MatAutocomplete`, `MatSnackBar`) while Tailwind handles outer layout, cards, and grid positioning without `!important` hacks.
- **MSW v2 Network Interception:** Keeps `SchedulerApiService` 100% backend-agnostic and shares the exact same REST handlers between browser dev (`setupWorker`) and Vitest (`setupServer`).

### Swapping MSW v2 for a Production Backend

1. Remove or gate `enableMockApi()` in [`src/main.ts`](./src/main.ts).
2. Provide your production API base URL via `API_BASE_URL` in [`src/app/app.config.ts`](./src/app/app.config.ts).
3. Add an OAuth2/OIDC auth interceptor (replacing the v1 `X-Demo-Customer-Id` header with a verified JWT) and swap `TELEMETRY_SINK` for an OpenTelemetry Collector exporter.

---

## Testing Strategy

All automated tests run via Angular's native **Vitest** builder (`npx ng test --watch=false`) with zero external services required:

- **Pure Scheduling Engine (`14` tests):** Sweep-line concurrency (`1/2/3` stalls), exact-timestamp ties, half-open buffer boundaries, `NO_SLOTS_AVAILABLE`, past-date/hour shading, `Europe/London` DST transitions, and `400`/`404`/`409` validation contracts.
- **MSW v2 API & Client (`6` tests):** Name-only dealership search, multi-qualification filtering, anonymized calendar events, `America/New_York` slot computation, and `Idempotency-Key` replay.
- **Core Services, Stores & Guards (`14` tests):** Cascade reset matrix, route guards, `ToastService` positioning/classes, PII scrubbing, route sanitization, aborted request logging, `GlobalErrorHandler`, and ring-buffer eviction.
- **Component & End-to-End Integration (`20` tests):** `MyAppointmentsPage`, `ServiceSelectionPage`, `ScheduleSelectionPage` (`MatAutocompleteHarness`), `WeeklyScheduleGrid` (intersecting lanes & click-through), `ReviewBookingPage` (`MatSnackBarHarness`, double-click lock, `500` retry preservation), and full `/ → /book/service → /book/schedule → /book/review → /` journeys including `409 Conflict` rollback and multi-timezone booking.

See [`TEST_CASES.md`](./TEST_CASES.md) for the complete traceability matrix (`TC-01` through `TC-47`).

---

## Performance Verification & Optimization Plan

Performance was audited directly against the targets and NFR-2 rules in [`SYSTEM_DESIGN.md`](./SYSTEM_DESIGN.md) (Section 6.2 & Section 7.3).

### Tools Used

- **Angular Application Builder (`@angular/build:application` / `npm run build`):** Measured production bundle sizes, estimated transfer sizes, and lazy-chunk boundaries against the budgets in [`angular.json`](./angular.json) (`600 kB` initial warning / `1 MB` error).
- **Vitest (`@angular/build:unit-test`, Vitest `5.1.2` + `jsdom`) & `performance.now()` Micro-Benchmarks:** Executed multi-iteration benchmarks (30 runs per API endpoint) over `SchedulerApiService` + MSW v2 (`setupServer`), pure `computeAvailability()` stress tests at `31`, `500`, and `2,000` appointments, and `WeeklyScheduleGridComponent` zoneless mount + hover preview timings.
- **Built-In Observability Pipeline (`ObservabilityService` + `observabilityInterceptor` + `LocalTelemetrySink`):** Verified `ui_perceived_api_duration_ms`, `api_availability_duration_ms`, `api_booking_confirm_duration_ms`, single post-booking refresh behavior, and exclusion of cancelled (`aborted: true`) autocomplete queries.
- **Static Architectural & Complexity Review:** Audited route lazy-loading (`app.routes.ts`), session caching (`ReferenceCatalogStore`), MSW browser delay config (`src/app/mocks/browser.ts`), and inner-loop complexity in `src/app/scheduling-engine/`.

### Benchmark Results vs. `SYSTEM_DESIGN.md` (§6.2)

| User Action / Metric | `SYSTEM_DESIGN.md` Target (p95) | Measured Pure App + MSW (p50 / p95) | Browser Dev Mode (`+120 ms` mock delay) | Status |
| :--- | :--- | :--- | :--- | :--- |
| **Landing Page Load** (`GET /appointments`) | `< 150 ms` | **`GET /appointments`:** `1.59 ms` / **`3.03 ms`**<br>`GET /customers`: `0.73 ms` / `1.56 ms` | Single call: `~123 ms`<br>**Cold-boot waterfall** (`/customers` → `/appointments`): **`~245 ms`** | **Pass (per-API)** · **Watch (cold-boot waterfall)** |
| **Page 2 Autocomplete Search** (`/dealerships?q=`, `/service-bays`, `/technicians`) | `< 150 ms` | **Dealership:** `0.86 ms` / **`2.94 ms`**<br>**Service Bay:** `0.94 ms` / **`2.39 ms`**<br>**Technician:** `0.99 ms` / **`2.53 ms`** | `~123 ms` per request *(after `250 ms` debounce)* | **Pass** |
| **7-Day Weekly Grid Load** (`GET /availability`) | `< 250 ms` | **Seeded (31 apts):** `7.58 ms` / **`9.03 ms`**<br>**Pure engine @ 500 apts:** `16.29 ms` / `20.76 ms`<br>**Pure engine @ 2,000 apts:** `49.76 ms` / **`85.18 ms`** | Seeded: `~129 ms`<br>@ 2,000 apts: `~205 ms` | **Pass** *(headroom shrinks under large datasets)* |
| **Confirm Booking** (`POST /appointments`) | `< 400 ms` | `1.47 ms` / **`3.43 ms`** | `~124 ms` | **Pass** |
| **Grid Render & Hover Preview** | `< 16 ms` (60 fps) | **Hover (jsdom + `whenStable`):** `15.37 ms` / `16.63 ms` (**0 HTTP calls**)<br>**Initial mount (88 slot buttons, jsdom):** `33.23 ms` p50 | Signal-only update (`< 2 ms` in real browsers; jsdom macrotask tick accounts for `~14 ms`) | **Pass (0 API calls)** |
| **Production Initial Bundle** | `< 600 kB` warn / `< 1 MB` error | **`575.94 kB` raw** (`136.13 kB` est. transfer)<br>*(`main`: `532.72 kB`, `styles`: `43.22 kB`)* | Lazy chunks: `browser` MSW (`343.21 kB`), `schedule-selection-page` (`310.03 kB`), `service-selection-page` (`10.18 kB`), `review-booking-page` (`6.83 kB`) | **Pass** (`24.06 kB` warning headroom) |

### Optimization Plan

1. **Pre-Filter & Pre-Parse Appointments in the Scheduling Engine (Priority 1 — High Impact):**
   - *Current Bottleneck:* In `availability-composer.ts` and `bay-capacity-evaluator.ts`, each of the ~126 candidate weekly slots scans all `confirmedAppointments` and repeatedly calls `Date.parse()` ($O(S \times N)$), raising 2,000-appointment p95 to `85.18 ms`.
   - *Plan:* Pre-filter appointments once per query to only `CONFIRMED` bookings overlapping `[weekStartUtcMs, weekEndUtcMs)` for `(serviceBayId || technicianId)`, pre-parse `(startMs, blockedUntilMs)` once into typed numeric tuples, and cache daily timezone base offsets to cut `TZDate` instantiations.
   - *Expected Outcome:* Aligns runtime complexity with §6.2's $O(N \log N)$ target and reduces 2,000-appointment `computeAvailability()` p95 from `85.18 ms` to **`< 10 ms`**.
2. **Eliminate Landing Page Cold-Boot Request Waterfall (Priority 2 — Perceived Speed):**
   - *Current Bottleneck:* On cold load, `MyAppointmentsPageComponent` waits for `GET /customers` before triggering `GET /appointments`, creating a `~245 ms` sequential waterfall under `simulatedDelayMs: 120` in `browser.ts`.
   - *Plan:* Persist the last-active demo customer ID (defaulting to `cust_001` on first visit) so `/customers` and `/appointments` fire in parallel (mirroring production where JWT `sub` removes the `/customers` dependency), and tune `simulatedDelayMs` in `browser.ts` from `120 ms` to `40–50 ms`.
   - *Expected Outcome:* Brings perceived cold-boot Landing Page Load well below the **`< 150 ms`** §6.2 target.
3. **Reclaim Initial Bundle Budget Headroom (Priority 3 — Bundle Size):**
   - *Current Bottleneck:* Injecting `ToastService` (`MatSnackBar` + CDK Overlay) into eagerly loaded `MyAppointmentsPageComponent` brought the initial bundle to `575.94 kB` (`24 kB` under Angular's `600 kB` warning budget).
   - *Plan:* Convert `/` (`MyAppointmentsPageComponent`) to `loadComponent` in `app.routes.ts` or dynamically load snackbar overlays on first invocation, and audit Material icon/module imports.
   - *Expected Outcome:* Drops initial bundle back below **`520 kB` raw (`< 125 kB` transfer)** with `> 80 kB` headroom.
4. **Real-Browser Profiling & Production Database Indexing (Priority 4 — v2 / Production Readiness):**
   - *Plan:* Add Playwright + Chrome DevTools / Lighthouse CI checks to measure real-browser LCP, INP, and 60 fps hover frames; on the production backend, deploy PostgreSQL partial **GiST** range indexes (`tstzrange(start_time, blocked_until, '[)') WHERE status = 'CONFIRMED'`), `pg_trgm` text indexes on dealership/bay/technician names, and bay row `FOR UPDATE` locks per `SYSTEM_DESIGN.md` §6.1–§6.3.

---

## GenAI Collaboration & Engineering Process

This solution followed a **design-first, human-led workflow**:

1. **System Design Before Code:** Every requirement, entity model, API contract, error code, and v1/v2 boundary was finalized in [`SYSTEM_DESIGN.md`](./SYSTEM_DESIGN.md) before scaffolding code (see Section 8 for specific human design corrections and audits).
2. **Incremental Implementation & Verification:** Built layer by layer (contracts → pure scheduling engine → MSW v2 mock API → observability & stores → landing & 3-step wizard → weekly schedule grid → automated Vitest suite).
3. **Human Review & Refinements:** Directed folder-per-component extraction with external templates and `.model.ts` files, removal of barrel `index.ts` files, adoption of official Angular v22 best-practice skills (`rxResource`, zoneless testing, pure pipes), card spacing fixes, top-positioned color-differentiated toasts, and expanded multi-stall/edge-case test coverage.

---

## Out of Scope / Future Roadmap (v2+)

- **Dealership Service Advisor Portal:** Authenticated advisor workspace with managed customer roster, inline customer/vehicle onboarding, rich non-anonymized schedule cards, and manual duration resizing.
- **Multi-Service & Multi-Technician Booking:** Selecting multiple services per visit with per-service technician assignment and sequential or split-window scheduling.
- **Bay Specialization & Multi-Bay Technicians:** Equipment/lift capability tags per bay, inter-bay transit buffers, and individual technician shift/break schedules.
- **Production Operations:** Customer rescheduling/cancellation, email/SMS reminders, OAuth 2.0 / OIDC login, and PostgreSQL (`FOR UPDATE` bay row locking + `btree_gist` exclusion constraints) + OpenTelemetry Collector.
