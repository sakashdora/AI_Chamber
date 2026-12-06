import type { ChamberModelId, CultivationBatch, SimulationState } from '../types/chamber';

export const TRAY_LEVEL_YS_1642 = [0.36, 0.69, 1.02, 1.35];

export function trayCount(model: ChamberModelId) {
  return model === 'industrial_1642l' ? TRAY_LEVEL_YS_1642.length : model === 'client_4x3_2ft' ? 3 : 4;
}

export function isTrayIndex(index: number, model: ChamberModelId) {
  return Number.isInteger(index) && index >= 0 && index < trayCount(model);
}

export function isAssigned(batch: CultivationBatch, model: ChamberModelId) {
  return isTrayIndex(batch.rackIndex, model);
}

export function activeTrayBatch(state: Pick<SimulationState, 'batches' | 'activeBatchId' | 'viewport'>) {
  const assigned = state.batches.filter((batch) => isAssigned(batch, state.viewport.chamberModel));
  return assigned.find((batch) => batch.id === state.activeBatchId) ?? assigned[0] ?? state.batches[0];
}

export function normalizeTrayAssignments(state: SimulationState): SimulationState {
  const batches = state.batches.map((batch) => batch.rackIndex >= TRAY_LEVEL_YS_1642.length
    ? { ...batch, rackIndex: -1 } : batch);
  const active = activeTrayBatch({ ...state, batches });
  if (active?.id === state.activeBatchId) return { ...state, batches };
  return { ...state, batches, activeBatchId: active?.id ?? '', selectedSpeciesId: active?.speciesId ?? state.selectedSpeciesId, isPlayingGrowth: false };
}

export function activeTrayBlockCount(state: Pick<SimulationState, 'batches' | 'viewport'>) {
  return state.batches.reduce((sum, batch) => isAssigned(batch, state.viewport.chamberModel) && !batch.harvested && !batch.isolated
    ? sum + batch.blockCount : sum, 0);
}
