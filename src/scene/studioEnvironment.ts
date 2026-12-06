import * as THREE from 'three';
import type { ChamberModelId } from '../types/chamber';
import { createContactShadowTexture, createFloorTexture } from './textures';

export interface StudioEnvironmentHandle {
  group: THREE.Group;
  dispose: () => void;
}

/**
 * Clean bio-fabrication laboratory studio environment for the cultivation chambers.
 * Grounds the selected model (1,642 L Industrial, Client 4x3 ft 3-Tier, or Compact Polycarbonate)
 * with soft contact shadows and subtle Zone C perimeter calibration markers.
 */
export function buildStudioEnvironment(
  scene: THREE.Scene,
  maxAnisotropy: number,
  chamberModel: ChamberModelId = 'industrial_1642l'
): StudioEnvironmentHandle {
  const group = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];

  scene.background = new THREE.Color(0x0c1116);
  scene.fog = new THREE.FogExp2(0x0c1116, 0.065);

  const floorTex = createFloorTexture(maxAnisotropy);
  const shadowTex = createContactShadowTexture();
  disposables.push(floorTex, shadowTex);

  const is1642 = chamberModel === 'industrial_1642l';
  const is4x3 = chamberModel === 'client_4x3_2ft';

  // Laboratory resin floor
  const floorGeo = new THREE.CircleGeometry(18, 64);
  const floorMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: floorTex,
    roughness: 0.72,
    metalness: 0.12,
  });
  const floor = new THREE.Mesh(floorGeo, floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = 0;
  floor.receiveShadow = true;
  group.add(floor);
  disposables.push(floorGeo, floorMat);

  // Soft grounded contact shadow beneath cabinet footprint
  const contactGeo = new THREE.PlaneGeometry(
    is1642 ? 3.2 : is4x3 ? 2.4 : 2.2,
    is4x3 ? 2.1 : 1.9
  );
  const contactMat = new THREE.MeshBasicMaterial({
    map: shadowTex,
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
  });
  const contactShadow = new THREE.Mesh(contactGeo, contactMat);
  contactShadow.rotation.x = -Math.PI / 2;
  contactShadow.position.set(is1642 ? -0.05 : 0.0, 0.003, 0);
  group.add(contactShadow);
  disposables.push(contactGeo, contactMat);

  // Subtle Zone C calibration floor perimeter outline
  const halfW = is1642 ? 1.32 : is4x3 ? 0.96 : 0.78;
  const halfD = is4x3 ? 0.62 : 0.56;
  const zonePts = [
    new THREE.Vector3(-halfW, 0.005, -halfD),
    new THREE.Vector3(halfW, 0.005, -halfD),
    new THREE.Vector3(halfW, 0.005, halfD),
    new THREE.Vector3(-halfW, 0.005, halfD),
    new THREE.Vector3(-halfW, 0.005, -halfD),
  ];
  const zoneLineGeo = new THREE.BufferGeometry().setFromPoints(zonePts);
  const zoneLineMat = new THREE.LineBasicMaterial({
    color: 0x2e9e6b,
    transparent: true,
    opacity: 0.38,
  });
  const zonePerimeter = new THREE.Line(zoneLineGeo, zoneLineMat);
  group.add(zonePerimeter);
  disposables.push(zoneLineGeo, zoneLineMat);

  // Architectural lab background ring halo
  const ringGeo = new THREE.RingGeometry(2.25, 2.27, 72);
  const ringMat = new THREE.MeshBasicMaterial({
    color: 0x2a453b,
    side: THREE.FrontSide,
    transparent: true,
    opacity: 0.3,
  });
  const ring = new THREE.Mesh(ringGeo, ringMat);
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.004;
  group.add(ring);
  disposables.push(ringGeo, ringMat);

  scene.add(group);

  return {
    group,
    dispose: () => {
      scene.remove(group);
      disposables.forEach((d) => d.dispose());
    },
  };
}
