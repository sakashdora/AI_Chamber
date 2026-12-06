import type { AiDecisionLogEntry, CommandHistoryEntry, EcosystemSnapshot, EnvironmentState, EquipmentControls, ShelfLevelReading, SystemAlert } from './chamber';

export type ShowcaseScene = 'humidity' | 'door';

export interface ShowcaseFrame {
  scene: ShowcaseScene;
  elapsed: number;
  timestamp: string;
  environment: EnvironmentState;
  controls: EquipmentControls;
  doorOpen: boolean;
  doorOpenSinceSec: number;
  shelves: ShelfLevelReading[];
  alerts: SystemAlert[];
  decision?: AiDecisionLogEntry;
  command?: CommandHistoryEntry;
  event?: string;
}

export interface ShowcaseScore {
  recoverySeconds: number | null;
  inRangePercent: number;
  waterLiters: number;
  humidifierSeconds: number;
  heatingSeconds: number;
  coolingSeconds: number;
  exhaustSeconds: number;
}

export interface ShowcaseUpdate {
  id: string;
  status: 'running' | 'complete' | 'failed';
  cursor: number;
  frames: ShowcaseFrame[];
  initial?: EcosystemSnapshot;
  scores?: { baseline: ShowcaseScore; ai: ShowcaseScore };
  recipe: { name: string; humidityMin: number; humidityMax: number; steadySeconds: number; windowSeconds: number };
  error?: string;
}
