import * as THREE from 'three';
import type { SpeciesId } from '../types/chamber';

export interface SheetSharedAssets {
  trayBaseGeo: THREE.BufferGeometry;
  trayWallLongGeo: THREE.BufferGeometry;
  trayWallShortGeo: THREE.BufferGeometry;
  trayHandleGeo: THREE.BufferGeometry;
  linerGeo: THREE.BufferGeometry;
  substrateBedGeo: THREE.BufferGeometry;
  myceliumMatGeo: THREE.BufferGeometry;
  aerialTuftGeo: THREE.BufferGeometry;
  stainlessMat: THREE.MeshStandardMaterial;
  railSteelMat: THREE.MeshStandardMaterial;
  linerMat: THREE.MeshStandardMaterial;
  dispose: () => void;
}

export interface StageBlendUniforms {
  uNextMap: { value: THREE.Texture };
  uStageMix: { value: number };
}

export interface SheetTrayHandle {
  group: THREE.Group;
  traySlideGroup: THREE.Group;
  midRailGroup: THREE.Group;
  runnerRailGroup: THREE.Group;
  selectionOutlineMat: THREE.LineBasicMaterial;
  selectionGlowMat: THREE.MeshBasicMaterial;
  hitMesh: THREE.Mesh;
  substrateMat: THREE.MeshStandardMaterial;
  substrateMesh: THREE.Mesh;
  myceliumMatMesh: THREE.Mesh;
  myceliumMatMaterial: THREE.MeshPhysicalMaterial;
  aerialTuftMesh: THREE.Mesh;
  aerialTuftMaterial: THREE.MeshPhysicalMaterial;
  levelIndex: number;
  batchId: string;
  baseZ: number;
  currentSlideZ: number;
  displayProgress: number;
  maxSlideZ: number;
  dispose: () => void;
}

export const TRAY_W = 0.76;
export const TRAY_D = 0.46;
export const TRAY_H = 0.044;

function organicHeightField(nx: number, nz: number, seedPhase: number): number {
  const n1 = Math.sin(nx * 4.3 + seedPhase) * Math.cos(nz * 3.7 - seedPhase * 0.6);
  const n2 = Math.sin((nx * 2.1 - nz * 2.9) * 3.1 + seedPhase * 1.3) * 0.65;
  const n3 = Math.cos((nx * 5.7 + nz * 4.9) * 2.4 - seedPhase * 0.8) * 0.35;
  const ridge = Math.sin(nx * 11.4 + n1 * 1.8) * Math.cos(nz * 9.8 + n2 * 1.6) * 0.22;
  return (n1 + n2 + n3 + ridge) * 0.0024;
}

function buildUndulatingSheetGeometry(
  w: number,
  d: number,
  h: number,
  seedPhase = 0.4
): THREE.BufferGeometry {
  const geo = new THREE.BoxGeometry(w, h, d, 48, 1, 30);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    if (y > 0) {
      const nx = x / (w * 0.5);
      const nz = z / (d * 0.5);
      const mound = (1 - nx * nx * 0.22) * (1 - nz * nz * 0.22);
      const organic = organicHeightField(nx, nz, seedPhase);
      const edgeTaper = (1 - Math.pow(nx, 8) * 0.42) * (1 - Math.pow(nz, 8) * 0.42);
      pos.setY(i, y * edgeTaper * (0.94 + mound * 0.14) + organic);
    }
  }
  geo.computeVertexNormals();
  return geo;
}

function enableStageBlend(
  mat: THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial,
  initialTexture: THREE.Texture
): StageBlendUniforms {
  const uniforms: StageBlendUniforms = {
    uNextMap: { value: initialTexture },
    uStageMix: { value: 0 },
  };
  mat.userData.stageBlend = uniforms;
  mat.customProgramCacheKey = () => 'myco-stage-blend-v1';
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uNextMap = uniforms.uNextMap;
    shader.uniforms.uStageMix = uniforms.uStageMix;
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <map_pars_fragment>',
        `#include <map_pars_fragment>
        uniform sampler2D uNextMap;
        uniform float uStageMix;`
      )
      .replace(
        '#include <map_fragment>',
        `#ifdef USE_MAP
          vec4 texFrom = texture2D( map, vMapUv );
          vec4 texTo = texture2D( uNextMap, vMapUv );
          diffuseColor *= mix( texFrom, texTo, uStageMix );
        #endif`
      );
  };
  return uniforms;
}

export function createSheetSharedAssets(): SheetSharedAssets {
  const trayBaseGeo = new THREE.BoxGeometry(TRAY_W, 0.006, TRAY_D);
  const trayWallLongGeo = new THREE.BoxGeometry(TRAY_W, TRAY_H, 0.008);
  const trayWallShortGeo = new THREE.BoxGeometry(0.008, TRAY_H, TRAY_D);
  const trayHandleGeo = new THREE.BoxGeometry(0.14, 0.01, 0.016);
  const linerGeo = new THREE.BoxGeometry(TRAY_W - 0.022, 0.004, TRAY_D - 0.022);
  const substrateBedGeo = buildUndulatingSheetGeometry(TRAY_W - 0.032, TRAY_D - 0.032, 0.025, 0.4);
  const myceliumMatGeo = buildUndulatingSheetGeometry(TRAY_W - 0.034, TRAY_D - 0.034, 0.018, 1.35);
  const aerialTuftGeo = buildUndulatingSheetGeometry(TRAY_W - 0.042, TRAY_D - 0.042, 0.01, 2.75);

  const stainlessMat = new THREE.MeshStandardMaterial({
    color: 0xc6d0d8,
    roughness: 0.24,
    metalness: 0.88,
  });

  const railSteelMat = new THREE.MeshStandardMaterial({
    color: 0x9aa6b2,
    roughness: 0.26,
    metalness: 0.9,
  });

  const linerMat = new THREE.MeshStandardMaterial({
    color: 0xdce4ea,
    roughness: 0.52,
    metalness: 0.04,
  });

  return {
    trayBaseGeo,
    trayWallLongGeo,
    trayWallShortGeo,
    trayHandleGeo,
    linerGeo,
    substrateBedGeo,
    myceliumMatGeo,
    aerialTuftGeo,
    stainlessMat,
    railSteelMat,
    linerMat,
    dispose: () => {
      trayBaseGeo.dispose();
      trayWallLongGeo.dispose();
      trayWallShortGeo.dispose();
      trayHandleGeo.dispose();
      linerGeo.dispose();
      substrateBedGeo.dispose();
      myceliumMatGeo.dispose();
      aerialTuftGeo.dispose();
      stainlessMat.dispose();
      railSteelMat.dispose();
      linerMat.dispose();
    },
  };
}

export function buildSheetTray(
  assets: SheetSharedAssets,
  initialTexture: THREE.CanvasTexture,
  initialBumpTexture: THREE.CanvasTexture,
  levelIndex: number,
  batchId: string,
  widthScale = 1.0,
  depthScale = 1.0,
  sideSupportGapLeft = 0.02,
  sideSupportGapRight = 0.02,
  maxSlideZ = 0.56
): SheetTrayHandle {
  const localDisposables: Array<{ dispose: () => void }> = [];
  const group = new THREE.Group();
  const traySlideGroup = new THREE.Group();
  traySlideGroup.scale.set(widthScale, 1, depthScale);
  group.add(traySlideGroup);

  const base = new THREE.Mesh(assets.trayBaseGeo, assets.stainlessMat);
  base.position.y = 0.003;
  base.castShadow = true;
  base.receiveShadow = true;
  traySlideGroup.add(base);

  const wallFront = new THREE.Mesh(assets.trayWallLongGeo, assets.stainlessMat);
  wallFront.position.set(0, TRAY_H / 2, TRAY_D / 2 - 0.004);
  wallFront.castShadow = true;
  traySlideGroup.add(wallFront);

  const wallBack = new THREE.Mesh(assets.trayWallLongGeo, assets.stainlessMat);
  wallBack.position.set(0, TRAY_H / 2, -TRAY_D / 2 + 0.004);
  wallBack.castShadow = true;
  traySlideGroup.add(wallBack);

  const wallLeft = new THREE.Mesh(assets.trayWallShortGeo, assets.stainlessMat);
  wallLeft.position.set(-TRAY_W / 2 + 0.004, TRAY_H / 2, 0);
  wallLeft.castShadow = true;
  traySlideGroup.add(wallLeft);

  const wallRight = new THREE.Mesh(assets.trayWallShortGeo, assets.stainlessMat);
  wallRight.position.set(TRAY_W / 2 - 0.004, TRAY_H / 2, 0);
  wallRight.castShadow = true;
  traySlideGroup.add(wallRight);

  const handle = new THREE.Mesh(assets.trayHandleGeo, assets.stainlessMat);
  handle.position.set(0, TRAY_H * 0.55, TRAY_D / 2 + 0.009);
  traySlideGroup.add(handle);

  // 3-Stage Telescopic Stainless Steel Slide Rails (anchored inside group, never floating)
  const scaledHalfW = (TRAY_W * widthScale) / 2;
  const scaledD = TRAY_D * depthScale;
  const railY = TRAY_H * 0.42;

  const fixedRailGeo = new THREE.BoxGeometry(0.011, 0.024, scaledD * 0.98);
  const midRailGeo = new THREE.BoxGeometry(0.008, 0.017, scaledD * 0.95);
  const innerRailGeo = new THREE.BoxGeometry(0.007, 0.012, scaledD * 0.92);
  localDisposables.push(fixedRailGeo, midRailGeo, innerRailGeo);

  const midRailGroup = new THREE.Group();
  const runnerRailGroup = new THREE.Group();
  group.add(midRailGroup, runnerRailGroup);

  ([-1, 1] as const).forEach((sideSign) => {
    const outerRailX = sideSign * (scaledHalfW + 0.017);
    const fixedRail = new THREE.Mesh(fixedRailGeo, assets.railSteelMat);
    fixedRail.position.set(outerRailX, railY, 0);
    fixedRail.castShadow = true;
    group.add(fixedRail);

    // Side structural mounting brackets connecting fixed rail to chamber side walls/uprights
    const gap = sideSign < 0 ? sideSupportGapLeft : sideSupportGapRight;
    if (gap > 0.005) {
      const bracketGeo = new THREE.BoxGeometry(gap, 0.016, 0.028);
      localDisposables.push(bracketGeo);
      [-scaledD * 0.36, 0, scaledD * 0.36].forEach((bz) => {
        const bracket = new THREE.Mesh(bracketGeo, assets.railSteelMat);
        bracket.position.set(outerRailX + sideSign * (gap / 2 + 0.003), railY - 0.003, bz);
        group.add(bracket);
      });
    }

    // Intermediate telescoping rail (translates by 0.5 * currentSlideZ)
    const midRail = new THREE.Mesh(midRailGeo, assets.stainlessMat);
    midRail.position.set(sideSign * (scaledHalfW + 0.011), railY, 0);
    midRail.castShadow = true;
    midRailGroup.add(midRail);

    // Inner tray-mounted runner rail + flange bolted directly to tray side wall
    const innerRail = new THREE.Mesh(innerRailGeo, assets.stainlessMat);
    innerRail.position.set(sideSign * (scaledHalfW + 0.004), railY, 0);
    innerRail.castShadow = true;
    runnerRailGroup.add(innerRail);
  });

  // Subtle green selection outline & soft top rim glow attached to traySlideGroup
  const selBoxGeo = new THREE.BoxGeometry(TRAY_W + 0.018, TRAY_H + 0.016, TRAY_D + 0.018);
  const selEdgesGeo = new THREE.EdgesGeometry(selBoxGeo);
  selBoxGeo.dispose();
  const selectionOutlineMat = new THREE.LineBasicMaterial({
    color: 0x38b77c,
    transparent: true,
    opacity: 0,
  });
  const selectionOutline = new THREE.LineSegments(selEdgesGeo, selectionOutlineMat);
  selectionOutline.position.y = TRAY_H / 2 + 0.004;
  traySlideGroup.add(selectionOutline);

  const glowGeo = new THREE.BoxGeometry(TRAY_W + 0.008, TRAY_H + 0.008, TRAY_D + 0.008);
  const selectionGlowMat = new THREE.MeshBasicMaterial({
    color: 0x38b77c,
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });
  const selectionGlow = new THREE.Mesh(glowGeo, selectionGlowMat);
  selectionGlow.position.y = TRAY_H / 2 + 0.002;
  traySlideGroup.add(selectionGlow);
  localDisposables.push(selEdgesGeo, selectionOutlineMat, glowGeo, selectionGlowMat);

  const liner = new THREE.Mesh(assets.linerGeo, assets.linerMat);
  liner.position.y = 0.008;
  liner.receiveShadow = true;
  traySlideGroup.add(liner);

  const substrateMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: initialTexture,
    bumpMap: initialBumpTexture,
    bumpScale: 0.007,
    roughness: 0.88,
    metalness: 0.01,
  });
  enableStageBlend(substrateMat, initialTexture);

  const substrateMesh = new THREE.Mesh(assets.substrateBedGeo, substrateMat);
  substrateMesh.position.y = 0.022;
  substrateMesh.castShadow = true;
  substrateMesh.receiveShadow = true;
  traySlideGroup.add(substrateMesh);

  const myceliumMatMaterial = new THREE.MeshPhysicalMaterial({
    color: 0xf9f7f1,
    map: initialTexture,
    bumpMap: initialBumpTexture,
    bumpScale: 0.009,
    roughness: 0.84,
    metalness: 0.0,
    sheen: 0.92,
    sheenRoughness: 0.72,
    sheenColor: new THREE.Color(0xffffff),
    transparent: true,
    opacity: 0.0,
  });
  enableStageBlend(myceliumMatMaterial, initialTexture);

  const myceliumMatMesh = new THREE.Mesh(assets.myceliumMatGeo, myceliumMatMaterial);
  myceliumMatMesh.position.y = 0.036;
  myceliumMatMesh.castShadow = true;
  myceliumMatMesh.receiveShadow = true;
  traySlideGroup.add(myceliumMatMesh);

  // Fine upper cottony aerial hyphae fleece relief for dense Stage 3-4 close inspection
  const aerialTuftMaterial = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    map: initialTexture,
    bumpMap: initialBumpTexture,
    bumpScale: 0.012,
    roughness: 0.9,
    metalness: 0.0,
    sheen: 1.0,
    sheenRoughness: 0.65,
    sheenColor: new THREE.Color(0xffffff),
    transparent: true,
    opacity: 0.0,
    depthWrite: false,
  });
  enableStageBlend(aerialTuftMaterial, initialTexture);

  const aerialTuftMesh = new THREE.Mesh(assets.aerialTuftGeo, aerialTuftMaterial);
  aerialTuftMesh.position.y = 0.042;
  aerialTuftMesh.receiveShadow = true;
  traySlideGroup.add(aerialTuftMesh);

  const hitGeo = new THREE.BoxGeometry(TRAY_W + 0.04, TRAY_H + 0.08, TRAY_D + 0.04);
  const hitMat = new THREE.MeshBasicMaterial({ visible: false });
  const hitMesh = new THREE.Mesh(hitGeo, hitMat);
  hitMesh.position.y = 0.03;
  hitMesh.userData.inspectable = {
    type: 'block',
    id: `tray-level-${levelIndex + 1}`,
    label: `Shelf Level ${levelIndex + 1} (${levelIndex === 0 ? 'Bottom' : 'SS304 Tray'})`,
    batchId,
    trayLevel: levelIndex + 1,
    details: 'Removable SS304 stainless tray on telescopic rails with Ganoderma mycelium leather mat.',
  };
  traySlideGroup.add(hitMesh);
  localDisposables.push(substrateMat, myceliumMatMaterial, aerialTuftMaterial, hitGeo, hitMat);

  return {
    group,
    traySlideGroup,
    midRailGroup,
    runnerRailGroup,
    selectionOutlineMat,
    selectionGlowMat,
    hitMesh,
    substrateMat,
    substrateMesh,
    myceliumMatMesh,
    myceliumMatMaterial,
    aerialTuftMesh,
    aerialTuftMaterial,
    levelIndex,
    batchId,
    baseZ: 0,
    currentSlideZ: 0,
    displayProgress: 0,
    maxSlideZ,
    dispose: () => {
      localDisposables.forEach((d) => d.dispose());
    },
  };
}

export function syncTrayMechanicsAndHighlight(
  tray: SheetTrayHandle,
  slideZ: number,
  isSelected: boolean,
  isHovered: boolean,
  dt: number
): void {
  tray.currentSlideZ = slideZ;
  tray.traySlideGroup.position.z = slideZ;
  tray.runnerRailGroup.position.z = slideZ;
  tray.midRailGroup.position.z = slideZ * 0.5;

  const targetOutline = isSelected ? 0.92 : isHovered ? 0.42 : 0.0;
  const targetGlow = isSelected ? 0.09 : isHovered ? 0.04 : 0.0;
  tray.selectionOutlineMat.opacity = THREE.MathUtils.damp(
    tray.selectionOutlineMat.opacity,
    targetOutline,
    9,
    dt
  );
  tray.selectionGlowMat.opacity = THREE.MathUtils.damp(
    tray.selectionGlowMat.opacity,
    targetGlow,
    9,
    dt
  );
}

function applyMaterialStageBlend(
  mat: THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial,
  texA: THREE.Texture,
  texB: THREE.Texture,
  mix: number,
  bumpTex: THREE.Texture,
  bumpScale: number
): void {
  if (mat.map !== texA) {
    mat.map = texA;
    mat.needsUpdate = true;
  }
  if (mat.bumpMap !== bumpTex) {
    mat.bumpMap = bumpTex;
    mat.needsUpdate = true;
  }
  mat.bumpScale = bumpScale;

  const uniforms = mat.userData.stageBlend as StageBlendUniforms | undefined;
  if (uniforms) {
    uniforms.uNextMap.value = texB;
    uniforms.uStageMix.value = mix;
  }
}

export function updateSheetTrayVisual(
  tray: SheetTrayHandle,
  progress: number,
  stageTextures: THREE.CanvasTexture[],
  bumpTextures: THREE.CanvasTexture[],
  flaggedTexture: THREE.CanvasTexture,
  flaggedBumpTexture: THREE.CanvasTexture,
  isFlagged: boolean,
  isHarvested: boolean,
  speciesId: SpeciesId = 'ganoderma',
  speciesStageTextures?: Record<SpeciesId, THREE.CanvasTexture[]>
): void {
  const p = Math.max(0, Math.min(100, progress));
  const activeStages = speciesStageTextures?.[speciesId] ?? stageTextures;

  if (isHarvested) {
    // Show peeled spent substrate bed on the liner after harvesting the cohesive mat
    tray.substrateMesh.visible = true;
    applyMaterialStageBlend(
      tray.substrateMat,
      activeStages[0] ?? stageTextures[0],
      activeStages[0] ?? stageTextures[0],
      0,
      bumpTextures[0],
      0.006
    );
    tray.substrateMat.color.setHex(0xb8ab95);
    tray.myceliumMatMesh.visible = false;
    tray.aerialTuftMesh.visible = false;
    return;
  }

  tray.substrateMat.color.setHex(0xffffff);
  tray.substrateMesh.visible = true;

  if (isFlagged && p >= 28) {
    applyMaterialStageBlend(
      tray.substrateMat,
      flaggedTexture,
      flaggedTexture,
      0,
      flaggedBumpTexture,
      0.008
    );
    applyMaterialStageBlend(
      tray.myceliumMatMaterial,
      flaggedTexture,
      flaggedTexture,
      0,
      flaggedBumpTexture,
      0.01
    );
    applyMaterialStageBlend(
      tray.aerialTuftMaterial,
      flaggedTexture,
      flaggedTexture,
      0,
      flaggedBumpTexture,
      0.012
    );
  } else {
    // Smoothly map 0..78%+ progress across the 4 mycelium growth stages (0..3)
    const stageFloat = Math.min(3, Math.max(0, (p / 78) * 3));
    const idxA = Math.min(2, Math.floor(stageFloat));
    const idxB = Math.min(3, idxA + 1);
    const mix = stageFloat - idxA;

    const texA = activeStages[idxA] ?? activeStages[0];
    const texB = activeStages[idxB] ?? activeStages[activeStages.length - 1];
    const bumpTex = bumpTextures[mix >= 0.5 ? idxB : idxA] ?? bumpTextures[0];
    const growthNorm = p / 100;

    applyMaterialStageBlend(
      tray.substrateMat,
      texA,
      texB,
      mix,
      bumpTex,
      0.006 + growthNorm * 0.004
    );
    applyMaterialStageBlend(
      tray.myceliumMatMaterial,
      texA,
      texB,
      mix,
      bumpTex,
      0.007 + growthNorm * 0.006
    );
    applyMaterialStageBlend(
      tray.aerialTuftMaterial,
      texA,
      texB,
      mix,
      bumpTex,
      0.009 + growthNorm * 0.007
    );
  }

  if (p < 18) {
    tray.myceliumMatMesh.visible = false;
    tray.myceliumMatMaterial.opacity = 0;
    tray.aerialTuftMesh.visible = false;
    tray.aerialTuftMaterial.opacity = 0;
  } else {
    tray.myceliumMatMesh.visible = true;
    const matFactor = Math.min(1, (p - 18) / 72);
    tray.myceliumMatMesh.scale.set(1, 0.28 + matFactor * 0.92, 1);
    tray.myceliumMatMesh.position.y = 0.031 + matFactor * 0.009;
    tray.myceliumMatMaterial.opacity = 0.25 + matFactor * 0.75;

    if (p > 48) {
      tray.aerialTuftMesh.visible = true;
      const tuftFactor = Math.min(1, (p - 48) / 44);
      tray.aerialTuftMesh.scale.set(1, 0.4 + tuftFactor * 0.75, 1);
      tray.aerialTuftMesh.position.y = 0.038 + tuftFactor * 0.007;
      tray.aerialTuftMaterial.opacity = tuftFactor * 0.42;
    } else {
      tray.aerialTuftMesh.visible = false;
      tray.aerialTuftMaterial.opacity = 0;
    }
  }

  const tintHex = isFlagged
    ? 0xf2ebd9
    : speciesId === 'oyster'
      ? 0xffffff
      : speciesId === 'trametes'
        ? 0xf4efe4
        : 0xfaf8f2;
  tray.myceliumMatMaterial.color.setHex(tintHex);
}
