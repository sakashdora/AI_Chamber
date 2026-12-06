# Urban Hyphae AI-Powered Mycelium Chamber Ecosystem — Architecture & Hardware Guide

## 1. Two Independent Client Applications, One Shared Backend

| Application | Development URL | Production Path / Subdomain | Purpose |
|---|---|---|---|
| **Application A: 3D Mycelium Chamber Monitoring** | `http://localhost:3000/chamber` (or `/`) | `/chamber` or `chamber.ourdomain.com` | Interactive Three.js 3D digital twin + 7–10" HMI modal synced live to shared system telemetry, actuators, alerts, and AI action explanations. |
| **Application B: AI-Powered Control & Intelligence Dashboard** | `http://localhost:3000/dashboard` | `/dashboard` or `dashboard.ourdomain.com` | 10-page industrial AI control center: AI Overview, Live Sensors, AI Intelligence, Automation & Controls, Production, Nutrition, Contamination, 8 Flowcharts, Hardware/Pi, and Grounded AI Assistant. |
| **Shared Backend & WebSocket Hub** | `http://localhost:4000` (proxied via Vite) | Single Express + `ws` process | Authoritative Single Source of Truth, SQLite WAL persistence (`data/chamber_ecosystem.db`), RBAC auth, Safety Engine, AI Orchestrator, and Raspberry Pi / Simulation adapters. |

## 2. Hardware-to-Cloud Data Flow

```text
PHYSICAL CHAMBER / DIGITAL TWIN
  ↓
SENSORS (SHT35/45 Temp+RH, SCD30/41 CO₂, SDP810 ΔP, Reed Switch, Tank Ultrasonic, Substrate NPK/pH)
  ↓
RASPBERRY PI EDGE AGENT (edge/raspberry_pi_agent.py)  ──or──  SIMULATED HARDWARE ADAPTER
  ↓
MQTT (TLS) / WebSocket (/ws/pi) / Validated REST (/api/hardware/telemetry)
  ↓
EXPRESS BACKEND + SQLITE WAL + 12-SECOND STALENESS WATCHDOG
  ↓
AI ORCHESTRATION ENGINE (Groq / xAI Grok / NVIDIA NIM / Custom / Local Deterministic Fallback)
  ↓
DETERMINISTIC SAFETY VALIDATION ENGINE (server/safetyEngine.ts)
  • Master E-Stop Lockout
  • Door Interlock (Cavity UV-C, Sprinklers, 1-Shot Spray, Auto Holds)
  • Water & Feeding Pan Dry-Run Interlocks (<= 2%)
  • Operating Limits (Temp 10–35°C, RH 40–98%, CO₂ 400–5,000 ppm)
  • Human-Approval Gate for Nutrient Dispensing (LLM-only dispensing blocked)
  ↓
HARDWARE COMMAND DISPATCH & ACKNOWLEDGEMENT (/api/hardware/ack or MQTT .../ack)
  ↓
REAL-TIME WEBSOCKET BROADCAST (/ws) -> APPLICATION A (3D Twin) & APPLICATION B (AI Dashboard)
```

## 3. Sensor & Actuator Mapping

- **Sensors Referenced in Repository Specifications:**
  - `SHT35` / `SHT45`: Chamber & per-shelf Temp (°C) and Relative Humidity (% RH)
  - `SCD30` / `SCD41`: NDIR CO₂ (ppm)
  - `SDP810` / `Magnehelic`: Chamber positive pressure ΔP (Pa) & HEPA differential pressure ΔP (Pa)
  - Magnetic Reed Switch: Airlock / double-gasket door state
  - Tank Level Sensor: Ultrasonic / float water reservoir level (%)
  - Substrate Probe: Moisture (%), N-P-K (mg/kg), and pH
- **Physical Commissioning Note:** `edge/raspberry_pi_agent.py` leaves `HARDWARE_PIN_MAP` explicitly unassigned (`None`) until verified against your physical wiring harness so undocumented GPIO pin numbers are never assumed.

## 4. AI Orchestration & Security

- **Backend-Only Credentials (`.env`):** `GROQ_API_KEY`, `XAI_API_KEY`, `NVIDIA_NIM_API_KEY`, `CUSTOM_AI_API_KEY`, `PI_SHARED_SECRET`, `SESSION_SECRET`. Frontend bundles never receive API keys.
- **RBAC:** `viewer` (read-only), `operator` (actuators, scenarios, feeding approval, alerts), `administrator` (E-Stop reset, simulation vs. real-device mode switch, AI provider selection, stage target edits).
- **Offline Behavior:** If Raspberry Pi telemetry stops for >12 seconds in `real_device` mode, `hardwareStatus.connectionStatus` transitions to `STALE` / `OFFLINE`, displaying the last known packet with timestamp and blocking live control commands.

## 5. Running & Deploying

```bash
# Development (starts Express+WS backend on :4000 and Vite dual-app frontend on :3000)
npm run dev

# Production build & run
npm run build
npm start
```
