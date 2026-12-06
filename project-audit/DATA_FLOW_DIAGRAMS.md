# Data Flow & System Architecture Diagrams

All diagrams below reflect the **actual code paths** verified in `server/`, `src/`, and `edge/`.

---

## 1. Sensor → Edge / Simulator → Backend → AI → Safety → Actuator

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

---

## 2. AI Dashboard ↔ Shared Backend ↔ 3D Chamber

```mermaid
flowchart LR
  A["App A: 3D Chamber (/chamber)"] <-->|"ws://.../ws (1 Hz Snapshot) + REST /api/*"| BE["Shared Express + WS Server (:4000)"]
  B["App B: AI Dashboard (/dashboard)"] <-->|"ws://.../ws (1 Hz Snapshot) + REST /api/*"| BE
  BE <-->|"SQLite WAL"| DB["data/chamber_ecosystem.db"]
  BE <-->|"HTTPS Chat Completions"| GROQ["Groq API (openai/gpt-oss-120b)"]
  BE <-.->|"Optional MQTT / WS / REST (Unconnected)"| PI["Raspberry Pi Edge Agent"]
```

---

## 3. Production Lifecycle (Implemented in `src/simulation/species.ts`)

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

---

## 4. Humidity Control Workflow (Verified End-to-End)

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

---

## 5. Temperature Control Workflow

```mermaid
flowchart TD
  T["Measured Temperature vs tempSetpoint"] -->|"T > setpoint + 0.5C"| C["coolingOn = true, heatingOn = false"]
  T -->|"T < setpoint - 0.5C"| H["heatingOn = true, coolingOn = false"]
  T -->|"Within +/-0.2C"| OFF["coolingOn = false, heatingOn = false"]
  C -->|"SafetyEngine Mutual Exclusion"| S3D["3D Cyan Cooling Plume + Tech LED"]
  H -->|"SafetyEngine Mutual Exclusion"| H3D["3D Amber Heating Plume + Tech LED"]
```

---

## 6. Nutrition & Substrate Dispensing Workflow

```mermaid
flowchart TD
  N["Operator Selects Batch + Nutrient + Qty"] --> CHK{"humanApproved === true?"}
  CHK -->|"false or role === ai_engine"| BLK["HTTP 409 Blocked (audit_logs)"]
  CHK -->|"true"| INT{"E-Stop Clear & Door Closed & Pan > 2% & Qty <= Max & Stock OK?"}
  INT -->|"No"| BLK
  INT -->|"Yes"| CMD["HardwareAdapter.sendCommand(feedingPumpOn: true)"]
  CMD -->|"ACKED or SENT"| COMMIT["Deduct Inventory + Insert feeding_history + Animate 3D Feed Pipe"]
```

---

## 7. Error Handling & Emergency Shutdown Workflow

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
