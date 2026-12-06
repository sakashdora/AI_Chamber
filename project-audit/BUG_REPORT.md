# Bug, Quality & Technical Debt Report

All defects listed below were directly observed in source files, runtime logs, browser console/network captures, or screenshots during this audit.

---

## Critical Severity

*(No crashing runtime errors or unauthenticated control bypasses were observed in current tests, though two production/commissioning blockers are flagged High below.)*

---

## High Severity

1. **HTTP Command Polling Missing for Non-MQTT Raspberry Pi Mode**
   - **Location:** [server/hardwareBridge.ts:435-441](file:///c:/mushroom3D%20cloned/server/hardwareBridge.ts#L435-L441), [server/app.ts](file:///c:/mushroom3D%20cloned/server/app.ts), [edge/raspberry_pi_agent.py](file:///c:/mushroom3D%20cloned/edge/raspberry_pi_agent.py)
   - **Description:** When `MQTT_BROKER_URL` is not configured, `RaspberryPiHardwareAdapter.sendCommand()` returns `status: 'SENT'` ("queued on gateway for Raspberry Pi agent acknowledgement"), yet neither a `GET /api/hardware/commands` polling endpoint nor outbound `/ws/pi` command pushing is implemented, and `raspberry_pi_agent.py` does not subscribe to commands.
   - **Impact:** Physical Raspberry Pi actuation only works if an external MQTT broker is deployed *and* Pi command handling is added.

2. **Groq Daily Token Quota Exhaustion (`HTTP 429`) in Unattended Runs**
   - **Location:** [server/aiOrchestrator.ts:137-205](file:///c:/mushroom3D%20cloned/server/aiOrchestrator.ts#L137-L205), `project-audit/logs/e2e_workflow_log.json:174`
   - **Description:** `openai/gpt-oss-120b` on Groq enforces a `200,000` TPD limit. During extended runs with active alerts/deviations, quota exhaustion produces `HTTP 429` and causes silent fallback to `local_deterministic` without surfacing a prominent quota warning banner in the AI Assistant UI (`10_ai_assistant.png` showed `1ms` `local_deterministic` while top badge still read `AI: groq`).

3. **Mobile Responsiveness Overlap on 3D Chamber (`390×844`)**
   - **Location:** [src/components/ChamberMonitorApp.tsx:100-145](file:///c:/mushroom3D%20cloned/src/components/ChamberMonitorApp.tsx#L100-L145), [src/components/ChamberViewport3D.tsx](file:///c:/mushroom3D%20cloned/src/components/ChamberViewport3D.tsx), Evidence: `project-audit/screenshots/11b_mobile_responsive_chamber.png`
   - **Description:** On `390px` mobile screens, the fixed top-center ecosystem bar, left `SHARED TELEMETRY & AI STATE` card, right `PART 01` card, and bottom navigation dock overlap, obscuring the 3D chamber.

---

## Medium Severity

4. **Mobile Sidebar Layout on AI Dashboard (`390×844`)**
   - **Location:** [src/dashboard/dashboardApp.css:679-684](file:///c:/mushroom3D%20cloned/src/dashboard/dashboardApp.css#L679-L684), Evidence: `project-audit/screenshots/11_mobile_responsive_dashboard.png`
   - **Description:** At `@media (max-width: 1024px)`, `.dash-shell` switches to 1 column, placing all 10 sidebar nav items (~600px tall) above `.dash-main`, pushing KPIs and charts below the fold, and causing the `"Run Scenario"` button to wrap onto two lines.

5. **Stale Auto-AI Cadence Label in UI (`15s` vs `60s`)**
   - **Location:** [src/dashboard/AiPages.tsx:81](file:///c:/mushroom3D%20cloned/src/dashboard/AiPages.tsx#L81) vs [server/ecosystemManager.ts:624](file:///c:/mushroom3D%20cloned/server/ecosystemManager.ts#L624)
   - **Description:** UI displays `"Active (15s + Fault Triggers)"`, whereas the backend loop was updated to `60_000 ms` (only when anomaly/warning/critical alert exists).

6. **Unattended Simulation Reservoir Depletion**
   - **Location:** [server/ecosystemManager.ts](file:///c:/mushroom3D%20cloned/server/ecosystemManager.ts), [src/simulation/engine.ts:392](file:///c:/mushroom3D%20cloned/src/simulation/engine.ts#L392), Evidence: `project-audit/screenshots/01_main_3d_chamber.png`
   - **Description:** After ~2.5 hours of continuous `1s` ticking, simulated water tank drains to `2%`, triggering dry-run cutoff and dropping chamber RH to `52.7%` until manually refilled or reset.

7. **Unused `sensor_registry` SQLite Table**
   - **Location:** [server/db.ts:127-130](file:///c:/mushroom3D%20cloned/server/db.ts#L127-L130) & [server/db.ts:389-403](file:///c:/mushroom3D%20cloned/server/db.ts#L389-L403)
   - **Description:** `upsertSensorRegistry` and `listSensorRegistry` are implemented in `db.ts` but never called; Hardware Management displays hardcoded defaults from `buildDefaultSensors()`.

8. **Default Fallback Demo Passwords in Code**
   - **Location:** [server/security.ts:66-85](file:///c:/mushroom3D%20cloned/server/security.ts#L66-L85)
   - **Description:** `authenticateCredentials()` falls back to `'admin123'`, `'operator123'`, and hardcoded `'viewer'/'viewer123'` if `.env` variables are unset. Acceptable only for local demos; must be disabled in production builds.

---

## Low Severity

9. **CSS Spacing Defect in Anomaly Score Banner**
   - **Location:** [src/dashboard/AiPages.tsx:148-153](file:///c:/mushroom3D%20cloned/src/dashboard/AiPages.tsx#L148-L153), Evidence: `project-audit/screenshots/04_ai_intelligence.png`
   - **Description:** `<span>Composite Deviation Score</span><small>Alert Threshold: 3.19</small>` renders inline without `display: block`, concatenating visually as `Composite Deviation ScoreAlert Threshold: 3.19`.

10. **Missing `/favicon.ico` (HTTP 404)**
    - **Location:** `project-audit/logs/browser_console_and_network.json:51-56`
    - **Description:** Browser requests `/favicon.ico` returning `404` in Vite dev server.

11. **Dual Legacy Frontend Components Retained**
    - **Location:** [src/components/ChamberDashboard.tsx](file:///c:/mushroom3D%20cloned/src/components/ChamberDashboard.tsx), [src/hardware/iotAdapter.ts](file:///c:/mushroom3D%20cloned/src/hardware/iotAdapter.ts)
    - **Description:** Legacy single-SPA dashboard and read-only REST poller remain unused by `App.tsx` / `DashboardApp.tsx`, adding bundle/maintenance footprint (`main` chunk `954 kB`, `dashboard` chunk `588 kB`).

12. **`buildPolycarbonateChamber` Missing Sensor/Fan Meshes**
    - **Location:** [src/scene/chamberEquipment.ts:1558-1588](file:///c:/mushroom3D%20cloned/src/scene/chamberEquipment.ts#L1558-L1588)
    - **Description:** `sensorsGroup`, `camerasGroup`, `fanBlades`, and `exhaustFanBlades` are empty arrays/groups in the `compact_polycarbonate` 3D model (unlike `industrial_1642l` and `client_4x3_2ft`).
