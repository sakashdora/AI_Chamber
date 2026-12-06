# Client Live Demonstration Guide (12-Step Scenario)

## Guided showcase

Open `/dashboard?view=showcase` and select **Start showcase**. The isolated simulator starts from a four-tray chamber, runs humidity recovery, then demonstrates the door safety hold. Use **Pause**, **Replay scene**, and the recorded timeline to discuss an individual reading, command, or 3D response. Select **Follow live** to return to the latest frame.

The comparison pairs identical 45-second humidity trials with AI dispatch disabled and enabled. Both use the same automatic recipe controls and safety rules. Recovery requires five consecutive seconds in range. The scorecard reports simulated recovery time, time in range, modeled water use, and actuator runtime.

Start the full ecosystem:
```bash
npm run dev
```

1. **Open Application A (3D Mycelium Chamber Monitoring):** Visit `http://localhost:3000/chamber`.
   - Inspect the 3D chamber, toggle **Cutaway / Explode**, switch between **1,642L**, **4×3 ft (3-Tier)**, and **Compact**, and observe the **Shared Telemetry & AI State** panel on the left.
2. **Open Application B (AI Control & Intelligence Dashboard):** Click **AI Control Dashboard** (or open `http://localhost:3000/dashboard` side-by-side).
   - Click **Sign In** and select **Fill Demo Admin** (`admin` / `admin123`) or **Fill Demo Operator** (`operator` / `operator123`).
   - Show live KPIs, system health score, WebSocket sync badge (`WS SYNC LIVE`), and active mode (`DEMO / DIGITAL TWIN (SIMULATED)`).
3. **Trigger Humidity Deviation:** In **Automation & Controls**, choose **Profile: Low Humidity Recovery (68% RH)** and click **Apply Profile**.
4. **Show Incoming Sensor Reading:** Observe the **Humidity KPI** drop to `68.0% RH` and appear on the **Live Sensors** trend graph.
5. **Show AI Analysis & Explanation:** Open **03 AI Intelligence** to inspect the newly logged **AI Decision Log** entry showing input readings (`68.0%`), target (`90%`), risk level, and plain-English explanation.
6. **Show Safety Validation:** Return to **Automation & Controls**. The **AI action trace** shows the sensor input, requested action, safety result, and simulator acknowledgement. The same action reference appears on the telemetry chart and the selected 3D component.
7. **Locate the Humidifier:** Click **Locate in 3D** to center the highlighted humidifier. Its label shows the current actuator state. **Command History** shows the linked command acknowledgement.
8. **Compare with the Full Chamber:** Use **Full view** to open the standalone twin. Both views receive shared state and show the mist effect as humidity recovers.
   - **Live chamber changes** records observed equipment and door transitions. Select an entry to locate the changed part in the twin. **Follow latest change** resumes automatic selection.
   - Choose **Observe trays** to select a shelf in 3D and watch its estimated temperature, humidity, CO₂, and air speed. Samples accumulate while the dashboard is open. The observation screen identifies the data source and camera availability.
9. **Demonstrate Ventilation & Temperature Control:** Run **Demo: CO₂ Spike (1,950 ppm)** and **Demo: Temp Spike (31.8 °C)** to trigger automated CO₂ purge (exhaust fan spin + green airflow streamlines) and refrigeration cooling (cyan cooling plume + cyan tech bay lamp).
10. **Demonstrate Nutrition Management & Production Stages:**
    - Open **05 Production**: step the lifecycle scrubber across stages or click **Play Growth** and watch the 3D mycelium mats evolve across shelves.
    - Open **06 Nutrition & Substrate**: select a nutrient, enter a calibrated dose, check the **human approval** box, and execute the feeding command (watch the 3D feeding pipe bolus beads animate in Application A).
11. **Trigger Abnormal Fault & Recovery:** Run **Fault: Door Breach** or **Fault: HEPA Degradation**.
    - Show critical alert generation, 3D red/amber component highlight, safety interlock hold, **07 Contamination & Anomaly Detection**, and **08 Process Flowcharts** (including Emergency Shutdown).
    - Click **Restore Nominal Operation** (or close door) to show automatic recovery.
12. **Show Complete Audit, Logs & Grounded AI Assistant:**
    - Inspect **03 AI Intelligence** decision logs, **04 Command History**, and ask **10 AI Assistant** *"What is happening inside the chamber?"* and *"Why did the fan activate?"*.
