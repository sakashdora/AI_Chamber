# Hardware & Raspberry Pi Integration Report

**Audited Files:** [server/hardwareBridge.ts](file:///c:/mushroom3D%20cloned/server/hardwareBridge.ts), [edge/raspberry_pi_agent.py](file:///c:/mushroom3D%20cloned/edge/raspberry_pi_agent.py), [src/hardware/iotAdapter.ts](file:///c:/mushroom3D%20cloned/src/hardware/iotAdapter.ts), [src/hardware/useDeviceTelemetry.ts](file:///c:/mushroom3D%20cloned/src/hardware/useDeviceTelemetry.ts).

---

## 1. Current Hardware Status

- **Physical Raspberry Pi Connected:** **No.**
- **Active Adapter:** `SimulatedHardwareAdapter` (`SIM-PI-CHAMBER-01`, `mode: 'simulation'`).
- **Physical GPIO/I2C Pin Mapping:** **Unconfigured (`None`)** in [edge/raspberry_pi_agent.py](file:///c:/mushroom3D%20cloned/edge/raspberry_pi_agent.py#L29-L38) to avoid assuming undocumented wiring.

---

## 2. Backend Hardware Bridge ([server/hardwareBridge.ts](file:///c:/mushroom3D%20cloned/server/hardwareBridge.ts))

Both adapters implement `HardwareAdapter`:

### A. `SimulatedHardwareAdapter`
- Used in `simulation` (Demo / Digital Twin) mode.
- `sendCommand(commandId, patch)` immediately returns `{ status: 'ACKED', detail: 'Simulated PLC/Pi acknowledged command ...' }`.
- `getStatusSummary()` marks all 6 sensors as `SIMULATED` and actuators as `SIMULATED` (or `INTERLOCKED` when door open / water `<= 2%` / E-Stop active).

### B. `RaspberryPiHardwareAdapter`
- Used when an Administrator switches `operatingMode` to `'real_device'` (`POST /api/mode`).
- **Supported Ingestion Paths:**
  1. **REST:** `POST /api/hardware/telemetry` and `POST /api/hardware/ack` (guarded by `x-pi-secret` header via `verifyRaspberryPiSecret()`).
  2. **WebSocket:** `ws://<host>:4000/ws/pi` (authenticated via `x-pi-secret` handshake header).
  3. **MQTT:** Connects to `MQTT_BROKER_URL` if configured (`${prefix}/telemetry`, `${prefix}/ack`, `${prefix}/commands`).
- **Validation (`validateLiveTelemetryPacket`):**
  - Requires `source === 'LIVE_DEVICE'`, `quality === 'ok' | 'degraded'`, non-empty `deviceId`, ISO-8601 `timestamp`, boolean `doorClosed`, and bounded numbers (`temperatureC`, `humidityPct`, `co2Ppm`, `pressureDiffPa`, `airflowM3h`, `waterLevelPct`).
  - Rejects out-of-order timestamps and timestamps older than `12_000 ms` (`HARDWARE_TIMEOUT_MS`) or > `5_000 ms` in the future.
- **Offline & Stale Detection:**
  - `isOnline()` returns `false` if no packet arrived within the last `12_000 ms`.
  - `connectionStatus` transitions `'ONLINE' → 'STALE'` (if a previous packet existed) or `'OFFLINE'` (if none arrived), setting `dataSourceTag = 'OFFLINE_LAST_KNOWN'` and preserving `lastValidPacketAt`.
  - Verified by automated test (`server/ecosystem.test.ts:154-231`): commands return HTTP `409` while offline, and AI chat refuses to fabricate readings.

---

## 3. Sensor & Actuator Mapping Inventory

| Component | Spec Referenced in Code | Current Mode Binding | Physical Commissioning Gap |
|---|---|---|---|
| Temp / RH Array | `SHT35` / `SHT45` | `environment.temperature`, `environment.humidity` | I2C driver not implemented in `raspberry_pi_agent.py` |
| CO₂ Sensor | `SCD30` / `SCD41` | `environment.co2` | I2C driver not implemented |
| Differential Pressure | `SDP810` / `Magnehelic` | `environment.pressureDiffPa`, `environment.hepaFilterDpPa` | I2C / ADC driver not implemented |
| Door Sensor | Magnetic Reed Switch | `hygiene.doorOpen` | GPIO pin `None` |
| Water Tank Level | Ultrasonic / Float | `environment.waterTankLevelPct` | Analog/UART driver not implemented |
| Substrate Probe | `NPK + pH` Probe | `substrateMoisture`, `nitrogenMgKg`, `phosphorusMgKg`, `potassiumMgKg`, `substratePh` | RS-485/Modbus driver not implemented |
| Relays / PWM Actuators (10) | Humidifier, Heat, Cool, Exhaust, HEPA Blower, Circ Fans, Sprinklers, Feeding Pump, UV-C Air, UV-C Cavity | `controls.*` (`CH-01`..`CH-08`, `PWM-01`..`PWM-02`) | `apply_actuators()` in `raspberry_pi_agent.py` returns `accepted: False` safely until GPIO pins are mapped |

---

## 4. Integration Gaps Identified

1. **`edge/raspberry_pi_agent.py` is one-way + unimplemented:** `run_edge_loop()` only posts `telemetry` when `read_sensors()` is implemented; it does **not** connect to `/ws/pi` or MQTT to receive outbound commands from the backend (`sendCommand` in non-MQTT mode marks commands `SENT`, with no REST `GET /api/hardware/commands` poll endpoint exposed by `server/app.ts`!).
2. **`sensor_registry` SQLite table unused:** Defined in `server/db.ts:127`, but `hardwareBridge.ts` reconstructs static metadata via `buildDefaultSensors()` instead of reading calibrated records from SQLite.
3. **Legacy frontend adapter mismatch:** `src/hardware/iotAdapter.ts` & `useDeviceTelemetry.ts` remain from the earlier standalone frontend and are bypassed by `ChamberContext.tsx` when connected to the shared backend.
