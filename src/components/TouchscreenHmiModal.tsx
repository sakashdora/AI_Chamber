import React, { useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Bell,
  Check,
  Clock,
  Cpu,
  Database,
  DoorOpen,
  Download,
  Droplets,
  Fan,
  Flame,
  Gauge,
  Lightbulb,
  RefreshCw,
  Snowflake,
  Volume2,
  VolumeX,
  Wifi,
  X,
} from 'lucide-react';
import { useChamber } from '../context/ChamberContext';
import {
  compute30DayGrowthCurve,
  getGrowthPhaseFromProgress,
} from '../simulation/engine';
import { playAlarmPulse } from '../utils/alarmSound';
import { downloadCsvFile } from '../utils/exportCsv';

function downloadJsonFile(filename: string, data: unknown): void {
  const blob = new Blob([JSON.stringify(data, null, 2)], {
    type: 'application/json;charset=utf-8;',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

type HmiTab = 'monitor' | 'controls' | 'ventloop' | 'growth' | 'logger' | 'alarms' | 'equipment';

interface TouchscreenHmiModalProps {
  open: boolean;
  onClose: () => void;
}

const EQUIPMENT_PURCHASE_LIST = [
  { eq: 'HEPA H13/H14 Filter', qty: '1', purpose: 'Filter incoming air at lower fresh-air inlet' },
  { eq: 'Adjustable Inline Supply Fan', qty: '1', purpose: 'Supply fresh air proportionally into vertical duct' },
  { eq: 'Upper Opposite Exhaust Fan', qty: '1', purpose: 'Remove stale CO₂-rich air from upper opposite side' },
  { eq: 'Full-Height Air Distribution Duct + Circ Fans', qty: '1 + 3', purpose: 'Sterile uniform laminar flow across 3 tiers (~2 ft apart)' },
  { eq: 'Shielded UV-C Air Sterilizer (254 nm)', qty: '1', purpose: 'In-duct germicidal sterilization of incoming fresh air' },
  { eq: 'Ultrasonic Piezo Humidifier (1.7 MHz)', qty: '1', purpose: 'High-efficiency fine mist injection (0–950 mL/hr)' },
  { eq: 'Heating + Cooling Elements + Status Lights', qty: '1 set', purpose: 'PID thermal regulation with amber/cyan panel indicators' },
  { eq: 'White + Red (660 nm) + Cavity UV-C Lights', qty: '3 bars', purpose: 'Growth illumination, 660nm priming & between-batch UV sanitize' },
  { eq: 'Feeding Pan + Solenoid Supply Pipe', qty: '1 set', purpose: 'External nutrient/moisture broth feed with level sensing' },
  { eq: 'One-Shot Motorized Tray Spray Manifold', qty: '1', purpose: 'Single uniform pass of 70% IPA spirit or hydration mist' },
  { eq: 'Substrate NPK & pH Sensor Probe', qty: '1', purpose: 'Measures bed Nitrogen, Phosphorus, Potassium & pH (5.2–6.2)' },
  { eq: 'CO₂ (SCD30/SCD41), Temp/RH & ΔP (SDP810)', qty: '1 set', purpose: 'ESP32 + Siemens/Schneider PLC closed-loop sensing' },
];

export const TouchscreenHmiModal: React.FC<TouchscreenHmiModalProps> = ({ open, onClose }) => {
  const {
    state,
    activeBatch,
    activeStageTarget,
    shelfReadings,
    setBatchProgress,
    updateControls,
    updateEnvironmentDirect,
    toggleDoor,
    refillWaterTank,
    refillFeedingPan,
    triggerTraySprayOnce,
    simulateHepaCondition,
    acknowledgeAlert,
    resolveAlert,
    applyDemoScenario,
  } = useChamber();

  const [tab, setTab] = useState<HmiTab>('monitor');

  if (!open) return null;

  const { environment: env, controls: ctrl, hygiene } = state;
  const unresolvedAlerts = state.alerts.filter((a) => !a.resolved);
  const criticalCount = unresolvedAlerts.filter((a) => a.level === 'CRITICAL').length;
  const warningCount = unresolvedAlerts.filter((a) => a.level === 'WARNING').length;

  const isCo2AboveTarget = env.co2 > ctrl.co2TargetPpm;
  const isDoorWarn = hygiene.doorOpen && hygiene.doorOpenSinceSec >= hygiene.doorOpenAlertThresholdSec;
  const isWaterWarn = env.waterTankLevelPct < 20;
  const isHepaWarn = env.hepaFilterDpPa >= 180 || env.hepaStatus !== 'Nominal';
  const growthCurve30 = compute30DayGrowthCurve(30);
  const phase30 = getGrowthPhaseFromProgress(activeBatch.growthProgress, 30);
  const chamberLabel =
    state.viewport.chamberModel === 'client_4x3_2ft'
      ? 'Client 4×3×6.2 ft Enclosed (3 Tiers · ~2 ft)'
      : state.viewport.chamberModel === 'industrial_1642l'
        ? '1,642 L SS304 Chamber (5 Levels)'
        : 'Compact Polycarbonate (4 Levels)';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-3 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label="7-10 inch Industrial Touchscreen HMI"
    >
      {/* Industrial 7–10" Touchscreen Bezel */}
      <div className="w-full max-w-[1040px] max-h-[92vh] flex flex-col border-[6px] border-[#1f2933] bg-[#091118] shadow-2xl ring-1 ring-[#38b77c]/40">
        {/* Top HMI Hardware Status Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1b2a36] bg-[#0e1923] px-4 py-3">
          <div className="flex items-center gap-3">
            <span className="h-2.5 w-2.5 rounded-full bg-[#38b77c]" />
            <div>
              <p className="text-xs font-mono-tabular font-bold tracking-wide text-[#7be0ad]">
                7–10&quot; INDUSTRIAL TOUCHSCREEN HMI · SIMULATION
              </p>
              <p className="text-[11px] font-mono-tabular text-[#8fa4b8]">
                {chamberLabel} · {activeStageTarget.shortName} · Day {phase30.day}/30 ({phase30.phase})
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono-tabular">
            <span className="inline-flex items-center gap-1 border border-[#233746] bg-[#10202b] px-2 py-1 text-[#93c5fd]">
              <Wifi className="h-3 w-3 text-[#38b77c]" />
              <span>ETH / Wi-Fi</span>
            </span>
            <span className="inline-flex items-center gap-1 border border-[#233746] bg-[#10202b] px-2 py-1 text-[#7be0ad]">
              <Database className="h-3 w-3" />
              <span>LOGGER ({state.dataLogger.length})</span>
            </span>
            <button
              type="button"
              onClick={() => {
                const nextMuted = !ctrl.alarmMuted;
                updateControls({ alarmMuted: nextMuted });
                if (!nextMuted) playAlarmPulse('WARNING');
              }}
              className={`inline-flex items-center gap-1 border px-2 py-1 transition-colors ${
                ctrl.audibleAlarmEnabled && !ctrl.alarmMuted
                  ? 'border-[#2e9e6b]/60 bg-[#12291f] text-[#7be0ad]'
                  : 'border-[#5c2c2c] bg-[#261618] text-[#fca5a5]'
              }`}
            >
              {ctrl.audibleAlarmEnabled && !ctrl.alarmMuted ? (
                <Volume2 className="h-3 w-3" />
              ) : (
                <VolumeX className="h-3 w-3" />
              )}
              <span>{ctrl.alarmMuted ? 'MUTED' : 'ALARM AUDIO'}</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close Touchscreen HMI"
              className="inline-flex items-center gap-1 border border-[#324353] bg-[#15202b] px-2.5 py-1 text-[#eef2f5] hover:bg-[#1e2d3b]"
            >
              <X className="h-3.5 w-3.5" />
              <span>Close HMI</span>
            </button>
          </div>
        </div>

        {/* HMI Touch Navigation Tabs */}
        <div
          className="flex flex-wrap gap-1 border-b border-[#1b2a36] bg-[#0b151e] px-3 py-2"
          role="tablist"
          aria-label="Touchscreen HMI tabs"
        >
          {(
            [
              ['monitor', '1. Live Monitor'],
              ['controls', '2. Controls, Lights & Spray'],
              ['ventloop', '3. Sterile Air & ΔP Guide'],
              ['growth', '4. 30-Day Growth (Lag/Log)'],
              ['logger', '5. Data Logger'],
              ['alarms', `6. Alarms (${unresolvedAlerts.length})`],
              ['equipment', '7. Hardware & BOD / BOM'],
            ] as Array<[HmiTab, string]>
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              onClick={() => setTab(id)}
              className={`px-3 py-2 text-xs font-mono-tabular font-semibold transition-colors whitespace-nowrap ${
                tab === id
                  ? 'bg-[#2e9e6b] text-[#06120c]'
                  : 'bg-[#121e28] text-[#a5b5c5] hover:bg-[#1a2a38] hover:text-white'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Active Warning Strip inside HMI */}
        {(isDoorWarn || isWaterWarn || isHepaWarn || criticalCount > 0 || warningCount > 0) && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#6e2d2d] bg-[#241315] px-4 py-2 text-xs font-mono-tabular text-[#fca5a5]">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-[#f87171] shrink-0" />
              <span>
                ACTIVE WARNINGS:{' '}
                {[
                  isDoorWarn ? `Door Open (${hygiene.doorOpenSinceSec}s)` : null,
                  isWaterWarn ? `Water Tank Low (${env.waterTankLevelPct.toFixed(0)}%)` : null,
                  isHepaWarn ? `HEPA ΔP ${env.hepaFilterDpPa} Pa (${env.hepaStatus})` : null,
                  !isDoorWarn && !isWaterWarn && !isHepaWarn
                    ? `${criticalCount} Critical · ${warningCount} Warning`
                    : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setTab('alarms')}
              className="border border-[#fca5a5]/40 bg-[#3a1a1d] px-2.5 py-0.5 text-[11px] hover:bg-[#4c2226]"
            >
              Open Alarms
            </button>
          </div>
        )}

        {/* HMI Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {tab === 'monitor' && (
            <div className="space-y-4">
              {/* 9 Required Monitoring Parameters Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 font-mono-tabular">
                {/* 1. Temperature */}
                <div className="border border-[#1d2e3d] bg-[#0f1a24] p-3.5 space-y-2">
                  <div className="flex items-center justify-between text-[11px] text-[#8fa4b8]">
                    <span>1. TEMPERATURE</span>
                    <span className="text-[#38bdf8]">SETPOINT {ctrl.tempSetpoint.toFixed(1)}°C</span>
                  </div>
                  <div className="flex items-baseline justify-between">
                    <span className="text-2xl font-bold text-[#38bdf8]">
                      {env.temperature.toFixed(1)}°C
                    </span>
                    <div className="flex gap-1">
                      <button
                        type="button"
                        onClick={() => updateControls({ tempSetpoint: Number((ctrl.tempSetpoint - 0.5).toFixed(1)) })}
                        className="border border-[#2a3c4d] bg-[#16232f] px-2 py-0.5 text-xs text-white hover:bg-[#1f3142]"
                      >
                        -0.5
                      </button>
                      <button
                        type="button"
                        onClick={() => updateControls({ tempSetpoint: Number((ctrl.tempSetpoint + 0.5).toFixed(1)) })}
                        className="border border-[#2a3c4d] bg-[#16232f] px-2 py-0.5 text-xs text-white hover:bg-[#1f3142]"
                      >
                        +0.5
                      </button>
                    </div>
                  </div>
                  <p className="text-[10px] text-[#7c92a6]">
                    {ctrl.coolingOn ? 'Cooling Active' : ctrl.heatingOn ? 'Heating Active' : 'Thermal Stable'} · Safe {activeStageTarget.tempMin}–{activeStageTarget.tempMax}°C
                  </p>
                </div>

                {/* 2. Relative Humidity */}
                <div className="border border-[#1d2e3d] bg-[#0f1a24] p-3.5 space-y-2">
                  <div className="flex items-center justify-between text-[11px] text-[#8fa4b8]">
                    <span>2. RELATIVE HUMIDITY</span>
                    <span className="text-[#47c98e]">TARGET {ctrl.humidityTarget}%</span>
                  </div>
                  <div className="flex items-baseline justify-between">
                    <span className="text-2xl font-bold text-[#47c98e]">
                      {env.humidity.toFixed(1)}%
                    </span>
                    <div className="flex gap-1">
                      <button
                        type="button"
                        onClick={() => updateControls({ humidityTarget: Math.max(55, ctrl.humidityTarget - 1) })}
                        className="border border-[#2a3c4d] bg-[#16232f] px-2 py-0.5 text-xs text-white hover:bg-[#1f3142]"
                      >
                        -1%
                      </button>
                      <button
                        type="button"
                        onClick={() => updateControls({ humidityTarget: Math.min(97, ctrl.humidityTarget + 1) })}
                        className="border border-[#2a3c4d] bg-[#16232f] px-2 py-0.5 text-xs text-white hover:bg-[#1f3142]"
                      >
                        +1%
                      </button>
                    </div>
                  </div>
                  <p className="text-[10px] text-[#7c92a6]">
                    Ultrasonic {ctrl.ultrasonicHumidifierOn ? `${env.ultrasonicMistOutputMlHr} mL/hr` : 'OFF'} · Sprinkler {ctrl.sprinklerOn ? `${env.sprinklerFlowLpm.toFixed(1)} L/m` : 'OFF'}
                  </p>
                </div>

                {/* 3. CO2 */}
                <div className="border border-[#1d2e3d] bg-[#0f1a24] p-3.5 space-y-2">
                  <div className="flex items-center justify-between text-[11px] text-[#8fa4b8]">
                    <span>3. CO₂ (NDIR / SCD41)</span>
                    <span className="text-[#f5b65b]">LIMIT {ctrl.co2TargetPpm} ppm</span>
                  </div>
                  <div className="flex items-baseline justify-between">
                    <span className="text-2xl font-bold text-[#f5b65b]">{env.co2} ppm</span>
                    <span
                      className={`px-1.5 py-0.5 text-[10px] ${
                        env.esp32VentState === 'PURGING_CO2'
                          ? 'bg-[#362610] text-[#f5b65b]'
                          : 'bg-[#122b20] text-[#7be0ad]'
                      }`}
                    >
                      {env.esp32VentState}
                    </span>
                  </div>
                  <p className="text-[10px] text-[#7c92a6]">
                    ESP32 checks limit continuously &amp; adjusts fresh-air exchange
                  </p>
                </div>

                {/* 4. Air Pressure */}
                <div className="border border-[#1d2e3d] bg-[#0f1a24] p-3.5 space-y-2">
                  <div className="flex items-center justify-between text-[11px] text-[#8fa4b8]">
                    <span>4. CHAMBER PRESSURE</span>
                    <Gauge className="h-3.5 w-3.5 text-[#a5b4fc]" />
                  </div>
                  <p className="text-2xl font-bold text-[#a5b4fc]">
                    +{env.pressureDiffPa.toFixed(1)} Pa
                  </p>
                  <p className="text-[10px] text-[#7c92a6]">
                    Positive containment target ≥ +{activeStageTarget.pressureDiffMinPa} Pa
                  </p>
                </div>

                {/* 5. Airflow */}
                <div className="border border-[#1d2e3d] bg-[#0f1a24] p-3.5 space-y-2">
                  <div className="flex items-center justify-between text-[11px] text-[#8fa4b8]">
                    <span>5. STERILE AIRFLOW &amp; UNIFORMITY</span>
                    <span className={env.airSterilized ? 'text-[#c084fc]' : 'text-[#f5b65b]'}>
                      {env.airSterilized ? 'UV-C + HEPA STERILE' : 'RAW AIR'}
                    </span>
                  </div>
                  <p className="text-2xl font-bold text-[#eef2f5]">
                    {env.airflowM3h} m³/h{' '}
                    <span className="text-xs font-normal text-[#7be0ad]">
                      ({env.airChangesPerHour} ACH · {env.airflowUniformityPct}%)
                    </span>
                  </p>
                  <p className="text-[10px] text-[#7c92a6]">
                    Inline {ctrl.freshAirInletPct}% · Exhaust {ctrl.exhaustFanOn ? 'ON' : 'OFF'} · Circ {ctrl.circulationFansOn ? `${ctrl.circulationFanSpeedPct}%` : 'OFF'}
                  </p>
                </div>

                {/* 6. Filter Condition */}
                <div className="border border-[#1d2e3d] bg-[#0f1a24] p-3.5 space-y-2">
                  <div className="flex items-center justify-between text-[11px] text-[#8fa4b8]">
                    <span>6. HEPA FILTER CONDITION</span>
                    <span className={isHepaWarn ? 'text-[#f5b65b]' : 'text-[#7be0ad]'}>
                      {env.hepaStatus.toUpperCase()}
                    </span>
                  </div>
                  <p className="text-2xl font-bold text-[#eef2f5]">
                    {env.hepaFilterDpPa} Pa <span className="text-xs font-normal text-[#8fa4b8]">ΔP</span>
                  </p>
                  <p className="text-[10px] text-[#7c92a6]">
                    Efficiency {env.hepaEfficiencyPct.toFixed(1)}% · {Math.round(env.hepaHoursUsed)}/{env.hepaMaxHours} hrs
                  </p>
                </div>

                {/* 7. Lighting */}
                <div className="border border-[#1d2e3d] bg-[#0f1a24] p-3.5 space-y-2">
                  <div className="flex items-center justify-between text-[11px] text-[#8fa4b8]">
                    <span>7. LIGHTING &amp; SCHEDULE</span>
                    <Lightbulb className={`h-3.5 w-3.5 ${ctrl.lightingOn ? 'text-[#fde047]' : 'text-[#64748b]'}`} />
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-xl font-bold text-[#eef2f5]">
                      {ctrl.lightingOn ? `ON (${env.lightLux} lux)` : 'OFF'}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        updateControls({
                          lightingScheduleEnabled: false,
                          lightingOn: !ctrl.lightingOn,
                        })
                      }
                      className="border border-[#2a3c4d] bg-[#16232f] px-2.5 py-1 text-[11px] text-[#eef2f5] hover:bg-[#1f3142]"
                    >
                      Toggle
                    </button>
                  </div>
                  <p className="text-[10px] text-[#7c92a6]">
                    White LED {ctrl.lightingOn ? 'ON' : 'OFF'} · Red 660nm {ctrl.redLightOn ? 'ON' : 'OFF'} · UV Air {ctrl.uvAirSterilizerOn ? 'ON' : 'OFF'}
                  </p>
                </div>

                {/* 8. Door Status */}
                <div className="border border-[#1d2e3d] bg-[#0f1a24] p-3.5 space-y-2">
                  <div className="flex items-center justify-between text-[11px] text-[#8fa4b8]">
                    <span>8. DOOR STATUS &amp; WARNING</span>
                    <DoorOpen className={`h-3.5 w-3.5 ${hygiene.doorOpen ? 'text-[#f87171]' : 'text-[#38b77c]'}`} />
                  </div>
                  <div className="flex items-center justify-between">
                    <span
                      className={`text-xl font-bold ${
                        hygiene.doorOpen ? 'text-[#f87171]' : 'text-[#38b77c]'
                      }`}
                    >
                      {hygiene.doorOpen ? `OPEN (${hygiene.doorOpenSinceSec}s)` : 'CLOSED / SEALED'}
                    </span>
                    <button
                      type="button"
                      onClick={() => toggleDoor()}
                      className="border border-[#2a3c4d] bg-[#16232f] px-2.5 py-1 text-[11px] text-[#eef2f5] hover:bg-[#1f3142]"
                    >
                      {hygiene.doorOpen ? 'Close' : 'Open'}
                    </button>
                  </div>
                  <p className="text-[10px] text-[#7c92a6]">
                    Door-open warning triggers at {hygiene.doorOpenAlertThresholdSec}s
                  </p>
                </div>

                {/* 9. Water Level */}
                <div className="border border-[#1d2e3d] bg-[#0f1a24] p-3.5 space-y-2">
                  <div className="flex items-center justify-between text-[11px] text-[#8fa4b8]">
                    <span>9. HUMIDIFIER WATER LEVEL</span>
                    <Droplets className={`h-3.5 w-3.5 ${isWaterWarn ? 'text-[#f5b65b]' : 'text-[#38bdf8]'}`} />
                  </div>
                  <div className="flex items-center justify-between">
                    <span
                      className={`text-xl font-bold ${
                        isWaterWarn ? 'text-[#f5b65b]' : 'text-[#38bdf8]'
                      }`}
                    >
                      {env.waterTankLevelPct.toFixed(1)}%
                    </span>
                    <button
                      type="button"
                      onClick={refillWaterTank}
                      className="border border-[#2a3c4d] bg-[#16232f] px-2.5 py-1 text-[11px] text-[#eef2f5] hover:bg-[#1f3142]"
                    >
                      Refill 100%
                    </button>
                  </div>
                  <div className="h-1.5 bg-[#1b2936]">
                    <div
                      className={`h-full ${isWaterWarn ? 'bg-[#f5b65b]' : 'bg-[#38bdf8]'}`}
                      style={{ width: `${env.waterTankLevelPct}%` }}
                    />
                  </div>
                </div>
              </div>

              {/* Client Substrate Nutrients (NPK + pH), Feeding Pan & 1-Shot Spray Strip */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 font-mono-tabular">
                <div className="border border-[#1d2e3d] bg-[#0f1a24] p-3 space-y-1">
                  <span className="text-[10px] text-[#8fa4b8] block">
                    SUBSTRATE NPK (BED PROBE · mg/kg)
                  </span>
                  <div className="flex items-center gap-3 text-sm font-bold">
                    <span className="text-[#4ade80]">N {env.nitrogenMgKg}</span>
                    <span className="text-[#fbbf24]">P {env.phosphorusMgKg}</span>
                    <span className="text-[#a5b4fc]">K {env.potassiumMgKg}</span>
                  </div>
                  <p className="text-[10px] text-[#7c92a6]">
                    Substrate pH:{' '}
                    <strong className={env.substratePh < 5.0 || env.substratePh > 6.5 ? 'text-[#f87171]' : 'text-[#7be0ad]'}>
                      {env.substratePh.toFixed(2)}
                    </strong>{' '}
                    (Target 5.2–6.2)
                  </p>
                </div>

                <div className="border border-[#1d2e3d] bg-[#0f1a24] p-3 space-y-1.5">
                  <div className="flex items-center justify-between text-[10px] text-[#8fa4b8]">
                    <span>FEEDING PAN + PIPEWORK</span>
                    <span className="text-[#38bdf8]">{env.feedingPanLevelPct.toFixed(0)}%</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[#eef2f5]">
                      Pump: {ctrl.feedingPumpOn ? 'FEEDING' : 'STANDBY'}
                    </span>
                    <button
                      type="button"
                      onClick={refillFeedingPan}
                      className="border border-[#2a3c4d] bg-[#16232f] px-2 py-0.5 text-[10px] text-[#93c5fd] hover:bg-[#1f3142]"
                    >
                      Refill Pan
                    </button>
                  </div>
                  <div className="h-1 bg-[#1b2936]">
                    <div className="h-full bg-[#22d3ee]" style={{ width: `${env.feedingPanLevelPct}%` }} />
                  </div>
                </div>

                <div className="border border-[#1d2e3d] bg-[#0f1a24] p-3 space-y-1.5">
                  <div className="flex items-center justify-between text-[10px] text-[#8fa4b8]">
                    <span>1-SHOT TRAY SPRAY BAR</span>
                    <span className="text-[#c084fc]">{env.sprayCyclesCompleted} passes</span>
                  </div>
                  <button
                    type="button"
                    disabled={env.sprayOnceActive}
                    onClick={() => triggerTraySprayOnce('spirit_ipa')}
                    className={`w-full py-1 text-[11px] font-semibold ${
                      env.sprayOnceActive
                        ? 'bg-[#6b21a8] text-white'
                        : 'border border-[#a855f7]/60 bg-[#221333] text-[#d8b4fe] hover:bg-[#2f1a46]'
                    }`}
                  >
                    {env.sprayOnceActive
                      ? `Spraying ${env.sprayAgentMode === 'spirit_ipa' ? 'IPA' : 'Mist'} (${env.sprayOnceRemainingSec.toFixed(1)}s)`
                      : 'Trigger Spirit Spray (Once)'}
                  </button>
                </div>
              </div>
            </div>
          )}

          {tab === 'controls' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              {/* Climate & CO2 Setpoints */}
              <div className="border border-[#1d2e3d] bg-[#0f1a24] p-4 space-y-3.5">
                <div className="flex items-center justify-between border-b border-[#1b2a36] pb-2">
                  <span className="font-mono-tabular font-semibold text-[#7be0ad]">
                    PLC / ESP32 SETPOINTS
                  </span>
                  <button
                    type="button"
                    onClick={() => updateControls({ autoControlEnabled: !ctrl.autoControlEnabled })}
                    className={`px-2.5 py-1 text-[11px] font-mono-tabular font-semibold ${
                      ctrl.autoControlEnabled
                        ? 'bg-[#2e9e6b] text-[#06120c]'
                        : 'border border-[#2e3e4d] bg-[#16232f] text-[#cbd5e1]'
                    }`}
                  >
                    AUTO LOOP: {ctrl.autoControlEnabled ? 'ON' : 'MANUAL'}
                  </button>
                </div>

                <div>
                  <div className="flex justify-between mb-1 font-mono-tabular">
                    <span>Temperature Setpoint</span>
                    <span className="text-[#38bdf8]">{ctrl.tempSetpoint.toFixed(1)} °C</span>
                  </div>
                  <input
                    type="range"
                    min={12}
                    max={32}
                    step={0.5}
                    value={ctrl.tempSetpoint}
                    onChange={(e) => updateControls({ tempSetpoint: Number(e.target.value) })}
                    className="w-full"
                  />
                </div>

                <div>
                  <div className="flex justify-between mb-1 font-mono-tabular">
                    <span>Relative Humidity Target</span>
                    <span className="text-[#47c98e]">{ctrl.humidityTarget}% RH</span>
                  </div>
                  <input
                    type="range"
                    min={55}
                    max={97}
                    step={1}
                    value={ctrl.humidityTarget}
                    onChange={(e) => updateControls({ humidityTarget: Number(e.target.value) })}
                    className="w-full"
                  />
                </div>

                <div>
                  <div className="flex justify-between mb-1 font-mono-tabular">
                    <span>CO₂ Limit (ESP32 Vent Trigger)</span>
                    <span className="text-[#f5b65b]">{ctrl.co2TargetPpm} ppm</span>
                  </div>
                  <input
                    type="range"
                    min={600}
                    max={2500}
                    step={50}
                    value={ctrl.co2TargetPpm}
                    onChange={(e) => updateControls({ co2TargetPpm: Number(e.target.value) })}
                    className="w-full"
                  />
                </div>

                <div>
                  <div className="flex justify-between mb-1 font-mono-tabular">
                    <span>Adjustable Inline Supply Fan</span>
                    <span className="text-[#7be0ad]">{ctrl.freshAirInletPct}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={5}
                    value={ctrl.freshAirInletPct}
                    onChange={(e) => updateControls({ freshAirInletPct: Number(e.target.value) })}
                    className="w-full"
                  />
                </div>

                <div className="grid grid-cols-3 gap-2 pt-1 font-mono-tabular">
                  <button
                    type="button"
                    onClick={() =>
                      updateControls({ autoControlEnabled: false, coolingOn: !ctrl.coolingOn, heatingOn: false })
                    }
                    className={`inline-flex items-center justify-center gap-1 py-2 ${
                      ctrl.coolingOn ? 'bg-[#2563eb] text-white' : 'border border-[#2a3c4d] bg-[#15202b] text-[#9fb0c0]'
                    }`}
                  >
                    <Snowflake className="h-3.5 w-3.5" />
                    <span>Cool</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      updateControls({ autoControlEnabled: false, heatingOn: !ctrl.heatingOn, coolingOn: false })
                    }
                    className={`inline-flex items-center justify-center gap-1 py-2 ${
                      ctrl.heatingOn ? 'bg-[#d97724] text-white' : 'border border-[#2a3c4d] bg-[#15202b] text-[#9fb0c0]'
                    }`}
                  >
                    <Flame className="h-3.5 w-3.5" />
                    <span>Heat</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      updateControls({
                        autoControlEnabled: false,
                        mistingOn: !ctrl.mistingOn,
                        humidifierOn: !ctrl.mistingOn,
                        ultrasonicHumidifierOn: !ctrl.ultrasonicHumidifierOn,
                      })
                    }
                    className={`inline-flex items-center justify-center gap-1 py-2 ${
                      ctrl.ultrasonicHumidifierOn || ctrl.mistingOn || ctrl.humidifierOn
                        ? 'bg-[#0ea5e9] text-[#04111a] font-semibold'
                        : 'border border-[#2a3c4d] bg-[#15202b] text-[#9fb0c0]'
                    }`}
                  >
                    <Droplets className="h-3.5 w-3.5" />
                    <span>Ultrasonic Mist</span>
                  </button>
                </div>

                {/* Ultrasonic Humidifier + Feeding Pan Pipe + 1-Shot Tray Spray Bar */}
                <div className="border-t border-[#1b2a36] pt-3 space-y-2.5 font-mono-tabular">
                  <div className="grid grid-cols-3 gap-2">
                    <button
                      type="button"
                      onClick={() => updateControls({ sprinklerOn: !ctrl.sprinklerOn })}
                      className={`py-1.5 px-2 text-[11px] font-semibold ${
                        ctrl.sprinklerOn
                          ? 'bg-[#0284c7] text-white'
                          : 'border border-[#2a3c4d] bg-[#15202b] text-[#9fb0c0]'
                      }`}
                    >
                      Sprinkler: {ctrl.sprinklerOn ? 'ON' : 'OFF'}
                    </button>
                    <button
                      type="button"
                      onClick={() => updateControls({ feedingPumpOn: !ctrl.feedingPumpOn })}
                      className={`py-1.5 px-2 text-[11px] font-semibold ${
                        ctrl.feedingPumpOn
                          ? 'bg-[#0891b2] text-white'
                          : 'border border-[#2a3c4d] bg-[#15202b] text-[#9fb0c0]'
                      }`}
                    >
                      Feed Pipe: {ctrl.feedingPumpOn ? 'ON' : 'OFF'}
                    </button>
                    <button
                      type="button"
                      onClick={refillFeedingPan}
                      className="border border-[#2a3c4d] bg-[#15202b] py-1.5 px-2 text-[11px] text-[#93c5fd] hover:bg-[#1e2d3b]"
                    >
                      Refill Pan ({env.feedingPanLevelPct.toFixed(0)}%)
                    </button>
                  </div>

                  <div className="border border-[#2a1f3d] bg-[#140f1f] p-2.5 space-y-2">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-[#d8b4fe] font-semibold">
                        ONE-SHOT UNIFORM TRAY SPRAY (ONCE)
                      </span>
                      <span className="text-[#8fa4b8]">Completed: {env.sprayCyclesCompleted}</span>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        disabled={env.sprayOnceActive}
                        onClick={() => triggerTraySprayOnce('spirit_ipa')}
                        className={`py-1.5 text-[11px] font-semibold ${
                          env.sprayOnceActive && env.sprayAgentMode === 'spirit_ipa'
                            ? 'bg-[#7e22ce] text-white'
                            : 'border border-[#a855f7]/60 bg-[#231433] text-[#e9d5ff] hover:bg-[#311c47]'
                        }`}
                      >
                        {env.sprayOnceActive
                          ? `Sweeping (${env.sprayOnceRemainingSec.toFixed(0)}s)`
                          : 'Spray Spirit (70% IPA)'}
                      </button>
                      <button
                        type="button"
                        disabled={env.sprayOnceActive}
                        onClick={() => triggerTraySprayOnce('hydration_mist')}
                        className="border border-[#38bdf8]/50 bg-[#0e2230] py-1.5 text-[11px] font-semibold text-[#bae6fd] hover:bg-[#163347]"
                      >
                        Spray Hydration Mist
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              {/* Programmable Lighting Schedule + Fans */}
              <div className="border border-[#1d2e3d] bg-[#0f1a24] p-4 space-y-3.5">
                <div className="flex items-center justify-between border-b border-[#1b2a36] pb-2">
                  <span className="font-mono-tabular font-semibold text-[#7be0ad] inline-flex items-center gap-1.5">
                    <Clock className="h-3.5 w-3.5" />
                    <span>PROGRAMMABLE LIGHTING SCHEDULE</span>
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      updateControls({ lightingScheduleEnabled: !ctrl.lightingScheduleEnabled })
                    }
                    className={`px-2.5 py-1 text-[11px] font-mono-tabular font-semibold ${
                      ctrl.lightingScheduleEnabled
                        ? 'bg-[#2e9e6b] text-[#06120c]'
                        : 'border border-[#2e3e4d] bg-[#16232f] text-[#cbd5e1]'
                    }`}
                  >
                    {ctrl.lightingScheduleEnabled ? 'SCHEDULE ON' : 'MANUAL'}
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-3 font-mono-tabular">
                  <div>
                    <label htmlFor="hmi-light-start" className="block text-[11px] text-[#8fa4b8] mb-1">
                      Lights ON Hour
                    </label>
                    <select
                      id="hmi-light-start"
                      value={ctrl.lightingStartHour}
                      onChange={(e) => updateControls({ lightingStartHour: Number(e.target.value) })}
                      className="w-full border border-[#2a3c4d] bg-[#0b131b] px-2.5 py-2 text-[#eef2f5]"
                    >
                      {Array.from({ length: 24 }, (_, h) => (
                        <option key={h} value={h}>
                          {String(h).padStart(2, '0')}:00
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="hmi-light-end" className="block text-[11px] text-[#8fa4b8] mb-1">
                      Lights OFF Hour
                    </label>
                    <select
                      id="hmi-light-end"
                      value={ctrl.lightingEndHour}
                      onChange={(e) => updateControls({ lightingEndHour: Number(e.target.value) })}
                      className="w-full border border-[#2a3c4d] bg-[#0b131b] px-2.5 py-2 text-[#eef2f5]"
                    >
                      {Array.from({ length: 24 }, (_, h) => (
                        <option key={h} value={h}>
                          {String(h).padStart(2, '0')}:00
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() =>
                    updateControls({ lightingScheduleEnabled: false, lightingOn: !ctrl.lightingOn })
                  }
                  className={`w-full py-2 font-mono-tabular font-semibold ${
                    ctrl.lightingOn
                      ? 'bg-[#eab308] text-[#1a1302]'
                      : 'border border-[#2a3c4d] bg-[#15202b] text-[#9fb0c0]'
                  }`}
                >
                  White Grow LED: {ctrl.lightingOn ? 'ON' : 'OFF'}
                </button>

                {/* Red Grow Light (660 nm) + UV-C Air-Inlet Sterilizer + Cavity UV-C */}
                <div className="grid grid-cols-3 gap-1.5 font-mono-tabular text-[11px]">
                  <button
                    type="button"
                    onClick={() => updateControls({ redLightOn: !ctrl.redLightOn })}
                    className={`py-2 px-1.5 font-semibold ${
                      ctrl.redLightOn
                        ? 'bg-[#e11d48] text-white'
                        : 'border border-[#2a3c4d] bg-[#15202b] text-[#9fb0c0]'
                    }`}
                  >
                    Red 660nm {ctrl.redLightOn ? 'ON' : 'OFF'}
                  </button>
                  <button
                    type="button"
                    onClick={() => updateControls({ uvAirSterilizerOn: !ctrl.uvAirSterilizerOn })}
                    className={`py-2 px-1.5 font-semibold ${
                      ctrl.uvAirSterilizerOn
                        ? 'bg-[#7c3aed] text-white'
                        : 'border border-[#2a3c4d] bg-[#15202b] text-[#9fb0c0]'
                    }`}
                  >
                    UV Air-Inlet {ctrl.uvAirSterilizerOn ? 'ON' : 'OFF'}
                  </button>
                  <button
                    type="button"
                    onClick={() => updateControls({ uvCavitySanitizeOn: !ctrl.uvCavitySanitizeOn })}
                    className={`py-2 px-1.5 font-semibold ${
                      ctrl.uvCavitySanitizeOn
                        ? 'bg-[#a21caf] text-white'
                        : 'border border-[#2a3c4d] bg-[#15202b] text-[#9fb0c0]'
                    }`}
                  >
                    Cavity UV {ctrl.uvCavitySanitizeOn ? 'ON' : 'OFF'}
                  </button>
                </div>

                {ctrl.uvCavitySanitizeOn && (
                  <p className="border border-[#f87171]/60 bg-[#2b1417] px-2.5 py-1.5 text-[10px] font-mono-tabular text-[#fca5a5]">
                    UV-C CAVITY INTERLOCK WARNING: 254 nm germicidal exposure damages live mycelium tissue — use only between batches when trays are empty.
                  </p>
                )}

                <div className="border-t border-[#1b2a36] pt-3 space-y-2.5">
                  <div className="flex justify-between font-mono-tabular">
                    <span>Circulation Fan Speed (Anti-Dead-Air)</span>
                    <span className="text-[#7be0ad]">{ctrl.circulationFanSpeedPct}%</span>
                  </div>
                  <input
                    type="range"
                    min={10}
                    max={100}
                    step={5}
                    value={ctrl.circulationFanSpeedPct}
                    onChange={(e) => updateControls({ circulationFanSpeedPct: Number(e.target.value) })}
                    className="w-full"
                  />
                  <div className="grid grid-cols-3 gap-2 font-mono-tabular">
                    <button
                      type="button"
                      onClick={() => updateControls({ hepaBlowerOn: !ctrl.hepaBlowerOn })}
                      className={`py-1.5 ${
                        ctrl.hepaBlowerOn
                          ? 'bg-[#2e9e6b] text-[#06120c] font-semibold'
                          : 'border border-[#2a3c4d] bg-[#15202b] text-[#9fb0c0]'
                      }`}
                    >
                      HEPA Fan {ctrl.hepaBlowerOn ? 'ON' : 'OFF'}
                    </button>
                    <button
                      type="button"
                      onClick={() => updateControls({ exhaustFanOn: !ctrl.exhaustFanOn })}
                      className={`py-1.5 ${
                        ctrl.exhaustFanOn
                          ? 'bg-[#2e9e6b] text-[#06120c] font-semibold'
                          : 'border border-[#2a3c4d] bg-[#15202b] text-[#9fb0c0]'
                      }`}
                    >
                      Exhaust {ctrl.exhaustFanOn ? 'ON' : 'OFF'}
                    </button>
                    <button
                      type="button"
                      onClick={() => updateControls({ circulationFansOn: !ctrl.circulationFansOn })}
                      className={`py-1.5 ${
                        ctrl.circulationFansOn
                          ? 'bg-[#2e9e6b] text-[#06120c] font-semibold'
                          : 'border border-[#2a3c4d] bg-[#15202b] text-[#9fb0c0]'
                      }`}
                    >
                      Circ {ctrl.circulationFansOn ? 'ON' : 'OFF'}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {tab === 'ventloop' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 text-xs">
              {/* Live ESP32 Oxygen & Ventilation Flowchart */}
              <div className="lg:col-span-6 border border-[#1d2e3d] bg-[#0f1a24] p-4 space-y-3">
                <div className="flex items-center justify-between border-b border-[#1b2a36] pb-2">
                  <span className="font-mono-tabular font-semibold text-[#7be0ad]">
                    AUTOMATIC OXYGEN &amp; VENTILATION CONTROL (ESP32)
                  </span>
                  <button
                    type="button"
                    onClick={() => updateEnvironmentDirect({ co2: env.co2 + 450 })}
                    className="border border-[#f5b65b]/60 bg-[#2b1f0d] px-2.5 py-1 text-[11px] font-mono-tabular text-[#f5b65b] hover:bg-[#3a2a12]"
                  >
                    Test CO₂ Spike (+450 ppm)
                  </button>
                </div>

                <div className="space-y-2 font-mono-tabular">
                  <div className="border border-[#2a3c4d] bg-[#12202c] p-2.5 text-center">
                    <span className="text-[#8fa4b8] block text-[10px]">STEP 1 · SCD30 / SCD41 SENSOR</span>
                    <span className="text-[#f5b65b] font-bold">
                      Measures Chamber Air: {env.co2} ppm CO₂
                    </span>
                  </div>
                  <div className="text-center text-[#64748b]">↓</div>
                  <div className="border border-[#2a3c4d] bg-[#12202c] p-2.5 text-center">
                    <span className="text-[#8fa4b8] block text-[10px]">STEP 2 · ESP32 CONTROLLER</span>
                    <span className="text-[#eef2f5] font-semibold">
                      Checks Configured Limit ({ctrl.co2TargetPpm} ppm)
                    </span>
                  </div>
                  <div className="text-center text-[#64748b]">↓</div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <div
                      className={`border p-3 text-center transition-colors ${
                        ctrl.autoControlEnabled && !isCo2AboveTarget
                          ? 'border-[#2e9e6b] bg-[#132c20] text-[#7be0ad]'
                          : 'border-[#1d2e3d] bg-[#0b131b] text-[#64748b]'
                      }`}
                    >
                      <span className="block text-[10px]">CO₂ WITHIN TARGET</span>
                      <span className="block mt-1 font-bold">Maintain Ventilation</span>
                      <span className="block text-[10px] mt-0.5">
                        Inline {ctrl.freshAirInletPct}% · {env.airflowM3h} m³/h
                      </span>
                    </div>
                    <div
                      className={`border p-3 text-center transition-colors ${
                        ctrl.autoControlEnabled && isCo2AboveTarget
                          ? 'border-[#f5b65b] bg-[#2e200e] text-[#f5b65b]'
                          : 'border-[#1d2e3d] bg-[#0b131b] text-[#64748b]'
                      }`}
                    >
                      <span className="block text-[10px]">CO₂ ABOVE TARGET</span>
                      <span className="block mt-1 font-bold">Increase Fresh-Air Exchange</span>
                      <span className="block text-[10px] mt-0.5">
                        Boosts Inline + Exhaust Fans
                      </span>
                    </div>
                  </div>
                  <div className="text-center text-[#64748b]">↓</div>
                  <div className="border border-[#1d2e3d] bg-[#101c26] p-2.5 text-center text-[#93c5fd]">
                    Simultaneously monitors Temp ({env.temperature.toFixed(1)}°C) &amp; RH ({env.humidity.toFixed(1)}%) while ventilating
                  </div>
                </div>
              </div>

              {/* Dead-Air Prevention Across All Tray Levels */}
              <div className="lg:col-span-6 border border-[#1d2e3d] bg-[#0f1a24] p-4 space-y-3">
                <div className="border-b border-[#1b2a36] pb-2">
                  <span className="font-mono-tabular font-semibold text-[#7be0ad]">
                    DEAD-AIR PREVENTION · SHELF MICROCLIMATE UNIFORMITY
                  </span>
                  <p className="text-[11px] text-[#8fa4b8] mt-0.5">
                    Lower-side HEPA inlet → vertical distribution duct → shelf circulation fans → upper opposite exhaust
                  </p>
                </div>

                <div className="space-y-2 font-mono-tabular">
                  {shelfReadings.map((r) => (
                    <div
                      key={r.level}
                      className="border border-[#1c2b38] bg-[#0b131b] px-3 py-2 flex flex-wrap items-center justify-between gap-2"
                    >
                      <div>
                        <span className="font-semibold text-[#eef2f5]">{r.label}</span>
                        <span className="block text-[10px] text-[#7c92a6]">{r.sensorIds}</span>
                      </div>
                      <div className="text-right">
                        <span className="text-[#7be0ad]">{r.airflowMs} m/s</span>
                        <span className="block text-[11px] text-[#a5b5c5]">
                          {r.temperatureC}°C · {r.humidityPct}% · {r.co2Ppm} ppm
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* How Chamber & HEPA Pressure Is Measured Engineering Schematic */}
              <div className="lg:col-span-12 border border-[#1d2e3d] bg-[#0f1a24] p-4 space-y-2.5 font-mono-tabular">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1b2a36] pb-2">
                  <span className="font-semibold text-[#a5b4fc]">
                    HOW DIFFERENTIAL PRESSURE (ΔP) IS MEASURED &amp; STERILIZED AIRFLOW BALANCED
                  </span>
                  <span className="text-[11px] text-[#7be0ad]">
                    Chamber +{env.pressureDiffPa.toFixed(1)} Pa · HEPA ΔP {env.hepaFilterDpPa} Pa · {env.airChangesPerHour} ACH · {env.airflowUniformityPct}% Uniformity
                  </span>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-[11px]">
                  <div className="border border-[#223445] bg-[#0b131b] p-3 space-y-1">
                    <span className="text-[#38bdf8] font-semibold block">1. CHAMBER CONTAINMENT ΔP (SDP810 / MAGNEHELIC)</span>
                    <p className="text-[#9fb0c0] leading-relaxed">
                      High-pressure tube (+) taps inside clean cultivation cavity; Low-pressure tube (−) references outside ambient room air: <strong className="text-white">ΔP = P_chamber − P_ambient = +{env.pressureDiffPa.toFixed(1)} Pa</strong>.
                    </p>
                  </div>
                  <div className="border border-[#223445] bg-[#0b131b] p-3 space-y-1">
                    <span className="text-[#f5b65b] font-semibold block">2. HEPA FILTER LOADING ΔP SENSOR</span>
                    <p className="text-[#9fb0c0] leading-relaxed">
                      Measures pressure drop across H13/H14 pleats (<strong className="text-white">P_pre − P_post = {env.hepaFilterDpPa} Pa</strong>). Nominal 95–135 Pa; raises Service Warning ≥ 180 Pa.
                    </p>
                  </div>
                  <div className="border border-[#223445] bg-[#0b131b] p-3 space-y-1">
                    <span className="text-[#c084fc] font-semibold block">3. STERILIZED UNIFORM FLOW PATH</span>
                    <p className="text-[#9fb0c0] leading-relaxed">
                      H13 HEPA + shielded 254 nm UV-C inlet → full-height distribution plenum → shelf circulation fans → opposite upper exhaust eliminates dead-air spots.
                    </p>
                  </div>
                </div>
              </div>
            </div>
          )}

          {tab === 'growth' && (
            <div className="space-y-4 text-xs">
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                <div className="lg:col-span-8 border border-[#1d2e3d] bg-[#0f1a24] p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1b2a36] pb-2 font-mono-tabular">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-[#7be0ad]">
                      <Activity className="h-4 w-4" />
                      <span>1-MONTH (30-DAY) GROWTH CURVE · LAG / LOG / STATIONARY PHASES</span>
                    </span>
                    <span className="text-[#38bdf8]">
                      Active {activeBatch.id} · Day {phase30.day}/30 ({phase30.phase})
                    </span>
                  </div>

                  {/* SVG 30-day Growth Curve */}
                  <div className="border border-[#1c2b38] bg-[#09121a] p-3">
                    <svg viewBox="0 0 600 220" className="w-full h-48 overflow-visible" aria-label="30-day mushroom growth curve">
                      {/* Phase background zones: Lag (0-4d = 0..80), Log (4-18d = 80..360), Stationary (18-30d = 360..600) */}
                      <rect x="40" y="15" width="72" height="175" fill="#1e293b" opacity="0.45" />
                      <rect x="112" y="15" width="252" height="175" fill="#102a20" opacity="0.55" />
                      <rect x="364" y="15" width="216" height="175" fill="#1a1f33" opacity="0.45" />

                      <text x="76" y="30" fill="#94a3b8" fontSize="10" textAnchor="middle">LAG (D0–4)</text>
                      <text x="238" y="30" fill="#4ade80" fontSize="10" textAnchor="middle">LOG EXPONENTIAL (D4–18)</text>
                      <text x="472" y="30" fill="#93c5fd" fontSize="10" textAnchor="middle">STATIONARY (D18–30)</text>

                      {/* Grid lines */}
                      {[0, 25, 50, 75, 100].map((pct) => {
                        const y = 190 - (pct / 100) * 165;
                        return (
                          <g key={pct}>
                            <line x1="40" y1={y} x2="580" y2={y} stroke="#1f3140" strokeDasharray="3 3" />
                            <text x="32" y={y + 3} fill="#64748b" fontSize="9" textAnchor="end">
                              {pct}%
                            </text>
                          </g>
                        );
                      })}

                      {/* Polyline */}
                      <polyline
                        fill="none"
                        stroke="#38b77c"
                        strokeWidth="3"
                        points={growthCurve30
                          .map((pt) => {
                            const x = 40 + (pt.day / 30) * 540;
                            const y = 190 - (pt.colonizationPct / 100) * 165;
                            return `${x.toFixed(1)},${y.toFixed(1)}`;
                          })
                          .join(' ')}
                      />

                      {/* Current Batch Day Marker */}
                      {(() => {
                        const currentDay = phase30.day;
                        const pt = growthCurve30[Math.min(30, Math.max(0, currentDay))];
                        const cx = 40 + (currentDay / 30) * 540;
                        const cy = 190 - (pt.colonizationPct / 100) * 165;
                        return (
                          <g>
                            <line x1={cx} y1="15" x2={cx} y2="190" stroke="#fbbf24" strokeDasharray="4 2" />
                            <circle cx={cx} cy={cy} r="5.5" fill="#fbbf24" stroke="#09121a" strokeWidth="2" />
                          </g>
                        );
                      })()}

                      {[0, 4, 10, 18, 24, 30].map((d) => {
                        const x = 40 + (d / 30) * 540;
                        return (
                          <text key={d} x={x} y="208" fill="#94a3b8" fontSize="10" textAnchor="middle">
                            D{d}
                          </text>
                        );
                      })}
                    </svg>
                  </div>

                  {/* Interactive 30-day Scrubber synced with 3D Batch */}
                  <div className="space-y-2 font-mono-tabular">
                    <div className="flex justify-between text-[11px]">
                      <span>Interactive Day 0–30 Batch Progress Scrubber</span>
                      <span className="text-[#7be0ad]">
                        Day {phase30.day} · {activeBatch.growthProgress}% colonized
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={30}
                      step={1}
                      value={phase30.day}
                      onChange={(e) => {
                        const dayVal = Number(e.target.value);
                        const pt = growthCurve30[dayVal];
                        const pct = pt ? Math.round(pt.colonizationPct) : Math.round((dayVal / 30) * 100);
                        setBatchProgress(activeBatch.id, pct);
                      }}
                      className="w-full"
                    />
                    <div className="grid grid-cols-3 gap-2">
                      <button
                        type="button"
                        onClick={() => setBatchProgress(activeBatch.id, 7)}
                        className="border border-[#2a3c4d] bg-[#15202b] py-1.5 text-[11px] text-[#cbd5e1] hover:bg-[#1e2d3b]"
                      >
                        Jump: Lag (Day 2)
                      </button>
                      <button
                        type="button"
                        onClick={() => setBatchProgress(activeBatch.id, 37)}
                        className="border border-[#2e9e6b]/60 bg-[#132c20] py-1.5 text-[11px] text-[#7be0ad] hover:bg-[#1a3a2a]"
                      >
                        Jump: Log (Day 11)
                      </button>
                      <button
                        type="button"
                        onClick={() => setBatchProgress(activeBatch.id, 95)}
                        className="border border-[#38bdf8]/50 bg-[#0e2230] py-1.5 text-[11px] text-[#93c5fd] hover:bg-[#163347]"
                      >
                        Jump: Stationary (Day 24)
                      </button>
                    </div>
                  </div>
                </div>

                <div className="lg:col-span-4 border border-[#1d2e3d] bg-[#0f1a24] p-4 space-y-3 font-mono-tabular">
                  <p className="font-semibold text-[#7be0ad] border-b border-[#1b2a36] pb-2">
                    PHASE BIOLOGICAL NOTES
                  </p>
                  <div className="space-y-2.5 text-[11px] text-[#b8c6d4]">
                    <div className={`border p-2.5 ${phase30.phase === 'Lag' ? 'border-[#fbbf24] bg-[#241b0c]' : 'border-[#1d2e3d] bg-[#0b131b]'}`}>
                      <strong className="text-[#fbbf24] block">Days 0–4: Lag Phase</strong>
                      <span>Spore germination &amp; enzyme acclimation on sterile NPK/pH-balanced substrate before rapid biomass expansion.</span>
                    </div>
                    <div className={`border p-2.5 ${phase30.phase === 'Log' ? 'border-[#4ade80] bg-[#10261b]' : 'border-[#1d2e3d] bg-[#0b131b]'}`}>
                      <strong className="text-[#4ade80] block">Days 4–18: Log (Exponential) Phase</strong>
                      <span>Rapid hyphal branching &amp; highest O₂ uptake / CO₂ output — triggers automated ESP32 sterile fresh-air exchange.</span>
                    </div>
                    <div className={`border p-2.5 ${phase30.phase === 'Stationary' ? 'border-[#93c5fd] bg-[#101d2e]' : 'border-[#1d2e3d] bg-[#0b131b]'}`}>
                      <strong className="text-[#93c5fd] block">Days 18–30: Stationary / Maturation</strong>
                      <span>Dense mycelium sheet consolidation, 660 nm red priming &amp; uniform ultrasonic misting until harvest.</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {tab === 'logger' && (
            <div className="space-y-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-mono-tabular text-[#8fa4b8]">
                  AUTOMATIC TIMESTAMPED DATA LOGGER · {state.dataLogger.length} RECORDED SAMPLES
                </p>
                <button
                  type="button"
                  onClick={() =>
                    downloadCsvFile(
                      `chamber-iot-datalogger-${new Date().toISOString().slice(0, 10)}.csv`,
                      [
                        'Timestamp',
                        'Temp_C',
                        'RH_Pct',
                        'CO2_ppm',
                        'Chamber_dP_Pa',
                        'HEPA_dP_Pa',
                        'Airflow_m3h',
                        'Door_Open',
                        'Water_Pct',
                        'Light_ON',
                        'ESP32_Vent_State',
                      ],
                      state.dataLogger.map((row) => [
                        row.timestamp,
                        row.tempC,
                        row.rhPct,
                        row.co2Ppm,
                        row.chamberDpPa,
                        row.hepaDpPa,
                        row.airflowM3h,
                        row.doorOpen ? 'OPEN' : 'SEALED',
                        row.waterPct,
                        row.lightingOn ? 'ON' : 'OFF',
                        row.esp32State,
                      ])
                    )
                  }
                  className="inline-flex items-center gap-1.5 bg-[#2e9e6b] px-3 py-1.5 font-semibold text-[#06120c] hover:bg-[#38b77c]"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Export Timestamped CSV</span>
                </button>
              </div>

              <div className="border border-[#1d2e3d] bg-[#0b131b] overflow-x-auto max-h-[46vh]">
                <table className="w-full text-left font-mono-tabular text-[11px]">
                  <thead className="sticky top-0 bg-[#101c26] border-b border-[#1d2e3d] text-[#8fa4b8]">
                    <tr>
                      <th className="py-2 px-3">Timestamp</th>
                      <th className="py-2 px-2">Temp</th>
                      <th className="py-2 px-2">RH</th>
                      <th className="py-2 px-2">CO₂</th>
                      <th className="py-2 px-2">ΔP Chm</th>
                      <th className="py-2 px-2">ΔP HEPA</th>
                      <th className="py-2 px-2">Flow</th>
                      <th className="py-2 px-2">Door</th>
                      <th className="py-2 px-2">Water</th>
                      <th className="py-2 px-2">Light</th>
                      <th className="py-2 px-3">ESP32</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#15222d]">
                    {state.dataLogger.slice(0, 40).map((row) => (
                      <tr key={row.id} className="hover:bg-[#111e29]">
                        <td className="py-1.5 px-3 text-[#94a3b8] whitespace-nowrap">{row.timestamp}</td>
                        <td className="py-1.5 px-2 text-[#38bdf8]">{row.tempC.toFixed(1)}°C</td>
                        <td className="py-1.5 px-2 text-[#47c98e]">{row.rhPct.toFixed(1)}%</td>
                        <td className="py-1.5 px-2 text-[#f5b65b]">{row.co2Ppm}</td>
                        <td className="py-1.5 px-2 text-[#a5b4fc]">+{row.chamberDpPa.toFixed(1)}</td>
                        <td className="py-1.5 px-2 text-[#eef2f5]">{row.hepaDpPa} Pa</td>
                        <td className="py-1.5 px-2 text-[#eef2f5]">{row.airflowM3h}</td>
                        <td className={`py-1.5 px-2 ${row.doorOpen ? 'text-[#f87171]' : 'text-[#7be0ad]'}`}>
                          {row.doorOpen ? 'OPEN' : 'SEALED'}
                        </td>
                        <td className="py-1.5 px-2 text-[#38bdf8]">{row.waterPct.toFixed(0)}%</td>
                        <td className="py-1.5 px-2">{row.lightingOn ? 'ON' : 'OFF'}</td>
                        <td className="py-1.5 px-3 text-[#7be0ad]">{row.esp32State}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {tab === 'alarms' && (
            <div className="space-y-4 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2 border border-[#1d2e3d] bg-[#0f1a24] p-3">
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      if (!hygiene.doorOpen) toggleDoor();
                      updateEnvironmentDirect({ pressureDiffPa: 0.8 });
                      if (!ctrl.alarmMuted) playAlarmPulse('CRITICAL');
                    }}
                    className="border border-[#6e2d2d] bg-[#2a1618] px-2.5 py-1.5 text-[#fca5a5] hover:bg-[#3a1d20]"
                  >
                    Test Door Warning
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      updateEnvironmentDirect({ waterTankLevelPct: 12 });
                      if (!ctrl.alarmMuted) playAlarmPulse('WARNING');
                    }}
                    className="border border-[#694919] bg-[#261b0c] px-2.5 py-1.5 text-[#f5b65b] hover:bg-[#352510]"
                  >
                    Test Water Low (&lt;20%)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      simulateHepaCondition('Service Due');
                      if (!ctrl.alarmMuted) playAlarmPulse('WARNING');
                    }}
                    className="border border-[#694919] bg-[#261b0c] px-2.5 py-1.5 text-[#f5b65b] hover:bg-[#352510]"
                  >
                    Test HEPA ΔP High
                  </button>
                  <button
                    type="button"
                    onClick={() => applyDemoScenario('nominal')}
                    className="inline-flex items-center gap-1 border border-[#2e9e6b]/60 bg-[#12291f] px-2.5 py-1.5 text-[#7be0ad] hover:bg-[#19382a]"
                  >
                    <RefreshCw className="h-3 w-3" />
                    <span>Restore Nominal</span>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => playAlarmPulse('CRITICAL')}
                  className="inline-flex items-center gap-1.5 border border-[#2a3c4d] bg-[#16232f] px-3 py-1.5 text-[#eef2f5] hover:bg-[#1f3142]"
                >
                  <Bell className="h-3.5 w-3.5 text-[#f5b65b]" />
                  <span>Test Audible Chime</span>
                </button>
              </div>

              {unresolvedAlerts.length === 0 ? (
                <div className="border border-[#1d2e3d] bg-[#0f1a24] p-6 text-center text-[#7be0ad]">
                  No unresolved alarms. All environmental, HEPA ΔP, door, and water level parameters are nominal.
                </div>
              ) : (
                <div className="space-y-2">
                  {unresolvedAlerts.slice(0, 12).map((a) => (
                    <div
                      key={a.id}
                      className="border border-[#243647] bg-[#0f1a24] p-3 flex flex-wrap items-start justify-between gap-3"
                    >
                      <div className="space-y-1 max-w-2xl">
                        <div className="flex items-center gap-2 font-mono-tabular">
                          <span
                            className={`px-1.5 py-0.5 text-[10px] font-bold ${
                              a.level === 'CRITICAL'
                                ? 'bg-[#5c2020] text-[#fca5a5]'
                                : a.level === 'WARNING'
                                  ? 'bg-[#473110] text-[#f5b65b]'
                                  : 'bg-[#173047] text-[#93c5fd]'
                            }`}
                          >
                            {a.level}
                          </span>
                          <span className="font-semibold text-[#eef2f5]">{a.title}</span>
                          <span className="text-[#6f8396]">{a.timestamp}</span>
                        </div>
                        <p className="text-[#a5b5c5]">{a.description}</p>
                        <p className="text-[11px] text-[#7be0ad]">Action: {a.recommendedAction}</p>
                      </div>
                      <div className="flex gap-1.5">
                        {!a.acknowledged && (
                          <button
                            type="button"
                            onClick={() => acknowledgeAlert(a.id)}
                            className="border border-[#2a3c4d] bg-[#16232f] px-2.5 py-1 text-[11px] text-[#dce4ec]"
                          >
                            Ack
                          </button>
                        )}
                        {!a.id.startsWith('rule-') && <button
                          type="button"
                          onClick={() => resolveAlert(a.id, 'Cleared via Touchscreen HMI.')}
                          className="inline-flex items-center gap-1 bg-[#2e9e6b] px-2.5 py-1 text-[11px] font-semibold text-[#06120c]"
                        >
                          <Check className="h-3 w-3" />
                          <span>Resolve</span>
                        </button>}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {tab === 'equipment' && (
            <div className="space-y-4 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2 border border-[#1d2e3d] bg-[#0f1a24] p-3">
                <div className="font-mono-tabular">
                  <span className="font-semibold text-[#7be0ad] block">
                    BOD / BOM SPECIFICATION FILES · {chamberLabel}
                  </span>
                  <span className="text-[11px] text-[#8fa4b8]">
                    Download complete Bill of Materials (.CSV) or Basis of Design + Live Spec (.JSON)
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      downloadCsvFile(
                        `chamber-iot-bom-${state.viewport.chamberModel}-${new Date().toISOString().slice(0, 10)}.csv`,
                        ['Item', 'Qty', 'Purpose'],
                        EQUIPMENT_PURCHASE_LIST.map((item) => [item.eq, item.qty, item.purpose])
                      )
                    }
                    className="inline-flex items-center gap-1.5 bg-[#2e9e6b] px-3 py-1.5 font-semibold text-[#06120c] hover:bg-[#38b77c]"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>Export BOM (.CSV)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      downloadJsonFile(
                        `chamber-iot-bod-spec-${state.viewport.chamberModel}-${new Date().toISOString().slice(0, 10)}.json`,
                        {
                          documentType: 'Chamber Basis of Design (BOD) & Live Spec',
                          generatedAt: new Date().toISOString(),
                          chamberModel: state.viewport.chamberModel,
                          dimensions:
                            state.viewport.chamberModel === 'client_4x3_2ft'
                              ? '4 ft (L) x 3 ft (W) x ~6.2 ft (H) · 3 vertical tiers spaced ~2 ft apart'
                              : state.viewport.chamberModel === 'industrial_1642l'
                                ? '2255 x 820 x 2010 mm (1,642 L · 4 trays)'
                                : '3 ft x 2 ft x 6 ft 5 in (4 tiers)',
                          telemetry: {
                            temperatureC: env.temperature,
                            humidityPct: env.humidity,
                            ultrasonicMistMlHr: env.ultrasonicMistOutputMlHr,
                            co2Ppm: env.co2,
                            chamberDpPa: env.pressureDiffPa,
                            hepaDpPa: env.hepaFilterDpPa,
                            airflowM3h: env.airflowM3h,
                            airChangesPerHour: env.airChangesPerHour,
                            airflowUniformityPct: env.airflowUniformityPct,
                            airSterilized: env.airSterilized,
                            substrateNpkMgKg: {
                              N: env.nitrogenMgKg,
                              P: env.phosphorusMgKg,
                              K: env.potassiumMgKg,
                            },
                            substratePh: env.substratePh,
                            feedingPanLevelPct: env.feedingPanLevelPct,
                          },
                          growthCycle: {
                            cycleDays: 30,
                            activeBatchId: activeBatch.id,
                            day: phase30.day,
                            phase: phase30.phase,
                            growthProgressPct: activeBatch.growthProgress,
                          },
                          bom: EQUIPMENT_PURCHASE_LIST,
                        }
                      )
                    }
                    className="inline-flex items-center gap-1.5 border border-[#38bdf8]/60 bg-[#102433] px-3 py-1.5 font-semibold text-[#93c5fd] hover:bg-[#163145]"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>Export BOD Spec (.JSON)</span>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="border border-[#1d2e3d] bg-[#0f1a24] p-4 space-y-2.5">
                  <p className="font-mono-tabular font-semibold text-[#7be0ad] inline-flex items-center gap-1.5">
                    <Fan className="h-3.5 w-3.5" />
                    <span>EQUIPMENT BOM / PURCHASE CHECKLIST</span>
                  </p>
                  <div className="divide-y divide-[#1a2936]">
                    {EQUIPMENT_PURCHASE_LIST.map((item) => (
                      <div key={item.eq} className="py-2 flex justify-between gap-3">
                        <span className="font-semibold text-[#eef2f5]">
                          {item.eq} <span className="text-[10px] text-[#7be0ad]">×{item.qty}</span>
                        </span>
                        <span className="text-[#8fa4b8] text-right">{item.purpose}</span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="border border-[#1d2e3d] bg-[#0f1a24] p-4 space-y-2.5">
                  <p className="font-mono-tabular font-semibold text-[#7be0ad] inline-flex items-center gap-1.5">
                    <Cpu className="h-3.5 w-3.5" />
                    <span>STERILIZED AIRFLOW, FEEDING &amp; LIGHTING BOD SUMMARY</span>
                  </p>
                  <ul className="space-y-2 text-[#b8c6d4] leading-relaxed">
                    <li>
                      <strong className="text-white">1. 4×3 ft Enclosed 3-Tier Cabinet (~2 ft Spacing):</strong> Sized for full access and laminar air clearance across Tiers 1, 2 &amp; 3.
                    </li>
                    <li>
                      <strong className="text-white">2. HEPA H13 + Inline 254 nm UV-C Air Sterilizer:</strong> Filters and sterilizes incoming air before full-height distribution plenum &amp; circulation fans deliver {env.airflowUniformityPct}% uniform airflow.
                    </li>
                    <li>
                      <strong className="text-white">3. Ultrasonic Mist + Feeding Pan Pipe + 1-Shot Spray:</strong> Ultrasonic humidifier maintains 85–90% RH; external feeding pan supplies pipe feed; motorized spray manifold performs 1-pass spirit/mist sprays.
                    </li>
                    <li>
                      <strong className="text-white">4. NPK / pH Probe + Heat/Cool/Red/UV Lights + 30-Day Log/Lag:</strong> Continuous bed telemetry + S-curve tracking with CSV/JSON BOD export.
                    </li>
                  </ul>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
