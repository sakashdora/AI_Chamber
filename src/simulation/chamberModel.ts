import type { EnvironmentState, StageEnvironmentTarget } from '../types/chamber';

export function seededRandom(seed: number) {
  return () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

export function fitGaussian(rows: number[][]) {
  const means = rows[0].map((_, column) => rows.reduce((sum, row) => sum + row[column], 0) / rows.length);
  const variances = means.map((mean, column) =>
    Math.max(0.0001, rows.reduce((sum, row) => sum + (row[column] - mean) ** 2, 0) / rows.length)
  );
  return { means, variances };
}

const sensorNames = ['Temperature', 'Relative humidity', 'CO₂ excess', 'Pressure drop', 'HEPA differential'];
const nominalSpreads = [0.9, 2.9, 145, 2.2, 23];
const random = seededRandom(1226);
export const ANOMALY_TRAINING_COUNT = 192;
export const ANOMALY_MODEL_VERSION = 'Environmental baseline v1';

// Controlled variation around nominal demo operating conditions. Training and calibration use disjoint fixtures.
const fixture = () => nominalSpreads.map((spread) => spread * (random() + random() + random() + random() - 2));
const baseline = fitGaussian(Array.from({ length: ANOMALY_TRAINING_COUNT }, fixture));
const deviations = (row: number[]) => row.map((value, index) => {
  const standardized = (value - baseline.means[index]) / Math.sqrt(baseline.variances[index]);
  return index < 2 ? Math.abs(standardized) : Math.max(0, standardized);
});
const distance = (scores: number[]) => Math.sqrt(scores.reduce((sum, value) => sum + value ** 2, 0));
const calibration = Array.from({ length: 96 }, () => distance(deviations(fixture()))).sort((a, b) => a - b);
export const ANOMALY_CUTOFF = calibration[Math.floor(calibration.length * 0.98)];

export function detectAnomaly(environment: EnvironmentState, recipe: StageEnvironmentTarget) {
  const residuals = [
    environment.temperature - recipe.tempTarget,
    environment.humidity - recipe.humidityTarget,
    environment.co2 - recipe.co2Target,
    recipe.pressureDiffMinPa - 2.5 - environment.pressureDiffPa,
    environment.hepaFilterDpPa - 58,
  ];
  const scores = deviations(residuals);
  const score = distance(scores);
  const drivers = scores.map((value, index) => ({ name: sensorNames[index], score: value })).sort((a, b) => b.score - a.score);
  return { score, flagged: score > ANOMALY_CUTOFF, drivers };
}
