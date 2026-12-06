# Urban Hyphae Chamber Operations

Local dashboard and 3D digital twin for the Urban Hyphae cultivation chamber. The default mode runs the simulation, fitted models, automation, histories and exports locally in the browser. No API key is needed.

## Run the demo

1. Run `npm install` and `npm run dev`, then open the URL printed by Vite.
2. On **Overview**, select **Door breach** and click **Run scenario**. Pressure drops, the simulated interlock holds outputs and the alarm is recorded. Click **Close simulated door** to observe recovery.
3. Select **HEPA degradation** and inspect **Agent console**. In addition to the rule alarm, three consecutive abnormal readings create an advisory model alert. **Restore nominal operation** clears the injected fault.
4. In **Tray vision**, compare **Early coverage**, **Dense coverage** and **Unusual color patch**. Upload a cropped JPEG, PNG or WebP to run the same model on your own image locally.
5. Open **Reports** for automatic minute summaries, maintenance sign-off and CSV export. Use **Batches** to choose the simulated active recipe and inspect shelf estimates. **Open HMI** exposes the twin's equipment controls.

The anomaly detector and pixel classifier fit parameters from reproducible synthetic training data. The 30-second forecast uses the existing physics engine. The research assistant classifies chamber questions locally and answers from the available records. The browser runs the simulation and logging while the dashboard is open. Synthetic recipes and model outputs require independent validation before any production use.

## Read-only device connection

Enter a REST URL in **Settings → Data source**. The browser polls every three seconds. The gateway must allow the dashboard origin through CORS and serve a fresh JSON object in this shape. Replace the example timestamp with the device's current UTC sample time on every new reading.

```json
{
  "source": "LIVE_DEVICE",
  "quality": "ok",
  "timestamp": "2026-12-05T10:00:00Z",
  "deviceId": "UH-001",
  "temperatureC": 25.1,
  "humidityPct": 82.4,
  "co2Ppm": 935,
  "pressureDiffPa": 9.1,
  "airflowM3h": 140,
  "doorClosed": true,
  "waterLevelPct": 64
}
```

The dashboard marks readings stale after a rejected poll, including invalid, out-of-order or over-12-second-old samples. Device history is kept for the open session and can be exported. In device mode, the assistant uses fresh packets only. The controller owns its outputs and hardware interlocks. The repository supplies a browser dashboard and gateway client. A deployed gateway, PLC firmware, authenticated persistence, onsite commissioning and production model validation depend on the physical installation.

## Digital twin features

- **Three 3D Chamber Models**
  - **Client 4×3 ft Enclosed Cabinet (`client_4x3_2ft`)**: 3 vertical shelf tiers spaced ~2 ft apart inside a 4 ft × 3 ft × ~6.2 ft enclosure.
  - **1,642 L Industrial SS304 Chamber (`industrial_1642l`)**: 4 adjustable SS304 trays with 75 mm PUF insulation and a separate technical compartment.
  - **Compact Polycarbonate Chamber (`compact_polycarbonate`)**: 4-tier transparent polycarbonate showcase.
- **Real-Time 3D Physics & Subsystems**
  - Overhead brass micro-sprinklers with downward spray cones, droplet clouds, surface splash ripples, and a **One-Shot Uniform Tray Spray** manifold (`70% IPA spirit` or `hydration mist`).
  - Volumetric light & germicidal rays: White full-spectrum LED, **660 nm Red Grow** rays, **Shielded 254 nm UV-C Intake Air Sterilizer** halo, and interlocked **Cavity UV-C** wave rings.
  - **Ultrasonic Piezo Humidifier (1.7 MHz)**, animated liquid bolus flow in **Feeding Pan & Pipework**, Heating/Cooling thermal plumes, and HEPA + full-height plenum anti-dead-air streamlines.
  - **8-Step Live How It Works Director** and 1-click **LIVE 3D FX** toggles.
- **7–10" Industrial Touchscreen HMI**
  - Live monitoring of Temp, RH, NDIR CO₂ (`SCD30/SCD41`), differential pressure (`SDP810 / Magnehelic`), HEPA ΔP, air changes/uniformity (`ACH`), substrate `N-P-K` & `pH`, feeding pan level, and warnings.
  - Differential pressure measurement schematic, **30-day growth curve (`Lag / Log / Stationary`)** scrubber, timestamped CSV data logger, alarm audio chimes, and **BOM (.CSV) / BOD Spec (.JSON)** export.

## Project Structure

```text
src/
├── App.tsx                       # Chamber provider and operations dashboard
├── main.tsx & index.css          # Application bootstrap & Tailwind styles
├── components/
│   ├── ChamberViewport3D.tsx     # Three.js viewport, 60fps effects & live showcase
│   ├── TouchscreenHmiModal.tsx   # Interactive 7–10" industrial HMI screen
│   ├── CanvasErrorBoundary.tsx   # WebGL error boundary
│   └── StatusText.tsx            # Contamination status indicator
├── context/ChamberContext.tsx    # Simulation loop & local persistence
├── hardware/                     # Validated REST polling and freshness checks
├── scene/
│   ├── chamberEquipment.ts       # Chamber 3D models & shared real-time effects
│   ├── myceliumSheetGeometry.ts  # Shelf & tray mechanical rails & mat textures
│   ├── studioEnvironment.ts      # Lab environment lighting & ground markers
│   └── textures.ts               # Procedural textures (HEPA, dial, growth mats)
├── simulation/
│   ├── engine.ts & engine.test.ts# Environmental physics, risk engine & tests
│   ├── seedData.ts               # Default chamber & batch telemetry
│   └── species.ts                # Growth recipes (30-day cycle)
├── types/chamber.ts              # Shared TypeScript interfaces
└── utils/                        # CSV export & Web Audio alarm utilities
```

## Scripts

```bash
npm install
npm run dev      # Start Vite dev server
npm run lint     # TypeScript type-check (tsc --noEmit)
npm run build    # Production bundle
npx tsx --test src/simulation/*.test.ts
```
