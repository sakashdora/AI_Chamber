import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { activeTrayBatch } from '../src/simulation/chamberLayout';
import { createInitialSimulationState } from '../src/simulation/seedData';
import { getStageTarget } from '../src/simulation/species';
import type { EcosystemSnapshot } from '../src/types/chamber';
import type { ShowcaseFrame, ShowcaseScene, ShowcaseScore, ShowcaseUpdate } from '../src/types/showcase';
import { EcosystemDatabase } from './db';
import { EcosystemManager } from './ecosystemManager';

const WINDOW_SECONDS = 45;
const STEADY_SECONDS = 5;
const DOOR_SECONDS = 18;
const RUN_LIMIT = 8;
const RUN_TTL = 15 * 60_000;
const ACTOR = 'Showcase simulator';

interface ShowcaseSession {
  id: string;
  status: ShowcaseUpdate['status'];
  initial: EcosystemSnapshot;
  frames: ShowcaseFrame[];
  recipe: ShowcaseUpdate['recipe'];
  scores?: ShowcaseUpdate['scores'];
  error?: string;
  touched: number;
  work?: Promise<void>;
}

function createSimulator() {
  const db = new EcosystemDatabase(':memory:');
  const initial = createInitialSimulationState();
  db.setKv('simulation_state', {
    ...initial,
    simTimeSec: 0,
    isPlayingGrowth: false,
    alerts: [],
    visualInspections: [],
    telemetryHistory: [],
    dataLogger: [],
    batches: initial.batches.map((batch) => ({ ...batch, contaminationStatus: 'Normal', detectedAbnormalities: [] })),
  });
  db.setKv('ecosystem_flags', { activeAiProvider: 'local_deterministic', autoAiOrchestration: false });
  const manager = new EcosystemManager(db, { isolatedSimulation: true });
  return { manager, close() { manager.stop(); db.close(); } };
}

function score(samples: EcosystemSnapshot[], waterBefore: number, recipe: ShowcaseUpdate['recipe']): ShowcaseScore {
  let inRange = 0;
  let streak = 0;
  let recoverySeconds: number | null = null;
  let humidifierSeconds = 0;
  let heatingSeconds = 0;
  let coolingSeconds = 0;
  let exhaustSeconds = 0;
  for (const [index, sample] of samples.entries()) {
    const { environment, controls } = sample.simulationState;
    const within = environment.humidity >= recipe.humidityMin && environment.humidity <= recipe.humidityMax;
    if (within) inRange++;
    streak = within ? streak + 1 : 0;
    if (streak >= recipe.steadySeconds && recoverySeconds === null) recoverySeconds = index + 1;
    if (controls.ultrasonicHumidifierOn || controls.humidifierOn || controls.mistingOn) humidifierSeconds++;
    if (controls.heatingOn) heatingSeconds++;
    if (controls.coolingOn) coolingSeconds++;
    if (controls.exhaustFanOn) exhaustSeconds++;
  }
  const last = samples.at(-1)?.simulationState.environment.waterConsumedLiters ?? waterBefore;
  return {
    recoverySeconds, inRangePercent: 100 * inRange / samples.length,
    waterLiters: Math.max(0, last - waterBefore), humidifierSeconds, heatingSeconds, coolingSeconds, exhaustSeconds,
  };
}

export class ShowcaseService {
  private sessions = new Map<string, ShowcaseSession>();
  private readonly stopSignal = new AbortController();

  constructor(private readonly tickDelayMs = 420) {}

  start(): ShowcaseUpdate | null {
    const now = Date.now();
    for (const session of this.sessions.values()) {
      if (session.status !== 'running' && now - session.touched > RUN_TTL) this.sessions.delete(session.id);
    }
    if (this.sessions.size >= RUN_LIMIT) {
      const finished = [...this.sessions.values()].filter((entry) => entry.status !== 'running').sort((a, b) => a.touched - b.touched);
      if (!finished.length) return null;
      this.sessions.delete(finished[0].id);
    }

    const ai = createSimulator();
    const initial = ai.manager.getSnapshot();
    const batch = activeTrayBatch(initial.simulationState);
    const target = getStageTarget(initial.simulationState.speciesProfiles[batch.speciesId], batch.stage);
    const session: ShowcaseSession = {
      id: randomUUID(), status: 'running', initial, frames: [], touched: now,
      recipe: { name: target.shortName, humidityMin: target.humidityMin, humidityMax: target.humidityMax,
        steadySeconds: STEADY_SECONDS, windowSeconds: WINDOW_SECONDS },
    };
    this.sessions.set(session.id, session);
    session.work = this.run(session, ai).catch(() => {
      session.status = 'failed';
      session.error = 'The simulator could not finish this run.';
    }).finally(() => { session.touched = Date.now(); });
    return this.update(session, 0, true);
  }

  read(id: string, after: number): ShowcaseUpdate | undefined {
    const session = this.sessions.get(id);
    return session && this.update(session, after, false);
  }

  async waitFor(id: string): Promise<ShowcaseUpdate | undefined> {
    const session = this.sessions.get(id);
    if (!session) return undefined;
    await session.work;
    return this.update(session, 0, true);
  }

  async close(): Promise<void> {
    this.stopSignal.abort();
    await Promise.all([...this.sessions.values()].map((session) => session.work));
    this.sessions.clear();
  }

  private update(session: ShowcaseSession, after: number, includeInitial: boolean): ShowcaseUpdate {
    session.touched = Date.now();
    return {
      id: session.id, status: session.status, cursor: session.frames.length,
      frames: session.frames.slice(after), initial: includeInitial ? session.initial : undefined,
      recipe: session.recipe, scores: session.scores, error: session.error,
    };
  }

  private async run(session: ShowcaseSession, ai: ReturnType<typeof createSimulator>) {
    let baseline: ReturnType<typeof createSimulator> | undefined;
    let door: ReturnType<typeof createSimulator> | undefined;
    const tick = () => delay(this.tickDelayMs, undefined, { signal: this.stopSignal.signal });
    const record = (scene: ShowcaseScene, snapshot: EcosystemSnapshot, event?: string) => {
      const { simulationState: state, aiDecisionLogs, commandHistory } = snapshot;
      const decision = aiDecisionLogs[0];
      session.frames.push({
        scene, elapsed: state.simTimeSec, timestamp: snapshot.serverTimestamp,
        environment: state.environment, controls: state.controls, doorOpen: state.hygiene.doorOpen,
        doorOpenSinceSec: state.hygiene.doorOpenSinceSec, shelves: snapshot.shelfReadings,
        alerts: state.alerts.slice(0, 12), decision,
        command: decision?.commandId ? commandHistory.find((entry) => entry.id === decision.commandId) : undefined,
        event,
      });
    };
    try {
      baseline = createSimulator();
      record('humidity', session.initial, 'Nominal four-tray chamber');
      await tick();
      await Promise.all([
        baseline.manager.applyScenario('humidity_low', ACTOR, 'operator'),
        ai.manager.applyScenario('humidity_low', ACTOR, 'operator'),
      ]);
      const aiStart = ai.manager.getSnapshot();
      const baselineStart = baseline.manager.getSnapshot();
      record('humidity', aiStart, 'Humidity drops to 68% RH');
      await tick();
      const stopRecording = ai.manager.subscribe((snapshot) => record('humidity', snapshot));
      try {
        await Promise.all([
          baseline.manager.runAiDecisionCycle('Showcase humidity drop', false),
          ai.manager.runAiDecisionCycle('Showcase humidity drop', true),
        ]);
      } finally {
        stopRecording();
      }
      const samples = { baseline: [] as EcosystemSnapshot[], ai: [] as EcosystemSnapshot[] };
      for (let sec = 1; sec <= WINDOW_SECONDS; sec++) {
        await tick();
        baseline.manager.stepSimulation();
        ai.manager.stepSimulation();
        samples.baseline.push(baseline.manager.getSnapshot());
        const snapshot = ai.manager.getSnapshot();
        samples.ai.push(snapshot);
        record('humidity', snapshot);
      }
      session.scores = {
        baseline: score(samples.baseline, baselineStart.simulationState.environment.waterConsumedLiters, session.recipe),
        ai: score(samples.ai, aiStart.simulationState.environment.waterConsumedLiters, session.recipe),
      };

      door = createSimulator();
      await door.manager.applyScenario('door_breach', ACTOR, 'operator');
      door.manager.stepSimulation();
      await door.manager.runAiDecisionCycle('Showcase door breach', true);
      record('door', door.manager.getSnapshot(), 'Door open · climate outputs held');
      for (let sec = 2; sec <= DOOR_SECONDS; sec++) {
        await tick();
        if (sec === 9) door.manager.toggleDoor('Simulated operator', 'operator');
        door.manager.stepSimulation();
        record('door', door.manager.getSnapshot(), sec === 9 ? 'Simulated operator closes the door' : undefined);
      }
      session.status = 'complete';
    } finally {
      door?.close();
      baseline?.close();
      ai.close();
    }
  }
}
