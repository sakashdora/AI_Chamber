import { fitGaussian, seededRandom } from './chamberModel';

const colors = [
  [116, 84, 58], // substrate
  [210, 205, 178], // pale surface
  [99, 132, 69], // unusual green
];
const ranges = [40, 42, 32];
export const VISION_MODEL_VERSION = 'Tray segmentation v1';
export const VISION_TRAINING_COUNT = 720;
export const TRAY_SAMPLES = {
  early: 'Early coverage',
  dense: 'Dense coverage',
  green: 'Unusual color patch',
} as const;

export type TraySample = keyof typeof TRAY_SAMPLES;
type ImageFrame = { data: Uint8ClampedArray; width: number; height: number };

function colorFeatures(r: number, g: number, b: number) {
  return [(r + g + b) / 3, g - r, g - b];
}

function rgbSample(index: number, random: () => number) {
  const light = (random() - 0.5) * ranges[index];
  return colors[index].map((channel) => channel + light + (random() - 0.5) * 20);
}

const random = seededRandom(1117);
const pixelModels = colors.map((_, index) =>
  fitGaussian(Array.from({ length: VISION_TRAINING_COUNT / colors.length }, () => {
    const [r, g, b] = rgbSample(index, random);
    return colorFeatures(r, g, b);
  }))
);

function pixelClass(features: number[]) {
  let bestIndex = 0;
  let bestScore = -Infinity;
  for (const [index, { means, variances }] of pixelModels.entries()) {
    const score = features.reduce((sum, value, i) =>
      sum - Math.log(variances[i]) - (value - means[i]) ** 2 / variances[i], 0
    );
    if (score > bestScore) {
      bestIndex = index;
      bestScore = score;
    }
  }
  return bestIndex;
}

export function analyzeTray(frame: ImageFrame) {
  const mask = new Uint8ClampedArray(frame.data.length);
  const labels = [[35, 56, 48], [193, 241, 189], [250, 176, 88]];
  const counts = [0, 0, 0];
  for (let i = 0; i < frame.data.length; i += 4) {
    if (frame.data[i + 3] === 0) continue;
    const label = pixelClass(colorFeatures(frame.data[i], frame.data[i + 1], frame.data[i + 2]));
    counts[label]++;
    mask.set([...labels[label], 255], i);
  }
  const observed = counts[0] + counts[1] + counts[2];
  if (!observed) throw new Error('The image has no visible pixels.');
  return { coveragePct: 100 * counts[1] / observed, unusualPct: 100 * counts[2] / observed, mask };
}

export function makeTraySample(sample: TraySample, width = 240, height = 144): ImageFrame {
  const data = new Uint8ClampedArray(width * height * 4);
  const random = seededRandom({ early: 23, dense: 64, green: 81 }[sample]);
  const patchCount = sample === 'early' ? 15 : 61;
  const patches = Array.from({ length: patchCount }, () => ({
    x: random(), y: random(), radius: 0.023 + random() * 0.073,
  }));
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const px = x / width;
      const py = y / height;
      const green = sample === 'green' && Math.hypot((px - 0.74) * 1.3, py - 0.64) < 0.16;
      const pale = patches.some((patch) => Math.hypot((px - patch.x) * 1.2, py - patch.y) < patch.radius * (0.71 + 0.29 * random()));
      const [r, g, b] = rgbSample(green ? 2 : Number(pale), random);
      data.set([r, g, b, 255], (y * width + x) * 4);
    }
  }
  return { data, width, height };
}
