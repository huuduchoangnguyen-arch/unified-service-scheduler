# Unified Service Scheduler (v1)

A real-time, resource-constrained automotive dealership service booking web application built with **Angular 22 (Standalone + Zoneless)**, **TypeScript (Strict)**, **Angular Material (M3)**, **Tailwind CSS v4**, **MSW v2**, **Vitest**, and **`date-fns` + `@date-fns/tz`**.

For full architecture decisions, entity models, REST API contracts, and v2 roadmap, see [`SYSTEM_DESIGN.md`](./SYSTEM_DESIGN.md).

---

## Key Features (v1 — Car User Flow)

* **My Appointments Landing Page (`/`):** Fast-booting entry view displaying upcoming `CONFIRMED` appointments chronologically as self-contained receipt cards (dealership-local dates & times, vehicle, service, dealership, service bay, and technician), a muted **Past Appointments** section, an explicit **Empty State**, and a **Create Appointment** CTA.
* **Page 1 — Vehicle & Compatible Service (`/book/service`):** Filters service types dynamically by vehicle powertrain (`ICE`, `HYBRID`, `EV`) and shows duration and required technician certifications.
* **Page 2 — Strict Sequential Autocompletes & 7-Day Weekly Grid (`/book/schedule`):**
  * Enforces strict `Dealership → ServiceBay → Technician → Weekly Grid` progression with synchronous downstream cascade resets and debounced, cancellable searches.
  * Dealership autocomplete searches **by dealership name only** and auto-prefills from `vehicle.purchasedAtDealershipId` when available (left blank when `null`).
  * Service Bays annotate `qualifiedTechnicianCount` and disable bays with `0` qualified technicians.
  * Custom Tailwind CSS **7-Day Weekly Schedule Grid** (`WeeklyScheduleGridComponent`) renders dealership-timezone hours, DST-safe week navigation, anonymized occupancy blocks (`"Your Booking"`, `"Bay Stall Occupied"`, `"Technician Unavailable"`), multi-stall bay capacity indicators, and zero-API-call `[startTime, endTime]` + turnaround buffer hover previews.
* **Page 3 — Review, Atomic Confirmation & Conflict Recovery (`/book/review`):**
  * Enforces idempotent `POST /api/v1/appointments` (`Idempotency-Key` + `X-Idempotency-Replayed: true`) and atomic sweep-line bay capacity + technician exclusivity validation.
  * On `201 Created`: shows a `MatSnackBar` success toast and navigates automatically to `/` (`replaceUrl: true`), highlighting and focusing the newly created card after a single correlated refresh.
  * On `409 Conflict`: preserves Page 1 and resource selections, returns to `/book/schedule` with a conflict banner, and automatically refreshes weekly availability sharing the same `X-Correlation-Id`.
* **Observability & Swappable Mock Backend:**
  * Structured PII-scrubbed JSON telemetry (`TelemetrySink`), route-only logging (no query strings), `CORRELATION_ID_CTX` tracing, and `finalize()` abort detection (`aborted: true` at `DEBUG`).
  * Powered by **MSW v2** (`public/mockServiceWorker.js`) + `localStorage` persistence so bookings survive page reloads and the frontend can point to a production REST API without UI or store rewrites.

---

## Prerequisites

* **Node.js** `20+` (verified on `v24.24.0`)
* **npm** `10+` (verified on `v11.21.3`)

## Getting Started

```bash
# Install dependencies
npm install

# Start the local dev server (http://localhost:4200)
npm start

# Run the production build
npm run build

# Run all automated unit, integration, and Material Harness tests (Vitest)
npx ng test --watch=false

# Run Vitest in watch mode
npm test
```

---

## Guided Demo Walkthrough

1. **Landing Page & Empty State (`/`):**
   * Loads **Alex Nguyen** (`cust_001`) by default with 2 upcoming appointments and 1 past appointment in the muted section below.
   * Use the **Demo User** switcher in the top header to switch to **Priya Patel** (`cust_002`) to verify the `0`-appointment Empty State.
2. **Vehicle–Service Compatibility & Pre-fill (`/book/service`):**
   * Click **Create Appointment**.
   * Select Alex's **2024 Hyundai IONIQ 5 (`EV`)** — notice *Synthetic Oil & Filter Change* is hidden while *High-Voltage Battery Check* is available.
   * Select **2023 Toyota RAV4 Hybrid** (`purchasedAtDealershipId: null`) to test starting Page 2 with a blank Dealership input and gated controls.
3. **Sequential Gating, Multi-Stall Bay Capacity & Anonymized Grid (`/book/schedule`):**
   * With the IONIQ 5 + High-Voltage Battery Check, **Keyloop West London** pre-fills automatically and unlocks **Service Bay**.
   * Open **Service Bay**: **Express Maintenance Bay - West** is flagged & disabled (`0 qualified`) while **EV Diagnostic Bay - North** (`2 qualified`, max `2 cars`) is selectable.
   * Select **EV Diagnostic Bay - North** → **Sarah Jenkins** to unlock the live 7-day grid showing `"Your Booking"`, `"Bay Stall Occupied"` (with `1/2` remaining bay capacity still bookable), and `"Technician Unavailable"`.
   * Hover any open start slot to preview `[startTime, endTime]` + `+15m buffer`, then click to lock it.
4. **Atomic Confirmation & Reload Persistence (`/book/review` → `/`):**
   * Click **Review & Confirm** → **Confirm Booking**.
   * Observe the success toast, automatic navigation back to **My Appointments**, and the highlighted `"Just Booked"` card. Reload the browser tab to verify `localStorage` persistence.

---

## Architecture & Directory Structure

```text
src/app/
├── contracts/               # Pure TS entities, REST DTOs, error codes, constants & Angular tokens
├── scheduling-engine/       # 100% pure/stateless sweep-line capacity, tech exclusivity, DST & validator
├── mocks/                   # Seed data, MockStore (localStorage / in-memory), MSW v2 browser & test servers
├── core/
│   ├── api/                 # SchedulerApiService (single HTTP boundary) & SchedulerApiError
│   ├── observability/       # PII scrubber, route sanitizer, LocalTelemetrySink, interceptor, ErrorHandler
│   ├── stores/              # ReferenceCatalogStore & signal-based BookingStore
│   ├── guards/              # Functional canActivate guards for /book/schedule and /book/review
│   └── helpers/             # Dealership-timezone formatting & conflict messaging helpers
└── features/
    ├── my-appointments/     # Landing page (/) & self-contained AppointmentCardComponent
    ├── booking-wizard/      # Page 1 (/book/service), Page 2 (/book/schedule), Page 3 (/book/review)
    └── weekly-schedule-grid/# Custom Tailwind CSS Grid 7-day schedule component
```

### Swapping MSW v2 for a Production Backend

1. Remove or gate `enableMockApi()` in [`src/main.ts`](./src/main.ts).
2. Provide your production API base URL via `API_BASE_URL` in [`src/app/app.config.ts`](./src/app/app.config.ts).
3. Add an OAuth2/OIDC auth interceptor (replacing the v1 `X-Demo-Customer-Id` header with a verified JWT) and swap `TELEMETRY_SINK` for an OpenTelemetry Collector exporter.
