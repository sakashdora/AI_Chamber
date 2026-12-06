import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useEcosystemClient } from '../api/ecosystemClient';
import {
  applyInspectionToBatch,
  calculateBiologicalEfficiency,
  computeDeterministicHarvestWeight,
  computeShelfLevelReadings,
  evaluateContaminationAndEnvRisk,
  getStageFromProgress,
  round1,
} from '../simulation/engine';
import { stepManagedChamber, withAgentEvents } from '../simulation/automation';
import { activeTrayBatch, activeTrayBlockCount, isAssigned, isTrayIndex, normalizeTrayAssignments } from '../simulation/chamberLayout';
import { ANOMALY_CUTOFF, ANOMALY_MODEL_VERSION, detectAnomaly } from '../simulation/chamberModel';
import { createInitialSimulationState } from '../simulation/seedData';
import { getStageTarget } from '../simulation/species';
import type {
  AmbientProfileId,
  AgentEvent,
  AuthSession,
  CameraPreset,
  ChamberModelId,
  CultivationBatch,
  DemoScenarioId,
  EcosystemSnapshot,
  EnvironmentState,
  EquipmentControls,
  GrowthStageId,
  InspectionVerdict,
  NavSection,
  OperatingMode,
  SanitizationRecord,
  ShelfLevelReading,
  SimulationState,
  SpeciesId,
  StageEnvironmentTarget,
  SystemAlert,
  UserRole,
  ViewportOptions,
  VisualIndicatorType,
} from '../types/chamber';

const STORAGE_KEY = 'ganoderma_chamber_state_v3';

function formatNowTimestamp(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${y}-${m}-${day} ${hh}:${mm}`;
}

function formatClockLabel(): string {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`;
}

function loadPersistedState(): SimulationState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return createInitialSimulationState();
    const parsed = JSON.parse(raw) as Partial<SimulationState>;
    const fallback = createInitialSimulationState();
    return normalizeTrayAssignments({
      ...fallback,
      ...parsed,
      ambientProfile: parsed.ambientProfile ?? fallback.ambientProfile,
      speciesProfiles: parsed.speciesProfiles ?? fallback.speciesProfiles,
      environment: { ...fallback.environment, ...(parsed.environment ?? {}) },
      controls: { ...fallback.controls, ...(parsed.controls ?? {}) },
      hygiene: { ...fallback.hygiene, ...(parsed.hygiene ?? {}) },
      viewport: {
        ...fallback.viewport,
        ...(parsed.viewport ?? {}),
        showCallouts: parsed.viewport?.showCallouts ?? fallback.viewport.showCallouts,
        selectedObject3D: null,
      },
      dataLogger: parsed.dataLogger ?? fallback.dataLogger,
      agent: { ...fallback.agent, ...parsed.agent },
      deviceConfig: { ...fallback.deviceConfig, ...(parsed.deviceConfig ?? {}) },
    });
  } catch {
    return createInitialSimulationState();
  }
}

export interface ChamberContextValue {
  state: SimulationState;
  activeBatch: CultivationBatch;
  activeStageTarget: StageEnvironmentTarget;
  shelfReadings: ShelfLevelReading[];
  overallHygieneStatus: ReturnType<typeof evaluateContaminationAndEnvRisk>['overallHygieneStatus'];
  riskFactors: string[];
  setActiveNav: (nav: NavSection) => void;
  setUserRole: (role: UserRole) => void;
  setChamberModel: (model: ChamberModelId) => void;
  setOperatingMode: (mode: OperatingMode) => void;
  setAmbientProfile: (profile: AmbientProfileId) => void;
  applyDemoScenario: (scenario: DemoScenarioId) => void;
  setAgentEnabled: (enabled: boolean) => void;
  logAgentEvent: (event: Omit<AgentEvent, 'id' | 'timestamp'>) => void;
  setSelectedSpecies: (species: SpeciesId) => void;
  setActiveBatch: (batchId: string) => void;
  togglePlayGrowth: () => void;
  setGrowthSpeed: (speed: number) => void;
  setBatchProgress: (batchId: string, progress: number) => void;
  resetActiveBatchGrowth: () => void;
  updateControls: (patch: Partial<EquipmentControls>) => void;
  updateEnvironmentDirect: (patch: Partial<EnvironmentState>) => void;
  refillWaterTank: () => void;
  refillFeedingPan: () => void;
  triggerTraySprayOnce: (mode?: EnvironmentState['sprayAgentMode']) => void;
  toggleDoor: (operator?: string) => void;
  triggerUnauthorizedDoorEvent: () => void;
  simulateHepaCondition: (status: EnvironmentState['hepaStatus']) => void;
  toggleCleaningTask: (taskId: string, operator?: string) => void;
  addSanitizationRecord: (rec: Omit<SanitizationRecord, 'id' | 'timestamp'>) => void;
  recordVisualInspection: (params: {
    cameraId: string;
    batchId: string;
    rackLabel: string;
    indicator: VisualIndicatorType;
    verdict: InspectionVerdict;
    inspectorName: string;
    notes: string;
    correctiveAction: string;
    confirmedByHuman: boolean;
  }) => void;
  toggleBatchIsolation: (batchId: string, reason?: string) => void;
  createCultivationBatch: (params: {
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
  }) => void;
  logSubstrateResource: (params: {
    batchId: string;
    substrateType: string;
    substrateKg: number;
    supplementType: string;
    supplementKg: number;
    moistureTargetPct: number;
    protocolNote: string;
  }) => void;
  harvestBatch: (batchId: string, qualityGrade?: 'Grade A' | 'Grade B' | 'Diverted / Inspected') => void;
  acknowledgeAlert: (alertId: string) => void;
  resolveAlert: (alertId: string, note: string) => void;
  updateStageThreshold: (
    speciesId: SpeciesId,
    stageId: GrowthStageId,
    patch: Partial<StageEnvironmentTarget>
  ) => void;
  updateViewport: (patch: Partial<ViewportOptions>) => void;
  setCameraPreset: (preset: CameraPreset) => void;
  updateDeviceConfig: (patch: Partial<SimulationState['deviceConfig']>) => void;
  resetAllSimulationData: () => void;
  ecosystemSnapshot: EcosystemSnapshot | null;
  wsConnected: boolean;
  backendConnected: boolean;
  auth: AuthSession | null;
  syncError: string | null;
  clearSyncError: () => void;
  login: (username: string, password: string) => Promise<AuthSession>;
  logout: () => void;
  runAiAnalysis: (trigger: string) => Promise<unknown>;
  runExtendedScenario: (scenario: DemoScenarioId | 'humidity_low' | 'co2_spike' | 'temp_high') => Promise<void>;
}

const ChamberContext = createContext<ChamberContextValue | null>(null);

export const ChamberProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const eco = useEcosystemClient();
  return <ChamberClientProvider client={eco}>{children}</ChamberClientProvider>;
};

export function ChamberClientProvider({ client: eco, children, shared = false }: {
  client: ReturnType<typeof useEcosystemClient>;
  children: React.ReactNode;
  shared?: boolean;
}) {
  const [state, setState] = useState<SimulationState>(() => loadPersistedState());
  const [localViewport, setLocalViewport] = useState<Partial<ViewportOptions>>({});
  const [syncError, setSyncError] = useState<string | null>(null);
  const backendActiveRef = useRef(false);
  backendActiveRef.current = Boolean(eco.snapshot);

  const effectiveState = useMemo<SimulationState>(() => {
    if (!eco.snapshot) return state;
    return {
      ...eco.snapshot.simulationState,
      viewport: {
        ...eco.snapshot.simulationState.viewport,
        ...localViewport,
      },
    };
  }, [eco.snapshot, state, localViewport]);

  const dispatchBackend = useCallback((fn: () => Promise<unknown>) => {
    fn()
      .then(() => setSyncError(null))
      .catch((err) => {
        setSyncError(err instanceof Error ? err.message : 'Backend sync failed.');
      });
  }, []);

  // Persist to localStorage (debounced/periodic)
  useEffect(() => {
    if (shared) return;
    const id = window.setTimeout(() => {
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      } catch {
        // Ignore quota errors
      }
    }, 600);
    return () => window.clearTimeout(id);
  }, [state, shared]);

  // Real-time simulation loop (1s tick) — pauses automatically when backend WS snapshot is active
  useEffect(() => {
    if (shared) return;
    const interval = window.setInterval(() => {
      if (backendActiveRef.current) return;
      setState((prev) => {
        if (prev.operatingMode !== 'simulation') return prev;

        const activeBatch = activeTrayBatch(prev);
        const profile = prev.speciesProfiles[activeBatch.speciesId];
        const stageTarget = getStageTarget(profile, activeBatch.stage);
        const totalActiveBlocks = activeTrayBlockCount(prev);

        const nextDoorOpenSec = prev.hygiene.doorOpen
          ? prev.hygiene.doorOpenSinceSec + 1
          : 0;

        const nextHygiene = {
          ...prev.hygiene,
          doorOpenSinceSec: nextDoorOpenSec,
        };

        const stepped = stepManagedChamber(prev, stageTarget, nextHygiene, totalActiveBlocks);

        // Advance growth timeline if playing
        let nextBatches = prev.batches;
        let nextPlaying = prev.isPlayingGrowth;
        if (prev.isPlayingGrowth && !stepped.hold) {
          nextBatches = prev.batches.map((b) => {
            if (b.id !== activeBatch.id || b.harvested || b.isolated || !isAssigned(b, prev.viewport.chamberModel)) return b;
            const nextProg = Math.min(100, round1(b.growthProgress + 1.15 * prev.growthSpeed));
            const nextStageObj = getStageFromProgress(
              nextProg,
              prev.speciesProfiles[b.speciesId].stages
            );
            if (nextProg >= 100) {
              nextPlaying = false;
            }
            return {
              ...b,
              growthProgress: nextProg,
              stage: nextStageObj.stage,
            };
          });
        }

        // Evaluate environmental & contamination risk alerts
        const riskEval = evaluateContaminationAndEnvRisk(
          stepped.environment,
          nextHygiene,
          nextBatches.filter((batch) => isAssigned(batch, prev.viewport.chamberModel)),
          stageTarget
        );

        const now = new Date().toISOString();
        const ts = formatNowTimestamp();
        const model = detectAnomaly(stepped.environment, stageTarget);
        const anomalyRun = model.flagged
          ? Math.min(3, Math.max(0, prev.agent.anomalyRun) + 1)
          : Math.max(-3, Math.min(0, prev.agent.anomalyRun) - 1);
        const modelAlarmOpen = prev.alerts.some((alert) => alert.ruleKey === 'model-deviation' && !alert.resolved);
        const triggeredRules = riskEval.triggeredRules;
        if (anomalyRun >= 3 || (modelAlarmOpen && anomalyRun > -3)) {
          triggeredRules.push({
            ruleKey: 'model-deviation',
            level: 'WARNING',
            category: 'Environment',
            title: 'Persistent environmental model deviation',
            description: ANOMALY_MODEL_VERSION + ' scored ' + model.score.toFixed(2) +
              ' against a ' + ANOMALY_CUTOFF.toFixed(2) + ' threshold. Leading signal: ' + model.drivers[0].name + '.',
            affectedEquipment: 'Environmental model',
            recommendedAction: 'Compare the sensor trend, current stage and any active equipment alarms.',
          });
        }
        const workflowEvents: Array<Omit<AgentEvent, 'id' | 'timestamp'>> = [];
        if (stepped.decision.key !== prev.agent.decisionKey) {
          workflowEvents.push({ kind: 'control', title: stepped.decision.title, detail: stepped.decision.detail });
        }
        const activeRules = new Set(triggeredRules.map((rule) => rule.ruleKey));
        let nextAlerts = prev.alerts.map((alert) => {
          if (alert.resolved || !alert.id.startsWith('rule-') || !alert.ruleKey || activeRules.has(alert.ruleKey)) return alert;
          workflowEvents.push({ kind: 'alert', title: 'Condition cleared', detail: alert.title });
          return { ...alert, resolved: true, resolvedAt: ts, resolutionNote: 'Condition cleared in the digital twin.' };
        });
        for (const rule of triggeredRules) {
          const alreadyActive = nextAlerts.some(
            (a) => a.ruleKey === rule.ruleKey && !a.resolved
          );
          if (!alreadyActive) {
            const created: SystemAlert = {
              id: 'rule-' + rule.ruleKey + '-' + now,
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
            workflowEvents.push({ kind: 'alert', title: rule.title, detail: rule.recommendedAction });
          }
        }

        // Record telemetry chart point & timestamped data logger entry every 3 seconds
        let nextHistory = prev.telemetryHistory;
        let nextLogger = prev.dataLogger;
        if ((prev.simTimeSec + 1) % 3 === 0) {
          const clk = formatClockLabel();
          const fullTs = `${ts} ${clk.slice(6, 8)}s`;
          nextHistory = [
            ...prev.telemetryHistory.slice(-23),
            {
              time: clk,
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
            ...prev.dataLogger,
          ].slice(0, 120);
        }

        if ((prev.simTimeSec + 1) % 60 === 0) {
          const samples = nextLogger.slice(0, 20);
          const mean = (key: 'tempC' | 'rhPct' | 'co2Ppm') => samples.reduce((sum, sample) => sum + sample[key], 0) / samples.length;
          workflowEvents.push({
            kind: 'report', title: 'Minute summary recorded',
            detail: samples.length + ' readings · ' + mean('tempC').toFixed(1) + ' °C average · ' +
              mean('rhPct').toFixed(1) + '% RH average · ' + mean('co2Ppm').toFixed(0) + ' ppm CO₂ average · ' +
              nextAlerts.filter((alarm) => !alarm.resolved).length + ' open alarms',
          });
        }

        return {
          ...prev,
          agent: { ...withAgentEvents(prev, workflowEvents, now), decisionKey: stepped.decision.key, anomalyRun },
          simTimeSec: prev.simTimeSec + 1,
          isPlayingGrowth: nextPlaying,
          environment: stepped.environment,
          controls: stepped.controls,
          hygiene: nextHygiene,
          batches: nextBatches,
          alerts: nextAlerts,
          telemetryHistory: nextHistory,
          dataLogger: nextLogger,
        };
      });
    }, 1000);

    return () => window.clearInterval(interval);
  }, [shared]);

  const activeBatch = useMemo(
    () => activeTrayBatch(effectiveState),
    [effectiveState.batches, effectiveState.activeBatchId, effectiveState.viewport.chamberModel]
  );

  const activeStageTarget = useMemo(() => {
    const profile = effectiveState.speciesProfiles[activeBatch.speciesId];
    return getStageTarget(profile, activeBatch.stage);
  }, [effectiveState.speciesProfiles, activeBatch]);

  const shelfReadings = useMemo(
    () =>
      eco.snapshot?.shelfReadings ??
      computeShelfLevelReadings(
        effectiveState.environment,
        effectiveState.controls,
        effectiveState.hygiene,
        effectiveState.viewport.chamberModel
      ),
    [
      eco.snapshot?.shelfReadings,
      effectiveState.environment,
      effectiveState.controls,
      effectiveState.hygiene,
      effectiveState.viewport.chamberModel,
    ]
  );

  const riskEval = useMemo(
    () =>
      evaluateContaminationAndEnvRisk(
        effectiveState.environment,
        effectiveState.hygiene,
        effectiveState.batches.filter((batch) => isAssigned(batch, effectiveState.viewport.chamberModel)),
        activeStageTarget
      ),
    [
      effectiveState.environment,
      effectiveState.hygiene,
      effectiveState.batches,
      effectiveState.viewport.chamberModel,
      activeStageTarget,
    ]
  );

  const setActiveNav = useCallback((nav: NavSection) => {
    setState((prev) => ({ ...prev, activeNav: nav }));
  }, []);

  const setUserRole = useCallback((userRole: UserRole) => {
    setState((prev) => ({ ...prev, userRole }));
  }, []);

  const setChamberModel = useCallback(
    (chamberModel: ChamberModelId) => {
      setLocalViewport((prev) => ({ ...prev, selectedObject3D: null }));
      if (backendActiveRef.current) {
        dispatchBackend(() => eco.setChamberModel(chamberModel));
        return;
      }
      setState((prev) => normalizeTrayAssignments({
        ...prev,
        viewport: { ...prev.viewport, chamberModel, selectedObject3D: null },
      }));
    },
    [dispatchBackend, eco]
  );

  const setOperatingMode = useCallback(
    (mode: OperatingMode) => {
      if (backendActiveRef.current) {
        dispatchBackend(() => eco.setOperatingMode(mode));
        return;
      }
      setState((prev) => ({ ...prev, operatingMode: mode }));
    },
    [dispatchBackend, eco]
  );

  const setAgentEnabled = useCallback(
    (enabled: boolean) => {
      if (backendActiveRef.current) {
        dispatchBackend(() =>
          eco.sendControl({ autoControlEnabled: enabled }, enabled ? 'Enable auto control' : 'Pause auto control')
        );
        return;
      }
      setState((prev) => ({
        ...prev,
        controls: { ...prev.controls, autoControlEnabled: enabled },
        agent: { ...prev.agent, enabled, decisionKey: '' },
      }));
    },
    [dispatchBackend, eco]
  );

  const logAgentEvent = useCallback((event: Omit<AgentEvent, 'id' | 'timestamp'>) => {
    const timestamp = new Date().toISOString();
    setState((prev) => ({ ...prev, agent: withAgentEvents(prev, [event], timestamp) }));
  }, []);

  const setAmbientProfile = useCallback(
    (ambientProfile: AmbientProfileId) => {
      if (backendActiveRef.current) {
        dispatchBackend(() => eco.setAmbientProfile(ambientProfile));
        return;
      }
      setState((prev) => ({ ...prev, ambientProfile }));
    },
    [dispatchBackend, eco]
  );

  const applyDemoScenario = useCallback(
    (scenario: DemoScenarioId) => {
      if (backendActiveRef.current) {
        dispatchBackend(() => eco.runScenario(scenario));
        return;
      }
      setState((prev) => {
      if (prev.operatingMode !== 'simulation') return prev;
      const ts = formatNowTimestamp();
      const titles: Record<DemoScenarioId, string> = {
        nominal: 'Restore nominal conditions', door_breach: 'Simulate door breach',
        hepa_degraded: 'Simulate HEPA degradation', water_low: 'Simulate low reservoir',
      };
      const agent = withAgentEvents(prev, [{ kind: 'scenario', title: titles[scenario], detail: 'Operator applied a digital twin scenario.' }], new Date().toISOString());
      if (scenario === 'nominal') {
        const fresh = createInitialSimulationState();
        return {
          ...prev,
          agent,
          operatingMode: 'simulation',
          ambientProfile: 'cleanroom_ac',
          environment: fresh.environment,
          controls: { ...fresh.controls, autoControlEnabled: prev.controls.autoControlEnabled },
          hygiene: { ...prev.hygiene, doorOpen: false, doorOpenSinceSec: 0 },
          viewport: { ...prev.viewport, cutawayMode: false, explodedMode: false, showAirflow: true },
        };
      }
      if (scenario === 'door_breach') {
        const doorEvent = {
          id: `door-demo-${Date.now()}`,
          timestamp: ts,
          action: 'Unauthorized Access' as const,
          operator: 'Demo Biosecurity Breach Simulation',
          authorized: false,
          note: 'Double-gasket door opened without airlock badge; positive pressure dropped.',
        };
        return {
          ...prev,
          agent,
          hygiene: {
            ...prev.hygiene,
            doorOpen: true,
            doorOpenSinceSec: 34,
            lastDoorEventAt: ts,
            unauthorizedAccessCount: prev.hygiene.unauthorizedAccessCount + 1,
            doorEvents: [doorEvent, ...prev.hygiene.doorEvents].slice(0, 30),
          },
          environment: { ...prev.environment, pressureDiffPa: 0.6 },
          viewport: { ...prev.viewport, cameraPreset: 'door_airlock', showContaminationOverlay: true },
        };
      }
      if (scenario === 'water_low') {
        return { ...prev, agent, environment: { ...prev.environment, waterTankLevelPct: 1 } };
      }
      // hepa_degraded
      return {
        ...prev,
        agent,
        environment: {
          ...prev.environment,
          hepaStatus: 'Degraded',
          hepaEfficiencyPct: 79.0,
          hepaFilterDpPa: 230,
          inletCondition: 'Dust Buildup',
          hepaHoursUsed: 2460,
          pressureDiffPa: 4.8,
        },
        viewport: { ...prev.viewport, cameraPreset: 'hepa_unit', showContaminationOverlay: true },
      };
    });
  }, []);

  const setSelectedSpecies = useCallback((speciesId: SpeciesId) => {
    setState((prev) => {
      const profile = prev.speciesProfiles[speciesId];
      const target = getStageTarget(profile, 5);
      return {
        ...prev,
        selectedSpeciesId: speciesId,
        controls: {
          ...prev.controls,
          tempSetpoint: target.tempTarget,
          humidityTarget: target.humidityTarget,
        },
      };
    });
  }, []);

  const setActiveBatch = useCallback(
    (batchId: string) => {
      if (backendActiveRef.current) {
        dispatchBackend(() => eco.setActiveBatch(batchId));
        return;
      }
      setState((prev) => {
        const found = prev.batches.find((b) => b.id === batchId);
        if (!found || !isAssigned(found, prev.viewport.chamberModel)) return prev;
        const stageTarget = getStageTarget(prev.speciesProfiles[found.speciesId], found.stage);
        return {
          ...prev,
          activeBatchId: batchId,
          selectedSpeciesId: found.speciesId,
          controls: {
            ...prev.controls,
            tempSetpoint: stageTarget.tempTarget,
            humidityTarget: stageTarget.humidityTarget,
          },
        };
      });
    },
    [dispatchBackend, eco]
  );

  const togglePlayGrowth = useCallback(() => {
    if (backendActiveRef.current) {
      dispatchBackend(() => eco.togglePlayback());
      return;
    }
    setState((prev) => ({ ...prev, isPlayingGrowth: !prev.isPlayingGrowth }));
  }, [dispatchBackend, eco]);

  const setGrowthSpeed = useCallback(
    (speed: number) => {
      if (backendActiveRef.current) {
        dispatchBackend(() => eco.togglePlayback(undefined, speed));
        return;
      }
      setState((prev) => ({ ...prev, growthSpeed: speed }));
    },
    [dispatchBackend, eco]
  );

  const setBatchProgress = useCallback(
    (batchId: string, progress: number) => {
      if (backendActiveRef.current) {
        dispatchBackend(() => eco.setBatchProgress(batchId, progress));
        return;
      }
      setState((prev) => {
        const clamped = Math.max(0, Math.min(100, Math.round(progress)));
        const nextBatches = prev.batches.map((b) => {
          if (b.id !== batchId) return b;
          const stageObj = getStageFromProgress(clamped, prev.speciesProfiles[b.speciesId].stages);
          return {
            ...b,
            growthProgress: clamped,
            stage: stageObj.stage,
            harvested: clamped >= 98 ? b.harvested : false,
          };
        });
        return { ...prev, batches: nextBatches };
      });
    },
    [dispatchBackend, eco]
  );

  const resetActiveBatchGrowth = useCallback(() => {
    if (backendActiveRef.current) {
      dispatchBackend(async () => {
        await eco.togglePlayback(false);
        await eco.setBatchProgress(activeBatch.id, 0);
      });
      return;
    }
    setState((prev) => {
      const nextBatches = prev.batches.map((b) =>
        b.id === prev.activeBatchId
          ? { ...b, growthProgress: 0, stage: 1 as GrowthStageId, harvested: false }
          : b
      );
      return { ...prev, isPlayingGrowth: false, batches: nextBatches };
    });
  }, [activeBatch.id, dispatchBackend, eco]);

  const updateControls = useCallback(
    (patch: Partial<EquipmentControls>) => {
      if (backendActiveRef.current) {
        dispatchBackend(() =>
          eco.sendControl(patch, `3D Chamber / HMI control update: ${Object.keys(patch).join(', ')}`)
        );
        return;
      }
      setState((prev) => {
        // If user explicitly toggles cooling/heating/humidifier/misting manually, keep their intent
        const nextControls = { ...prev.controls, ...patch };
        if (patch.coolingOn === true) nextControls.heatingOn = false;
        if (patch.heatingOn === true) nextControls.coolingOn = false;
        const agent =
          patch.autoControlEnabled === undefined
            ? prev.agent
            : { ...prev.agent, enabled: patch.autoControlEnabled };
        return { ...prev, controls: nextControls, agent };
      });
    },
    [dispatchBackend, eco]
  );

  const updateEnvironmentDirect = useCallback((patch: Partial<EnvironmentState>) => {
    setState((prev) => ({
      ...prev,
      environment: { ...prev.environment, ...patch },
    }));
  }, []);

  const refillWaterTank = useCallback(() => {
    if (backendActiveRef.current) {
      dispatchBackend(() => eco.refillReservoir('water'));
      return;
    }
    setState((prev) => ({
      ...prev,
      environment: { ...prev.environment, waterTankLevelPct: 100 },
    }));
  }, [dispatchBackend, eco]);

  const refillFeedingPan = useCallback(() => {
    if (backendActiveRef.current) {
      dispatchBackend(() => eco.refillReservoir('feeding_pan'));
      return;
    }
    setState((prev) => ({
      ...prev,
      environment: { ...prev.environment, feedingPanLevelPct: 100 },
    }));
  }, [dispatchBackend, eco]);

  const triggerTraySprayOnce = useCallback(
    (mode?: EnvironmentState['sprayAgentMode']) => {
      if (backendActiveRef.current) {
        dispatchBackend(() =>
          eco.sendControl(
            { sprayOnceMode: mode ?? effectiveState.environment.sprayAgentMode },
            `3D Chamber 1-shot spray (${mode ?? 'spirit_ipa'})`
          )
        );
        return;
      }
      setState((prev) =>
        prev.operatingMode !== 'simulation' ||
        prev.hygiene.doorOpen ||
        prev.environment.waterTankLevelPct <= 2
          ? prev
          : {
              ...prev,
              environment: {
                ...prev.environment,
                sprayOnceActive: true,
                sprayOnceRemainingSec: 4.0,
                sprayAgentMode: mode ?? prev.environment.sprayAgentMode,
              },
            }
      );
    },
    [dispatchBackend, eco, effectiveState.environment.sprayAgentMode]
  );

  const toggleDoor = useCallback(
    (operator = 'A. Patel (Cultivation Tech)') => {
      if (backendActiveRef.current) {
        dispatchBackend(() => eco.toggleDoor());
        return;
      }
      setState((prev) => {
      const opening = !prev.hygiene.doorOpen;
      const ts = formatNowTimestamp();
      const newEvent = {
        id: `door-${Date.now()}`,
        timestamp: ts,
        action: opening ? ('Opened' as const) : ('Closed' as const),
        operator,
        durationSec: opening ? undefined : Math.max(1, prev.hygiene.doorOpenSinceSec),
        authorized: true,
        note: opening
          ? 'Authorized chamber entry via airlock access pad.'
          : `Door sealed after ${Math.max(1, prev.hygiene.doorOpenSinceSec)}s.`,
      };
      return {
        ...prev,
        hygiene: {
          ...prev.hygiene,
          doorOpen: opening,
          doorOpenSinceSec: opening ? 1 : 0,
          lastDoorEventAt: ts,
          doorEvents: [newEvent, ...prev.hygiene.doorEvents].slice(0, 30),
        },
      };
    });
  }, []);

  const triggerUnauthorizedDoorEvent = useCallback(() => {
    setState((prev) => {
      const ts = formatNowTimestamp();
      const doorEvent = {
        id: `door-unauth-${Date.now()}`,
        timestamp: ts,
        action: 'Unauthorized Access' as const,
        operator: 'Unrecognized Badge / Forced Latch',
        authorized: false,
        note: 'Door reed switch opened without valid airlock badge scan.',
      };
      const alert: SystemAlert = {
        id: `alt-unauth-${Date.now()}`,
        level: 'CRITICAL',
        category: 'Hygiene',
        timestamp: ts,
        title: 'Unauthorized Chamber Door Access Detected',
        description:
          'Chamber entrance reed sensor triggered without authorized keycard authentication. Biosecurity and positive-pressure seal compromised.',
        affectedEquipment: 'Airlock Door & Access Sensor',
        highlightTarget3D: 'door',
        recommendedAction:
          'Verify chamber occupancy immediately, close door, sanitize airlock floor mat and handle, and inspect nearest racks.',
        acknowledged: false,
        resolved: false,
      };
      return {
        ...prev,
        hygiene: {
          ...prev.hygiene,
          doorOpen: true,
          doorOpenSinceSec: Math.max(prev.hygiene.doorOpenSinceSec, 32),
          lastDoorEventAt: ts,
          unauthorizedAccessCount: prev.hygiene.unauthorizedAccessCount + 1,
          doorEvents: [doorEvent, ...prev.hygiene.doorEvents].slice(0, 30),
        },
        environment: {
          ...prev.environment,
          pressureDiffPa: 0.8,
        },
        alerts: [alert, ...prev.alerts],
      };
    });
  }, []);

  const simulateHepaCondition = useCallback((status: EnvironmentState['hepaStatus']) => {
    setState((prev) => {
      const effMap: Record<EnvironmentState['hepaStatus'], number> = {
        Nominal: 98.4,
        'Service Due': 91.5,
        Degraded: 79.0,
        Failed: 42.0,
      };
      const dpMap: Record<EnvironmentState['hepaStatus'], number> = {
        Nominal: 46,
        'Service Due': 185,
        Degraded: 255,
        Failed: 330,
      };
      const inletMap: Record<EnvironmentState['hepaStatus'], EnvironmentState['inletCondition']> = {
        Nominal: 'Clean',
        'Service Due': 'Dust Buildup',
        Degraded: 'Dust Buildup',
        Failed: 'Restricted',
      };
      return {
        ...prev,
        environment: {
          ...prev.environment,
          hepaStatus: status,
          hepaEfficiencyPct: effMap[status],
          hepaFilterDpPa: dpMap[status],
          inletCondition: inletMap[status],
          hepaHoursUsed: status === 'Nominal' ? 420 : status === 'Service Due' ? 2180 : 2460,
        },
      };
    });
  }, []);

  const toggleCleaningTask = useCallback((taskId: string, operator = 'A. Patel') => {
    setState((prev) => {
      const ts = formatNowTimestamp();
      const nextTasks = prev.hygiene.cleaningChecklist.map((t) =>
        t.id === taskId
          ? {
              ...t,
              completed: !t.completed,
              completedBy: !t.completed ? operator : undefined,
              completedAt: !t.completed ? ts : undefined,
            }
          : t
      );
      return {
        ...prev,
        hygiene: {
          ...prev.hygiene,
          lastSurfaceSanitization: ts,
          cleaningChecklist: nextTasks,
        },
      };
    });
  }, []);

  const addSanitizationRecord = useCallback((rec: Omit<SanitizationRecord, 'id' | 'timestamp'>) => {
    setState((prev) => {
      const ts = formatNowTimestamp();
      const entry: SanitizationRecord = {
        ...rec,
        id: `san-${Date.now()}`,
        timestamp: ts,
      };
      return {
        ...prev,
        hygiene: {
          ...prev.hygiene,
          lastSurfaceSanitization: rec.category === 'Surface' ? ts : prev.hygiene.lastSurfaceSanitization,
          lastEquipmentSanitization: rec.category === 'Equipment' ? ts : prev.hygiene.lastEquipmentSanitization,
          lastFilterInspection: rec.category === 'Filter' ? ts : prev.hygiene.lastFilterInspection,
          sanitizationLogs: [entry, ...prev.hygiene.sanitizationLogs],
        },
      };
    });
  }, []);

  const recordVisualInspection = useCallback(
    (params: {
      cameraId: string;
      batchId: string;
      rackLabel: string;
      indicator: VisualIndicatorType;
      verdict: InspectionVerdict;
      inspectorName: string;
      notes: string;
      correctiveAction: string;
      confirmedByHuman: boolean;
    }) => {
      setState((prev) => {
        const ts = formatNowTimestamp();
        const safeVerdict: InspectionVerdict =
          params.verdict === 'Confirmed by human inspection' && !params.confirmedByHuman
            ? 'Requires manual inspection'
            : params.verdict;

        const nextBatches = prev.batches.map((b) =>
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

        const nextCameras = prev.cameras.map((c) =>
          c.id === params.cameraId
            ? {
                ...c,
                detectedVisualCue: params.indicator,
                verdict: safeVerdict,
                lastReviewedAt: ts,
              }
            : c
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

        const batchObj = prev.batches.find((b) => b.id === params.batchId);
        let nextAlerts = prev.alerts;
        if (safeVerdict === 'Confirmed by human inspection') {
          nextAlerts = [
            {
              id: `alt-conf-${Date.now()}`,
              level: 'CRITICAL',
              category: 'Visual Inspection',
              timestamp: ts,
              title: `Confirmed Contamination — ${params.batchId}`,
              description: `Human inspector ${params.inspectorName} confirmed "${params.indicator}" on ${params.rackLabel}. ${params.notes}`,
              affectedEquipment: `Cultivation Rack ${(batchObj?.rackIndex ?? 0) + 1}`,
              affectedBatchId: params.batchId,
              highlightTarget3D: `rack-${batchObj?.rackIndex ?? 0}` as SystemAlert['highlightTarget3D'],
              recommendedAction:
                params.correctiveAction ||
                'Isolate batch from normal production tracking, seal blocks gently, and sanitize rack surfaces.',
              acknowledged: false,
              resolved: false,
            },
            ...prev.alerts,
          ];
        } else if (safeVerdict === 'Potential contamination' || safeVerdict === 'Requires manual inspection') {
          nextAlerts = [
            {
              id: `alt-susp-${Date.now()}`,
              level: 'WARNING',
              category: 'Visual Inspection',
              timestamp: ts,
              title: `Manual Inspection Required — ${params.batchId}`,
              description: `Visual cue "${params.indicator}" recorded via ${params.cameraId}. Not confirmed as biological contamination until direct human verification.`,
              affectedEquipment: `${params.cameraId} / ${params.rackLabel}`,
              affectedBatchId: params.batchId,
              highlightTarget3D: `rack-${batchObj?.rackIndex ?? 0}` as SystemAlert['highlightTarget3D'],
              recommendedAction: params.correctiveAction || 'Conduct direct physical inspection with sanitized gloves.',
              acknowledged: false,
              resolved: false,
            },
            ...prev.alerts,
          ];
        }

        return {
          ...prev,
          batches: nextBatches,
          cameras: nextCameras,
          visualInspections: [newRecord, ...prev.visualInspections],
          alerts: nextAlerts,
        };
      });
    },
    []
  );

  const toggleBatchIsolation = useCallback((batchId: string, reason?: string) => {
    setState((prev) => {
      const ts = formatNowTimestamp();
      const target = prev.batches.find((b) => b.id === batchId);
      if (!target) return prev;
      const isolating = !target.isolated;

      const nextBatches = prev.batches.map((b) => {
        if (b.id !== batchId) return b;
        return {
          ...b,
          isolated: isolating,
          contaminationStatus: isolating
            ? ('Isolated' as const)
            : b.finalInspectionResult === 'Confirmed by human inspection'
              ? ('Critical' as const)
              : b.finalInspectionResult === 'Normal appearance'
                ? ('Normal' as const)
                : ('Under Inspection' as const),
          correctiveActions: isolating
            ? reason || 'Isolated from normal production tracking; awaiting quarantine handling. Record preserved.'
            : 'Released back to standard tracking after operator review.',
          inspectionHistory: [
            {
              id: `iso-${Date.now()}`,
              timestamp: ts,
              inspector: 'Facility Administrator',
              abnormality: b.detectedAbnormalities[0] ?? 'None',
              verdict: b.finalInspectionResult,
              notes: isolating
                ? 'Batch placed in ISOLATED quarantine tracking. Record retained for audit.'
                : 'Batch released from isolation by administrator.',
              correctiveAction: isolating
                ? 'Prevent harvest mixing; sanitize rack after removal.'
                : 'Resume standard environmental monitoring.',
            },
            ...b.inspectionHistory,
          ],
        };
      });

      const isoAlert: SystemAlert = {
        id: `alt-iso-${Date.now()}`,
        level: isolating ? 'WARNING' : 'INFO',
        category: 'Hygiene',
        timestamp: ts,
        title: isolating
          ? `Batch ${batchId} Isolated from Production`
          : `Batch ${batchId} Released from Isolation`,
        description: isolating
          ? `${target.name} has been isolated from normal production tracking. All batch records remain preserved for traceability.`
          : `${target.name} returned to active tracking by administrator.`,
        affectedEquipment: `Cultivation Rack ${target.rackIndex + 1}`,
        affectedBatchId: batchId,
        highlightTarget3D: `rack-${target.rackIndex}` as SystemAlert['highlightTarget3D'],
        recommendedAction: isolating
          ? 'Keep isolated blocks sealed when removing from chamber; sanitize rack afterward.'
          : 'Continue scheduled visual checks.',
        acknowledged: false,
        resolved: !isolating,
      };

      return {
        ...prev,
        batches: nextBatches,
        alerts: [isoAlert, ...prev.alerts],
      };
    });
  }, []);

  const createCultivationBatch = useCallback(
    (params: {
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
    }) => {
      setState((prev) => {
        if (!isTrayIndex(params.rackIndex, prev.viewport.chamberModel)) return prev;
        const nextNum = prev.batches.length + 1;
        const id = `UHB-2026-${String(nextNum).padStart(2, '0')}`;
        const profile = prev.speciesProfiles[params.speciesId];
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
          inspectionNotes: 'Newly inoculated batch logged into chamber tracking.',
          correctiveActions: 'Monitor incubation temperature and maintain positive HEPA pressure.',
          finalInspectionResult: 'Normal appearance',
          inspectionHistory: [
            {
              id: `bi-init-${Date.now()}`,
              timestamp: formatNowTimestamp(),
              inspector: 'Facility Administrator',
              abnormality: 'None',
              verdict: 'Normal appearance',
              notes: `Prepared with ${params.substrateType} (${params.pasteurizationStatus}).`,
              correctiveAction: 'Begin colonization monitoring.',
            },
          ],
          waterUsedLiters: round1(params.substrateQuantityKg * 0.45),
        };
        return {
          ...prev,
          activeBatchId: id,
          selectedSpeciesId: params.speciesId,
          batches: [newBatch, ...prev.batches],
        };
      });
    },
    []
  );

  const logSubstrateResource = useCallback(
    (params: {
      batchId: string;
      substrateType: string;
      substrateKg: number;
      supplementType: string;
      supplementKg: number;
      moistureTargetPct: number;
      protocolNote: string;
    }) => {
      setState((prev) => {
        const entry = {
          id: `sup-${Date.now()}`,
          date: new Date().toISOString().slice(0, 10),
          ...params,
        };
        const nextBatches = prev.batches.map((b) =>
          b.id === params.batchId
            ? {
                ...b,
                substrateType: params.substrateType,
                substrateQuantityKg: round1(b.substrateQuantityKg + params.substrateKg),
                supplementType: params.supplementType,
                supplementQuantityKg: round1(b.supplementQuantityKg + params.supplementKg),
                substrateMoisturePct: params.moistureTargetPct,
              }
            : b
        );
        return {
          ...prev,
          batches: nextBatches,
          supplementLogs: [entry, ...prev.supplementLogs],
        };
      });
    },
    []
  );

  const harvestBatch = useCallback(
    (batchId: string, qualityGrade: 'Grade A' | 'Grade B' | 'Diverted / Inspected' = 'Grade A') => {
      setState((prev) => {
        const batch = prev.batches.find((b) => b.id === batchId);
        if (!batch || batch.isolated || batch.harvested) return prev;
        const profile = prev.speciesProfiles[batch.speciesId];
        const actualYield = computeDeterministicHarvestWeight(batch);
        const drySubstrate = Math.max(1, batch.substrateQuantityKg * (1 - batch.substrateMoisturePct / 100));
        const bioEff = calculateBiologicalEfficiency(actualYield, drySubstrate);
        const existingFlushes = prev.harvestRecords.filter((h) => h.batchId === batchId).length;

        const record = {
          id: `harv-${Date.now()}`,
          date: new Date().toISOString().slice(0, 10),
          batchId,
          speciesName: profile.commonName,
          flushNumber: existingFlushes + 1,
          weightKg: actualYield,
          biologicalEfficiencyPct: bioEff,
          qualityGrade,
          notes: `Harvested at ${batch.growthProgress}% lifecycle progress. Post-harvest rack wipe recommended.`,
        };

        const nextBatches = prev.batches.map((b) =>
          b.id === batchId
            ? {
                ...b,
                growthProgress: 100,
                stage: 7 as GrowthStageId,
                harvested: true,
                harvestedYieldKg: round1(b.harvestedYieldKg + actualYield),
              }
            : b
        );

        return {
          ...prev,
          batches: nextBatches,
          harvestRecords: [record, ...prev.harvestRecords],
        };
      });
    },
    []
  );

  const acknowledgeAlert = useCallback(
    (alertId: string) => {
      if (backendActiveRef.current) {
        dispatchBackend(() => eco.ackAlert(alertId));
        return;
      }
      setState((prev) => ({
        ...prev,
        alerts: prev.alerts.map((a) =>
          a.id === alertId ? { ...a, acknowledged: true, acknowledgedAt: formatNowTimestamp() } : a
        ),
      }));
    },
    [dispatchBackend, eco]
  );

  const resolveAlert = useCallback(
    (alertId: string, note: string) => {
      if (backendActiveRef.current) {
        dispatchBackend(() => eco.resolveAlert(alertId, note));
        return;
      }
      setState((prev) => ({
        ...prev,
        alerts: prev.alerts.map((a) =>
          a.id === alertId && !a.id.startsWith('rule-')
            ? {
                ...a,
                acknowledged: true,
                acknowledgedAt: a.acknowledgedAt ?? formatNowTimestamp(),
                resolved: true,
                resolvedAt: formatNowTimestamp(),
                resolutionNote: note || 'Resolved by operator.',
              }
            : a
        ),
      }));
    },
    [dispatchBackend, eco]
  );

  const updateStageThreshold = useCallback(
    (speciesId: SpeciesId, stageId: GrowthStageId, patch: Partial<StageEnvironmentTarget>) => {
      setState((prev) => {
        const profile = prev.speciesProfiles[speciesId];
        const nextStages = profile.stages.map((s) =>
          s.stage === stageId ? { ...s, ...patch } : s
        );
        return {
          ...prev,
          speciesProfiles: {
            ...prev.speciesProfiles,
            [speciesId]: { ...profile, stages: nextStages },
          },
        };
      });
    },
    []
  );

  const updateViewport = useCallback((patch: Partial<ViewportOptions>) => {
    setLocalViewport((prev) => ({ ...prev, ...patch }));
    setState((prev) => ({
      ...prev,
      viewport: { ...prev.viewport, ...patch },
    }));
  }, []);

  const setCameraPreset = useCallback((cameraPreset: CameraPreset) => {
    setLocalViewport((prev) => ({ ...prev, cameraPreset }));
    setState((prev) => ({
      ...prev,
      viewport: { ...prev.viewport, cameraPreset },
    }));
  }, []);

  const updateDeviceConfig = useCallback((patch: Partial<SimulationState['deviceConfig']>) => {
    setState((prev) => ({
      ...prev,
      deviceConfig: { ...prev.deviceConfig, ...patch },
    }));
  }, []);

  const resetAllSimulationData = useCallback(() => {
    if (backendActiveRef.current) {
      dispatchBackend(() => eco.runScenario('nominal'));
      return;
    }
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Ignore
    }
    setState(createInitialSimulationState());
  }, [dispatchBackend, eco]);

  const runExtendedScenario = useCallback(
    async (scenario: DemoScenarioId | 'humidity_low' | 'co2_spike' | 'temp_high') => {
      await eco.runScenario(scenario);
    },
    [eco]
  );

  const value = useMemo<ChamberContextValue>(
    () => ({
      state: effectiveState,
      activeBatch,
      activeStageTarget,
      shelfReadings,
      overallHygieneStatus: riskEval.overallHygieneStatus,
      riskFactors: riskEval.riskFactors,
      setActiveNav,
      setUserRole,
      setChamberModel,
      setOperatingMode,
      setAmbientProfile,
      applyDemoScenario,
      setAgentEnabled,
      logAgentEvent,
      setSelectedSpecies,
      setActiveBatch,
      togglePlayGrowth,
      setGrowthSpeed,
      setBatchProgress,
      resetActiveBatchGrowth,
      updateControls,
      updateEnvironmentDirect,
      refillWaterTank,
      refillFeedingPan,
      triggerTraySprayOnce,
      toggleDoor,
      triggerUnauthorizedDoorEvent,
      simulateHepaCondition,
      toggleCleaningTask,
      addSanitizationRecord,
      recordVisualInspection,
      toggleBatchIsolation,
      createCultivationBatch,
      logSubstrateResource,
      harvestBatch,
      acknowledgeAlert,
      resolveAlert,
      updateStageThreshold,
      updateViewport,
      setCameraPreset,
      updateDeviceConfig,
      resetAllSimulationData,
      ecosystemSnapshot: eco.snapshot,
      wsConnected: eco.wsConnected,
      backendConnected: eco.backendConnected,
      auth: eco.auth,
      syncError,
      clearSyncError: () => setSyncError(null),
      login: eco.login,
      logout: eco.logout,
      runAiAnalysis: (trigger: string) => eco.runAiAnalysis(trigger, true),
      runExtendedScenario,
    }),
    [
      effectiveState,
      activeBatch,
      activeStageTarget,
      shelfReadings,
      riskEval,
      eco.snapshot,
      eco.wsConnected,
      eco.backendConnected,
      eco.auth,
      eco.login,
      eco.logout,
      eco.runAiAnalysis,
      syncError,
      runExtendedScenario,
      setActiveNav,
      setUserRole,
      setChamberModel,
      setOperatingMode,
      setAmbientProfile,
      applyDemoScenario,
      setAgentEnabled,
      logAgentEvent,
      setSelectedSpecies,
      setActiveBatch,
      togglePlayGrowth,
      setGrowthSpeed,
      setBatchProgress,
      resetActiveBatchGrowth,
      updateControls,
      updateEnvironmentDirect,
      refillWaterTank,
      refillFeedingPan,
      triggerTraySprayOnce,
      toggleDoor,
      triggerUnauthorizedDoorEvent,
      simulateHepaCondition,
      toggleCleaningTask,
      addSanitizationRecord,
      recordVisualInspection,
      toggleBatchIsolation,
      createCultivationBatch,
      logSubstrateResource,
      harvestBatch,
      acknowledgeAlert,
      resolveAlert,
      updateStageThreshold,
      updateViewport,
      setCameraPreset,
      updateDeviceConfig,
      resetAllSimulationData,
    ]
  );

  return <ChamberContext.Provider value={value}>{children}</ChamberContext.Provider>;
}

export function useChamber(): ChamberContextValue {
  const ctx = useContext(ChamberContext);
  if (!ctx) throw new Error('useChamber must be used within ChamberProvider');
  return ctx;
}
