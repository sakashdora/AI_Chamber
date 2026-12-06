import * as THREE from 'three';
import { TRAY_LEVEL_YS_1642 } from '../simulation/chamberLayout';
import type { CameraPreset, ChamberModelId, SpeciesId, SystemAlert } from '../types/chamber';
import {
  buildSheetTray,
  createSheetSharedAssets,
  TRAY_D,
  TRAY_W,
  type SheetSharedAssets,
  type SheetTrayHandle,
} from './myceliumSheetGeometry';
import {
  createHepaPleatTexture,
  createInsectMeshTexture,
  createMagnehelicDialTexture,
  createMistParticleTexture,
  createMyceliumSheetStageTextures,
  createPerforatedSS304Texture,
} from './textures';

export interface ExplodablePart {
  object: THREE.Object3D;
  basePos: THREE.Vector3;
  offset: THREE.Vector3;
}

export interface CalloutAnchor {
  id: string;
  label: string;
  badge: string;
  position: THREE.Vector3;
  preset: CameraPreset;
}

export interface HmiScreenPayload {
  temp: number;
  tempSetpoint: number;
  rh: number;
  rhTarget: number;
  co2: number;
  co2Target: number;
  chamberDp: number;
  hepaDp: number;
  airflowM3h: number;
  doorOpen: boolean;
  waterPct: number;
  lightingOn: boolean;
  esp32State: 'MAINTAINING' | 'PURGING_CO2' | 'MANUAL';
  ok: boolean;
}

export interface ChamberSceneHandles {
  root: THREE.Group;
  cutawayPanelsGroup: THREE.Group;
  doorPivot: THREE.Group;
  rightDoorPivot: THREE.Group | null;
  doorStatusMat: THREE.MeshStandardMaterial;
  fanBlades: THREE.Object3D[];
  inlineFanBlades: THREE.Object3D[];
  exhaustFanBlades: THREE.Object3D[];
  hvacIndicatorMat: THREE.MeshStandardMaterial;
  hepaIndicatorMat: THREE.MeshStandardMaterial;
  mistPoints: THREE.Points;
  mistBasePositions: Float32Array;
  mistVelocities: Float32Array;
  airflowGroup: THREE.Group;
  airflowMarkers: Array<{ mesh: THREE.Mesh; curve: THREE.CatmullRomCurve3; offset: number }>;
  sensorsGroup: THREE.Group;
  camerasGroup: THREE.Group;
  waterLevelMesh: THREE.Mesh;
  interiorLights: THREE.PointLight[];
  ledStripMat: THREE.MeshStandardMaterial;
  redLightMat?: THREE.MeshStandardMaterial;
  uvAirMat?: THREE.MeshStandardMaterial;
  uvCavityMat?: THREE.MeshStandardMaterial;
  heatingLightMat?: THREE.MeshStandardMaterial;
  coolingLightMat?: THREE.MeshStandardMaterial;
  feedingFlowMat?: THREE.MeshStandardMaterial;
  sprayBarGroup?: THREE.Group;
  sprayPoints?: THREE.Points;
  sprayBasePositions?: Float32Array;
  whiteRayGroup?: THREE.Group;
  whiteRayMat?: THREE.MeshBasicMaterial;
  redRayGroup?: THREE.Group;
  redRayMat?: THREE.MeshBasicMaterial;
  uvCavityRayGroup?: THREE.Group;
  uvCavityRayMat?: THREE.MeshBasicMaterial;
  uvWaveRings?: THREE.Mesh[];
  uvAirRayMat?: THREE.MeshBasicMaterial;
  sprinklerGroup?: THREE.Group;
  sprinklerConeMat?: THREE.MeshBasicMaterial;
  sprinklerDrops?: THREE.Points;
  sprinklerDropBase?: Float32Array;
  sprinklerRipples?: THREE.Mesh[];
  feedingBeads?: Array<{ mesh: THREE.Mesh; curve: THREE.CatmullRomCurve3; offset: number }>;
  thermalPlumeGroup?: THREE.Group;
  thermalPlumeMat?: THREE.MeshBasicMaterial;
  trays: SheetTrayHandle[];
  stageTextures: THREE.CanvasTexture[];
  speciesStageTextures: Record<SpeciesId, THREE.CanvasTexture[]>;
  bumpTextures: THREE.CanvasTexture[];
  flaggedTexture: THREE.CanvasTexture;
  flaggedBumpTexture: THREE.CanvasTexture;
  highlightBoxes: Record<string, { mesh: THREE.LineSegments; mat: THREE.LineBasicMaterial }>;
  interactables: THREE.Object3D[];
  explodables: ExplodablePart[];
  calloutAnchors: CalloutAnchor[];
  sheetAssets: SheetSharedAssets;
  updateHmiScreen?: (payload: HmiScreenPayload) => void;
  dispose: () => void;
}

// Polycarbonate 4-level compact coordinates
export const TRAY_LEVEL_YS_POLY = [0.32, 0.76, 1.2, 1.64];
// Client Spec 4 ft (L) × 3 ft (W) × ~6.2 ft (H) — 3 vertical shelf tiers spaced ~2 ft (0.61 m) apart
export const TRAY_LEVEL_YS_4X3 = [0.46, 1.07, 1.68];

function createAlertWireframe(
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number
): { mesh: THREE.LineSegments; mat: THREE.LineBasicMaterial } {
  const box = new THREE.BoxGeometry(w, h, d);
  const edges = new THREE.EdgesGeometry(box);
  box.dispose();
  const mat = new THREE.LineBasicMaterial({
    color: 0xd99226,
    transparent: true,
    opacity: 0.94,
  });
  const mesh = new THREE.LineSegments(edges, mat);
  mesh.position.set(x, y, z);
  mesh.visible = false;
  return { mesh, mat };
}

function addCastor(
  parent: THREE.Object3D,
  x: number,
  z: number,
  steelMat: THREE.Material,
  wheelMat: THREE.Material,
  disposables: Array<{ dispose: () => void }>
) {
  const g = new THREE.Group();
  g.position.set(x, 0.045, z);
  const plateGeo = new THREE.BoxGeometry(0.08, 0.012, 0.08);
  const plate = new THREE.Mesh(plateGeo, steelMat);
  plate.position.y = 0.036;
  const wheelGeo = new THREE.CylinderGeometry(0.036, 0.036, 0.032, 16);
  const wheel = new THREE.Mesh(wheelGeo, wheelMat);
  wheel.rotation.z = Math.PI / 2;
  g.add(plate, wheel);
  parent.add(g);
  disposables.push(plateGeo, wheelGeo);
}

interface RealTimeEffectsParams {
  root: THREE.Group;
  cx: number;
  ceilingY: number;
  floorY: number;
  spanW: number;
  trayYs: number[];
  mistTex: THREE.Texture;
  ss304Mat: THREE.Material;
  interactables: THREE.Object3D[];
  disposables: Array<{ dispose: () => void }>;
  feedCurvePoints: THREE.Vector3[];
  inletUvPos: THREE.Vector3;
  isSoftwareGl: boolean;
}

function buildRealTimeEffectsForChamber({
  root,
  cx,
  ceilingY,
  floorY,
  spanW,
  trayYs,
  mistTex,
  ss304Mat,
  interactables,
  disposables,
  feedCurvePoints,
  inletUvPos,
  isSoftwareGl,
}: RealTimeEffectsParams) {
  const rayH = Math.max(0.9, ceilingY - floorY - 0.1);
  const rayMidY = ceilingY - rayH / 2 - 0.02;

  // 1. Volumetric White Full-Spectrum Grow Rays
  const whiteRayGroup = new THREE.Group();
  const whiteRayMat = new THREE.MeshBasicMaterial({
    color: 0xeef8ff,
    transparent: true,
    opacity: 0.08,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });
  const rayConeGeo = new THREE.CylinderGeometry(spanW * 0.28, spanW * 0.48, rayH, 18, 1, true);
  const whiteBeam = new THREE.Mesh(rayConeGeo, whiteRayMat);
  whiteBeam.position.set(cx, rayMidY, 0);
  whiteRayGroup.add(whiteBeam);
  root.add(whiteRayGroup);

  // 2. Volumetric Red (660 nm) Photomorphogenesis Rays
  const redRayGroup = new THREE.Group();
  const redRayMat = new THREE.MeshBasicMaterial({
    color: 0xff2a4b,
    transparent: true,
    opacity: 0.15,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });
  const redConeGeo = new THREE.CylinderGeometry(spanW * 0.24, spanW * 0.44, rayH, 18, 1, true);
  const redBeam = new THREE.Mesh(redConeGeo, redRayMat);
  redBeam.position.set(cx, rayMidY, 0.1);
  redRayGroup.add(redBeam);
  root.add(redRayGroup);

  // 3. Volumetric Cavity UV-C (254 nm) Germicidal Rays + Sweeping Wave Rings
  const uvCavityRayGroup = new THREE.Group();
  uvCavityRayGroup.visible = false;
  const uvCavityRayMat = new THREE.MeshBasicMaterial({
    color: 0xa855f7,
    transparent: true,
    opacity: 0.2,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });
  const uvBeamGeo = new THREE.CylinderGeometry(spanW * 0.24, spanW * 0.46, rayH, 18, 1, true);
  const uvBeam = new THREE.Mesh(uvBeamGeo, uvCavityRayMat);
  uvBeam.position.set(cx, rayMidY, -0.08);
  uvCavityRayGroup.add(uvBeam);

  const uvWaveGeo = new THREE.RingGeometry(spanW * 0.22, spanW * 0.31, 28);
  uvWaveGeo.rotateX(-Math.PI / 2);
  const uvWaveRings: THREE.Mesh[] = [];
  for (let i = 0; i < 3; i++) {
    const ring = new THREE.Mesh(uvWaveGeo, uvCavityRayMat);
    ring.position.set(cx, floorY + 0.35 + i * 0.42, -0.04);
    uvCavityRayGroup.add(ring);
    uvWaveRings.push(ring);
  }
  root.add(uvCavityRayGroup);

  // 4. Shielded Inline UV-C 254 nm Air-Inlet Sterilizer Halo Rays
  const uvAirRayMat = new THREE.MeshBasicMaterial({
    color: 0xc084fc,
    transparent: true,
    opacity: 0.35,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });
  const uvAirRayGeo = new THREE.CylinderGeometry(0.055, 0.085, 0.28, 16, 1, true);
  const uvAirRayMesh = new THREE.Mesh(uvAirRayGeo, uvAirRayMat);
  uvAirRayMesh.position.copy(inletUvPos);
  uvAirRayMesh.rotation.z = Math.PI / 2;
  root.add(uvAirRayMesh);

  // 5. Real-Time Overhead & Shelf Brass Sprinklers + Conical Spray Fans + Falling Droplets + Tray Splash Ripples
  const sprinklerGroup = new THREE.Group();
  root.add(sprinklerGroup);
  const brassMat = new THREE.MeshStandardMaterial({ color: 0xeab308, roughness: 0.28, metalness: 0.85 });
  const headerGeo = new THREE.CylinderGeometry(0.01, 0.01, spanW * 0.72, 10);
  headerGeo.rotateZ(Math.PI / 2);
  const nozGeo = new THREE.ConeGeometry(0.013, 0.028, 10);
  nozGeo.rotateX(Math.PI);

  const sprinklerConeMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.34,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });
  const fanConeGeo = new THREE.ConeGeometry(0.18, 0.26, 14, 1, true);
  const rippleGeo = new THREE.RingGeometry(0.05, 0.085, 20);
  rippleGeo.rotateX(-Math.PI / 2);

  const activeLevels = [trayYs[trayYs.length - 1], trayYs[Math.max(0, Math.floor(trayYs.length / 2))]];
  const uniqueLevels = Array.from(new Set(activeLevels));
  const nozzleOffsetsX = [-spanW * 0.24, 0, spanW * 0.24];
  const sprinklerRipples: THREE.Mesh[] = [];
  const nozzleWorldOrigins: THREE.Vector3[] = [];

  uniqueLevels.forEach((ly, lvlIdx) => {
    const mountY = Math.min(ceilingY - 0.05, ly + 0.31);
    const bar = new THREE.Mesh(headerGeo, ss304Mat);
    bar.position.set(cx, mountY, 0.02);
    bar.userData.inspectable = {
      type: 'equipment',
      id: 'overhead-sprinkler',
      label: `Brass Micro-Sprinkler Rail (Tier Set ${lvlIdx + 1})`,
      details: 'Real-time pressurized micro-sprinklers misting sterile water or sanitizing droplets evenly onto substrate trays.',
    };
    sprinklerGroup.add(bar);
    interactables.push(bar);

    nozzleOffsetsX.forEach((ox) => {
      const noz = new THREE.Mesh(nozGeo, brassMat);
      noz.position.set(cx + ox, mountY - 0.016, 0.02);
      noz.userData.inspectable = bar.userData.inspectable;
      sprinklerGroup.add(noz);
      interactables.push(noz);

      const cone = new THREE.Mesh(fanConeGeo, sprinklerConeMat);
      cone.position.set(cx + ox, mountY - 0.15, 0.02);
      cone.visible = false;
      cone.userData.isSprinklerCone = true;
      sprinklerGroup.add(cone);

      const rip = new THREE.Mesh(rippleGeo, sprinklerConeMat);
      rip.position.set(cx + ox, ly + 0.045, 0.02);
      rip.visible = false;
      sprinklerGroup.add(rip);
      sprinklerRipples.push(rip);

      nozzleWorldOrigins.push(new THREE.Vector3(cx + ox, mountY - 0.025, 0.02));
    });
  });

  const dropCount = isSoftwareGl ? 48 : 96;
  const sprinklerDropBase = new Float32Array(dropCount * 3);
  const sprinklerDropPos = new Float32Array(dropCount * 3);
  for (let i = 0; i < dropCount; i++) {
    const origin = nozzleWorldOrigins[i % nozzleWorldOrigins.length];
    const spreadX = (((i * 19) % 100) / 100 - 0.5) * 0.24;
    const spreadZ = (((i * 43) % 100) / 100 - 0.5) * 0.24;
    const fallY = ((i * 7) % 10) / 10 * 0.24;
    sprinklerDropBase[i * 3] = origin.x + spreadX * 0.35;
    sprinklerDropBase[i * 3 + 1] = origin.y;
    sprinklerDropBase[i * 3 + 2] = origin.z + spreadZ * 0.35;
    sprinklerDropPos[i * 3] = origin.x + spreadX;
    sprinklerDropPos[i * 3 + 1] = origin.y - fallY;
    sprinklerDropPos[i * 3 + 2] = origin.z + spreadZ;
  }
  const sDropGeo = new THREE.BufferGeometry();
  sDropGeo.setAttribute('position', new THREE.BufferAttribute(sprinklerDropPos, 3));
  const sDropMat = new THREE.PointsMaterial({
    map: mistTex,
    color: 0x7dd3fc,
    size: 0.042,
    transparent: true,
    opacity: 0.88,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const sprinklerDrops = new THREE.Points(sDropGeo, sDropMat);
  sprinklerDrops.visible = false;
  sprinklerGroup.add(sprinklerDrops);

  // 6. Luminous Nutrient Fluid Bolus Beads Inside Feeding Pipe
  const feedCurve = new THREE.CatmullRomCurve3(feedCurvePoints);
  const beadGeo = new THREE.SphereGeometry(0.015, 10, 10);
  const beadMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
  const feedingBeads: Array<{ mesh: THREE.Mesh; curve: THREE.CatmullRomCurve3; offset: number }> = [];
  for (let i = 0; i < 6; i++) {
    const bead = new THREE.Mesh(beadGeo, beadMat);
    bead.visible = false;
    root.add(bead);
    feedingBeads.push({ mesh: bead, curve: feedCurve, offset: i / 6 });
  }

  // 7. Thermal Plume Ribbons (Heating Amber / Cooling Cyan)
  const thermalPlumeGroup = new THREE.Group();
  thermalPlumeGroup.visible = false;
  const thermalPlumeMat = new THREE.MeshBasicMaterial({
    color: 0xf97316,
    transparent: true,
    opacity: 0.16,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });
  const plumeGeo = new THREE.CylinderGeometry(0.11, 0.14, rayH * 0.85, 12, 1, true);
  const plumeLeft = new THREE.Mesh(plumeGeo, thermalPlumeMat);
  plumeLeft.position.set(cx - spanW * 0.28, rayMidY, 0);
  const plumeRight = new THREE.Mesh(plumeGeo, thermalPlumeMat);
  plumeRight.position.set(cx + spanW * 0.28, rayMidY, 0);
  thermalPlumeGroup.add(plumeLeft, plumeRight);
  root.add(thermalPlumeGroup);

  disposables.push(
    whiteRayMat,
    rayConeGeo,
    redRayMat,
    redConeGeo,
    uvCavityRayMat,
    uvBeamGeo,
    uvWaveGeo,
    uvAirRayMat,
    uvAirRayGeo,
    brassMat,
    headerGeo,
    nozGeo,
    sprinklerConeMat,
    fanConeGeo,
    rippleGeo,
    sDropGeo,
    sDropMat,
    beadGeo,
    beadMat,
    thermalPlumeMat,
    plumeGeo
  );

  return {
    whiteRayGroup,
    whiteRayMat,
    redRayGroup,
    redRayMat,
    uvCavityRayGroup,
    uvCavityRayMat,
    uvWaveRings,
    uvAirRayMat,
    sprinklerGroup,
    sprinklerConeMat,
    sprinklerDrops,
    sprinklerDropBase,
    sprinklerRipples,
    feedingBeads,
    thermalPlumeGroup,
    thermalPlumeMat,
  };
}

/**
 * Builds either the flagship 1,642 L Fully Enclosed Double-Door SS304 Chamber (Pages 1, 3, 4, 8)
 * or the Compact 4-Level Polycarbonate Prototype (Pages 2 & 4).
 */
export function buildChamberDigitalTwin(
  maxAnisotropy: number,
  isSoftwareGl: boolean,
  trayBatchIds: string[],
  modelId: ChamberModelId = 'industrial_1642l'
): ChamberSceneHandles {
  if (modelId === 'compact_polycarbonate') {
    return buildPolycarbonateChamber(maxAnisotropy, isSoftwareGl, trayBatchIds);
  }
  if (modelId === 'client_4x3_2ft') {
    return buildClient4x3Chamber(maxAnisotropy, isSoftwareGl, trayBatchIds);
  }
  return buildIndustrial1642Chamber(maxAnisotropy, isSoftwareGl, trayBatchIds);
}

function buildIndustrial1642Chamber(
  maxAnisotropy: number,
  isSoftwareGl: boolean,
  trayBatchIds: string[]
): ChamberSceneHandles {
  const EXT_W = 2.255;
  const EXT_D = 0.82;
  const EXT_H = 1.92;
  const CASTOR_H = 0.09;
  const PUF_WALL = 0.075;
  const TECH_W = 0.54;
  const CAVITY_W = EXT_W - TECH_W - PUF_WALL * 2;
  const CAVITY_CX = -TECH_W / 2;
  const TECH_CX = EXT_W / 2 - TECH_W / 2 - 0.01;

  const root = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];
  const interactables: THREE.Object3D[] = [];
  const explodables: ExplodablePart[] = [];
  const highlightBoxes: Record<string, { mesh: THREE.LineSegments; mat: THREE.LineBasicMaterial }> = {};

  const trackExplode = (object: THREE.Object3D, ox: number, oy: number, oz: number) => {
    explodables.push({
      object,
      basePos: object.position.clone(),
      offset: new THREE.Vector3(ox, oy, oz),
    });
  };

  const hepaTex = createHepaPleatTexture(maxAnisotropy);
  const meshTex = createInsectMeshTexture(maxAnisotropy);
  const perfSsTex = createPerforatedSS304Texture(maxAnisotropy);
  const dialTex = createMagnehelicDialTexture(maxAnisotropy);
  const {
    stages: stageTextures,
    speciesStages: speciesStageTextures,
    bumpStages: bumpTextures,
    flagged: flaggedTexture,
    flaggedBump: flaggedBumpTexture,
  } = createMyceliumSheetStageTextures(maxAnisotropy);
  const mistTex = createMistParticleTexture();
  disposables.push(
    hepaTex,
    meshTex,
    perfSsTex,
    dialTex,
    mistTex,
    flaggedTexture,
    flaggedBumpTexture,
    ...stageTextures,
    ...speciesStageTextures.oyster,
    ...speciesStageTextures.trametes,
    ...bumpTextures
  );

  const powderCoatMat = new THREE.MeshStandardMaterial({ color: 0xd0d6dc, roughness: 0.36, metalness: 0.25 });
  const ss304Mat = new THREE.MeshStandardMaterial({ color: 0xcbd4dc, roughness: 0.22, metalness: 0.88 });
  const ssPerfMat = new THREE.MeshStandardMaterial({ color: 0xcbd4dc, map: perfSsTex, roughness: 0.28, metalness: 0.82 });
  const dialFaceMat = new THREE.MeshStandardMaterial({ color: 0xffffff, map: dialTex, roughness: 0.3 });
  const darkHousingMat = new THREE.MeshStandardMaterial({ color: 0x20272e, roughness: 0.45, metalness: 0.55 });
  const epdmGasketMat = new THREE.MeshStandardMaterial({ color: 0x161a1e, roughness: 0.9, metalness: 0.04 });
  const copperMat = new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.3, metalness: 0.8 });
  const doubleGlazeMat = new THREE.MeshPhysicalMaterial({
    color: 0xdff2fa,
    roughness: 0.08,
    metalness: 0.0,
    clearcoat: 0.8,
    transparent: true,
    opacity: isSoftwareGl ? 0.24 : 0.28,
    depthWrite: false,
  });
  const hepaMat = new THREE.MeshStandardMaterial({ color: 0xffffff, map: hepaTex, roughness: 0.85, metalness: 0.02 });
  const grilleMat = new THREE.MeshStandardMaterial({ color: 0xffffff, map: meshTex, roughness: 0.42, metalness: 0.72 });
  const ledStripMat = new THREE.MeshStandardMaterial({ color: 0xf4f9ff, emissive: 0xe8f6ff, emissiveIntensity: 1.35, roughness: 0.2 });

  disposables.push(
    powderCoatMat,
    ss304Mat,
    ssPerfMat,
    dialFaceMat,
    darkHousingMat,
    epdmGasketMat,
    copperMat,
    doubleGlazeMat,
    hepaMat,
    grilleMat,
    ledStripMat
  );

  [
    [-EXT_W / 2 + 0.1, -EXT_D / 2 + 0.1],
    [EXT_W / 2 - 0.1, -EXT_D / 2 + 0.1],
    [-EXT_W / 2 + 0.1, EXT_D / 2 - 0.1],
    [EXT_W / 2 - 0.1, EXT_D / 2 - 0.1],
  ].forEach(([cx, cz]) => addCastor(root, cx, cz, ss304Mat, epdmGasketMat, disposables));

  const bodyCenterY = CASTOR_H + EXT_H / 2;
  const baseDeckGeo = new THREE.BoxGeometry(EXT_W, PUF_WALL, EXT_D);
  const baseDeck = new THREE.Mesh(baseDeckGeo, powderCoatMat);
  baseDeck.position.set(0, CASTOR_H + PUF_WALL / 2, 0);
  baseDeck.castShadow = true;
  baseDeck.receiveShadow = true;
  root.add(baseDeck);

  const ssFloorGeo = new THREE.BoxGeometry(CAVITY_W, 0.014, EXT_D - PUF_WALL * 1.4);
  const ssFloor = new THREE.Mesh(ssFloorGeo, ss304Mat);
  ssFloor.position.set(CAVITY_CX, CASTOR_H + PUF_WALL + 0.007, 0);
  ssFloor.receiveShadow = true;
  root.add(ssFloor);

  const sideWallGeo = new THREE.BoxGeometry(PUF_WALL, EXT_H - PUF_WALL * 2, EXT_D);
  const leftWall = new THREE.Mesh(sideWallGeo, powderCoatMat);
  leftWall.position.set(-EXT_W / 2 + PUF_WALL / 2, bodyCenterY, 0);
  leftWall.castShadow = true;
  leftWall.userData.inspectable = {
    type: 'equipment',
    id: 'puf-body',
    label: 'Insulated Double-Skin Body (75 mm PUF + SS304)',
    details: 'Powder-coated MS/GI exterior, 75 mm closed-cell PUF insulation, and 0.8–1 mm SS304 interior.',
  };
  root.add(leftWall);
  interactables.push(leftWall);
  trackExplode(leftWall, -0.35, 0, 0);

  const ssInnerWallGeo = new THREE.BoxGeometry(0.01, EXT_H - PUF_WALL * 2, EXT_D - PUF_WALL * 1.4);
  const ssLeftInner = new THREE.Mesh(ssInnerWallGeo, ss304Mat);
  ssLeftInner.position.set(-EXT_W / 2 + PUF_WALL + 0.005, bodyCenterY, 0);
  root.add(ssLeftInner);

  const dividerWall = new THREE.Mesh(sideWallGeo, powderCoatMat);
  dividerWall.position.set(EXT_W / 2 - TECH_W - PUF_WALL / 2, bodyCenterY, 0);
  root.add(dividerWall);
  const ssRightInner = new THREE.Mesh(ssInnerWallGeo, ss304Mat);
  ssRightInner.position.set(EXT_W / 2 - TECH_W - PUF_WALL - 0.005, bodyCenterY, 0);
  root.add(ssRightInner);

  const cutawayPanelsGroup = new THREE.Group();
  root.add(cutawayPanelsGroup);

  const roofGeo = new THREE.BoxGeometry(EXT_W, PUF_WALL, EXT_D);
  const roof = new THREE.Mesh(roofGeo, powderCoatMat);
  roof.position.set(0, CASTOR_H + EXT_H - PUF_WALL / 2, 0);
  roof.castShadow = true;
  cutawayPanelsGroup.add(roof);
  trackExplode(roof, 0, 0.34, 0);

  const backWallGeo = new THREE.BoxGeometry(EXT_W, EXT_H - PUF_WALL * 2, PUF_WALL);
  const backWall = new THREE.Mesh(backWallGeo, powderCoatMat);
  backWall.position.set(0, bodyCenterY, -EXT_D / 2 + PUF_WALL / 2);
  backWall.castShadow = true;
  cutawayPanelsGroup.add(backWall);
  trackExplode(backWall, 0, 0, -0.36);

  const ssBackGeo = new THREE.BoxGeometry(CAVITY_W, EXT_H - PUF_WALL * 2, 0.012);
  const ssBack = new THREE.Mesh(ssBackGeo, ssPerfMat);
  ssBack.position.set(CAVITY_CX, bodyCenterY, -EXT_D / 2 + PUF_WALL + 0.016);
  ssBack.receiveShadow = true;
  root.add(ssBack);
  disposables.push(baseDeckGeo, ssFloorGeo, sideWallGeo, ssInnerWallGeo, roofGeo, backWallGeo, ssBackGeo);

  // Technical Bay (7-10" HMI, Heat/Cool lamps, Ultrasonic Humidifier, Feeding Pan & Pipe)
  const techGroup = new THREE.Group();
  techGroup.position.set(TECH_CX, bodyCenterY, 0);
  root.add(techGroup);
  trackExplode(techGroup, 0.32, 0, 0);

  const techBodyGeo = new THREE.BoxGeometry(TECH_W, EXT_H - PUF_WALL * 2, EXT_D - 0.02);
  const techBody = new THREE.Mesh(techBodyGeo, powderCoatMat);
  techBody.castShadow = true;
  techBody.userData.inspectable = {
    type: 'equipment',
    id: 'tech-compartment',
    label: 'Separate Technical & PLC/HMI Compartment',
    details: 'Isolates refrigeration, heating, ultrasonic humidification, PLC & 7–10" HMI from humid growth zone.',
  };
  techGroup.add(techBody);
  interactables.push(techBody);

  const hmiCanvas = document.createElement('canvas');
  hmiCanvas.width = 512;
  hmiCanvas.height = 640;
  const hmiCtx = hmiCanvas.getContext('2d')!;
  const hmiTex = new THREE.CanvasTexture(hmiCanvas);
  hmiTex.colorSpace = THREE.SRGBColorSpace;
  hmiTex.anisotropy = maxAnisotropy;
  const hmiMat = new THREE.MeshBasicMaterial({ map: hmiTex });

  const drawHmi = (p: HmiScreenPayload) => {
    hmiCtx.fillStyle = '#091118';
    hmiCtx.fillRect(0, 0, 512, 640);
    hmiCtx.fillStyle = '#122230';
    hmiCtx.fillRect(0, 0, 512, 64);
    hmiCtx.fillStyle = '#7be0ad';
    hmiCtx.font = 'bold 24px monospace';
    hmiCtx.fillText('PLC / ESP32 HMI · 7–10"', 22, 34);
    hmiCtx.fillStyle = '#93c5fd';
    hmiCtx.font = '15px monospace';
    hmiCtx.fillText('ETH/WiFi ONLINE · LOGGER ON', 22, 54);
    const cells: Array<[string, string, string, string]> = [
      ['TEMP', `${p.temp.toFixed(1)}°C`, `SP ${p.tempSetpoint.toFixed(1)}°C`, '#38bdf8'],
      ['HUMIDITY', `${p.rh.toFixed(1)}%`, `SP ${p.rhTarget}% RH`, '#47c98e'],
      ['CO2 (SCD41)', `${p.co2} ppm`, `LIM ${p.co2Target} ppm`, '#f5b65b'],
      ['CHAMBER ΔP', `+${p.chamberDp.toFixed(1)} Pa`, `HEPA ΔP ${p.hepaDp} Pa`, '#a5b4fc'],
      ['AIRFLOW', `${p.airflowM3h} m³/h`, `ESP32: ${p.esp32State}`, '#7be0ad'],
      ['DOOR / LIGHT', p.doorOpen ? 'DOOR OPEN' : 'SEALED', p.lightingOn ? 'LED ON' : 'LED OFF', p.doorOpen ? '#f87171' : '#cbd5e1'],
      ['WATER TANK', `${p.waterPct.toFixed(0)}%`, p.waterPct < 20 ? 'LOW WARN' : 'NOMINAL', p.waterPct < 20 ? '#f5b65b' : '#38bdf8'],
      ['TOUCHSCREEN', 'TAP TO OPEN', 'FULL HMI UI', '#7be0ad'],
    ];
    cells.forEach(([lbl, val, sub, col], idx) => {
      const colIdx = idx % 2;
      const rowIdx = Math.floor(idx / 2);
      const x = 20 + colIdx * 242;
      const y = 82 + rowIdx * 116;
      hmiCtx.fillStyle = '#101b25';
      hmiCtx.fillRect(x, y, 230, 104);
      hmiCtx.strokeStyle = '#1e3040';
      hmiCtx.lineWidth = 2;
      hmiCtx.strokeRect(x, y, 230, 104);
      hmiCtx.fillStyle = '#8fa4b8';
      hmiCtx.font = 'bold 15px monospace';
      hmiCtx.fillText(lbl, x + 14, y + 26);
      hmiCtx.fillStyle = col;
      hmiCtx.font = 'bold 28px monospace';
      hmiCtx.fillText(val, x + 14, y + 62);
      hmiCtx.fillStyle = '#94a3b8';
      hmiCtx.font = '15px monospace';
      hmiCtx.fillText(sub, x + 14, y + 88);
    });
    hmiCtx.fillStyle = p.ok ? '#154731' : '#6e221b';
    hmiCtx.fillRect(20, 558, 472, 62);
    hmiCtx.fillStyle = p.ok ? '#7be0ad' : '#fca5a5';
    hmiCtx.font = 'bold 23px monospace';
    hmiCtx.fillText(p.ok ? 'SYSTEM NOMINAL · TOUCH SCREEN' : 'ALARM ACTIVE · TOUCH SCREEN', 44, 597);
    hmiTex.needsUpdate = true;
  };
  drawHmi({
    temp: 27.5,
    tempSetpoint: 27.5,
    rh: 90.2,
    rhTarget: 90,
    co2: 1145,
    co2Target: 1150,
    chamberDp: 12.4,
    hepaDp: 46,
    airflowM3h: 165,
    doorOpen: false,
    waterPct: 84,
    lightingOn: true,
    esp32State: 'MAINTAINING',
    ok: true,
  });

  const hmiBezelGeo = new THREE.BoxGeometry(0.28, 0.34, 0.02);
  const hmiBezel = new THREE.Mesh(hmiBezelGeo, darkHousingMat);
  hmiBezel.position.set(0, 0.48, EXT_D / 2 - 0.005);
  techGroup.add(hmiBezel);

  const hmiScreenGeo = new THREE.PlaneGeometry(0.24, 0.3);
  const hmiScreen = new THREE.Mesh(hmiScreenGeo, hmiMat);
  hmiScreen.position.set(0, 0.48, EXT_D / 2 + 0.006);
  hmiScreen.userData.inspectable = {
    type: 'equipment',
    id: 'plc-hmi',
    label: '7–10" External Touchscreen HMI + PLC',
    details: 'Siemens/Schneider PLC & HMI displaying live Temp, RH, CO₂, differential pressure, UV/sprinkler & alarms.',
  };
  techGroup.add(hmiScreen);
  interactables.push(hmiScreen);

  const dialGeo = new THREE.CylinderGeometry(0.068, 0.068, 0.02, 24);
  const dial = new THREE.Mesh(dialGeo, dialFaceMat);
  dial.rotation.x = Math.PI / 2;
  dial.position.set(0, 0.2, EXT_D / 2 + 0.002);
  techGroup.add(dial);

  const grilleGeo = new THREE.BoxGeometry(0.38, 0.32, 0.015);
  const g1 = new THREE.Mesh(grilleGeo, grilleMat);
  g1.position.set(0, -0.08, EXT_D / 2 - 0.002);
  const g2 = new THREE.Mesh(grilleGeo, grilleMat);
  g2.position.set(0, -0.46, EXT_D / 2 - 0.002);
  techGroup.add(g1, g2);

  const drainGeo = new THREE.CylinderGeometry(0.014, 0.014, 0.14, 12);
  const drainPipe = new THREE.Mesh(drainGeo, ss304Mat);
  drainPipe.rotation.z = Math.PI / 2;
  drainPipe.position.set(TECH_W / 2 + 0.06, -EXT_H / 2 + 0.12, 0);
  drainPipe.userData.inspectable = {
    type: 'equipment',
    id: 'condensate-drain',
    label: 'Condensate Drain Outlet',
    details: 'Drains excess humidity and refrigeration coil condensate cleanly away from SS304 chamber.',
  };
  techGroup.add(drainPipe);
  interactables.push(drainPipe);

  const waterGeo = new THREE.BoxGeometry(0.05, 0.22, 0.025);
  const waterMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x0c4a6e,
    emissiveIntensity: 0.45,
    transparent: true,
    opacity: 0.85,
  });
  const waterLevelMesh = new THREE.Mesh(waterGeo, waterMat);
  waterLevelMesh.position.set(-0.18, -0.46, EXT_D / 2 + 0.002);
  techGroup.add(waterLevelMesh);

  const hvacIndicatorMat = new THREE.MeshStandardMaterial({ color: 0xea7a38, emissive: 0xea7a38, emissiveIntensity: 1.0 });
  const hvacLedGeo = new THREE.BoxGeometry(0.08, 0.018, 0.012);
  const hvacLed = new THREE.Mesh(hvacLedGeo, hvacIndicatorMat);
  hvacLed.position.set(0.14, 0.2, EXT_D / 2 + 0.004);
  techGroup.add(hvacLed);

  const heatingLightMat = new THREE.MeshStandardMaterial({ color: 0xf97316, emissive: 0xf97316, emissiveIntensity: 0.2 });
  const coolingLightMat = new THREE.MeshStandardMaterial({ color: 0x38bdf8, emissive: 0x38bdf8, emissiveIntensity: 0.9 });
  const hcLedGeo = new THREE.BoxGeometry(0.055, 0.016, 0.012);
  const heatLed = new THREE.Mesh(hcLedGeo, heatingLightMat);
  heatLed.position.set(-0.08, 0.2, EXT_D / 2 + 0.004);
  heatLed.userData.inspectable = {
    type: 'equipment',
    id: 'heating-cooling-lights',
    label: 'Heating (Amber) & Cooling (Cyan) Status Lights',
    details: 'PID-driven thermal heating/cooling indicators synchronized with chamber setpoint and HMI.',
  };
  const coolLed = new THREE.Mesh(hcLedGeo, coolingLightMat);
  coolLed.position.set(0.02, 0.2, EXT_D / 2 + 0.004);
  coolLed.userData.inspectable = heatLed.userData.inspectable;
  techGroup.add(heatLed, coolLed);
  interactables.push(heatLed, coolLed);

  const ultraTankGeo = new THREE.BoxGeometry(0.16, 0.22, 0.2);
  const ultraMat = new THREE.MeshStandardMaterial({ color: 0x0ea5e9, roughness: 0.28, metalness: 0.2, transparent: true, opacity: 0.78 });
  const ultraTank = new THREE.Mesh(ultraTankGeo, ultraMat);
  ultraTank.position.set(-0.06, -0.46, 0.08);
  ultraTank.userData.inspectable = {
    type: 'equipment',
    id: 'ultrasonic-humidifier',
    label: 'Ultrasonic Piezo Humidifier (1.7 MHz)',
    details: 'Generates sterile fine mist (0–950 mL/hr) injected into the sterilized distribution plenum.',
  };
  techGroup.add(ultraTank);
  interactables.push(ultraTank);

  const feedPanGeo = new THREE.BoxGeometry(0.24, 0.14, 0.26);
  const feedPan = new THREE.Mesh(feedPanGeo, ss304Mat);
  feedPan.position.set(TECH_W / 2 + 0.14, -0.58, 0.06);
  feedPan.userData.inspectable = {
    type: 'equipment',
    id: 'feeding-pan',
    label: 'Nutrient Feeding Pan & Supply Pipe',
    details: 'External stainless feeding reservoir with solenoid valve & manifold pipe delivering nutrient/moisture feed inside the chamber.',
  };
  techGroup.add(feedPan);
  interactables.push(feedPan);

  const feedingFlowMat = new THREE.MeshStandardMaterial({
    color: 0x22d3ee,
    emissive: 0x06b6d4,
    emissiveIntensity: 0.55,
    transparent: true,
    opacity: 0.85,
  });
  const feedPipeGeo = new THREE.CylinderGeometry(0.012, 0.012, 0.54, 10);
  feedPipeGeo.rotateZ(Math.PI / 2);
  const feedPipe = new THREE.Mesh(feedPipeGeo, feedingFlowMat);
  feedPipe.position.set(-0.08, -0.5, 0.06);
  feedPipe.userData.inspectable = feedPan.userData.inspectable;
  techGroup.add(feedPipe);
  interactables.push(feedPipe);

  disposables.push(
    techBodyGeo,
    hmiTex,
    hmiMat,
    hmiBezelGeo,
    hmiScreenGeo,
    dialGeo,
    grilleGeo,
    drainGeo,
    waterGeo,
    waterMat,
    hvacIndicatorMat,
    hvacLedGeo,
    heatingLightMat,
    coolingLightMat,
    hcLedGeo,
    ultraTankGeo,
    ultraMat,
    feedPanGeo,
    feedPipeGeo,
    feedingFlowMat
  );

  // Double Independently Sealed Doors
  const doorH = EXT_H - PUF_WALL * 2;
  const singleDoorW = CAVITY_W / 2 - 0.004;
  const doorZ = EXT_D / 2 - 0.015;
  const doorPivot = new THREE.Group();
  doorPivot.position.set(-EXT_W / 2 + PUF_WALL, CASTOR_H + PUF_WALL, doorZ);
  root.add(doorPivot);
  trackExplode(doorPivot, -0.15, 0, 0.36);

  const rightDoorPivot = new THREE.Group();
  rightDoorPivot.position.set(EXT_W / 2 - TECH_W - PUF_WALL, CASTOR_H + PUF_WALL, doorZ);
  root.add(rightDoorPivot);
  trackExplode(rightDoorPivot, 0.15, 0, 0.36);

  const buildSingleLeafDoor = (parent: THREE.Group, dirSign: 1 | -1, sideName: string) => {
    const cx = dirSign * (singleDoorW / 2);
    const cy = doorH / 2;
    const frameThick = 0.065;
    const doorInspectable = {
      type: 'equipment' as const,
      id: `door-${sideName}`,
      label: `Double-Gasket Door (${sideName}) + Compression Latch`,
      details: 'Double independently sealed door with double-glazed inspection window & EPDM/silicone gaskets.',
    };
    const stileVGeo = new THREE.BoxGeometry(frameThick, doorH, 0.045);
    const stileHGeo = new THREE.BoxGeometry(singleDoorW, frameThick, 0.045);
    const s1 = new THREE.Mesh(stileVGeo, powderCoatMat);
    s1.position.set(dirSign * (frameThick / 2), cy, 0);
    const s2 = new THREE.Mesh(stileVGeo, powderCoatMat);
    s2.position.set(dirSign * (singleDoorW - frameThick / 2), cy, 0);
    const s3 = new THREE.Mesh(stileHGeo, powderCoatMat);
    s3.position.set(cx, doorH - frameThick / 2, 0);
    const s4 = new THREE.Mesh(stileHGeo, powderCoatMat);
    s4.position.set(cx, frameThick / 2, 0);
    [s1, s2, s3, s4].forEach((m) => {
      m.userData.inspectable = doorInspectable;
      interactables.push(m);
    });
    parent.add(s1, s2, s3, s4);

    const gaskVGeo = new THREE.BoxGeometry(0.014, doorH - 0.02, 0.016);
    const gaskHGeo = new THREE.BoxGeometry(singleDoorW - 0.02, 0.014, 0.016);
    const gL = new THREE.Mesh(gaskVGeo, epdmGasketMat);
    gL.position.set(dirSign * 0.02, cy, -0.025);
    const gR = new THREE.Mesh(gaskVGeo, epdmGasketMat);
    gR.position.set(dirSign * (singleDoorW - 0.02), cy, -0.025);
    const gT = new THREE.Mesh(gaskHGeo, epdmGasketMat);
    gT.position.set(cx, doorH - 0.02, -0.025);
    const gB = new THREE.Mesh(gaskHGeo, epdmGasketMat);
    gB.position.set(cx, 0.02, -0.025);
    parent.add(gL, gR, gT, gB);

    const winGeo = new THREE.BoxGeometry(singleDoorW - frameThick * 2, doorH - frameThick * 2, 0.018);
    const winMesh = new THREE.Mesh(winGeo, doubleGlazeMat);
    winMesh.position.set(cx, cy, 0);
    winMesh.userData.inspectable = doorInspectable;
    parent.add(winMesh);
    interactables.push(winMesh);

    const handleGeo = new THREE.BoxGeometry(0.02, 0.22, 0.042);
    const handle = new THREE.Mesh(handleGeo, ss304Mat);
    handle.position.set(dirSign * (singleDoorW - 0.038), cy, 0.036);
    handle.userData.inspectable = doorInspectable;
    parent.add(handle);
    interactables.push(handle);
    disposables.push(stileVGeo, stileHGeo, gaskVGeo, gaskHGeo, winGeo, handleGeo);
  };
  buildSingleLeafDoor(doorPivot, 1, 'Left Leaf');
  buildSingleLeafDoor(rightDoorPivot, -1, 'Right Leaf');

  const doorStatusMat = new THREE.MeshStandardMaterial({ color: 0x2e9e6b, emissive: 0x2e9e6b, emissiveIntensity: 1.2 });
  const doorBeaconGeo = new THREE.BoxGeometry(0.06, 0.018, 0.02);
  const doorBeacon = new THREE.Mesh(doorBeaconGeo, doorStatusMat);
  doorBeacon.position.set(CAVITY_CX, CASTOR_H + EXT_H - 0.035, EXT_D / 2 + 0.005);
  root.add(doorBeacon);
  disposables.push(doorStatusMat, doorBeaconGeo);

  // Four adjustable SS304 shelves and trays
  const sheetAssets = createSheetSharedAssets();
  const trays: SheetTrayHandle[] = [];
  const uprightGeo = new THREE.BoxGeometry(0.018, EXT_H - PUF_WALL * 2.2, 0.024);
  disposables.push(uprightGeo);
  ([-1, 1] as const).forEach((sideSign) => {
    [-0.19, 0.19].forEach((uz) => {
      const post = new THREE.Mesh(uprightGeo, ss304Mat);
      post.position.set(CAVITY_CX + sideSign * (CAVITY_W / 2 - 0.018), bodyCenterY, uz);
      root.add(post);
    });
  });

  TRAY_LEVEL_YS_1642.forEach((ly, idx) => {
    const batchId = trayBatchIds[idx] ?? `UHB-2026-0${idx + 1}`;
    const texIdx = idx % stageTextures.length;
    const trayHandle = buildSheetTray(sheetAssets, stageTextures[texIdx], bumpTextures[texIdx], idx, batchId, 1.78, 1.04, 0.088, 0.088, 0.68);
    trayHandle.group.position.set(CAVITY_CX, ly, 0);
    root.add(trayHandle.group);
    trays.push(trayHandle);
    interactables.push(trayHandle.hitMesh);
    trackExplode(trayHandle.group, 0, 0, 0.2 + idx * 0.035);
    const hl = createAlertWireframe(1.42, 0.12, 0.52, CAVITY_CX, ly + 0.03, 0);
    root.add(hl.mesh);
    highlightBoxes[`rack-${idx}`] = hl;
  });

  // Lower-Side HEPA + Inline Fan + UV-C Air Sterilizer + Air Duct + Exhaust
  const hepaAssembly = new THREE.Group();
  hepaAssembly.position.set(-EXT_W / 2 - 0.16, CASTOR_H + 0.34, 0);
  root.add(hepaAssembly);
  trackExplode(hepaAssembly, -0.34, 0, 0);

  const ahuBoxGeo = new THREE.BoxGeometry(0.32, 0.32, 0.38);
  const ahuBox = new THREE.Mesh(ahuBoxGeo, powderCoatMat);
  ahuBox.castShadow = true;
  ahuBox.userData.inspectable = {
    type: 'equipment',
    id: 'h14-inlet-ahu',
    label: 'Lower-Side H13/H14 HEPA Fresh-Air Inlet & Inline Supply Fan',
    details: 'Fresh air enters through the H13/H14 HEPA module near the lower side via an adjustable inline supply fan into the vertical air-distribution duct.',
  };
  hepaAssembly.add(ahuBox);
  interactables.push(ahuBox);

  const hepaPleatGeo = new THREE.BoxGeometry(0.028, 0.24, 0.3);
  const hepaPleat = new THREE.Mesh(hepaPleatGeo, hepaMat);
  hepaPleat.position.set(-0.165, 0, 0);
  hepaAssembly.add(hepaPleat);

  const inlineFanBlades: THREE.Object3D[] = [];
  const inlineRotor = new THREE.Group();
  inlineRotor.position.set(0.05, 0, 0);
  const bGeo = new THREE.BoxGeometry(0.014, 0.2, 0.036);
  for (let i = 0; i < 4; i++) {
    const b = new THREE.Mesh(bGeo, ss304Mat);
    b.rotation.x = (i / 4) * Math.PI * 2;
    inlineRotor.add(b);
  }
  hepaAssembly.add(inlineRotor);
  inlineFanBlades.push(inlineRotor);

  const hepaIndicatorMat = new THREE.MeshStandardMaterial({ color: 0x2e9e6b, emissive: 0x2e9e6b, emissiveIntensity: 1.1 });
  const hepaBarGeo = new THREE.BoxGeometry(0.24, 0.02, 0.016);
  const hepaBar = new THREE.Mesh(hepaBarGeo, hepaIndicatorMat);
  hepaBar.position.set(0, 0.14, 0.195);
  hepaAssembly.add(hepaBar);

  const uvAirMat = new THREE.MeshStandardMaterial({ color: 0x8b5cf6, emissive: 0x7c3aed, emissiveIntensity: 1.35 });
  const uvAirGeo = new THREE.CylinderGeometry(0.016, 0.016, 0.24, 12);
  uvAirGeo.rotateX(Math.PI / 2);
  const uvAirTube = new THREE.Mesh(uvAirGeo, uvAirMat);
  uvAirTube.position.set(0.12, 0.08, 0);
  uvAirTube.userData.inspectable = {
    type: 'equipment',
    id: 'uv-air-sterilizer',
    label: 'Shielded Inline UV-C (254 nm) Air Sterilizer',
    details: 'Continuously sterilizes incoming HEPA-filtered air inside the enclosed supply sleeve without exposing trays.',
  };
  hepaAssembly.add(uvAirTube);
  interactables.push(uvAirTube);

  const ductGeo = new THREE.BoxGeometry(0.068, EXT_H - PUF_WALL * 2.3, 0.36);
  const ductMat = new THREE.MeshStandardMaterial({ color: 0x9fc7b7, roughness: 0.32, metalness: 0.45, transparent: true, opacity: 0.82 });
  const airDistDuct = new THREE.Mesh(ductGeo, ductMat);
  airDistDuct.position.set(-EXT_W / 2 + PUF_WALL + 0.044, bodyCenterY, 0);
  airDistDuct.userData.inspectable = {
    type: 'equipment',
    id: 'air-distribution-duct',
    label: 'Vertical Shelf Air-Distribution Plenum Duct',
    details: 'Carries HEPA-filtered fresh air from the lower inlet evenly across all shelf levels to eliminate dead-air pockets.',
  };
  root.add(airDistDuct);
  interactables.push(airDistDuct);
  disposables.push(ahuBoxGeo, hepaPleatGeo, bGeo, hepaIndicatorMat, hepaBarGeo, uvAirMat, uvAirGeo, ductGeo, ductMat);

  const exhaustGroup = new THREE.Group();
  exhaustGroup.position.set(EXT_W / 2 - TECH_W - PUF_WALL - 0.18, CASTOR_H + EXT_H + 0.07, 0);
  root.add(exhaustGroup);
  trackExplode(exhaustGroup, 0, 0.34, 0);
  const exBoxGeo = new THREE.CylinderGeometry(0.11, 0.11, 0.14, 22);
  const exBox = new THREE.Mesh(exBoxGeo, ss304Mat);
  exBox.userData.inspectable = {
    type: 'equipment',
    id: 'filtered-exhaust',
    label: 'Upper Opposite-Side Filtered Exhaust Fan',
    details: 'Positioned opposite the lower inlet to pull stale CO₂-rich air cleanly upward and prevent stagnant pockets.',
  };
  exhaustGroup.add(exBox);
  interactables.push(exBox);
  const exhaustFanBlades: THREE.Object3D[] = [];
  const exRotor = new THREE.Group();
  const exBGeo = new THREE.BoxGeometry(0.16, 0.008, 0.024);
  for (let i = 0; i < 4; i++) {
    const b = new THREE.Mesh(exBGeo, darkHousingMat);
    b.rotation.y = (i / 4) * Math.PI * 2;
    exRotor.add(b);
  }
  exhaustGroup.add(exRotor);
  exhaustFanBlades.push(exRotor);
  disposables.push(exBoxGeo, exBGeo);

  const fanBlades: THREE.Object3D[] = [];
  const circGeo = new THREE.CylinderGeometry(0.052, 0.052, 0.024, 16);
  [
    [-EXT_W / 2 + PUF_WALL + 0.082, 0.72],
    [-EXT_W / 2 + PUF_WALL + 0.082, 1.38],
    [EXT_W / 2 - TECH_W - PUF_WALL - 0.018, 1.05],
  ].forEach(([fx, fy]) => {
    const port = new THREE.Mesh(circGeo, darkHousingMat);
    port.rotation.z = Math.PI / 2;
    port.position.set(fx, fy, 0);
    port.userData.inspectable = { type: 'equipment', id: 'circulation-fan', label: 'Circulation fan', details: 'Circulates air across the trays.' };
    interactables.push(port);
    root.add(port);
    const rot = new THREE.Group();
    rot.position.set(fx, fy, 0);
    const cbGeo = new THREE.BoxGeometry(0.008, 0.085, 0.016);
    for (let i = 0; i < 4; i++) {
      const b = new THREE.Mesh(cbGeo, ss304Mat);
      b.rotation.x = (i / 4) * Math.PI * 2;
      rot.add(b);
    }
    root.add(rot);
    fanBlades.push(rot);
    disposables.push(cbGeo);
  });
  disposables.push(circGeo);

  const ledGeo = new THREE.BoxGeometry(1.36, 0.014, 0.06);
  const ledStrip = new THREE.Mesh(ledGeo, ledStripMat);
  ledStrip.position.set(CAVITY_CX, CASTOR_H + EXT_H - PUF_WALL - 0.012, 0);
  ledStrip.userData.inspectable = { type: 'equipment', id: 'white-grow-light', label: 'White grow lights', details: 'Full-spectrum ceiling LED strip.' };
  interactables.push(ledStrip);
  root.add(ledStrip);

  const redLightMat = new THREE.MeshStandardMaterial({ color: 0xff2a4b, emissive: 0xdc2626, emissiveIntensity: 0.9 });
  const redStripGeo = new THREE.BoxGeometry(1.26, 0.012, 0.032);
  const redStrip = new THREE.Mesh(redStripGeo, redLightMat);
  redStrip.position.set(CAVITY_CX, CASTOR_H + EXT_H - PUF_WALL - 0.014, 0.11);
  redStrip.userData.inspectable = {
    type: 'equipment',
    id: 'red-grow-light',
    label: 'Red Grow Spectrum Light Bar (660 nm)',
    details: 'Photosynthetic / morphogenetic red spectrum bar controlled from HMI.',
  };
  root.add(redStrip);
  interactables.push(redStrip);

  const uvCavityMat = new THREE.MeshStandardMaterial({ color: 0xa78bfa, emissive: 0x7c3aed, emissiveIntensity: 0.08 });
  const uvStripGeo = new THREE.BoxGeometry(1.2, 0.012, 0.028);
  const uvStrip = new THREE.Mesh(uvStripGeo, uvCavityMat);
  uvStrip.position.set(CAVITY_CX, CASTOR_H + EXT_H - PUF_WALL - 0.014, -0.11);
  uvStrip.userData.inspectable = {
    type: 'equipment',
    id: 'uv-cavity-sanitize',
    label: 'Cavity UV-C Sanitization Lamp (254 nm)',
    details: 'Interlocked cavity germicidal bar — strictly for empty/between-batch sanitization.',
  };
  root.add(uvStrip);
  interactables.push(uvStrip);

  const sprayBarGroup = new THREE.Group();
  sprayBarGroup.position.set(CAVITY_CX, TRAY_LEVEL_YS_1642[2] + 0.19, 0);
  root.add(sprayBarGroup);
  const sprayRailGeo = new THREE.CylinderGeometry(0.012, 0.012, 0.46, 12);
  sprayRailGeo.rotateX(Math.PI / 2);
  const sprayRail = new THREE.Mesh(sprayRailGeo, ss304Mat);
  sprayRail.userData.inspectable = {
    type: 'equipment',
    id: 'tray-spray-bar',
    label: 'Uniform Tray Spray Manifold (One-Shot Pass)',
    details: 'Sweeps once across the tray bed to apply sterile spirit (70% IPA) or hydration mist evenly, then auto-stops.',
  };
  sprayBarGroup.add(sprayRail);
  interactables.push(sprayRail);

  const nozzleGeo = new THREE.ConeGeometry(0.01, 0.022, 8);
  nozzleGeo.rotateX(Math.PI);
  [-0.16, 0, 0.16].forEach((nz) => {
    const noz = new THREE.Mesh(nozzleGeo, copperMat);
    noz.position.set(0, -0.014, nz);
    sprayBarGroup.add(noz);
  });

  const sprayCount = 48;
  const sprayBasePositions = new Float32Array(sprayCount * 3);
  const sprayPositions = new Float32Array(sprayCount * 3);
  for (let i = 0; i < sprayCount; i++) {
    const lx = (((i * 23) % 100) / 100 - 0.5) * 0.08;
    const ly = -0.02 - ((i % 8) / 8) * 0.14;
    const lz = (((i * 41) % 100) / 100 - 0.5) * 0.42;
    sprayBasePositions[i * 3] = lx;
    sprayBasePositions[i * 3 + 1] = ly;
    sprayBasePositions[i * 3 + 2] = lz;
    sprayPositions[i * 3] = lx;
    sprayPositions[i * 3 + 1] = ly;
    sprayPositions[i * 3 + 2] = lz;
  }
  const sprayGeo = new THREE.BufferGeometry();
  sprayGeo.setAttribute('position', new THREE.BufferAttribute(sprayPositions, 3));
  const sprayMat = new THREE.PointsMaterial({
    map: mistTex,
    color: 0x7dd3fc,
    size: 0.045,
    transparent: true,
    opacity: 0.85,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const sprayPoints = new THREE.Points(sprayGeo, sprayMat);
  sprayPoints.visible = false;
  sprayBarGroup.add(sprayPoints);

  disposables.push(ledGeo, redLightMat, redStripGeo, uvCavityMat, uvStripGeo, sprayRailGeo, nozzleGeo, sprayGeo, sprayMat);

  const pt1 = new THREE.PointLight(0xeef8ff, 2.0, 3.6, 1.4);
  pt1.position.set(CAVITY_CX, CASTOR_H + EXT_H - 0.2, 0.06);
  const pt2 = new THREE.PointLight(0xe4f5ee, 1.2, 3.2, 1.4);
  pt2.position.set(CAVITY_CX, 0.95, 0.15);
  root.add(pt1, pt2);
  const interiorLights = [pt1, pt2];

  const rt1642 = buildRealTimeEffectsForChamber({
    root,
    cx: CAVITY_CX,
    ceilingY: CASTOR_H + EXT_H - PUF_WALL - 0.015,
    floorY: CASTOR_H + PUF_WALL,
    spanW: 1.32,
    trayYs: TRAY_LEVEL_YS_1642,
    mistTex,
    ss304Mat,
    interactables,
    disposables,
    feedCurvePoints: [
      new THREE.Vector3(TECH_CX + TECH_W / 2 + 0.14, bodyCenterY - 0.54, 0.06),
      new THREE.Vector3(TECH_CX - 0.08, bodyCenterY - 0.5, 0.06),
      new THREE.Vector3(CAVITY_CX + 0.35, bodyCenterY - 0.45, 0.04),
      new THREE.Vector3(CAVITY_CX, TRAY_LEVEL_YS_1642[1] + 0.06, 0.02),
    ],
    inletUvPos: new THREE.Vector3(-EXT_W / 2 - 0.04, CASTOR_H + 0.42, 0),
    isSoftwareGl,
  });

  const sensorsGroup = new THREE.Group();
  root.add(sensorsGroup);
  const podGeo = new THREE.BoxGeometry(0.032, 0.048, 0.048);
  const podMat = new THREE.MeshStandardMaterial({ color: 0x3b82f6, emissive: 0x1d4ed8, emissiveIntensity: 0.45 });
  TRAY_LEVEL_YS_1642.forEach((ly, idx) => {
    const pod = new THREE.Mesh(podGeo, podMat);
    pod.position.set(CAVITY_CX + 0.72, ly + 0.1, -0.14);
    pod.userData.inspectable = {
      type: 'equipment',
      id: `sensor-level-${idx + 1}`,
      label: `Shelf ${idx + 1} Sensor Pod (Temp / RH / NDIR CO₂)`,
      trayLevel: idx + 1,
      details: `Industrial calibrated Temp/RH & NDIR CO₂ node logging Shelf ${idx + 1} to PLC.`,
    };
    sensorsGroup.add(pod);
    interactables.push(pod);
  });
  disposables.push(podGeo, podMat);

  const camerasGroup = new THREE.Group();
  root.add(camerasGroup);
  const camGeo = new THREE.BoxGeometry(0.06, 0.045, 0.075);
  const ipCam = new THREE.Mesh(camGeo, darkHousingMat);
  ipCam.position.set(CAVITY_CX + 0.7, CASTOR_H + EXT_H - PUF_WALL - 0.08, 0.18);
  ipCam.rotation.set(0.35, -0.5, 0);
  ipCam.userData.inspectable = {
    type: 'equipment',
    id: 'ip-camera',
    label: 'Visual Monitoring IP Camera',
    details: 'Streams shelf imagery for visual inspection; requires human verification for contamination.',
  };
  camerasGroup.add(ipCam);
  interactables.push(ipCam);
  disposables.push(camGeo);

  const mistCount = isSoftwareGl ? 60 : 120;
  const mistBasePositions = new Float32Array(mistCount * 3);
  const mistPositions = new Float32Array(mistCount * 3);
  const mistVelocities = new Float32Array(mistCount * 3);
  for (let i = 0; i < mistCount; i++) {
    const ly = TRAY_LEVEL_YS_1642[i % TRAY_LEVEL_YS_1642.length] + 0.09;
    const x = CAVITY_CX - 0.65 + ((i * 19) % 40) * 0.025;
    const z = (((i * 37) % 100) / 100 - 0.5) * 0.36;
    mistBasePositions[i * 3] = x;
    mistBasePositions[i * 3 + 1] = ly;
    mistBasePositions[i * 3 + 2] = z;
    mistPositions[i * 3] = x;
    mistPositions[i * 3 + 1] = ly;
    mistPositions[i * 3 + 2] = z;
    mistVelocities[i * 3] = 0.24 + (i % 5) * 0.03;
    mistVelocities[i * 3 + 1] = 0.02;
    mistVelocities[i * 3 + 2] = ((i % 7) - 3) * 0.01;
  }
  const mistGeo = new THREE.BufferGeometry();
  mistGeo.setAttribute('position', new THREE.BufferAttribute(mistPositions, 3));
  const mistMat = new THREE.PointsMaterial({ map: mistTex, size: 0.065, transparent: true, opacity: 0.38, depthWrite: false, blending: THREE.AdditiveBlending });
  const mistPoints = new THREE.Points(mistGeo, mistMat);
  root.add(mistPoints);
  disposables.push(mistGeo, mistMat);

  const airflowGroup = new THREE.Group();
  root.add(airflowGroup);
  const airflowMarkers: Array<{ mesh: THREE.Mesh; curve: THREE.CatmullRomCurve3; offset: number }> = [];
  const arrowGeo = new THREE.ConeGeometry(0.014, 0.036, 8);
  arrowGeo.rotateX(Math.PI / 2);
  const arrowMat = new THREE.MeshBasicMaterial({ color: 0x47c98e, transparent: true, opacity: 0.8 });
  const lineMat = new THREE.LineBasicMaterial({ color: 0x47c98e, transparent: true, opacity: 0.28 });
  disposables.push(arrowGeo, arrowMat, lineMat);

  TRAY_LEVEL_YS_1642.forEach((ly, idx) => {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-EXT_W / 2 - 0.16, CASTOR_H + 0.34, 0),
      new THREE.Vector3(-EXT_W / 2 + PUF_WALL + 0.05, ly + 0.06, -0.06),
      new THREE.Vector3(CAVITY_CX, ly + 0.11, (idx % 2 === 0 ? -1 : 1) * 0.08),
      new THREE.Vector3(EXT_W / 2 - TECH_W - PUF_WALL - 0.1, ly + 0.14, 0),
      new THREE.Vector3(EXT_W / 2 - TECH_W - PUF_WALL - 0.18, CASTOR_H + EXT_H + 0.04, 0),
    ]);
    const lGeo = new THREE.BufferGeometry().setFromPoints(curve.getPoints(26));
    airflowGroup.add(new THREE.Line(lGeo, lineMat));
    disposables.push(lGeo);
    for (let k = 0; k < 2; k++) {
      const m = new THREE.Mesh(arrowGeo, arrowMat);
      airflowGroup.add(m);
      airflowMarkers.push({ mesh: m, curve, offset: (idx * 0.15 + k * 0.5) % 1 });
    }
  });

  const hepaHL = createAlertWireframe(0.4, 0.4, 0.44, -EXT_W / 2 - 0.16, CASTOR_H + 0.34, 0);
  const doorHL = createAlertWireframe(CAVITY_W + 0.04, EXT_H - 0.08, 0.1, CAVITY_CX, bodyCenterY, doorZ);
  const hvacHL = createAlertWireframe(TECH_W + 0.04, EXT_H - 0.1, EXT_D + 0.04, TECH_CX, bodyCenterY, 0);
  const exhaustHL = createAlertWireframe(0.28, 0.18, 0.28, EXT_W / 2 - TECH_W - PUF_WALL - 0.18, CASTOR_H + EXT_H + 0.07, 0);
  root.add(hepaHL.mesh, doorHL.mesh, hvacHL.mesh, exhaustHL.mesh);
  highlightBoxes.hepa = hepaHL;
  highlightBoxes.door = doorHL;
  highlightBoxes.hvac = hvacHL;
  highlightBoxes.humidifier = hvacHL;
  highlightBoxes.exhaust = exhaustHL;

  const calloutAnchors: CalloutAnchor[] = [
    { id: 'c-hepa', label: 'Lower HEPA + UV-C Air', badge: 'H13/H14 + Duct', position: new THREE.Vector3(-EXT_W / 2 - 0.16, CASTOR_H + 0.56, 0.08), preset: 'hepa_unit' },
    { id: 'c-puf', label: '75 mm PUF Core', badge: 'SS304 + MS/GI', position: new THREE.Vector3(-EXT_W / 2 + 0.04, 1.35, 0.25), preset: 'side' },
    { id: 'c-tray', label: 'SS304 Mycelium Tray', badge: 'Sprinkler · Spray', position: new THREE.Vector3(CAVITY_CX - 0.28, TRAY_LEVEL_YS_1642[2] + 0.08, 0.22), preset: 'rack_closeup' },
    { id: 'c-hmi', label: '7–10" PLC HMI', badge: 'Siemens / Modicon', position: new THREE.Vector3(TECH_CX, bodyCenterY + 0.48, EXT_D / 2 + 0.06), preset: 'door_airlock' },
    { id: 'c-door', label: 'Double-Gasket Door', badge: 'EPDM + Comp. Latch', position: new THREE.Vector3(CAVITY_CX + 0.16, 1.05, EXT_D / 2 + 0.06), preset: 'front' },
    { id: 'c-sensor', label: 'SHT35 + NDIR CO₂', badge: 'Shelf Microclimate', position: new THREE.Vector3(CAVITY_CX + 0.72, TRAY_LEVEL_YS_1642[3] + 0.14, -0.14), preset: 'interior' },
    { id: 'c-tech', label: 'Technical Bay', badge: 'Heat · Cool · Feed', position: new THREE.Vector3(TECH_CX + 0.18, bodyCenterY - 0.35, EXT_D / 2 + 0.04), preset: 'tech_bay' },
  ];

  return {
    root,
    cutawayPanelsGroup,
    doorPivot,
    rightDoorPivot,
    doorStatusMat,
    fanBlades,
    inlineFanBlades,
    exhaustFanBlades,
    hvacIndicatorMat,
    hepaIndicatorMat,
    mistPoints,
    mistBasePositions,
    mistVelocities,
    airflowGroup,
    airflowMarkers,
    sensorsGroup,
    camerasGroup,
    waterLevelMesh,
    interiorLights,
    ledStripMat,
    redLightMat,
    uvAirMat,
    uvCavityMat,
    heatingLightMat,
    coolingLightMat,
    feedingFlowMat,
    sprayBarGroup,
    sprayPoints,
    sprayBasePositions,
    ...rt1642,
    trays,
    stageTextures,
    speciesStageTextures,
    bumpTextures,
    flaggedTexture,
    flaggedBumpTexture,
    highlightBoxes,
    interactables,
    explodables,
    calloutAnchors,
    sheetAssets,
    updateHmiScreen: drawHmi,
    dispose: () => {
      trays.forEach((t) => t.dispose());
      sheetAssets.dispose();
      disposables.forEach((d) => d.dispose());
    },
  };
}

function buildPolycarbonateChamber(
  maxAnisotropy: number,
  isSoftwareGl: boolean,
  trayBatchIds: string[]
): ChamberSceneHandles {
  const CHAMBER_W = 1.02;
  const CHAMBER_D = 0.61;
  const CHAMBER_H = 1.96;
  const PLINTH_H = 0.09;
  const TUBE = 0.034;
  const PLENUM_W = 0.11;
  const TRAY_CENTER_X = 0.06;

  const root = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];
  const interactables: THREE.Object3D[] = [];
  const explodables: ExplodablePart[] = [];
  const highlightBoxes: Record<string, { mesh: THREE.LineSegments; mat: THREE.LineBasicMaterial }> = {};

  const trackExplode = (object: THREE.Object3D, ox: number, oy: number, oz: number) => {
    explodables.push({
      object,
      basePos: object.position.clone(),
      offset: new THREE.Vector3(ox, oy, oz),
    });
  };

  const hepaTex = createHepaPleatTexture(maxAnisotropy);
  const meshTex = createInsectMeshTexture(maxAnisotropy);
  const {
    stages: stageTextures,
    speciesStages: speciesStageTextures,
    bumpStages: bumpTextures,
    flagged: flaggedTexture,
    flaggedBump: flaggedBumpTexture,
  } = createMyceliumSheetStageTextures(maxAnisotropy);
  const mistTex = createMistParticleTexture();
  disposables.push(
    hepaTex,
    meshTex,
    mistTex,
    flaggedTexture,
    flaggedBumpTexture,
    ...stageTextures,
    ...speciesStageTextures.oyster,
    ...speciesStageTextures.trametes,
    ...bumpTextures
  );

  const aluFrameMat = new THREE.MeshStandardMaterial({ color: 0xaab4be, roughness: 0.28, metalness: 0.85 });
  const plinthMat = new THREE.MeshStandardMaterial({ color: 0x1e252c, roughness: 0.52, metalness: 0.55 });
  const stainlessMat = new THREE.MeshStandardMaterial({ color: 0xc8d2da, roughness: 0.22, metalness: 0.88 });
  const darkHousingMat = new THREE.MeshStandardMaterial({ color: 0x252d36, roughness: 0.45, metalness: 0.5 });
  const epdmGasketMat = new THREE.MeshStandardMaterial({ color: 0x171b20, roughness: 0.9, metalness: 0.05 });
  const polycarbonateMat = new THREE.MeshPhysicalMaterial({
    color: 0xdff2fa,
    roughness: 0.08,
    metalness: 0.0,
    clearcoat: 0.75,
    transparent: true,
    opacity: isSoftwareGl ? 0.22 : 0.24,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const plenumMat = new THREE.MeshStandardMaterial({ color: 0xb7d4c8, roughness: 0.36, metalness: 0.28, transparent: true, opacity: 0.86 });
  const hepaMat = new THREE.MeshStandardMaterial({ color: 0xffffff, map: hepaTex, roughness: 0.85 });
  const insectMeshMat = new THREE.MeshStandardMaterial({ color: 0xffffff, map: meshTex, roughness: 0.5, metalness: 0.65 });
  const ledStripMat = new THREE.MeshStandardMaterial({ color: 0xf4f9ff, emissive: 0xdff2ff, emissiveIntensity: 1.1 });

  disposables.push(
    aluFrameMat,
    plinthMat,
    stainlessMat,
    darkHousingMat,
    epdmGasketMat,
    polycarbonateMat,
    plenumMat,
    hepaMat,
    insectMeshMat,
    ledStripMat
  );

  const halfW = CHAMBER_W / 2 - TUBE / 2;
  const halfD = CHAMBER_D / 2 - TUBE / 2;
  const topY = PLINTH_H + CHAMBER_H - TUBE / 2;
  const botY = PLINTH_H + TUBE / 2;
  const midH = PLINTH_H + CHAMBER_H / 2;

  const plinthGeo = new THREE.BoxGeometry(CHAMBER_W + 0.04, PLINTH_H, CHAMBER_D + 0.04);
  const plinth = new THREE.Mesh(plinthGeo, plinthMat);
  plinth.position.y = PLINTH_H / 2;
  root.add(plinth);
  disposables.push(plinthGeo);

  const addBar = (w: number, h: number, d: number, x: number, y: number, z: number) => {
    const geo = new THREE.BoxGeometry(w, h, d);
    const m = new THREE.Mesh(geo, aluFrameMat);
    m.position.set(x, y, z);
    m.castShadow = true;
    root.add(m);
    disposables.push(geo);
  };
  [
    [-halfW, -halfD],
    [halfW, -halfD],
    [-halfW, halfD],
    [halfW, halfD],
  ].forEach(([cx, cz]) => addBar(TUBE, CHAMBER_H, TUBE, cx, midH, cz));
  [botY, topY].forEach((ry) => {
    addBar(CHAMBER_W, TUBE, TUBE, 0, ry, -halfD);
    addBar(CHAMBER_W, TUBE, TUBE, 0, ry, halfD);
    addBar(TUBE, TUBE, CHAMBER_D, -halfW, ry, 0);
    addBar(TUBE, TUBE, CHAMBER_D, halfW, ry, 0);
  });

  const cutawayPanelsGroup = new THREE.Group();
  root.add(cutawayPanelsGroup);

  const panelH = CHAMBER_H - TUBE * 2;
  const panelW = CHAMBER_W - TUBE * 2;
  const panelD = CHAMBER_D - TUBE * 2;
  const sideGeo = new THREE.BoxGeometry(0.008, panelH, panelD);
  const leftPanel = new THREE.Mesh(sideGeo, polycarbonateMat);
  leftPanel.position.set(-halfW, midH, 0);
  root.add(leftPanel);
  trackExplode(leftPanel, -0.32, 0, 0);
  const rightPanel = new THREE.Mesh(sideGeo, polycarbonateMat);
  rightPanel.position.set(halfW, midH, 0);
  cutawayPanelsGroup.add(rightPanel);
  trackExplode(rightPanel, 0.32, 0, 0);
  const backGeo = new THREE.BoxGeometry(panelW, panelH, 0.008);
  const backPanel = new THREE.Mesh(backGeo, polycarbonateMat);
  backPanel.position.set(0, midH, -halfD);
  cutawayPanelsGroup.add(backPanel);
  trackExplode(backPanel, 0, 0, -0.32);
  const topGeo = new THREE.BoxGeometry(panelW, 0.008, panelD);
  const topPanel = new THREE.Mesh(topGeo, polycarbonateMat);
  topPanel.position.set(0, topY, 0);
  cutawayPanelsGroup.add(topPanel);
  trackExplode(topPanel, 0, 0.28, 0);
  disposables.push(sideGeo, backGeo, topGeo);

  const doorPivot = new THREE.Group();
  doorPivot.position.set(-halfW + TUBE / 2, PLINTH_H + TUBE, halfD);
  root.add(doorPivot);
  trackExplode(doorPivot, 0, 0, 0.38);

  const doorW = CHAMBER_W - TUBE * 1.6;
  const doorH = CHAMBER_H - TUBE * 2;
  const doorGlassGeo = new THREE.BoxGeometry(doorW - 0.04, doorH - 0.04, 0.008);
  const doorGlass = new THREE.Mesh(doorGlassGeo, polycarbonateMat);
  doorGlass.position.set(doorW / 2, doorH / 2, 0);
  doorGlass.userData.inspectable = {
    type: 'equipment',
    id: 'poly-door',
    label: 'Single-Door Polycarbonate Frame + EPDM Seal',
    details: '3 ft × 2 ft × 6 ft 5 in transparent polycarbonate chamber with 4 cultivation levels.',
  };
  doorPivot.add(doorGlass);
  interactables.push(doorGlass);
  disposables.push(doorGlassGeo);

  const doorStatusMat = new THREE.MeshStandardMaterial({ color: 0x2e9e6b, emissive: 0x2e9e6b, emissiveIntensity: 1.2 });
  const doorBeaconGeo = new THREE.BoxGeometry(0.045, 0.016, 0.022);
  const doorBeacon = new THREE.Mesh(doorBeaconGeo, doorStatusMat);
  doorBeacon.position.set(halfW - 0.08, topY + 0.012, halfD);
  root.add(doorBeacon);
  disposables.push(doorStatusMat, doorBeaconGeo);

  const plenumGeo = new THREE.BoxGeometry(PLENUM_W, CHAMBER_H - TUBE * 2.4, CHAMBER_D - TUBE * 3);
  const plenumBox = new THREE.Mesh(plenumGeo, plenumMat);
  plenumBox.position.set(-CHAMBER_W / 2 + TUBE + PLENUM_W / 2, midH, 0);
  root.add(plenumBox);
  disposables.push(plenumGeo);

  const sheetAssets = createSheetSharedAssets();
  const trays: SheetTrayHandle[] = [];
  TRAY_LEVEL_YS_POLY.forEach((ly, idx) => {
    const batchId = trayBatchIds[idx] ?? `UHB-2026-0${idx + 1}`;
    const texIdx = idx % stageTextures.length;
    const trayHandle = buildSheetTray(sheetAssets, stageTextures[texIdx], bumpTextures[texIdx], idx, batchId, 1.0, 1.0, 0.028, 0.068, 0.56);
    trayHandle.group.position.set(TRAY_CENTER_X, ly, 0);
    root.add(trayHandle.group);
    trays.push(trayHandle);
    interactables.push(trayHandle.hitMesh);
    trackExplode(trayHandle.group, 0.14, 0, 0.16 + idx * 0.04);
    const hl = createAlertWireframe(TRAY_W + 0.04, 0.12, TRAY_D + 0.04, TRAY_CENTER_X, ly + 0.03, 0);
    root.add(hl.mesh);
    highlightBoxes[`rack-${idx}`] = hl;
  });

  const hepaBoxGeo = new THREE.BoxGeometry(0.24, 0.24, 0.28);
  const hepaBox = new THREE.Mesh(hepaBoxGeo, darkHousingMat);
  hepaBox.position.set(-CHAMBER_W / 2 - 0.2, PLINTH_H + 0.22, 0);
  hepaBox.userData.inspectable = {
    type: 'equipment',
    id: 'poly-hepa-module',
    label: 'H13 HEPA Module + Inline Supply',
    details: 'Compact HEPA inlet delivering filtered fresh air into polycarbonate plenum.',
  };
  root.add(hepaBox);
  interactables.push(hepaBox);

  const inlineFanBlades: THREE.Object3D[] = [];
  const hepaIndicatorMat = new THREE.MeshStandardMaterial({ color: 0x2e9e6b, emissive: 0x2e9e6b, emissiveIntensity: 1.1 });
  const hvacIndicatorMat = new THREE.MeshStandardMaterial({ color: 0xea7a38, emissive: 0xea7a38, emissiveIntensity: 1.0 });
  const waterGeo = new THREE.BoxGeometry(0.068, 0.2, 0.03);
  const waterMat = new THREE.MeshStandardMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.8 });
  const waterLevelMesh = new THREE.Mesh(waterGeo, waterMat);
  waterLevelMesh.position.set(-CHAMBER_W / 2 - 0.2, PLINTH_H + 0.65, 0.16);
  root.add(waterLevelMesh);

  const exhaustFanBlades: THREE.Object3D[] = [];
  const fanBlades: THREE.Object3D[] = [];
  const pt1 = new THREE.PointLight(0xeef8ff, 1.7, 3.2, 1.5);
  pt1.position.set(TRAY_CENTER_X, topY - 0.16, 0);
  root.add(pt1);
  const interiorLights = [pt1];

  const rtPoly = buildRealTimeEffectsForChamber({
    root,
    cx: TRAY_CENTER_X,
    ceilingY: topY - 0.03,
    floorY: PLINTH_H + TUBE,
    spanW: 0.72,
    trayYs: TRAY_LEVEL_YS_POLY,
    mistTex,
    ss304Mat: stainlessMat,
    interactables,
    disposables,
    feedCurvePoints: [
      new THREE.Vector3(-CHAMBER_W / 2 - 0.2, PLINTH_H + 0.26, 0.05),
      new THREE.Vector3(-CHAMBER_W / 2 + TUBE + 0.08, PLINTH_H + 0.34, 0.02),
      new THREE.Vector3(TRAY_CENTER_X, TRAY_LEVEL_YS_POLY[0] + 0.06, 0),
    ],
    inletUvPos: new THREE.Vector3(-CHAMBER_W / 2 - 0.06, PLINTH_H + 0.24, 0),
    isSoftwareGl,
  });

  const sensorsGroup = new THREE.Group();
  root.add(sensorsGroup);
  const camerasGroup = new THREE.Group();
  root.add(camerasGroup);

  const mistGeo = new THREE.BufferGeometry();
  const mistBasePositions = new Float32Array(60 * 3);
  const mistPositions = new Float32Array(60 * 3);
  const mistVelocities = new Float32Array(60 * 3);
  for (let i = 0; i < 60; i++) {
    const ly = TRAY_LEVEL_YS_POLY[i % 4] + 0.08;
    mistBasePositions[i * 3] = -0.25;
    mistBasePositions[i * 3 + 1] = ly;
    mistBasePositions[i * 3 + 2] = (((i * 37) % 100) / 100 - 0.5) * 0.34;
    mistPositions[i * 3] = -0.25 + (i % 10) * 0.05;
    mistPositions[i * 3 + 1] = ly;
    mistPositions[i * 3 + 2] = mistBasePositions[i * 3 + 2];
    mistVelocities[i * 3] = 0.22;
    mistVelocities[i * 3 + 1] = 0.02;
    mistVelocities[i * 3 + 2] = 0;
  }
  mistGeo.setAttribute('position', new THREE.BufferAttribute(mistPositions, 3));
  const mistMat = new THREE.PointsMaterial({ map: mistTex, size: 0.06, transparent: true, opacity: 0.4, depthWrite: false });
  const mistPoints = new THREE.Points(mistGeo, mistMat);
  root.add(mistPoints);

  const airflowGroup = new THREE.Group();
  root.add(airflowGroup);
  const airflowMarkers: Array<{ mesh: THREE.Mesh; curve: THREE.CatmullRomCurve3; offset: number }> = [];
  const arrowGeo = new THREE.ConeGeometry(0.012, 0.032, 8);
  arrowGeo.rotateX(Math.PI / 2);
  const arrowMat = new THREE.MeshBasicMaterial({ color: 0x47c98e, transparent: true, opacity: 0.78 });
  const lineMat = new THREE.LineBasicMaterial({ color: 0x47c98e, transparent: true, opacity: 0.28 });
  TRAY_LEVEL_YS_POLY.forEach((ly, idx) => {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-CHAMBER_W / 2 - 0.14, PLINTH_H + 0.22, 0),
      new THREE.Vector3(-CHAMBER_W / 2 + TUBE + PLENUM_W * 0.5, ly + 0.08, 0),
      new THREE.Vector3(0.32, ly + 0.14, 0),
      new THREE.Vector3(0.24, PLINTH_H + CHAMBER_H + 0.04, 0),
    ]);
    const lGeo = new THREE.BufferGeometry().setFromPoints(curve.getPoints(24));
    airflowGroup.add(new THREE.Line(lGeo, lineMat));
    disposables.push(lGeo);
    const m = new THREE.Mesh(arrowGeo, arrowMat);
    airflowGroup.add(m);
    airflowMarkers.push({ mesh: m, curve, offset: (idx * 0.22) % 1 });
  });
  disposables.push(hepaBoxGeo, hepaIndicatorMat, hvacIndicatorMat, waterGeo, waterMat, mistGeo, mistMat, arrowGeo, arrowMat, lineMat);

  const calloutAnchors: CalloutAnchor[] = [
    { id: 'cp-hepa', label: 'H13 HEPA Module', badge: 'Inline Supply', position: new THREE.Vector3(-CHAMBER_W / 2 - 0.2, PLINTH_H + 0.36, 0.14), preset: 'hepa_unit' },
    { id: 'cp-plenum', label: 'Air Plenum Duct', badge: 'Anti-Dead-Air', position: new THREE.Vector3(-CHAMBER_W / 2 + TUBE + PLENUM_W * 0.5, midH + 0.25, 0.15), preset: 'side' },
    { id: 'cp-tray', label: 'Removable Tray L3', badge: 'Sprinkler · Spray', position: new THREE.Vector3(TRAY_CENTER_X, TRAY_LEVEL_YS_POLY[2] + 0.08, 0.2), preset: 'rack_closeup' },
    { id: 'cp-door', label: 'Polycarbonate Door', badge: 'EPDM Gasket', position: new THREE.Vector3(0.05, midH, halfD + 0.04), preset: 'door_airlock' },
    { id: 'cp-exhaust', label: 'Filtered Exhaust', badge: 'CO₂ Purge', position: new THREE.Vector3(0.24, PLINTH_H + CHAMBER_H + 0.14, 0), preset: 'top' },
  ];

  return {
    root,
    cutawayPanelsGroup,
    doorPivot,
    rightDoorPivot: null,
    doorStatusMat,
    fanBlades,
    inlineFanBlades,
    exhaustFanBlades,
    hvacIndicatorMat,
    hepaIndicatorMat,
    mistPoints,
    mistBasePositions,
    mistVelocities,
    airflowGroup,
    airflowMarkers,
    sensorsGroup,
    camerasGroup,
    waterLevelMesh,
    interiorLights,
    ledStripMat,
    ...rtPoly,
    trays,
    stageTextures,
    speciesStageTextures,
    bumpTextures,
    flaggedTexture,
    flaggedBumpTexture,
    highlightBoxes,
    interactables,
    explodables,
    calloutAnchors,
    sheetAssets,
    dispose: () => {
      trays.forEach((t) => t.dispose());
      sheetAssets.dispose();
      disposables.forEach((d) => d.dispose());
    },
  };
}


/**
 * Client Custom Specification Chamber (`client_4x3_2ft` - Option A):
 * 4 ft (1.22 m) L × 3 ft (0.915 m) W × ~6.2 ft (1.89 m enclosure + 0.08 m feet)
 * 3 vertical shelf tiers spaced ~2 ft (0.61 m) apart with ultrasonic humidifier,
 * sterilized uniform airflow (HEPA + UV-C inlet + full duct + exhaust),
 * feeding pan + pipework, heating/cooling/red/UV lights, NPK/pH probe, and 1-shot spray bar.
 */
function buildClient4x3Chamber(
  maxAnisotropy: number,
  isSoftwareGl: boolean,
  trayBatchIds: string[]
): ChamberSceneHandles {
  const CAB_W = 1.22; // 4 ft length
  const CAB_D = 0.915; // 3 ft width/depth
  const CAB_H = 1.89; // ~6.2 ft enclosure
  const FOOT_H = 0.08;
  const WALL = 0.055;
  const PLENUM_W = 0.095;
  const TRAY_CENTER_X = 0.04;
  const midY = FOOT_H + CAB_H / 2;
  const halfW = CAB_W / 2;
  const halfD = CAB_D / 2;

  const root = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];
  const interactables: THREE.Object3D[] = [];
  const explodables: ExplodablePart[] = [];
  const trackExplode = (object: THREE.Object3D, dx: number, dy: number, dz: number) => {
    explodables.push({
      object,
      basePos: object.position.clone(),
      offset: new THREE.Vector3(dx, dy, dz),
    });
  };

  const highlightBoxes: Record<string, { mesh: THREE.LineSegments; mat: THREE.LineBasicMaterial }> = {};
  const sheetAssets = createSheetSharedAssets();
  const {
    stages: stageTextures,
    speciesStages: speciesStageTextures,
    bumpStages: bumpTextures,
    flagged: flaggedTexture,
    flaggedBump: flaggedBumpTexture,
  } = createMyceliumSheetStageTextures(maxAnisotropy);
  const mistTex = createMistParticleTexture();
  disposables.push(
    mistTex,
    flaggedTexture,
    flaggedBumpTexture,
    ...stageTextures,
    ...speciesStageTextures.oyster,
    ...speciesStageTextures.trametes,
    ...bumpTextures
  );

  const ss304Mat = new THREE.MeshStandardMaterial({ color: 0xc2cbd4, roughness: 0.28, metalness: 0.78 });
  const powderMat = new THREE.MeshStandardMaterial({ color: 0x3b4752, roughness: 0.42, metalness: 0.55 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x1e252c, roughness: 0.52, metalness: 0.4 });
  const epdmMat = new THREE.MeshStandardMaterial({ color: 0x15181c, roughness: 0.85, metalness: 0.05 });
  const polyGlassMat = new THREE.MeshPhysicalMaterial({
    color: 0xe6f4ff,
    roughness: 0.08,
    metalness: 0.02,
    transmission: 0.65,
    transparent: true,
    opacity: 0.34,
  });
  const hepaMat = new THREE.MeshStandardMaterial({ color: 0xf4f7f5, roughness: 0.78, metalness: 0.05 });
  const copperMat = new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.3, metalness: 0.8 });
  const ledStripMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xdff6ff,
    emissiveIntensity: 1.5,
  });
  const redLightMat = new THREE.MeshStandardMaterial({
    color: 0xff2a4b,
    emissive: 0xdc2626,
    emissiveIntensity: 0.95,
  });
  const uvAirMat = new THREE.MeshStandardMaterial({
    color: 0x8b5cf6,
    emissive: 0x7c3aed,
    emissiveIntensity: 1.35,
  });
  const uvCavityMat = new THREE.MeshStandardMaterial({
    color: 0xa78bfa,
    emissive: 0x7c3aed,
    emissiveIntensity: 0.08,
  });
  const doorStatusMat = new THREE.MeshStandardMaterial({
    color: 0x2e9e6b,
    emissive: 0x2e9e6b,
    emissiveIntensity: 0.95,
  });
  const hepaIndicatorMat = new THREE.MeshStandardMaterial({
    color: 0x2e9e6b,
    emissive: 0x2e9e6b,
    emissiveIntensity: 1.1,
  });
  const hvacIndicatorMat = new THREE.MeshStandardMaterial({
    color: 0xea7a38,
    emissive: 0xea7a38,
    emissiveIntensity: 0.95,
  });
  const heatingLightMat = new THREE.MeshStandardMaterial({
    color: 0xf97316,
    emissive: 0xf97316,
    emissiveIntensity: 0.2,
  });
  const coolingLightMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x38bdf8,
    emissiveIntensity: 0.95,
  });
  const feedingFlowMat = new THREE.MeshStandardMaterial({
    color: 0x22d3ee,
    emissive: 0x06b6d4,
    emissiveIntensity: 0.65,
    transparent: true,
    opacity: 0.85,
  });
  disposables.push(
    ss304Mat,
    powderMat,
    darkMat,
    epdmMat,
    polyGlassMat,
    hepaMat,
    copperMat,
    ledStripMat,
    redLightMat,
    uvAirMat,
    uvCavityMat,
    doorStatusMat,
    hepaIndicatorMat,
    hvacIndicatorMat,
    heatingLightMat,
    coolingLightMat,
    feedingFlowMat
  );

  // Feet
  [
    [-halfW + 0.08, -halfD + 0.08],
    [halfW - 0.08, -halfD + 0.08],
    [-halfW + 0.08, halfD - 0.08],
    [halfW - 0.08, halfD - 0.08],
  ].forEach(([fx, fz]) => addCastor(root, fx, fz, ss304Mat, darkMat, disposables));

  // Enclosed Cabinet Shell (4 ft × 3 ft × 6.2 ft)
  const floorGeo = new THREE.BoxGeometry(CAB_W, WALL, CAB_D);
  const floorMesh = new THREE.Mesh(floorGeo, ss304Mat);
  floorMesh.position.set(0, FOOT_H + WALL / 2, 0);
  floorMesh.receiveShadow = true;
  root.add(floorMesh);

  const roofGeo = new THREE.BoxGeometry(CAB_W, WALL, CAB_D);
  const roofMesh = new THREE.Mesh(roofGeo, powderMat);
  roofMesh.position.set(0, FOOT_H + CAB_H - WALL / 2, 0);
  roofMesh.castShadow = true;
  root.add(roofMesh);
  trackExplode(roofMesh, 0, 0.36, 0);

  const backGeo = new THREE.BoxGeometry(CAB_W, CAB_H - WALL * 2, WALL);
  const backMesh = new THREE.Mesh(backGeo, ss304Mat);
  backMesh.position.set(0, midY, -halfD + WALL / 2);
  root.add(backMesh);

  const sideGeo = new THREE.BoxGeometry(WALL, CAB_H - WALL * 2, CAB_D - WALL);
  const leftWall = new THREE.Mesh(sideGeo, powderMat);
  leftWall.position.set(-halfW + WALL / 2, midY, -WALL / 2);
  const rightWall = new THREE.Mesh(sideGeo, powderMat);
  rightWall.position.set(halfW - WALL / 2, midY, -WALL / 2);
  root.add(leftWall, rightWall);
  disposables.push(floorGeo, roofGeo, backGeo, sideGeo);

  const cutawayPanelsGroup = new THREE.Group();
  root.add(cutawayPanelsGroup);
  const sideWinGeo = new THREE.BoxGeometry(0.012, CAB_H * 0.72, CAB_D * 0.65);
  const rightSideWin = new THREE.Mesh(sideWinGeo, polyGlassMat);
  rightSideWin.position.set(halfW + 0.002, midY, 0);
  cutawayPanelsGroup.add(rightSideWin);
  disposables.push(sideWinGeo);

  // Vertical Stanchions supporting 3 Shelf Tiers (~2 ft apart)
  const postGeo = new THREE.BoxGeometry(0.032, CAB_H - WALL * 2, 0.032);
  [-0.44, 0.48].forEach((px) => {
    [-halfD + 0.14, halfD - 0.14].forEach((pz) => {
      const post = new THREE.Mesh(postGeo, ss304Mat);
      post.position.set(px, midY, pz);
      root.add(post);
    });
  });
  disposables.push(postGeo);

  // 3 Vertical Shelf Tiers (~2 ft / 0.61 m apart)
  const trays: SheetTrayHandle[] = [];
  TRAY_LEVEL_YS_4X3.forEach((ly, idx) => {
    const batchId = trayBatchIds[idx] ?? `UHB-2026-0${idx + 1}`;
    const texIdx = idx % stageTextures.length;
    const trayHandle = buildSheetTray(
      sheetAssets,
      stageTextures[texIdx],
      bumpTextures[texIdx],
      idx,
      batchId,
      0.92,
      0.86,
      0.078,
      0.088,
      0.72
    );
    trayHandle.group.position.set(TRAY_CENTER_X, ly, 0.02);
    root.add(trayHandle.group);
    trays.push(trayHandle);
    interactables.push(trayHandle.hitMesh);
    trackExplode(trayHandle.group, 0, 0, 0.22 + idx * 0.04);

    const hl = createAlertWireframe(0.92, 0.14, 0.66, TRAY_CENTER_X, ly + 0.03, 0.02);
    root.add(hl.mesh);
    highlightBoxes[`rack-${idx}`] = hl;
  });

  // Sealed Front Viewing Door
  const doorH = CAB_H - WALL * 2;
  const doorW = CAB_W - WALL * 2;
  const doorPivot = new THREE.Group();
  doorPivot.position.set(-halfW + WALL, FOOT_H + WALL, halfD - 0.015);
  root.add(doorPivot);
  trackExplode(doorPivot, 0, 0, 0.36);

  const stileVGeo = new THREE.BoxGeometry(0.058, doorH, 0.038);
  const stileHGeo = new THREE.BoxGeometry(doorW, 0.058, 0.038);
  const dL = new THREE.Mesh(stileVGeo, powderMat);
  dL.position.set(0.029, doorH / 2, 0);
  const dR = new THREE.Mesh(stileVGeo, powderMat);
  dR.position.set(doorW - 0.029, doorH / 2, 0);
  const dT = new THREE.Mesh(stileHGeo, powderMat);
  dT.position.set(doorW / 2, doorH - 0.029, 0);
  const dB = new THREE.Mesh(stileHGeo, powderMat);
  dB.position.set(doorW / 2, 0.029, 0);
  const dWinGeo = new THREE.BoxGeometry(doorW - 0.116, doorH - 0.116, 0.016);
  const dWin = new THREE.Mesh(dWinGeo, polyGlassMat);
  dWin.position.set(doorW / 2, doorH / 2, 0);
  const gaskVGeo = new THREE.BoxGeometry(0.014, doorH - 0.02, 0.016);
  const gL = new THREE.Mesh(gaskVGeo, epdmMat);
  gL.position.set(0.02, doorH / 2, -0.022);
  const gR = new THREE.Mesh(gaskVGeo, epdmMat);
  gR.position.set(doorW - 0.02, doorH / 2, -0.022);
  const doorLedGeo = new THREE.BoxGeometry(0.18, 0.02, 0.016);
  const doorLed = new THREE.Mesh(doorLedGeo, doorStatusMat);
  doorLed.position.set(doorW / 2, doorH - 0.03, 0.025);
  const doorInspect = {
    type: 'equipment' as const,
    id: 'door-4x3',
    label: 'EPDM Double-Sealed Viewing Door (4×3 ft Cabinet)',
    details: 'Full-height inspection window with perimeter EPDM compression seal & magnetic interlock switch.',
  };
  [dL, dR, dT, dB, dWin].forEach((m) => {
    m.userData.inspectable = doorInspect;
    interactables.push(m);
  });
  doorPivot.add(dL, dR, dT, dB, dWin, gL, gR, doorLed);
  disposables.push(stileVGeo, stileHGeo, dWinGeo, gaskVGeo, doorLedGeo);

  // Right Side Panel: 7-10" HMI Touchscreen + Heating/Cooling Lamps + Ultrasonic Humidifier + Feeding Pan & Pipe
  const sidePod = new THREE.Group();
  sidePod.position.set(halfW + 0.09, FOOT_H + 0.9, 0.12);
  root.add(sidePod);

  const podChassisGeo = new THREE.BoxGeometry(0.18, 1.38, 0.44);
  const podChassis = new THREE.Mesh(podChassisGeo, powderMat);
  podChassis.userData.inspectable = {
    type: 'equipment',
    id: 'tech-bay',
    label: 'Side Control Pod (PLC / HMI / Heat-Cool / Humidifier)',
    details: 'Houses industrial PLC, Heating/Cooling indicator lamps, and ultrasonic mist generator.',
  };
  sidePod.add(podChassis);
  interactables.push(podChassis);

  const hmiCanvas = document.createElement('canvas');
  hmiCanvas.width = 512;
  hmiCanvas.height = 640;
  const hmiCtx = hmiCanvas.getContext('2d')!;
  const hmiTex = new THREE.CanvasTexture(hmiCanvas);
  hmiTex.colorSpace = THREE.SRGBColorSpace;
  hmiTex.anisotropy = maxAnisotropy;
  const drawHmi = (p: HmiScreenPayload) => {
    hmiCtx.fillStyle = '#07131a';
    hmiCtx.fillRect(0, 0, hmiCanvas.width, hmiCanvas.height);
    hmiCtx.fillStyle = '#0f2733';
    hmiCtx.fillRect(0, 0, hmiCanvas.width, 56);
    hmiCtx.fillStyle = '#38bdf8';
    hmiCtx.font = 'bold 20px monospace';
    hmiCtx.fillText('CLIENT 4x3x6.2 FT PLC HMI', 16, 36);
    hmiCtx.fillStyle = p.ok ? '#34d399' : '#f87171';
    hmiCtx.fillRect(420, 14, 76, 28);
    hmiCtx.fillStyle = '#04120c';
    hmiCtx.font = 'bold 16px monospace';
    hmiCtx.fillText(p.ok ? 'RUN' : 'WARN', 436, 34);
    const rows = [
      ['TEMP', `${p.temp.toFixed(1)}C -> ${p.tempSetpoint.toFixed(1)}C`, '#fbbf24'],
      ['RH  ', `${p.rh.toFixed(0)}% -> ${p.rhTarget.toFixed(0)}%`, '#38bdf8'],
      ['CO2 ', `${Math.round(p.co2)} -> ${Math.round(p.co2Target)} ppm`, '#4ade80'],
      ['AIR ', `${p.esp32State} | ${p.airflowM3h.toFixed(0)} m3/h`, '#67e8f9'],
      ['H2O ', `${p.waterPct.toFixed(0)}% | dP ${p.hepaDp.toFixed(0)} Pa`, '#a5b4fc'],
    ];
    rows.forEach(([k, v, col], idx) => {
      const y = 104 + idx * 54;
      hmiCtx.fillStyle = '#0d1d26';
      hmiCtx.fillRect(14, y - 34, 484, 44);
      hmiCtx.fillStyle = '#94a3b8';
      hmiCtx.font = 'bold 18px monospace';
      hmiCtx.fillText(k, 26, y - 6);
      hmiCtx.fillStyle = col;
      hmiCtx.fillText(v, 110, y - 6);
    });
    hmiTex.needsUpdate = true;
  };
  drawHmi({
    temp: 24.4,
    tempSetpoint: 24.5,
    rh: 87,
    rhTarget: 87,
    co2: 920,
    co2Target: 950,
    chamberDp: 14,
    hepaDp: 120,
    airflowM3h: 184,
    doorOpen: false,
    waterPct: 88,
    lightingOn: true,
    esp32State: 'MAINTAINING',
    ok: true,
  });

  const hmiMat = new THREE.MeshStandardMaterial({ map: hmiTex, emissiveMap: hmiTex, emissive: 0xffffff, emissiveIntensity: 0.72, roughness: 0.2 });
  const hmiScreenGeo = new THREE.PlaneGeometry(0.28, 0.2);
  const hmiMesh = new THREE.Mesh(hmiScreenGeo, hmiMat);
  hmiMesh.position.set(0.095, 0.4, 0);
  hmiMesh.rotation.y = Math.PI / 2;
  hmiMesh.userData.inspectable = {
    type: 'equipment',
    id: 'plc-hmi',
    label: '7–10" Industrial PLC Touchscreen HMI',
    details: 'Tap to inspect live Temp, RH, CO₂, NPK/pH, Sterilized Airflow, Heating/Cooling/Red/UV-C, 30-Day Growth & BOD/BOM export.',
  };
  sidePod.add(hmiMesh);
  interactables.push(hmiMesh);

  // Heating (amber), Cooling (cyan), and HVAC status lamps
  const lampGeo = new THREE.BoxGeometry(0.014, 0.022, 0.09);
  const heatLamp = new THREE.Mesh(lampGeo, heatingLightMat);
  heatLamp.position.set(0.092, 0.56, -0.11);
  const coolLamp = new THREE.Mesh(lampGeo, coolingLightMat);
  coolLamp.position.set(0.092, 0.56, 0.01);
  const hvacLamp = new THREE.Mesh(lampGeo, hvacIndicatorMat);
  hvacLamp.position.set(0.092, 0.56, 0.12);
  heatLamp.userData.inspectable = {
    type: 'equipment',
    id: 'heating-cooling-lights',
    label: 'Heating (Amber) & Cooling (Cyan) Status Lights',
    details: 'Active thermal control indicators driven by PLC PID loops.',
  };
  coolLamp.userData.inspectable = heatLamp.userData.inspectable;
  sidePod.add(heatLamp, coolLamp, hvacLamp);
  interactables.push(heatLamp, coolLamp);

  // Sight glass water level
  const waterGeo = new THREE.BoxGeometry(0.02, 0.24, 0.06);
  const waterMat = new THREE.MeshStandardMaterial({ color: 0x38bdf8, emissive: 0x0c4a6e, emissiveIntensity: 0.45, transparent: true, opacity: 0.86 });
  const waterLevelMesh = new THREE.Mesh(waterGeo, waterMat);
  waterLevelMesh.position.set(0.088, -0.34, 0.11);
  sidePod.add(waterLevelMesh);

  // Ultrasonic Humidifier Unit
  const ultraGeo = new THREE.CylinderGeometry(0.08, 0.085, 0.24, 16);
  const ultraMat = new THREE.MeshStandardMaterial({ color: 0x0ea5e9, roughness: 0.25, transparent: true, opacity: 0.8 });
  const ultraMesh = new THREE.Mesh(ultraGeo, ultraMat);
  ultraMesh.position.set(0, -0.42, -0.09);
  ultraMesh.userData.inspectable = {
    type: 'equipment',
    id: 'ultrasonic-humidifier',
    label: 'Ultrasonic Piezo Humidifier (1.7 MHz)',
    details: 'Produces sterile micro-droplet fog injected evenly across all 3 shelf tiers.',
  };
  sidePod.add(ultraMesh);
  interactables.push(ultraMesh);

  // Feeding Pan & Supply Pipework into Chamber Bottom Tier
  const feedPanGeo = new THREE.BoxGeometry(0.28, 0.14, 0.34);
  const feedPan = new THREE.Mesh(feedPanGeo, ss304Mat);
  feedPan.position.set(halfW + 0.17, FOOT_H + 0.16, -0.22);
  feedPan.userData.inspectable = {
    type: 'equipment',
    id: 'feeding-pan',
    label: 'Nutrient Feeding Pan & Supply Pipe',
    details: 'SS304 feeding pan with gravity/solenoid feed pipe supplying moisture & nutrient broth into the chamber.',
  };
  root.add(feedPan);
  interactables.push(feedPan);

  const feedPipeGeo = new THREE.CylinderGeometry(0.014, 0.014, 0.44, 12);
  feedPipeGeo.rotateZ(Math.PI / 2);
  const feedPipe = new THREE.Mesh(feedPipeGeo, feedingFlowMat);
  feedPipe.position.set(halfW - 0.04, FOOT_H + 0.2, -0.22);
  feedPipe.userData.inspectable = feedPan.userData.inspectable;
  root.add(feedPipe);
  interactables.push(feedPipe);

  disposables.push(podChassisGeo, hmiTex, hmiMat, hmiScreenGeo, lampGeo, waterGeo, waterMat, ultraGeo, ultraMat, feedPanGeo, feedPipeGeo);

  // Left Lower Side: H13 HEPA Inlet + Inline Supply Fan + Shielded UV-C Air Sterilizer + Full Duct + Circulation Fans + Upper Opposite Exhaust
  const hepaAssembly = new THREE.Group();
  hepaAssembly.position.set(-halfW - 0.14, FOOT_H + 0.28, 0);
  root.add(hepaAssembly);
  trackExplode(hepaAssembly, -0.32, 0, 0);

  const ahuGeo = new THREE.BoxGeometry(0.28, 0.3, 0.34);
  const ahuMesh = new THREE.Mesh(ahuGeo, powderMat);
  ahuMesh.userData.inspectable = {
    type: 'equipment',
    id: 'h14-inlet-ahu',
    label: 'H13 HEPA Fresh-Air Inlet + Inline Fan',
    details: 'Filters incoming room air through H13 HEPA before inline UV-C air sterilization and vertical duct distribution.',
  };
  hepaAssembly.add(ahuMesh);
  interactables.push(ahuMesh);

  const pleatGeo = new THREE.BoxGeometry(0.024, 0.22, 0.28);
  const pleat = new THREE.Mesh(pleatGeo, hepaMat);
  pleat.position.set(-0.145, 0, 0);
  hepaAssembly.add(pleat);

  const hepaBarGeo = new THREE.BoxGeometry(0.2, 0.018, 0.014);
  const hepaBar = new THREE.Mesh(hepaBarGeo, hepaIndicatorMat);
  hepaBar.position.set(0, 0.13, 0.175);
  hepaAssembly.add(hepaBar);

  const inlineFanBlades: THREE.Object3D[] = [];
  const inlineRotor = new THREE.Group();
  inlineRotor.position.set(0.04, 0, 0);
  const ibGeo = new THREE.BoxGeometry(0.012, 0.18, 0.032);
  for (let i = 0; i < 4; i++) {
    const b = new THREE.Mesh(ibGeo, ss304Mat);
    b.rotation.x = (i / 4) * Math.PI * 2;
    inlineRotor.add(b);
  }
  hepaAssembly.add(inlineRotor);
  inlineFanBlades.push(inlineRotor);

  const uvAirGeo = new THREE.CylinderGeometry(0.015, 0.015, 0.22, 12);
  uvAirGeo.rotateX(Math.PI / 2);
  const uvAirTube = new THREE.Mesh(uvAirGeo, uvAirMat);
  uvAirTube.position.set(0.11, 0.07, 0);
  uvAirTube.userData.inspectable = {
    type: 'equipment',
    id: 'uv-air-sterilizer',
    label: 'Shielded Inline UV-C (254 nm) Air Sterilizer',
    details: 'Sterilizes incoming HEPA air stream prior to shelf distribution so chamber airflow remains contaminant-free.',
  };
  hepaAssembly.add(uvAirTube);
  interactables.push(uvAirTube);

  const ductGeo = new THREE.BoxGeometry(PLENUM_W * 0.72, CAB_H - WALL * 2.4, 0.42);
  const ductMat = new THREE.MeshStandardMaterial({ color: 0x9fc7b7, roughness: 0.3, metalness: 0.4, transparent: true, opacity: 0.78 });
  const ductMesh = new THREE.Mesh(ductGeo, ductMat);
  ductMesh.position.set(-halfW + WALL + 0.04, midY, 0);
  ductMesh.userData.inspectable = {
    type: 'equipment',
    id: 'air-distribution-duct',
    label: 'Full-Height Uniform Air-Distribution Duct',
    details: 'Balances static pressure across all 3 vertical shelf tiers (2 ft spacing) for uniform laminar sweep.',
  };
  root.add(ductMesh);
  interactables.push(ductMesh);

  // Small circulation fans at each 2-ft shelf tier
  const fanBlades: THREE.Object3D[] = [];
  const circGeo = new THREE.CylinderGeometry(0.046, 0.046, 0.02, 14);
  const circBGeo = new THREE.BoxGeometry(0.008, 0.074, 0.014);
  TRAY_LEVEL_YS_4X3.forEach((ly) => {
    const port = new THREE.Mesh(circGeo, darkMat);
    port.rotation.z = Math.PI / 2;
    port.position.set(-halfW + WALL + 0.08, ly + 0.14, 0);
    port.userData.inspectable = { type: 'equipment', id: 'circulation-fan', label: 'Circulation fan', details: 'Circulates air across the trays.' };
    interactables.push(port);
    root.add(port);

    const rot = new THREE.Group();
    rot.position.set(-halfW + WALL + 0.08, ly + 0.14, 0);
    for (let i = 0; i < 4; i++) {
      const b = new THREE.Mesh(circBGeo, ss304Mat);
      b.rotation.x = (i / 4) * Math.PI * 2;
      rot.add(b);
    }
    root.add(rot);
    fanBlades.push(rot);
  });

  // Upper opposite exhaust fan
  const exhaustGroup = new THREE.Group();
  exhaustGroup.position.set(halfW - 0.18, FOOT_H + CAB_H + 0.07, 0);
  root.add(exhaustGroup);
  trackExplode(exhaustGroup, 0, 0.32, 0);
  const exBoxGeo = new THREE.CylinderGeometry(0.1, 0.1, 0.13, 18);
  const exBox = new THREE.Mesh(exBoxGeo, ss304Mat);
  exBox.userData.inspectable = {
    type: 'equipment',
    id: 'filtered-exhaust',
    label: 'Upper Opposite Filtered Exhaust Fan',
    details: 'Pulls CO₂-rich stale air diagonally upward across all 3 tiers.',
  };
  exhaustGroup.add(exBox);
  interactables.push(exBox);
  const exhaustFanBlades: THREE.Object3D[] = [];
  const exRot = new THREE.Group();
  const exBGeo = new THREE.BoxGeometry(0.14, 0.008, 0.022);
  for (let i = 0; i < 4; i++) {
    const b = new THREE.Mesh(exBGeo, darkMat);
    b.rotation.y = (i / 4) * Math.PI * 2;
    exRot.add(b);
  }
  exhaustGroup.add(exRot);
  exhaustFanBlades.push(exRot);

  disposables.push(ahuGeo, pleatGeo, hepaBarGeo, ibGeo, uvAirGeo, ductGeo, ductMat, circGeo, circBGeo, exBoxGeo, exBGeo);

  // Ceiling LED + Red (660 nm) + Cavity UV-C (254 nm) Light Bars
  const ledGeo = new THREE.BoxGeometry(0.84, 0.014, 0.055);
  const ledStrip = new THREE.Mesh(ledGeo, ledStripMat);
  ledStrip.position.set(TRAY_CENTER_X, FOOT_H + CAB_H - WALL - 0.012, 0);
  ledStrip.userData.inspectable = { type: 'equipment', id: 'white-grow-light', label: 'White grow lights', details: 'Full-spectrum ceiling LED strip.' };
  interactables.push(ledStrip);
  root.add(ledStrip);

  const redGeo = new THREE.BoxGeometry(0.8, 0.012, 0.032);
  const redMesh = new THREE.Mesh(redGeo, redLightMat);
  redMesh.position.set(TRAY_CENTER_X, FOOT_H + CAB_H - WALL - 0.012, 0.14);
  redMesh.userData.inspectable = {
    type: 'equipment',
    id: 'red-grow-light',
    label: 'Red Grow Spectrum Light (660 nm)',
    details: 'Fruiting/primordia photomorphogenesis red light bar mounted alongside full-spectrum white LED.',
  };
  root.add(redMesh);
  interactables.push(redMesh);

  const uvCabGeo = new THREE.BoxGeometry(0.76, 0.012, 0.028);
  const uvCabMesh = new THREE.Mesh(uvCabGeo, uvCavityMat);
  uvCabMesh.position.set(TRAY_CENTER_X, FOOT_H + CAB_H - WALL - 0.012, -0.14);
  uvCabMesh.userData.inspectable = {
    type: 'equipment',
    id: 'uv-cavity-sanitize',
    label: 'Cavity UV-C Sanitization Light (254 nm)',
    details: 'Between-batch sterilization bar with active culture safety warning.',
  };
  root.add(uvCabMesh);
  interactables.push(uvCabMesh);

  const pt1 = new THREE.PointLight(0xeef8ff, 1.9, 3.4, 1.4);
  pt1.position.set(TRAY_CENTER_X, FOOT_H + CAB_H - 0.18, 0.06);
  const pt2 = new THREE.PointLight(0xe4f5ee, 1.15, 2.9, 1.4);
  pt2.position.set(TRAY_CENTER_X, 0.95, 0.15);
  root.add(pt1, pt2);
  const interiorLights = [pt1, pt2];
  disposables.push(ledGeo, redGeo, uvCabGeo);

  const rt4x3 = buildRealTimeEffectsForChamber({
    root,
    cx: TRAY_CENTER_X,
    ceilingY: FOOT_H + CAB_H - WALL - 0.015,
    floorY: FOOT_H + WALL,
    spanW: 0.86,
    trayYs: TRAY_LEVEL_YS_4X3,
    mistTex,
    ss304Mat,
    interactables,
    disposables,
    feedCurvePoints: [
      new THREE.Vector3(halfW + 0.17, FOOT_H + 0.2, -0.22),
      new THREE.Vector3(halfW - 0.04, FOOT_H + 0.2, -0.22),
      new THREE.Vector3(TRAY_CENTER_X + 0.2, FOOT_H + 0.3, -0.1),
      new THREE.Vector3(TRAY_CENTER_X, TRAY_LEVEL_YS_4X3[0] + 0.06, 0.02),
    ],
    inletUvPos: new THREE.Vector3(-halfW - 0.03, FOOT_H + 0.35, 0),
    isSoftwareGl,
  });

  // Motorized One-Shot Uniform Tray Spray Bar over Tier 2
  const sprayBarGroup = new THREE.Group();
  sprayBarGroup.position.set(TRAY_CENTER_X, TRAY_LEVEL_YS_4X3[1] + 0.24, 0.02);
  root.add(sprayBarGroup);
  const sprayRailGeo = new THREE.CylinderGeometry(0.012, 0.012, 0.56, 12);
  sprayRailGeo.rotateX(Math.PI / 2);
  const sprayRail = new THREE.Mesh(sprayRailGeo, ss304Mat);
  sprayRail.userData.inspectable = {
    type: 'equipment',
    id: 'tray-spray-bar',
    label: 'Uniform Tray Spray Bar ("Spirit / Mist Once")',
    details: 'Executes a single uniform back-and-forth pass to sanitize with 70% IPA spirit or mist hydrated substrate evenly.',
  };
  sprayBarGroup.add(sprayRail);
  interactables.push(sprayRail);
  const nozGeo = new THREE.ConeGeometry(0.01, 0.022, 8);
  nozGeo.rotateX(Math.PI);
  [-0.2, 0, 0.2].forEach((nz) => {
    const noz = new THREE.Mesh(nozGeo, copperMat);
    noz.position.set(0, -0.014, nz);
    sprayBarGroup.add(noz);
  });

  const sprayCount = 48;
  const sprayBasePositions = new Float32Array(sprayCount * 3);
  const sprayPositions = new Float32Array(sprayCount * 3);
  for (let i = 0; i < sprayCount; i++) {
    const lx = (((i * 23) % 100) / 100 - 0.5) * 0.08;
    const ly = -0.02 - ((i % 8) / 8) * 0.18;
    const lz = (((i * 41) % 100) / 100 - 0.5) * 0.52;
    sprayBasePositions[i * 3] = lx;
    sprayBasePositions[i * 3 + 1] = ly;
    sprayBasePositions[i * 3 + 2] = lz;
    sprayPositions[i * 3] = lx;
    sprayPositions[i * 3 + 1] = ly;
    sprayPositions[i * 3 + 2] = lz;
  }
  const sprayGeo = new THREE.BufferGeometry();
  sprayGeo.setAttribute('position', new THREE.BufferAttribute(sprayPositions, 3));
  const sprayMat = new THREE.PointsMaterial({
    map: mistTex,
    color: 0x7dd3fc,
    size: 0.046,
    transparent: true,
    opacity: 0.86,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const sprayPoints = new THREE.Points(sprayGeo, sprayMat);
  sprayPoints.visible = false;
  sprayBarGroup.add(sprayPoints);
  disposables.push(sprayRailGeo, nozGeo, sprayGeo, sprayMat);

  // Sensors (Temp/RH/CO2 + Substrate NPK/pH probe) & IP Camera
  const sensorsGroup = new THREE.Group();
  root.add(sensorsGroup);
  const podGeo = new THREE.BoxGeometry(0.03, 0.044, 0.044);
  const podMat = new THREE.MeshStandardMaterial({ color: 0x3b82f6, emissive: 0x1d4ed8, emissiveIntensity: 0.5 });
  TRAY_LEVEL_YS_4X3.forEach((ly, idx) => {
    const pod = new THREE.Mesh(podGeo, podMat);
    pod.position.set(halfW - WALL - 0.08, ly + 0.12, -0.14);
    pod.userData.inspectable = {
      type: 'equipment',
      id: `sensor-level-${idx + 1}`,
      label: `Tier ${idx + 1} Microclimate + NPK/pH Probe`,
      trayLevel: idx + 1,
      details: `Monitors SHT35 Temp/RH, NDIR CO₂ & substrate N-P-K / pH chemistry on Tier ${idx + 1}.`,
    };
    sensorsGroup.add(pod);
    interactables.push(pod);
  });

  const camerasGroup = new THREE.Group();
  root.add(camerasGroup);
  const camGeo = new THREE.BoxGeometry(0.055, 0.042, 0.07);
  const ipCam = new THREE.Mesh(camGeo, darkMat);
  ipCam.position.set(halfW - WALL - 0.08, FOOT_H + CAB_H - WALL - 0.08, 0.22);
  ipCam.rotation.set(0.35, -0.5, 0);
  ipCam.userData.inspectable = {
    type: 'equipment',
    id: 'ip-camera',
    label: 'Cabinet Growth Monitoring IP Camera',
    details: 'Captures daily mycelial & pinning frames across the 30-day growth cycle.',
  };
  camerasGroup.add(ipCam);
  interactables.push(ipCam);
  disposables.push(podGeo, podMat, camGeo);

  // Ultrasonic Mist & Sterilized Uniform Airflow Streams
  const mistCount = isSoftwareGl ? 60 : 105;
  const mistBasePositions = new Float32Array(mistCount * 3);
  const mistPositions = new Float32Array(mistCount * 3);
  const mistVelocities = new Float32Array(mistCount * 3);
  for (let i = 0; i < mistCount; i++) {
    const ly = TRAY_LEVEL_YS_4X3[i % 3] + 0.14;
    const x = -0.4 + ((i * 17) % 30) * 0.025;
    const z = (((i * 37) % 100) / 100 - 0.5) * 0.5;
    mistBasePositions[i * 3] = x;
    mistBasePositions[i * 3 + 1] = ly;
    mistBasePositions[i * 3 + 2] = z;
    mistPositions[i * 3] = x;
    mistPositions[i * 3 + 1] = ly;
    mistPositions[i * 3 + 2] = z;
    mistVelocities[i * 3] = 0.24 + (i % 4) * 0.03;
    mistVelocities[i * 3 + 1] = 0.02;
    mistVelocities[i * 3 + 2] = ((i % 7) - 3) * 0.01;
  }
  const mistGeo = new THREE.BufferGeometry();
  mistGeo.setAttribute('position', new THREE.BufferAttribute(mistPositions, 3));
  const mistMat = new THREE.PointsMaterial({ map: mistTex, size: 0.06, transparent: true, opacity: 0.42, depthWrite: false, blending: THREE.AdditiveBlending });
  const mistPoints = new THREE.Points(mistGeo, mistMat);
  root.add(mistPoints);

  const airflowGroup = new THREE.Group();
  root.add(airflowGroup);
  const airflowMarkers: Array<{ mesh: THREE.Mesh; curve: THREE.CatmullRomCurve3; offset: number }> = [];
  const arrowGeo = new THREE.ConeGeometry(0.014, 0.034, 8);
  arrowGeo.rotateX(Math.PI / 2);
  const arrowMat = new THREE.MeshBasicMaterial({ color: 0x47c98e, transparent: true, opacity: 0.82 });
  const lineMat = new THREE.LineBasicMaterial({ color: 0x47c98e, transparent: true, opacity: 0.3 });

  TRAY_LEVEL_YS_4X3.forEach((ly, idx) => {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-halfW - 0.14, FOOT_H + 0.28, 0),
      new THREE.Vector3(-halfW + WALL + 0.05, ly + 0.1, -0.06),
      new THREE.Vector3(TRAY_CENTER_X, ly + 0.15, (idx % 2 === 0 ? -1 : 1) * 0.08),
      new THREE.Vector3(halfW - WALL - 0.1, ly + 0.18, 0),
      new THREE.Vector3(halfW - 0.18, FOOT_H + CAB_H + 0.04, 0),
    ]);
    const lGeo = new THREE.BufferGeometry().setFromPoints(curve.getPoints(26));
    airflowGroup.add(new THREE.Line(lGeo, lineMat));
    disposables.push(lGeo);
    for (let k = 0; k < 2; k++) {
      const m = new THREE.Mesh(arrowGeo, arrowMat);
      airflowGroup.add(m);
      airflowMarkers.push({ mesh: m, curve, offset: (idx * 0.18 + k * 0.5) % 1 });
    }
  });
  disposables.push(mistGeo, mistMat, arrowGeo, arrowMat, lineMat);

  // Alert Wireframes
  const hepaHL = createAlertWireframe(0.32, 0.34, 0.38, -halfW - 0.14, FOOT_H + 0.28, 0);
  const doorHL = createAlertWireframe(doorW + 0.04, doorH + 0.04, 0.08, 0, midY, halfD - 0.01);
  const hvacHL = createAlertWireframe(0.24, 1.4, 0.48, halfW + 0.09, FOOT_H + 0.9, 0.12);
  const exHL = createAlertWireframe(0.24, 0.18, 0.24, halfW - 0.18, FOOT_H + CAB_H + 0.07, 0);
  root.add(hepaHL.mesh, doorHL.mesh, hvacHL.mesh, exHL.mesh);
  highlightBoxes.hepa = hepaHL;
  highlightBoxes.door = doorHL;
  highlightBoxes.hvac = hvacHL;
  highlightBoxes.humidifier = hvacHL;
  highlightBoxes.exhaust = exHL;

  const calloutAnchors: CalloutAnchor[] = [
    { id: 'c4-hepa', label: 'H13 HEPA + UV-C Air', badge: 'Sterile Inlet', position: new THREE.Vector3(-halfW - 0.14, FOOT_H + 0.36, 0.14), preset: 'hepa_unit' },
    { id: 'c4-tray', label: 'Tier 2 (~2 ft Spacing)', badge: 'NPK · pH · Spray', position: new THREE.Vector3(TRAY_CENTER_X, TRAY_LEVEL_YS_4X3[1] + 0.1, 0.25), preset: 'rack_closeup' },
    { id: 'c4-hmi', label: '7–10" PLC + Lamps', badge: 'Heat · Cool · BOD', position: new THREE.Vector3(halfW + 0.18, FOOT_H + 1.32, 0.16), preset: 'door_airlock' },
    { id: 'c4-feed', label: 'Feeding Pan + Pipe', badge: 'Solenoid Feed', position: new THREE.Vector3(halfW + 0.17, FOOT_H + 0.24, -0.22), preset: 'tech_bay' },
    { id: 'c4-lights', label: 'White + 660nm + UV-C', badge: 'Ceiling Bars', position: new THREE.Vector3(TRAY_CENTER_X, FOOT_H + CAB_H - 0.08, 0.14), preset: 'interior' },
  ];

  return {
    root,
    cutawayPanelsGroup,
    doorPivot,
    rightDoorPivot: null,
    ...rt4x3,
    doorStatusMat,
    fanBlades,
    inlineFanBlades,
    exhaustFanBlades,
    hvacIndicatorMat,
    hepaIndicatorMat,
    mistPoints,
    mistBasePositions,
    mistVelocities,
    airflowGroup,
    airflowMarkers,
    sensorsGroup,
    camerasGroup,
    waterLevelMesh,
    interiorLights,
    ledStripMat,
    redLightMat,
    uvAirMat,
    uvCavityMat,
    heatingLightMat,
    coolingLightMat,
    feedingFlowMat,
    sprayBarGroup,
    sprayPoints,
    sprayBasePositions,
    trays,
    stageTextures,
    speciesStageTextures,
    bumpTextures,
    flaggedTexture,
    flaggedBumpTexture,
    highlightBoxes,
    interactables,
    explodables,
    calloutAnchors,
    sheetAssets,
    updateHmiScreen: drawHmi,
    dispose: () => {
      trays.forEach((t) => t.dispose());
      sheetAssets.dispose();
      disposables.forEach((d) => d.dispose());
    },
  };
}

export function syncAlertHighlights3D(
  highlightBoxes: Record<string, { mesh: THREE.LineSegments; mat: THREE.LineBasicMaterial }>,
  alerts: SystemAlert[],
  batches: Array<{ rackIndex: number; contaminationStatus: string }>,
  enabled: boolean
): void {
  Object.values(highlightBoxes).forEach((box) => {
    box.mesh.visible = false;
  });

  if (!enabled) return;

  for (const b of batches) {
    const key = `rack-${b.rackIndex}`;
    const box = highlightBoxes[key];
    if (!box) continue;
    if (b.contaminationStatus === 'Critical' || b.contaminationStatus === 'Isolated') {
      box.mesh.visible = true;
      box.mat.color.setHex(0xd94a4a);
    } else if (b.contaminationStatus === 'Under Inspection' || b.contaminationStatus === 'Warning') {
      box.mesh.visible = true;
      box.mat.color.setHex(0xd99226);
    }
  }

  for (const a of alerts) {
    if (a.resolved || !a.highlightTarget3D) continue;
    const box = highlightBoxes[a.highlightTarget3D];
    if (!box) continue;
    box.mesh.visible = true;
    box.mat.color.setHex(a.level === 'CRITICAL' ? 0xd94a4a : a.level === 'WARNING' ? 0xd99226 : 0x3b82f6);
  }
}
