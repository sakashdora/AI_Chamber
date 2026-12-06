import type { GrowthStageId, SpeciesId, SpeciesProfile, StageEnvironmentTarget } from '../types/chamber';

function buildSheetStages(params: {
  prepTemp: number;
  coloniseTemp: number;
  sheetTemp: number;
  sheetRh: number;
  sheetCo2Target: number;
  sheetCo2Max: number;
}): StageEnvironmentTarget[] {
  return [
    {
      stage: 1,
      name: 'Stage 1: Substrate Preparation & Autoclave Sterilisation',
      shortName: 'Sterilisation',
      zone: 'Zone A',
      description:
        'Zone A: Lignocellulosic substrate (rice straw / hardwood sawdust blend) is cleaned, hydrated to target moisture, and autoclaved (121°C / 90m) in the vertical steriliser.',
      progressRange: [0, 14],
      tempTarget: params.prepTemp,
      tempMin: 18.0,
      tempMax: 26.0,
      humidityTarget: 72,
      humidityMin: 60,
      humidityMax: 84,
      co2Target: 500,
      co2Max: 1200,
      airflowM3h: 95,
      pressureDiffMinPa: 8,
      lightLux: 40,
    },
    {
      stage: 2,
      name: 'Stage 2: Laminar Flow Clean Inoculation',
      shortName: 'Inoculation',
      zone: 'Zone B',
      description:
        'Zone B: Cooled substrate is transferred under the Laminar Airflow Hood and inoculated evenly with verified Ganoderma / fungal spawn.',
      progressRange: [14, 28],
      tempTarget: params.coloniseTemp,
      tempMin: 21.0,
      tempMax: 28.0,
      humidityTarget: 82,
      humidityMin: 74,
      humidityMax: 90,
      co2Target: 950,
      co2Max: 1800,
      airflowM3h: 115,
      pressureDiffMinPa: 10,
      lightLux: 40,
    },
    {
      stage: 3,
      name: 'Stage 3: Initial Bag Colonisation',
      shortName: 'Colonisation',
      zone: 'Zone B',
      description:
        'Zone B: Inoculated substrate incubates in breathable filter-patch bags until dense vegetative hyphae bind loose lignocellulosic fibres.',
      progressRange: [28, 45],
      tempTarget: params.coloniseTemp,
      tempMin: 22.0,
      tempMax: 29.0,
      humidityTarget: 86,
      humidityMin: 78,
      humidityMax: 94,
      co2Target: 1150,
      co2Max: 2200,
      airflowM3h: 125,
      pressureDiffMinPa: 10,
      lightLux: 30,
    },
    {
      stage: 4,
      name: 'Stage 4: SS304 Shelf Loading & Hyphal Bridging',
      shortName: 'Shelf Loading',
      zone: 'Zone C',
      description:
        'Zone C (1,642 L Chamber): Colonised substrate is spread onto removable SS304 shelves/trays with release liners inside the H14 HEPA-filtered enclosure.',
      progressRange: [45, 64],
      tempTarget: params.sheetTemp,
      tempMin: 23.0,
      tempMax: 29.5,
      humidityTarget: params.sheetRh,
      humidityMin: 84,
      humidityMax: 95,
      co2Target: params.sheetCo2Target,
      co2Max: params.sheetCo2Max,
      airflowM3h: 155,
      pressureDiffMinPa: 12,
      lightLux: 55,
    },
    {
      stage: 5,
      name: 'Stage 5: Cohesive Mycelium Leather Mat Growth',
      shortName: 'Mat Growth',
      zone: 'Zone C',
      description:
        'Zone C: Dense aerial hyphae interweave into a tough, leathery mycelial mat under PLC-regulated temperature, RH, and CO₂ ventilation.',
      progressRange: [64, 84],
      tempTarget: params.sheetTemp,
      tempMin: 23.0,
      tempMax: 29.5,
      humidityTarget: params.sheetRh,
      humidityMin: 84,
      humidityMax: 95,
      co2Target: params.sheetCo2Target,
      co2Max: params.sheetCo2Max,
      airflowM3h: 170,
      pressureDiffMinPa: 12,
      lightLux: 60,
    },
    {
      stage: 6,
      name: 'Stage 6: Sheet Maturation & Harvest Readiness',
      shortName: 'Wet Harvest',
      zone: 'Zone C',
      description:
        'Zone C: Mat reaches target tensile thickness without fruiting-body formation. Harvested intact from SS304 trays with mass and quality logged.',
      progressRange: [84, 94],
      tempTarget: params.sheetTemp - 0.5,
      tempMin: 22.0,
      tempMax: 28.5,
      humidityTarget: params.sheetRh - 3,
      humidityMin: 80,
      humidityMax: 94,
      co2Target: params.sheetCo2Target - 100,
      co2Max: params.sheetCo2Max,
      airflowM3h: 180,
      pressureDiffMinPa: 12,
      lightLux: 80,
    },
    {
      stage: 7,
      name: 'Stage 7: Drying Oven, Pressing & Biomaterial QC',
      shortName: 'Press & QC',
      zone: 'Zone D',
      description:
        'Zone D: Harvested sheet is deactivated, dried in the Material Drying Machine, plasticised, flat-pressed on the Hydraulic Finishing Machine, and tested.',
      progressRange: [94, 100],
      tempTarget: 22.0,
      tempMin: 18.0,
      tempMax: 26.0,
      humidityTarget: 62,
      humidityMin: 48,
      humidityMax: 74,
      co2Target: 450,
      co2Max: 1000,
      airflowM3h: 140,
      pressureDiffMinPa: 10,
      lightLux: 220,
    },
  ];
}

export const DEFAULT_SPECIES_PROFILES: Record<SpeciesId, SpeciesProfile> = {
  ganoderma: {
    id: 'ganoderma',
    commonName: 'Ganoderma (Reishi)',
    scientificName: 'Ganoderma lucidum',
    roleLabel: 'Primary Proposal Species',
    trialRationale:
      'Selected in the Technical Design & IoT Proposal for dense, cohesive, leathery mycelial mats suited to mycelium leather and biomaterial production.',
    trialCaution:
      'Requires tight contamination control (H13/H14 HEPA, SS304 hygienic surfaces, 75 mm PUF thermal stability) and controlled CO₂/RH regulation.',
    cycleDays: 30,
    typicalYieldPerBlockKg: 2.8,
    recommendedSubstrates: [
      'Autoclaved Hardwood Sawdust + Rice Straw Blend',
      'Sterilised Lignocellulosic Agricultural Fibre',
    ],
    stages: buildSheetStages({
      prepTemp: 24.0,
      coloniseTemp: 27.0,
      sheetTemp: 27.5,
      sheetRh: 90,
      sheetCo2Target: 1150,
      sheetCo2Max: 1450,
    }),
  },
  oyster: {
    id: 'oyster',
    commonName: 'Oyster Mushroom',
    scientificName: 'Pleurotus ostreatus',
    roleLabel: 'Fast-Colonising Recipe',
    trialRationale:
      'Rapidly colonises cleaned rice straw; practical comparison candidate for fast-turnaround sheet formation trials.',
    trialCaution:
      'Must be steered away from fruiting-body pinning toward uniform vegetative mat density.',
    cycleDays: 21,
    typicalYieldPerBlockKg: 2.4,
    recommendedSubstrates: [
      'Cleaned & Chopped Rice Straw',
      'Pasteurised Rice Straw (Moisture Controlled)',
    ],
    stages: buildSheetStages({
      prepTemp: 23.0,
      coloniseTemp: 25.5,
      sheetTemp: 26.5,
      sheetRh: 91,
      sheetCo2Target: 1100,
      sheetCo2Max: 1350,
    }),
  },
  trametes: {
    id: 'trametes',
    commonName: 'Turkey Tail',
    scientificName: 'Trametes versicolor',
    roleLabel: 'Comparison Recipe',
    trialRationale:
      'Wood-decaying basidiomycete with tough, fibrous hyphal networks suited to tensile and tear benchmarking.',
    trialCaution:
      'Evaluate sheet flexibility and finishing formulation compatibility across pilot batches.',
    cycleDays: 25,
    typicalYieldPerBlockKg: 2.2,
    recommendedSubstrates: [
      'Sterilised Rice Straw + Woody Fibre',
      'Lignocellulosic Trial Blend',
    ],
    stages: buildSheetStages({
      prepTemp: 22.5,
      coloniseTemp: 25.5,
      sheetTemp: 26.5,
      sheetRh: 89,
      sheetCo2Target: 1100,
      sheetCo2Max: 1400,
    }),
  },
};

export function getStageTarget(
  profile: SpeciesProfile,
  stageId: GrowthStageId
): StageEnvironmentTarget {
  return profile.stages.find((s) => s.stage === stageId) ?? profile.stages[0];
}
