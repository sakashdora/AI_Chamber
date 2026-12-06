import type { SensorReadingPacket } from '../hardware/iotAdapter';
import type { CultivationBatch, SimulationState, StageEnvironmentTarget } from '../types/chamber';
import { automationDecision, forecastChamber } from './automation';
import { ANOMALY_MODEL_VERSION, detectAnomaly } from './chamberModel';

const examples = {
  environment: ['what are current readings', 'temperature humidity carbon dioxide pressure water', 'latest sensor telemetry airflow', 'show climate status today'],
  incident: ['what needs attention', 'why did the agent stop', 'explain anomaly alerts fault door', 'what happened with filter', 'dry run reservoir empty low water', 'check filtration hepa emergency interlock'],
  growth: ['how is the batch growing', 'growth progress harvest estimate', 'show active species and stage', 'ganoderma batch ready', 'cultivation cycle progress recipe'],
  forecast: ['forecast temperature and humidity', 'what happens in thirty seconds', 'predict next chamber values', 'future trend outlook projection', '30 second forecast'],
  vision: ['how does image analysis work', 'analyze camera photos tray coverage', 'segmentation mask green patch', 'detect contamination and mould'],
};
type Intent = keyof typeof examples;
const stopWords = new Set(['a', 'and', 'are', 'can', 'do', 'does', 'how', 'i', 'in', 'is', 'me', 'my', 'of', 'please', 'show', 'the', 'to', 'what', 'with', 'you']);

function tokenize(text: string) {
  const words = text.toLowerCase().replace(/co[₂2]/g, 'carbon dioxide').match(/[a-z0-9]+/g) ?? [];
  return words.filter((word) => !stopWords.has(word));
}

const vocabulary = new Set(Object.values(examples).flatMap((rows) => rows.flatMap(tokenize)));
const classifier = (Object.keys(examples) as Intent[]).map((intent) => {
  const words = examples[intent].flatMap(tokenize);
  const counts = new Map<string, number>();
  for (const word of words) counts.set(word, (counts.get(word) ?? 0) + 1);
  return { intent, counts, total: words.length + vocabulary.size };
});

export function classifyQuestion(question: string): Intent | undefined {
  const words = Array.from(new Set(tokenize(question)))
    .filter((word) => vocabulary.has(word) && classifier.filter(({ counts }) => counts.has(word)).length <= 2);
  if (!words.length) return undefined;
  return classifier
    .map(({ intent, counts, total }) => ({
      intent, score: words.reduce((sum, word) => sum + Math.log(((counts.get(word) ?? 0) + 1) / total), 0),
    }))
    .sort((a, b) => b.score - a.score)[0].intent;
}

export function answerQuestion(
  question: string,
  state: SimulationState,
  batch: CultivationBatch,
  stage: StageEnvironmentTarget,
  livePacket: SensorReadingPacket | null
) {
  const intent = classifyQuestion(question);
  if (!intent) return { answer: 'Ask about current readings, active alerts, batch progress, the 30-second forecast or tray image analysis.', evidence: 'Supported chamber topics' };
  if (intent === 'vision') {
    return {
      answer: 'Open Tray vision and upload a cropped tray photo or select a synthetic sample. The local pixel model estimates pale surface coverage and flags unusual color for manual review. Coverage measures visible surface area.',
      evidence: 'Tray segmentation v1 · synthetic training samples',
    };
  }
  if (state.operatingMode === 'real_device') {
    if (!livePacket) return { answer: 'A current, valid sensor packet is unavailable. Check the device connection in Settings.', evidence: 'Read-only REST gateway' };
    if (intent !== 'environment') {
      return { answer: 'The gateway currently supplies chamber sensors. Batch records, model forecasts and controller alarm history are unavailable from this feed.', evidence: livePacket.deviceId + ' · ' + livePacket.timestamp };
    }
    return {
      answer: livePacket.temperatureC.toFixed(1) + ' °C, ' + livePacket.humidityPct.toFixed(1) + '% RH, ' + livePacket.co2Ppm + ' ppm CO₂ and ' + livePacket.pressureDiffPa.toFixed(1) + ' Pa. Reservoir at ' + livePacket.waterLevelPct.toFixed(1) + '%. Door ' + (livePacket.doorClosed ? 'closed.' : 'open.'),
      evidence: livePacket.deviceId + ' · ' + livePacket.timestamp,
    };
  }

  const timestamp = new Date().toISOString();
  const env = state.environment;
  const status = automationDecision(state, stage);
  switch (intent) {
    case 'incident': {
      const open = state.alerts.filter((alert) => !alert.resolved);
      const priority = open.find((alert) => alert.level === 'CRITICAL') ?? open[0];
      const model = detectAnomaly(env, stage);
      const anomaly = model.flagged ? ' Top model deviation is ' + model.drivers[0].name.toLowerCase() + '.' : '';
      return {
        answer: status.title + '. ' + (priority ? priority.recommendedAction : 'There are no open alarms in the twin.') + anomaly,
        evidence: (priority ? priority.id + ' · ' : '') + ANOMALY_MODEL_VERSION + ' · ' + timestamp,
      };
    }
    case 'growth':
      return { answer: batch.name + ' is at ' + batch.growthProgress + '% in ' + stage.name + '. ' + (batch.isolated ? 'It is isolated.' : batch.harvested ? 'A simulated harvest has been recorded.' : 'It is assigned to shelf ' + (batch.rackIndex + 1) + ' in the simulator.'), evidence: batch.id + ' · Simulated batch record · ' + timestamp };
    case 'forecast': {
      const next = forecastChamber(state, stage);
      return {
        answer: 'In 30 seconds the twin projects ' + next.temperature.toFixed(1) + ' °C, ' + next.humidity.toFixed(1) + '% RH, ' + next.co2 + ' ppm CO₂ and ' + next.pressureDiffPa.toFixed(1) + ' Pa, holding the current stage, door and filter conditions.',
        evidence: 'Physics projection from simulation tick ' + state.simTimeSec + ' · ' + timestamp,
      };
    }
    default:
      return {
        answer: 'The twin reads ' + env.temperature.toFixed(1) + ' °C, ' + env.humidity.toFixed(1) + '% RH, ' + env.co2 + ' ppm CO₂ and ' + env.pressureDiffPa.toFixed(1) + ' Pa. Reservoir at ' + env.waterTankLevelPct.toFixed(1) + '%. ' + status.title + '.',
        evidence: 'Simulation tick ' + state.simTimeSec + ' · ' + timestamp,
      };
  }
}
