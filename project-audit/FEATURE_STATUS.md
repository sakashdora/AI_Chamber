# Feature Status Matrix

Every major feature is classified strictly by its verified implementation in the current repository.

**Classification Legend:**
- `REAL HARDWARE CONNECTED` — Live physical hardware verified
- `LIVE BACKEND INTEGRATION` — Real Express API + WebSocket sync
- `API INTEGRATION` — External HTTP API call implemented
- `DATABASE CONNECTED` — Persisted & queried in SQLite (`data/chamber_ecosystem.db`)
- `SIMULATED DATA` — Driven by physics/synthetic simulation engine
- `STATIC FRONTEND` — Hardcoded/declarative UI without backend storage
- `PLACEHOLDER` — Stub or template awaiting commissioning
- `NOT IMPLEMENTED` — Absent

---

## Feature-by-Feature Verification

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

---

## Dashboard Pages & Components Audit

| Page / Component | Classification | Notes |
|---|---|---|
| 1. AI Overview ([DashboardApp.tsx](file:///c:/mushroom3D%20cloned/src/dashboard/DashboardApp.tsx#L280)) | `LIVE BACKEND INTEGRATION` | Live KPIs, Recharts trend, latest AI decision, scenario runner |
| 2. Live Sensor Monitoring ([DashboardApp.tsx](file:///c:/mushroom3D%20cloned/src/dashboard/DashboardApp.tsx#L397)) | `LIVE BACKEND INTEGRATION` | Dual Recharts charts, CSV export, per-shelf microclimate table |
| 3. AI Intelligence Center ([AiPages.tsx](file:///c:/mushroom3D%20cloned/src/dashboard/AiPages.tsx#L25)) | `LIVE BACKEND INTEGRATION` + `API INTEGRATION` | Provider switcher, anomaly drivers, full SQLite AI decision table |
| 4. Automation & Controls ([AiPages.tsx](file:///c:/mushroom3D%20cloned/src/dashboard/AiPages.tsx#L222)) | `LIVE BACKEND INTEGRATION` | 12 actuator toggles, setpoints, E-Stop, command ack table |
| 5. Production Management ([ProductionPages.tsx](file:///c:/mushroom3D%20cloned/src/dashboard/ProductionPages.tsx#L30)) | `LIVE BACKEND INTEGRATION` + `DATABASE CONNECTED` | Batch CRUD, scrubber, playback, harvest, stage target editor |
| 6. Nutrition & Substrate ([ProductionPages.tsx](file:///c:/mushroom3D%20cloned/src/dashboard/ProductionPages.tsx#L340)) | `LIVE BACKEND INTEGRATION` + `DATABASE CONNECTED` | Inventory, schedules, human-approved dispense gate, history |
| 7. Contamination & Anomaly ([ProductionPages.tsx](file:///c:/mushroom3D%20cloned/src/dashboard/ProductionPages.tsx#L533)) | `LIVE BACKEND INTEGRATION` + `SIMULATED DATA` | Local pixel vision model (`visionModel.ts`), human-verified inspection gate, alerts |
| 8. Workflow & Process Flowcharts ([FlowchartsPage.tsx](file:///c:/mushroom3D%20cloned/src/dashboard/FlowchartsPage.tsx)) | `STATIC FRONTEND` + Live State Highlight | 8 interactive workflows with I/O/Decision/Output/Feedback/Error node specs |
| 9. Hardware & Device Management ([AiPages.tsx](file:///c:/mushroom3D%20cloned/src/dashboard/AiPages.tsx#L540)) | `LIVE BACKEND INTEGRATION` + `SIMULATED DATA` | Sensor/actuator registry; `sensor_registry` DB table unused |
| 10. AI Assistant ([AiPages.tsx](file:///c:/mushroom3D%20cloned/src/dashboard/AiPages.tsx#L698)) | `API INTEGRATION` + `LIVE BACKEND INTEGRATION` | Grounded Q&A via Groq (`openai/gpt-oss-120b`) + local rule fallback |
| Legacy Operations Dashboard ([ChamberDashboard.tsx](file:///c:/mushroom3D%20cloned/src/components/ChamberDashboard.tsx)) | `LIVE BACKEND INTEGRATION` (Unused by default) | Preserved in `src/components/` but replaced by `ChamberMonitorApp` in `App.tsx` |
