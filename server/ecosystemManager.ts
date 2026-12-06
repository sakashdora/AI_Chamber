import crypto from 'node:crypto';
import { stepManagedChamber, withAgentEvents } from '../src/simulation/automation';
import { ANOMALY_CUTOFF, ANOMALY_MODEL_VERSION, detectAnomaly } from '../src/simulation/chamberModel';
import { activeTrayBatch, activeTrayBlockCount, isAssigned, isTrayIndex, normalizeTrayAssignments } from '../src/simulation/chamberLayout';
import {
  applyInspectionToBatch,
  calculateBiologicalEfficiency,
  computeDeterministicHarvestWeight,
  computeShelfLevelReadings,
  evaluateContaminationAndEnvRisk,
  getStageFromProgress,
  round1,
} from '../src/simulation/engine';
import { createInitialSimulationState } from '../src/simulation/seedData';
import { getStageTarget } from '../src/simulation/species';
import type {
  AgentEvent,
  AiDecisionLogEntry,
  AiProviderId,
  AmbientProfileId,
  AuditLogEntry,
  ChamberModelId,
  CommandHistoryEntry,
  CultivationBatch,
  DemoScenarioId,
  EcosystemSnapshot,
  EnvironmentState,
  EquipmentControls,
  FeedingHistoryEntry,
  FeedingScheduleItem,
  GrowthStageId,
  InspectionVerdict,
  NutrientInventoryItem,
  OperatingMode,
  SimulationState,
  SpeciesId,
  StageEnvironmentTarget,
  SystemAlert,
  ViewportOptions,
  VisualIndicatorType,
} from '../src/types/chamber';
import { AiOrchestrator } from './aiOrchestrator';
import type { EcosystemDatabase } from './db';
import {
  RaspberryPiHardwareAdapter,
  SimulatedHardwareAdapter,
  type HardwareAdapter,
  type HardwareCommandAck,
  type HardwareTelemetryInput,
} from './hardwareBridge';
import { validateControlPatch, validateNutrientDispense, type SafetyValidationContext } from './safetyEngine';

export type ExtendedScenarioId = DemoScenarioId | 'humidity_low' | 'co2_spike' | 'temp_high';

function formatTs(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function formatClock(): string {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`;
}

function defaultInventory(): NutrientInventoryItem[] {
  const today = new Date().toISOString().slice(0, 10);
  return [
    {
      id: 'nut-malt',
      name: 'Sterile Malt Extract Broth (MEB 2%)',
      category: 'Carbon/Lignin',
      quantity: 12.5,
      unit: 'L',
      minThreshold: 3.0,
      lotNumber: 'MEB-2026-11A',
      lastUpdated: today,
      notes: 'Prepared for Stage 4–5 feeding pan hydration & carbon supplementation.',
    },
    {
      id: 'nut-peptone',
      name: 'Soy Peptone Nitrogen Supplement',
      category: 'Nitrogen Supplement',
      quantity: 3.8,
      unit: 'kg',
      minThreshold: 1.0,
      lotNumber: 'SOY-2026-09B',
      lastUpdated: today,
      notes: 'Controlled low-C:N ratio supplement for Ganoderma hyphal density.',
    },
    {
      id: 'nut-gypsum',
      name: 'Calcium Sulfate (Gypsum Buffer)',
      category: 'Mineral Buffer',
      quantity: 4.5,
      unit: 'kg',
      minThreshold: 1.0,
      lotNumber: 'GYP-2026-08C',
      lastUpdated: today,
      notes: 'pH stabilization (5.8–6.4) & granular moisture retention.',
    },
    {
      id: 'nut-ro-water',
      name: 'UV-Sterilized RO Process Water',
      category: 'Hydration/Sanitizer',
      quantity: 85.0,
      unit: 'L',
      minThreshold: 20.0,
      lotNumber: 'ROW-2026-12D',
      lastUpdated: today,
      notes: 'Primary feed for 1.7 MHz ultrasonic humidifier & sprinkler manifold.',
    },
    {
      id: 'nut-ipa',
      name: '70% Isopropyl Alcohol (Surface/Spray)',
      category: 'Hydration/Sanitizer',
      quantity: 6.0,
      unit: 'L',
      minThreshold: 2.0,
      lotNumber: 'IPA-2026-10E',
      lastUpdated: today,
      notes: 'For sanitized airlock wipe-down & empty-tray 1-shot spray.',
    },
  ];
}

function defaultSchedules(): FeedingScheduleItem[] {
  return [
    {
      id: 'sched-1',
      batchId: 'UHB-2026-01',
      stageNumber: 5,
      nutrientName: 'Sterile Malt Extract Broth (MEB 2%)',
      recommendedQty: 0.45,
      unit: 'L',
      intervalHours: 24,
      status: 'Due',
      rationale: 'Stage 5 cohesive leather mat thickening benefits from buffered sterile moisture & low-concentration carbon feed.',
    },
    {
      id: 'sched-2',
      batchId: 'UHB-2026-02',
      stageNumber: 6,
      nutrientName: 'UV-Sterilized RO Process Water',
      recommendedQty: 0.3,
      unit: 'L',
      intervalHours: 12,
      status: 'Scheduled',
      rationale: 'Pre-harvest surface turgor maintenance without excess standing water.',
    },
    {
      id: 'sched-3',
      batchId: 'UHB-2026-03',
      stageNumber: 4,
      nutrientName: 'Calcium Sulfate (Gypsum Buffer)',
      recommendedQty: 50,
      unit: 'g',
      intervalHours: 48,
      status: 'On Hold',
      rationale: 'On hold pending manual inspection of CAM-01 Shelf 3 visual cue.',
    },
  ];
}

export class EcosystemManager {
  private state!: SimulationState;
  private emergencyStop = false;
  private emergencyStopReason: string | null = null;
  private emergencyStopAt: string | null = null;
  private autoAiOrchestration = true;
  private activeAiProvider!: AiProviderId;
  private lastAiCycleMs = 0;
  private aiRunning = false;
  private tickTimer: NodeJS.Timeout | null = null;
  private listeners = new Set<(snapshot: EcosystemSnapshot) => void>();
  private cachedAiDecisions: AiDecisionLogEntry[] = [];
  private pendingAiDecisions = new Map<string, AiDecisionLogEntry>();
  private cachedCommands: CommandHistoryEntry[] = [];
  private cachedInventory: NutrientInventoryItem[] = [];
  private cachedFeedingHistory: FeedingHistoryEntry[] = [];
  private cachedSchedules: FeedingScheduleItem[] = [];
  private cachedAuditLogs: AuditLogEntry[] = [];

  readonly simAdapter = new SimulatedHardwareAdapter();
  readonly piAdapter = new RaspberryPiHardwareAdapter();
  readonly ai = new AiOrchestrator();

  constructor(
    private readonly db: EcosystemDatabase,
    private readonly options: { isolatedSimulation?: boolean; serverless?: boolean } = {}
  ) {
    this.hydrateFromDb();

    this.piAdapter.configureCallbacks(
      (packet) => this.applyRealDevicePacket(packet),
      (ack) => this.handleHardwareAck(ack)
    );
    if (!options.isolatedSimulation && !options.serverless) this.piAdapter.startMqttIfConfigured();
  }

  reloadFromDb(): void {
    this.hydrateFromDb();
  }

  private hydrateFromDb(): void {
    const persisted = this.db.getKv<SimulationState>('simulation_state');
    const initial = createInitialSimulationState();
    if (persisted) {
      this.state = {
        ...initial,
        ...persisted,
        environment: { ...initial.environment, ...persisted.environment },
        controls: { ...initial.controls, ...persisted.controls },
        hygiene: { ...initial.hygiene, ...persisted.hygiene },
        viewport: { ...initial.viewport, ...persisted.viewport, selectedObject3D: null },
        deviceConfig: { ...initial.deviceConfig, ...persisted.deviceConfig },
      };
    } else {
      this.state = initial;
    }
    this.state = normalizeTrayAssignments(this.state);

    const flags = this.db.getKv<{
      emergencyStop: boolean;
      emergencyStopReason: string | null;
      emergencyStopAt: string | null;
      autoAiOrchestration: boolean;
      activeAiProvider: AiProviderId;
    }>('ecosystem_flags');

    const envDefault = (process.env.AI_DEFAULT_PROVIDER as AiProviderId) || 'groq';
    this.activeAiProvider = flags?.activeAiProvider ?? envDefault;
    this.emergencyStop = flags?.emergencyStop ?? false;
    this.emergencyStopReason = flags?.emergencyStopReason ?? null;
    this.emergencyStopAt = flags?.emergencyStopAt ?? null;
    this.autoAiOrchestration = flags?.autoAiOrchestration ?? true;

    this.db.seedInventoryIfEmpty(defaultInventory());
    this.db.seedSchedulesIfEmpty(defaultSchedules());
    this.refreshCaches();
  }

  start(): void {
    if (this.tickTimer) return;
    this.tickTimer = setInterval(() => {
      this.stepSimulation();
    }, 1000);
    if (this.autoAiOrchestration && this.cachedAiDecisions.length === 0) {
      setTimeout(() => {
        if (this.tickTimer && !this.aiRunning && this.cachedAiDecisions.length === 0) {
          void this.runAiDecisionCycle('System Startup Environmental Verification', true);
        }
      }, 1500);
    }
  }

  stop(): void {
    if (this.tickTimer) {
      clearInterval(this.tickTimer);
      this.tickTimer = null;
    }
    this.piAdapter.stop();
  }

  subscribe(fn: (snapshot: EcosystemSnapshot) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private saveCommand(entry: CommandHistoryEntry): void {
    this.db.upsertCommand(entry);
    this.cachedCommands = [entry, ...this.cachedCommands.filter((c) => c.id !== entry.id)].slice(0, 80);
  }

  private saveAiDecision(entry: AiDecisionLogEntry): void {
    this.db.insertAiDecision(entry);
    this.cachedAiDecisions = [entry, ...this.cachedAiDecisions.filter((d) => d.id !== entry.id)].slice(0, 60);
  }

  private saveFeedingHistory(entry: FeedingHistoryEntry): void {
    this.db.insertFeedingHistory(entry);
    this.cachedFeedingHistory = [entry, ...this.cachedFeedingHistory].slice(0, 50);
  }

  saveNutrientItem(item: NutrientInventoryItem): NutrientInventoryItem[] {
    this.db.upsertNutrientItem(item);
    this.cachedInventory = this.db.listNutrientInventory();
    this.broadcast();
    return this.cachedInventory;
  }

  refreshCaches(): void {
    this.cachedAiDecisions = this.db.listAiDecisions(60);
    this.cachedCommands = this.db.listCommands(80);
    this.cachedInventory = this.db.listNutrientInventory();
    this.cachedFeedingHistory = this.db.listFeedingHistory(50);
    this.cachedSchedules = this.db.listFeedingSchedules();
    this.cachedAuditLogs = this.db.listAuditLogs(80);
  }

  private broadcast(): void {
    if (this.listeners.size === 0) return;
    const snap = this.getSnapshot();
    for (const fn of this.listeners) {
      try {
        fn(snap);
      } catch {
        // Ignore disconnected listeners
      }
    }
  }

  private persist(): void {
    this.db.setKv('simulation_state', this.state);
    this.db.setKv('ecosystem_flags', {
      emergencyStop: this.emergencyStop,
      emergencyStopReason: this.emergencyStopReason,
      emergencyStopAt: this.emergencyStopAt,
      autoAiOrchestration: this.autoAiOrchestration,
      activeAiProvider: this.activeAiProvider,
    });
  }

  private activeAdapter(): HardwareAdapter {
    return this.state.operatingMode === 'real_device' ? this.piAdapter : this.simAdapter;
  }

  private getActiveContext() {
    const activeBatch = activeTrayBatch(this.state);
    const profile = this.state.speciesProfiles[activeBatch.speciesId];
    const stageTarget = getStageTarget(profile, activeBatch.stage);
    return { activeBatch, profile, stageTarget };
  }

  private getSafetyContext(): SafetyValidationContext {
    const { stageTarget } = this.getActiveContext();
    const hardwareStatus = this.activeAdapter().getStatusSummary(
      this.state.environment,
      this.state.controls,
      this.state.hygiene,
      this.emergencyStop
    );
    return {
      operatingMode: this.state.operatingMode,
      emergencyStop: this.emergencyStop,
      environment: this.state.environment,
      controls: this.state.controls,
      hygiene: this.state.hygiene,
      stageTarget,
      hardwareStatus,
    };
  }

  getSnapshot(): EcosystemSnapshot {
    const { stageTarget } = this.getActiveContext();
    const shelfReadings = computeShelfLevelReadings(
      this.state.environment,
      this.state.controls,
      this.state.hygiene,
      this.state.viewport.chamberModel
    );
    const riskEval = evaluateContaminationAndEnvRisk(
      this.state.environment,
      this.state.hygiene,
      this.state.batches.filter((batch) => isAssigned(batch, this.state.viewport.chamberModel)),
      stageTarget
    );
    const anomaly = detectAnomaly(this.state.environment, stageTarget);
    const hardwareStatus = this.activeAdapter().getStatusSummary(
      this.state.environment,
      this.state.controls,
      this.state.hygiene,
      this.emergencyStop
    );

    const dataSourceTag: EcosystemSnapshot['dataSourceTag'] =
      this.state.operatingMode === 'simulation'
        ? 'SIMULATED'
        : hardwareStatus.connectionStatus === 'ONLINE'
          ? 'LIVE_DEVICE'
          : 'OFFLINE_LAST_KNOWN';

    return {
      serverTimestamp: new Date().toISOString(),
      dataSourceTag,
      emergencyStop: this.emergencyStop,
      emergencyStopReason: this.emergencyStopReason,
      emergencyStopAt: this.emergencyStopAt,
      autoAiOrchestration: this.autoAiOrchestration,
      activeAiProvider: this.activeAiProvider,
      aiProviders: this.ai.getProviderStatuses(),
      simulationState: this.state,
      shelfReadings,
      overallHygieneStatus: riskEval.overallHygieneStatus,
      riskFactors: riskEval.riskFactors,
      anomalyScore: anomaly.score,
      anomalyCutoff: ANOMALY_CUTOFF,
      anomalyFlagged: anomaly.flagged,
      anomalyDrivers: anomaly.drivers,
      hardwareStatus,
      aiDecisionLogs: [...this.pendingAiDecisions.values()].reverse().concat(this.cachedAiDecisions).slice(0, 60),
      commandHistory: this.cachedCommands,
      nutrientInventory: this.cachedInventory,
      feedingHistory: this.cachedFeedingHistory,
      feedingSchedules: this.cachedSchedules,
      auditLogs: this.cachedAuditLogs,
    };
  }

  private recordAudit(
    actor: string,
    role: string,
    action: string,
    target: string,
    detail: string,
    outcome: AuditLogEntry['outcome'] = 'SUCCESS'
  ): void {
    const entry: AuditLogEntry = {
      id: `aud-${Date.now()}-${crypto.randomUUID().slice(0, 6)}`,
      timestamp: new Date().toISOString(),
      actor,
      role,
      action,
      target,
      detail,
      outcome,
    };
    this.db.insertAuditLog(entry);
    this.cachedAuditLogs = [entry, ...this.cachedAuditLogs].slice(0, 80);
  }

  stepSimulation(): void {
    if (this.state.operatingMode === 'real_device') {
      // Check offline staleness & broadcast heartbeat status
      this.broadcast();
      return;
    }

    const { activeBatch, stageTarget } = this.getActiveContext();
    const totalActiveBlocks = activeTrayBlockCount(this.state);

    const nextDoorOpenSec = this.state.hygiene.doorOpen
      ? this.state.hygiene.doorOpenSinceSec + 1
      : 0;
    const nextHygiene = { ...this.state.hygiene, doorOpenSinceSec: nextDoorOpenSec };

    const effectiveControls: EquipmentControls = this.emergencyStop
      ? {
          ...this.state.controls,
          autoControlEnabled: false,
          coolingOn: false,
          heatingOn: false,
          humidifierOn: false,
          ultrasonicHumidifierOn: false,
          mistingOn: false,
          sprinklerOn: false,
          feedingPumpOn: false,
          exhaustFanOn: false,
          hepaBlowerOn: false,
          circulationFansOn: false,
          uvAirSterilizerOn: false,
          uvCavitySanitizeOn: false,
        }
      : this.state.controls;

    const stepped = stepManagedChamber(
      { ...this.state, controls: effectiveControls },
      stageTarget,
      nextHygiene,
      totalActiveBlocks,
      this.options.isolatedSimulation ? 12 : undefined
    );

    let nextBatches = this.state.batches;
    let nextPlaying = this.state.isPlayingGrowth;
    let stageTransition: { shortName: string; tempTarget: number; humidityTarget: number; co2Target: number } | null = null;
    if (this.state.isPlayingGrowth && !stepped.hold && !this.emergencyStop) {
      nextBatches = this.state.batches.map((b) => {
        if (b.id !== activeBatch.id || b.harvested || b.isolated || !isAssigned(b, this.state.viewport.chamberModel)) return b;
        const nextProg = Math.min(100, round1(b.growthProgress + 1.15 * this.state.growthSpeed));
        const nextStageObj = getStageFromProgress(
          nextProg,
          this.state.speciesProfiles[b.speciesId].stages
        );
        if (nextStageObj.stage !== b.stage) {
          stageTransition = {
            shortName: nextStageObj.shortName,
            tempTarget: nextStageObj.tempTarget,
            humidityTarget: nextStageObj.humidityTarget,
            co2Target: nextStageObj.co2Target,
          };
        }
        if (nextProg >= 100) nextPlaying = false;
        return { ...b, growthProgress: nextProg, stage: nextStageObj.stage };
      });
    }

    const riskEval = evaluateContaminationAndEnvRisk(
      stepped.environment,
      nextHygiene,
      nextBatches.filter((batch) => isAssigned(batch, this.state.viewport.chamberModel)),
      stageTarget
    );

    const now = new Date().toISOString();
    const ts = formatTs();
    const model = detectAnomaly(stepped.environment, stageTarget);
    const anomalyRun = model.flagged
      ? Math.min(3, Math.max(0, this.state.agent.anomalyRun) + 1)
      : Math.max(-3, Math.min(0, this.state.agent.anomalyRun) - 1);
    const modelAlarmOpen = this.state.alerts.some(
      (a) => a.ruleKey === 'model-deviation' && !a.resolved
    );
    const triggeredRules = riskEval.triggeredRules;
    if (anomalyRun >= 3 || (modelAlarmOpen && anomalyRun > -3)) {
      triggeredRules.push({
        ruleKey: 'model-deviation',
        level: 'WARNING',
        category: 'Environment',
        title: 'Persistent environmental model deviation',
        description: `${ANOMALY_MODEL_VERSION} scored ${model.score.toFixed(2)} against ${ANOMALY_CUTOFF.toFixed(2)} threshold. Leading signal: ${model.drivers[0].name}.`,
        affectedEquipment: 'Environmental model',
        recommendedAction: 'Compare the sensor trend, current stage and any active equipment alarms.',
      });
    }

    const workflowEvents: Array<Omit<AgentEvent, 'id' | 'timestamp'>> = [];
    if (stepped.decision.key !== this.state.agent.decisionKey) {
      workflowEvents.push({
        kind: 'control',
        title: stepped.decision.title,
        detail: stepped.decision.detail,
      });
    }

    const activeRules = new Set(triggeredRules.map((r) => r.ruleKey));
    let nextAlerts = this.state.alerts.map((alert) => {
      if (
        alert.resolved ||
        !alert.id.startsWith('rule-') ||
        !alert.ruleKey ||
        activeRules.has(alert.ruleKey)
      ) {
        return alert;
      }
      workflowEvents.push({
        kind: 'alert',
        title: 'Condition cleared',
        detail: alert.title,
      });
      return {
        ...alert,
        resolved: true,
        resolvedAt: ts,
        resolutionNote: 'Condition cleared in the digital twin.',
      };
    });

    for (const rule of triggeredRules) {
      const alreadyActive = nextAlerts.some((a) => a.ruleKey === rule.ruleKey && !a.resolved);
      if (!alreadyActive) {
        const created: SystemAlert = {
          id: `rule-${rule.ruleKey}-${now}`,
          level: rule.level,
          category: rule.category,
          timestamp: ts,
          title: rule.title,
          description: rule.description,
          affectedEquipment: rule.affectedEquipment,
          affectedBatchId: rule.affectedBatchId,
          highlightTarget3D: rule.highlightTarget3D,
          recommendedAction: rule.recommendedAction,
          acknowledged: false,
          resolved: false,
          ruleKey: rule.ruleKey,
        };
        nextAlerts = [created, ...nextAlerts].slice(0, 60);
        workflowEvents.push({
          kind: 'alert',
          title: rule.title,
          detail: rule.recommendedAction,
        });
      }
    }

    let nextHistory = this.state.telemetryHistory;
    let nextLogger = this.state.dataLogger;
    if ((this.state.simTimeSec + 1) % 3 === 0) {
      const clk = formatClock();
      const fullTs = `${ts} ${clk.slice(6, 8)}s`;
      nextHistory = [
        ...this.state.telemetryHistory.slice(-47),
        {
          time: clk,
          timestamp: now,
          temperature: stepped.environment.temperature,
          humidity: stepped.environment.humidity,
          co2: stepped.environment.co2,
          pressureDiffPa: stepped.environment.pressureDiffPa,
          waterLiters: stepped.environment.waterConsumedLiters,
        },
      ];
      nextLogger = [
        {
          id: `log-${Date.now()}`,
          timestamp: fullTs,
          tempC: stepped.environment.temperature,
          rhPct: stepped.environment.humidity,
          co2Ppm: stepped.environment.co2,
          chamberDpPa: stepped.environment.pressureDiffPa,
          hepaDpPa: stepped.environment.hepaFilterDpPa,
          airflowM3h: stepped.environment.airflowM3h,
          doorOpen: nextHygiene.doorOpen,
          waterPct: stepped.environment.waterTankLevelPct,
          lightingOn: stepped.controls.lightingOn,
          esp32State: stepped.environment.esp32VentState,
        },
        ...this.state.dataLogger,
      ].slice(0, 180);

      this.db.insertTelemetrySample({
        timestamp: now,
        source: 'SIMULATED',
        deviceId: 'SIM-PI-CHAMBER-01',
        temperatureC: stepped.environment.temperature,
        humidityPct: stepped.environment.humidity,
        co2Ppm: stepped.environment.co2,
        pressureDiffPa: stepped.environment.pressureDiffPa,
        hepaDpPa: stepped.environment.hepaFilterDpPa,
        airflowM3h: stepped.environment.airflowM3h,
        substrateMoisture: stepped.environment.substrateMoisture,
        substratePh: stepped.environment.substratePh,
        waterLevelPct: stepped.environment.waterTankLevelPct,
        doorOpen: nextHygiene.doorOpen,
      });
    }

    if ((this.state.simTimeSec + 1) % 60 === 0 && nextLogger.length > 0) {
      const samples = nextLogger.slice(0, 20);
      const mean = (k: 'tempC' | 'rhPct' | 'co2Ppm') =>
        samples.reduce((s, r) => s + r[k], 0) / samples.length;
      workflowEvents.push({
        kind: 'report',
        title: 'Minute summary recorded',
        detail: `${samples.length} readings · ${mean('tempC').toFixed(1)} °C avg · ${mean('rhPct').toFixed(1)}% RH avg · ${mean('co2Ppm').toFixed(0)} ppm CO₂ avg`,
      });
    }

    const transitionInfo = stageTransition as {
      shortName: string;
      tempTarget: number;
      humidityTarget: number;
      co2Target: number;
    } | null;

    if (transitionInfo) {
      workflowEvents.push({
        kind: 'control',
        title: `AI Stage Transition -> ${transitionInfo.shortName}`,
        detail: `Setpoints updated to ${transitionInfo.tempTarget}°C · ${transitionInfo.humidityTarget}% RH · ${transitionInfo.co2Target} ppm CO₂`,
      });
    }

    const updatedControls = this.emergencyStop
      ? effectiveControls
      : transitionInfo
        ? {
            ...stepped.controls,
            tempSetpoint: transitionInfo.tempTarget,
            humidityTarget: transitionInfo.humidityTarget,
            co2TargetPpm: transitionInfo.co2Target,
          }
        : stepped.controls;

    this.state = {
      ...this.state,
      agent: {
        ...withAgentEvents(this.state, workflowEvents, now),
        decisionKey: stepped.decision.key,
        anomalyRun,
      },
      simTimeSec: this.state.simTimeSec + 1,
      isPlayingGrowth: nextPlaying,
      environment: stepped.environment,
      controls: updatedControls,
      hygiene: nextHygiene,
      batches: nextBatches,
      alerts: nextAlerts,
      telemetryHistory: nextHistory,
      dataLogger: nextLogger,
    };

    if ((this.state.simTimeSec + 1) % 5 === 0) {
      this.persist();
    }

    if (transitionInfo && this.autoAiOrchestration && !this.aiRunning) {
      void this.runAiDecisionCycle(`Stage Transition -> ${transitionInfo.shortName}`, true);
    } else if (
      this.autoAiOrchestration &&
      !this.aiRunning &&
      Date.now() - this.lastAiCycleMs >= 60_000 &&
      (model.flagged || nextAlerts.some((a) => !a.resolved && a.level !== 'INFO'))
    ) {
      // Periodic background AI evaluation every 60s when a deviation/anomaly exists
      void this.runAiDecisionCycle('periodic_monitor', false);
    }

    this.broadcast();
  }

  async applyControlCommand(params: {
    commandId?: string;
    actor: string;
    role: CommandHistoryEntry['role'];
    patch: Partial<EquipmentControls> & { sprayOnceMode?: EnvironmentState['sprayAgentMode'] };
    reason: string;
  }): Promise<{ ok: boolean; command: CommandHistoryEntry }> {
    const now = new Date().toISOString();
    const cmdId = params.commandId ?? `cmd-${Date.now()}-${crypto.randomUUID().slice(0, 5)}`;
    const ctx = this.getSafetyContext();
    const validation = validateControlPatch(params.patch, ctx);

    if (!validation.approved) {
      const rejected: CommandHistoryEntry = {
        id: cmdId,
        timestamp: now,
        actor: params.actor,
        role: params.role,
        sourceMode: this.state.operatingMode,
        actuator: Object.keys(params.patch).join(', ') || 'none',
        requestedPatch: params.patch,
        reason: params.reason,
        safetyApproved: false,
        safetyNote: validation.reason,
        status: 'REJECTED',
        ackTimestamp: now,
        ackDetail: validation.reason,
      };
      this.saveCommand(rejected);
      this.recordAudit(params.actor, params.role, 'CONTROL_COMMAND', rejected.actuator, validation.reason, 'BLOCKED');
      this.broadcast();
      return { ok: false, command: rejected };
    }

    const pending: CommandHistoryEntry = {
      id: cmdId,
      timestamp: now,
      actor: params.actor,
      role: params.role,
      sourceMode: this.state.operatingMode,
      actuator: Object.keys(params.patch).join(', '),
      requestedPatch: {
        ...validation.sanitizedPatch,
        ...(validation.triggerSprayOnce ? { sprayOnceMode: validation.triggerSprayOnce } : {}),
      },
      reason: params.reason,
      safetyApproved: true,
      safetyNote: validation.reason,
      status: 'SENT',
      ackTimestamp: null,
      ackDetail: 'Dispatched to hardware adapter...',
    };
    this.saveCommand(pending);
    if (params.commandId) this.broadcast();

    const adapterRes = await this.activeAdapter().sendCommand(cmdId, {
      ...validation.sanitizedPatch,
      ...(validation.triggerSprayOnce ? { sprayOnceMode: validation.triggerSprayOnce } : {}),
    });

    const completed: CommandHistoryEntry = {
      ...pending,
      status: adapterRes.status,
      ackTimestamp: adapterRes.ackTimestamp,
      ackDetail: adapterRes.detail,
    };
    this.saveCommand(completed);

    if (adapterRes.status === 'ACKED' || (this.state.operatingMode === 'simulation' && adapterRes.status === 'SENT')) {
      const nextControls = { ...this.state.controls, ...validation.sanitizedPatch };
      let nextEnv = this.state.environment;
      if (validation.triggerSprayOnce) {
        nextEnv = {
          ...nextEnv,
          sprayOnceActive: true,
          sprayOnceRemainingSec: 4.0,
          sprayAgentMode: validation.triggerSprayOnce,
        };
      }
      const nextAgent =
        validation.sanitizedPatch.autoControlEnabled === undefined
          ? this.state.agent
          : { ...this.state.agent, enabled: validation.sanitizedPatch.autoControlEnabled };

      this.state = {
        ...this.state,
        controls: nextControls,
        environment: nextEnv,
        agent: withAgentEvents(
          { ...this.state, agent: nextAgent },
          [
            {
              kind: 'control',
              title: `Command ACK: ${completed.actuator}`,
              detail: `${params.actor} · ${params.reason}`,
            },
          ],
          now
        ),
      };
      this.persist();
    }

    this.recordAudit(
      params.actor,
      params.role,
      'CONTROL_COMMAND',
      completed.actuator,
      `${params.reason} → ${completed.status}`,
      adapterRes.status === 'REJECTED' || adapterRes.status === 'TIMEOUT' ? 'ERROR' : 'SUCCESS'
    );
    this.broadcast();
    return { ok: completed.status === 'ACKED' || completed.status === 'SENT', command: completed };
  }

  async triggerEmergencyStop(actor: string, role: string, active: boolean, reason: string): Promise<void> {
    const now = new Date().toISOString();
    this.emergencyStop = active;
    this.emergencyStopReason = active ? reason : null;
    this.emergencyStopAt = active ? now : null;

    if (active) {
      const safeShutdownControls: EquipmentControls = {
        ...this.state.controls,
        autoControlEnabled: false,
        coolingOn: false,
        heatingOn: false,
        humidifierOn: false,
        ultrasonicHumidifierOn: false,
        mistingOn: false,
        sprinklerOn: false,
        feedingPumpOn: false,
        exhaustFanOn: false,
        hepaBlowerOn: false,
        circulationFansOn: false,
        uvAirSterilizerOn: false,
        uvCavitySanitizeOn: false,
      };
      const cmdId = `estop-${Date.now()}`;
      const hwRes = await this.activeAdapter().sendCommand(cmdId, safeShutdownControls);
      this.saveCommand({
        id: cmdId,
        timestamp: now,
        actor,
        role: 'safety_engine',
        sourceMode: this.state.operatingMode,
        actuator: 'EMERGENCY_STOP_ALL_OUTPUTS',
        requestedPatch: { ...safeShutdownControls },
        reason,
        safetyApproved: true,
        safetyNote: 'Immediate deterministic emergency shutdown executed.',
        status: hwRes.status,
        ackTimestamp: hwRes.ackTimestamp,
        ackDetail: hwRes.detail,
      });
      this.state = {
        ...this.state,
        controls: safeShutdownControls,
        environment: { ...this.state.environment, sprayOnceActive: false, sprayOnceRemainingSec: 0 },
        alerts: [
          {
            id: `alt-estop-${Date.now()}`,
            level: 'CRITICAL',
            category: 'Maintenance',
            timestamp: formatTs(),
            title: 'Emergency Stop Engaged',
            description: `All chamber actuators de-energized by ${actor}. Reason: ${reason}`,
            affectedEquipment: 'Master Safety Relay / E-Stop Loop',
            recommendedAction: 'Inspect chamber hardware and clear E-Stop as Administrator.',
            acknowledged: false,
            resolved: false,
          },
          ...this.state.alerts,
        ],
        agent: withAgentEvents(
          this.state,
          [{ kind: 'alert', title: 'EMERGENCY STOP ENGAGED', detail: reason }],
          now
        ),
      };
    } else {
      this.state = {
        ...this.state,
        agent: withAgentEvents(
          this.state,
          [{ kind: 'operator', title: 'Emergency Stop Cleared', detail: `Cleared by ${actor}: ${reason}` }],
          now
        ),
      };
    }

    this.recordAudit(actor, role, active ? 'EMERGENCY_STOP' : 'EMERGENCY_RESET', 'chamber-01', reason, 'SUCCESS');
    this.persist();
    this.broadcast();
  }

  async runAiDecisionCycle(triggerReason: string, executeIfSafe = true): Promise<AiDecisionLogEntry> {
    this.aiRunning = true;
    this.lastAiCycleMs = Date.now();
    const inputState = this.state;
    const inputTimestamp = new Date().toISOString();
    const id = `ai-${Date.now()}-${crypto.randomUUID().slice(0, 5)}`;
    try {
      const { activeBatch, stageTarget } = this.getActiveContext();
      const hardwareStatus = this.activeAdapter().getStatusSummary(
        inputState.environment,
        inputState.controls,
        inputState.hygiene,
        this.emergencyStop
      );

      const analysis = await this.ai.analyzeEnvironment(
        this.activeAiProvider,
        inputState,
        activeBatch,
        stageTarget,
        hardwareStatus
      );

      const { environment: input } = inputState;
      const logEntry: AiDecisionLogEntry = {
        id,
        timestamp: new Date().toISOString(),
        inputTimestamp,
        source: inputState.operatingMode === 'simulation' ? 'SIMULATED' : 'LIVE_DEVICE',
        provider: analysis.providerUsed,
        model: analysis.modelUsed,
        batchId: activeBatch.id,
        stageNumber: stageTarget.stage,
        stageName: stageTarget.name,
        inputReadings: {
          temperature: input.temperature,
          humidity: input.humidity,
          co2: input.co2,
          pressureDiffPa: input.pressureDiffPa,
          hepaFilterDpPa: input.hepaFilterDpPa,
          substrateMoisture: input.substrateMoisture,
          substratePh: input.substratePh,
          waterTankLevelPct: input.waterTankLevelPct,
          feedingPanLevelPct: input.feedingPanLevelPct,
          doorOpen: inputState.hygiene.doorOpen,
        },
        targetRanges: {
          tempTarget: stageTarget.tempTarget,
          tempMin: stageTarget.tempMin,
          tempMax: stageTarget.tempMax,
          humidityTarget: stageTarget.humidityTarget,
          humidityMin: stageTarget.humidityMin,
          humidityMax: stageTarget.humidityMax,
          co2Target: stageTarget.co2Target,
          co2Max: stageTarget.co2Max,
          pressureDiffMinPa: stageTarget.pressureDiffMinPa,
        },
        riskLevel: analysis.riskLevel,
        recommendation: analysis.recommendation,
        explanation: `${analysis.explanation} (Trigger: ${triggerReason})`,
        confidence: analysis.confidence,
        evidence: analysis.evidence,
        actionRequested: analysis.proposedAction,
        safetyStatus: 'ADVISORY_ONLY',
        safetyReason: analysis.proposedAction ? 'This analysis did not authorize dispatch.' : 'Monitoring continues.',
        hardwareAck: 'NOT_APPLICABLE',
        hardwareAckMessage: 'Advisory analysis only.',
        observedResult: `Readings at ${input.temperature.toFixed(1)}°C, ${input.humidity.toFixed(1)}% RH, ${input.co2} ppm CO₂.`,
      };

      if (analysis.proposedAction && inputState.operatingMode !== this.state.operatingMode) {
        logEntry.safetyReason = 'The chamber source changed during analysis. Run a new analysis to dispatch a command.';
      } else if (analysis.proposedAction && executeIfSafe && this.emergencyStop) {
        logEntry.safetyStatus = 'BLOCKED';
        logEntry.safetyReason = 'Emergency stop is active.';
        logEntry.hardwareAckMessage = 'Dispatch blocked by emergency stop.';
      } else if (analysis.proposedAction && !this.state.controls.autoControlEnabled) {
        logEntry.safetyReason = 'Manual mode. The recommendation is available for operator review.';
      } else if (analysis.proposedAction && executeIfSafe) {
        logEntry.commandId = `cmd-${Date.now()}-${crypto.randomUUID().slice(0, 5)}`;
        this.pendingAiDecisions.set(id, {
          ...logEntry,
          safetyStatus: 'PENDING',
          safetyReason: 'Validating the requested action.',
          hardwareAck: 'PENDING',
          hardwareAckMessage: 'Waiting for acknowledgement.',
        });
        const { command } = await this.applyControlCommand({
          commandId: logEntry.commandId,
          actor: `AI (${analysis.providerUsed})`,
          role: 'ai_engine',
          patch: { [analysis.proposedAction.actuator]: analysis.proposedAction.targetValue },
          reason: analysis.proposedAction.reason,
        });
        logEntry.safetyStatus = command.safetyApproved ? 'APPROVED' : 'BLOCKED';
        logEntry.safetyReason = command.safetyNote;
        logEntry.hardwareAckMessage = command.ackDetail;
        if (command.status === 'ACKED') {
          logEntry.hardwareAck = command.sourceMode === 'simulation' ? 'SIMULATED_ACK' : 'HARDWARE_ACKED';
          logEntry.observedResult = `Command acknowledged. Reviewing chamber feedback.`;
        } else {
          logEntry.hardwareAck = command.status === 'TIMEOUT' || command.status === 'REJECTED' ? command.status : 'PENDING';
          logEntry.observedResult = command.ackDetail;
        }
      }

      this.saveAiDecision(logEntry);
      return logEntry;
    } finally {
      this.pendingAiDecisions.delete(id);
      this.aiRunning = false;
      this.broadcast();
    }
  }

  async chatWithAi(question: string) {
    const { activeBatch, stageTarget } = this.getActiveContext();
    const hardwareStatus = this.activeAdapter().getStatusSummary(
      this.state.environment,
      this.state.controls,
      this.state.hygiene,
      this.emergencyStop
    );
    return this.ai.answerChamberQuestion({
      question,
      preferredProvider: this.activeAiProvider,
      state: this.state,
      batch: activeBatch,
      stage: stageTarget,
      hardwareStatus,
      recentDecisions: this.cachedAiDecisions.slice(0, 10),
      recentCommands: this.cachedCommands.slice(0, 10),
      inventory: this.cachedInventory,
      feedingHistory: this.cachedFeedingHistory.slice(0, 10),
    });
  }

  setOperatingMode(mode: OperatingMode, actor: string, role: string): void {
    this.state = {
      ...this.state,
      operatingMode: mode,
      telemetryHistory: mode === this.state.operatingMode ? this.state.telemetryHistory : [],
      agent: withAgentEvents(
        this.state,
        [
          {
            kind: 'operator',
            title: `Mode switched to ${mode === 'simulation' ? 'DIGITAL TWIN STREAM' : 'REAL HARDWARE'}`,
            detail: `Changed by ${actor}`,
          },
        ],
        new Date().toISOString()
      ),
    };
    this.recordAudit(actor, role, 'SET_MODE', 'operatingMode', mode, 'SUCCESS');
    this.persist();
    this.broadcast();
  }

  setChamberModel(model: ChamberModelId, actor: string, role: string): void {
    this.state = normalizeTrayAssignments({
      ...this.state,
      viewport: { ...this.state.viewport, chamberModel: model, selectedObject3D: null },
    });
    this.recordAudit(actor, role, 'SET_CHAMBER_MODEL', 'viewport', model, 'SUCCESS');
    this.persist();
    this.broadcast();
  }

  setAmbientProfile(profile: AmbientProfileId, actor: string, role: string): void {
    this.state = { ...this.state, ambientProfile: profile };
    this.recordAudit(actor, role, 'SET_AMBIENT_PROFILE', 'ambientProfile', profile, 'SUCCESS');
    this.persist();
    this.broadcast();
  }

  setAiConfig(params: {
    provider?: AiProviderId;
    autoAiOrchestration?: boolean;
    actor: string;
    role: string;
  }): void {
    if (params.provider) this.activeAiProvider = params.provider;
    if (typeof params.autoAiOrchestration === 'boolean') {
      this.autoAiOrchestration = params.autoAiOrchestration;
    }
    this.recordAudit(
      params.actor,
      params.role,
      'AI_CONFIG_UPDATE',
      'ai_orchestrator',
      `provider=${this.activeAiProvider}, auto=${this.autoAiOrchestration}`,
      'SUCCESS'
    );
    this.persist();
    this.broadcast();
  }

  async applyScenario(scenario: ExtendedScenarioId, actor: string, role: string): Promise<void> {
    if (this.state.operatingMode !== 'simulation') {
      throw new Error('Condition profiles can only be applied while Digital Twin mode is active.');
    }
    const now = new Date().toISOString();
    const ts = formatTs();
    const titles: Record<ExtendedScenarioId, string> = {
      nominal: 'Restore nominal AI targets',
      door_breach: 'Door Access Alert (Pressure Loss)',
      hepa_degraded: 'HEPA ΔP Load Warning',
      water_low: 'Low Reservoir Level Alert',
      humidity_low: 'Condition Profile: Low Humidity Recovery (68% RH)',
      co2_spike: 'Condition Profile: Elevated CO₂ Recovery (1,950 ppm)',
      temp_high: 'Condition Profile: Thermal Spike Recovery (31.8 °C)',
    };

    const nextAgent = withAgentEvents(
      this.state,
      [{ kind: 'scenario', title: titles[scenario], detail: `Triggered by ${actor}` }],
      now
    );

    if (scenario === 'nominal') {
      const fresh = createInitialSimulationState();
      this.emergencyStop = false;
      this.emergencyStopReason = null;
      this.emergencyStopAt = null;
      this.state = {
        ...this.state,
        agent: nextAgent,
        ambientProfile: 'cleanroom_ac',
        environment: fresh.environment,
        controls: { ...fresh.controls, autoControlEnabled: true },
        hygiene: { ...this.state.hygiene, doorOpen: false, doorOpenSinceSec: 0 },
        viewport: { ...this.state.viewport, cutawayMode: false, explodedMode: false, showAirflow: true },
      };
    } else if (scenario === 'humidity_low') {
      this.state = {
        ...this.state,
        agent: nextAgent,
        environment: {
          ...this.state.environment,
          humidity: 68.0,
          waterTankLevelPct: Math.max(this.state.environment.waterTankLevelPct, 65),
        },
        controls: { ...this.state.controls, ultrasonicHumidifierOn: false, humidifierOn: false, mistingOn: false },
      };
    } else if (scenario === 'co2_spike') {
      this.state = {
        ...this.state,
        agent: nextAgent,
        environment: { ...this.state.environment, co2: 1950 },
        controls: { ...this.state.controls, exhaustFanOn: false, freshAirInletPct: 22 },
      };
    } else if (scenario === 'temp_high') {
      this.state = {
        ...this.state,
        agent: nextAgent,
        environment: { ...this.state.environment, temperature: 31.8 },
        controls: { ...this.state.controls, coolingOn: false, heatingOn: false },
      };
    } else if (scenario === 'door_breach') {
      const doorEvent = {
        id: `door-event-${Date.now()}`,
        timestamp: ts,
        action: 'Unauthorized Access' as const,
        operator: 'Chamber Access Sensor (Door Reed)',
        authorized: false,
        note: 'Double-gasket door opened without airlock badge; positive pressure collapsed.',
      };
      this.state = {
        ...this.state,
        agent: nextAgent,
        hygiene: {
          ...this.state.hygiene,
          doorOpen: true,
          doorOpenSinceSec: 34,
          lastDoorEventAt: ts,
          unauthorizedAccessCount: this.state.hygiene.unauthorizedAccessCount + 1,
          doorEvents: [doorEvent, ...this.state.hygiene.doorEvents].slice(0, 30),
        },
        environment: { ...this.state.environment, pressureDiffPa: 0.6 },
        viewport: { ...this.state.viewport, cameraPreset: 'door_airlock', showContaminationOverlay: true },
      };
    } else if (scenario === 'water_low') {
      this.state = {
        ...this.state,
        agent: nextAgent,
        environment: { ...this.state.environment, waterTankLevelPct: 1.0 },
      };
    } else if (scenario === 'hepa_degraded') {
      this.state = {
        ...this.state,
        agent: nextAgent,
        environment: {
          ...this.state.environment,
          hepaStatus: 'Degraded',
          hepaEfficiencyPct: 79.0,
          hepaFilterDpPa: 230,
          inletCondition: 'Dust Buildup',
          hepaHoursUsed: 2460,
          pressureDiffPa: 4.8,
        },
        viewport: { ...this.state.viewport, cameraPreset: 'hepa_unit', showContaminationOverlay: true },
      };
    }

    this.recordAudit(actor, role, 'RUN_SCENARIO', scenario, titles[scenario], 'SUCCESS');
    this.persist();
    this.broadcast();

    if (scenario !== 'nominal' && this.autoAiOrchestration) {
      await this.runAiDecisionCycle(`Scenario: ${titles[scenario]}`, true);
    }
  }

  toggleDoor(actor: string, role: string): void {
    const opening = !this.state.hygiene.doorOpen;
    const ts = formatTs();
    const newEvent = {
      id: `door-${Date.now()}`,
      timestamp: ts,
      action: opening ? ('Opened' as const) : ('Closed' as const),
      operator: actor,
      durationSec: opening ? undefined : Math.max(1, this.state.hygiene.doorOpenSinceSec),
      authorized: true,
      note: opening
        ? 'Authorized chamber entry via airlock access pad.'
        : `Door sealed after ${Math.max(1, this.state.hygiene.doorOpenSinceSec)}s.`,
    };
    this.state = {
      ...this.state,
      hygiene: {
        ...this.state.hygiene,
        doorOpen: opening,
        doorOpenSinceSec: opening ? 1 : 0,
        lastDoorEventAt: ts,
        doorEvents: [newEvent, ...this.state.hygiene.doorEvents].slice(0, 30),
      },
    };
    this.recordAudit(actor, role, opening ? 'DOOR_OPEN' : 'DOOR_CLOSE', 'airlock-door', newEvent.note, 'SUCCESS');
    this.persist();
    this.broadcast();
  }

  refillReservoir(target: 'water' | 'feeding_pan', actor: string, role: string): void {
    if (target === 'water') {
      this.state = {
        ...this.state,
        environment: { ...this.state.environment, waterTankLevelPct: 100 },
      };
    } else {
      this.state = {
        ...this.state,
        environment: { ...this.state.environment, feedingPanLevelPct: 100 },
      };
    }
    this.recordAudit(actor, role, 'REFILL_RESERVOIR', target, 'Refilled to 100%', 'SUCCESS');
    this.persist();
    this.broadcast();
  }

  // Production & batch operations
  setActiveBatch(batchId: string, actor: string, role: string): void {
    const found = this.state.batches.find((b) => b.id === batchId);
    if (!found) throw new Error(`Batch ${batchId} not found.`);
    if (!isAssigned(found, this.state.viewport.chamberModel)) throw new Error('This batch has no tray in the current chamber.');
    const target = getStageTarget(this.state.speciesProfiles[found.speciesId], found.stage);
    this.state = {
      ...this.state,
      activeBatchId: batchId,
      selectedSpeciesId: found.speciesId,
      controls: {
        ...this.state.controls,
        tempSetpoint: target.tempTarget,
        humidityTarget: target.humidityTarget,
        co2TargetPpm: target.co2Target,
      },
    };
    this.recordAudit(actor, role, 'SELECT_BATCH', batchId, found.name, 'SUCCESS');
    this.persist();
    this.broadcast();
  }

  setBatchProgress(batchId: string, progress: number, actor: string, role: string): void {
    const clamped = Math.max(0, Math.min(100, Math.round(progress)));
    const prevBatch = this.state.batches.find((b) => b.id === batchId);
    let stageObjChanged: ReturnType<typeof getStageFromProgress> | null = null;
    const nextBatches = this.state.batches.map((b) => {
      if (b.id !== batchId) return b;
      const stageObj = getStageFromProgress(clamped, this.state.speciesProfiles[b.speciesId].stages);
      if (b.id === this.state.activeBatchId && prevBatch && stageObj.stage !== prevBatch.stage) {
        stageObjChanged = stageObj;
      }
      return {
        ...b,
        growthProgress: clamped,
        stage: stageObj.stage,
        harvested: clamped >= 98 ? b.harvested : false,
      };
    });
    const nextControls =
      stageObjChanged && !this.emergencyStop
        ? {
            ...this.state.controls,
            tempSetpoint: (stageObjChanged as ReturnType<typeof getStageFromProgress>).tempTarget,
            humidityTarget: (stageObjChanged as ReturnType<typeof getStageFromProgress>).humidityTarget,
            co2TargetPpm: (stageObjChanged as ReturnType<typeof getStageFromProgress>).co2Target,
          }
        : this.state.controls;
    this.state = { ...this.state, batches: nextBatches, controls: nextControls };
    this.recordAudit(actor, role, 'SET_BATCH_PROGRESS', batchId, `Progress=${clamped}%`, 'SUCCESS');
    this.persist();
    this.broadcast();
    if (stageObjChanged && this.autoAiOrchestration && !this.aiRunning) {
      const targetStage = stageObjChanged as ReturnType<typeof getStageFromProgress>;
      void this.runAiDecisionCycle(`Production Stage -> ${targetStage.shortName}`, true);
    }
  }

  togglePlayGrowth(playing?: boolean, speed?: number): void {
    this.state = {
      ...this.state,
      isPlayingGrowth: typeof playing === 'boolean' ? playing : !this.state.isPlayingGrowth,
      growthSpeed: typeof speed === 'number' ? speed : this.state.growthSpeed,
    };
    this.persist();
    this.broadcast();
  }

  createBatch(
    params: {
      name: string;
      speciesId: SpeciesId;
      rackIndex: number;
      blockCount: number;
      substrateType: string;
      substrateQuantityKg: number;
      substrateMoisturePct: number;
      supplementType: string;
      supplementQuantityKg: number;
      pasteurizationStatus: CultivationBatch['pasteurizationStatus'];
    },
    actor: string,
    role: string
  ): CultivationBatch {
    if (!isTrayIndex(params.rackIndex, this.state.viewport.chamberModel)) throw new Error('Select a tray in the current chamber.');
    const id = `UHB-2026-${String(this.state.batches.length + 1).padStart(2, '0')}`;
    const profile = this.state.speciesProfiles[params.speciesId];
    const newBatch: CultivationBatch = {
      id,
      name: params.name,
      speciesId: params.speciesId,
      rackIndex: params.rackIndex,
      blockCount: params.blockCount,
      cultivationDate: new Date().toISOString().slice(0, 10),
      substrateType: params.substrateType,
      substrateQuantityKg: params.substrateQuantityKg,
      substrateMoisturePct: params.substrateMoisturePct,
      supplementType: params.supplementType,
      supplementQuantityKg: params.supplementQuantityKg,
      pasteurizationStatus: params.pasteurizationStatus,
      growthProgress: 5,
      stage: 1,
      estimatedYieldKg: round1(params.blockCount * profile.typicalYieldPerBlockKg),
      harvestedYieldKg: 0,
      harvested: false,
      contaminationStatus: 'Normal',
      isolated: false,
      detectedAbnormalities: [],
      inspectionNotes: 'Batch logged into shared ecosystem register.',
      correctiveActions: 'Monitor stage targets and HEPA pressure.',
      finalInspectionResult: 'Normal appearance',
      inspectionHistory: [
        {
          id: `bi-init-${Date.now()}`,
          timestamp: formatTs(),
          inspector: actor,
          abnormality: 'None',
          verdict: 'Normal appearance',
          notes: `Prepared with ${params.substrateType}.`,
          correctiveAction: 'Begin stage 1 monitoring.',
        },
      ],
      waterUsedLiters: round1(params.substrateQuantityKg * 0.45),
    };
    this.state = {
      ...this.state,
      activeBatchId: id,
      selectedSpeciesId: params.speciesId,
      batches: [newBatch, ...this.state.batches],
    };
    this.recordAudit(actor, role, 'CREATE_BATCH', id, params.name, 'SUCCESS');
    this.persist();
    this.broadcast();
    return newBatch;
  }

  toggleBatchIsolation(batchId: string, actor: string, role: string, reason?: string): void {
    const target = this.state.batches.find((b) => b.id === batchId);
    if (!target) throw new Error('Batch not found.');
    const isolating = !target.isolated;
    const ts = formatTs();
    const nextBatches = this.state.batches.map((b) =>
      b.id === batchId
        ? {
            ...b,
            isolated: isolating,
            contaminationStatus: isolating ? ('Isolated' as const) : ('Normal' as const),
            correctiveActions: isolating
              ? reason || 'Isolated from normal production tracking.'
              : 'Returned to production tracking.',
          }
        : b
    );
    this.state = {
      ...this.state,
      batches: nextBatches,
      alerts: [
        {
          id: `alt-iso-${Date.now()}`,
          level: isolating ? 'WARNING' : 'INFO',
          category: 'Hygiene',
          timestamp: ts,
          title: isolating ? `Batch ${batchId} Isolated` : `Batch ${batchId} Released`,
          description: isolating
            ? `${target.name} isolated for biosecurity review.`
            : `${target.name} returned to standard tracking.`,
          affectedEquipment: `Shelf Level ${target.rackIndex + 1}`,
          affectedBatchId: batchId,
          highlightTarget3D: `rack-${target.rackIndex}` as SystemAlert['highlightTarget3D'],
          recommendedAction: isolating ? 'Keep tray sealed during removal.' : 'Resume standard checks.',
          acknowledged: false,
          resolved: !isolating,
        },
        ...this.state.alerts,
      ],
    };
    this.recordAudit(actor, role, isolating ? 'ISOLATE_BATCH' : 'RELEASE_BATCH', batchId, reason ?? '', 'SUCCESS');
    this.persist();
    this.broadcast();
  }

  harvestBatch(
    batchId: string,
    qualityGrade: 'Grade A' | 'Grade B' | 'Diverted / Inspected',
    actor: string,
    role: string
  ): void {
    const batch = this.state.batches.find((b) => b.id === batchId);
    if (!batch || batch.isolated || batch.harvested) {
      throw new Error('Batch cannot be harvested in its current state.');
    }
    const profile = this.state.speciesProfiles[batch.speciesId];
    const actualYield = computeDeterministicHarvestWeight(batch);
    const drySub = Math.max(1, batch.substrateQuantityKg * (1 - batch.substrateMoisturePct / 100));
    const bioEff = calculateBiologicalEfficiency(actualYield, drySub);
    const record = {
      id: `harv-${Date.now()}`,
      date: new Date().toISOString().slice(0, 10),
      batchId,
      speciesName: profile.commonName,
      flushNumber: this.state.harvestRecords.filter((h) => h.batchId === batchId).length + 1,
      weightKg: actualYield,
      biologicalEfficiencyPct: bioEff,
      qualityGrade,
      notes: `Harvested at ${batch.growthProgress}% by ${actor}.`,
    };
    this.state = {
      ...this.state,
      batches: this.state.batches.map((b) =>
        b.id === batchId
          ? { ...b, growthProgress: 100, stage: 7 as GrowthStageId, harvested: true, harvestedYieldKg: actualYield }
          : b
      ),
      harvestRecords: [record, ...this.state.harvestRecords],
    };
    this.recordAudit(actor, role, 'HARVEST_BATCH', batchId, `${actualYield} kg (${qualityGrade})`, 'SUCCESS');
    this.persist();
    this.broadcast();
  }

  updateStageTarget(
    speciesId: SpeciesId,
    stageId: GrowthStageId,
    patch: Partial<StageEnvironmentTarget>,
    actor: string,
    role: string
  ): void {
    const profile = this.state.speciesProfiles[speciesId];
    if (!profile) throw new Error('Species not found.');
    const nextStages = profile.stages.map((s) => (s.stage === stageId ? { ...s, ...patch } : s));
    this.state = {
      ...this.state,
      speciesProfiles: {
        ...this.state.speciesProfiles,
        [speciesId]: { ...profile, stages: nextStages },
      },
    };
    this.recordAudit(actor, role, 'UPDATE_STAGE_TARGET', `${speciesId}:stage-${stageId}`, JSON.stringify(patch), 'SUCCESS');
    this.persist();
    this.broadcast();
  }

  // Nutrition & calibrated feeding (human-approved only)
  async dispenseNutrient(params: {
    batchId: string;
    nutrientId: string;
    quantity: number;
    humanApproved: boolean;
    notes: string;
    actor: string;
    role: string;
  }): Promise<{ ok: boolean; message: string; entry?: FeedingHistoryEntry }> {
    const batch = this.state.batches.find((entry) => entry.id === params.batchId);
    if (!batch || !isAssigned(batch, this.state.viewport.chamberModel)) {
      return { ok: false, message: 'Select a batch assigned to a tray in the current chamber.' };
    }
    const items = this.cachedInventory;
    const item = items.find((i) => i.id === params.nutrientId);
    if (!item) {
      return { ok: false, message: 'Selected nutrient inventory item does not exist.' };
    }

    const ctx = this.getSafetyContext();
    const check = validateNutrientDispense({
      humanApproved: params.humanApproved,
      actorRole: params.role,
      quantity: params.quantity,
      unit: item.unit,
      availableStock: item.quantity,
      ctx,
    });
    if (!check.approved) {
      this.recordAudit(params.actor, params.role, 'NUTRIENT_DISPENSE', item.name, check.reason, 'BLOCKED');
      return { ok: false, message: check.reason };
    }

    const cmdId = `feed-${Date.now()}`;
    const hwRes = await this.activeAdapter().sendCommand(cmdId, { feedingPumpOn: true });
    const now = new Date().toISOString();
    this.saveCommand({
      id: cmdId,
      timestamp: now,
      actor: params.actor,
      role: params.role as CommandHistoryEntry['role'],
      sourceMode: this.state.operatingMode,
      actuator: 'feedingPumpOn (Human-Approved Nutrient Dose)',
      requestedPatch: { nutrientId: item.id, quantity: params.quantity, unit: item.unit },
      reason: params.notes || `Approved dose of ${params.quantity} ${item.unit} ${item.name}`,
      safetyApproved: true,
      safetyNote: check.reason,
      status: hwRes.status,
      ackTimestamp: hwRes.ackTimestamp,
      ackDetail: hwRes.detail,
    });

    if (hwRes.status !== 'ACKED' && hwRes.status !== 'SENT') {
      return { ok: false, message: hwRes.detail };
    }

    const updatedItem: NutrientInventoryItem = {
      ...item,
      quantity: round1(Math.max(0, item.quantity - params.quantity)),
      lastUpdated: now.slice(0, 10),
    };
    this.saveNutrientItem(updatedItem);

    const historyEntry: FeedingHistoryEntry = {
      id: `fh-${Date.now()}`,
      timestamp: now,
      batchId: params.batchId,
      nutrientId: item.id,
      nutrientName: item.name,
      quantity: params.quantity,
      unit: item.unit,
      mode: this.state.operatingMode === 'simulation' ? 'SIMULATED_DISPENSE' : 'HUMAN_APPROVED_COMMAND',
      approvedBy: params.actor,
      safetyInterlockChecked: true,
      hardwareAck: hwRes.detail,
      substratePhBefore: this.state.environment.substratePh,
      substrateMoistureBefore: this.state.environment.substrateMoisture,
      notes: params.notes,
    };
    this.saveFeedingHistory(historyEntry);

    this.state = {
      ...this.state,
      controls: { ...this.state.controls, feedingPumpOn: true },
      environment: {
        ...this.state.environment,
        feedingValveOpen: true,
        nitrogenMgKg: round1(Math.min(260, this.state.environment.nitrogenMgKg + 6)),
        phosphorusMgKg: round1(Math.min(120, this.state.environment.phosphorusMgKg + 3)),
        potassiumMgKg: round1(Math.min(220, this.state.environment.potassiumMgKg + 4)),
      },
      agent: withAgentEvents(
        this.state,
        [
          {
            kind: 'operator',
            title: `Human-Approved Nutrient Dose (${params.quantity} ${item.unit})`,
            detail: `${item.name} → ${params.batchId} · ${hwRes.detail}`,
          },
        ],
        now
      ),
    };

    this.recordAudit(
      params.actor,
      params.role,
      'NUTRIENT_DISPENSE',
      `${params.batchId}:${item.name}`,
      `${params.quantity} ${item.unit} (${historyEntry.mode})`,
      'SUCCESS'
    );
    this.persist();
    this.broadcast();
    return { ok: true, message: hwRes.detail, entry: historyEntry };
  }

  recordInspection(
    params: {
      cameraId: string;
      batchId: string;
      rackLabel: string;
      indicator: VisualIndicatorType;
      verdict: InspectionVerdict;
      inspectorName: string;
      notes: string;
      correctiveAction: string;
      confirmedByHuman: boolean;
    },
    actor: string,
    role: string
  ): void {
    const ts = formatTs();
    const safeVerdict: InspectionVerdict =
      params.verdict === 'Confirmed by human inspection' && !params.confirmedByHuman
        ? 'Requires manual inspection'
        : params.verdict;

    const nextBatches = this.state.batches.map((b) =>
      b.id === params.batchId
        ? applyInspectionToBatch(b, {
            inspector: params.inspectorName,
            abnormality: params.indicator,
            verdict: safeVerdict,
            notes: params.notes,
            correctiveAction: params.correctiveAction,
            isHumanConfirmed: params.confirmedByHuman,
            timestamp: ts,
          })
        : b
    );

    const newRecord = {
      id: `vi-${Date.now()}`,
      timestamp: ts,
      cameraId: params.cameraId,
      batchId: params.batchId,
      rackLabel: params.rackLabel,
      indicator: params.indicator,
      verdict: safeVerdict,
      source: params.confirmedByHuman
        ? ('Operator Direct Inspection' as const)
        : ('Simulated IP Camera Feed (Manual Review)' as const),
      inspectorName: params.inspectorName,
      notes: params.notes,
      confirmedByHuman: params.confirmedByHuman,
    };

    this.state = {
      ...this.state,
      batches: nextBatches,
      visualInspections: [newRecord, ...this.state.visualInspections],
    };
    this.recordAudit(actor, role, 'VISUAL_INSPECTION', params.batchId, `${safeVerdict} (${params.indicator})`, 'SUCCESS');
    this.persist();
    this.broadcast();
  }

  acknowledgeAlert(alertId: string, actor: string, role: string): void {
    const ts = formatTs();
    this.state = {
      ...this.state,
      alerts: this.state.alerts.map((a) =>
        a.id === alertId ? { ...a, acknowledged: true, acknowledgedAt: ts } : a
      ),
    };
    this.recordAudit(actor, role, 'ACK_ALERT', alertId, 'Alert acknowledged', 'SUCCESS');
    this.persist();
    this.broadcast();
  }

  resolveAlert(alertId: string, note: string, actor: string, role: string): void {
    const ts = formatTs();
    this.state = {
      ...this.state,
      alerts: this.state.alerts.map((a) =>
        a.id === alertId && !a.id.startsWith('rule-')
          ? {
              ...a,
              acknowledged: true,
              acknowledgedAt: a.acknowledgedAt ?? ts,
              resolved: true,
              resolvedAt: ts,
              resolutionNote: note || 'Resolved by operator.',
            }
          : a
      ),
    };
    this.recordAudit(actor, role, 'RESOLVE_ALERT', alertId, note, 'SUCCESS');
    this.persist();
    this.broadcast();
  }

  updateViewport(patch: Partial<ViewportOptions>): void {
    this.state = {
      ...this.state,
      viewport: { ...this.state.viewport, ...patch },
    };
    this.persist();
    this.broadcast();
  }

  applyRealDevicePacket(packet: HardwareTelemetryInput): void {
    this.state = {
      ...this.state,
      telemetryHistory: this.state.operatingMode === 'real_device' ? [
        ...this.state.telemetryHistory.slice(-47),
        {
          time: new Date(packet.timestamp).toLocaleTimeString(),
          timestamp: packet.timestamp,
          temperature: packet.temperatureC,
          humidity: packet.humidityPct,
          co2: packet.co2Ppm,
          pressureDiffPa: packet.pressureDiffPa,
          waterLiters: this.state.environment.waterConsumedLiters,
        },
      ] : this.state.telemetryHistory,
      environment: {
        ...this.state.environment,
        temperature: round1(packet.temperatureC),
        humidity: round1(packet.humidityPct),
        co2: Math.round(packet.co2Ppm),
        pressureDiffPa: round1(packet.pressureDiffPa),
        airflowM3h: Math.round(packet.airflowM3h),
        waterTankLevelPct: round1(packet.waterLevelPct),
        hepaFilterDpPa: packet.hepaFilterDpPa ?? this.state.environment.hepaFilterDpPa,
        substrateMoisture: packet.substrateMoisture ?? this.state.environment.substrateMoisture,
        substratePh: packet.substratePh ?? this.state.environment.substratePh,
        feedingPanLevelPct: packet.feedingPanLevelPct ?? this.state.environment.feedingPanLevelPct,
      },
      controls: packet.actuatorStates
        ? { ...this.state.controls, ...packet.actuatorStates }
        : this.state.controls,
      hygiene: {
        ...this.state.hygiene,
        doorOpen: !packet.doorClosed,
      },
      deviceConfig: {
        ...this.state.deviceConfig,
        connected: true,
        lastHeartbeat: packet.timestamp,
      },
    };

    this.db.insertTelemetrySample({
      timestamp: packet.timestamp,
      source: 'LIVE_DEVICE',
      deviceId: packet.deviceId,
      temperatureC: packet.temperatureC,
      humidityPct: packet.humidityPct,
      co2Ppm: packet.co2Ppm,
      pressureDiffPa: packet.pressureDiffPa,
      hepaDpPa: packet.hepaFilterDpPa ?? this.state.environment.hepaFilterDpPa,
      airflowM3h: packet.airflowM3h,
      substrateMoisture: packet.substrateMoisture ?? this.state.environment.substrateMoisture,
      substratePh: packet.substratePh ?? this.state.environment.substratePh,
      waterLevelPct: packet.waterLevelPct,
      doorOpen: !packet.doorClosed,
    });

    this.persist();
    this.broadcast();
  }

  handleHardwareAck(ack: HardwareCommandAck): void {
    const existing = this.cachedCommands.find((c) => c.id === ack.commandId) ??
      this.db.listCommands(100).find((c) => c.id === ack.commandId);
    if (existing) {
      this.saveCommand({
        ...existing,
        status: ack.accepted ? 'ACKED' : 'REJECTED',
        ackTimestamp: ack.timestamp,
        ackDetail: ack.message,
      });
    }
    this.broadcast();
  }
}
