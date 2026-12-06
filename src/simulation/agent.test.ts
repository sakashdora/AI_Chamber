import assert from 'node:assert/strict';
import test from 'node:test';
import { parseDeviceReading } from '../hardware/iotAdapter';
import { automationDecision, forecastChamber, stepManagedChamber } from './automation';
import { detectAnomaly } from './chamberModel';
import { answerQuestion } from './researchAssistant';
import { createInitialSimulationState } from './seedData';
import { getStageTarget } from './species';
import { analyzeTray, makeTraySample } from './visionModel';

function fixture() {
  const state = createInitialSimulationState();
  const batch = state.batches[0];
  const recipe = getStageTarget(state.speciesProfiles[batch.speciesId], batch.stage);
  return { state, batch, recipe };
}

test('managed simulation pauses climate and growth during a breach and resumes the recipe', () => {
  const { state, recipe } = fixture();
  state.controls.uvCavitySanitizeOn = true;
  state.controls.feedingPumpOn = true;
  state.environment.sprayOnceActive = true;
  state.environment.sprayOnceRemainingSec = 2;
  const open = stepManagedChamber(state, recipe, { ...state.hygiene, doorOpen: true }, 5);
  assert.equal(open.decision.key, 'door');
  assert.equal(open.hold, true);
  assert.equal(open.controls.heatingOn, false);
  assert.equal(open.controls.uvCavitySanitizeOn, false);
  assert.equal(open.controls.feedingPumpOn, false);
  assert.equal(open.environment.sprayOnceActive, false);
  assert.equal(open.controls.autoControlEnabled, true);
  assert.ok(open.environment.pressureDiffPa < state.environment.pressureDiffPa);

  const closed = stepManagedChamber({ ...state, environment: open.environment, controls: open.controls }, recipe, state.hygiene, 5);
  assert.equal(closed.hold, false);
  assert.equal(closed.controls.humidityTarget, recipe.humidityTarget);
  assert.ok(closed.environment.pressureDiffPa > open.environment.pressureDiffPa);
});

test('dry-run protection inhibits water equipment and the forecast preserves input state', () => {
  const { state, recipe } = fixture();
  state.environment.waterTankLevelPct = 1;
  state.environment.humidity = 60;
  assert.equal(automationDecision(state, recipe).key, 'water');
  const result = stepManagedChamber(state, recipe, state.hygiene, 5);
  assert.equal(result.controls.humidifierOn, false);
  assert.equal(result.controls.ultrasonicHumidifierOn, false);
  assert.equal(result.environment.waterTankLevelPct, 1);
  const before = structuredClone(state);
  const forecast = forecastChamber(state, recipe);
  assert.ok(forecast.humidity < state.environment.humidity);
  assert.deepEqual(state, before);
});

test('fitted anomaly baseline ranks the injected pressure and HEPA faults', () => {
  const { state, recipe } = fixture();
  assert.equal(detectAnomaly(state.environment, recipe).flagged, false);
  const breach = detectAnomaly({ ...state.environment, pressureDiffPa: 0.4 }, recipe);
  assert.equal(breach.flagged, true);
  assert.equal(breach.drivers[0].name, 'Pressure drop');
  const degraded = detectAnomaly({ ...state.environment, pressureDiffPa: 4, hepaFilterDpPa: 230 }, recipe);
  assert.equal(degraded.flagged, true);
  assert.equal(degraded.drivers[0].name, 'HEPA differential');
});

test('trained pixel model distinguishes sample coverage and flags green pixels independently', () => {
  const early = analyzeTray(makeTraySample('early'));
  const dense = analyzeTray(makeTraySample('dense'));
  const flagged = analyzeTray(makeTraySample('green'));
  assert.ok(dense.coveragePct > early.coveragePct + 15);
  assert.ok(flagged.unusualPct > 2);
  assert.ok(early.unusualPct < 1);
  assert.ok(dense.unusualPct < 1);
  assert.equal(flagged.mask.length, 240 * 144 * 4);
});

test('gateway telemetry rejects stale, invalid and simulated inputs', () => {
  const now = Date.parse('2026-12-05T12:00:00Z');
  const valid = {
    source: 'LIVE_DEVICE', quality: 'ok', timestamp: new Date(now).toISOString(), deviceId: 'bench-01',
    temperatureC: 24, humidityPct: 81, co2Ppm: 970, pressureDiffPa: -2, airflowM3h: 120, waterLevelPct: 52, doorClosed: true,
  };
  assert.equal(parseDeviceReading(valid, now).pressureDiffPa, -2);
  assert.throws(() => parseDeviceReading(valid, now + 13_000), /stale/);
  assert.throws(() => parseDeviceReading({ ...valid, humidityPct: '81' }, now), /humidityPct/);
  assert.throws(() => parseDeviceReading({ ...valid, source: 'SIMULATED' }, now), /source/);
});

test('assistant returns state-dependent telemetry and refuses stale device ground truth', () => {
  const { state, batch, recipe } = fixture();
  const readings = answerQuestion('What are the current readings?', state, batch, recipe, null);
  assert.match(readings.answer, /27\.5 °C/);
  const forecast = answerQuestion('Show the 30-second forecast', state, batch, recipe, null);
  assert.match(forecast.answer, /30 seconds/);
  const disconnected = answerQuestion('What are the current readings?', { ...state, operatingMode: 'real_device' }, batch, recipe, null);
  assert.match(disconnected.answer, /valid sensor packet is unavailable/);
});
