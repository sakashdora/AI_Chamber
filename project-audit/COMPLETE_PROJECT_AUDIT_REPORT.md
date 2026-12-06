# Urban Hyphae Smart Mycelium Chamber Ecosystem — Complete Technical Audit & Status Report

**Audit Date:** 2026-12-06  
**Project Name:** `mushroom3d-cloned` (Urban Hyphae Smart Mycelium Chamber Ecosystem)  
**Repository Root:** `c:\mushroom3D cloned`  
**Audit Scope:** Read-only inspection of current codebase, live dev servers (`:3001` Vite + `:4000` Express/WS), SQLite persistence (`data/chamber_ecosystem.db`), headless Chrome screenshots (`project-audit/screenshots/`), and automated/E2E logs (`project-audit/logs/`).

---

## Table of Contents
1. [Project Overview & Repository Inventory](#1-project-overview--repository-inventory)
2. [Technical Architecture](#2-technical-architecture)
3. [Feature Status Matrix](#3-feature-status-matrix)
4. [AI Integration Audit Report](#4-ai-integration-audit-report)
5. [Hardware & Raspberry Pi Integration Report](#5-hardware--raspberry-pi-integration-report)
6. [Data Flow & System Architecture Diagrams](#6-data-flow--system-architecture-diagrams)
7. [Bug, Quality & Technical Debt Report](#7-bug-quality--technical-debt-report)
8. [End-to-End Test & Verification Report](#8-end-to-end-test--verification-report)
9. [Final Summary & Next-Step Requirements](#9-final-summary--next-step-requirements)

---

## 1. Project Overview & Repository Inventory

### 1.1 Executive Summary

The repository implements a **two-application web ecosystem backed by a single shared Node.js/Express + WebSocket + SQLite server**:

1. **Application A — 3D Mycelium Chamber Monitoring** (`/chamber` and `/`, [src/components/ChamberMonitorApp.tsx](file:///c:/mushroom3D%20cloned/src/components/ChamberMonitorApp.tsx), [src/components/ChamberViewport3D.tsx](file:///c:/mushroom3D%20cloned/src/components/ChamberViewport3D.tsx)):  
   Interactive Three.js digital twin supporting 3 chamber geometries (`industrial_1642l`, `client_4x3_2ft`, `compact_polycarbonate`), a 7–10" touchscreen HMI modal ([src/components/TouchscreenHmiModal.tsx](file:///c:/mushroom3D%20cloned/src/components/TouchscreenHmiModal.tsx)), live WebSocket telemetry overlay, actuator status, and latest AI action explanation.
2. **Application B — AI Control & Intelligence Dashboard** (`/dashboard`, [src/dashboard/DashboardApp.tsx](file:///c:/mushroom3D%20cloned/src/dashboard/DashboardApp.tsx)):  
   Separate 10-page industrial control center covering AI Overview, Live Sensors, AI Intelligence, Automation & Controls, Production Management, Nutrition & Substrate, Contamination & Anomaly Detection, 8 Interactive Process Flowcharts, Hardware & Pi Management, and a Grounded AI Assistant.
3. **Shared Backend** ([server/app.ts](file:///c:/mushroom3D%20cloned/server/app.ts), [server/ecosystemManager.ts](file:///c:/mushroom3D%20cloned/server/ecosystemManager.ts), [server/db.ts](file:///c:/mushroom3D%20cloned/server/db.ts)):  
   Runs a 1 Hz physics simulation loop (in `simulation` mode), validates actuator commands through a deterministic safety engine ([server/safetyEngine.ts](file:///c:/mushroom3D%20cloned/server/safetyEngine.ts)), persists telemetry and audit logs in SQLite (`node:sqlite`), routes AI inference via [server/aiOrchestrator.ts](file:///c:/mushroom3D%20cloned/server/aiOrchestrator.ts), and provides a Raspberry Pi ingestion boundary ([server/hardwareBridge.ts](file:///c:/mushroom3D%20cloned/server/hardwareBridge.ts), [edge/raspberry_pi_agent.py](file:///c:/mushroom3D%20cloned/edge/raspberry_pi_agent.py)).

**Honest Readiness Assessment:**  
- **Software / Demo Ecosystem:** Functional end-to-end in **Simulation / Digital Twin Mode** with live WebSocket synchronization between Application A and Application B, SQLite persistence, RBAC auth, safety interlocks, and verified Groq + deterministic fallback AI analysis.
- **Physical Hardware Connection:** **Not connected.** No physical Raspberry Pi, sensors, relays, or MQTT broker are wired or verified in this environment; `edge/raspberry_pi_agent.py` is an uncommissioned template with `HARDWARE_PIN_MAP` values set to `None`.

### 1.2 Repository Folder & File Inventory

```text
c:\mushroom3D cloned\
├── .env / .env.example                 # Backend environment config (API keys, auth, MQTT, Pi secret)
├── .gitignore                          # Excludes node_modules, dist, data, .env, *.db*
├── package.json                        # Scripts (dev, start, build, lint, test) & dependencies
├── tsconfig.json                       # TypeScript ES2022 bundler config (noEmit)
├── vite.config.ts                      # Multi-entry build (index, chamber, dashboard) + /api & /ws proxy
├── index.html / chamber.html           # Application A HTML entrypoints
├── dashboard.html                      # Application B HTML entrypoint
├── scripts/dev.mjs                     # Spawns tsx server/index.ts + vite dev server
├── server/
│   ├── index.ts                        # HTTP/WS server bootstrap (port 4000)
│   ├── app.ts                          # Express REST API, WS /ws & /ws/pi, static production serving
│   ├── db.ts                           # SQLite WAL schema & repositories (node:sqlite)
│   ├── ecosystemManager.ts             # Single Source of Truth state loop, scenarios, AI & DB sync
│   ├── aiOrchestrator.ts               # Multi-provider AI routing (Groq, xAI Grok, NIM, Custom, Local)
│   ├── safetyEngine.ts                 # Deterministic interlocks, E-Stop, bounds, nutrient gating
│   ├── hardwareBridge.ts               # SimulatedHardwareAdapter & RaspberryPiHardwareAdapter
│   ├── security.ts                     # HMAC-SHA256 tokens, RBAC middleware, rate limiter, Pi secret
│   └── ecosystem.test.ts               # Backend integration tests (RBAC, E-Stop, AI, Pi offline/online)
├── edge/
│   └── raspberry_pi_agent.py           # Uncommissioned Raspberry Pi REST/GPIO edge template
├── docs/
│   ├── ARCHITECTURE_AND_HARDWARE.md    # Architecture & commissioning reference
│   └── CLIENT_DEMO_GUIDE.md            # 12-step client demonstration script
├── data/
│   └── chamber_ecosystem.db            # Live SQLite database (WAL mode)
├── src/
│   ├── App.tsx / main.tsx              # Application A root (ChamberProvider -> ChamberMonitorApp)
│   ├── api/ecosystemClient.ts          # Shared WebSocket + REST React hook & auth client
│   ├── context/ChamberContext.tsx      # Dual-mode context (Backend WS synced + local fallback)
│   ├── types/chamber.ts                # Shared TypeScript contracts
│   ├── hardware/                       # Legacy client-side REST polling adapter (iotAdapter.ts)
│   ├── simulation/                     # Physics engine, species targets, anomaly, vision, tests
│   ├── scene/                          # Three.js chamber geometry, mycelium mats, studio, textures
│   ├── components/                     # ChamberMonitorApp, ChamberViewport3D, TouchscreenHmiModal, etc.
│   └── dashboard/                      # Application B (DashboardApp, AiPages, ProductionPages, Flowcharts)
└── project-audit/                      # Audit reports, screenshots/, and logs/
```

### 1.3 Summary of Completion State

| Area | Status | Evidence |
|---|---|---|
| Shared Express + WS + SQLite Backend | **Completed** | [server/app.ts](file:///c:/mushroom3D%20cloned/server/app.ts), [server/db.ts](file:///c:/mushroom3D%20cloned/server/db.ts) |
| Application A (3D Chamber Monitoring) | **Completed (Synced)** | [src/components/ChamberMonitorApp.tsx](file:///c:/mushroom3D%20cloned/src/components/ChamberMonitorApp.tsx), `screenshots/01_main_3d_chamber.png` |
| Application B (10-Page AI Dashboard) | **Completed** | [src/dashboard/DashboardApp.tsx](file:///c:/mushroom3D%20cloned/src/dashboard/DashboardApp.tsx), `screenshots/02..10` |
| AI Orchestration (Groq + Fallback) | **Completed (Groq key hits TPD rate limit under heavy usage)** | [server/aiOrchestrator.ts](file:///c:/mushroom3D%20cloned/server/aiOrchestrator.ts), `logs/e2e_workflow_log.json` |
| AI Orchestration (xAI Grok, NVIDIA NIM, Custom) | **Implemented in Code, Unconfigured** | Keys empty in `.env`; untested against live endpoints |
| Safety Validation & E-Stop | **Completed & Tested** | [server/safetyEngine.ts](file:///c:/mushroom3D%20cloned/server/safetyEngine.ts), [server/ecosystem.test.ts](file:///c:/mushroom3D%20cloned/server/ecosystem.test.ts) |
| Nutrition & Substrate Module | **Completed (Simulated / Human-Approved)** | [src/dashboard/ProductionPages.tsx](file:///c:/mushroom3D%20cloned/src/dashboard/ProductionPages.tsx) |
| Raspberry Pi Physical Integration | **Partially Implemented (Bridge Ready, Hardware Unconnected)** | [server/hardwareBridge.ts](file:///c:/mushroom3D%20cloned/server/hardwareBridge.ts), [edge/raspberry_pi_agent.py](file:///c:/mushroom3D%20cloned/edge/raspberry_pi_agent.py) |
| Mobile Responsiveness | **Partially Completed (Layout Issues Found)** | `screenshots/11_mobile_responsive_dashboard.png`, `11b_mobile_responsive_chamber.png` |
| Production Deployment Config (TLS/Nginx/Docker/Subdomain DNS) | **Missing / Basic Express Static Only** | Hostname check in [server/app.ts](file:///c:/mushroom3D%20cloned/server/app.ts#L454-L470); no Dockerfile/reverse-proxy config |

---

## 2. Technical Architecture

### 2.1 Frontend Architecture

The project builds **two separate React 19 + TypeScript entrypoints** using Vite `8.4.0` ([vite.config.ts](file:///c:/mushroom3D%20cloned/vite.config.ts)):

#### Application A — 3D Mycelium Chamber Monitoring
- **Entrypoints:** [index.html](file:///c:/mushroom3D%20cloned/index.html) / [chamber.html](file:///c:/mushroom3D%20cloned/chamber.html) → [src/main.tsx](file:///c:/mushroom3D%20cloned/src/main.tsx) → [src/App.tsx](file:///c:/mushroom3D%20cloned/src/App.tsx) → [src/components/ChamberMonitorApp.tsx](file:///c:/mushroom3D%20cloned/src/components/ChamberMonitorApp.tsx).
- **State Provider:** [src/context/ChamberContext.tsx](file:///c:/mushroom3D%20cloned/src/context/ChamberContext.tsx) wraps [useEcosystemClient](file:///c:/mushroom3D%20cloned/src/api/ecosystemClient.ts) (`WebSocket` `/ws` + REST `/api/*`). When a backend snapshot is received, the local browser simulation `setInterval` pauses (`if (backendActiveRef.current) return;`) and `effectiveState` mirrors `eco.snapshot.simulationState`, while local UI state (`selectedObject3D`, `cameraPreset`) stays local in `localViewport`.
- **3D Rendering:** Three.js `0.187.0` + GSAP `3.15.1` in [src/components/ChamberViewport3D.tsx](file:///c:/mushroom3D%20cloned/src/components/ChamberViewport3D.tsx) and `src/scene/*`. Supports OrbitControls, Cutaway, Explode, telescopic tray slide-out, animated door swing, mist points, brass micro-sprinklers, 1-shot spray sweep, thermal plumes, volumetric 660 nm red / 254 nm UV-C rays, airflow arrows, and live 1 Hz canvas HMI texture updates.

#### Application B — AI Control & Intelligence Dashboard
- **Entrypoint:** [dashboard.html](file:///c:/mushroom3D%20cloned/dashboard.html) → [src/dashboard/main.tsx](file:///c:/mushroom3D%20cloned/src/dashboard/main.tsx) → [src/dashboard/DashboardApp.tsx](file:///c:/mushroom3D%20cloned/src/dashboard/DashboardApp.tsx).
- **Pages (10):** `AI Overview`, `Live Sensors`, `AI Intelligence`, `Automation & Controls`, `Production`, `Nutrition & Substrate`, `Contamination & Risk`, `Process Flowcharts`, `Hardware & Pi`, `AI Assistant`.
- **Charting & Styling:** Recharts `3.11.0` (`AreaChart`) and custom CSS variables supporting `dark` / `light` industrial themes ([src/dashboard/dashboardApp.css](file:///c:/mushroom3D%20cloned/src/dashboard/dashboardApp.css)).
- **Dev Routing:** [vite.config.ts](file:///c:/mushroom3D%20cloned/vite.config.ts#L10-L24) rewrites `/dashboard` → `/dashboard.html` and `/chamber` → `/chamber.html`, and proxies `/api` (`http://127.0.0.1:4000`) and `/ws` (`ws://127.0.0.1:4000`).

### 2.2 Backend Architecture ([server/](file:///c:/mushroom3D%20cloned/server/))

- **Runtime:** Express `4.21.2` + `ws` + built-in Node `24.22.3` `node:sqlite` (`DatabaseSync`), launched via `tsx server/index.ts` on `0.0.0.0:4000`.
- **Central State Engine:** `EcosystemManager` ([server/ecosystemManager.ts](file:///c:/mushroom3D%20cloned/server/ecosystemManager.ts)):
  - Runs a `1000 ms` `setInterval` (`onTick()`).
  - In `simulation` mode, steps climate physics via `stepManagedChamber()` ([src/simulation/automation.ts](file:///c:/mushroom3D%20cloned/src/simulation/automation.ts)), evaluates rules (`evaluateContaminationAndEnvRisk`), scores Gaussian anomalies (`detectAnomaly`), records 3-second telemetry points, persists state every 5 seconds, and broadcasts `EcosystemSnapshot` over WebSocket `/ws`.
  - Caches `aiDecisionLogs`, `commandHistory`, `nutrientInventory`, `feedingHistory`, `feedingSchedules`, and `auditLogs` in memory to avoid per-second SQLite reads.
- **Safety Layer:** `validateControlPatch()` and `validateNutrientDispense()` in [server/safetyEngine.ts](file:///c:/mushroom3D%20cloned/server/safetyEngine.ts) gate every manual and AI-proposed actuator change.

### 2.3 Database Structure ([server/db.ts](file:///c:/mushroom3D%20cloned/server/db.ts))

SQLite WAL database at `data/chamber_ecosystem.db` containing **9 tables**:

| Table | Primary Key | Retention / Notes |
|---|---|---|
| `state_kv` | `key` | Stores `simulation_state` (~98 KB JSON) & `ecosystem_flags` |
| `telemetry_samples` | `id` (AUTOINCREMENT) | Rolling cap of last `2,500` rows (`source`, `device_id`, sensors) |
| `ai_decision_logs` | `id` | Rolling cap of last `500` rows (`provider`, `model`, `payload_json`) |
| `command_history` | `id` | Rolling cap of last `500` rows (`actor`, `role`, `status`, `payload_json`) |
| `nutrient_inventory` | `id` | Seeded with 5 default items; updated on dispense/inventory edit |
| `feeding_history` | `id` | Human-approved feeding records with pre-dose pH/moisture |
| `feeding_schedules` | `id` | Seeded with 3 stage feeding schedule entries |
| `audit_logs` | `id` | Rolling cap of last `500` rows (`action`, `target`, `outcome`) |
| `sensor_registry` | `id` | Defined in schema (`upsertSensorRegistry` / `listSensorRegistry` — **unused**; sensors are built dynamically in `hardwareBridge.ts`) |

### 2.4 Real-Time Communication

- **Frontend Sync (`/ws`):** Implemented with `ws.WebSocketServer` in [server/app.ts](file:///c:/mushroom3D%20cloned/server/app.ts#L483-L520). Sends initial `snapshot` on connect, pushes updates on ticks and mutations, enforces `1 MB` `bufferedAmount` backpressure disconnect, and runs a `30s` `ping`/`pong` heartbeat. Clients reconnect with exponential backoff in [src/api/ecosystemClient.ts](file:///c:/mushroom3D%20cloned/src/api/ecosystemClient.ts#L76-L108).
- **Edge Device WebSocket (`/ws/pi`):** Authenticated via `x-pi-secret` header; accepts `{ type: 'telemetry' | 'ack', payload }`.
- **MQTT Client:** Optional `mqtt` subscriber/publisher in [server/hardwareBridge.ts](file:///c:/mushroom3D%20cloned/server/hardwareBridge.ts#L314-L353), active only when `MQTT_BROKER_URL` is configured in `.env`.

### 2.5 Authentication & Security ([server/security.ts](file:///c:/mushroom3D%20cloned/server/security.ts))

- **Session Auth:** `POST /api/auth/login` issues HMAC-SHA256 signed bearer tokens (`12h` TTL) stored in browser `sessionStorage`.
- **Credentials Source:** `DEMO_ADMIN_USER`/`PASS` and `DEMO_OPERATOR_USER`/`PASS` from `.env` (with fallback defaults `'admin'/'admin123'` and `'operator'/'operator123'` if `.env` omits them, plus hardcoded `'viewer'/'viewer123'`).
- **RBAC:** `requireRole('operator')` protects controls, scenarios, AI analyze, batches, feeding dispense, inspections, and alerts. `requireRole('administrator')` protects E-Stop reset, mode switching, AI provider switching, and stage target edits.
- **Rate Limiting & Headers:** General `/api` limit (`300 req / 60s`), AI endpoints (`30 req / 60s`), `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`.
- **Device Auth:** `verifyRaspberryPiSecret` uses `crypto.timingSafeEqual` against `PI_SHARED_SECRET`.

### 2.6 Deployment Configuration

- **Development:** `npm run dev` executes [scripts/dev.mjs](file:///c:/mushroom3D%20cloned/scripts/dev.mjs) (backend `:4000` + Vite `:3000`/`3001`).
- **Production Build:** `npm run build` outputs `dist/index.html`, `dist/chamber.html`, and `dist/dashboard.html`. `npm start` runs Express serving both apps by path (`/chamber`, `/dashboard`) or subdomain (`Host` starting with `dashboard.` vs `chamber.`).
- **Missing Production Infrastructure:** No Dockerfile, systemd unit, HTTPS/TLS termination, Nginx/Caddy config, or automated DB migration tool exists.

---

## 3. Feature Status Matrix

**Classification Legend:**
- `REAL HARDWARE CONNECTED` — Live physical hardware verified
- `LIVE BACKEND INTEGRATION` — Real Express API + WebSocket sync
- `API INTEGRATION` — External HTTP API call implemented
- `DATABASE CONNECTED` — Persisted & queried in SQLite (`data/chamber_ecosystem.db`)
- `SIMULATED DATA` — Driven by physics/synthetic simulation engine
- `STATIC FRONTEND` — Hardcoded/declarative UI without backend storage
- `PLACEHOLDER` — Stub or template awaiting commissioning
- `NOT IMPLEMENTED` — Absent

### 3.1 Core Verification Checklist (A–L)

| # | Feature | Classification | Code Reference & Verification Notes |
|---|---|---|---|
| **A** | **Sensor data reaches backend** | `LIVE BACKEND INTEGRATION` + `DATABASE CONNECTED` + `SIMULATED DATA` | In demo mode, `EcosystemManager.onTick()` steps physics and writes `telemetry_samples` every 3s. In `real_device` mode, `POST /api/hardware/telemetry` & `/ws/pi` validate packets (`validateLiveTelemetryPacket`) and persist to SQLite (verified in `server/ecosystem.test.ts`). |
| **B** | **AI analyzes sensor data** | `API INTEGRATION` + `LIVE BACKEND INTEGRATION` | `AiOrchestrator.analyzeEnvironment()` ([server/aiOrchestrator.ts](file:///c:/mushroom3D%20cloned/server/aiOrchestrator.ts#L298)) sends current sensors, target range, alerts, and 30s physics forecast to Groq (`openai/gpt-oss-120b`), falling back to `local_deterministic` on error/HTTP 429. |
| **C** | **AI generates decisions from actual input** | `API INTEGRATION` + `LIVE BACKEND INTEGRATION` | Verified in live test (`AI_DECISION_0` from Groq and `e2e_workflow_log.json` fallback) reacting to `humidity: 68%` vs `target: 90%`. |
| **D** | **Control engine validates AI recommendations** | `LIVE BACKEND INTEGRATION` | `applyControlCommand()` calls `validateControlPatch()` ([server/safetyEngine.ts](file:///c:/mushroom3D%20cloned/server/safetyEngine.ts#L34)) checking E-Stop, hardware online status, operating bounds, door interlocks, and dry-run water/pan levels before actuation. |
| **E** | **Commands reach Raspberry Pi** | `PLACEHOLDER` (Bridge Ready, No Physical Pi) | `RaspberryPiHardwareAdapter.sendCommand()` ([server/hardwareBridge.ts](file:///c:/mushroom3D%20cloned/server/hardwareBridge.ts#L397)) publishes to MQTT if `MQTT_BROKER_URL` is set, or queues `SENT` for HTTP/WS Pi polling. **No physical Pi is connected;** `edge/raspberry_pi_agent.py` lacks an active command poll loop. |
| **F** | **Raspberry Pi acknowledges commands** | `LIVE BACKEND INTEGRATION` (Backend Endpoint) / `SIMULATED DATA` (Demo) | `POST /api/hardware/ack` and `/ws/pi` (`ack`) resolve pending command promises and update `command_history`. In simulation mode, `SimulatedHardwareAdapter` returns immediate `SIMULATED_ACK`. |
| **G** | **3D Chamber & AI Dashboard synchronize** | `LIVE BACKEND INTEGRATION` | Both `/chamber` and `/dashboard` subscribe to `ws://.../ws` via `useEcosystemClient`. Verified in `e2e_01`–`e2e_04` screenshots and `ecosystem.test.ts`. |
| **H** | **Humidity, temp & ventilation 3D animations connected to state** | `LIVE BACKEND INTEGRATION` + `SIMULATED DATA` | `ChamberViewport3D.tsx` drives mist points (`ultrasonicHumidifierOn` / `mistingOn`), thermal plumes (`heatingOn` / `coolingOn`), fan blade rotation (`hepaBlowerOn`, `exhaustFanOn`, `circulationFansOn`), and airflow streamlines from `state.controls` & `state.environment`. |
| **I** | **Nutrition management implementation** | `LIVE BACKEND INTEGRATION` + `DATABASE CONNECTED` | Inventory, schedules, and feeding history persist in SQLite. `POST /api/nutrition/dispense` enforces `validateNutrientDispense()` (blocks AI-only or unapproved dispensing), deducts stock, activates `feedingPumpOn`, and logs `feeding_history`. |
| **J** | **Production stages connected to system data** | `LIVE BACKEND INTEGRATION` + `DATABASE CONNECTED` | Active batch stage targets (`speciesProfiles` in `state_kv`) control automated temperature/RH/CO₂ targets, AI prompts, and 3D mycelium tray mat textures. |
| **K** | **AI decisions stored in database** | `DATABASE CONNECTED` | Stored in `ai_decision_logs` SQLite table (`insertAiDecision` / `listAiDecisions`, rolling 500-row cap). |
| **L** | **Offline hardware & sensor failure handling** | `LIVE BACKEND INTEGRATION` | `RaspberryPiHardwareAdapter` enforces `12_000 ms` timeout (`HARDWARE_TIMEOUT_MS`), sets `connectionStatus = 'STALE' | 'OFFLINE'`, preserves `lastValidPacketAt`, blocks commands (`409`), and forces AI Assistant to refuse live readings (verified in `ecosystem.test.ts`). |

### 3.2 Dashboard Pages & Components Audit

| Page / Component | Classification | Notes |
|---|---|---|
| 1. AI Overview ([DashboardApp.tsx](file:///c:/mushroom3D%20cloned/src/dashboard/DashboardApp.tsx#L280)) | `LIVE BACKEND INTEGRATION` | Live KPIs, Recharts trend, latest AI decision, scenario runner (`02_ai_dashboard_overview.png`) |
| 2. Live Sensor Monitoring ([DashboardApp.tsx](file:///c:/mushroom3D%20cloned/src/dashboard/DashboardApp.tsx#L397)) | `LIVE BACKEND INTEGRATION` | Dual Recharts charts, CSV export, per-shelf microclimate table (`03_sensor_monitoring.png`) |
| 3. AI Intelligence Center ([AiPages.tsx](file:///c:/mushroom3D%20cloned/src/dashboard/AiPages.tsx#L25)) | `LIVE BACKEND INTEGRATION` + `API INTEGRATION` | Provider switcher, anomaly drivers, full SQLite AI decision table (`04_ai_intelligence.png`) |
| 4. Automation & Controls ([AiPages.tsx](file:///c:/mushroom3D%20cloned/src/dashboard/AiPages.tsx#L222)) | `LIVE BACKEND INTEGRATION` | 12 actuator toggles, setpoints, E-Stop, command ack table (`05_automation_controls.png`) |
| 5. Production Management ([ProductionPages.tsx](file:///c:/mushroom3D%20cloned/src/dashboard/ProductionPages.tsx#L30)) | `LIVE BACKEND INTEGRATION` + `DATABASE CONNECTED` | Batch CRUD, scrubber, playback, harvest, stage target editor (`06_production_management.png`) |
| 6. Nutrition & Substrate ([ProductionPages.tsx](file:///c:/mushroom3D%20cloned/src/dashboard/ProductionPages.tsx#L340)) | `LIVE BACKEND INTEGRATION` + `DATABASE CONNECTED` | Inventory, schedules, human-approved dispense gate, history (`07_nutrition_management.png`) |
| 7. Contamination & Anomaly ([ProductionPages.tsx](file:///c:/mushroom3D%20cloned/src/dashboard/ProductionPages.tsx#L533)) | `LIVE BACKEND INTEGRATION` + `SIMULATED DATA` | Local pixel vision model (`visionModel.ts`), human-verified inspection gate, alerts (`07b_contamination_risk.png`) |
| 8. Workflow & Process Flowcharts ([FlowchartsPage.tsx](file:///c:/mushroom3D%20cloned/src/dashboard/FlowchartsPage.tsx)) | `STATIC FRONTEND` + Live State Highlight | 8 interactive workflows with I/O/Decision/Output/Feedback/Error node specs (`09_flowcharts_architecture.png`) |
| 9. Hardware & Device Management ([AiPages.tsx](file:///c:/mushroom3D%20cloned/src/dashboard/AiPages.tsx#L540)) | `LIVE BACKEND INTEGRATION` + `SIMULATED DATA` | Sensor/actuator registry; `sensor_registry` DB table unused (`08_hardware_management.png`) |
| 10. AI Assistant ([AiPages.tsx](file:///c:/mushroom3D%20cloned/src/dashboard/AiPages.tsx#L698)) | `API INTEGRATION` + `LIVE BACKEND INTEGRATION` | Grounded Q&A via Groq (`openai/gpt-oss-120b`) + local rule fallback (`10_ai_assistant.png`) |
| Legacy Operations Dashboard ([ChamberDashboard.tsx](file:///c:/mushroom3D%20cloned/src/components/ChamberDashboard.tsx)) | `LIVE BACKEND INTEGRATION` (Unused by default) | Preserved in `src/components/` but replaced by `ChamberMonitorApp` in `App.tsx` |

---

## 4. AI Integration Audit Report

**Audited Files:** [server/aiOrchestrator.ts](file:///c:/mushroom3D%20cloned/server/aiOrchestrator.ts), [server/ecosystemManager.ts](file:///c:/mushroom3D%20cloned/server/ecosystemManager.ts), [server/safetyEngine.ts](file:///c:/mushroom3D%20cloned/server/safetyEngine.ts), [src/simulation/chamberModel.ts](file:///c:/mushroom3D%20cloned/src/simulation/chamberModel.ts), [src/simulation/visionModel.ts](file:///c:/mushroom3D%20cloned/src/simulation/visionModel.ts).

### 4.1 Configured Providers & Endpoints

| Provider ID | Model Configured | API Endpoint | Status in `.env` | Notes |
|---|---|---|---|---|
| `groq` (Active Default) | `openai/gpt-oss-120b` | `https://api.groq.com/openai/v1/chat/completions` | **Configured (`GROQ_API_KEY` set)** | Verified live HTTP 200 responses earlier; hit Groq `200k TPD` daily rate limit (`HTTP 429`) during later audit run. |
| `xai_grok` | `grok-3-mini` | `https://api.x.ai/v1/chat/completions` | **Unconfigured** (`XAI_API_KEY` empty) | Code path implemented via OpenAI-compatible client; not tested live without key. |
| `nvidia_nim` | `meta/llama-3.1-70b-instruct` | `https://integrate.api.nvidia.com/v1/chat/completions` | **Unconfigured** (`NVIDIA_NIM_API_KEY` empty) | Code path implemented; not tested live without key. |
| `custom` | `custom-mycelium-v1` | `CUSTOM_AI_BASE_URL` + `/chat/completions` | **Unconfigured** | Code path implemented; not tested live. |
| `local_deterministic` | `gaussian-physics-rules-v1` | In-process TypeScript | **Always Active (Fallback)** | Uses `detectAnomaly()` + deterministic stage thresholds. |

*(Security check: All API keys reside solely in backend `.env` and `process.env`. Zero keys are sent to `/api/ecosystem/state` or Vite client bundles.)*

### 4.2 Grounding, Data Flow & Prompt Audit

- **Does the AI receive real sensor data?** **Yes.** `analyzeEnvironment()` ([server/aiOrchestrator.ts:310-370](file:///c:/mushroom3D%20cloned/server/aiOrchestrator.ts#L310-L370)) constructs `groundedContext` directly from `state.environment`, `state.hygiene`, `state.controls`, `state.alerts`, and `forecastChamber()` (`30s` physics projection).
- **Does the AI use production-stage information?** **Yes.** `activeBatch` (`id`, `name`, `speciesId`, `growthProgressPct`, `stageNumber`, `stageName`, `contaminationStatus`) and `targetRange` (`tempTarget/Min/Max`, `humidityTarget/Min/Max`, `co2Target/Max`, `pressureDiffMinPa`) are passed into both `analyzeEnvironment()` and `answerChamberQuestion()`.
- **Are responses generated by an actual model or hardcoded?**
  - When `groq` has available quota, responses are generated by `openai/gpt-oss-120b` via live `fetch()` (`14s` abort timeout, `temperature: 0.15`, `max_tokens: 1400`).
  - When `groq` is unconfigured, times out, or returns `HTTP 429` (observed in `project-audit/logs/e2e_workflow_log.json`), `analyzeEnvironment()` catches the error, records `lastError` on `aiProvidersStatus`, and returns `deterministicAnalysis()`, while `answerChamberQuestion()` returns keyword-matched grounded telemetry (`grounded-rule-responder-v1`).
- **Are AI decisions validated before actuation?** **Yes.** `analyzeEnvironment()` whitelists `proposedAction.actuator` to 7 climate/airflow booleans (excluding `feedingPumpOn` and `uvCavitySanitizeOn`), and `EcosystemManager.runAiDecisionCycle()` routes proposals through `applyControlCommand()` → `validateControlPatch()` ([server/safetyEngine.ts:34](file:///c:/mushroom3D%20cloned/server/safetyEngine.ts#L34)).
- **Offline Anti-Hallucination Guard:** In `real_device` mode when `hardwareStatus.connectionStatus !== 'ONLINE'`, `answerChamberQuestion()` ([server/aiOrchestrator.ts:466-477](file:///c:/mushroom3D%20cloned/server/aiOrchestrator.ts#L466-L477)) short-circuits before calling any LLM and explicitly reports `OFFLINE` with `lastValidPacketAt`.

### 4.3 Auxiliary Local ML Models (Non-LLM)

1. **Environmental Anomaly Detector** ([src/simulation/chamberModel.ts](file:///c:/mushroom3D%20cloned/src/simulation/chamberModel.ts)): Fits a 5-feature diagonal Gaussian (`ANOMALY_TRAINING_COUNT = 192` synthetic samples, `98th` percentile calibration cutoff = `3.19`) on temperature, humidity, CO₂ excess, pressure drop, and HEPA ΔP residuals. Advisory only.
2. **Tray Vision Pixel Classifier** ([src/simulation/visionModel.ts](file:///c:/mushroom3D%20cloned/src/simulation/visionModel.ts)): Fits 3 RGB-derived color Gaussians (`720` synthetic pixels) to segment pale growth vs. substrate vs. unusual green patches locally in browser `<canvas>`. Never confirms biological contamination autonomously.

### 4.4 Key AI Findings & Risks

1. **Groq Daily Token Quota Exhaustion (`HTTP 429`):** `openai/gpt-oss-120b` has a `200,000` TPD limit on the current Groq tier (`logs/e2e_workflow_log.json:174`). Extended unattended runs exhaust TPD and cause silent fallback to `local_deterministic`.
2. **JSON Parsing Workaround for Groq:** `aiOrchestrator.ts:169` disables `response_format: { type: 'json_object' }` for `provider === 'groq'` because `openai/gpt-oss-120b` failed Groq's server-side `json_validate_failed` check; instead it extracts `{...}` via string slicing.
3. **Unverified External Providers:** `xai_grok`, `nvidia_nim`, and `custom` are structurally implemented but untested against live APIs because keys/URLs were not supplied.

---

## 5. Hardware & Raspberry Pi Integration Report

**Audited Files:** [server/hardwareBridge.ts](file:///c:/mushroom3D%20cloned/server/hardwareBridge.ts), [edge/raspberry_pi_agent.py](file:///c:/mushroom3D%20cloned/edge/raspberry_pi_agent.py), [src/hardware/iotAdapter.ts](file:///c:/mushroom3D%20cloned/src/hardware/iotAdapter.ts), [src/hardware/useDeviceTelemetry.ts](file:///c:/mushroom3D%20cloned/src/hardware/useDeviceTelemetry.ts).

### 5.1 Current Hardware Status
- **Physical Raspberry Pi Connected:** **No.**
- **Active Adapter:** `SimulatedHardwareAdapter` (`SIM-PI-CHAMBER-01`, `mode: 'simulation'`).
- **Physical GPIO/I2C Pin Mapping:** **Unconfigured (`None`)** in [edge/raspberry_pi_agent.py](file:///c:/mushroom3D%20cloned/edge/raspberry_pi_agent.py#L29-L38) to avoid assuming undocumented wiring.

### 5.2 Backend Hardware Bridge ([server/hardwareBridge.ts](file:///c:/mushroom3D%20cloned/server/hardwareBridge.ts))
- **`SimulatedHardwareAdapter`:** Returns immediate `ACKED` (`SIMULATED_ACK`) and marks sensors/actuators `SIMULATED` (or `INTERLOCKED`).
- **`RaspberryPiHardwareAdapter`:** Active when `operatingMode === 'real_device'`.
  - **Ingestion Paths:** `POST /api/hardware/telemetry` & `POST /api/hardware/ack` (`x-pi-secret`), WebSocket `/ws/pi`, and optional MQTT (`MQTT_BROKER_URL`).
  - **Validation (`validateLiveTelemetryPacket`):** Requires `source === 'LIVE_DEVICE'`, `quality === 'ok' | 'degraded'`, `deviceId`, ISO-8601 `timestamp`, boolean `doorClosed`, and bounded numeric ranges; rejects out-of-order timestamps and packets older than `12_000 ms` (`HARDWARE_TIMEOUT_MS`).
  - **Offline & Stale Detection:** Transitions `connectionStatus` to `'STALE'` / `'OFFLINE'` after `12_000 ms` without valid data, sets `dataSourceTag = 'OFFLINE_LAST_KNOWN'`, preserves `lastValidPacketAt`, and blocks control commands (`409`).

### 5.3 Sensor & Actuator Mapping Inventory

| Component | Spec Referenced in Code | Current Mode Binding | Physical Commissioning Gap |
|---|---|---|---|
| Temp / RH Array | `SHT35` / `SHT45` | `environment.temperature`, `environment.humidity` | I2C driver not implemented in `raspberry_pi_agent.py` |
| CO₂ Sensor | `SCD30` / `SCD41` | `environment.co2` | I2C driver not implemented |
| Differential Pressure | `SDP810` / `Magnehelic` | `environment.pressureDiffPa`, `environment.hepaFilterDpPa` | I2C / ADC driver not implemented |
| Door Sensor | Magnetic Reed Switch | `hygiene.doorOpen` | GPIO pin `None` |
| Water Tank Level | Ultrasonic / Float | `environment.waterTankLevelPct` | Analog/UART driver not implemented |
| Substrate Probe | `NPK + pH` Probe | `substrateMoisture`, `nitrogenMgKg`, `phosphorusMgKg`, `potassiumMgKg`, `substratePh` | RS-485/Modbus driver not implemented |
| Relays / PWM Actuators (10) | Humidifier, Heat, Cool, Exhaust, HEPA Blower, Circ Fans, Sprinklers, Feeding Pump, UV-C Air, UV-C Cavity | `controls.*` (`CH-01`..`CH-08`, `PWM-01`..`PWM-02`) | `apply_actuators()` in `raspberry_pi_agent.py` returns `accepted: False` safely until GPIO pins are mapped |

### 5.4 Integration Gaps Identified
1. **`edge/raspberry_pi_agent.py` is one-way + unimplemented:** `run_edge_loop()` only posts telemetry when `read_sensors()` is implemented; it does **not** connect to `/ws/pi` or MQTT to receive outbound commands, and `server/app.ts` exposes no REST `GET /api/hardware/commands` poll route for non-MQTT deployments.
2. **`sensor_registry` SQLite table unused:** Defined in `server/db.ts:127`, but `hardwareBridge.ts` reconstructs static metadata via `buildDefaultSensors()`.
3. **Legacy frontend adapter mismatch:** `src/hardware/iotAdapter.ts` & `useDeviceTelemetry.ts` are bypassed when connected to the shared backend.

---

## 6. Data Flow & System Architecture Diagrams

*(All diagrams reflect the actual implemented code paths.)*

### 6.1 Sensor → Edge / Simulator → Backend → AI → Safety → Actuator

```mermaid
flowchart TD
  S["Sensors (Simulated Physics or Pi Packet)"] -->|"1 Hz tick or POST /api/hardware/telemetry"| B["EcosystemManager (server/ecosystemManager.ts)"]
  B -->|"validateLiveTelemetryPacket (12s window)"| H{"Mode & Online?"}
  H -->|"OFFLINE / STALE"| OFF["Mark OFFLINE_LAST_KNOWN + Block Commands"]
  H -->|"SIMULATED or ONLINE"| DB["SQLite WAL (data/chamber_ecosystem.db)"]
  B -->|"30s forecast + readings + stage"| AI["AiOrchestrator (Groq openai/gpt-oss-120b)"]
  AI -->|"Timeout / HTTP 429"| FB["local_deterministic Fallback"]
  AI -->|"proposedAction (whitelisted actuator)"| SE["SafetyEngine.validateControlPatch"]
  FB -->|"proposedAction"| SE
  SE -->|"Blocked (E-Stop / Door / Dry-Run / Bounds)"| REJ["command_history: REJECTED + audit_logs"]
  SE -->|"Approved Patch"| AD{"HardwareAdapter"}
  AD -->|"simulation"| SIM["SimulatedHardwareAdapter (Immediate SIMULATED_ACK)"]
  AD -->|"real_device + MQTT_BROKER_URL"| PI["RaspberryPiHardwareAdapter -> MQTT commands"]
  SIM --> LOG["ai_decision_logs + command_history + WS /ws Broadcast"]
  PI -->|"MQTT ack / POST /api/hardware/ack"| LOG
```

### 6.2 AI Dashboard ↔ Shared Backend ↔ 3D Chamber

```mermaid
flowchart LR
  A["App A: 3D Chamber (/chamber)"] <-->|"ws://.../ws (1 Hz Snapshot) + REST /api/*"| BE["Shared Express + WS Server (:4000)"]
  B["App B: AI Dashboard (/dashboard)"] <-->|"ws://.../ws (1 Hz Snapshot) + REST /api/*"| BE
  BE <-->|"SQLite WAL"| DB["data/chamber_ecosystem.db"]
  BE <-->|"HTTPS Chat Completions"| GROQ["Groq API (openai/gpt-oss-120b)"]
  BE <-.->|"Optional MQTT / WS / REST (Unconnected)"| PI["Raspberry Pi Edge Agent"]
```

### 6.3 Production Lifecycle (`src/simulation/species.ts`)

```mermaid
flowchart LR
  S1["1. Sterilisation (0-14%)"] --> S2["2. Inoculation (14-28%)"]
  S2 --> S3["3. Colonisation (28-45%)"]
  S3 --> S4["4. Shelf Loading (45-64%)"]
  S4 --> S5["5. Mat Growth (64-84%)"]
  S5 --> S6["6. Wet Harvest (84-94%)"]
  S6 --> S7["7. Press & QC (94-100%)"]
  S5 -.->|"Manual Inspection Flag"| ISO["Isolated / Under Inspection"]
```

### 6.4 Humidity Control Workflow (Verified End-to-End)

```mermaid
sequenceDiagram
  participant Op as Dashboard / Operator
  participant EM as EcosystemManager
  participant AI as AiOrchestrator
  participant SE as SafetyEngine
  participant HW as HardwareAdapter
  participant WS as WS Clients (App A & B)

  Op->>EM: POST /api/scenarios {"scenario":"humidity_low"}
  EM->>EM: Set environment.humidity = 68.0%
  EM->>AI: analyzeEnvironment(state, stageTarget)
  AI-->>EM: proposedAction: ultrasonicHumidifierOn = true
  EM->>SE: validateControlPatch(E-Stop, Door, Tank > 2%)
  SE-->>EM: approved = true
  EM->>HW: sendCommand(cmdId, {ultrasonicHumidifierOn: true})
  HW-->>EM: status = ACKED (SIMULATED_ACK)
  EM->>WS: Broadcast updated snapshot + aiDecisionLogs[0]
  Note over WS: App A shows 68->89.5% RH & 3D mist; App B logs decision & ACK
```

### 6.5 Temperature Control Workflow

```mermaid
flowchart TD
  T["Measured Temperature vs tempSetpoint"] -->|"T > setpoint + 0.5C"| C["coolingOn = true, heatingOn = false"]
  T -->|"T < setpoint - 0.5C"| H["heatingOn = true, coolingOn = false"]
  T -->|"Within +/-0.2C"| OFF["coolingOn = false, heatingOn = false"]
  C -->|"SafetyEngine Mutual Exclusion"| S3D["3D Cyan Cooling Plume + Tech LED"]
  H -->|"SafetyEngine Mutual Exclusion"| H3D["3D Amber Heating Plume + Tech LED"]
```

### 6.6 Nutrition & Substrate Dispensing Workflow

```mermaid
flowchart TD
  N["Operator Selects Batch + Nutrient + Qty"] --> CHK{"humanApproved === true?"}
  CHK -->|"false or role === ai_engine"| BLK["HTTP 409 Blocked (audit_logs)"]
  CHK -->|"true"| INT{"E-Stop Clear & Door Closed & Pan > 2% & Qty <= Max & Stock OK?"}
  INT -->|"No"| BLK
  INT -->|"Yes"| CMD["HardwareAdapter.sendCommand(feedingPumpOn: true)"]
  CMD -->|"ACKED or SENT"| COMMIT["Deduct Inventory + Insert feeding_history + Animate 3D Feed Pipe"]
```

### 6.7 Error Handling & Emergency Shutdown Workflow

```mermaid
flowchart TD
  E1["Operator/Admin Clicks E-STOP (POST /api/emergency-stop active:true)"] --> E2["Set emergencyStop = true + Persist state_kv"]
  E2 --> E3["De-energize All 13 Active Controls + Stop Spray"]
  E3 --> E4["Dispatch EMERGENCY_STOP_ALL_OUTPUTS to HardwareAdapter"]
  E4 --> E5["Insert CRITICAL Alert + Audit Log + WS Broadcast"]
  E5 --> E6{"Incoming Control Command?"}
  E6 -->|"While emergencyStop === true"| E7["SafetyEngine Blocks Unconditionally (HTTP 409)"]
  E5 -->|"Admin Reset (role === administrator)"| E8["POST /api/emergency-stop active:false -> Safe Manual Mode"]
```

---

## 7. Bug, Quality & Technical Debt Report

### Critical Severity
*(No crashing runtime errors or unauthenticated control bypasses were observed in current tests.)*

### High Severity
1. **HTTP Command Polling Missing for Non-MQTT Raspberry Pi Mode** ([server/hardwareBridge.ts:435-441](file:///c:/mushroom3D%20cloned/server/hardwareBridge.ts#L435-L441), [server/app.ts](file:///c:/mushroom3D%20cloned/server/app.ts), [edge/raspberry_pi_agent.py](file:///c:/mushroom3D%20cloned/edge/raspberry_pi_agent.py)): Without `MQTT_BROKER_URL`, commands sit at `SENT` because no `GET /api/hardware/commands` route or Pi command handler exists.
2. **Groq Daily Token Quota Exhaustion (`HTTP 429`)** ([server/aiOrchestrator.ts:137-205](file:///c:/mushroom3D%20cloned/server/aiOrchestrator.ts#L137-L205), `logs/e2e_workflow_log.json:174`): `openai/gpt-oss-120b` hits Groq's `200,000` TPD limit during extended runs and silently falls back to `local_deterministic` without surfacing a prominent quota banner in the Assistant UI (`10_ai_assistant.png`).
3. **Mobile Responsiveness Overlap on 3D Chamber (`390×844`)** ([src/components/ChamberMonitorApp.tsx:100-145](file:///c:/mushroom3D%20cloned/src/components/ChamberMonitorApp.tsx#L100-L145), `screenshots/11b_mobile_responsive_chamber.png`): Fixed top-center bar, telemetry card, part card, and bottom dock overlap on narrow mobile viewports.

### Medium Severity
4. **Mobile Sidebar Layout on AI Dashboard (`390×844`)** ([src/dashboard/dashboardApp.css:679-684](file:///c:/mushroom3D%20cloned/src/dashboard/dashboardApp.css#L679-L684), `screenshots/11_mobile_responsive_dashboard.png`): Sidebar stacks ~600px tall above main content instead of collapsing into a drawer; `"Run Scenario"` wraps onto two lines.
5. **Stale Auto-AI Cadence Label in UI (`15s` vs `60s`)** ([src/dashboard/AiPages.tsx:81](file:///c:/mushroom3D%20cloned/src/dashboard/AiPages.tsx#L81) vs [server/ecosystemManager.ts:624](file:///c:/mushroom3D%20cloned/server/ecosystemManager.ts#L624)): UI says `"Active (15s + Fault Triggers)"` while backend runs on `60s` deviation cadence.
6. **Unattended Simulation Reservoir Depletion** ([src/simulation/engine.ts:392](file:///c:/mushroom3D%20cloned/src/simulation/engine.ts#L392), `screenshots/01_main_3d_chamber.png`): After ~2.5h of continuous ticking, simulated tank drains to `2%`, triggering dry-run cutoff.
7. **Unused `sensor_registry` SQLite Table** ([server/db.ts:127-130](file:///c:/mushroom3D%20cloned/server/db.ts#L127-L130)): Methods exist in `db.ts` but are never called.
8. **Default Fallback Demo Passwords in Code** ([server/security.ts:66-85](file:///c:/mushroom3D%20cloned/server/security.ts#L66-L85)): Hardcoded fallback passwords (`admin123`, `operator123`, `viewer123`) exist if `.env` omits them.

### Low Severity
9. **CSS Spacing Defect in Anomaly Score Banner** ([src/dashboard/AiPages.tsx:148-153](file:///c:/mushroom3D%20cloned/src/dashboard/AiPages.tsx#L148-L153), `screenshots/04_ai_intelligence.png`): `Composite Deviation Score` and `Alert Threshold: 3.19` render inline without spacing.
10. **Missing `/favicon.ico` (`404`)** (`logs/browser_console_and_network.json:51-56`).
11. **Dual Legacy Frontend Components Retained** ([src/components/ChamberDashboard.tsx](file:///c:/mushroom3D%20cloned/src/components/ChamberDashboard.tsx), [src/hardware/iotAdapter.ts](file:///c:/mushroom3D%20cloned/src/hardware/iotAdapter.ts)): Unused by default routes, adding bundle weight (`main` `954 kB`, `dashboard` `588 kB`).
12. **`buildPolycarbonateChamber` Empty Sensor/Fan Groups** ([src/scene/chamberEquipment.ts:1558-1588](file:///c:/mushroom3D%20cloned/src/scene/chamberEquipment.ts#L1558-L1588)).

---

## 8. End-to-End Test & Verification Report

### 8.1 Automated Verification Results
- `npm run lint` (`tsc --noEmit`): **PASS (0 errors)** ([logs/test_and_lint_results.txt](file:///c:/mushroom3D%20cloned/project-audit/logs/test_and_lint_results.txt)).
- `npm test`: **20 / 20 PASS** (`engine.test.ts`: 11, `agent.test.ts`: 6, `ecosystem.test.ts`: 3).
- **Browser Console / Runtime Errors:** **0 JS errors** across `/chamber` and `/dashboard` ([logs/browser_console_and_network.json](file:///c:/mushroom3D%20cloned/project-audit/logs/browser_console_and_network.json)).

### 8.2 Live 11-Step End-to-End Humidity Scenario (Simulated Mode)

*(Executed in **Simulated Digital Twin Mode** (`SIMULATED`); because Groq `openai/gpt-oss-120b` hit its 200k TPD limit (`HTTP 429`), `AiOrchestrator` executed its `local_deterministic` fallback during this run.)*

| Step | Action / Verification | Observed Result & Evidence |
|---|---|---|
| **1. Change humidity input** | `POST /api/scenarios {"scenario":"humidity_low"}` from `90.3% RH`, tank `84%` | Set `environment.humidity = 68.0%` (`e2e_workflow_log.json:18-28`). |
| **2. Backend receives reading** | `EcosystemManager` updates state & broadcasts `/ws` | First WS frame logged `humidity: 68` at `12:32:45.549Z` (`e2e_workflow_log.json:215-219`). |
| **3. AI analysis runs** | `runAiDecisionCycle()` | Evaluated `68.0%` vs `Stage 5` target `90%`, anomaly score `13.70` (`e2e_workflow_log.json:35-75`). |
| **4. Recommendation generated** | AI output logged in `ai_decision_logs` | `"Activate ultrasonic humidifier to raise RH from 68.0% toward 90%."` (`MODERATE`, `94% conf`). |
| **5. Control engine validation** | `SafetyEngine.validateControlPatch()` | `safetyStatus: "APPROVED"`, water `83.99% > 2%`, door closed (`e2e_workflow_log.json:81-82`). |
| **6. Actuator command requested** | `applyControlCommand()` | `cmd-1796560365522-3100b` requested `ultrasonicHumidifierOn: true` (`e2e_workflow_log.json:87-97`). |
| **7. Hardware acknowledgement** | `SimulatedHardwareAdapter.sendCommand()` | `status: "ACKED"`, `hardwareAck: "SIMULATED_ACK"` (`e2e_workflow_log.json:83-84, 100-102`). |
| **8. Updated humidity value** | 1 Hz physics loop + 360 mL/hr mist output | WS frames stepped `68.0% → 69.4% → 70.8% → 72.2% → 73.6% → 75.0%` (`e2e_workflow_log.json:213-256`). |
| **9. 3D Chamber updates** | Opened `http://localhost:3001/chamber` | `screenshots/e2e_04_3d_chamber_mist_synced.png` shows live RH (`89.5%`), `WS SYNC`, and AI explanation card. |
| **10. AI Dashboard updates** | Opened `/dashboard` | `screenshots/e2e_01_dashboard_humidity_low_overview.png`, `e2e_02_dashboard_ai_decision_log.png`, `e2e_03_dashboard_command_ack.png`. |
| **11. Activity history logged** | Verified SQLite + state logs | Recorded in `ai_decision_logs`, `command_history`, `audit_logs`, and `agent.journal` (`e2e_workflow_log.json:104-165`). |

### 8.3 Captured Visual Evidence (`project-audit/screenshots/`)
- `01_main_3d_chamber.png` — Main 3D Chamber (`/chamber`)
- `02_ai_dashboard_overview.png` — AI Dashboard Overview (`/dashboard`)
- `03_sensor_monitoring.png` — Live Sensor Monitoring
- `04_ai_intelligence.png` — AI Intelligence Center
- `05_automation_controls.png` — Automation & Controls
- `06_production_management.png` — Production Management
- `07_nutrition_management.png` — Nutrition & Substrate
- `07b_contamination_risk.png` — Contamination & Anomaly Detection
- `08_hardware_management.png` — Hardware & Device Management
- `09_flowcharts_architecture.png` — Workflow & Process Flowcharts
- `10_ai_assistant.png` — AI Assistant Q&A
- `11_mobile_responsive_dashboard.png` & `11b_mobile_responsive_chamber.png` — Mobile (`390×844`) views
- `e2e_01`–`e2e_04` — Live synchronized E2E humidity workflow captures

---

## 9. Final Summary & Next-Step Requirements

- **What has actually been built:** Two independent React apps (`/chamber`, `/dashboard`), a shared Express + `ws` + SQLite WAL backend, RBAC/HMAC auth, deterministic Safety Engine, Multi-Provider AI Orchestrator, Nutrition/Production/Inspection modules, and 8 interactive flowcharts.
- **What is genuinely functional:** `npm run lint`, `20/20` automated tests, live WebSocket synchronization between App A and App B, SQLite persistence, E-Stop lockout, human-approved nutrient gating, offline device rejection (`409`), and the 11-step simulated humidity workflow.
- **What is only a visual demonstration:** 3D equipment visuals, 7–10" HMI modal, synthetic tray segmentation samples, and the 8 static declarative flowcharts.
- **What is simulated:** All telemetry readings, actuator acknowledgements (`SIMULATED_ACK`), nutrient dispensing (`SIMULATED_DISPENSE`), and fault scenarios.
- **What is missing:** Physical Raspberry Pi sensor/relay commissioning (`HARDWARE_PIN_MAP` unmapped), non-MQTT HTTP command polling route, live credentials for `xAI Grok` / `NVIDIA NIM`, production Docker/Nginx/TLS config, and mobile-collapsed navigation drawers.
- **What needs to be redesigned / integrated:** Mobile responsive layouts for `< 1024px`, explicit AI quota/fallback warnings in UI, bidirectional Pi command delivery, `sensor_registry` DB integration, and higher-quota or secondary AI API keys.
- **Inputs required from you:** `XAI_API_KEY` / `NVIDIA_NIM_API_KEY` (or upgraded Groq tier), verified Raspberry Pi sensor/GPIO/MQTT details, custom species/fruiting stage target ranges, and target production domain/TLS details.
