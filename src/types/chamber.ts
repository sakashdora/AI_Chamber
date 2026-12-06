export type NavSection =
  | 'home'
  | 'about'
  | 'chamber3d'
  | 'technology'
  | 'products'
  | 'contact'
  | 'overview'
  | 'growth'
  | 'batches'
  | 'environment'
  | 'sensors'
  | 'resources'
  | 'contamination'
  | 'harvest'
  | 'alerts'
  | 'settings';

export type ChamberModelId = 'industrial_1642l' | 'compact_polycarbonate' | 'client_4x3_2ft';

export type AmbientProfileId = 'cleanroom_ac' | 'pilot_shed';

export type DemoScenarioId = 'nominal' | 'door_breach' | 'hepa_degraded' | 'water_low';

export type UserRole = 'administrator' | 'operator';

export type SpeciesId = 'ganoderma' | 'oyster' | 'trametes';

export type GrowthStageId = 1 | 2 | 3 | 4 | 5 | 6 | 7;

export interface StageEnvironmentTarget {
  stage: GrowthStageId;
  name: string;
  shortName: string;
  zone: 'Zone A' | 'Zone B' | 'Zone C' | 'Zone D';
  description: string;
  progressRange: [number, number]; // [start%, end%]
  tempTarget: number;
  tempMin: number;
  tempMax: number;
  humidityTarget: number;
  humidityMin: number;
  humidityMax: number;
  co2Target: number;
  co2Max: number;
  airflowM3h: number;
  pressureDiffMinPa: number;
  lightLux: number;
}

export interface SpeciesProfile {
  id: SpeciesId;
  commonName: string;
  scientificName: string;
  roleLabel: string;
  workflowKind?: 'mycelium_leather' | 'fruiting_mushroom';
  trialRationale: string;
  trialCaution: string;
  cycleDays: number;
  typicalYieldPerBlockKg: number;
  recommendedSubstrates: string[];
  stages: StageEnvironmentTarget[];
}

export type OperatingMode = 'simulation' | 'real_device';

export type ContaminationStatus =
  | 'Normal'
  | 'Warning'
  | 'Critical'
  | 'Under Inspection'
  | 'Isolated';

export type InspectionVerdict =
  | 'Normal appearance'
  | 'Potential contamination'
  | 'Requires manual inspection'
  | 'Confirmed by human inspection';

export type VisualIndicatorType =
  | 'None'
  | 'Green mold-like patches'
  | 'Black or unusual discoloration'
  | 'Abnormal substrate growth'
  | 'Unusual fungal formations'
  | 'Suspicious sheet surface texture';

export interface ShelfLevelReading {
  level: 1 | 2 | 3 | 4 | 5; // 1 = Bottom, 4/5 = Top
  label: string;
  temperatureC: number;
  humidityPct: number;
  co2Ppm: number;
  airflowMs: number;
  sensorIds: string;
}

export interface GrowthCurvePoint {
  day: number;
  phase: 'Lag' | 'Log' | 'Stationary';
  colonizationPct: number;
  biomassIndex: number;
}

export interface EnvironmentState {
  temperature: number; // °C
  humidity: number; // % RH
  co2: number; // ppm
  airflowM3h: number; // m³/h
  airChangesPerHour: number; // ACH
  airflowUniformityPct: number; // % uniformity across shelves
  airSterilized: boolean; // UV-C + HEPA inlet sterilization active
  pressureDiffPa: number; // Pa (positive pressure inside chamber)
  hepaFilterDpPa: number; // Pa (HEPA filter differential pressure drop)
  esp32VentState: 'MAINTAINING' | 'PURGING_CO2' | 'MANUAL';
  substrateMoisture: number; // %
  nitrogenMgKg: number; // Substrate N (mg/kg)
  phosphorusMgKg: number; // Substrate P (mg/kg)
  potassiumMgKg: number; // Substrate K (mg/kg)
  substratePh: number; // pH (5.0 - 7.5)
  waterTankLevelPct: number; // %
  waterConsumedLiters: number; // total L
  ultrasonicMistOutputMlHr: number; // mL/hr piezo fog output
  feedingPanLevelPct: number; // % nutrient/hydration feeding pan
  feedingValveOpen: boolean;
  sprayOnceActive: boolean;
  sprayOnceRemainingSec: number;
  sprayCyclesCompleted: number;
  sprayAgentMode: 'spirit_ipa' | 'hydration_mist';
  sprinklerFlowLpm: number;
  lightLux: number;
  hepaEfficiencyPct: number; // 0-100%
  hepaHoursUsed: number;
  hepaMaxHours: number;
  hepaStatus: 'Nominal' | 'Service Due' | 'Degraded' | 'Failed';
  inletCondition: 'Clean' | 'Dust Buildup' | 'Restricted';
  exhaustCondition: 'Clear' | 'Partial Restriction';
}

export interface EquipmentControls {
  coolingOn: boolean;
  heatingOn: boolean;
  tempSetpoint: number;
  humidifierOn: boolean;
  ultrasonicHumidifierOn: boolean;
  sprinklerOn: boolean;
  mistingOn: boolean;
  humidityTarget: number;
  co2TargetPpm: number;
  freshAirInletPct: number; // 0-100%
  exhaustFanOn: boolean;
  circulationFansOn: boolean;
  circulationFanSpeedPct: number; // 0-100%
  lightingOn: boolean;
  redLightOn: boolean;
  uvAirSterilizerOn: boolean;
  uvCavitySanitizeOn: boolean;
  lightingScheduleEnabled: boolean;
  lightingStartHour: number; // 0-23
  lightingEndHour: number; // 0-23
  hepaBlowerOn: boolean;
  feedingPumpOn: boolean;
  co2DosingEnabled: boolean;
  autoControlEnabled: boolean;
  audibleAlarmEnabled: boolean;
  alarmMuted: boolean;
}

export interface DataLogEntry {
  id: string;
  timestamp: string;
  tempC: number;
  rhPct: number;
  co2Ppm: number;
  chamberDpPa: number;
  hepaDpPa: number;
  airflowM3h: number;
  doorOpen: boolean;
  waterPct: number;
  lightingOn: boolean;
  esp32State: EnvironmentState['esp32VentState'];
}

export interface DoorEvent {
  id: string;
  timestamp: string;
  action: 'Opened' | 'Closed' | 'Unauthorized Access';
  operator: string;
  durationSec?: number;
  authorized: boolean;
  note: string;
}

export interface HygieneState {
  doorOpen: boolean;
  doorOpenSinceSec: number;
  doorOpenAlertThresholdSec: number;
  lastDoorEventAt: string;
  unauthorizedAccessCount: number;
  doorEvents: DoorEvent[];
  lastSurfaceSanitization: string;
  lastEquipmentSanitization: string;
  lastFilterInspection: string;
  nextFilterInspectionDue: string;
  cleaningChecklist: CleaningTask[];
  sanitizationLogs: SanitizationRecord[];
}

export interface CleaningTask {
  id: string;
  frequency: 'Daily' | 'Weekly' | 'Filter Schedule';
  title: string;
  area: string;
  completed: boolean;
  completedBy?: string;
  completedAt?: string;
}

export interface SanitizationRecord {
  id: string;
  timestamp: string;
  target: string;
  agent: string;
  operator: string;
  category: 'Surface' | 'Equipment' | 'Door & Airlock' | 'Filter';
  verified: boolean;
}

export interface VisualInspectionRecord {
  id: string;
  timestamp: string;
  cameraId: string;
  batchId: string;
  rackLabel: string;
  indicator: VisualIndicatorType;
  verdict: InspectionVerdict;
  source: 'Simulated IP Camera Feed (Manual Review)' | 'Operator Direct Inspection';
  inspectorName: string;
  notes: string;
  confirmedByHuman: boolean;
}

export interface CameraFeedInfo {
  id: string;
  name: string;
  location: string;
  targetRacks: string;
  linkedBatchId: string;
  status: 'Simulated Feed Active' | 'External RTSP Unconnected';
  detectedVisualCue: VisualIndicatorType;
  verdict: InspectionVerdict;
  lastReviewedAt: string;
}

export interface BatchInspectionEntry {
  id: string;
  timestamp: string;
  inspector: string;
  abnormality: VisualIndicatorType;
  verdict: InspectionVerdict;
  notes: string;
  correctiveAction: string;
}

export interface CultivationBatch {
  id: string;
  name: string;
  speciesId: SpeciesId;
  rackIndex: number; // Zero-based tray index. -1 means unassigned.
  blockCount: number;
  cultivationDate: string;
  substrateType: string;
  substrateQuantityKg: number;
  substrateMoisturePct: number;
  supplementType: string;
  supplementQuantityKg: number;
  pasteurizationStatus: 'Pasteurized (72°C / 2h)' | 'Sterilized (121°C / 90m)' | 'Pending Verification';
  growthProgress: number; // 0..100
  stage: GrowthStageId;
  estimatedYieldKg: number;
  harvestedYieldKg: number;
  harvested: boolean;
  contaminationStatus: ContaminationStatus;
  isolated: boolean;
  detectedAbnormalities: VisualIndicatorType[];
  inspectionNotes: string;
  correctiveActions: string;
  finalInspectionResult: InspectionVerdict;
  inspectionHistory: BatchInspectionEntry[];
  waterUsedLiters: number;
}

export interface SupplementLog {
  id: string;
  date: string;
  batchId: string;
  substrateType: string;
  substrateKg: number;
  supplementType: string;
  supplementKg: number;
  moistureTargetPct: number;
  protocolNote: string;
}

export interface HarvestRecord {
  id: string;
  date: string;
  batchId: string;
  speciesName: string;
  flushNumber: number;
  weightKg: number;
  biologicalEfficiencyPct: number;
  qualityGrade: 'Grade A' | 'Grade B' | 'Diverted / Inspected';
  finishingTreatment?: string;
  thicknessMm?: number;
  notes: string;
}

export type AlertLevel = 'INFO' | 'WARNING' | 'CRITICAL';

export interface SystemAlert {
  id: string;
  level: AlertLevel;
  category: 'Environment' | 'Hygiene' | 'Filtration' | 'Visual Inspection' | 'Maintenance';
  timestamp: string;
  title: string;
  description: string;
  affectedEquipment: string;
  affectedBatchId?: string;
  highlightTarget3D?:
    | 'hepa'
    | 'door'
    | 'hvac'
    | 'humidifier'
    | 'exhaust'
    | 'camera'
    | 'electrical'
    | 'plenum'
    | 'rack-0'
    | 'rack-1'
    | 'rack-2'
    | 'rack-3'
    | 'rack-4';
  recommendedAction: string;
  acknowledged: boolean;
  acknowledgedAt?: string;
  resolved: boolean;
  resolvedAt?: string;
  resolutionNote?: string;
  ruleKey?: string;
}

export interface TelemetryPoint {
  time: string;
  timestamp?: string;
  temperature: number;
  humidity: number;
  co2: number;
  pressureDiffPa: number;
  waterLiters: number;
}

export type CameraPreset =
  | 'isometric'
  | 'front'
  | 'back'
  | 'side'
  | 'top'
  | 'interior'
  | 'rack_closeup'
  | 'hepa_unit'
  | 'door_airlock'
  | 'tech_bay';

export interface ViewportOptions {
  chamberModel: ChamberModelId;
  cameraPreset: CameraPreset;
  cutawayMode: boolean;
  explodedMode: boolean;
  showAirflow: boolean;
  showSensors: boolean;
  showCameras: boolean;
  showCallouts: boolean;
  showContaminationOverlay: boolean;
  selectedObject3D: {
    type: 'block' | 'equipment';
    id: string;
    label: string;
    batchId?: string;
    trayLevel?: number;
    details: string;
  } | null;
}

export interface SimulationState {
  activeNav: NavSection;
  userRole: UserRole;
  operatingMode: OperatingMode;
  ambientProfile: AmbientProfileId;
  selectedSpeciesId: SpeciesId;
  speciesProfiles: Record<SpeciesId, SpeciesProfile>;
  activeBatchId: string;
  isPlayingGrowth: boolean;
  growthSpeed: number;
  simTimeSec: number;
  environment: EnvironmentState;
  controls: EquipmentControls;
  hygiene: HygieneState;
  cameras: CameraFeedInfo[];
  visualInspections: VisualInspectionRecord[];
  batches: CultivationBatch[];
  supplementLogs: SupplementLog[];
  harvestRecords: HarvestRecord[];
  alerts: SystemAlert[];
  telemetryHistory: TelemetryPoint[];
  dataLogger: DataLogEntry[];
  agent: {
    enabled: boolean;
    decisionKey: string;
    anomalyRun: number;
    journal: AgentEvent[];
  };
  viewport: ViewportOptions;
  deviceConfig: {
    protocol: 'MQTT' | 'WebSocket' | 'REST Polling';
    endpointUrl: string;
    controllerType: 'Siemens S7-1200 PLC' | 'Schneider Modicon PLC' | 'ESP32-S3' | 'Raspberry Pi 4/5';
    connected: boolean;
    lastHeartbeat: string | null;
  };
}

export interface AgentEvent {
  id: string;
  timestamp: string;
  kind: 'control' | 'alert' | 'scenario' | 'operator' | 'report';
  title: string;
  detail: string;
}

export type AiProviderId = 'groq' | 'local_deterministic';

export interface AiProviderStatus {
  id: AiProviderId;
  label: string;
  configured: boolean;
  model: string;
  endpointConfigured: boolean;
  lastLatencyMs: number | null;
  lastError: string | null;
}

export interface AiProposedAction {
  actuator: keyof EquipmentControls | 'spray_once';
  targetValue: boolean | number | string;
  reason: string;
}

export interface AiDecisionLogEntry {
  id: string;
  timestamp: string;
  inputTimestamp?: string;
  commandId?: string;
  source: 'SIMULATED' | 'LIVE_DEVICE';
  provider: AiProviderId;
  model: string;
  batchId: string;
  stageNumber: GrowthStageId;
  stageName: string;
  inputReadings: {
    temperature: number;
    humidity: number;
    co2: number;
    pressureDiffPa: number;
    hepaFilterDpPa: number;
    substrateMoisture: number;
    substratePh: number;
    waterTankLevelPct: number;
    feedingPanLevelPct: number;
    doorOpen: boolean;
  };
  targetRanges: {
    tempTarget: number;
    tempMin: number;
    tempMax: number;
    humidityTarget: number;
    humidityMin: number;
    humidityMax: number;
    co2Target: number;
    co2Max: number;
    pressureDiffMinPa: number;
  };
  riskLevel: 'LOW' | 'MODERATE' | 'HIGH' | 'CRITICAL';
  recommendation: string;
  explanation: string;
  confidence: number;
  evidence: string[];
  actionRequested: AiProposedAction | null;
  safetyStatus: 'PENDING' | 'APPROVED' | 'BLOCKED' | 'ADVISORY_ONLY';
  safetyReason: string;
  hardwareAck: 'PENDING' | 'SIMULATED_ACK' | 'HARDWARE_ACKED' | 'REJECTED' | 'TIMEOUT' | 'NOT_APPLICABLE';
  hardwareAckMessage: string;
  observedResult: string;
}

export type CommandExecutionStatus = 'PENDING' | 'SENT' | 'ACKED' | 'REJECTED' | 'TIMEOUT';

export interface CommandHistoryEntry {
  id: string;
  timestamp: string;
  actor: string;
  role: UserRole | 'ai_engine' | 'safety_engine' | 'system';
  sourceMode: OperatingMode;
  actuator: string;
  requestedPatch: Record<string, unknown>;
  reason: string;
  safetyApproved: boolean;
  safetyNote: string;
  status: CommandExecutionStatus;
  ackTimestamp: string | null;
  ackDetail: string;
}

export interface NutrientInventoryItem {
  id: string;
  name: string;
  category: 'Carbon/Lignin' | 'Nitrogen Supplement' | 'Mineral Buffer' | 'Hydration/Sanitizer';
  quantity: number;
  unit: 'kg' | 'L' | 'g' | 'mL';
  minThreshold: number;
  lotNumber: string;
  lastUpdated: string;
  notes: string;
}

export interface FeedingHistoryEntry {
  id: string;
  timestamp: string;
  batchId: string;
  nutrientId: string;
  nutrientName: string;
  quantity: number;
  unit: 'kg' | 'L' | 'g' | 'mL';
  mode: 'SIMULATED_DISPENSE' | 'HUMAN_APPROVED_COMMAND';
  approvedBy: string;
  safetyInterlockChecked: boolean;
  hardwareAck: string;
  substratePhBefore: number;
  substrateMoistureBefore: number;
  notes: string;
}

export interface FeedingScheduleItem {
  id: string;
  batchId: string;
  stageNumber: GrowthStageId;
  nutrientName: string;
  recommendedQty: number;
  unit: 'kg' | 'L' | 'g' | 'mL';
  intervalHours: number;
  status: 'Due' | 'Scheduled' | 'Completed' | 'On Hold';
  rationale: string;
}

export interface SensorDeviceRecord {
  id: string;
  name: string;
  model: string;
  interfaceBus: string;
  metrics: string[];
  calibrationOffset: string;
  lastCalibrated: string;
  health: 'ONLINE' | 'SIMULATED' | 'DEGRADED' | 'OFFLINE';
  lastReadingAt: string | null;
  errorMessage: string | null;
}

export interface ActuatorDeviceRecord {
  id: string;
  name: string;
  controlKey: keyof EquipmentControls | 'sprayOnceActive';
  interfaceChannel: string;
  interlocks: string[];
  currentState: string;
  health: 'ONLINE' | 'SIMULATED' | 'OFFLINE' | 'INTERLOCKED';
  lastCommandAt: string | null;
  lastAckAt: string | null;
}

export interface HardwareStatusSummary {
  mode: OperatingMode;
  adapterName: string;
  controllerId: string;
  controllerType: SimulationState['deviceConfig']['controllerType'];
  protocol: string;
  connectionStatus: 'SIMULATED' | 'ONLINE' | 'STALE' | 'OFFLINE';
  lastHeartbeatAt: string | null;
  lastValidPacketAt: string | null;
  offlineReason: string | null;
  reconnectAttempts: number;
  piFirmwareVersion: string | null;
  sensors: SensorDeviceRecord[];
  actuators: ActuatorDeviceRecord[];
}

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  actor: string;
  role: string;
  action: string;
  target: string;
  detail: string;
  outcome: 'SUCCESS' | 'BLOCKED' | 'ERROR';
}

export interface EcosystemSnapshot {
  serverTimestamp: string;
  dataSourceTag: 'SIMULATED' | 'LIVE_DEVICE' | 'OFFLINE_LAST_KNOWN';
  emergencyStop: boolean;
  emergencyStopReason: string | null;
  emergencyStopAt: string | null;
  autoAiOrchestration: boolean;
  activeAiProvider: AiProviderId;
  aiProviders: AiProviderStatus[];
  simulationState: SimulationState;
  shelfReadings: ShelfLevelReading[];
  overallHygieneStatus: ContaminationStatus;
  riskFactors: string[];
  anomalyScore: number;
  anomalyCutoff: number;
  anomalyFlagged: boolean;
  anomalyDrivers: Array<{ name: string; score: number }>;
  hardwareStatus: HardwareStatusSummary;
  aiDecisionLogs: AiDecisionLogEntry[];
  commandHistory: CommandHistoryEntry[];
  nutrientInventory: NutrientInventoryItem[];
  feedingHistory: FeedingHistoryEntry[];
  feedingSchedules: FeedingScheduleItem[];
  auditLogs: AuditLogEntry[];
}

export interface AuthSession {
  token: string;
  username: string;
  displayName: string;
  role: UserRole | 'viewer';
  expiresAt: string;
}
