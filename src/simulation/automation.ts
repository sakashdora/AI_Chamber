import type { AgentEvent, EnvironmentState, HygieneState, SimulationState, StageEnvironmentTarget } from '../types/chamber';
import { stepEnvironment } from './engine';
import { activeTrayBlockCount } from './chamberLayout';

export function automationDecision(state: SimulationState, stage: StageEnvironmentTarget) {
  if (!state.agent.enabled || !state.controls.autoControlEnabled) {
    return { key: 'manual', title: 'Manual control', detail: 'The twin is using operator-selected controls.' };
  }
  if (state.hygiene.doorOpen) {
    return { key: 'door', title: 'Door interlock engaged', detail: 'Climate outputs and growth playback are on hold until the door closes.' };
  }
  if (state.environment.hepaStatus === 'Failed' || state.environment.hepaStatus === 'Degraded') {
    return { key: 'filter', title: 'Filtration hold engaged', detail: 'Climate outputs and growth playback are on hold. Inspect the filter before resuming.' };
  }
  if (state.environment.waterTankLevelPct <= 2) {
    return { key: 'water', title: 'Dry-run protection engaged', detail: 'Humidification and spray are off until the reservoir is refilled.' };
  }
  return {
    key: ['recipe', state.activeBatchId, stage.stage, stage.tempTarget, stage.humidityTarget, stage.co2Target].join(':'),
    title: 'Stage recipe active',
    detail: [stage.shortName, stage.tempTarget + ' °C', stage.humidityTarget + '% RH', stage.co2Target + ' ppm CO₂ threshold'].join(' · '),
  };
}

export function withAgentEvents(
  state: SimulationState,
  events: Array<Omit<AgentEvent, 'id' | 'timestamp'>>,
  timestamp: string
): SimulationState['agent'] {
  if (!events.length) return state.agent;
  return {
    ...state.agent,
    journal: [
      ...events.map((event, index) => ({ ...event, timestamp, id: event.kind + '-' + timestamp + '-' + index })),
      ...state.agent.journal,
    ].slice(0, 100),
  };
}

export function stepManagedChamber(
  state: SimulationState,
  stage: StageEnvironmentTarget,
  hygiene: HygieneState,
  activeBlocks: number,
  currentHour?: number
) {
  const decision = automationDecision({ ...state, hygiene }, stage);
  const hold = decision.key === 'door' || decision.key === 'filter';
  const managed = decision.key !== 'manual';
  let controls = state.controls;
  let environment = state.environment;
  if (managed) {
    controls = {
      ...controls,
      tempSetpoint: stage.tempTarget,
      humidityTarget: stage.humidityTarget,
      co2TargetPpm: stage.co2Target,
      ultrasonicHumidifierOn: environment.humidity < stage.humidityTarget - 2,
      uvCavitySanitizeOn: false,
      co2DosingEnabled: false,
    };
  }
  if (hold) {
    controls = {
      ...controls,
      autoControlEnabled: false,
      coolingOn: false,
      heatingOn: false,
      humidifierOn: false,
      ultrasonicHumidifierOn: false,
      mistingOn: false,
      sprinklerOn: false,
      feedingPumpOn: false,
      uvCavitySanitizeOn: false,
      freshAirInletPct: 54,
    };
    environment = { ...environment, sprayOnceActive: false, sprayOnceRemainingSec: 0 };
  }
  const next = stepEnvironment(environment, controls, hygiene, stage, 1, activeBlocks, state.viewport.chamberModel, state.ambientProfile, currentHour);
  next.controls.autoControlEnabled = state.controls.autoControlEnabled;
  return { ...next, decision, hold };
}

export function forecastChamber(state: SimulationState, stage: StageEnvironmentTarget, seconds = 30): EnvironmentState {
  let { environment, controls } = state;
  const blocks = activeTrayBlockCount(state);
  for (let i = 0; i < seconds; i++) {
    ({ environment, controls } = stepManagedChamber({ ...state, environment, controls }, stage, state.hygiene, blocks));
  }
  return environment;
}
