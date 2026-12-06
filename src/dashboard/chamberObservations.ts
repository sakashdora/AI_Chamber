import { useEffect, useRef, useState } from 'react';
import type { ChamberModelId, EcosystemSnapshot, EquipmentControls, ShelfLevelReading } from '../types/chamber';

export type TrayMetric = 'humidityPct' | 'temperatureC' | 'co2Ppm' | 'airflowMs';

interface SceneTarget {
  objectId: string;
  objectIndex?: number;
  compactObjectId?: string;
  clientObjectId?: string;
}

interface EquipmentDescription extends SceneTarget {
  label: string;
  metric?: 'humidity' | 'temperature' | 'co2';
}

export const EQUIPMENT = {
  ultrasonicHumidifierOn: { label: 'Ultrasonic humidifier', objectId: 'ultrasonic-humidifier', metric: 'humidity' },
  humidifierOn: { label: 'Humidifier', objectId: 'ultrasonic-humidifier', metric: 'humidity' },
  heatingOn: { label: 'Heating', objectId: 'heating-cooling-lights', metric: 'temperature' },
  coolingOn: { label: 'Cooling', objectId: 'heating-cooling-lights', objectIndex: 1, metric: 'temperature' },
  exhaustFanOn: { label: 'Exhaust fan', objectId: 'filtered-exhaust', metric: 'co2' },
  hepaBlowerOn: { label: 'HEPA supply fan', objectId: 'h14-inlet-ahu', compactObjectId: 'poly-hepa-module', metric: 'co2' },
  circulationFansOn: { label: 'Circulation fans', objectId: 'circulation-fan', metric: 'co2' },
  mistingOn: { label: 'High-rate misting', objectId: 'ultrasonic-humidifier', metric: 'humidity' },
  sprinklerOn: { label: 'Sprinklers', objectId: 'overhead-sprinkler', compactObjectId: 'overhead-sprinkler', metric: 'humidity' },
  lightingOn: { label: 'White grow lights', objectId: 'white-grow-light' },
  redLightOn: { label: 'Red grow lights', objectId: 'red-grow-light' },
  uvAirSterilizerOn: { label: 'UV-C air inlet', objectId: 'uv-air-sterilizer' },
  uvCavitySanitizeOn: { label: 'Cavity UV-C', objectId: 'uv-cavity-sanitize' },
  feedingPumpOn: { label: 'Feeding pump', objectId: 'feeding-pan' },
} satisfies Partial<Record<keyof EquipmentControls, EquipmentDescription>>;

type EquipmentKey = keyof typeof EQUIPMENT;
const equipmentKeys = Object.keys(EQUIPMENT) as EquipmentKey[];
const doorTarget = { objectId: 'door-left', compactObjectId: 'poly-door', clientObjectId: 'door-4x3' };
const traySprayTarget = { objectId: 'tray-spray-bar' };

export function equipmentDescription(key: string): EquipmentDescription | undefined {
  return Object.hasOwn(EQUIPMENT, key) ? EQUIPMENT[key as EquipmentKey] : undefined;
}

export function sceneTarget(target: SceneTarget, model: ChamberModelId) {
  const objectId = model === 'compact_polycarbonate' ? target.compactObjectId :
    model === 'client_4x3_2ft' ? target.clientObjectId ?? target.objectId : target.objectId;
  return objectId ? { objectId, objectIndex: target.objectIndex } : undefined;
}

export interface LiveEquipmentChange {
  id: string;
  at: string;
  label: string;
  from: string;
  to: string;
  target: ReturnType<typeof sceneTarget>;
  aiReference?: string;
}

export interface TraySample {
  at: number;
  readings: ShelfLevelReading[];
}

export function actionReference(id: string) {
  return `A-${id.slice(-5).toUpperCase()}`;
}

export function readEquipmentChanges(previous: EcosystemSnapshot, current: EcosystemSnapshot): LiveEquipmentChange[] {
  const before = previous.simulationState;
  const after = current.simulationState;
  if (before.operatingMode !== after.operatingMode || before.viewport.chamberModel !== after.viewport.chamberModel) return [];

  const priorAcks = new Set(previous.commandHistory.filter((entry) => entry.status === 'ACKED').map((entry) => entry.id));
  const newAcks = current.commandHistory.filter((entry) =>
    entry.sourceMode === after.operatingMode && entry.status === 'ACKED' && !priorAcks.has(entry.id)
  );
  const changes: LiveEquipmentChange[] = [];
  for (const key of equipmentKeys) {
    if (before.controls[key] === after.controls[key]) continue;
    const equipment = EQUIPMENT[key];
    const ack = newAcks.find((entry) => entry.requestedPatch[key] === after.controls[key]);
    const decision = ack && current.aiDecisionLogs.find((entry) => entry.commandId === ack.id);
    changes.push({
      id: `${current.serverTimestamp}:${key}`,
      at: current.serverTimestamp,
      label: equipment.label,
      from: before.controls[key] ? 'On' : 'Off',
      to: after.controls[key] ? 'On' : 'Off',
      target: sceneTarget(equipment, after.viewport.chamberModel),
      aiReference: decision && actionReference(decision.id),
    });
  }
  if (before.hygiene.doorOpen !== after.hygiene.doorOpen) {
    changes.unshift({
      id: `${current.serverTimestamp}:door`, at: current.serverTimestamp, label: 'Chamber door',
      from: before.hygiene.doorOpen ? 'Open' : 'Sealed', to: after.hygiene.doorOpen ? 'Open' : 'Sealed',
      target: sceneTarget(doorTarget, after.viewport.chamberModel),
    });
  }
  if (before.environment.sprayOnceActive !== after.environment.sprayOnceActive) {
    changes.unshift({
      id: `${current.serverTimestamp}:tray-spray`, at: current.serverTimestamp, label: 'Tray spray',
      from: before.environment.sprayOnceActive ? 'Active' : 'Idle', to: after.environment.sprayOnceActive ? 'Active' : 'Idle',
      target: sceneTarget(traySprayTarget, after.viewport.chamberModel),
    });
  }
  return changes;
}

interface ObservationBuffer {
  context: string;
  changes: LiveEquipmentChange[];
  samples: TraySample[];
}

const EMPTY: ObservationBuffer = { context: '', changes: [], samples: [] };

export function useChamberObservations(snapshot: EcosystemSnapshot | null, connected: boolean): ObservationBuffer {
  const previous = useRef<EcosystemSnapshot | null>(null);
  const [observed, setObserved] = useState(EMPTY);
  const state = snapshot?.simulationState;
  const context = state ? `${state.operatingMode}:${state.viewport.chamberModel}` : '';

  useEffect(() => {
    if (!snapshot || !connected || snapshot.dataSourceTag === 'OFFLINE_LAST_KNOWN') {
      previous.current = null;
      return;
    }
    if (previous.current && snapshot.serverTimestamp < previous.current.serverTimestamp) return;
    const changes = previous.current ? readEquipmentChanges(previous.current, snapshot) : [];
    previous.current = snapshot;
    const sampleTime = snapshot.dataSourceTag === 'LIVE_DEVICE'
      ? snapshot.hardwareStatus.lastValidPacketAt : snapshot.serverTimestamp;
    const at = sampleTime ? Date.parse(sampleTime) : NaN;

    setObserved((buffer) => {
      const current = buffer.context === context ? buffer : { ...EMPTY, context };
      const elapsed = at - (current.samples.at(-1)?.at ?? 0);
      const minimumInterval = snapshot.dataSourceTag === 'SIMULATED' ? 2800 : 1;
      const samples = Number.isFinite(at) && elapsed >= minimumInterval
        ? [...current.samples.slice(-59), { at, readings: snapshot.shelfReadings }]
        : current.samples;
      if (!changes.length && samples === current.samples) return current;
      return { context, changes: [...changes, ...current.changes].slice(0, 12), samples };
    });
  }, [snapshot, connected, context]);

  return observed.context === context ? observed : EMPTY;
}
