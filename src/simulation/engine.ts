import type {
  AlertLevel,
  AmbientProfileId,
  ChamberModelId,
  CleaningTask,
  ContaminationStatus,
  CultivationBatch,
  EnvironmentState,
  EquipmentControls,
  GrowthCurvePoint,
  HygieneState,
  InspectionVerdict,
  ShelfLevelReading,
  StageEnvironmentTarget,
  SystemAlert,
  VisualIndicatorType,
} from '../types/chamber';
import { trayCount } from './chamberLayout';

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

export function getStageFromProgress(
  progress: number,
  stages: StageEnvironmentTarget[]
): StageEnvironmentTarget {
  const p = clamp(progress, 0, 100);
  for (let i = stages.length - 1; i >= 0; i--) {
    const st = stages[i];
    if (p >= st.progressRange[0]) {
      return st;
    }
  }
  return stages[0];
}

export function estimateHarvestDate(
  cultivationDateIso: string,
  progressPct: number,
  cycleDays: number
): string {
  const start = new Date(cultivationDateIso);
  if (Number.isNaN(start.getTime())) return 'Pending schedule';
  const remainingFraction = clamp((90 - progressPct) / 90, 0, 1);
  const remainingDays = Math.ceil(remainingFraction * cycleDays);
  const est = new Date(Date.now() + remainingDays * 86400_000);
  return est.toISOString().slice(0, 10);
}

export function compute30DayGrowthCurve(cycleDays = 30): GrowthCurvePoint[] {
  const days = Math.max(14, Math.round(cycleDays));
  const points: GrowthCurvePoint[] = [];
  const lagEnd = Math.round(days * 0.14); // ~Day 4
  const logEnd = Math.round(days * 0.62); // ~Day 18

  for (let d = 0; d <= days; d++) {
    let pct = 0;
    let phase: GrowthCurvePoint['phase'] = 'Lag';
    if (d <= lagEnd) {
      phase = 'Lag';
      pct = (d / Math.max(1, lagEnd)) * 8;
    } else if (d <= logEnd) {
      phase = 'Log';
      const u = (d - lagEnd) / Math.max(1, logEnd - lagEnd);
      // Smooth logistic curve spanning 8% -> 86% during exponential hyphal proliferation
      const sig = 1 / (1 + Math.exp(-6.2 * (u - 0.45)));
      const sigMin = 1 / (1 + Math.exp(6.2 * 0.45));
      const sigMax = 1 / (1 + Math.exp(-6.2 * 0.55));
      const norm = (sig - sigMin) / (sigMax - sigMin);
      pct = 8 + norm * 78;
    } else {
      phase = 'Stationary';
      const u = (d - logEnd) / Math.max(1, days - logEnd);
      pct = 86 + (1 - Math.pow(1 - u, 1.8)) * 14;
    }
    const colonizationPct = round1(clamp(pct, 0, 100));
    const biomassIndex = round1(0.05 + (colonizationPct / 100) * 2.75);
    points.push({ day: d, phase, colonizationPct, biomassIndex });
  }
  return points;
}

export function getGrowthPhaseFromProgress(
  progress: number,
  cycleDays = 30
): { day: number; phase: GrowthCurvePoint['phase']; description: string } {
  const curve = compute30DayGrowthCurve(cycleDays);
  const p = clamp(progress, 0, 100);
  let closest = curve[0];
  let bestDiff = Math.abs(curve[0].colonizationPct - p);
  for (let i = 1; i < curve.length; i++) {
    const diff = Math.abs(curve[i].colonizationPct - p);
    if (diff < bestDiff) {
      bestDiff = diff;
      closest = curve[i];
    }
  }
  const descMap: Record<GrowthCurvePoint['phase'], string> = {
    Lag: 'Lag Phase (Days 0–4): Spawn acclimation & initial enzymatic substrate binding',
    Log: 'Log Phase (Days 4–18): Exponential hyphal branching & rapid network expansion',
    Stationary: 'Stationary Phase (Days 18–30): Cohesive leather mat thickening & maturation',
  };
  return { day: closest.day, phase: closest.phase, description: descMap[closest.phase] };
}

/**
 * Computes shelf-level microclimate readings across all shelves:
 * - 4 SS304 trays in 1,642 L industrial chamber
 * - 4 removable trays in compact polycarbonate prototype
 * - 3 vertical shelf tiers (~2 ft spacing) in 4x3 ft client chamber
 */
export function computeShelfLevelReadings(
  env: EnvironmentState,
  controls: EquipmentControls,
  hygiene: HygieneState,
  chamberModel: ChamberModelId = 'industrial_1642l'
): ShelfLevelReading[] {
  const circDamping = controls.circulationFansOn
    ? 1 - (controls.circulationFanSpeedPct / 100) * 0.45
    : 1.25;
  const openJitter = hygiene.doorOpen ? 0.6 : 0;

  const baseOffsets = [
    { level: 1 as const, label: 'Level 1 (Bottom Shelf)', dT: -0.4, dRh: +1.3, dCo2: -32, flowBias: 1.07, sensorIds: 'SHT35-L1 · SCD41-L1' },
    { level: 2 as const, label: 'Level 2 (Lower-Mid)', dT: -0.2, dRh: +0.6, dCo2: -14, flowBias: 1.03, sensorIds: 'SHT35-L2 · SCD41-L2' },
    { level: 3 as const, label: 'Level 3 (Center Shelf)', dT: 0.0, dRh: 0.0, dCo2: +8, flowBias: 0.99, sensorIds: 'SHT35-L3 · SCD41-L3' },
    { level: 4 as const, label: 'Level 4 (Upper-Mid)', dT: +0.2, dRh: -0.7, dCo2: +28, flowBias: 0.95, sensorIds: 'SHT35-L4 · SCD41-L4' },
    { level: 5 as const, label: 'Level 5 (Top Shelf)', dT: +0.5, dRh: -1.4, dCo2: +52, flowBias: 0.91, sensorIds: 'SHT35-L5 · SCD41-L5' },
  ];

  const activeOffsets =
    chamberModel === 'client_4x3_2ft'
      ? [
          { ...baseOffsets[0], label: 'Tier 1 (0.5 ft · Lower 2 ft Zone)' },
          { ...baseOffsets[2], level: 2 as const, label: 'Tier 2 (2.5 ft · Mid 2 ft Zone)', sensorIds: 'SHT35-L2 · SCD41-L2' },
          { ...baseOffsets[4], level: 3 as const, label: 'Tier 3 (4.5 ft · Upper 2 ft Zone)', sensorIds: 'SHT35-L3 · SCD41-L3' },
        ]
      : baseOffsets.slice(0, trayCount(chamberModel)).map((offset) => offset.level === 4
        ? { ...offset, label: 'Level 4 (Top Shelf)' } : offset);
  const baseAirMs = clamp((env.airflowM3h / 260) * 0.22, 0.03, 0.45);

  return activeOffsets.map((o) => ({
    level: o.level,
    label: o.label,
    temperatureC: round1(clamp(env.temperature + o.dT * circDamping + openJitter * 0.3, 8, 38)),
    humidityPct: round1(clamp(env.humidity + o.dRh * circDamping - openJitter * 3, 25, 99)),
    co2Ppm: Math.round(clamp(env.co2 + o.dCo2 * circDamping, 400, 6000)),
    airflowMs: Number((baseAirMs * o.flowBias).toFixed(2)),
    sensorIds: o.sensorIds,
  }));
}

export function isWithinLightingSchedule(
  hour: number,
  startHour: number,
  endHour: number
): boolean {
  if (startHour === endHour) return true;
  if (startHour < endHour) {
    return hour >= startHour && hour < endHour;
  }
  return hour >= startHour || hour < endHour;
}

/**
 * Steps the physical chamber environment forward by dtSec seconds.
 * Differentiates 75 mm PUF-insulated 1,642 L industrial shell vs. uninsulated polycarbonate,
 * runs ESP32 CO2 oxygen/ventilation control, lighting schedules, and HEPA ΔP calculation.
 */
export function stepEnvironment(
  env: EnvironmentState,
  controls: EquipmentControls,
  hygiene: HygieneState,
  stageTarget: StageEnvironmentTarget,
  dtSec: number,
  activeUnits: number,
  chamberModel: ChamberModelId = 'industrial_1642l',
  ambientProfile: AmbientProfileId = 'cleanroom_ac',
  currentHour: number = new Date().getHours()
): { environment: EnvironmentState; controls: EquipmentControls } {
  const dt = clamp(dtSec, 0.1, 10);
  const nextControls = { ...controls };
  const isInsulated = chamberModel === 'industrial_1642l' || chamberModel === 'client_4x3_2ft';

  if (nextControls.lightingScheduleEnabled) {
    nextControls.lightingOn = isWithinLightingSchedule(
      currentHour,
      nextControls.lightingStartHour,
      nextControls.lightingEndHour
    );
  }

  let esp32VentState: EnvironmentState['esp32VentState'] = 'MANUAL';

  if (nextControls.autoControlEnabled) {
    if (env.temperature > nextControls.tempSetpoint + 0.5) {
      nextControls.coolingOn = true;
      nextControls.heatingOn = false;
    } else if (env.temperature < nextControls.tempSetpoint - 0.5) {
      nextControls.heatingOn = true;
      nextControls.coolingOn = false;
    } else if (Math.abs(env.temperature - nextControls.tempSetpoint) < 0.2) {
      nextControls.coolingOn = false;
      nextControls.heatingOn = false;
    }

    if (env.humidity < nextControls.humidityTarget - 2.0) {
      nextControls.humidifierOn = true;
      nextControls.mistingOn = env.humidity < nextControls.humidityTarget - 5.0;
    } else if (env.humidity > nextControls.humidityTarget + 1.5) {
      nextControls.humidifierOn = false;
      nextControls.mistingOn = false;
    }

    const co2Limit = Math.min(stageTarget.co2Max, nextControls.co2TargetPpm || stageTarget.co2Target);
    if (env.co2 > co2Limit) {
      esp32VentState = 'PURGING_CO2';
      nextControls.hepaBlowerOn = true;
      nextControls.exhaustFanOn = true;
      nextControls.freshAirInletPct = Math.max(nextControls.freshAirInletPct, 84);
    } else {
      esp32VentState = 'MAINTAINING';
      if (env.co2 < co2Limit - 50) {
        nextControls.freshAirInletPct = Math.min(nextControls.freshAirInletPct, 54);
      }
    }
  }

  const waterInterlock = env.waterTankLevelPct <= 2;
  if (hygiene.doorOpen || waterInterlock) {
    nextControls.sprinklerOn = false;
    nextControls.mistingOn = false;
  }
  if (hygiene.doorOpen) nextControls.uvCavitySanitizeOn = false;
  if (waterInterlock) {
    nextControls.humidifierOn = false;
    nextControls.ultrasonicHumidifierOn = false;
  }
  if (env.feedingPanLevelPct <= 2) nextControls.feedingPumpOn = false;

  const ambientTemp = ambientProfile === 'pilot_shed' ? 32.0 : 22.5;
  const ambientHumidity = ambientProfile === 'pilot_shed' ? 78 : 52;
  const ambientCo2 = 430;

  // 75 mm PUF closed-cell insulation drastically slows ambient thermal leakage vs. polycarbonate walls
  const shellThermalLeak = isInsulated ? 0.0045 : 0.015;
  let dTemp = (ambientTemp - env.temperature) * shellThermalLeak;
  if (hygiene.doorOpen) {
    dTemp += (ambientTemp - env.temperature) * (isInsulated ? 0.14 : 0.2);
  }
  if (nextControls.coolingOn) dTemp -= isInsulated ? 0.28 : 0.24;
  if (nextControls.heatingOn) dTemp += isInsulated ? 0.26 : 0.22;
  if (nextControls.mistingOn) dTemp -= 0.04;
  if (nextControls.lightingOn) dTemp += 0.01;
  const nextTemp = clamp(env.temperature + dTemp * dt, 8, 36);

  const shellRhLeak = isInsulated ? 0.005 : 0.014;
  let dRh = (ambientHumidity - env.humidity) * shellRhLeak;
  if (hygiene.doorOpen) {
    dRh += (ambientHumidity - env.humidity) * (isInsulated ? 0.14 : 0.2);
  }
  if (nextControls.exhaustFanOn) {
    dRh -= (env.humidity - ambientHumidity) * 0.012 * (nextControls.freshAirInletPct / 100);
  }
  let waterUsedStep = 0;
  let ultrasonicOutputMlHr = 0;
  if ((nextControls.humidifierOn || nextControls.ultrasonicHumidifierOn) && env.waterTankLevelPct > 1) {
    dRh += nextControls.ultrasonicHumidifierOn ? 0.72 : 0.55;
    waterUsedStep += (nextControls.ultrasonicHumidifierOn ? 0.02 : 0.016) * dt;
    ultrasonicOutputMlHr = nextControls.ultrasonicHumidifierOn ? 360 : 180;
  }
  if (nextControls.mistingOn && env.waterTankLevelPct > 1) {
    dRh += 0.9;
    waterUsedStep += 0.036 * dt;
  }
  let sprinklerFlowLpm = 0;
  if (nextControls.sprinklerOn && env.waterTankLevelPct > 2) {
    dRh += 0.95;
    waterUsedStep += 0.042 * dt;
    sprinklerFlowLpm =
      chamberModel === 'industrial_1642l' ? 2.4 : chamberModel === 'client_4x3_2ft' ? 1.8 : 1.4;
  }
  const nextHumidity = clamp(env.humidity + dRh * dt, 25, 99);

  const respirationPpmPerSec = 0.72 + (Math.max(1, activeUnits) / 48) * 1.8;
  const dosingBoost = nextControls.co2DosingEnabled && env.co2 < stageTarget.co2Target - 40 ? 2.8 : 0;
  const hepaFactor =
    env.hepaStatus === 'Failed'
      ? 0.2
      : env.hepaStatus === 'Degraded'
        ? 0.65
        : nextControls.hepaBlowerOn
          ? 1.0
          : 0.25;
  const effectiveInlet = (nextControls.freshAirInletPct / 100) * hepaFactor;
  const exhaustFactor = nextControls.exhaustFanOn ? 1.0 : 0.2;
  const airExchangeRate = effectiveInlet * exhaustFactor * 0.034 + (hygiene.doorOpen ? 0.045 : 0);

  const dCo2 = respirationPpmPerSec + dosingBoost - (env.co2 - ambientCo2) * airExchangeRate;
  const nextCo2 = clamp(env.co2 + dCo2 * dt, 400, 6000);

  const targetAirflow =
    (nextControls.hepaBlowerOn ? 165 * (0.4 + 0.6 * (nextControls.freshAirInletPct / 100)) : 16) *
      (env.hepaStatus === 'Failed' ? 0.15 : env.hepaStatus === 'Degraded' ? 0.65 : 1) +
    (nextControls.circulationFansOn ? (nextControls.circulationFanSpeedPct / 100) * 75 : 0);
  const nextAirflow = env.airflowM3h + (targetAirflow - env.airflowM3h) * clamp(dt * 0.6, 0, 1);

  let targetPressure = 0;
  if (hygiene.doorOpen) {
    targetPressure = 0.4;
  } else if (nextControls.hepaBlowerOn && env.hepaStatus !== 'Failed') {
    const supply =
      (isInsulated ? 16.5 : 13.8) *
      (0.5 + 0.5 * (nextControls.freshAirInletPct / 100)) *
      (env.hepaEfficiencyPct / 100);
    const exhaustDraw = nextControls.exhaustFanOn ? 4.2 : 1.0;
    targetPressure = clamp(supply - exhaustDraw, 2, 22);
  } else {
    targetPressure = 1.2;
  }
  const nextPressure = env.pressureDiffPa + (targetPressure - env.pressureDiffPa) * clamp(dt * 0.7, 0, 1);

  const targetMoisture = clamp(
    58 +
      (nextHumidity - 75) * 0.28 +
      (nextControls.feedingPumpOn ? 2.5 : 0) +
      (nextControls.sprinklerOn || env.sprayOnceActive ? 3.5 : 0),
    50,
    76
  );
  const nextMoisture = env.substrateMoisture + (targetMoisture - env.substrateMoisture) * 0.012 * dt;

  // Feeding pan & pipe flow + NPK/pH substrate bed dynamics
  let nextFeedingLevel = env.feedingPanLevelPct;
  if (nextControls.feedingPumpOn && nextFeedingLevel > 2) {
    nextFeedingLevel = clamp(nextFeedingLevel - 0.18 * dt, 0, 100);
  }
  const nextN = clamp(
    env.nitrogenMgKg + (nextControls.feedingPumpOn ? 0.12 * dt : -0.015 * dt),
    80,
    260
  );
  const nextP = clamp(
    env.phosphorusMgKg + (nextControls.feedingPumpOn ? 0.05 * dt : -0.006 * dt),
    25,
    120
  );
  const nextK = clamp(
    env.potassiumMgKg + (nextControls.feedingPumpOn ? 0.08 * dt : -0.01 * dt),
    60,
    220
  );
  const nextPh = clamp(
    env.substratePh + (nextControls.feedingPumpOn ? (6.2 - env.substratePh) * 0.03 * dt : -0.001 * dt),
    4.6,
    7.6
  );

  // One-shot uniform tray spray countdown (auto-stops after 1 complete pass)
  let nextSprayActive = env.sprayOnceActive && !hygiene.doorOpen && !waterInterlock;
  let nextSprayRem = nextSprayActive ? env.sprayOnceRemainingSec : 0;
  let nextSprayCount = env.sprayCyclesCompleted;
  if (nextSprayActive) {
    nextSprayRem = Math.max(0, nextSprayRem - dt);
    if (nextSprayRem <= 0.05) {
      nextSprayActive = false;
      nextSprayRem = 0;
      nextSprayCount += 1;
    }
  }

  const chamberVolM3 =
    chamberModel === 'client_4x3_2ft' ? 2.11 : chamberModel === 'compact_polycarbonate' ? 1.09 : 1.642;
  const ach = round1(nextAirflow / chamberVolM3);
  const uniformityPct = round1(
    clamp(
      (nextControls.hepaBlowerOn ? 84 : 52) +
        (nextControls.circulationFansOn ? (nextControls.circulationFanSpeedPct / 100) * 14 : 0) -
        (hygiene.doorOpen ? 18 : 0),
      40,
      98.8
    )
  );
  const airSterilized =
    nextControls.uvAirSterilizerOn && nextControls.hepaBlowerOn && env.hepaStatus !== 'Failed';

  const nextTank = clamp(env.waterTankLevelPct - waterUsedStep * 0.35, 0, 100);
  const nextHepaHours = env.hepaHoursUsed + (nextControls.hepaBlowerOn ? dt / 3600 : 0);
  const baseHepaDp =
    env.hepaStatus === 'Failed'
      ? 330
      : env.hepaStatus === 'Degraded'
        ? 255
        : env.hepaStatus === 'Service Due'
          ? 185
          : 36 + (env.hepaHoursUsed / Math.max(1, env.hepaMaxHours)) * 45;
  const flowScale = nextControls.hepaBlowerOn ? 0.75 + 0.25 * (nextControls.freshAirInletPct / 100) : 0.15;
  const nextHepaDp = Math.round(baseHepaDp * flowScale);

  return {
    environment: {
      ...env,
      temperature: round1(nextTemp),
      humidity: round1(nextHumidity),
      co2: Math.round(nextCo2),
      airflowM3h: Math.round(nextAirflow),
      airChangesPerHour: ach,
      airflowUniformityPct: uniformityPct,
      airSterilized,
      pressureDiffPa: round1(nextPressure),
      hepaFilterDpPa: nextHepaDp,
      esp32VentState,
      substrateMoisture: round1(nextMoisture),
      nitrogenMgKg: round1(nextN),
      phosphorusMgKg: round1(nextP),
      potassiumMgKg: round1(nextK),
      substratePh: Number(nextPh.toFixed(2)),
      waterTankLevelPct: nextTank,
      waterConsumedLiters: env.waterConsumedLiters + waterUsedStep,
      ultrasonicMistOutputMlHr: ultrasonicOutputMlHr,
      feedingPanLevelPct: round1(nextFeedingLevel),
      feedingValveOpen: nextControls.feedingPumpOn,
      sprayOnceActive: nextSprayActive,
      sprayOnceRemainingSec: round1(nextSprayRem),
      sprayCyclesCompleted: nextSprayCount,
      sprinklerFlowLpm,
      lightLux: nextControls.lightingOn ? stageTarget.lightLux : 10,
      hepaHoursUsed: nextHepaHours,
    },
    controls: nextControls,
  };
}

export interface RiskEvaluationResult {
  overallHygieneStatus: ContaminationStatus;
  riskFactors: string[];
  triggeredRules: Array<{
    ruleKey: string;
    level: AlertLevel;
    category: SystemAlert['category'];
    title: string;
    description: string;
    affectedEquipment: string;
    affectedBatchId?: string;
    highlightTarget3D?: SystemAlert['highlightTarget3D'];
    recommendedAction: string;
  }>;
}

export function evaluateContaminationAndEnvRisk(
  env: EnvironmentState,
  hygiene: HygieneState,
  batches: CultivationBatch[],
  stageTarget: StageEnvironmentTarget
): RiskEvaluationResult {
  const triggeredRules: RiskEvaluationResult['triggeredRules'] = [];
  const riskFactors: string[] = [];

  if (env.hepaStatus === 'Failed' || env.hepaEfficiencyPct < 70) {
    riskFactors.push('H13/H14 HEPA filtration compromised');
    triggeredRules.push({
      ruleKey: 'hepa-failure',
      level: 'CRITICAL',
      category: 'Filtration',
      title: 'H13/H14 HEPA Filtration Integrity Failure',
      description: `Simulated HEPA efficiency dropped to ${env.hepaEfficiencyPct.toFixed(0)}%. Unfiltered spores may enter the SS304 cultivation enclosure.`,
      affectedEquipment: 'H14 Filtered Air Inlet AHU',
      highlightTarget3D: 'hepa',
      recommendedAction:
        'Keep double-gasket doors latched, inspect pre-filter & secondary filter stages, and replace the H13/H14 HEPA module.',
    });
  } else if (
    env.hepaStatus === 'Degraded' ||
    env.hepaStatus === 'Service Due' ||
    env.hepaFilterDpPa >= 180 ||
    env.hepaHoursUsed > env.hepaMaxHours * 0.85
  ) {
    riskFactors.push(`HEPA filter differential pressure elevated (${env.hepaFilterDpPa} Pa)`);
    triggeredRules.push({
      ruleKey: 'hepa-service',
      level: 'WARNING',
      category: 'Filtration',
      title: 'HEPA Differential Pressure Elevated — Filter Service Due',
      description: `HEPA ΔP is ${env.hepaFilterDpPa} Pa (efficiency ${env.hepaEfficiencyPct.toFixed(0)}%, ${Math.round(env.hepaHoursUsed)} / ${env.hepaMaxHours} operating hrs).`,
      affectedEquipment: 'H13/H14 HEPA Fresh-Air Inlet',
      highlightTarget3D: 'hepa',
      recommendedAction: 'Inspect 35% pre-filter and 65% secondary filter and verify HEPA ΔP gauge.',
    });
  }

  if (env.waterTankLevelPct < 20) {
    riskFactors.push(`Humidifier water tank low (${env.waterTankLevelPct.toFixed(0)}%)`);
    triggeredRules.push({
      ruleKey: 'water-low',
      level: 'WARNING',
      category: 'Maintenance',
      title: 'Humidifier Water-Level Warning',
      description: `Technical bay humidifier reservoir dropped to ${env.waterTankLevelPct.toFixed(1)}% (<20% threshold). Refill required to sustain target RH.`,
      affectedEquipment: 'Technical Bay Humidifier Reservoir',
      highlightTarget3D: 'humidifier',
      recommendedAction: 'Refill treated RO/distilled water tank in technical compartment.',
    });
  }

  if (env.substratePh < 5.0 || env.substratePh > 7.4) {
    riskFactors.push(`Substrate pH outside optimal window (${env.substratePh.toFixed(2)})`);
    triggeredRules.push({
      ruleKey: 'ph-drift',
      level: 'WARNING',
      category: 'Hygiene',
      title: 'Substrate Bed pH Outside Optimal Window',
      description: `Substrate pH (${env.substratePh.toFixed(2)}) drifted outside 5.0–7.4 optimal range, raising competitor mold susceptibility.`,
      affectedEquipment: 'Feeding Pan & Substrate Bed Probe',
      recommendedAction: 'Adjust buffered hydration via feeding pan pipework.',
    });
  }

  if (hygiene.doorOpen && hygiene.doorOpenSinceSec >= hygiene.doorOpenAlertThresholdSec) {
    riskFactors.push(`Double-gasket chamber doors open for ${Math.round(hygiene.doorOpenSinceSec)}s`);
    triggeredRules.push({
      ruleKey: 'door-prolonged',
      level: 'CRITICAL',
      category: 'Hygiene',
      title: 'Prolonged Double-Gasket Door Opening',
      description: `Chamber doors have remained open for ${Math.round(hygiene.doorOpenSinceSec)}s (threshold ${hygiene.doorOpenAlertThresholdSec}s). Positive pressure collapsed to ${env.pressureDiffPa.toFixed(1)} Pa.`,
      affectedEquipment: 'Double-Gasket Doors & Compression Latches',
      highlightTarget3D: 'door',
      recommendedAction:
        'Close and engage compression latches on both independently sealed doors immediately.',
    });
  } else if (!hygiene.doorOpen && env.pressureDiffPa < stageTarget.pressureDiffMinPa * 0.5) {
    riskFactors.push(`Low positive pressure differential (${env.pressureDiffPa.toFixed(1)} Pa)`);
    triggeredRules.push({
      ruleKey: 'pressure-low',
      level: 'WARNING',
      category: 'Filtration',
      title: 'Low Positive Air Pressure Differential',
      description: `Chamber differential pressure is ${env.pressureDiffPa.toFixed(1)} Pa (minimum target ${stageTarget.pressureDiffMinPa} Pa).`,
      affectedEquipment: 'Supply Fan & Door Gaskets',
      highlightTarget3D: 'hepa',
      recommendedAction: 'Verify supply blower, inspect silicone/EPDM door gaskets, and balance exhaust damper.',
    });
  }

  if (env.humidity > stageTarget.humidityMax) {
    riskFactors.push(`Elevated humidity (${env.humidity.toFixed(1)}% RH > ${stageTarget.humidityMax}%)`);
    triggeredRules.push({
      ruleKey: 'rh-high',
      level: 'WARNING',
      category: 'Environment',
      title: 'High Relative Humidity — Condensation & Competitor Risk',
      description: `Simulated RH (${env.humidity.toFixed(1)}%) exceeds the ${stageTarget.shortName} upper bound (${stageTarget.humidityMax}%). Standing moisture increases risk of competitor molds (sensors monitor environment only and do not directly identify microorganisms).`,
      affectedEquipment: 'Technical Bay Humidification Unit',
      highlightTarget3D: 'humidifier',
      recommendedAction: 'Engage dehumidification/exhaust cycle and verify condensate drain flow.',
    });
  } else if (env.humidity < stageTarget.humidityMin) {
    riskFactors.push(`Low humidity (${env.humidity.toFixed(1)}% RH < ${stageTarget.humidityMin}%)`);
    triggeredRules.push({
      ruleKey: 'rh-low',
      level: 'WARNING',
      category: 'Environment',
      title: 'Low Relative Humidity for Sheet Cultivation',
      description: `Simulated RH (${env.humidity.toFixed(1)}%) is below the ${stageTarget.shortName} minimum (${stageTarget.humidityMin}%), risking dry Ganoderma mat crusting.`,
      affectedEquipment: 'Technical Bay Humidifier',
      highlightTarget3D: 'humidifier',
      recommendedAction: 'Enable humidification loop and check humidifier water-level sensor.',
    });
  }

  if (env.temperature > stageTarget.tempMax) {
    riskFactors.push(`High chamber temperature (${env.temperature.toFixed(1)}°C > ${stageTarget.tempMax}°C)`);
    triggeredRules.push({
      ruleKey: 'temp-high',
      level: 'WARNING',
      category: 'Environment',
      title: 'Temperature Above Safe Operating Range',
      description: `Chamber temperature (${env.temperature.toFixed(1)}°C) exceeds ${stageTarget.shortName} upper bound (${stageTarget.tempMax}°C).`,
      affectedEquipment: 'Technical Bay Refrigeration Unit',
      highlightTarget3D: 'hvac',
      recommendedAction: 'Activate refrigeration cooling loop and inspect 75 mm PUF door seal.',
    });
  } else if (env.temperature < stageTarget.tempMin) {
    riskFactors.push(`Low chamber temperature (${env.temperature.toFixed(1)}°C < ${stageTarget.tempMin}°C)`);
    triggeredRules.push({
      ruleKey: 'temp-low',
      level: 'WARNING',
      category: 'Environment',
      title: 'Temperature Below Target Range',
      description: `Chamber temperature (${env.temperature.toFixed(1)}°C) is below ${stageTarget.shortName} minimum (${stageTarget.tempMin}°C).`,
      affectedEquipment: 'Technical Bay Heating Element',
      highlightTarget3D: 'hvac',
      recommendedAction: 'Enable heating control in PLC recipe.',
    });
  }

  if (env.co2 > stageTarget.co2Max) {
    riskFactors.push(`Elevated CO2 (${env.co2} ppm > ${stageTarget.co2Max} ppm)`);
    triggeredRules.push({
      ruleKey: 'co2-high',
      level: 'WARNING',
      category: 'Environment',
      title: 'High CO₂ Concentration — Ventilation Required',
      description: `Simulated NDIR CO₂ reached ${env.co2} ppm (limit ${stageTarget.co2Max} ppm).`,
      affectedEquipment: 'Filtered Exhaust & Inline Supply Fan',
      highlightTarget3D: 'exhaust',
      recommendedAction: 'Increase fresh-air exchange percentage and verify filtered exhaust.',
    });
  }

  const confirmedBatch = batches.find(
    (b) => b.finalInspectionResult === 'Confirmed by human inspection' && !b.isolated
  );
  const isolatedBatches = batches.filter((b) => b.isolated);
  const underInspectionBatches = batches.filter(
    (b) => b.contaminationStatus === 'Under Inspection' || b.contaminationStatus === 'Warning'
  );

  if (confirmedBatch) {
    riskFactors.push(`Confirmed contamination in ${confirmedBatch.id} (not yet isolated)`);
    triggeredRules.push({
      ruleKey: `batch-confirmed-${confirmedBatch.id}`,
      level: 'CRITICAL',
      category: 'Visual Inspection',
      title: `Human-Confirmed Contamination in ${confirmedBatch.id}`,
      description: `Operator confirmed visual contamination indicators on ${confirmedBatch.name} (Level ${confirmedBatch.rackIndex + 1}).`,
      affectedEquipment: `SS304 Shelf Level ${confirmedBatch.rackIndex + 1}`,
      affectedBatchId: confirmedBatch.id,
      highlightTarget3D: `rack-${confirmedBatch.rackIndex}` as SystemAlert['highlightTarget3D'],
      recommendedAction:
        'Remove SS304 shelf tray, isolate batch from tracking, and sanitise rounded SS304 interior.',
    });
  }

  let overallHygieneStatus: ContaminationStatus = 'Normal';
  if (
    triggeredRules.some((r) => r.level === 'CRITICAL') ||
    batches.some((b) => b.contaminationStatus === 'Critical')
  ) {
    overallHygieneStatus = 'Critical';
  } else if (isolatedBatches.length > 0) {
    overallHygieneStatus = 'Isolated';
  } else if (underInspectionBatches.length > 0) {
    overallHygieneStatus = 'Under Inspection';
  } else if (triggeredRules.some((r) => r.level === 'WARNING')) {
    overallHygieneStatus = 'Warning';
  }

  return { overallHygieneStatus, riskFactors, triggeredRules };
}

export function applyInspectionToBatch(
  batch: CultivationBatch,
  params: {
    inspector: string;
    abnormality: VisualIndicatorType;
    verdict: InspectionVerdict;
    notes: string;
    correctiveAction: string;
    isHumanConfirmed: boolean;
    timestamp: string;
  }
): CultivationBatch {
  const safeVerdict: InspectionVerdict =
    params.verdict === 'Confirmed by human inspection' && !params.isHumanConfirmed
      ? 'Requires manual inspection'
      : params.verdict;

  let nextStatus: ContaminationStatus = batch.isolated ? 'Isolated' : 'Normal';
  if (!batch.isolated) {
    if (safeVerdict === 'Confirmed by human inspection') {
      nextStatus = 'Critical';
    } else if (safeVerdict === 'Potential contamination' || safeVerdict === 'Requires manual inspection') {
      nextStatus = 'Under Inspection';
    } else {
      nextStatus = 'Normal';
    }
  }

  const abnormalities =
    params.abnormality !== 'None' && !batch.detectedAbnormalities.includes(params.abnormality)
      ? [...batch.detectedAbnormalities, params.abnormality]
      : params.abnormality === 'None' && safeVerdict === 'Normal appearance'
        ? []
        : batch.detectedAbnormalities;

  return {
    ...batch,
    contaminationStatus: nextStatus,
    detectedAbnormalities: abnormalities,
    finalInspectionResult: safeVerdict,
    inspectionNotes: params.notes || batch.inspectionNotes,
    correctiveActions: params.correctiveAction || batch.correctiveActions,
    inspectionHistory: [
      {
        id: `insp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        timestamp: params.timestamp,
        inspector: params.inspector,
        abnormality: params.abnormality,
        verdict: safeVerdict,
        notes: params.notes,
        correctiveAction: params.correctiveAction,
      },
      ...batch.inspectionHistory,
    ],
  };
}

export function computeCleaningCompletion(tasks: CleaningTask[]): {
  completed: number;
  total: number;
  percentage: number;
} {
  const total = tasks.length;
  const completed = tasks.filter((t) => t.completed).length;
  const percentage = total === 0 ? 100 : Math.round((completed / total) * 100);
  return { completed, total, percentage };
}

export function calculateBiologicalEfficiency(harvestKg: number, drySubstrateKg: number): number {
  if (drySubstrateKg <= 0) return 0;
  return round1((harvestKg / drySubstrateKg) * 100);
}

/**
 * Computes deterministic harvested sheet weight from batch moisture, progress, and hygiene state.
 */
export function computeDeterministicHarvestWeight(batch: CultivationBatch): number {
  const progressFactor = clamp(batch.growthProgress / 92, 0.72, 1.06);
  const moisturePenalty = Math.abs(batch.substrateMoisturePct - 65) * 0.008;
  const hygieneFactor = batch.contaminationStatus === 'Normal' ? 1.0 : 0.88;
  return round1(Math.max(0.5, batch.estimatedYieldKg * progressFactor * (1 - moisturePenalty) * hygieneFactor));
}
