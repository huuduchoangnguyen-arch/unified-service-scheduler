# System Design Document: Unified Service Scheduler (Scenario A)

**Author:** Duc Hoang Nguyen Huu

**Date:** 2026-12-20

**Chosen Implementation Layer:** Frontend (Web Application)

**Mocked/Stubbed Layer:** Backend (MSW v2 Mocked REST API + In-Memory / `localStorage` Store)

## 1. Overview, Scope, Requirements & Assumptions

*Establish the problem context, finalized requirements, target personas, and how ambiguity in the prompt was resolved.*

### 1.1 Context & Goals

* **Problem:** Manual dealership service booking creates scheduling conflicts, inaccurate duration estimates, and poor visibility into technician and bay capacity. This design outlines a **Unified Service Scheduler** (Scenario A — Ownership domain) that replaces manual scheduling with real-time, resource-constrained booking.

* **Chosen Implementation Layer (v1):** **Frontend web application** backed by a **swappable Mocked REST API** (`MSW v2` + persistent `localStorage` store) so the client can transition to a production backend without rewriting UI or domain logic.

* **In Scope (v1 Goals):**

  * **My Appointments (Landing Page `/`):** Default entry screen displaying the Car User's persisted bookings as self-contained cards (sorted chronologically, with a clean empty state) and a prominent **Create Appointment** button to launch the **3-Step Booking Wizard**.

  * **3-Step Booking Wizard (`/book/service` → `/book/schedule` → `/book/review`):** Car User self-service flow with vehicle-to-service compatibility filtering (`ICE`, `HYBRID`, `EV`).

  * Strict sequential resource selection on Page 2 using searchable autocomplete inputs: **Dealership → ServiceBay → Technician → 7-Day Weekly Availability Grid**.

  * Real-time availability validation across both `ServiceBay` (bay operating hours + peak concurrent vehicle capacity) and a qualified `Technician` (exclusivity + required certifications) over the full service duration plus turnaround buffer.

  * Atomic confirmation and persistent `Appointment` creation linking customer, vehicle, dealership, service type, service bay, and technician—followed by a **success toast** (`MatSnackBar`) and automatic navigation (`replaceUrl: true`) back to **My Appointments** with the newly created card highlighted.

* **Out of Scope (v1 Non-Goals):**

  * Dealership Service Advisor portal (managed customer roster, inline customer/vehicle onboarding, rich non-anonymized calendar cards, and manual start/end time duration overrides) → **v2**.

  * Multi-service booking (selecting multiple `ServiceType`s with per-service `Technician` assignment and separate or merged same-day scheduling) → **v2**.

  * Bay Specialization (equipment/lift capability tags per bay) → **v2**.

  * Multi-bay technician assignment, inter-bay transit time, and individual technician shift/break schedules → **v2**.

  * Payments, SMS/email notifications, full IAM/SSO authentication, appointment rescheduling/cancellation, and multi-day repairs.

### 1.2 Functional Requirements (FR)

* **FR-1: Reference Data & Vehicle–Service Compatibility**

  * Manage pre-seeded customers, vehicles, vehicle types (`ICE`, `HYBRID`, `EV`), dealerships, qualification types, service types, service bays, and technicians.

  * Store an optional `purchasedAtDealershipId` on each `Vehicle` indicating where it was originally purchased.

  * Enforce a many-to-many compatibility relationship between `VehicleType` and `ServiceType` (e.g., *Oil Change* for `ICE`/`HYBRID`; *High-Voltage Battery Check* for `EV`/`HYBRID`; *Tire Rotation* for all).

  * Associate each `ServiceType` with a fixed `durationMinutes` and a set of `requiredQualifications` (`QUALIFICATION_TYPE` IDs).

  * Identify each `ServiceBay` by a unique human-readable `name` per dealership (e.g., `"Express Maintenance Bay - West"`), a `maxConcurrentVehicles` capacity ($\ge 1$), and its own per-day `operatingHours` (evaluated in the parent dealership's `timezone`).

  * Assign each `Technician` to one `Dealership` and one `ServiceBay` in v1 (`1 ServiceBay : N Technicians`) with a list of held `qualifications` (`QUALIFICATION_TYPE` IDs).

* **FR-2: Landing Page & 3-Step Booking Wizard with Strict Sequential Gating**

  * **Landing Page — My Appointments (`/`):**

    * First page the Car User reaches on app load.

    * Displays upcoming `CONFIRMED` appointments sorted chronologically (`startTime` ascending) as a **list of cards**, with any past appointments grouped in a separate muted section below.

    * When a user has `0` appointments, renders an explicit **Empty State** with a prominent **Create Appointment** CTA.

    * Highlights the newly created appointment card when arriving from a successful booking (via router state `highlightAppointmentId`).

    * Clicking **Create Appointment** resets any abandoned draft cleanly and navigates to **Page 1 (`/book/service`)**.

  * **Page 1 — Vehicle & Compatible Service Selection (`/book/service`):**

    * User selects one of their registered vehicles (resolving `vehicleTypeId` and optional `purchasedAtDealershipId`).

    * Dynamically filters **Service Type** options to those compatible with the selected `vehicleTypeId`, displaying service duration and required qualifications.

    * Blocks navigation to Page 2 until both a valid Vehicle and a compatible Service Type are selected.

  * **Page 2 — Strict Sequential Autocomplete Selection (`Dealership → ServiceBay → Technician`) & 7-Day Weekly Grid (`/book/schedule`):**

    * Guarded by a route guard (`canActivate`): if Vehicle or Service Type is missing (e.g., browser refresh), redirects cleanly to `/book/service`.

    * **Step 2.1 — Dealership Autocomplete (Required, Always Enabled):** Searchable autocomplete input querying dealerships **by dealership name only** (case-insensitive substring match on `dealership.name`). Automatically pre-populated with the vehicle's `purchasedAtDealershipId` if present (left blank if `null`), while remaining editable so the user can search and switch dealerships.

    * **Step 2.2 — ServiceBay Autocomplete (Required, Gated by Dealership):** Disabled until a valid **Dealership** is selected. Searchable by human-readable bay `name`, scoped to the chosen dealership, and annotated with `qualifiedTechnicianCount` so users can immediately see which bays have qualified staff for the selected service. Bays with `qualifiedTechnicianCount === 0` are flagged and disabled.

    * **Step 2.3 — Technician Autocomplete (Required, Gated by ServiceBay):** Disabled until a valid **ServiceBay** is selected. Searchable by technician name, scoped strictly to the selected `serviceBayId`, and filtered to technicians holding *all* `serviceType.requiredQualifications`.

    * **Step 2.4 — 7-Day Weekly Grid Calendar (Gated by All Three Selections):** Remains in a guided placeholder state indicating the next required input until **Dealership**, **ServiceBay**, and **Technician** are all selected. Once all three are valid, renders a **7-day weekly time-grid** (Mon–Sun with Previous Week / Next Week / Today controls) spanning the bay's weekly `earliestOpen` to `latestClose` in `dealership.slotGranularityMinutes` row increments (in dealership local time).

      * Overlays **anonymized busy/occupancy blocks** for all `CONFIRMED` appointments of the selected `ServiceBay` and `Technician` in that week (distinguishing technician hard blocks, partial bay stall occupancy, full bay capacity, and the user's own bookings).

      * Shades past days, past hours on the current day, and closed bay hours as non-interactive.

      * Hovering or clicking any bookable start cell automatically highlights and locks the derived **`[startTime, endTime]`** block (`startTime + serviceType.durationMinutes`) plus a visual indicator for the reserved `turnaroundBufferMinutes`, preventing selection where the derived window collides with closed hours, technician events, or full bay capacity.

    * **Strict Cascade Reset Rules:**

      * Changing **Vehicle** resets **Service Type**, refreshes the default **Dealership** from `purchasedAtDealershipId`, and clears **ServiceBay**, **Technician**, and any selected slot.

      * Changing or clearing **Dealership** immediately clears and disables **ServiceBay** and **Technician**, clears the selected slot, and returns the weekly grid to its gated state.

      * Changing or clearing **ServiceBay** immediately clears and disables **Technician**, clears the selected slot, and returns the weekly grid to its gated state.

      * Changing or clearing **Technician** clears the selected slot and refreshes (or re-gates) the weekly grid.

    * **Time Slot Granularity & Turnaround Buffers:** Enforce dealership `slotGranularityMinutes` (default `30` minutes) within the selected `ServiceBay`'s `operatingHours` and automatically reserve `turnaroundBufferMinutes` (default `15` minutes) after `endTime` (`blockedUntil = endTime + buffer`) for bay turnover and technician prep.

  * **Page 3 — Review, Atomic Verification & Confirmation (`/book/review`):**

    * Guarded by a route guard (`canActivate`): if Dealership, ServiceBay, Technician, or Selected Slot is missing, redirects cleanly to `/book/schedule`.

    * Displays the complete booking summary (Vehicle, Service Type, Duration, Dealership, ServiceBay, Technician, Date & Time) for final review.

    * On **Confirm**, atomically re-validates all constraints and capacity before persisting.

    * **On Success (`201 Created`, including idempotent replays):** Triggers a **success toast** (`MatSnackBar`, ~5s duration with `"Dismiss"` action, e.g., *"Booking confirmed for Tue, Dec 22 at 09:00"*), clears the booking draft, regenerates `Idempotency-Key`, and automatically navigates to **`/` (My Appointments)** with `replaceUrl: true` (preventing a browser Back-button trap into an empty Page 3) and router state `{ highlightAppointmentId, correlationId }`.

    * **On Conflict (`409 Conflict`):** Preserves Page 1 selections, clears the stale slot, regenerates `Idempotency-Key`, returns to Page 2 (`/book/schedule`) with a clear conflict alert, and re-fetches weekly calendar availability.

* **FR-3: Real-Time Availability Computation**

  * Compute bookable dates, time slots, and anonymized weekly occupancy events over a bounded 7-day week range by evaluating all three constraints across `[startTime, blockedUntil)`:

    * **ServiceBay Operating Window:** Slot is in the future, starts on `dealership.slotGranularityMinutes` boundaries, and completes (including buffer) within the selected `ServiceBay`'s `operatingHours` (evaluated in `dealership.timezone`).

    * **ServiceBay Capacity:** Overlapping `CONFIRMED` appointments in the same bay are permitted **if and only if** peak concurrent vehicles across `[startTime, blockedUntil)` remains strictly `< serviceBay.maxConcurrentVehicles` (evaluated via sweep-line).

    * **Technician Exclusivity & Qualification:** Selected technician belongs to the selected bay, holds all `requiredQualifications`, and has `0` overlapping bookings across `[startTime, blockedUntil)`.

  * Clearly mark unavailable dates/slots and surface concise reasons (e.g., past date, bay closed, bay capacity full, or technician unavailable).

* **FR-4: Persistent Appointment Creation**

  * Persist a confirmed `Appointment` record linking `customerId`, `vehicleId`, `dealershipId`, `serviceTypeId`, `serviceBayId`, `technicianId`, `startTime`, `endTime`, `blockedUntil`, and `status: "CONFIRMED"`.

  * Immediately reflect the newly occupied bay capacity and technician window in subsequent availability queries.

* **FR-5: Success Toast & My Appointments Card List**

  * Upon `201 Created`, display a non-blocking **success toast** (`MatSnackBar`, ~5s with `"Dismiss"`) and redirect (`replaceUrl: true`) to **My Appointments (`/`)**, which executes a single fresh `GET /api/v1/appointments?customerId={id}` and highlights the new card.

  * Each card on **My Appointments** serves as the permanent booking receipt and displays all necessary self-contained information:

    * Booking Reference (`id`) and Status badge (`CONFIRMED`)

    * Local Date and local time window (`localDate`, `localStartTime` – `localEndTime` in `dealership.timezone`)

    * Vehicle (Make, Model, Year, License Plate, Vehicle Type badge)

    * Service Type name and duration (`durationMinutes`)

    * Dealership name, address & timezone

    * Assigned ServiceBay name and assigned Technician full name

### 1.3 Non-Functional Requirements (NFR)

* **NFR-1: Reliability & Concurrency Safety**

  * Prevent over-capacity bay bookings and technician double-bookings under concurrent requests via atomic validation and locking (`409 Conflict` on failure).

  * Enforce idempotent `POST /api/v1/appointments` via `Idempotency-Key` so retries or double-clicks never create duplicate bookings.

  * Persist confirmed appointments reliably across page reloads in the mocked store.

* **NFR-2: Performance & Responsive Filtering**

  * Fetch calendar availability in bounded 7-day week windows rather than unbounded history.

  * Keep all three Page 2 autocompletes (**Dealership**, **ServiceBay**, **Technician**) responsive using debounced queries, in-flight request cancellation (`AbortController`), and non-blocking loading indicators.

* **NFR-3: Scalability**

  * Partition operational data cleanly by `dealershipId` and maintain a strict REST API boundary so the frontend scales seamlessly to a multi-dealership distributed backend.

* **NFR-4: Observability**

  * Emit structured JSON logs scrubbed of customer PII, track separate Frontend UX and Backend Server metrics, and propagate `X-Correlation-Id` across requests.

* **NFR-5: Maintainability & Testability**

  * Separate scheduling rules (sweep-line bay capacity, overlap detection, vehicle–service compatibility, qualification subset checks, and Page 2 cascade state transitions) from UI components so core logic is covered by automated unit and integration tests.

  * Document build, run, and test instructions clearly in `README.md`.

* **NFR-6: Usability, Accessibility & State Consistency**

  * Render all slots and appointment cards consistently in the selected dealership's IANA timezone, enforce deterministic UI gating (`Dealership → ServiceBay → Technician → Weekly Grid`), and protect wizard steps with route guards so invalid or stale resource combinations can never be submitted.

### 1.4 Target Personas & Release Scope

| Persona | Target Release | Primary Capabilities |
| :--- | :--- | :--- |
| **Car User** | **v1 (Implemented)** | Lands on **My Appointments (`/`)** to view persisted booking cards and clicks **Create Appointment** to launch the **3-Step Booking Wizard**: selects vehicle & compatible service, searches/confirms dealership by name (pre-filled from purchasing dealership when available), selects bay and qualified technician in sequence, picks an open start slot on the 7-day weekly grid (with anonymized occupancy blocks and auto-derived end time), confirms booking, sees a **success toast**, and is automatically returned to **My Appointments** with the new card highlighted. |
| **Dealership Service Advisor** | **v2 (Planned)** | Operates within an assigned dealership view with access to a managed customer roster, quick customer/vehicle search, inline onboarding of new customers/vehicles on Page 1, rich non-anonymized calendar event cards, and manual start/end time duration overrides. |

### 1.5 Key Assumptions & Business Rules

| Area | Ambiguity / Question | Assumption Made (v1) | Rationale |
| :--- | :--- | :--- | :--- |
| **Target View & Auth** | Customer self-service vs. advisor portal; how is the user identified? | v1 implements the **Car User** view using a pre-seeded demo customer (seeded with 1–2 upcoming appointments) plus a second demo customer with `0` appointments to test empty states and edge cases (such as `purchasedAtDealershipId: null`). Auth/SSO is out of scope. | Keeps focus on core scheduling logic while making both the card list and empty state immediately testable on load. |
| **Single Service per Booking** | Can a user book multiple services in one appointment? | v1 supports **1 `ServiceType` per appointment**. Multi-service selection (with per-service technician assignment and separate or merged same-day scheduling) is deferred to **v2**. | Keeps v1 scheduling focused and avoids multi-technician job-shop complexity before core booking is proven. |
| **Purchasing Dealership Default** | Should dealership always start empty or default to a location? | Page 2's **Dealership autocomplete** pre-fills from `vehicle.purchasedAtDealershipId` when present and remains blank if `null`; user can always search by dealership name and change it. | Reduces friction for returning customers while cleanly handling vehicles bought elsewhere. |
| **Strict Page 2 Progression** | Can users pick Technician or Bay in any order? | Strictly enforced sequence: **Dealership → ServiceBay → Technician → Weekly Grid**. Downstream inputs stay disabled until their parent input is valid, and upstream edits cascade-reset downstream fields. | Matches the `Dealership → ServiceBay → Technician` data hierarchy and prevents invalid cross-dealership or cross-bay combinations. |
| **ServiceBay Naming, Hours & Capacity** | Numeric bay IDs vs. names; bay hours vs. dealership hours; can a bay serve >1 car at once? | Bays use descriptive unique names per dealership, own per-day `operatingHours` (evaluated in `dealership.timezone`), and carry `maxConcurrentVehicles` ($\ge 1$), representing single-lift bays (`1`) or multi-stall bay zones (`2+`). | Improves autocomplete usability, allows bays to run independent hours (e.g., Saturday Express Bay), and makes `1 Bay : N Technicians` genuinely independent from technician exclusivity. |
| **Calendar Event Privacy** | Should Car Users see other customers' appointment details on the weekly grid? | In v1 (Car User view), existing bay/technician appointments render as **anonymized busy/occupancy blocks** (*"Technician Unavailable"*, *"Bay Stall Occupied"*), except the user's own bookings (`isOwnBooking: true`, labeled *"Your Booking"*). | Prevents PII/GDPR leakage across customers while visually proving dual-resource scheduling; full event metadata is reserved for v2 Advisors. |
| **Derived End Time** | Should Car Users manually pick both start and end time? | In v1, the user selects a **Start Time** on the weekly grid and `endTime` is **automatically derived and previewed** as `startTime + serviceType.durationMinutes`. | Prevents invalid durations that contradict `ServiceType.durationMinutes`; manual start/end resizing is deferred to v2 for Advisor custom repairs. |
| **Technician–Bay Relationship** | Can one technician work across multiple bays or custom shifts? | `1 ServiceBay : N Technicians` in v1 (each technician works at a single bay and inherits their assigned `ServiceBay.operatingHours`). Multi-bay assignment, inter-bay transit time, and per-technician shifts are deferred to v2. | Eliminates cross-bay travel math in v1 while still supporting multi-option Technician filtering and dual-resource verification. |
| **Slot Granularity & Buffers** | What start times are allowed and how is bay turnover handled? | Dealership-configured `slotGranularityMinutes` (default `30` min) and `turnaroundBufferMinutes` (default `15` min) appended to service `durationMinutes` to form `blockedUntil`. | Prevents zero-gap scheduling collisions and aligns with real workshop operations. |
| **Bay Specialization** | Do bays restrict which services they can run? | Deferred to v2. In v1, any active bay at the dealership can be selected, annotated with `qualifiedTechnicianCount` so users avoid bays with `0` qualified technicians. | Keeps v1 focused on technician qualifications while avoiding dead-end UX. |
| **Concurrency & Retries** | What happens on simultaneous bookings or double-clicks? | Atomic availability re-check on `POST /appointments` returns `409 Conflict` on contention; `Idempotency-Key` returns the original `201 Created` booking (`X-Idempotency-Replayed: true`) on retries. | Guarantees zero double-bookings and safe client retries. |

## 2. System Architecture

### 2.1 Architecture Diagram

*The frontend application communicates through a clean HTTP boundary to a mocked backend layer (`MSW v2`), keeping the Scheduling Engine pure/stateless and allowing a drop-in swap to a production REST API.*

```mermaid
flowchart TB
    %% Styling
    classDef user fill:#eef6ff,stroke:#2563eb,stroke-width:1.5px,color:#1e3a8a
    classDef future fill:#f8fafc,stroke:#94a3b8,stroke-width:1.5px,stroke-dasharray: 5 5,color:#475569
    classDef fe fill:#ecfdf5,stroke:#059669,stroke-width:1.5px,color:#064e3b
    classDef mock fill:#fffbeb,stroke:#d97706,stroke-width:1.5px,color:#78350f
    classDef obs fill:#f5f3ff,stroke:#7c3aed,stroke-width:1.5px,color:#4c1d95

    %% Actors
    car_user(["Car User<br/>(v1 Primary Persona)"]):::user
    advisor(["Dealership Service Advisor<br/>(v2 Planned: Managed Customers & Onboarding)"]):::future

    %% Frontend Application (Implemented Service Layer)
    subgraph fe_app ["Frontend Web Application (Angular + TypeScript)"]
        direction TB

        subgraph ui_layer ["Presentation Layer (Landing Page + 3-Step Booking Wizard)"]
            direction LR
            my_apts["My Appointments (/)<br/>(Card List + Empty State +<br/>Create Appointment CTA)"]:::fe
            p1["Page 1 (/book/service)<br/>Vehicle & Compatible Service"]:::fe
            p2["Page 2 (/book/schedule)<br/>Dealership → Bay → Tech<br/>+ 7-Day Weekly Grid"]:::fe
            p3["Page 3 (/book/review)<br/>Review & Confirm Booking"]:::fe
            my_apts -->|"Create"| p1 --> p2 --> p3
            p3 -.->|"201 Success Toast +<br/>replaceUrl Navigate"| my_apts
        end

        subgraph app_layer ["Application & Helper Layer"]
            direction LR
            state["Booking State Store<br/>(Signals: Pre-fill Dealership,<br/>Cascade Resets & Flow State)"]:::fe
            domain["Client Domain Helpers & Guards<br/>(Route canActivate Guards,<br/>Timezone Formatting & Labels)"]:::fe
        end

        subgraph infra_layer ["Client Infrastructure"]
            direction LR
            api_client["Typed REST API Client<br/>(HttpClient, AbortController,<br/>Idempotency-Key, X-Correlation-Id)"]:::fe
            obs_sdk["Frontend Observability<br/>(UX Funnel, Timings,<br/>PII Scrubber, ErrorHandler)"]:::obs
        end

        ui_layer <--> state
        state <--> domain
        state --> api_client
        ui_layer -.-> obs_sdk
        api_client -.-> obs_sdk
    end

    %% Mocked Backend Layer (Drop-in replacement for Production API)
    subgraph mock_be ["Mocked Backend Layer (v1 MSW v2 — Swappable for Production REST API)"]
        direction TB
        mock_api["Mock REST API Handler<br/>(MSW v2)<br/>Reference, Availability, Booking & Server Logs"]:::mock

        subgraph engine ["Availability & Concurrency Engine (Pure / Stateless)"]
            direction LR
            bay_cap["Bay Capacity Evaluator<br/>(Sweep-Line Peak Overlap<br/>< maxConcurrentVehicles)"]:::mock
            tech_excl["Technician Exclusivity &<br/>Qualification Checker<br/>(0 Overlaps + Required Quals)"]:::mock
            slot_gen["Slot, Event & Buffer Composer<br/>(Bay Operating Hours, Granularity,<br/>Duration + Turnaround Buffer)"]:::mock
            bay_cap --> slot_gen
            tech_excl --> slot_gen
        end

        mock_db[("Persistent Mock Store<br/>In-Memory + localStorage<br/>(Seeded Catalogs & Confirmed Appointments)")]:::mock

        mock_api <--> engine
        mock_api <--> mock_db
    end

    %% Observability / Production Target
    telemetry["Observability Sink<br/>(v1: Console + Dev Ring Buffer<br/>Prod: OpenTelemetry Collector)"]:::future

    %% Connections
    car_user --> ui_layer
    advisor -.->|"v2 Portal"| ui_layer
    api_client <-->|"HTTP / JSON +<br/>X-Correlation-Id"| mock_api
    obs_sdk -.->|"Frontend UX Telemetry"| telemetry
    mock_api -.->|"Backend Authoritative Telemetry"| telemetry
```

### 2.2 Component Roles

* **Presentation Layer (Landing Page `/` + 3-Step Booking Wizard):** Opens on **My Appointments (`/`)** (chronological card list + empty state + **Create Appointment** CTA) and drives the 3-step wizard across `/book/service` (Page 1: Vehicle & compatible Service Type), `/book/schedule` (Page 2: strict sequential **Dealership → ServiceBay → Technician** autocompletes with gated **7-day weekly availability grid**), and `/book/review` (Page 3: Booking Review & Confirm, which triggers a **success toast** and navigates back to `/` with `replaceUrl: true`). Contains no scheduling math or storage logic.

* **Booking State Store:** Signal-based Angular service owning in-flight form state and enforcing strict sequential gating and cascade reset rules (updating default Dealership on Vehicle change; clearing/disabling ServiceBay, Technician, and slot on Dealership change; clearing/disabling Technician and slot on ServiceBay change).

* **Client Domain Helpers & Route Guards:** Functional `canActivate` route guards (redirecting `/book/schedule` → `/book/service` and `/book/review` → `/book/schedule` if prerequisite Signal state is missing after a browser refresh) plus thin pure helpers for dealership-timezone formatting and label lookups.

* **Typed REST API Client:** Single HTTP boundary (`SchedulerApiService`) communicating with `/api/v1/*`. Attaches `X-Correlation-Id` and `Idempotency-Key` headers, cancels stale in-flight autocomplete and availability queries via `AbortController`/`switchMap`, and maps `400`/`409` responses into typed UI recovery states.

* **Frontend Observability Module:** Emits PII-scrubbed structured JSON logs, tracks client UX metrics (funnel completion, cascade resets, perceived latency, unhandled errors), and propagates `X-Correlation-Id`—writing to a local console/buffer in v1 and swappable for OpenTelemetry in production.

* **Mock REST API Handler (`MSW v2`):** Intercepts `/api/v1/*` requests at the network layer so the Frontend remains backend-agnostic. Acts as the **sole reader/writer** of the Persistent Mock Store, enforces input validation, handles idempotent `POST /appointments` retries, and emits server-side telemetry (SLOs, `409` conflict sources, idempotent replays).

* **Availability & Concurrency Engine (Pure / Stateless):** Core scheduling module receiving plain entity arrays from the Mock REST API with zero storage dependencies, split into three responsibilities:

  * **Bay Capacity Evaluator:** Uses a sweep-line check across `[startTime, blockedUntil)` on `CONFIRMED` appointments to permit overlapping bookings in the same `ServiceBay` **if and only if** peak concurrent vehicles stay strictly below `serviceBay.maxConcurrentVehicles`.

  * **Technician Exclusivity & Qualification Checker:** Verifies the technician belongs to the bay, holds all `serviceType.requiredQualifications`, and has **zero** overlapping bookings across `[startTime, blockedUntil)`.

  * **Slot, Event & Buffer Composer:** Intersects the selected `ServiceBay`'s `operatingHours` (evaluated in `dealership.timezone`), `dealership.slotGranularityMinutes`, `serviceType.durationMinutes`, and `dealership.turnaroundBufferMinutes` with both evaluators to generate bookable calendar slots and anonymized occupancy blocks—and re-runs both checks atomically before persisting a booking.

* **Persistent Mock Store:** In-memory store backed by a `localStorage` adapter in the browser (persisting newly created `Appointment` records across page reloads) and an isolated in-memory adapter in Vitest/Node (`store.reset()` between tests).

## 3. Data Model & Mocked REST API Contract

### 3.1 Core Entities & Relationships

#### Entity-Relationship Diagram

```mermaid
erDiagram
    CUSTOMER ||--o{ VEHICLE : owns
    CUSTOMER ||--o{ APPOINTMENT : books
    DEALERSHIP ||--o{ VEHICLE : "originally sold (optional)"
    DEALERSHIP ||--o{ SERVICE_BAY : contains
    DEALERSHIP ||--o{ TECHNICIAN : employs
    SERVICE_BAY ||--o{ TECHNICIAN : "assigned to (1:N in v1)"
    DEALERSHIP ||--o{ APPOINTMENT : hosts
    VEHICLE_TYPE ||--o{ VEHICLE : classifies
    VEHICLE_TYPE }o--o{ SERVICE_TYPE : "compatible with"
    SERVICE_TYPE }o--o{ QUALIFICATION_TYPE : "requires"
    TECHNICIAN }o--o{ QUALIFICATION_TYPE : "holds"
    SERVICE_TYPE ||--o{ APPOINTMENT : defines
    VEHICLE ||--o{ APPOINTMENT : "serviced in"
    SERVICE_BAY ||--o{ APPOINTMENT : "assigned to"
    TECHNICIAN ||--o{ APPOINTMENT : "assigned to"

    CUSTOMER {
        string id PK
        string fullName
        string email
        string phone
    }

    VEHICLE_TYPE {
        string id PK
        string code UK "ICE | HYBRID | EV"
        string name "e.g. Electric Vehicle"
    }

    VEHICLE {
        string id PK
        string customerId FK
        string vehicleTypeId FK
        string purchasedAtDealershipId FK "nullable"
        string vin
        string make
        string model
        int year
        string licensePlate
    }

    DEALERSHIP {
        string id PK
        string name
        string address
        string timezone "IANA e.g. Europe/London"
        int slotGranularityMinutes "Default: 30"
        int turnaroundBufferMinutes "Default: 15"
    }

    QUALIFICATION_TYPE {
        string id PK
        string code UK "e.g. EV_HIGH_VOLTAGE, GENERAL_MAINT"
        string name "Human-readable label"
        string description
    }

    SERVICE_TYPE {
        string id PK
        string name
        string description
        int durationMinutes
        string[] compatibleVehicleTypes FK "Array of VEHICLE_TYPE ids"
        string[] requiredQualifications FK "Array of QUALIFICATION_TYPE ids"
    }

    SERVICE_BAY {
        string id PK
        string dealershipId FK
        string name "Unique per dealership, human-readable"
        int maxConcurrentVehicles ">= 1, concurrent stall capacity"
        json operatingHours "Per-day open/close or null if closed"
        boolean isActive
    }

    TECHNICIAN {
        string id PK
        string dealershipId FK
        string serviceBayId FK "Single bay in v1 (1:N from SERVICE_BAY)"
        string fullName
        string[] qualifications FK "Array of QUALIFICATION_TYPE ids"
        boolean isActive
    }

    APPOINTMENT {
        string id PK
        string customerId FK
        string vehicleId FK
        string dealershipId FK
        string serviceTypeId FK
        string serviceBayId FK
        string technicianId FK
        datetime startTime "ISO-8601 UTC"
        datetime endTime "Service end (startTime + durationMinutes)"
        datetime blockedUntil "endTime + turnaroundBufferMinutes"
        string status "CONFIRMED (v1) | CANCELLED (reserved for v2)"
        datetime createdAt
    }
```

#### Entity Rules, Constraints & Schema Conventions

| Entity | Key Constraints & Design Decisions |
| :--- | :--- |
| **`CUSTOMER`** | Pre-seeded in v1 (authentication is out of scope). Default demo customer is seeded with 1–2 upcoming appointments; a second demo customer has `0` appointments to verify the empty state and edge cases (such as `purchasedAtDealershipId: null`). |
| **`VEHICLE_TYPE`** | Master lookup (`id`, `code`, `name`) standardized by ID (`vt_ice`, `vt_hybrid`, `vt_ev`) across both `VEHICLE.vehicleTypeId` and `SERVICE_TYPE.compatibleVehicleTypes`. |
| **`VEHICLE`** | `purchasedAtDealershipId` is nullable: Page 2 pre-populates the Dealership autocomplete when present and leaves it blank when `null`. |
| **`DEALERSHIP`** | Owns shared location-wide scheduling settings: `timezone` (IANA, e.g., `Europe/London`), `slotGranularityMinutes` (default `30`), and `turnaroundBufferMinutes` (default `15`). `operatingHours` is delegated to `SERVICE_BAY` so individual bays can maintain independent schedules. |
| **`QUALIFICATION_TYPE`** | Master catalog of technician certifications (`id`, `code`, `name`, `description`) eliminating free-text matching bugs. |
| **`SERVICE_TYPE`** | Stores `compatibleVehicleTypes` (`VEHICLE_TYPE.id[]`), `requiredQualifications` (`QUALIFICATION_TYPE.id[]`), and `durationMinutes`. *(In a production relational DB, both arrays map to explicit join tables.)* |
| **`SERVICE_BAY`** | Identified by a human-readable `name` unique per dealership (`UNIQUE(dealershipId, name)`), `maxConcurrentVehicles` ($\ge 1$), and per-day `operatingHours` (evaluated in the parent dealership's `timezone`; closed days map to `null`). *(v2 extension: Bay Specialization capability tags.)* |
| **`TECHNICIAN`** | Linked to both `dealershipId` and a single `serviceBayId` (`1 ServiceBay : N Technicians`), with the integrity constraint that the referenced `ServiceBay` must belong to the same `dealershipId`. In v1, a technician's available working window inherits their assigned `ServiceBay.operatingHours`. Eligibility rule: `serviceType.requiredQualifications.every(id => technician.qualifications.includes(id))`. |
| **`APPOINTMENT`** | Persists customer, vehicle, dealership, service type, technician, and service bay alongside `startTime`, `endTime`, and `blockedUntil`. In v1, newly created records always use `status: "CONFIRMED"` (`"CANCELLED"` is reserved for v2, and availability checks strictly evaluate `status === "CONFIRMED"` records). |

#### Bay Operating Window & Capacity Algorithm (Sweep-Line Peak Concurrency)

For a candidate slot `[candStart, candBlockedUntil)` on local date $D$ (resolved via `dealership.timezone`):

1. **Future & Bay Operating Window:** `candStart` must be in the future, `serviceBay.operatingHours[dayOfWeek(D)]` must be non-null, `candStart` must align with `dealership.slotGranularityMinutes`, and both `candStart >= open` and `candBlockedUntil <= close` must hold.

2. **Bay Capacity (Sweep-Line):** Collect all `CONFIRMED` appointments for `serviceBayId` whose `[startTime, blockedUntil)` intersects `[candStart, candBlockedUntil)`. Create boundary events (`+1` at `max(apt.startTime, candStart)`, `-1` at `min(apt.blockedUntil, candBlockedUntil)`), sort chronologically processing `-1` before `+1` at identical timestamps, and track the running sum. The bay can accept the booking **if and only if** the peak running sum is strictly `< serviceBay.maxConcurrentVehicles`.

3. **Technician Exclusivity:** Selected `technicianId` must have `0` overlapping `CONFIRMED` appointments across `[candStart, candBlockedUntil)`.

### 3.2 Mocked REST API Contract

**Conventions:**

* **Base Path:** `/api/v1` (JSON request/response bodies).

* **Tracing Header:** Every request includes `X-Correlation-Id` (UUID generated per client action), echoed in responses and error payloads (`error.correlationId`).

* **Timestamps:** All appointment timestamps use ISO-8601 UTC (`...Z`); dealership-local strings (`localDate`, `localStartTime`, `localEndTime`) are included in both availability and appointment card responses for unambiguous rendering in `dealership.timezone`.

#### Endpoint Summary

| Flow Stage | Method & Path | Purpose | Key Query / Header Params |
| :--- | :--- | :--- | :--- |
| **Bootstrap** | `GET /api/v1/customers` | Fetch seeded Car Users (default demo session + optional customer switcher). | — |
| **Landing (`/`)** | `GET /api/v1/appointments` | Retrieve persisted appointments with joined display fields and pre-formatted dealership-local times for the **My Appointments** card list. | Query: `customerId`, `status` *(optional)* |
| **Page 1 Entry / Prefetch** | `GET /api/v1/vehicle-types` | Fetch `VEHICLE_TYPE` lookup catalog (`id → code, name`) for UI labels/badges. | — |
| **Page 1 Entry / Prefetch** | `GET /api/v1/qualification-types` | Fetch `QUALIFICATION_TYPE` lookup catalog (`id → code, name`) for UI badges/tooltips. | — |
| **Page 1** | `GET /api/v1/customers/{customerId}/vehicles` | Load the Car User's registered vehicles (with `vehicleTypeId` and nullable `purchasedAtDealershipId`). | Path: `customerId` |
| **Page 1** | `GET /api/v1/service-types` | Load services compatible with the selected vehicle's type. | Query: `vehicleTypeId` *(required)* |
| **Page 2** | `GET /api/v1/dealerships` | Power the required **Dealership** autocomplete to resolve the pre-filled dealership or search **by dealership name only**. | Query: `q` *(optional name search)* |
| **Page 2** | `GET /api/v1/dealerships/{dealershipId}/service-bays` | Power the required **ServiceBay** autocomplete (human-readable names, `maxConcurrentVehicles`, `operatingHours`, and qualification counts). | Query: `serviceTypeId` *(optional)*, `q` *(optional search)* |
| **Page 2** | `GET /api/v1/service-bays/{serviceBayId}/technicians` | Power the required **Technician** autocomplete, filtered strictly by `serviceBayId` and required qualifications. | Query: `serviceTypeId` *(required)*, `q` *(optional search)* |
| **Page 2** | `GET /api/v1/availability` | Compute bookable slots and anonymized weekly occupancy events across a 7-day range (`Bay Operating Hours` $\cap$ `Bay Capacity` $\cap$ `Technician Exclusivity`). | Query: `dealershipId`, `serviceTypeId`, `serviceBayId`, `technicianId`, `from` (`YYYY-MM-DD`), `to` (`YYYY-MM-DD`); Header: `X-Demo-Customer-Id` *(optional in v1 for `isOwnBooking`; replaced by JWT `sub` in prod)* |
| **Page 3** | `POST /api/v1/appointments` | Atomically re-validate constraints & availability and persist a confirmed appointment. | Header: `Idempotency-Key` *(required UUID)*; Response Header: `X-Idempotency-Replayed: true` *(when replayed)* |

#### Key Request & Response Payloads

##### 1. Dealership Service Bays (`GET /api/v1/dealerships/dlr_london_west/service-bays?serviceTypeId=svc_hv_battery_check`)

```json
[
  {
    "id": "bay_ev_north",
    "dealershipId": "dlr_london_west",
    "name": "EV Diagnostic Bay - North",
    "maxConcurrentVehicles": 2,
    "operatingHours": {
      "mon": { "open": "08:00", "close": "17:00" },
      "tue": { "open": "08:00", "close": "17:00" },
      "wed": { "open": "08:00", "close": "17:00" },
      "thu": { "open": "08:00", "close": "17:00" },
      "fri": { "open": "08:00", "close": "17:00" },
      "sat": null,
      "sun": null
    },
    "isActive": true,
    "qualifiedTechnicianCount": 2
  },
  {
    "id": "bay_express_west",
    "dealershipId": "dlr_london_west",
    "name": "Express Maintenance Bay - West",
    "maxConcurrentVehicles": 3,
    "operatingHours": {
      "mon": { "open": "07:30", "close": "18:00" },
      "tue": { "open": "07:30", "close": "18:00" },
      "wed": { "open": "07:30", "close": "18:00" },
      "thu": { "open": "07:30", "close": "18:00" },
      "fri": { "open": "07:30", "close": "18:00" },
      "sat": { "open": "08:00", "close": "14:00" },
      "sun": null
    },
    "isActive": true,
    "qualifiedTechnicianCount": 0
  }
]
```

##### 2. Real-Time Weekly Availability Calendar (`GET /api/v1/availability`)

*Returns `weekTimeBounds` for Y-axis rendering, anonymized `events[]` (`scope`: `"SERVICE_BAY"` | `"BOTH"` | `"TECHNICIAN"`) for visual occupancy context, and authoritative `slots[]` for clickable start times.*

* **Event Label Rule:** When `isOwnBooking: true`, `label` is `"Your Booking"`. When `isOwnBooking: false`, `label` is `"Bay Stall Occupied"` (`scope: "SERVICE_BAY"`) or `"Technician Unavailable"` (`scope: "BOTH"`).

* **Past Days & Past Hours:** Past dates in the current week return `slots: []` with `unavailableReason: "PAST_DATE"`. Past hours on today's column are omitted from `slots[]` and shaded non-interactive on the grid.

```json
{
  "dealershipId": "dlr_london_west",
  "serviceBayId": "bay_ev_north",
  "technicianId": "tech_sarah_04",
  "timezone": "Europe/London",
  "maxConcurrentVehicles": 2,
  "serviceDurationMinutes": 60,
  "turnaroundBufferMinutes": 15,
  "slotGranularityMinutes": 30,
  "weekTimeBounds": {
    "earliestOpen": "08:00",
    "latestClose": "17:00"
  },
  "days": [
    {
      "date": "2026-12-21",
      "operatingHours": { "open": "08:00", "close": "17:00" },
      "events": [
        {
          "id": "evt_blk_01",
          "scope": "SERVICE_BAY",
          "startTime": "2026-12-21T09:00:00Z",
          "endTime": "2026-12-21T10:00:00Z",
          "blockedUntil": "2026-12-21T10:15:00Z",
          "localStartTime": "09:00",
          "localEndTime": "10:00",
          "localBlockedUntil": "10:15",
          "isOwnBooking": false,
          "label": "Bay Stall Occupied"
        },
        {
          "id": "evt_blk_02",
          "scope": "BOTH",
          "startTime": "2026-12-21T11:00:00Z",
          "endTime": "2026-12-21T12:00:00Z",
          "blockedUntil": "2026-12-21T12:15:00Z",
          "localStartTime": "11:00",
          "localEndTime": "12:00",
          "localBlockedUntil": "12:15",
          "isOwnBooking": true,
          "label": "Your Booking"
        }
      ],
      "slots": [
        {
          "startTime": "2026-12-21T09:00:00Z",
          "endTime": "2026-12-21T10:00:00Z",
          "localStartTime": "09:00",
          "localEndTime": "10:00",
          "remainingBayCapacity": 1
        }
      ]
    },
    {
      "date": "2026-12-27",
      "operatingHours": null,
      "events": [],
      "slots": [],
      "unavailableReason": "BAY_CLOSED"
    }
  ]
}
```

##### 3. Create Confirmed Appointment (`POST /api/v1/appointments`) & My Appointments Card Shape (`GET /api/v1/appointments`)

* **Request Headers:** `Content-Type: application/json`, `X-Correlation-Id: <uuid>`, `Idempotency-Key: <uuid>`

* **Idempotency Rule:** Retrying `POST /api/v1/appointments` with an already-processed `Idempotency-Key` returns the original `201 Created` appointment payload with response header `X-Idempotency-Replayed: true`, rather than creating a duplicate record or triggering a false `409 Conflict`.

* **Self-Contained Card Payload:** Both `POST /api/v1/appointments` (`201 Created`) and each item in `GET /api/v1/appointments?customerId={id}` return joined display details plus pre-formatted `localDate`, `localStartTime`, and `localEndTime` in `dealership.timezone` so **My Appointments** cards render with zero N+1 lookups and exact dealership-local times.

**Request Body (`POST /api/v1/appointments`):**

```json
{
  "customerId": "cust_001",
  "vehicleId": "veh_ev_101",
  "dealershipId": "dlr_london_west",
  "serviceTypeId": "svc_hv_battery_check",
  "serviceBayId": "bay_ev_north",
  "technicianId": "tech_sarah_04",
  "startTime": "2026-12-21T09:00:00Z"
}
```

**Success (`201 Created` — same card object shape returned in `GET /api/v1/appointments`):**

```json
{
  "id": "apt_20261221_9f4a",
  "status": "CONFIRMED",
  "startTime": "2026-12-21T09:00:00Z",
  "endTime": "2026-12-21T10:00:00Z",
  "blockedUntil": "2026-12-21T10:15:00Z",
  "localDate": "2026-12-21",
  "localStartTime": "09:00",
  "localEndTime": "10:00",
  "customer": { "id": "cust_001", "fullName": "Alex Nguyen" },
  "vehicle": {
    "id": "veh_ev_101",
    "label": "2024 Hyundai IONIQ 5",
    "make": "Hyundai",
    "model": "IONIQ 5",
    "year": 2024,
    "licensePlate": "LD24 EVX",
    "vehicleTypeCode": "EV",
    "vehicleTypeName": "Electric Vehicle"
  },
  "dealership": {
    "id": "dlr_london_west",
    "name": "Keyloop West London",
    "address": "140 Great West Rd, London",
    "timezone": "Europe/London"
  },
  "serviceType": { "id": "svc_hv_battery_check", "name": "High-Voltage Battery Check", "durationMinutes": 60 },
  "serviceBay": { "id": "bay_ev_north", "name": "EV Diagnostic Bay - North", "maxConcurrentVehicles": 2 },
  "technician": { "id": "tech_sarah_04", "fullName": "Sarah Jenkins" },
  "createdAt": "2026-12-19T15:30:00Z"
}
```

#### Standard Error Contract

All error responses share a uniform JSON envelope echoing `correlationId`:

```json
{
  "code": "SLOT_UNAVAILABLE",
  "message": "The selected service bay has reached maximum concurrent capacity for this time window.",
  "correlationId": "corr_8f31c9a2-4d1e-4b7b-9a10-2e6f1c8d7a11",
  "details": { "conflictSource": "SERVICE_BAY_CAPACITY_FULL" }
}
```

| HTTP Status | Error `code` | Trigger Condition | Frontend Recovery Behavior |
| :--- | :--- | :--- | :--- |
| `400 Bad Request` | `INCOMPATIBLE_SERVICE` | Vehicle's `vehicleTypeId` is not in `serviceType.compatibleVehicleTypes`. | Show inline validation error and direct user back to Page 1. |
| `400 Bad Request` | `UNQUALIFIED_TECHNICIAN` | Technician does not hold all `serviceType.requiredQualifications`. | Block submission and prompt user to select a qualified technician. |
| `400 Bad Request` | `INVALID_BAY_TECHNICIAN_PAIR` | Submitted `technicianId` is not assigned to the submitted `serviceBayId`. | Reset Technician selection and prompt re-selection on Page 2. |
| `400 Bad Request` | `DEALERSHIP_MISMATCH` | Submitted `serviceBayId` or `technicianId` does not belong to `dealershipId`. | Reset Page 2 resource selections under the chosen dealership. |
| `400 Bad Request` | `INVALID_SLOT` | `startTime` is in the past, misaligned with `dealership.slotGranularityMinutes`, or `[startTime, blockedUntil)` falls outside the selected `serviceBay.operatingHours` (evaluated in `dealership.timezone`) or on a bay-closed day. | Prompt user to choose a valid open slot from the weekly grid. |
| `404 Not Found` | `RESOURCE_NOT_FOUND` | Unknown customer, vehicle, dealership, service type, bay, or technician ID. | Display error alert and refresh affected dropdown data. |
| `409 Conflict` | `SLOT_UNAVAILABLE` | Peak bay occupancy reached `maxConcurrentVehicles`, technician already booked, or both (`details.conflictSource`: `SERVICE_BAY_CAPACITY_FULL` / `TECHNICIAN_UNAVAILABLE` / `BOTH`). | Preserve Page 1 selections, return to Page 2 with a conflict banner, and automatically re-fetch `GET /api/v1/availability`. |

## 4. End-to-End Data Flow

*Walk through the exact runtime sequence for the core booking flow—including the My Appointments landing page, happy path, and conflict/failure paths.*

### 4.1 End-to-End Sequence Diagram

The diagram collapses the frontend into a single **Frontend App** lifeline (`UI, Booking Store & Typed API Client`) and separates **Mock REST API**, **Scheduling Engine (Pure)**, and **Persistent Mock Store** so every request/response hop respects layer boundaries and keeps the Scheduling Engine stateless. Chained flows on Page 3 (`POST → 201 → navigate / → GET /appointments` and `POST → 409 → GET /availability`) share the same `X-Correlation-Id` via `CORRELATION_ID_CTX`.

```mermaid
sequenceDiagram
    autonumber
    actor User as Car User
    participant FE as Frontend App<br/>(UI, Store & API Client)
    participant API as Mock REST API
    participant Engine as Scheduling Engine<br/>(Pure / Stateless)
    participant Store as Persistent Mock Store

    %% Bootstrap & Landing Page (My Appointments)
    rect rgba(139, 92, 246, 0.14)
        Note over User,Store: Bootstrap & Landing Page — My Appointments (/)
        FE->>API: GET /customers (X-Correlation-Id)
        API->>Store: Read seeded demo customers
        Store-->>API: Customers + default demo customerId
        API-->>FE: Customers

        FE->>API: GET /appointments?customerId={id}
        API->>Store: Query CONFIRMED appointments (joined display fields + local times)
        Store-->>API: Persisted appointment cards
        API-->>FE: Appointments (sorted upcoming + past)
        FE-->>User: Render My Appointments (Card List or Empty State + Create Appointment CTA)
        User->>FE: Click Create Appointment (reset draft & navigate to /book/service)
    end

    %% Page 1: Vehicle & Compatible Service
    rect rgba(59, 130, 246, 0.14)
        Note over User,Store: Page 1 (/book/service) — Reference Catalogs, Vehicle & Compatible Service
        FE->>API: GET /vehicle-types, /qualification-types (cached) & GET /customers/{id}/vehicles
        API->>Store: Read catalogs & customer vehicles
        Store-->>API: Lookups + Vehicles (vehicleTypeId, purchasedAtDealershipId?)
        API-->>FE: Cached catalogs + Customer Vehicles

        User->>FE: Select Vehicle
        FE->>FE: Resolve vehicleTypeId & stage default dealershipId
        FE->>API: GET /service-types?vehicleTypeId={id}
        API->>Store: Filter services by compatibleVehicleTypes
        Store-->>API: Compatible ServiceTypes
        API-->>FE: Services (durationMinutes, requiredQualifications)
        User->>FE: Select ServiceType & click Next (/book/schedule)
    end

    %% Page 2: Strict Sequential Gating & Real-Time Availability
    rect rgba(16, 185, 129, 0.14)
        Note over User,Store: Page 2 (/book/schedule) — Strict Sequence (Dealership → ServiceBay → Technician → 7-Day Weekly Grid)
        FE->>API: GET /dealerships?q={term} (debounced + AbortController)
        API->>Store: Query dealerships by name only
        Store-->>API: Dealership records
        API-->>FE: Dealerships (timezone, granularity, buffer)

        alt Vehicle has purchasedAtDealershipId
            FE->>FE: Pre-fill Dealership & unlock ServiceBay autocomplete
        else purchasedAtDealershipId is null
            FE->>FE: Leave Dealership blank, keep Bay, Tech & Weekly Grid gated
            User->>FE: Search by name & select Dealership
        end

        FE->>API: GET /dealerships/{id}/service-bays?serviceTypeId={svcId}&q={term}
        API->>Store: Query bays & count qualified technicians per bay
        Store-->>API: Bays + qualifiedTechnicianCount
        API-->>FE: Bays (name, maxConcurrentVehicles, operatingHours, qualifiedTechnicianCount)
        Note right of FE: Bays with qualifiedTechnicianCount = 0<br/>are flagged & disabled to prevent dead-ends
        User->>FE: Select eligible ServiceBay (unlocks Technician autocomplete)

        FE->>API: GET /service-bays/{bayId}/technicians?serviceTypeId={svcId}&q={term}
        API->>Store: Filter technicians by serviceBayId & requiredQualifications
        Store-->>API: Qualified Technicians
        API-->>FE: Qualified Technicians assigned to bay
        User->>FE: Select Technician (unlocks 7-Day Weekly Grid)

        FE->>API: GET /availability?from&to (Header: X-Demo-Customer-Id in v1)
        API->>Store: Load Dealership, Bay, Tech, ServiceType & CONFIRMED Appointments in week
        Store-->>API: Raw scheduling inputs
        API->>Engine: computeAvailability(inputs, [from, to], callerCustomerId)
        Note over Engine: Evaluate Bay operatingHours (in dealership timezone),<br/>Sweep-Line Bay capacity (< maxConcurrentVehicles),<br/>Technician exclusivity (0 overlaps) & anonymized events[]
        Engine-->>API: weekTimeBounds, anonymized events[] & bookable slots[]
        API-->>FE: Weekly availability response (weekTimeBounds, days, events, slots)
        User->>FE: Pick Start Slot on Weekly Grid (auto-previews [start, end]) & click Review (/book/review)
    end

    %% Page 3: Atomic Confirmation, Idempotency & Conflict Recovery
    rect rgba(245, 158, 11, 0.14)
        Note over User,Store: Page 3 (/book/review) — Atomic Verification, Success Toast & Auto-Navigate to My Appointments
        FE->>FE: Lock draft, ensure fresh Idempotency-Key & create CORRELATION_ID_CTX
        User->>FE: Click Confirm Booking
        FE->>API: POST /appointments (Idempotency-Key + shared X-Correlation-Id)

        API->>Store: Lookup Idempotency-Key
        Store-->>API: Existing appointment or null

        alt Duplicate Retry (Idempotency-Key already processed)
            API-->>FE: 201 Created (X-Idempotency-Replayed: true — original Appointment)
            FE->>FE: Show Success Toast (MatSnackBar), clear draft, regenerate key & navigate / (replaceUrl: true)
            FE->>API: GET /appointments?customerId={id} (single refresh on / activation, same X-Correlation-Id)
            API->>Store: Query CONFIRMED appointments for customer
            Store-->>API: Persisted appointment list
            API-->>FE: Updated My Appointments list
            FE-->>User: Focus heading & highlight confirmed card on My Appointments
        else New Booking Attempt
            API->>Store: Run atomic read → validate → write critical section
            Store-->>API: Latest authoritative state
            API->>Engine: validateAndCheckConflict(payload, latestState)
            Note over Engine: Re-verify Vehicle/Service, Bay/Tech pair, Qualifications,<br/>Bay operatingHours, Sweep-Line Bay Capacity & Tech Exclusivity
            Engine-->>API: Verdict (AVAILABLE | 400 validation error | 409 conflictSource)

            alt Resources Available
                API->>Store: Persist Appointment (status: CONFIRMED, blockedUntil) & save Idempotency-Key
                Store-->>API: Persisted Appointment
                API-->>FE: 201 Created (full appointment payload)
                FE->>FE: Show Success Toast (MatSnackBar), clear draft, regenerate key & navigate / (replaceUrl: true)
                FE->>API: GET /appointments?customerId={id} (single refresh on / activation, same X-Correlation-Id)
                API->>Store: Query CONFIRMED appointments for customer
                Store-->>API: Updated appointment list
                API-->>FE: Updated My Appointments list
                FE-->>User: Focus heading & highlight newly confirmed card on My Appointments
            else Capacity Full or Technician Taken (409 Race Condition)
                API-->>FE: 409 Conflict (SLOT_UNAVAILABLE + conflictSource)
                FE->>FE: Preserve Page 1 inputs, clear slot, regenerate Idempotency-Key & return to /book/schedule
                FE->>API: GET /availability (auto re-fetch active week, same X-Correlation-Id)
                API->>Store: Load latest entities & CONFIRMED appointments
                Store-->>API: Updated state
                API->>Engine: computeAvailability(inputs, [from, to], callerCustomerId)
                Engine-->>API: Fresh events[] & bookable slots[]
                API-->>FE: Updated weekly availability response
                FE-->>User: Show conflict banner & refreshed weekly grid
            end
        end
    end
```

### 4.2 Step-by-Step Runtime Walkthrough

1. **App Bootstrap & My Appointments Landing Page (`/`)**

   * On initial load, the Frontend fetches only what is needed to render the landing screen quickly: `GET /api/v1/customers` (establishing the default demo Car User) and `GET /api/v1/appointments?customerId={id}`.

   * **My Appointments** displays upcoming `CONFIRMED` bookings sorted chronologically (`startTime` ascending) as self-contained cards (showing booking reference, status, `localDate` & `localStartTime`–`localEndTime`, vehicle, service type & duration, dealership, service bay, and technician), with past appointments in a muted section below—or an explicit **Empty State** when `0` bookings exist.

   * Clicking **Create Appointment** clears any abandoned draft and navigates to **Page 1 (`/book/service`)**.

   * Every outbound request from `SchedulerApiService` includes an `X-Correlation-Id` header and emits structured, PII-scrubbed timing/outcome logs to the Frontend Observability Module.

2. **Page 1 — Vehicle & Compatible Service Selection (`/book/service`)**

   * On entering Page 1 (or via background prefetch), the Frontend loads and caches `GET /api/v1/vehicle-types` and `GET /api/v1/qualification-types`, and fetches the active customer's vehicles via `GET /api/v1/customers/{customerId}/vehicles`.

   * Selecting a vehicle captures `vehicleTypeId` and optional `purchasedAtDealershipId`, then queries `GET /api/v1/service-types?vehicleTypeId=...` so only compatible services appear (e.g., hiding *Oil Change* for `EV` vehicles).

   * Selecting a compatible service locks in `durationMinutes` and `requiredQualifications`, unlocking Page 2 (`/book/schedule`).

3. **Page 2 — Strict Sequential Autocomplete Gating (`Dealership → ServiceBay → Technician`)**

   * Protected by a `canActivate` guard that redirects to `/book/service` if Vehicle or Service Type is missing.

   * All three Page 2 autocompletes (**Dealership**, **ServiceBay**, **Technician**) debounce text queries (`?q=...`, ~250–300 ms) and abort stale in-flight requests via `AbortController`/`switchMap` so out-of-order responses never overwrite newer search results.

   * **Dealership Autocomplete:** Always enabled and searchable **by dealership name only** (`GET /api/v1/dealerships?q=...`). Pre-populates from `vehicle.purchasedAtDealershipId` when non-null (immediately unlocking **ServiceBay**), or starts blank when `null` while keeping **ServiceBay**, **Technician**, and the **Weekly Grid** gated.

   * **ServiceBay Autocomplete:** Queries `GET /api/v1/dealerships/{id}/service-bays?serviceTypeId=...&q=...`. Returns every active bay at the dealership along with `maxConcurrentVehicles`, `operatingHours`, and `qualifiedTechnicianCount`. Bays with `qualifiedTechnicianCount === 0` remain visible for transparency but are **visually flagged and disabled** (e.g., *"No technicians qualified for this service"*) so users cannot hit a dead-end empty Technician dropdown.

   * **Technician Autocomplete:** Unlocked only after an eligible ServiceBay is selected (`GET /api/v1/service-bays/{bayId}/technicians?serviceTypeId=...&q=...`). Returns only technicians assigned to `serviceBayId` who hold every qualification in `serviceType.requiredQualifications`.

4. **Page 2 — Real-Time 7-Day Weekly Availability Computation (Stateless Engine Boundary)**

   * Once Dealership, ServiceBay, and Technician are all valid, the Frontend fetches a bounded **7-day week window** (Mon–Sun in `dealership.timezone`) via `GET /api/v1/availability`—sending the optional `X-Demo-Customer-Id` header in v1 so the API can mark the active user's own bookings via `isOwnBooking: true` (replaced by the verified JWT `sub` claim in production)—and aborts any prior in-flight availability call on filter or week navigation changes.

   * The **Mock REST API** acts as the sole caller of the **Persistent Mock Store**: it reads the Dealership, ServiceBay, Technician, ServiceType, and `CONFIRMED` appointments overlapping `[from, to]`, then passes them as plain inputs into the pure, stateless **Availability & Concurrency Engine**.

   * For each local date in `[from, to]` (resolved in `dealership.timezone`), the Engine:

     1. Marks past dates as `PAST_DATE` (`slots: []`) and checks `serviceBay.operatingHours[dayOfWeek]` (marking `null` days as `BAY_CLOSED`).

     2. Projects anonymized `events[]` for existing `CONFIRMED` appointments on `serviceBayId` (`scope: "SERVICE_BAY"`) and `technicianId` (`scope: "BOTH"`), labeling the active customer's own bookings `"Your Booking"` (`isOwnBooking: true`).

     3. Generates future candidate start times on `dealership.slotGranularityMinutes` increments where `startTime >= open` and `blockedUntil = startTime + durationMinutes + turnaroundBufferMinutes <= close`.

     4. Keeps a candidate slot only if **both** the **Bay Capacity Evaluator** (sweep-line peak concurrent `CONFIRMED` bookings across `[startTime, blockedUntil)` strictly `< serviceBay.maxConcurrentVehicles`) and the **Technician Exclusivity Checker** (`0` overlapping bookings across `[startTime, blockedUntil)`) pass.

   * The UI renders `events[]` for schedule context and treats `slots[]` as the single source of truth for clickable start cells and derived `[startTime, endTime]` selection previews.

5. **Page 3 — Atomic Verification, Idempotency Lifecycle & Conflict Recovery (`/book/review`)**

   * Protected by a `canActivate` guard that redirects to `/book/schedule` if Dealership, ServiceBay, Technician, or Selected Slot is missing.

   * **Idempotency-Key Lifecycle:** `BookingStore` mints **one UUID per unique booking payload attempt** when finalizing a review draft on Page 3. The exact same key is reused if the user double-clicks **Confirm** or retries after a network timeout, and a **new UUID is generated** whenever any booking field changes, after a `409 Conflict`, or after a `201 Created` before starting a new booking.

   * **Shared Correlation Context:** `BookingStore` creates one `CORRELATION_ID_CTX` UUID for the confirmation attempt so `POST /appointments` and its immediate follow-up (`GET /appointments` upon landing on `/`, or `GET /availability` on `409`) share the exact same `X-Correlation-Id`.

   * On **Confirm**, `POST /api/v1/appointments` checks the `Idempotency-Key` in the **Persistent Mock Store** first—returning the original `201 Created` appointment immediately with `X-Idempotency-Replayed: true` on duplicate retries.

   * For new keys, the **Mock REST API** runs an atomic read → validate → write critical section (with any simulated `delay()` executed beforehand), invokes the pure **Scheduling Engine** to re-validate all domain constraints plus bay capacity and technician exclusivity, and either persists the `CONFIRMED` appointment (`201 Created`) or returns `409 Conflict` (`SLOT_UNAVAILABLE` + `conflictSource`).

6. **Success Toast & Automatic Navigation to My Appointments (`/`)**

   * Upon `201 Created` (both new bookings and idempotent replays), Page 3 triggers a concise **success toast** (`MatSnackBar`, ~5s with `"Dismiss"`), clears the completed booking draft, regenerates `Idempotency-Key`, and navigates to **`/`** using `replaceUrl: true` with router state `{ highlightAppointmentId: appointment.id, correlationId }`.

   * **My Appointments** executes a **single** fresh `GET /api/v1/appointments?customerId={id}` on activation (reusing `correlationId`), moves keyboard focus to the page heading (or highlighted card) for screen-reader accessibility, and highlights the newly confirmed booking card.

### 4.3 Client State, Cascade Reset & Idempotency Matrix

| User Action / System Event | Cleared / Updated State | Disabled / Gated Controls | Idempotency-Key Action | Network Action |
| :--- | :--- | :--- | :--- | :--- |
| **Switch Demo Customer** | Clears any active booking draft (`vehicle`, `serviceType`, `dealership`, `serviceBay`, `technician`, `selectedSlot`); navigates to **My Appointments (`/`)** | Re-gates Pages 1–3 | Regenerate UUID | Abort all in-flight requests; fetch `GET /appointments?customerId={newId}` |
| **Click Create Appointment (My Appointments)** | Resets any abandoned booking draft; navigates to **Page 1 (`/book/service`)** | Page 1 ready; Pages 2–3 guarded | Ensure fresh UUID | Fetch `GET /customers/{customerId}/vehicles` (and cached `/vehicle-types`, `/qualification-types` if not yet loaded) |
| **Change Vehicle (Page 1)** | Clears `serviceType`, `serviceBay`, `technician`, `selectedSlot`; stages new `dealership` from `purchasedAtDealershipId` (or `null`) | Re-gates Page 2 per new `dealership` value | Regenerate UUID | Abort stale requests; fetch `GET /service-types?vehicleTypeId=...` |
| **Change Service Type (Page 1)** | Clears `serviceBay`, `technician`, `selectedSlot` *(keeps `dealership`)* | Re-gates Technician & Weekly Grid until valid Bay/Tech re-selected | Regenerate UUID | Refresh `GET /dealerships/{id}/service-bays?serviceTypeId=...` on entering Page 2 |
| **Change or Clear Dealership (Page 2)** | Clears `serviceBay`, `technician`, `selectedSlot` | Disables **Technician** & gates **Weekly Grid** (also disables **ServiceBay** if cleared) | Regenerate UUID | Abort in-flight Bay/Tech/Availability requests; fetch debounced `GET /dealerships/{id}/service-bays` if non-empty |
| **Change or Clear ServiceBay (Page 2)** | Clears `technician`, `selectedSlot` | Gates **Weekly Grid** (also disables **Technician** if cleared) | Regenerate UUID | Abort in-flight Tech/Availability requests; fetch debounced `GET /service-bays/{id}/technicians` if non-empty |
| **Change or Clear Technician (Page 2)** | Clears `selectedSlot` | Gates **Weekly Grid** if cleared; unlocks **Weekly Grid** if selected | Regenerate UUID | Abort in-flight Availability request; fetch `GET /availability` for active 7-day week if non-empty |
| **Navigate Calendar Week (Prev / Next / Today / Jump)** | Preserves `dealership`, `serviceBay`, `technician`; clears `selectedSlot` if outside active selection | Weekly Grid remains unlocked (shows non-blocking loading state) | Keep until new slot picked (regenerate on slot change) | Abort in-flight Availability request; fetch `GET /availability` for new 7-day `[from, to]` range |
| **Change Selected Start Slot (Page 2)** | Updates `selectedSlot` (and derived `endTime`) | Enables Page 3 **Review** | Regenerate UUID | None |
| **Retry `POST /appointments` (Double-Click / Timeout)** | Preserves current draft | Disables **Confirm** button while request is in flight | **Reuse same UUID** | Re-send `POST /appointments` with identical `Idempotency-Key` |
| **Receive `409 Conflict` (Page 3)** | Clears `selectedSlot` *(preserves Vehicle, Service, Dealership, Bay, Technician)*; returns to `/book/schedule` | Weekly Grid remains active with conflict banner | Regenerate UUID | Auto re-fetch `GET /availability` for active 7-day `[from, to]` range (sharing `X-Correlation-Id`) |
| **Receive `201 Created` or Idempotent Replay (Page 3)** | Resets active booking draft; shows **Success Toast** (`MatSnackBar`) & navigates to `/` (`replaceUrl: true`, passing `highlightAppointmentId`) | Booking form reset for next flow | Regenerate UUID | **My Appointments** executes a single `GET /appointments?customerId={id}` on activation (sharing `X-Correlation-Id`) |

## 5. Technology Stack & Trade-Offs

### 5.1 Chosen Technologies & Justifications

| Layer / Concern | Chosen Technology | Justification |
| :--- | :--- | :--- |
| **Frontend Framework & Language** | **Angular (v21/v22, Standalone + Zoneless) + TypeScript (Strict)** | Provides first-party functional `canActivate` routing guards (protecting `/book/schedule` and `/book/review` on refresh), hierarchical DI, functional HTTP interceptors (for `X-Correlation-Id`, `Idempotency-Key`, and observability logging), and strict end-to-end typing shared across the Frontend, Mock API, and pure Scheduling Engine. Zoneless Signal reactivity avoids unnecessary change-detection cycles across the weekly schedule grid. |
| **Styling & UI Components** | **Angular Material (M3) + Tailwind CSS (v4)** | Angular Material delivers WCAG-accessible `MatAutocomplete` (with keyboard navigation, disabled `qualifiedTechnicianCount === 0` options, and official test harnesses), `MatSnackBar` (~5s post-booking success toast with `"Dismiss"`), optional week-jump `MatDatepicker`, tooltips, and conflict banners. Tailwind CSS powers responsive layouts, **My Appointments** cards, empty states, status badges, and a custom lightweight **`WeeklyScheduleGridComponent`** (`grid-cols-[72px_repeat(7,1fr)]`) giving exact control over multi-stall bay lanes, turnaround buffer tails, and `[startTime, endTime]` hover previews. |
| **State & Data Fetching** | **Angular Signals + DI Services + `HttpClient`** | Signal-based `BookingStore` (`signal()` / `computed()`) models Section 4.3's strict gating and synchronous cascade resets cleanly without Redux/NgRx boilerplate. Pairing `HttpClient` with lightweight RxJS (`debounceTime`, `distinctUntilChanged`, `switchMap`) or `AbortSignal` provides built-in cancellation for the three Page 2 autocompletes and weekly grid navigation. |
| **Mock Backend & Persistence** | **MSW v2 (Mock Service Worker) + In-Memory / `localStorage` Store** | Intercepts real `/api/v1/*` HTTP requests at the network layer (`setupWorker` in browser, `setupServer` in tests) so the Frontend remains 100% backend-agnostic. Uses a `localStorage` persistence adapter in the browser and an isolated in-memory adapter in Vitest/Node (`store.reset()` in `beforeEach`). |
| **Date & Timezone Math** | **`date-fns` + `@date-fns/tz`** | Lightweight, tree-shakable, immutable utilities for deterministic IANA timezone conversion (`dealership.timezone`), DST-safe UTC↔local slot mapping, and `serviceBay.operatingHours` boundary math. |
| **Testing Framework** | **Vitest (`@angular/build:unit-test`) + Angular Material Harnesses** *(+ optional Playwright smoke E2E)* | Modern Angular CLI's default test runner offering instant TypeScript/ESM execution and zero browser startup overhead in CI. Covers pure Scheduling Engine unit tests, `BookingStore` + MSW `setupServer` integration tests, `TestBed` tests for `WeeklyScheduleGridComponent`, and Material Harness tests (`MatAutocompleteHarness`) for Page 2's gated dropdowns. |

### 5.2 Alternatives Considered & Trade-Offs

* **Custom Tailwind `WeeklyScheduleGridComponent` vs. Third-Party Calendar Library (e.g., FullCalendar):**

  * *Why rejected:* Angular Material's `MatDatepicker` only supports month-level date picking, while full-featured libraries like FullCalendar introduce heavy bundle weight, licensing considerations for resource/timeline views, and styling friction against Material M3 + Tailwind.

  * *Trade-off accepted:* Building a focused 7-day CSS Grid component requires a small amount of custom positioning math (row offset from `weekTimeBounds.earliestOpen` / `slotGranularityMinutes`), but yields full control over `maxConcurrentVehicles` stall lanes, turnaround buffer tails, and `[startTime, endTime]` selection previews.

* **Angular Material + Tailwind CSS Coexistence (Specificity & Preflight Trade-Off):**

  * *Trade-off managed:* Tailwind's Preflight reset can conflict with Material M3 form-field borders (e.g., notched outlines in `mat-form-field`). Mitigated by enforcing a strict boundary: Material M3 design tokens style inside Material widgets, while Tailwind utilities handle outer layout, spacing, and custom components (such as `WeeklyScheduleGridComponent`) without `!important` overrides.

* **MSW v2 vs. Angular `HttpInterceptor` Mock vs. Separate `json-server` Process:**

  * *Why rejected:* An Angular `HttpInterceptor` couples mock execution to Angular's DI layer and hides requests from the browser Network tab; `json-server` requires running a second Node process and extra proxy config.

  * *Trade-off accepted:* MSW v2 requires initializing a Service Worker script (`public/mockServiceWorker.js`) and running on `localhost`/HTTPS, in exchange for true network-level interception and shared browser/Vitest handlers under a single `npm start` / `npm test` workflow.

* **Angular Signals + Services vs. NgRx Store / TanStack Query:**

  * *Why rejected:* NgRx adds significant action/reducer/effect boilerplate for a linear 3-step wizard, and aggressive client caching is undesirable for `GET /api/v1/availability` (which must always reflect real-time occupancy).

  * *Trade-off accepted:* No Redux time-travel DevTools; mitigated by splitting responsibilities cleanly into `BookingStore` (wizard state & cascade resets), `ReferenceCatalogStore` (cached lookups), and `SchedulerApiService` (stateless typed `HttpClient` wrapper).

* **Vitest vs. Karma/Jasmine & Jest:**

  * *Why rejected:* Karma is deprecated with slow headless browser startup; Jest requires extra ESM/Angular configuration overhead compared to Angular's native `@angular/build:unit-test` Vitest builder.

  * *Trade-off accepted:* `jsdom`/`happy-dom` simulates DOM rather than full browser layout physics; mitigated by optionally adding 1–2 Playwright E2E smoke tests starting at `/` → clicking **Create Appointment** → completing Pages 1–3 → verifying the success toast, redirect to `/`, highlighted card, and persistence across page reload (plus a `409 Conflict` rollback journey).

## 6. Build for the Future — Non-Functional Requirements (NFRs)

This section explains how v1 stays simple and reliable today, and how each part upgrades cleanly when moving to a real multi-dealership backend.

### 6.1 Preventing Double Bookings & Handling Retries Safely (NFR-1)

* **Keeping Bay Capacity and Technician Schedules Accurate:**

  * **v1 (MSW Mock Backend):** Inside the `POST /api/v1/appointments` handler, any simulated network `delay()` runs **before** the handler checks and saves data. Once the delay finishes, reading the latest bookings, running the pure `Availability & Concurrency Engine`, and saving the new appointment happen in one unbroken synchronous step (or behind a small in-memory lock) so two requests in the same tab cannot collide. If a bay is full or the technician is busy, the API returns `409 Conflict` (`SLOT_UNAVAILABLE` + `conflictSource`).

    * *v1 Limitation:* Because v1 saves data in browser `localStorage`, simultaneous bookings from **two different browser tabs** at the exact same millisecond are not atomically locked (acceptable for a local mock; solved by the database in production).

  * **Production (PostgreSQL):** Handle validation and saving inside a single database transaction:

    1. **Lock the Bay Row First:** Run `SELECT max_concurrent_vehicles, operating_hours FROM service_bays WHERE id = $1 FOR UPDATE;`. Locking just that one bay row forces simultaneous bookings for the same bay to line up one by one—while other bays stay fast—and prevents race conditions if an admin changes the bay's capacity or hours at the same moment.

    2. **Block Technician Double-Bookings at the Database Level:** Enable `btree_gist` and add a PostgreSQL exclusion rule so the database itself refuses overlapping `CONFIRMED` bookings for the same technician:

       ```sql
       CREATE EXTENSION IF NOT EXISTS btree_gist;

       ALTER TABLE appointments
       ADD CONSTRAINT no_overlapping_technician_bookings
       EXCLUDE USING gist (
         technician_id WITH =,
         tstzrange(start_time, blocked_until, '[)') WITH &&
       ) WHERE (status = 'CONFIRMED');
       ```

* **Safe Retries (`Idempotency-Key`):**

  * **v1:** The app creates one UUID per booking attempt. If the user double-clicks **Confirm** or retries after a timeout, the same key is sent again. MSW finds the saved key in the mock store, skips creating a duplicate, returns the original `201 Created` appointment, and includes an `X-Idempotency-Replayed: true` header.

  * **Production:** Save `(idempotency_key, request_payload_hash, response_status, response_body, expires_at)` in a database table for 24 hours. If the same key arrives with the same details, return the original `201 Created`. *(Production API extension: if someone accidentally reuses a key with different booking details, return `422 Unprocessable Entity` with `IDEMPOTENCY_PAYLOAD_MISMATCH`.)*

* **Smooth Conflict Recovery:** When `POST /appointments` returns `409 Conflict`, the app keeps Page 1 choices (`vehicle`, `serviceType`), clears only the taken time slot, returns to `/book/schedule` with a clear banner explaining why (`conflictSource`), and immediately reloads the 7-day grid so the newly booked block appears on screen.

### 6.2 Speed & Performance Targets (NFR-2)

| User Action | Target Speed (p95) | How v1 Stays Fast | How Production Stays Fast |
| :--- | :--- | :--- | :--- |
| **Landing Page Load** (`GET /appointments`) | `< 150 ms` | Only fetches `/customers` + `/appointments?customerId={id}` at boot; defers `/vehicles`, `/vehicle-types`, and `/qualification-types` until Page 1 entry. | Indexed lookup on `appointments(customer_id, start_time)` returning joined card fields in one query. |
| **Page 2 Autocomplete Search** (`/dealerships?q=`, `/service-bays`, `/technicians`) | `< 150 ms` | Wait 250–300 ms after typing stops (`debounceTime`) and cancel older requests (`switchMap` / `AbortController`); search dealerships by name only. | Add PostgreSQL `pg_trgm` text-search indexes on `dealerships.name`, `service_bays.name`, and `technicians.full_name`; cache dealership name lookups briefly at the edge. |
| **7-Day Weekly Grid Load** (`GET /availability`) | `< 250 ms` | Request only 7 days at a time (`[from, to]`), never full history; sweep-line math runs in memory ($O(N \log N)$). | Add partial **GiST** range indexes on `appointments(service_bay_id, tstzrange(start_time, blocked_until, '[)')) WHERE status = 'CONFIRMED'` (plus the technician GiST index above) so overlap queries stay fast even with years of history. |
| **Confirm Booking** (`POST /appointments`) | `< 400 ms` | Single atomic handler call; disable **Confirm** button while saving. | Short transaction locking only the target bay row (`FOR UPDATE`) so unrelated bays are never slowed down. |
| **Grid Rendering & Hover Preview** | `< 16 ms` (60 fps) | Zoneless Angular Signals + CSS Grid (`WeeklyScheduleGridComponent`); hovering a slot previews `[startTime, endTime]` locally with zero API calls. | Same UI setup; only add scrolling/virtualization if a bay operates 16+ hours/day at 15-minute steps. |

* **Simple Caching Rule:** Cache slow-changing reference lists (`vehicle-types`, `qualification-types`) once per session in `ReferenceCatalogStore`. **Never** cache `GET /availability` or `POST /appointments` in the browser so users always see live capacity.

### 6.3 Scaling to Many Dealerships (NFR-3)

* **Clean Split by Dealership (`dealershipId`):** Every busy table (`ServiceBay`, `Technician`, `Appointment`) and query belongs to one `dealershipId`. As the platform grows to hundreds of locations, data can be partitioned or sharded by dealership or region without needing cross-dealership locks.

* **Stateless Scheduling Engine:** Because the `Availability & Concurrency Engine` is made of pure functions with no saved memory of its own, multiple backend servers can run side by side behind a load balancer without sticky sessions.

* **Easy Switch from Mock to Real Backend:** All API calls go through one `SchedulerApiService` targeting `/api/v1/*`. Switching to a real production server requires **no changes** to booking pages, `BookingStore`, or scheduling rules—only disabling MSW, updating `apiBaseUrl`, and plugging in a production login/auth HTTP interceptor.

* **Separating Reads and Writes (Production):** Send catalog reads (`GET /dealerships`, `/service-types`) to read replicas, but keep `POST /appointments` and immediate post-booking `GET /availability` and `GET /appointments` reads on the primary database so users never see stale open slots or miss a just-created card due to replication lag.

### 6.4 Security & Privacy

* **Private Calendar Events (No Customer Data Leaks):** On the v1 Car User grid, other customers' bookings never include names, emails, phones, VINs, or license plates—only simple blocks like *"Bay Stall Occupied"* or *"Technician Unavailable"*.

  * **How `isOwnBooking` & Customer Ownership Work Safely:** In v1 (where there is no login system yet), the frontend sends an optional `X-Demo-Customer-Id` header on `GET /api/v1/availability` so MSW can flag the current demo user's own appointments as `isOwnBooking: true`. In production, this header is ignored and the backend derives the authenticated customer **solely from the verified JWT `sub` claim**—enforcing ownership across `GET /availability`, `GET /customers/{customerId}/vehicles`, `GET /appointments`, and `POST /appointments` to prevent IDOR attacks.

* **Backend Is Always the Final Judge:** Even though the UI hides incompatible services and disables unavailable slots, the API never trusts client data blindly. It re-checks vehicle–service compatibility, bay–technician assignment, technician qualifications, and bay opening hours, and always calculates `endTime` and `blockedUntil` itself from authoritative service durations and buffers.

* **Role-Based Access in v2:** Production adds OAuth 2.0 / OIDC login with two clear roles:

  * `ROLE_CAR_USER`: Can only view/book for their own `customerId` and sees anonymized busy blocks on the weekly grid.

  * `ROLE_SERVICE_ADVISOR`: Scoped to their assigned `dealershipId`; unlocks customer/vehicle details on grid cards, customer onboarding, and v2 multi-service/custom-time overrides.

### 6.5 Maintainability, Timezones & Accessibility (NFR-5 & NFR-6)

* **Clean Code Boundaries:** Keeping the `Scheduling Engine` (pure TypeScript), `BookingStore` (Angular Signals), `SchedulerApiService` (HTTP boundary), and UI components separate lets automated tests check edge cases quickly without starting a full browser.

* **Safe Timezone & Daylight Saving Time (DST) Math:**

  * Store every timestamp (`startTime`, `endTime`, `blockedUntil`, `createdAt`) in ISO-8601 UTC.

  * Convert dates and check `serviceBay.operatingHours` using `date-fns` + `@date-fns/tz` pinned to `dealership.timezone`.

  * **DST Rule:** Always step across the 7 days of the week using local calendar dates in `dealership.timezone`—never by adding a fixed 24 hours (`86,400` seconds) in UTC—so spring-forward (23-hour) and fall-back (25-hour) days never shift grid columns by an hour.

* **Accessible by Default (WCAG 2.1 AA):**

  * Angular Material `MatAutocomplete` provides full keyboard navigation and screen-reader support for the three Page 2 selectors.

  * `WeeklyScheduleGridComponent` pairs colors with clear text/icons (*"Bay Closed"*, *"Bay Stall 1/2"*, *"Technician Unavailable"*) so color-blind users can read the schedule, supports keyboard navigation across open slots, and uses an `aria-live="polite"` region to announce cascade resets and `409 Conflict` banners.

  * After post-booking auto-navigation to **My Appointments (`/`)**, move keyboard focus to the page heading (or newly highlighted appointment card) alongside the `MatSnackBar` toast announcement so screen-reader users immediately receive confirmation context.

## 7. Observability & Operations Strategy

### 7.1 Tracking Requests Across Steps (`X-Correlation-Id`)

* **One ID per User Flow:** A single user action can trigger multiple API calls—for example, clicking **Confirm** (`POST /appointments`) → getting a `409 Conflict` → automatically reloading the week (`GET /availability`), or succeeding (`201 Created`) → navigating to `/` → refreshing **My Appointments** (`GET /appointments`).

  * In Angular, `BookingStore` creates one UUID for that multi-step flow and passes it via a custom `HttpContextToken<string>` (`CORRELATION_ID_CTX`).

  * The functional `observabilityInterceptor` attaches that ID as the `X-Correlation-Id` header (or creates a new UUID automatically for standalone requests).

  * The Mock/Production API logs the same `X-Correlation-Id` and returns it in both response headers and error responses (`error.correlationId`), making it easy to match a user's error banner to backend logs.

* **Production Tracing Upgrade:** Add standard W3C `traceparent` headers with OpenTelemetry so one trace shows the full timeline from click to database save:
  `ui.booking.confirm` → `http.post /api/v1/appointments` → `engine.validate_and_sweep_line` → `db.tx.insert_appointment`.

### 7.2 Clean JSON Logs (Zero Personal Data)

Every log entry uses structured JSON and strictly removes personal information (PII):

* **Blocked Fields:** Never log `fullName`, `email`, `phone`, `vin`, or `licensePlate`—log only IDs (like `dealershipId`, `serviceBayId`, `technicianId`).

* **Blocked URL Query Strings:** Never log raw URLs containing search terms (such as `/technicians?q=Sarah` or future customer searches). Always log the clean route template only (e.g., `/api/v1/service-bays/:id/technicians`).

* **Cancelled Requests Are Not Errors:** When fast typing or switching weeks cancels an older request via `switchMap` / `AbortController`, the interceptor detects cancellation in RxJS `finalize()` and logs `aborted: true` at `DEBUG` level—never as a failed request or error alert.

#### Example Log Entry (`409 Conflict`)

```json
{
  "timestamp": "2026-12-21T09:14:22.418Z",
  "level": "WARN",
  "source": "scheduler-api",
  "event": "BOOKING_CONFLICT",
  "correlationId": "corr_8f31c9a2-4d1e-4b7b-9a10-2e6f1c8d7a11",
  "route": "POST /api/v1/appointments",
  "httpStatus": 409,
  "durationMs": 142,
  "context": {
    "dealershipId": "dlr_london_west",
    "serviceTypeId": "svc_ev_battery_check",
    "serviceBayId": "bay_ev_north",
    "technicianId": "tech_sarah_04",
    "conflictSource": "SERVICE_BAY_CAPACITY_FULL",
    "slotStartUtc": "2026-12-22T09:00:00Z"
  }
}
```

### 7.3 What We Measure: Frontend vs. Backend Metrics

Browser telemetry can be blocked by ad-blockers or slow mobile networks, so we strictly separate **Frontend UX metrics** from **Backend alerts and uptime tracking**.

#### A. Frontend (Browser) Telemetry — Built in v1

Tracks user experience and client stability:

* **`ui_funnel_step_completed`:** Tracks progression from `CREATE_APPOINTMENT_CLICKED` → `PAGE_1_VEHICLE_SERVICE` → `PAGE_2_SCHEDULE` → `PAGE_3_CONFIRMED` (helps spot where users drop off).

* **`ui_cascade_reset_total`:** How often users change an earlier choice and trigger a reset (tagged by `vehicle`, `dealership`, `serviceBay`, `technician`).

* **`ui_perceived_api_duration_ms`:** How fast autocompletes and the weekly grid feel to real users in the browser (excluding cancelled `aborted: true` calls).

* **`ui_unhandled_error_total`:** Unexpected browser crashes caught by Angular's global `ErrorHandler`.

#### B. Backend (Server) Telemetry — Stubbed in MSW (v1), Authoritative in Production

Drives real operational dashboards and on-call alerts:

| Metric | What It Tracks | Production Alert Rule |
| :--- | :--- | :--- |
| **`api_availability_duration_ms`** | Server time to compute a 7-day weekly grid (p50, p95, p99). | Alert on-call if p95 `> 500 ms` for 5 minutes. |
| **`api_booking_confirm_duration_ms`** | Server time for `POST /appointments` (lock + check + save). | Alert on-call if p95 `> 800 ms` for 5 minutes. |
| **`api_booking_conflict_ratio`** | Share of booking attempts hitting `409 Conflict`, grouped by `conflictSource`. | Warn if `> 5%` over 15 minutes (means busy peak hours or stale calendars). |
| **`api_idempotent_replay_total`** | How often `POST /appointments` returned a cached booking (`X-Idempotency-Replayed: true`). | Spike flags shaky networks or a broken double-click guard in the UI. |
| **`api_http_5xx_ratio`** | Unexpected server errors (excluding normal `400`/`409` responses). | Alert on-call if `> 0.5%` (target uptime: `99.9%`). |
| **`api_zero_qualified_bay_ratio`** | How often a bay has `0` qualified technicians for a requested service. | Weekly report for workshop managers to spot training/staffing gaps. |

### 7.4 How Observability Runs in v1 vs. Production

```mermaid
flowchart LR
    classDef fe fill:#ecfdf5,stroke:#059669,stroke-width:1.5px,color:#064e3b
    classDef api fill:#fffbeb,stroke:#d97706,stroke-width:1.5px,color:#78350f
    classDef obs fill:#f5f3ff,stroke:#7c3aed,stroke-width:1.5px,color:#4c1d95
    classDef prod fill:#f8fafc,stroke:#64748b,stroke-width:1.5px,stroke-dasharray: 5 5,color:#334155

    subgraph client_lane ["Frontend (Browser UX Telemetry)"]
        app["Angular UI & BookingStore<br/>(CORRELATION_ID_CTX)"]:::fe
        int["Observability Interceptor<br/>(Route-Only Logs, Timings,<br/>finalize() Abort Tracking)"]:::obs
        err["Global Angular ErrorHandler"]:::obs
        fe_obs["Frontend ObservabilityService<br/>(PII Scrubber + TelemetrySink)"]:::obs
        app --> int --> fe_obs
        app --> err --> fe_obs
    end

    subgraph server_lane ["Backend (Authoritative Server Telemetry)"]
        api["Mock REST API (v1 MSW) /<br/>Production REST API"]:::api
        api_obs["Server Logger & Metrics<br/>(SLOs, Lock Time, 409s,<br/>Idempotent Replays)"]:::obs
        api --> api_obs
    end

    v1_sink["v1 Local Sink:<br/>Structured Console Logs +<br/>Dev Ring Buffer (200 events)"]:::obs
    prod_sink["Production Sink (Drop-In):<br/>OpenTelemetry Collector<br/>(Loki Logs · Prometheus Metrics ·<br/>Tempo / Grafana Traces)"]:::prod

    int <-->|"HTTP + X-Correlation-Id<br/>+ X-Idempotency-Replayed"| api
    fe_obs -->|"v1"| v1_sink
    api_obs -->|"v1"| v1_sink
    fe_obs -.->|"Prod RUM"| prod_sink
    api_obs -.->|"Prod Alerts & SLOs"| prod_sink
```

* **v1 Setup (Lightweight, Zero Extra Services):**

  * **Frontend:** One small `ObservabilityService` behind an `InjectionToken<TelemetrySink>`, connected to the functional HTTP interceptor and global `ErrorHandler`.

  * **Mock Backend:** MSW handlers log clean server-style events (including `409` conflict source and `X-Idempotency-Replayed: true`) using the exact same `X-Correlation-Id`.

  * Both write to the browser console and a small in-memory list (last 200 events in dev builds only) so reviewers can inspect live telemetry without setting up external servers.

* **Production Operations:**

  * Swap the `TelemetrySink` provider to send telemetry to an **OpenTelemetry Collector** (feeding Prometheus/Grafana dashboards, centralized logs, and traces).

  * Run automated read-only health checks (`GET /availability`) every few minutes per region, and give on-call engineers a quick troubleshooting rule:

    * **High `409` rate + normal latency** → real rush-hour demand (slots genuinely filling fast).

    * **High `409` or `5xx` rate + slow latency** → database lock pileup or sync lag (investigate DB health).

## 8. GenAI Collaboration in the Design Phase

This System Design Document was created through a **human-led, step-by-step collaboration** with GenAI (Gemini). Every major product rule, tech-stack choice, and v1/v2 boundary was directed and checked by the engineer—using AI to draft options, trace cross-section impacts, and run targeted error reviews.

### 8.1 How We Worked Together

1. **Building Section by Section:** Wrote the design from Section 1 through Section 9 in order so requirements, data contracts, flows, stack choices, and NFRs stayed aligned.

2. **Checking v1 vs. v2 Before Adding Features:** Tested new ideas (bay concurrency, weekly calendar grid, multi-service booking) against delivery risk and domain rules before committing them to v1.

3. **Reviewing Drafts for Bugs & Testing Visuals:** Questioned unnecessary layers, tested Mermaid diagrams directly in Mermaid Live Editor, and ran explicit error audits on Sections 4, 6, 7, and 8 before saving them.

4. **Keeping Language Clear:** Rewrote dense technical drafts in plain, direct language so both engineers and non-technical stakeholders can read the design easily.

### 8.2 Key Decisions & Human Pushback

| Design Area | Engineer Direction | What Needed Human Correction / Pushback | Final Decision in SDD |
| :--- | :--- | :--- | :--- |
| **Bay Capacity & Hours (`Sections 2 & 3`)** | Add max concurrent vehicles per `ServiceBay` and move `operatingHours` from `Dealership` to `ServiceBay`. | AI initially placed `operatingHours` on `Dealership`; engineer corrected it to bay-level hours and verified that concurrent bay capacity belonged in v1. | **Locked in v1:** `SERVICE_BAY` owns `maxConcurrentVehicles` ($\ge 1$) and per-day `operatingHours` (evaluated in `dealership.timezone`), checked via a sweep-line evaluator. |
| **Landing Page & Page 2 UX (`Sections 1, 3, 4`)** | Make **My Appointments** the landing page with a **Create Appointment** CTA, auto-navigate back with a success toast after booking, strictly gate `Dealership → ServiceBay → Technician`, and search dealerships **by name only**. | Caught duplicate `GET /appointments` refresh risk, browser Back-button trap after redirect, and missing dealership-local time fields on appointment cards. | **Locked in v1:** Landing page (`/`) + guarded 3-step wizard, `replaceUrl: true` + `MatSnackBar` toast on `201`, self-contained card payloads, and name-only dealership search. |
| **Architecture & Flow Audits (`Sections 2 & 4`)** | Questioned whether every layer in Section 2 was necessary, tested the Section 4 diagram in Mermaid Live Editor, and requested a full error review. | Engineer caught unreadable dark-mode colors via Mermaid Live Editor screenshot and pushed to simplify layers; audit caught 7 flow/layer gaps. | **Simplified & fixed:** `Mock REST API` is the sole caller of `Persistent Mock Store`, `Scheduling Engine` is 100% pure/stateless, and diagrams use dark/light-safe `rgba` fills. |
| **Tech Stack (`Section 5`)** | **Fixed choices:** Angular + TypeScript, Tailwind CSS + Angular Material, Signals + Services. Requested Mock BE and Testing recommendations. | Reviewed trade-offs (Material vs. Tailwind Preflight, custom grid vs. FullCalendar) before approving AI's recommendations (**MSW v2**, **Vitest + Material Harnesses**, **`date-fns`**). | **Standardized stack:** Angular (standalone/zoneless), Material + Tailwind, Signals + `HttpClient`, MSW v2, Vitest + Material Harnesses, and `date-fns` + `@date-fns/tz`. |
| **Weekly Calendar Grid & Multi-Service (`Sections 1, 3, 5, 9`)** | Proposed a 7-day weekly grid (opening–closing hours) showing bay/tech events and explored multi-service booking; asked what belongs in v1 vs. v2. | Balanced UX realism against Car User privacy (no customer PII on grid) and v1 delivery focus. | **Clean v1/v2 split:** v1 gets a custom `WeeklyScheduleGridComponent` with anonymized occupancy blocks and auto-derived `[startTime, endTime]`; multi-service + per-service technician scheduling moves to v2. |
| **NFR & Observability Audits (`Sections 6 & 7`)** | Directed a critical review of Sections 6 and 7 to find mistakes, then asked for simpler, easier-to-read wording. | Audit exposed 10 real bugs in AI's first draft (missing `isOwnBooking` caller ID, missing Postgres `btree_gist`, brittle `hashtext` lock, B-tree range index, frontend-only SLO alerts, query-string PII leaks, and missing multi-request correlation). | **Hardened & simplified:** Switched to `FOR UPDATE` bay row locks, partial GiST indexes, `X-Demo-Customer-Id` (v1) / JWT `sub` (prod), route-only logging, `CORRELATION_ID_CTX`, and separate Frontend UX vs. Backend SLO telemetry. |

### 8.3 Handoff to the Coding Phase

To prevent AI coding drift during implementation, `SYSTEM_DESIGN.md` serves as the single ground truth:

* **Shared TypeScript Contracts First:** Implement the exact Section 3.2 request/response interfaces once and share them across `SchedulerApiService`, `MSW v2` handlers, and the pure `Scheduling Engine`.

* **Test the Pure Engine Before Wiring UI:** Write Vitest unit tests for sweep-line bay capacity, technician exclusivity, qualification checks, and DST-safe `operatingHours` before building Page 2's weekly grid.

* **Strict v1 Boundary:** Do not pull v2 features (multi-service booking, advisor onboarding, manual `endTime` resizing, or bay specialization) into v1 code.

## 9. Future Roadmap (v2+)

* **Dealership Service Advisor Portal:**

  * Authenticated advisor workspace scoped to `dealershipId` with managed customer roster, quick customer/vehicle search, and inline customer/vehicle onboarding on Page 1.

  * **Rich Non-Anonymized Weekly Grid Cards:** Unlock customer, vehicle, and service details on the existing `WeeklyScheduleGridComponent` for authenticated Advisors.

  * **Manual Start/End Time Selection & Duration Overrides:** Allow Advisors to drag-resize `endTime` directly on the weekly grid for custom diagnostics or non-standard repairs.

* **Multi-Service Booking & Flexible Multi-Technician Scheduling:**

  * Allow users to select **multiple `ServiceType`s** in a single booking flow.

  * Allow assigning a **different qualified `Technician`** (and bay, if needed) for each selected service.

  * Allow users to choose **different time windows** for different services or **merge them into a single-day sequential visit**.

* **Bay Specialization & Multi-Bay Technicians:**

  * Add equipment/lift capability tags per `ServiceBay` (e.g., `EV_LIFT`, `ALIGNMENT_RACK`) and support technicians moving across multiple bays with inter-bay transit buffers and individual shift/break schedules.

* **Appointment Lifecycle & Production Operations:**

  * Add customer rescheduling and cancellation (`status: "CANCELLED"`), automated email/SMS reminders, OAuth 2.0 / OIDC login, and live PostgreSQL + OpenTelemetry Collector integration.