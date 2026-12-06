# Urban Hyphae Smart Mycelium Chamber — Visual & Functional Evidence Package

## How to Access Both Applications

When running the project (`npm run dev` from the repository root):

| Application | Development URL | Production Path / Subdomain | Purpose |
|---|---|---|---|
| **Application A — 3D Mycelium Chamber Monitoring** | `http://localhost:3001/chamber` (or `http://localhost:3001/`) | `/chamber` or `chamber.<domain>` | Interactive Three.js 3D digital twin, 7–10" HMI modal, live telemetry overlay, and AI action explanation |
| **Application B — AI Control & Intelligence Dashboard** | `http://localhost:3001/dashboard` | `/dashboard` or `dashboard.<domain>` | 10-page industrial AI control center (Overview, Sensors, AI Center, Controls, Production, Nutrition, Contamination, 8 Flowcharts, Hardware/Pi, AI Assistant) |
| **Shared Backend & WebSocket Hub** | `http://localhost:4000` (proxied via Vite `/api` and `/ws`) | `npm start` (`tsx server/index.ts`) | Single Source of Truth state, SQLite WAL database (`data/chamber_ecosystem.db`), RBAC auth, Safety Engine, AI Orchestrator |

*(Note: Vite defaults to port `3000`, or automatically falls back to `3001` if `3000` is already in use.)*

### Demo Sign-In Credentials (Local RBAC)
- **Administrator:** `admin` / `admin123` (can reset E-Stop, switch Simulation vs. Real Hardware mode, switch AI providers, edit stage targets)
- **Operator:** `operator` / `operator123` (can run scenarios, toggle actuators, trigger E-Stop, approve feeding doses, ack alerts)
- **Viewer:** `viewer` / `viewer123` (read-only)

---

## Important Verification Notes

1. **Simulated vs. Physical Hardware Status:**
   - **No physical Raspberry Pi, sensors, or relays are connected.** All live telemetry in this package comes from the **Simulated Digital Twin** (`dataSourceTag: "SIMULATED"`, `controllerId: "SIM-PI-CHAMBER-01"`).
   - Switching to `real_device` mode without a connected Pi accurately displays `HARDWARE OFFLINE (LAST KNOWN)`, blocks live commands (`HTTP 409`), and refuses to fabricate sensor readings in the AI Assistant (see `screenshots/10b_dash_p09_hardware_pi_offline.png` and `logs/hardware_offline_verification.json`).

2. **AI Provider & Fallback Behavior:**
   - Primary configured provider in `.env`: `groq` (`openai/gpt-oss-120b` at `https://api.groq.com/openai/v1/chat/completions`).
   - During capture, the Groq account hit its `200,000` TPD daily token quota (`HTTP 429`), so `AiOrchestrator` automatically executed its `local_deterministic` (`gaussian-physics-rules-v1`) fallback—logged transparently in `logs/ai_decision_and_fallback_log.json`.

3. **Explanation of the 68% → 89.5% Humidity Progression:**
   - When the `humidity_low` scenario sets `humidity = 68.0%`, `stepEnvironment()` (`src/simulation/engine.ts:272-288`) enables both `ultrasonicHumidifierOn` (`+0.72% RH/s`) and `mistingOn` (`+0.90% RH/s` while `RH < target - 5% = 85%`), yielding a net recovery rate of **~1.4% to 1.6% RH per second**.
   - As verified in `logs/humidity_e2e_events_and_ws.json` (`wsProgression`), WebSocket ticks step `68.0% → 69.4% → 70.8% → 72.2% → 73.6% → 75.0% → 76.4% → 77.7% → 79.0%`. Over the ~14 seconds elapsed while navigating to `/chamber` and initializing WebGL before the audit screenshot was snapped, simulated humidity climbed from `68.0%` to `89.5%`.

---

## Package Contents
- `EVIDENCE_REPORT.md` — Checklist mapping every requirement to exact screenshots, recordings, and logs
- `screenshots/` — 1920×1080 desktop screenshots (3D Chamber, HMI Modal, all 10 Dashboard pages, Hardware Offline view), all 8 process flowcharts (`screenshots/flowcharts/`), and `390×844` mobile screenshots
- `recordings/` — `01_humidity_control_demo.mp4`, `02_side_by_side_sync.mp4`, `03_sensor_and_3d_animations.mp4`
- `logs/` — Actual JSON/TXT backend, AI fallback, WebSocket humidity progression, hardware offline, test/lint, and browser console/network logs
