# Technical Architecture Report

## 1. Frontend Architecture

The project builds **two separate React 19 + TypeScript entrypoints** using Vite `8.4.0` ([vite.config.ts](file:///c:/mushroom3D%20cloned/vite.config.ts)):

### Application A — 3D Mycelium Chamber Monitoring
- **Entrypoints:** [index.html](file:///c:/mushroom3D%20cloned/index.html) / [chamber.html](file:///c:/mushroom3D%20cloned/chamber.html) → [src/main.tsx](file:///c:/mushroom3D%20cloned/src/main.tsx) → [src/App.tsx](file:///c:/mushroom3D%20cloned/src/App.tsx) → [src/components/ChamberMonitorApp.tsx](file:///c:/mushroom3D%20cloned/src/components/ChamberMonitorApp.tsx).
- **State Provider:** [src/context/ChamberContext.tsx](file:///c:/mushroom3D%20cloned/src/context/ChamberContext.tsx) wraps [useEcosystemClient](file:///c:/mushroom3D%20cloned/src/api/ecosystemClient.ts) (`WebSocket` `/ws` + REST `/api/*`). When a backend snapshot is received, the local browser simulation `setInterval` pauses (`if (backendActiveRef.current) return;`) and `effectiveState` mirrors `eco.snapshot.simulationState`, while local UI state (`selectedObject3D`, `cameraPreset`) stays local in `localViewport`.
- **3D Rendering:** Three.js `0.187.0` + GSAP `3.15.1` in [src/components/ChamberViewport3D.tsx](file:///c:/mushroom3D%20cloned/src/components/ChamberViewport3D.tsx) and `src/scene/*`. Supports OrbitControls, Cutaway, Explode, telescopic tray slide-out, animated door swing, mist points, brass micro-sprinklers, 1-shot spray sweep, thermal plumes, volumetric 660 nm red / 254 nm UV-C rays, airflow arrows, and live 1 Hz canvas HMI texture updates.

### Application B — AI Control & Intelligence Dashboard
- **Entrypoint:** [dashboard.html](file:///c:/mushroom3D%20cloned/dashboard.html) → [src/dashboard/main.tsx](file:///c:/mushroom3D%20cloned/src/dashboard/main.tsx) → [src/dashboard/DashboardApp.tsx](file:///c:/mushroom3D%20cloned/src/dashboard/DashboardApp.tsx).
- **Pages (10):** `AI Overview`, `Live Sensors`, `AI Intelligence`, `Automation & Controls`, `Production`, `Nutrition & Substrate`, `Contamination & Risk`, `Process Flowcharts`, `Hardware & Pi`, `AI Assistant`.
- **Charting & Styling:** Recharts `3.11.0` (`AreaChart`) and custom CSS variables supporting `dark` / `light` industrial themes ([src/dashboard/dashboardApp.css](file:///c:/mushroom3D%20cloned/src/dashboard/dashboardApp.css)).
- **Dev Routing:** [vite.config.ts](file:///c:/mushroom3D%20cloned/vite.config.ts#L10-L24) rewrites `/dashboard` → `/dashboard.html` and `/chamber` → `/chamber.html`, and proxies `/api` (`http://127.0.0.1:4000`) and `/ws` (`ws://127.0.0.1:4000`).

---

## 2. Backend Architecture ([server/](file:///c:/mushroom3D%20cloned/server/))

- **Runtime:** Express `4.21.2` + `ws` + built-in Node `24.22.3` `node:sqlite` (`DatabaseSync`), launched via `tsx server/index.ts` on `0.0.0.0:4000`.
- **Central State Engine:** `EcosystemManager` ([server/ecosystemManager.ts](file:///c:/mushroom3D%20cloned/server/ecosystemManager.ts)):
  - Runs a `1000 ms` `setInterval` (`onTick()`).
  - In `simulation` mode, steps climate physics via `stepManagedChamber()` ([src/simulation/automation.ts](file:///c:/mushroom3D%20cloned/src/simulation/automation.ts)), evaluates rules (`evaluateContaminationAndEnvRisk`), scores Gaussian anomalies (`detectAnomaly`), records 3-second telemetry points, persists state every 5 seconds, and broadcasts `EcosystemSnapshot` over WebSocket `/ws`.
  - Caches `aiDecisionLogs`, `commandHistory`, `nutrientInventory`, `feedingHistory`, `feedingSchedules`, and `auditLogs` in memory to avoid per-second SQLite reads.
- **Safety Layer:** `validateControlPatch()` and `validateNutrientDispense()` in [server/safetyEngine.ts](file:///c:/mushroom3D%20cloned/server/safetyEngine.ts) gate every manual and AI-proposed actuator change.

---

## 3. Database Structure ([server/db.ts](file:///c:/mushroom3D%20cloned/server/db.ts))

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

---

## 4. Real-Time Communication

- **Frontend Sync (`/ws`):** Implemented with `ws.WebSocketServer` in [server/app.ts](file:///c:/mushroom3D%20cloned/server/app.ts#L483-L520). Sends initial `snapshot` on connect, pushes updates on ticks and mutations, enforces `1 MB` `bufferedAmount` backpressure disconnect, and runs a `30s` `ping`/`pong` heartbeat. Clients reconnect with exponential backoff in [src/api/ecosystemClient.ts](file:///c:/mushroom3D%20cloned/src/api/ecosystemClient.ts#L76-L108).
- **Edge Device WebSocket (`/ws/pi`):** Authenticated via `x-pi-secret` header; accepts `{ type: 'telemetry' | 'ack', payload }`.
- **MQTT Client:** Optional `mqtt` subscriber/publisher in [server/hardwareBridge.ts](file:///c:/mushroom3D%20cloned/server/hardwareBridge.ts#L314-L353), active only when `MQTT_BROKER_URL` is configured in `.env`.

---

## 5. Authentication & Security ([server/security.ts](file:///c:/mushroom3D%20cloned/server/security.ts))

- **Session Auth:** `POST /api/auth/login` issues HMAC-SHA256 signed bearer tokens (`12h` TTL) stored in browser `sessionStorage`.
- **Credentials Source:** `DEMO_ADMIN_USER`/`PASS` and `DEMO_OPERATOR_USER`/`PASS` from `.env` (with fallback defaults `'admin'/'admin123'` and `'operator'/'operator123'` if `.env` omits them, plus hardcoded `'viewer'/'viewer123'`).
- **RBAC:** `requireRole('operator')` protects controls, scenarios, AI analyze, batches, feeding dispense, inspections, and alerts. `requireRole('administrator')` protects E-Stop reset, mode switching, AI provider switching, and stage target edits.
- **Rate Limiting & Headers:** General `/api` limit (`300 req / 60s`), AI endpoints (`30 req / 60s`), `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`.
- **Device Auth:** `verifyRaspberryPiSecret` uses `crypto.timingSafeEqual` against `PI_SHARED_SECRET`.

---

## 6. Deployment Configuration

- **Development:** `npm run dev` executes [scripts/dev.mjs](file:///c:/mushroom3D%20cloned/scripts/dev.mjs) (backend `:4000` + Vite `:3000`/`3001`).
- **Production Build:** `npm run build` outputs `dist/index.html`, `dist/chamber.html`, and `dist/dashboard.html`. `npm start` runs Express serving both apps by path (`/chamber`, `/dashboard`) or subdomain (`Host` starting with `dashboard.` vs `chamber.`).
- **Missing Production Infrastructure:** No Dockerfile, systemd unit, HTTPS/TLS termination, Nginx/Caddy config, or automated DB migration tool exists.
