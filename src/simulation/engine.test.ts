import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyInspectionToBatch,
  calculateBiologicalEfficiency,
  compute30DayGrowthCurve,
  computeCleaningCompletion,
  computeDeterministicHarvestWeight,
  computeShelfLevelReadings,
  estimateHarvestDate,
  evaluateContaminationAndEnvRisk,
  getGrowthPhaseFromProgress,
  getStageFromProgress,
  stepEnvironment,
} from './engine';
import { createInitialSimulationState } from './seedData';
import { DEFAULT_SPECIES_PROFILES, getStageTarget } from './species';

test('getStageFromProgress maps 0-100% accurately across all 7 sheet cultivation stages', () => {
  const stages = DEFAULT_SPECIES_PROFILES.oyster.stages;
  assert.equal(getStageFromProgress(0, stages).stage, 1);
  assert.equal(getStageFromProgress(20, stages).stage, 2);
  assert.equal(getStageFromProgress(36, stages).stage, 3);
  assert.equal(getStageFromProgress(55, stages).stage, 4);
  assert.equal(getStageFromProgress(75, stages).stage, 5);
  assert.equal(getStageFromProgress(90, stages).stage, 6);
  assert.equal(getStageFromProgress(98, stages).stage, 7);
});

test('stepEnvironment cooling lowers temperature and humidifier/misting raises RH & consumes water', () => {
  const state = createInitialSimulationState();
  const stageTarget = getStageTarget(state.speciesProfiles.oyster, 5);

  const coolingResult = stepEnvironment(
    { ...state.environment, temperature: 28.0, humidity: 80.0, waterConsumedLiters: 10 },
    {
      ...state.controls,
      autoControlEnabled: false,
      coolingOn: true,
      heatingOn: false,
      humidifierOn: true,
      mistingOn: true,
    },
    state.hygiene,
    stageTarget,
    4,
    4
  );

  assert.ok(coolingResult.environment.temperature < 28.0, 'Cooling should reduce temperature');
  assert.ok(coolingResult.environment.humidity > 80.0, 'Humidifier + misting should raise RH');
  assert.ok(coolingResult.environment.waterConsumedLiters > 10, 'Water consumption should increment');
});

test('stepEnvironment drops positive pressure differential when chamber door is opened', () => {
  const state = createInitialSimulationState();
  const stageTarget = getStageTarget(state.speciesProfiles.oyster, 5);

  const openResult = stepEnvironment(
    { ...state.environment, pressureDiffPa: 14.0 },
    state.controls,
    { ...state.hygiene, doorOpen: true, doorOpenSinceSec: 15 },
    stageTarget,
    3,
    4
  );

  assert.ok(
    openResult.environment.pressureDiffPa < 10.0,
    'Opening door should rapidly drop positive pressure differential'
  );
});

test('computeShelfLevelReadings captures microclimate variation across four industrial and compact trays', () => {
  const state = createInitialSimulationState();
  const industrial = computeShelfLevelReadings(state.environment, state.controls, state.hygiene, 'industrial_1642l');
  assert.deepEqual(industrial.map((reading) => reading.level), [1, 2, 3, 4]);
  assert.ok(industrial[3].temperatureC >= industrial[0].temperatureC, 'Upper shelf should trend slightly warmer');
  assert.ok(industrial[0].humidityPct >= industrial[3].humidityPct, 'Lower shelf near inlet should trend higher RH');
  assert.ok(industrial[3].co2Ppm >= industrial[0].co2Ppm, 'Upper shelf should reflect slightly higher CO2');

  const levels4 = computeShelfLevelReadings(state.environment, state.controls, state.hygiene, 'compact_polycarbonate');
  assert.equal(levels4.length, 4);
});

test('evaluateContaminationAndEnvRisk triggers CRITICAL alert on prolonged door opening and HEPA failure', () => {
  const state = createInitialSimulationState();
  const stageTarget = getStageTarget(state.speciesProfiles.oyster, 5);

  const res = evaluateContaminationAndEnvRisk(
    { ...state.environment, hepaStatus: 'Failed', hepaEfficiencyPct: 45, pressureDiffPa: 1.0 },
    { ...state.hygiene, doorOpen: true, doorOpenSinceSec: 45 },
    state.batches,
    stageTarget
  );

  assert.equal(res.overallHygieneStatus, 'Critical');
  assert.ok(res.triggeredRules.some((r) => r.ruleKey === 'hepa-failure' && r.level === 'CRITICAL'));
  assert.ok(res.triggeredRules.some((r) => r.ruleKey === 'door-prolonged' && r.level === 'CRITICAL'));
});

test('evaluateContaminationAndEnvRisk triggers WARNING on high humidity without claiming direct mold sensing', () => {
  const state = createInitialSimulationState();
  const stageTarget = getStageTarget(state.speciesProfiles.oyster, 5); // max 95%

  const res = evaluateContaminationAndEnvRisk(
    { ...state.environment, humidity: 97.5 },
    state.hygiene,
    state.batches,
    stageTarget
  );

  const rhRule = res.triggeredRules.find((r) => r.ruleKey === 'rh-high');
  assert.ok(rhRule, 'Should trigger high RH warning');
  assert.equal(rhRule.level, 'WARNING');
  assert.ok(
    rhRule.description.toLowerCase().includes('do not directly identify microorganisms'),
    'Must scientifically clarify sensors do not directly detect microorganisms'
  );
});

test('applyInspectionToBatch prevents automated visual predictions from confirming biological contamination', () => {
  const state = createInitialSimulationState();
  const batch = state.batches[0];

  const unconfirmed = applyInspectionToBatch(batch, {
    inspector: 'Simulated IP Camera',
    abnormality: 'Green mold-like patches',
    verdict: 'Confirmed by human inspection',
    notes: 'Automated visual cue',
    correctiveAction: 'Inspect physically',
    isHumanConfirmed: false,
    timestamp: '2026-11-19 08:00',
  });

  assert.equal(unconfirmed.finalInspectionResult, 'Requires manual inspection');
  assert.equal(unconfirmed.contaminationStatus, 'Under Inspection');

  const humanConfirmed = applyInspectionToBatch(unconfirmed, {
    inspector: 'A. Patel',
    abnormality: 'Green mold-like patches',
    verdict: 'Confirmed by human inspection',
    notes: 'Verified in person',
    correctiveAction: 'Isolate tray immediately',
    isHumanConfirmed: true,
    timestamp: '2026-11-19 08:05',
  });

  assert.equal(humanConfirmed.finalInspectionResult, 'Confirmed by human inspection');
  assert.equal(humanConfirmed.contaminationStatus, 'Critical');
  assert.equal(humanConfirmed.inspectionHistory.length, batch.inspectionHistory.length + 2);
});

test('computeCleaningCompletion and biological efficiency calculations are accurate', () => {
  const state = createInitialSimulationState();
  const completion = computeCleaningCompletion(state.hygiene.cleaningChecklist);
  assert.equal(completion.total, 8);
  assert.equal(completion.completed, 4);
  assert.equal(completion.percentage, 50);

  assert.equal(calculateBiologicalEfficiency(9.0, 12.0), 75.0);
  assert.ok(estimateHarvestDate('2026-11-01', 50, 21).match(/^\d{4}-\d{2}-\d{2}$/));
});

test('75 mm PUF industrial shell retains heat better than polycarbonate in warm pilot shed & harvest weight is deterministic', () => {
  const state = createInitialSimulationState();
  const stageTarget = getStageTarget(state.speciesProfiles.ganoderma, 5);
  const idleControls = { ...state.controls, autoControlEnabled: false, coolingOn: false, heatingOn: false };

  const pufRes = stepEnvironment(
    { ...state.environment, temperature: 24.0 },
    idleControls,
    state.hygiene,
    stageTarget,
    5,
    5,
    'industrial_1642l',
    'pilot_shed'
  );
  const polyRes = stepEnvironment(
    { ...state.environment, temperature: 24.0 },
    idleControls,
    state.hygiene,
    stageTarget,
    5,
    5,
    'compact_polycarbonate',
    'pilot_shed'
  );

  assert.ok(
    pufRes.environment.temperature < polyRes.environment.temperature,
    'PUF-insulated 1,642 L shell should drift slower toward 32°C pilot shed ambient than polycarbonate'
  );

  const w1 = computeDeterministicHarvestWeight(state.batches[1]);
  const w2 = computeDeterministicHarvestWeight(state.batches[1]);
  assert.equal(w1, w2);
  assert.ok(w1 > 0);
});

test('ESP32 CO2 ventilation loop, lighting schedule, HEPA dP, and water-level warnings behave accurately', () => {
  const state = createInitialSimulationState();
  const stageTarget = getStageTarget(state.speciesProfiles.ganoderma, 5);

  // CO2 above configured target -> PURGING_CO2 & boosted fresh-air exchange
  const purgeRes = stepEnvironment(
    { ...state.environment, co2: 1420 },
    { ...state.controls, autoControlEnabled: true, co2TargetPpm: 1150, freshAirInletPct: 40, lightingScheduleEnabled: true, lightingStartHour: 6, lightingEndHour: 18 },
    state.hygiene,
    stageTarget,
    1,
    5,
    'industrial_1642l',
    'cleanroom_ac',
    12 // noon -> within 06:00-18:00 schedule
  );
  assert.equal(purgeRes.environment.esp32VentState, 'PURGING_CO2');
  assert.ok(purgeRes.controls.freshAirInletPct >= 84);
  assert.equal(purgeRes.controls.exhaustFanOn, true);
  assert.equal(purgeRes.controls.lightingOn, true);

  // Outside lighting schedule -> lighting turns OFF
  const nightRes = stepEnvironment(
    { ...state.environment, co2: 900 },
    { ...state.controls, autoControlEnabled: true, co2TargetPpm: 1150, lightingScheduleEnabled: true, lightingStartHour: 6, lightingEndHour: 18 },
    state.hygiene,
    stageTarget,
    1,
    5,
    'industrial_1642l',
    'cleanroom_ac',
    22 // 22:00 -> outside 06:00-18:00
  );
  assert.equal(nightRes.environment.esp32VentState, 'MAINTAINING');
  assert.equal(nightRes.controls.lightingOn, false);

  // Low water tank (<20%) and high HEPA dP (>=180 Pa) trigger warnings
  const risk = evaluateContaminationAndEnvRisk(
    { ...state.environment, waterTankLevelPct: 14, hepaFilterDpPa: 192, hepaStatus: 'Service Due' },
    state.hygiene,
    state.batches,
    stageTarget
  );
  assert.ok(risk.triggeredRules.some((r) => r.ruleKey === 'water-low'));
  assert.ok(risk.triggeredRules.some((r) => r.ruleKey === 'hepa-service'));
});

test('client_4x3_2ft 3-tier readings, 30-day lag/log curve, 1-shot spray, ultrasonic mist, and pH alert work accurately', () => {
  const state = createInitialSimulationState();
  const stageTarget = getStageTarget(state.speciesProfiles.ganoderma, 5);

  const curve = compute30DayGrowthCurve(30);
  assert.equal(curve.length, 31);
  assert.equal(curve[0].phase, 'Lag');
  assert.equal(curve[11].phase, 'Log');
  assert.equal(curve[26].phase, 'Stationary');
  assert.ok(curve[18].colonizationPct > curve[4].colonizationPct);

  assert.equal(getGrowthPhaseFromProgress(5, 30).phase, 'Lag');
  assert.equal(getGrowthPhaseFromProgress(40, 30).phase, 'Log');
  assert.equal(getGrowthPhaseFromProgress(95, 30).phase, 'Stationary');

  const tiers3 = computeShelfLevelReadings(
    state.environment,
    state.controls,
    state.hygiene,
    'client_4x3_2ft'
  );
  assert.equal(tiers3.length, 3);
  assert.ok(tiers3[0].label.includes('Tier'));

  // One-shot spray completes and resets sprayOnceActive while incrementing sprayCyclesCompleted
  const sprayRes = stepEnvironment(
    {
      ...state.environment,
      sprayOnceActive: true,
      sprayOnceRemainingSec: 0.5,
      sprayCyclesCompleted: 0,
      sprayAgentMode: 'spirit_ipa',
    },
    {
      ...state.controls,
      autoControlEnabled: false,
      ultrasonicHumidifierOn: true,
      uvAirSterilizerOn: true,
    },
    state.hygiene,
    stageTarget,
    1,
    5,
    'client_4x3_2ft',
    'cleanroom_ac',
    12
  );
  assert.equal(sprayRes.environment.sprayOnceActive, false);
  assert.equal(sprayRes.environment.sprayOnceRemainingSec, 0);
  assert.equal(sprayRes.environment.sprayCyclesCompleted, 1);
  assert.equal(sprayRes.environment.airSterilized, true);
  assert.ok(sprayRes.environment.ultrasonicMistOutputMlHr > 0);
  assert.ok(sprayRes.environment.airflowUniformityPct >= 80);

  const phRisk = evaluateContaminationAndEnvRisk(
    { ...state.environment, substratePh: 4.4 },
    state.hygiene,
    state.batches,
    stageTarget
  );
  assert.ok(phRisk.triggeredRules.some((r) => r.ruleKey === 'ph-drift'));

  // Continuous overhead sprinkler flow & tank guard
  const sprRes = stepEnvironment(
    { ...state.environment, humidity: 80, waterTankLevelPct: 60 },
    {
      ...state.controls,
      autoControlEnabled: false,
      sprinklerOn: true,
      humidifierOn: false,
      ultrasonicHumidifierOn: false,
      mistingOn: false,
    },
    state.hygiene,
    stageTarget,
    4,
    5,
    'client_4x3_2ft',
    'cleanroom_ac',
    12
  );
  assert.equal(sprRes.environment.sprinklerFlowLpm, 1.8);
  assert.ok(sprRes.environment.humidity > 80);
  assert.ok(sprRes.environment.waterTankLevelPct < 60);

  const emptySprRes = stepEnvironment(
    { ...state.environment, waterTankLevelPct: 1 },
    { ...state.controls, autoControlEnabled: false, sprinklerOn: true },
    state.hygiene,
    stageTarget,
    4,
    5,
    'client_4x3_2ft',
    'cleanroom_ac',
    12
  );
  assert.equal(emptySprRes.environment.sprinklerFlowLpm, 0);
});
