# Visual & Functional Evidence Index

| Requirement | Evidence Files in This Package | Verified Facts |
|---|---|---|
| **1. Full-res 3D Chamber screenshots** | `screenshots/01_chamber_3d_1080p.png`, `screenshots/01b_chamber_3d_hmi_modal_1080p.png` | `1920×1080` WebGL render + 7–10" HMI modal + live `SIMULATED TWIN` & `WS SYNC` badges |
| **2. All 10 AI Dashboard pages** | `screenshots/02_dash_p01_ai_overview.png` through `screenshots/11_dash_p10_ai_assistant.png` | All 10 pages captured at `1920×1080` from the live running server |
| **3. Humidity control demonstration recording** | `recordings/01_humidity_control_demo.mp4`, `logs/humidity_e2e_events_and_ws.json` | Shows nominal (`90.8%`) → `humidity_low` (`68.0%`) → AI Decision → Safety `APPROVED` → `SIMULATED_ACK` → WebSocket 1 Hz recovery → 3D Chamber update |
| **4. Both applications side-by-side recording** | `recordings/02_side_by_side_sync.mp4` | Dual `960×1080` tabs (`/dashboard` left, `/chamber` right) synchronized live via `/ws` across `humidity_low`, `co2_spike`, `temp_high`, `door_breach`, and `nominal` |
| **5. AI decision process, provider & fallback status** | `screenshots/04_dash_p03_ai_intelligence.png`, `screenshots/11_dash_p10_ai_assistant.png`, `logs/ai_decision_and_fallback_log.json` | Shows `activeAiProvider: "groq"` (`openai/gpt-oss-120b`), actual `HTTP 429` TPD quota error, and automatic fallback to `local_deterministic` (`gaussian-physics-rules-v1`) |
| **6. Sensor readings changing & 3D animations** | `recordings/03_sensor_and_3d_animations.mp4`, `logs/humidity_e2e_events_and_ws.json` | Demonstrates mist particles, fan/airflow changes, cyan cooling plume, door swing + red alarm, and recovery |
| **7. Hardware management & Raspberry Pi status** | `screenshots/10_dash_p09_hardware_simulated.png`, `screenshots/10b_dash_p09_hardware_pi_offline.png`, `logs/hardware_offline_verification.json` | Honestly shows `SIMULATED` mode vs. `OFFLINE` (`real_device`) with unmapped GPIO/I2C placeholders and `HTTP 409` command blocking |
| **8. Nutrition & substrate management** | `screenshots/07_dash_p06_nutrition_substrate.png` | Shows live NPK (`192.4 / 67.1 / 147.4`), pH (`6.10`), inventory (`12.1 L` MEB after dose), and audited `SIMULATED_DISPENSE` feeding history |
| **9. All 8 process flowcharts** | `screenshots/flowcharts/flowchart_01.png` through `flowchart_08.png` | All 8 interactive workflows captured at `1920×1080` |
| **10. Mobile responsiveness** | `screenshots/mobile_01_dashboard_390x844.png`, `screenshots/mobile_02_chamber_390x844.png` | Captures `390×844` layout honestly (including sidebar stacking on Dashboard and HUD overlap on 3D Chamber) |

### Functional vs. Simulated Control Summary
- **Functional (Live Backend + SQLite + Safety Engine + WS):** Auth/RBAC login, Emergency Stop & Admin reset, safety bounds & interlock rejection (`409`), WebSocket state broadcasting, SQLite persistence (`telemetry_samples`, `ai_decision_logs`, `command_history`, `nutrient_inventory`, `feeding_history`, `audit_logs`), human-approved dosing gate, and real-device offline detection.
- **Simulated:** All sensor values (`temperature`, `humidity`, `co2`, `pressureDiffPa`, `hepaFilterDpPa`, `substrateMoisture`, `NPK`, `pH`, `waterTankLevelPct`), hardware acknowledgements (`SIMULATED_ACK`), feeding pump actuation (`SIMULATED_DISPENSE`), and fault scenarios.
- **Unconnected / Uncommissioned:** Physical Raspberry Pi GPIO/I2C drivers (`edge/raspberry_pi_agent.py`) and live `xAI Grok` / `NVIDIA NIM` API keys.
