import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import gsap from 'gsap';
import {
  Camera,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  DoorOpen,
  Droplets,
  Eye,
  Flame,
  Layers,
  MapPin,
  Monitor,
  MoveHorizontal,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  ShieldAlert,
  Snowflake,
  Sprout,
  Wind,
  X,
} from 'lucide-react';
import { useChamber } from '../context/ChamberContext';
import {
  buildChamberDigitalTwin,
  syncAlertHighlights3D,
  TRAY_LEVEL_YS_4X3,
  TRAY_LEVEL_YS_POLY,
  type CalloutAnchor,
  type ChamberSceneHandles,
} from '../scene/chamberEquipment';
import { isAssigned, trayCount, TRAY_LEVEL_YS_1642 } from '../simulation/chamberLayout';
import {
  syncTrayMechanicsAndHighlight,
  updateSheetTrayVisual,
} from '../scene/myceliumSheetGeometry';
import { buildStudioEnvironment } from '../scene/studioEnvironment';
import {
  estimateHarvestDate,
  getGrowthPhaseFromProgress,
  getStageFromProgress,
} from '../simulation/engine';
import type { CameraPreset } from '../types/chamber';
import { ContaminationStatusLabel } from './StatusText';
import { TouchscreenHmiModal } from './TouchscreenHmiModal';

interface CameraTargetSpec {
  pos: [number, number, number];
  target: [number, number, number];
}

const CAMERA_PRESETS_1642: Record<CameraPreset, CameraTargetSpec> = {
  isometric: { pos: [2.75, 1.65, 3.05], target: [0.0, 1.02, 0] },
  front: { pos: [0.0, 1.15, 3.45], target: [0.0, 1.05, 0] },
  back: { pos: [0.0, 1.25, -3.45], target: [0.0, 1.02, 0] },
  side: { pos: [-3.2, 1.25, 0.25], target: [-0.2, 1.02, 0] },
  top: { pos: [0.0, 4.15, 0.45], target: [0.0, 1.0, 0] },
  interior: { pos: [-0.15, 1.2, 1.72], target: [-0.2, 1.02, 0] },
  rack_closeup: { pos: [-0.08, 1.32, 2.02], target: [-0.27, 1.02, 0.28] },
  hepa_unit: { pos: [-1.72, 0.88, 1.38], target: [-1.05, 0.52, 0] },
  door_airlock: { pos: [-0.12, 1.16, 2.38], target: [-0.27, 1.05, 0.34] },
  tech_bay: { pos: [1.56, 1.32, 1.66], target: [0.82, 1.15, 0] },
};

const CAMERA_PRESETS_POLY: Record<CameraPreset, CameraTargetSpec> = {
  isometric: { pos: [2.25, 1.52, 2.38], target: [-0.08, 1.0, 0] },
  front: { pos: [0.0, 1.12, 2.75], target: [0.0, 1.02, 0] },
  back: { pos: [0.0, 1.18, -2.75], target: [0.0, 1.0, 0] },
  side: { pos: [-2.75, 1.15, 0.2], target: [-0.15, 1.0, 0] },
  top: { pos: [0.0, 3.65, 0.45], target: [0, 1.0, 0] },
  interior: { pos: [0.55, 1.15, 1.35], target: [0.02, 0.98, 0] },
  rack_closeup: { pos: [0.58, 1.24, 1.56], target: [0.06, 0.96, 0.22] },
  hepa_unit: { pos: [-1.42, 0.85, 1.35], target: [-0.72, 0.56, 0] },
  door_airlock: { pos: [0.58, 1.08, 1.88], target: [0.0, 1.02, 0.28] },
  tech_bay: { pos: [-1.38, 0.95, 1.38], target: [-0.62, 0.62, 0] },
};

const CAMERA_PRESETS_4X3: Record<CameraPreset, CameraTargetSpec> = {
  isometric: { pos: [2.28, 1.56, 2.52], target: [0.02, 1.04, 0] },
  front: { pos: [0.0, 1.12, 2.85], target: [0.0, 1.04, 0] },
  back: { pos: [0.0, 1.18, -2.85], target: [0.0, 1.02, 0] },
  side: { pos: [-2.85, 1.18, 0.2], target: [-0.08, 1.04, 0] },
  top: { pos: [0.0, 3.7, 0.45], target: [0, 1.0, 0] },
  interior: { pos: [0.16, 1.25, 1.5], target: [0.02, 1.04, 0] },
  rack_closeup: { pos: [0.18, 1.32, 1.62], target: [0.04, 1.07, 0.14] },
  hepa_unit: { pos: [-1.45, 0.85, 1.32], target: [-0.75, 0.48, 0] },
  door_airlock: { pos: [0.95, 1.18, 1.72], target: [0.46, 1.08, 0.14] },
  tech_bay: { pos: [1.62, 1.05, 1.35], target: [0.68, 0.72, 0] },
};

type ShowcasePartId = 'overview' | 'doors' | 'trays' | 'hepa' | 'puf' | 'tech' | 'sensors';

const SHOWCASE_PARTS: Array<{
  id: ShowcasePartId;
  navLabel: string;
  badge: string;
  title: string;
  summary: string;
}> = [
  {
    id: 'overview',
    navLabel: '1. Chamber',
    badge: 'PART 01 · FULL SYSTEM',
    title: '1,642 L Myco-Vault Chamber',
    summary:
      'Fully enclosed SS304 cultivation chamber maintaining sterile positive pressure (+12 Pa), 27.5°C thermal stability, and 90% RH for cohesive Ganoderma mycelium leather mats.',
  },
  {
    id: 'doors',
    navLabel: '2. Doors & Seal',
    badge: 'PART 02 · BIOSECURITY SEAL',
    title: 'Double-Gasket Compression Doors',
    summary:
      'Two independently sealed double-glazed doors with EPDM perimeter gaskets and vertical compression latches. Opening releases positive pressure; latching restores sterile containment.',
  },
  {
    id: 'trays',
    navLabel: '3. Mycelium Trays',
    badge: 'PART 03 · CULTIVATION RACKS',
    title: 'Telescopic SS304 Trays & Mat Growth',
    summary:
      'Removable SS304 trays glide out on 3-stage telescopic stainless rails. Sterilised rice-straw and sawdust beds colonise through 4 vegetative stages into dense leather-like sheets.',
  },
  {
    id: 'hepa',
    navLabel: '4. H14 HEPA Flow',
    badge: 'PART 04 · ANTI-DEAD-AIR FLOW',
    title: 'Lower HEPA Inlet, Duct & Upper Exhaust',
    summary:
      'Fresh air enters via the lower-side H13/H14 HEPA + adjustable inline fan, rises through the vertical distribution duct across all trays with circulation fans, and exits at the upper opposite exhaust under ESP32 CO₂ control.',
  },
  {
    id: 'puf',
    navLabel: '5. 75mm PUF Wall',
    badge: 'PART 05 · INSULATED SHELL',
    title: '75 mm Closed-Cell PUF + SS304 Core',
    summary:
      'Cutaway & Exploded layers reveal the 75 mm polyurethane insulation core sandwiched between a powder-coated MS/GI exterior and a washable 0.8–1 mm SS304 interior with zero exposed foam.',
  },
  {
    id: 'tech',
    navLabel: '6. Tech Bay & HMI',
    badge: 'PART 06 · ISOLATED CONTROLS',
    title: 'Technical Compartment & Live PLC HMI',
    summary:
      'Keeps refrigeration compressor, copper coil, finned PTC heater, ultrasonic humidifier reservoir, Magnehelic ΔP gauge, and Siemens/Schneider PLC isolated from high-humidity growth space.',
  },
  {
    id: 'sensors',
    navLabel: '7. Sensors & Cam',
    badge: 'PART 07 · TELEMETRY & VISUAL QC',
    title: 'Shelf Sensor Pods & IP Inspection Cam',
    summary:
      'Per-shelf SHT35 Temp/RH & SCD41 NDIR CO₂ probes track vertical microclimate gradients alongside interior IP camera feeds for human-verified contamination inspection.',
  },
];

function mapInspectableToPartId(inspectableId?: string): ShowcasePartId {
  if (!inspectableId) return 'overview';
  if (inspectableId.startsWith('door-') || inspectableId === 'poly-door') return 'doors';
  if (inspectableId.startsWith('tray-level-')) return 'trays';
  if (
    inspectableId.includes('hepa') ||
    inspectableId.includes('exhaust') ||
    inspectableId === 'air-distribution-duct' ||
    inspectableId === 'uv-air-sterilizer'
  ) {
    return 'hepa';
  }
  if (inspectableId.startsWith('puf-')) return 'puf';
  if (
    inspectableId === 'tray-spray-bar' ||
    inspectableId === 'overhead-sprinkler' ||
    inspectableId === 'red-grow-light' ||
    inspectableId === 'uv-cavity-sanitize'
  ) {
    return 'trays';
  }
  if (
    inspectableId === 'tech-compartment' ||
    inspectableId === 'tech-bay' ||
    inspectableId === 'plc-hmi' ||
    inspectableId === 'refrigeration-compressor' ||
    inspectableId === 'ptc-heater' ||
    inspectableId === 'plc-din-bay' ||
    inspectableId === 'condensate-drain' ||
    inspectableId === 'feeding-pan' ||
    inspectableId === 'ultrasonic-humidifier' ||
    inspectableId === 'heating-cooling-lights'
  ) {
    return 'tech';
  }
  if (
    inspectableId.startsWith('sensor-') ||
    inspectableId.startsWith('poly-sensor-') ||
    inspectableId.includes('cam')
  ) {
    return 'sensors';
  }
  return 'overview';
}

function mapCalloutToPartId(calloutId: string): ShowcasePartId {
  if (calloutId.includes('hepa') || calloutId.includes('exhaust') || calloutId.includes('plenum')) return 'hepa';
  if (calloutId.includes('puf')) return 'puf';
  if (calloutId.includes('tray') || calloutId.includes('lights')) return 'trays';
  if (calloutId.includes('door')) return 'doors';
  if (calloutId.includes('hmi') || calloutId.includes('tech') || calloutId.includes('feed')) return 'tech';
  if (calloutId.includes('sensor')) return 'sensors';
  return 'overview';
}

type LiveShowcaseStepSpec = {
  id: string;
  stepNum: number;
  title: string;
  part: ShowcasePartId;
  preset: CameraPreset;
  cutaway: boolean;
  narration: string;
  safetyNote?: string;
};

const LIVE_SHOWCASE_STEPS: LiveShowcaseStepSpec[] = [
  {
    id: 'door-seal',
    stepNum: 1,
    title: 'EPDM Door Seal & Positive Pressure (+Pa)',
    part: 'doors',
    preset: 'door_airlock',
    cutaway: false,
    narration: 'Double compression gaskets latch shut while inlet supply holds +12.4 Pa positive containment so ambient contaminants stay outside.',
  },
  {
    id: 'hepa-uv-inlet',
    stepNum: 2,
    title: 'H13 HEPA + Inline 254 nm UV-C Air Sterilizing Rays',
    part: 'hepa',
    preset: 'hepa_unit',
    cutaway: true,
    narration: 'Inline fan draws room air through H13 HEPA pleats and past the glowing 254 nm UV-C chamber, neutralizing spores before entry.',
  },
  {
    id: 'sterile-airflow',
    stepNum: 3,
    title: 'Full-Height Plenum & Anti-Dead-Air Laminar Flow',
    part: 'hepa',
    preset: 'side',
    cutaway: true,
    narration: 'Vertical air-distribution plenum and shelf fans drive sterilized streamlines evenly across every 2 ft shelf tier to the upper exhaust.',
  },
  {
    id: 'ultrasonic-fog',
    stepNum: 4,
    title: 'Ultrasonic Piezo Humidifier (1.7 MHz Mist Plume)',
    part: 'tech',
    preset: 'tech_bay',
    cutaway: true,
    narration: 'High-frequency piezo mist injects micron fog droplets into the airstream, locking chamber humidity around 88–92% RH.',
  },
  {
    id: 'sprinkler-spray',
    stepNum: 5,
    title: 'Real-Time Brass Sprinklers + Uniform 1-Shot Tray Spray',
    part: 'trays',
    preset: 'rack_closeup',
    cutaway: true,
    narration: 'Overhead brass sprinkler nozzles flare conical water fans while the motorized spray bar performs a uniform single pass over mushroom trays.',
  },
  {
    id: 'feeding-pipe',
    stepNum: 6,
    title: 'Feeding Pan Solenoid Pipe + NPK/pH Substrate Probe',
    part: 'tech',
    preset: 'tech_bay',
    cutaway: true,
    narration: 'Nutrient solution pumps along translucent pipework into the tray bed manifold while live NPK & pH chemistry sensors monitor substrate balance.',
  },
  {
    id: 'heat-red-rays',
    stepNum: 7,
    title: 'Thermal Plumes + Volumetric 660 nm Red Grow Rays',
    part: 'trays',
    preset: 'interior',
    cutaway: true,
    narration: 'PID thermal heating/cooling elements stabilize setpoint temperature while volumetric 660 nm red spectrum rays wash shelf beds.',
  },
  {
    id: 'uv-cavity-hmi',
    stepNum: 8,
    title: 'Empty-Cavity 254 nm UV-C Wave Rays + CO₂ Purge',
    part: 'overview',
    preset: 'front',
    cutaway: true,
    narration: 'Between batches, cavity 254 nm UV-C sweeps downward germicidal waves across empty shelves while ESP32/PLC logs all telemetry to HMI.',
    safetyNote: 'UV-C Cavity Interlock Active: Use only when trays are empty between cultivation cycles.',
  },
];

type MyceliumStageDemoId = 1 | 2 | 3 | 4;

const MYCELIUM_DEMO_STAGES: Array<{
  id: MyceliumStageDemoId;
  progress: number;
  label: string;
  description: string;
}> = [
  { id: 1, progress: 0, label: 'Stage 1', description: 'Fresh Substrate & Inoculation' },
  { id: 2, progress: 26, label: 'Stage 2', description: 'Early White Hyphal Growth' },
  { id: 3, progress: 52, label: 'Stage 3', description: 'Expanding Mycelium Network' },
  { id: 4, progress: 88, label: 'Stage 4', description: 'Dense Colonized White Mat' },
];

function progressToDemoStage(progress: number): MyceliumStageDemoId {
  if (progress < 16) return 1;
  if (progress < 42) return 2;
  if (progress < 70) return 3;
  return 4;
}

const _vPos = new THREE.Vector3();
const _vLook = new THREE.Vector3();
const _vProj = new THREE.Vector3();
const _rayMouse = new THREE.Vector2();

function detectSoftwareWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) ?? '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

interface ChamberViewport3DProps {
  mode: 'chamber' | 'growth' | 'preview' | 'automation';
  embedded?: boolean;
  defaultExploded?: boolean;
  defaultCutaway?: boolean;
  equipmentFocus?: ChamberEquipmentFocus;
  locateRequest?: number;
  onTraySelect?: (level: number) => void;
  liveChangeLabel?: string;
  presentationPaused?: boolean;
}

export interface ChamberEquipmentFocus {
  objectId: string;
  objectIndex?: number;
  label: string;
  detail: string;
  confirmed: boolean;
  tray?: boolean;
}

export const ChamberViewport3D: React.FC<ChamberViewport3DProps> = ({
  mode,
  embedded = false,
  defaultExploded = false,
  defaultCutaway = false,
  equipmentFocus,
  locateRequest = 0,
  onTraySelect,
  liveChangeLabel,
  presentationPaused = false,
}) => {
  const {
    state,
    activeBatch,
    shelfReadings,
    overallHygieneStatus,
    setActiveBatch,
    setChamberModel,
    togglePlayGrowth,
    setGrowthSpeed,
    setBatchProgress,
    resetActiveBatchGrowth,
    toggleDoor,
    updateControls,
    updateViewport,
    setCameraPreset,
    setActiveNav,
    toggleBatchIsolation,
    harvestBatch,
    refillFeedingPan,
    triggerTraySprayOnce,
  } = useChamber();

  const mountRef = useRef<HTMLDivElement | null>(null);
  const equipmentMarkerRef = useRef<HTMLDivElement | null>(null);
  const equipmentFocusRef = useRef(equipmentFocus);
  equipmentFocusRef.current = equipmentFocus;
  const locateRequestRef = useRef(locateRequest);
  locateRequestRef.current = locateRequest;
  const onTraySelectRef = useRef(onTraySelect);
  onTraySelectRef.current = onTraySelect;
  const presentationPausedRef = useRef(presentationPaused);
  presentationPausedRef.current = presentationPaused;
  const hudRef = useRef<HTMLDivElement | null>(null);
  const partCardRef = useRef<HTMLDivElement | null>(null);
  const stateRef = useRef(state);
  stateRef.current = state;

  const updateViewportRef = useRef(updateViewport);
  updateViewportRef.current = updateViewport;

  const setActiveBatchRef = useRef(setActiveBatch);
  setActiveBatchRef.current = setActiveBatch;

  const toggleDoorRef = useRef(toggleDoor);
  toggleDoorRef.current = toggleDoor;

  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const camTweenRef = useRef<gsap.core.Tween | null>(null);
  const hoveredTrayRef = useRef<number | null>(null);

  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [webglError, setWebglError] = useState<string | null>(null);
  const [hoveredLevel, setHoveredLevel] = useState<number | null>(null);
  const [autoRotate360, setAutoRotate360] = useState(false);
  const [extractedTrayLevel, setExtractedTrayLevel] = useState<number | null>(null);
  const [calloutAnchors, setCalloutAnchors] = useState<CalloutAnchor[]>([]);
  const calloutPinRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  const [activePart, setActivePart] = useState<ShowcasePartId>('overview');
  const [partTextVisible, setPartTextVisible] = useState(true);
  const [revealNonce, setRevealNonce] = useState(0);
  const [autoWalk, setAutoWalk] = useState(false);
  const [liveShowcaseIdx, setLiveShowcaseIdx] = useState<number | null>(null);
  const [liveShowcasePlaying, setLiveShowcasePlaying] = useState(false);
  const [hmiOpen, setHmiOpen] = useState(false);
  const autoRotate360Ref = useRef(autoRotate360);
  autoRotate360Ref.current = autoRotate360;

  const extractedTrayLevelRef = useRef(extractedTrayLevel);
  extractedTrayLevelRef.current = extractedTrayLevel;

  const pendingDoorCloseRef = useRef(false);

  // Animate part text arrival smoothly ("which part comes then the text appear")
  useEffect(() => {
    if (mode !== 'chamber' || !partTextVisible || !partCardRef.current) return;
    const ctx = gsap.context(() => {
      gsap.fromTo(
        partCardRef.current,
        { opacity: 0, x: 18, y: 8 },
        { opacity: 1, x: 0, y: 0, duration: 0.42, delay: 0.24, ease: 'power3.out' }
      );
    });
    return () => ctx.revert();
  }, [mode, activePart, revealNonce, partTextVisible]);

  const is1642 = state.viewport.chamberModel === 'industrial_1642l';
  const is4x3 = state.viewport.chamberModel === 'client_4x3_2ft';
  const activePresets = is4x3
    ? CAMERA_PRESETS_4X3
    : is1642
      ? CAMERA_PRESETS_1642
      : CAMERA_PRESETS_POLY;
  const maxLevels = trayCount(state.viewport.chamberModel);
  const phase30 = getGrowthPhaseFromProgress(activeBatch.growthProgress, 30);
  const activeTrayLevel =
    state.viewport.selectedObject3D?.type === 'block' && state.viewport.selectedObject3D.trayLevel
      ? state.viewport.selectedObject3D.trayLevel
      : Math.min(maxLevels, Math.max(1, activeBatch.rackIndex + 1));

  useEffect(() => {
    if (extractedTrayLevel !== null && extractedTrayLevel > maxLevels) {
      setExtractedTrayLevel(null);
    }
  }, [maxLevels, extractedTrayLevel]);

  const selectTrayByLevel = (level: number) => {
    const lvlIdx = Math.max(0, Math.min(maxLevels - 1, level - 1));
    const batch = state.batches.find((b) => b.rackIndex === lvlIdx);
    const reading = shelfReadings[lvlIdx] ?? shelfReadings[0];
    if (batch) {
      setActiveBatch(batch.id);
      updateViewport({
        selectedObject3D: {
          type: 'block',
          id: `tray-level-${lvlIdx + 1}`,
          label: `Shelf Level ${lvlIdx + 1} (${lvlIdx === 0 ? 'Bottom' : 'SS304 Tray'})`,
          batchId: batch.id,
          trayLevel: lvlIdx + 1,
          details: `${reading.temperatureC}°C · ${reading.humidityPct}% RH · ${reading.co2Ppm} ppm CO₂`,
        },
      });
    }
  };

  const handleToggleDoorInteractive = () => {
    if (state.hygiene.doorOpen) {
      if (extractedTrayLevel !== null) {
        setExtractedTrayLevel(null);
        pendingDoorCloseRef.current = true;
      } else {
        pendingDoorCloseRef.current = false;
        toggleDoor();
      }
    } else {
      pendingDoorCloseRef.current = false;
      toggleDoor();
    }
  };

  const handleToggleTrayExtraction = () => {
    const lvl = activeTrayLevel;
    pendingDoorCloseRef.current = false;
    if (extractedTrayLevel === lvl) {
      setExtractedTrayLevel(null);
      return;
    }
    selectTrayByLevel(lvl);
    setExtractedTrayLevel(lvl);
    if (!state.hygiene.doorOpen && !state.viewport.cutawayMode && !state.viewport.explodedMode) {
      toggleDoor();
    }
  };

  const handleSelectMyceliumStage = (stageId: MyceliumStageDemoId) => {
    const lvl = activeTrayLevel;
    selectTrayByLevel(lvl);
    const lvlIdx = Math.max(0, Math.min(maxLevels - 1, lvl - 1));
    const batch = state.batches.find((b) => b.rackIndex === lvlIdx) ?? activeBatch;
    const spec = MYCELIUM_DEMO_STAGES.find((st) => st.id === stageId);
    if (batch && spec) {
      setBatchProgress(batch.id, spec.progress);
    }
  };

  const activateShowcasePart = (partId: ShowcasePartId, stopWalk = true) => {
    if (stopWalk) setAutoWalk(false);
    setAutoRotate360(false);
    setActivePart(partId);
    setPartTextVisible(true);
    setRevealNonce((n) => n + 1);

    if (partId === 'overview') {
      setExtractedTrayLevel(null);
      if (state.hygiene.doorOpen) {
        pendingDoorCloseRef.current = true;
      }
      updateViewport({ cutawayMode: false, explodedMode: false, cameraPreset: 'isometric' });
      return;
    }

    if (partId === 'doors') {
      setExtractedTrayLevel(null);
      pendingDoorCloseRef.current = false;
      updateViewport({ cutawayMode: false, explodedMode: false, cameraPreset: 'door_airlock' });
      if (!state.hygiene.doorOpen) {
        toggleDoor();
      }
      return;
    }

    if (partId === 'trays') {
      pendingDoorCloseRef.current = false;
      const lvl = activeTrayLevel;
      selectTrayByLevel(lvl);
      setExtractedTrayLevel(lvl);
      updateViewport({ cutawayMode: false, explodedMode: false, cameraPreset: 'rack_closeup' });
      if (!state.hygiene.doorOpen) {
        toggleDoor();
      }
      return;
    }

    if (partId === 'hepa') {
      setExtractedTrayLevel(null);
      if (state.hygiene.doorOpen) pendingDoorCloseRef.current = true;
      updateControls({ hepaBlowerOn: true, exhaustFanOn: true });
      updateViewport({
        cutawayMode: true,
        explodedMode: false,
        showAirflow: true,
        cameraPreset: 'hepa_unit',
      });
      return;
    }

    if (partId === 'puf') {
      setExtractedTrayLevel(null);
      if (state.hygiene.doorOpen) pendingDoorCloseRef.current = true;
      updateViewport({ cutawayMode: true, explodedMode: true, cameraPreset: 'isometric' });
      return;
    }

    if (partId === 'tech') {
      setExtractedTrayLevel(null);
      if (state.hygiene.doorOpen) pendingDoorCloseRef.current = true;
      updateViewport({ cutawayMode: true, explodedMode: false, cameraPreset: 'tech_bay' });
      return;
    }

    if (partId === 'sensors') {
      setExtractedTrayLevel(null);
      if (state.hygiene.doorOpen) pendingDoorCloseRef.current = true;
      updateViewport({
        cutawayMode: true,
        explodedMode: false,
        showSensors: true,
        showCameras: true,
        cameraPreset: 'interior',
      });
    }
  };

  const activateShowcasePartRef = useRef(activateShowcasePart);
  activateShowcasePartRef.current = activateShowcasePart;

  useEffect(() => {
    if (mode !== 'chamber' || !autoWalk) return;
    const timer = window.setInterval(() => {
      const idx = SHOWCASE_PARTS.findIndex((p) => p.id === activePart);
      const next = SHOWCASE_PARTS[(idx + 1) % SHOWCASE_PARTS.length];
      activateShowcasePartRef.current(next.id, false);
    }, 6200);
    return () => window.clearInterval(timer);
  }, [mode, autoWalk, activePart]);

  const applyLiveShowcaseStep = (stepIndex: number) => {
    const safeIdx = ((stepIndex % LIVE_SHOWCASE_STEPS.length) + LIVE_SHOWCASE_STEPS.length) % LIVE_SHOWCASE_STEPS.length;
    const step = LIVE_SHOWCASE_STEPS[safeIdx];
    setAutoWalk(false);
    setAutoRotate360(false);
    setLiveShowcaseIdx(safeIdx);
    setActivePart(step.part);
    setPartTextVisible(true);
    setRevealNonce((n) => n + 1);
    setExtractedTrayLevel(step.id === 'sprinkler-spray' ? 2 : null);

    if (step.id === 'door-seal' && stateRef.current.hygiene.doorOpen) {
      toggleDoor();
    } else if (step.id !== 'door-seal' && stateRef.current.hygiene.doorOpen) {
      pendingDoorCloseRef.current = true;
    }

    updateViewport({
      cutawayMode: step.cutaway,
      explodedMode: false,
      showAirflow: true,
      cameraPreset: step.preset,
    });

    if (step.id === 'door-seal') {
      updateControls({
        sprinklerOn: false,
        feedingPumpOn: false,
        uvCavitySanitizeOn: false,
        uvAirSterilizerOn: true,
        redLightOn: false,
        lightingOn: true,
      });
    } else if (step.id === 'hepa-uv-inlet' || step.id === 'sterile-airflow') {
      updateControls({
        hepaBlowerOn: true,
        exhaustFanOn: true,
        circulationFansOn: true,
        circulationFanSpeedPct: 68,
        freshAirInletPct: 78,
        uvAirSterilizerOn: true,
        uvCavitySanitizeOn: false,
        sprinklerOn: false,
        feedingPumpOn: false,
      });
    } else if (step.id === 'ultrasonic-fog') {
      updateControls({
        ultrasonicHumidifierOn: true,
        humidifierOn: true,
        mistingOn: true,
        sprinklerOn: false,
        feedingPumpOn: false,
        uvCavitySanitizeOn: false,
      });
    } else if (step.id === 'sprinkler-spray') {
      updateControls({
        sprinklerOn: true,
        mistingOn: true,
        feedingPumpOn: false,
        uvCavitySanitizeOn: false,
      });
      if (!stateRef.current.environment.sprayOnceActive) {
        triggerTraySprayOnce('hydration_mist');
      }
    } else if (step.id === 'feeding-pipe') {
      updateControls({
        sprinklerOn: false,
        feedingPumpOn: true,
        uvCavitySanitizeOn: false,
      });
    } else if (step.id === 'heat-red-rays') {
      updateControls({
        sprinklerOn: false,
        feedingPumpOn: false,
        lightingOn: true,
        redLightOn: true,
        heatingOn: true,
        coolingOn: false,
        autoControlEnabled: false,
        uvCavitySanitizeOn: false,
      });
    } else if (step.id === 'uv-cavity-hmi') {
      updateControls({
        sprinklerOn: false,
        feedingPumpOn: false,
        heatingOn: false,
        autoControlEnabled: true,
        uvAirSterilizerOn: true,
        uvCavitySanitizeOn: true,
        lightingOn: false,
        redLightOn: false,
      });
    }
  };

  const stopLiveShowcase = () => {
    setLiveShowcaseIdx(null);
    setLiveShowcasePlaying(false);
    updateControls({
      sprinklerOn: false,
      feedingPumpOn: false,
      uvCavitySanitizeOn: false,
      autoControlEnabled: true,
      lightingOn: true,
    });
  };

  const applyLiveShowcaseStepRef = useRef(applyLiveShowcaseStep);
  applyLiveShowcaseStepRef.current = applyLiveShowcaseStep;

  useEffect(() => {
    if (mode !== 'chamber' || liveShowcaseIdx === null || !liveShowcasePlaying) return;
    const timer = window.setInterval(() => {
      applyLiveShowcaseStepRef.current(liveShowcaseIdx + 1);
    }, 6400);
    return () => window.clearInterval(timer);
  }, [mode, liveShowcaseIdx, liveShowcasePlaying]);

  useEffect(() => {
    if (mode === 'preview' || mode === 'automation') {
      updateViewportRef.current({
        explodedMode: defaultExploded,
        cutawayMode: defaultCutaway,
      });
    }
  }, [mode, defaultExploded, defaultCutaway]);

  const glideCameraTo = (pos: [number, number, number], target: [number, number, number]) => {
    const cam = cameraRef.current;
    const ctrls = controlsRef.current;
    if (!cam || !ctrls) return;

    camTweenRef.current?.kill();
    const proxy = {
      px: cam.position.x,
      py: cam.position.y,
      pz: cam.position.z,
      tx: ctrls.target.x,
      ty: ctrls.target.y,
      tz: ctrls.target.z,
    };
    camTweenRef.current = gsap.to(proxy, {
      px: pos[0],
      py: pos[1],
      pz: pos[2],
      tx: target[0],
      ty: target[1],
      tz: target[2],
      duration: 0.9,
      ease: 'power3.inOut',
      onUpdate: () => {
        cam.position.set(proxy.px, proxy.py, proxy.pz);
        ctrls.target.set(proxy.tx, proxy.ty, proxy.tz);
      },
    });
  };

  useEffect(() => {
    if (hudRef.current) {
      gsap.fromTo(
        hudRef.current,
        { opacity: 0, y: 10 },
        { opacity: 1, y: 0, duration: 0.5, ease: 'power2.out' }
      );
    }
  }, [mode]);

  useEffect(() => {
    if (mode === 'automation') return;
    const spec = activePresets[state.viewport.cameraPreset] ?? activePresets.isometric;
    glideCameraTo(spec.pos, spec.target);
  }, [state.viewport.cameraPreset, state.viewport.chamberModel]);

  useEffect(() => {
    if (mode === 'growth') {
      const ys = is4x3 ? TRAY_LEVEL_YS_4X3 : is1642 ? TRAY_LEVEL_YS_1642 : TRAY_LEVEL_YS_POLY;
      const idx = Math.max(0, Math.min(ys.length - 1, activeBatch.rackIndex));
      const ly = ys[idx];
      const cx = is1642 ? -0.27 : is4x3 ? 0.04 : 0.06;
      glideCameraTo([cx + 0.55, ly + 0.3, 1.35], [cx, ly + 0.04, 0]);
    }
  }, [mode, activeBatch.rackIndex, is1642, is4x3]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareWebGL();
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglError('WebGL context could not be initialized in this browser.');
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const initialW = Math.max(container.clientWidth, 300);
    const initialH = Math.max(container.clientHeight, 240);
    renderer.setSize(initialW, initialH);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.touchAction = 'none';
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTarget = pmrem.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envTarget.texture;
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(40, initialW / initialH, 0.08, 120);
    const presets = mode === 'automation' ? activePresets :
      stateRef.current.viewport.chamberModel === 'industrial_1642l'
        ? CAMERA_PRESETS_1642 : CAMERA_PRESETS_POLY;
    const startPreset = mode === 'growth' ? presets.rack_closeup : presets.isometric;
    camera.position.set(...startPreset.pos);
    cameraRef.current = camera;

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(...startPreset.target);
    controls.enableDamping = true;
    controls.dampingFactor = 0.068;
    controls.enableRotate = true;
    controls.rotateSpeed = 0.78;
    controls.enableZoom = true;
    controls.zoomSpeed = 0.88;
    controls.enablePan = true;
    controls.panSpeed = 0.85;
    controls.screenSpacePanning = true;
    controls.touches = {
      ONE: THREE.TOUCH.ROTATE,
      TWO: THREE.TOUCH.DOLLY_PAN,
    };
    controls.minDistance = mode === 'chamber' ? 0.62 : 0.9;
    controls.maxDistance = mode === 'chamber' ? 6.8 : 7.5;
    controls.minPolarAngle = mode === 'chamber' ? 0.04 : 0.08;
    controls.maxPolarAngle = mode === 'chamber' ? Math.PI - 0.08 : Math.PI / 2 - 0.02;
    if (mode === 'preview') {
      controls.autoRotate = true;
      controls.autoRotateSpeed = 0.65;
    } else if (mode === 'chamber') {
      controls.autoRotate = autoRotate360Ref.current;
      controls.autoRotateSpeed = 1.65;
    }
    controls.update();
    controlsRef.current = controls;

    const onControlStart = () => {
      camTweenRef.current?.kill();
      if (autoRotate360Ref.current) {
        setAutoRotate360(false);
      }
      controls.autoRotate = false;
    };
    controls.addEventListener('start', onControlStart);

    const hemi = new THREE.HemisphereLight(0xdff0ff, 0x1a2621, 0.94);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff4e0, 1.65);
    keyLight.position.set(4.2, 5.4, 4.4);
    if (!isSoftwareGl) {
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.set(1024, 1024);
      keyLight.shadow.camera.left = -2.8;
      keyLight.shadow.camera.right = 2.8;
      keyLight.shadow.camera.top = 2.8;
      keyLight.shadow.camera.bottom = -2.8;
      keyLight.shadow.camera.near = 0.5;
      keyLight.shadow.camera.far = 18;
      keyLight.shadow.bias = -0.0005;
    }
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x9ed8c0, 0.52);
    rimLight.position.set(-3.8, 2.5, -3.2);
    scene.add(rimLight);

    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    const studioEnv = buildStudioEnvironment(
      scene,
      maxAniso,
      stateRef.current.viewport.chamberModel
    );

    const batchIds = Array.from({ length: maxLevels }, (_, idx) =>
      stateRef.current.batches.find((b) => b.rackIndex === idx)?.id ?? `tray-${idx + 1}`);
    const handles: ChamberSceneHandles = buildChamberDigitalTwin(
      maxAniso,
      isSoftwareGl,
      batchIds,
      stateRef.current.viewport.chamberModel
    );
    scene.add(handles.root);
    setCalloutAnchors(mode === 'chamber' ? handles.calloutAnchors : []);

    const equipmentBounds = new THREE.Box3();
    const equipmentCenter = new THREE.Vector3();
    const equipmentOutline = mode === 'automation' ? new THREE.Box3Helper(equipmentBounds, 0x78e2ac) : null;
    const equipmentOverlayMaterial = equipmentOutline ? new THREE.MeshBasicMaterial({
      transparent: true, opacity: 0.34, depthTest: false, depthWrite: false, toneMapped: false,
    }) : null;
    let equipmentOverlay: THREE.Mesh | undefined;
    if (equipmentOutline) {
      equipmentOutline.visible = false;
      const material = equipmentOutline.material as THREE.LineBasicMaterial;
      material.depthTest = false;
      material.toneMapped = false;
      equipmentOutline.renderOrder = 10;
      scene.add(equipmentOutline);
    }
    let locatedRequest = 0;
    let lastEquipmentKey = '';
    let focusedObject: THREE.Object3D | undefined;
    function updateEquipmentMarker() {
      if (!equipmentOutline) return;
      const marker = equipmentMarkerRef.current;
      const focus = equipmentFocusRef.current;
      const key = focus ? `${focus.objectId}:${focus.objectIndex ?? 0}` : '';
      if (key !== lastEquipmentKey) {
        lastEquipmentKey = key;
        focusedObject = focus && handles.interactables.filter(
          (object) => object.userData.inspectable?.id === focus.objectId
        )[focus.objectIndex ?? 0];
        if (equipmentOverlay) scene.remove(equipmentOverlay);
        equipmentOverlay = undefined;
        if (focusedObject instanceof THREE.Mesh && equipmentOverlayMaterial && !focus?.tray) {
          equipmentOverlay = new THREE.Mesh(focusedObject.geometry, equipmentOverlayMaterial);
          equipmentOverlay.matrixAutoUpdate = false;
          equipmentOverlay.renderOrder = 11;
          scene.add(equipmentOverlay);
        }
      }
      equipmentOutline.visible = Boolean(focusedObject && focus);
      if (!marker) return;
      if (!focusedObject || !focus) {
        marker.style.visibility = 'hidden';
        return;
      }

      equipmentBounds.setFromObject(focusedObject).expandByScalar(0.018);
      equipmentBounds.getCenter(equipmentCenter);
      const accent = focus.tray ? 0x7dd3fc : focus.confirmed ? 0x78e2ac : 0xb6c4c8;
      (equipmentOutline.material as THREE.LineBasicMaterial).color.setHex(accent);
      if (equipmentOverlay && equipmentOverlayMaterial) {
        equipmentOverlay.matrix.copy(focusedObject.matrixWorld);
        equipmentOverlay.matrixWorldNeedsUpdate = true;
        equipmentOverlayMaterial.color.setHex(accent);
      }
      if (locateRequestRef.current !== locatedRequest) {
        locatedRequest = locateRequestRef.current;
        const target = equipmentCenter.toArray();
        const [x, y, z] = target;
        glideCameraTo(focus.tray ? [x + 0.14, y + 0.48, z + 1.05] : [x + 0.72, y + 0.38, z + 1.6], target);
      }

      equipmentCenter.project(camera);
      const { x, y, z } = equipmentCenter;
      const onscreen = Math.abs(x) < 0.96 && Math.abs(y) < 0.94 && z >= -1 && z <= 1;
      marker.style.visibility = onscreen ? 'visible' : 'hidden';
      marker.style.left = `${50 + x * 50}%`;
      marker.style.top = `${50 - y * 50}%`;
      marker.dataset.side = x > 0.15 ? 'left' : 'right';
    }

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    const raycaster = new THREE.Raycaster();
    const trayHitMeshes = handles.trays.map((tray) => tray.hitMesh);
    let pointerDownPos = { x: 0, y: 0 };

    const onPointerMove = (e: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      _rayMouse.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      _rayMouse.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(_rayMouse, camera);
      const hits = raycaster.intersectObjects(handles.interactables, false);
      if (hits.length > 0) {
        const info = hits[0].object.userData?.inspectable;
        renderer.domElement.style.cursor = 'pointer';
        const lvl = info?.type === 'block' && typeof info.trayLevel === 'number' ? info.trayLevel : null;
        if (hoveredTrayRef.current !== lvl) {
          hoveredTrayRef.current = lvl;
          setHoveredLevel(lvl);
        }
      } else {
        renderer.domElement.style.cursor = 'grab';
        if (hoveredTrayRef.current !== null) {
          hoveredTrayRef.current = null;
          setHoveredLevel(null);
        }
      }
    };

    const onPointerDown = (e: PointerEvent) => {
      pointerDownPos = { x: e.clientX, y: e.clientY };
    };

    const onPointerUp = (e: PointerEvent) => {
      const dist = Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y);
      if (dist > 6) return;
      const rect = renderer.domElement.getBoundingClientRect();
      _rayMouse.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      _rayMouse.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(_rayMouse, camera);
      if (mode === 'automation') {
        if (!onTraySelectRef.current) return;
        const hit = raycaster.intersectObjects(trayHitMeshes, false)[0];
        const level = hit?.object.userData.inspectable?.trayLevel;
        if (typeof level === 'number') onTraySelectRef.current(level);
        return;
      }
      const hits = raycaster.intersectObjects(handles.interactables, false);
      if (hits.length > 0) {
        const info = hits[0].object.userData?.inspectable;
        if (info) {
          if (info.batchId) {
            setActiveBatchRef.current(info.batchId);
          }
          updateViewportRef.current({ selectedObject3D: info });

          if (mode === 'chamber') {
            setAutoWalk(false);
            const matchedPart = mapInspectableToPartId(typeof info.id === 'string' ? info.id : undefined);
            setActivePart(matchedPart);
            setPartTextVisible(true);
            setRevealNonce((n) => n + 1);
            if (info.id === 'plc-hmi') {
              setHmiOpen(true);
            }
          }

          const s = stateRef.current;
          const isDoorHit =
            typeof info.id === 'string' &&
            (info.id.startsWith('door-') || info.id === 'poly-door');

          if (isDoorHit) {
            if (mode === 'chamber' && s.hygiene.doorOpen && extractedTrayLevelRef.current !== null) {
              setExtractedTrayLevel(null);
              pendingDoorCloseRef.current = true;
            } else {
              pendingDoorCloseRef.current = false;
              toggleDoorRef.current();
            }
            return;
          }

          if (mode === 'chamber' && info.type === 'block' && typeof info.trayLevel === 'number') {
            pendingDoorCloseRef.current = false;
            const clickedLevel = info.trayLevel;
            if (extractedTrayLevelRef.current === clickedLevel) {
              setExtractedTrayLevel(null);
            } else {
              setExtractedTrayLevel(clickedLevel);
              if (!s.hygiene.doorOpen && !s.viewport.cutawayMode && !s.viewport.explodedMode) {
                toggleDoorRef.current();
              }
            }
          }
        }
      }
    };

    if (mode !== 'automation') {
      renderer.domElement.addEventListener('pointermove', onPointerMove);
      renderer.domElement.addEventListener('pointerdown', onPointerDown);
      renderer.domElement.addEventListener('pointerup', onPointerUp);
    } else {
      renderer.domElement.style.cursor = 'grab';
      renderer.domElement.addEventListener('pointerdown', onPointerDown);
      renderer.domElement.addEventListener('pointerup', onPointerUp);
    }

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setWebglError('WebGL context lost. Click Reset Camera or reload to restore the 3D chamber.');
    };
    const onContextRestored = () => setWebglError(null);
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);

    const resizeObserver = new ResizeObserver(() => {
      if (!mountRef.current) return;
      const w = Math.max(mountRef.current.clientWidth, 100);
      const h = Math.max(mountRef.current.clientHeight, 100);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    });
    resizeObserver.observe(container);

    let frameId = 0;
    let disposed = false;
    let lastTime = performance.now();
    let effectTime = lastTime;
    let airflowClock = 0;
    let currentDoorAngle = 0;
    let currentExplode = 0;
    let hmiTimer = 0;

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (gl && typeof gl.fenceSync === 'function') {
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
        const poll = () => {
          if (disposed) {
            if (sync) gl.deleteSync(sync);
            return;
          }
          const status = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
          if (status === gl.UNSIGNALED) {
            frameId = window.setTimeout(poll, 5);
          } else {
            if (sync) gl.deleteSync(sync);
            frameId = window.setTimeout(cb, 80);
          }
        };
        frameId = window.setTimeout(poll, 5);
      } else {
        frameId = window.setTimeout(cb, 90);
      }
    }

    function tick() {
      if (disposed) return;
      const since = performance.now();
      const paused = presentationPausedRef.current;
      const dt = paused ? 0 : Math.min((since - lastTime) / 1000, 0.12);
      if (!paused) effectTime += since - lastTime;
      lastTime = since;
      const now = effectTime;

      const s = stateRef.current;

      // 1. Cutaway & Exploded interpolation
      handles.cutawayPanelsGroup.visible = !s.viewport.cutawayMode;
      const targetExplode = s.viewport.explodedMode ? 1 : 0;
      currentExplode = THREE.MathUtils.damp(currentExplode, targetExplode, 6, dt);
      for (let i = 0; i < handles.explodables.length; i++) {
        const ep = handles.explodables[i];
        ep.object.position.copy(ep.basePos).addScaledVector(ep.offset, currentExplode);
      }

      // 2. Single or Double independently sealed door swing
      const targetDoorAngle = s.hygiene.doorOpen ? -Math.PI * 0.56 : 0;
      currentDoorAngle = paused ? targetDoorAngle : THREE.MathUtils.damp(currentDoorAngle, targetDoorAngle, 6, dt);
      handles.doorPivot.rotation.y = currentDoorAngle;
      if (handles.rightDoorPivot) {
        handles.rightDoorPivot.rotation.y = -currentDoorAngle;
      }

      if (s.hygiene.doorOpen) {
        const isCriticalDoor = s.hygiene.doorOpenSinceSec >= s.hygiene.doorOpenAlertThresholdSec;
        handles.doorStatusMat.color.setHex(isCriticalDoor ? 0xd94a4a : 0xd99226);
        handles.doorStatusMat.emissive.setHex(isCriticalDoor ? 0xd94a4a : 0xd99226);
      } else {
        handles.doorStatusMat.color.setHex(0x2e9e6b);
        handles.doorStatusMat.emissive.setHex(0x2e9e6b);
      }

      // 3. Fans rotation
      if (s.controls.hepaBlowerOn) {
        const inlineSpeed = 4 + (s.controls.freshAirInletPct / 100) * 10;
        for (let i = 0; i < handles.inlineFanBlades.length; i++) {
          handles.inlineFanBlades[i].rotation.x += inlineSpeed * dt;
        }
      }
      if (s.controls.exhaustFanOn) {
        for (let i = 0; i < handles.exhaustFanBlades.length; i++) {
          handles.exhaustFanBlades[i].rotation.y += 7.5 * dt;
        }
      }
      if (s.controls.circulationFansOn) {
        const speed = 1.6 + (s.controls.circulationFanSpeedPct / 100) * 5.0;
        for (let i = 0; i < handles.fanBlades.length; i++) {
          handles.fanBlades[i].rotation.x += speed * dt;
        }
      }

      // 4. HVAC indicator
      if (s.controls.coolingOn) {
        handles.hvacIndicatorMat.color.setHex(0x38bdf8);
        handles.hvacIndicatorMat.emissive.setHex(0x38bdf8);
      } else if (s.controls.heatingOn) {
        handles.hvacIndicatorMat.color.setHex(0xea7a38);
        handles.hvacIndicatorMat.emissive.setHex(0xea7a38);
      } else {
        handles.hvacIndicatorMat.color.setHex(0x475569);
        handles.hvacIndicatorMat.emissive.setHex(0x1e293b);
      }

      // 5. HEPA status
      if (s.environment.hepaStatus === 'Failed') {
        handles.hepaIndicatorMat.color.setHex(0xd94a4a);
        handles.hepaIndicatorMat.emissive.setHex(0xd94a4a);
      } else if (s.environment.hepaStatus === 'Degraded' || s.environment.hepaStatus === 'Service Due') {
        handles.hepaIndicatorMat.color.setHex(0xd99226);
        handles.hepaIndicatorMat.emissive.setHex(0xd99226);
      } else {
        handles.hepaIndicatorMat.color.setHex(0x2e9e6b);
        handles.hepaIndicatorMat.emissive.setHex(0x2e9e6b);
      }

      // 6. LED Lighting + Heating/Cooling Lamps + Red 660 nm + UV-C + Feeding Pipe
      const lightActive = s.controls.lightingOn;
      handles.ledStripMat.emissiveIntensity = lightActive ? 1.35 : 0.08;
      if (handles.heatingLightMat) {
        handles.heatingLightMat.emissiveIntensity = s.controls.heatingOn ? 1.65 : 0.12;
      }
      if (handles.coolingLightMat) {
        handles.coolingLightMat.emissiveIntensity = s.controls.coolingOn ? 1.65 : 0.12;
      }
      if (handles.redLightMat) {
        handles.redLightMat.emissiveIntensity = s.controls.redLightOn ? 1.5 : 0.06;
      }
      if (handles.uvAirMat) {
        handles.uvAirMat.emissiveIntensity = s.controls.uvAirSterilizerOn ? 1.5 : 0.06;
      }
      if (handles.uvCavityMat) {
        handles.uvCavityMat.emissiveIntensity = s.controls.uvCavitySanitizeOn ? 1.75 : 0.06;
      }
      if (handles.feedingFlowMat) {
        const feedFlowing = s.controls.feedingPumpOn || s.environment.feedingValveOpen;
        handles.feedingFlowMat.emissiveIntensity = feedFlowing ? 1.3 : 0.25;
        handles.feedingFlowMat.opacity = feedFlowing ? 0.92 : 0.38;
      }
      for (let i = 0; i < handles.interiorLights.length; i++) {
        handles.interiorLights[i].intensity = lightActive || s.controls.redLightOn ? 1.9 : 0.35;
        if (s.controls.redLightOn && !lightActive) {
          handles.interiorLights[i].color.setHex(0xff5a6e);
        } else if (s.controls.redLightOn && lightActive) {
          handles.interiorLights[i].color.setHex(0xffe6ec);
        } else {
          handles.interiorLights[i].color.setHex(0xeef8ff);
        }
      }

      // 7. Live 3D Touchscreen HMI update (~1 Hz)
      hmiTimer += dt;
      if (handles.updateHmiScreen && hmiTimer >= 0.9) {
        hmiTimer = 0;
        const ok = s.alerts.filter((a) => !a.resolved && a.level === 'CRITICAL').length === 0;
        handles.updateHmiScreen({
          temp: s.environment.temperature,
          tempSetpoint: s.controls.tempSetpoint,
          rh: s.environment.humidity,
          rhTarget: s.controls.humidityTarget,
          co2: s.environment.co2,
          co2Target: s.controls.co2TargetPpm,
          chamberDp: s.environment.pressureDiffPa,
          hepaDp: s.environment.hepaFilterDpPa,
          airflowM3h: s.environment.airflowM3h,
          doorOpen: s.hygiene.doorOpen,
          waterPct: s.environment.waterTankLevelPct,
          lightingOn: s.controls.lightingOn,
          esp32State: s.environment.esp32VentState,
          ok,
        });
      }

      // 8. Water sight glass & mist
      const tankRatio = Math.max(0.06, s.environment.waterTankLevelPct / 100);
      handles.waterLevelMesh.scale.y = tankRatio;

      const mistActive =
        (s.controls.humidifierOn ||
          s.controls.ultrasonicHumidifierOn ||
          s.controls.mistingOn) &&
        s.environment.waterTankLevelPct > 1;
      handles.mistPoints.visible = mistActive;
      if (mistActive) {
        const posAttr = handles.mistPoints.geometry.attributes.position as THREE.BufferAttribute;
        const arr = posAttr.array as Float32Array;
        const speedMult = s.controls.mistingOn ? 1.45 : s.controls.ultrasonicHumidifierOn ? 1.15 : 0.85;
        for (let i = 0; i < arr.length; i += 3) {
          arr[i] += handles.mistVelocities[i] * dt * speedMult;
          arr[i + 1] += handles.mistVelocities[i + 1] * dt * speedMult;
          arr[i + 2] += handles.mistVelocities[i + 2] * dt * speedMult;
          if (arr[i] > 0.38) {
            arr[i] = handles.mistBasePositions[i];
            arr[i + 1] = handles.mistBasePositions[i + 1];
            arr[i + 2] = handles.mistBasePositions[i + 2];
          }
        }
        posAttr.needsUpdate = true;
      }

      // 8b. One-Shot Uniform Tray Spray Bar ("Spirit / Mist Spray Once")
      if (handles.sprayBarGroup && handles.sprayPoints && handles.sprayBasePositions) {
        const baseX = s.viewport.chamberModel === 'industrial_1642l' ? -0.27 : 0.04;
        if (s.environment.sprayOnceActive) {
          handles.sprayPoints.visible = true;
          const phase = Math.max(0, Math.min(1, (4 - s.environment.sprayOnceRemainingSec) / 4));
          const sweepOffset = Math.sin(phase * Math.PI * 2) * 0.36;
          handles.sprayBarGroup.position.x = baseX + sweepOffset;
          const sMat = handles.sprayPoints.material as THREE.PointsMaterial;
          sMat.color.setHex(s.environment.sprayAgentMode === 'spirit_ipa' ? 0xc084fc : 0x7dd3fc);
          const sPosAttr = handles.sprayPoints.geometry.attributes.position as THREE.BufferAttribute;
          const sArr = sPosAttr.array as Float32Array;
          for (let i = 0; i < sArr.length; i += 3) {
            sArr[i + 1] -= 0.42 * dt;
            if (sArr[i + 1] < -0.22) {
              sArr[i] = handles.sprayBasePositions[i];
              sArr[i + 1] = handles.sprayBasePositions[i + 1];
              sArr[i + 2] = handles.sprayBasePositions[i + 2];
            }
          }
          sPosAttr.needsUpdate = true;
        } else {
          handles.sprayPoints.visible = false;
          handles.sprayBarGroup.position.x = baseX;
        }
      }

      // 8c. Volumetric White / Red (660 nm) / UV-C (254 nm) Rays, Overhead Sprinklers, Feeding Beads & Thermal Plumes
      const pulse = 0.85 + 0.15 * Math.sin(now * 0.0055);
      if (handles.whiteRayGroup && handles.whiteRayMat) {
        handles.whiteRayGroup.visible = lightActive;
        handles.whiteRayMat.opacity = lightActive ? 0.075 * pulse : 0;
      }
      if (handles.redRayGroup && handles.redRayMat) {
        handles.redRayGroup.visible = s.controls.redLightOn;
        handles.redRayMat.opacity = s.controls.redLightOn ? 0.16 * pulse : 0;
      }
      if (handles.uvCavityRayGroup && handles.uvCavityRayMat) {
        handles.uvCavityRayGroup.visible = s.controls.uvCavitySanitizeOn;
        handles.uvCavityRayMat.opacity = s.controls.uvCavitySanitizeOn ? 0.22 * pulse : 0;
        if (s.controls.uvCavitySanitizeOn && handles.uvWaveRings) {
          for (let i = 0; i < handles.uvWaveRings.length; i++) {
            const ring = handles.uvWaveRings[i];
            const phaseWave = ((now * 0.00045 + i * 0.33) % 1);
            ring.position.y = 1.72 - phaseWave * 1.38;
            const scaleRing = 0.85 + phaseWave * 0.45;
            ring.scale.set(scaleRing, scaleRing, 1);
          }
        }
      }
      if (handles.uvAirRayMat) {
        handles.uvAirRayMat.opacity =
          s.controls.uvAirSterilizerOn && s.controls.hepaBlowerOn ? 0.42 * pulse : 0.04;
      }

      // Overhead & shelf brass sprinkler fan cones, falling droplets & splash ripples
      const sprinklerActive =
        (s.controls.sprinklerOn || s.environment.sprayOnceActive) &&
        s.environment.waterTankLevelPct > 1.5;
      if (handles.sprinklerGroup && handles.sprinklerConeMat) {
        const isSpiritSpray = s.environment.sprayOnceActive && s.environment.sprayAgentMode === 'spirit_ipa';
        handles.sprinklerConeMat.color.setHex(isSpiritSpray ? 0xc084fc : 0x38bdf8);
        handles.sprinklerConeMat.opacity = sprinklerActive ? 0.32 * pulse : 0;
        handles.sprinklerGroup.children.forEach((child) => {
          if (child.userData.isSprinklerCone) {
            child.visible = sprinklerActive;
            if (sprinklerActive) {
              const coneScale = 0.94 + 0.06 * Math.sin(now * 0.012);
              child.scale.set(coneScale, 1, coneScale);
            }
          }
        });
        if (handles.sprinklerRipples) {
          handles.sprinklerRipples.forEach((rip, idx) => {
            rip.visible = sprinklerActive;
            if (sprinklerActive) {
              const p = ((now * 0.002 + idx * 0.17) % 1);
              const sc = 0.45 + p * 1.35;
              rip.scale.set(sc, sc, 1);
            }
          });
        }
        if (handles.sprinklerDrops && handles.sprinklerDropBase) {
          handles.sprinklerDrops.visible = sprinklerActive;
          if (sprinklerActive) {
            const dAttr = handles.sprinklerDrops.geometry.attributes.position as THREE.BufferAttribute;
            const dArr = dAttr.array as Float32Array;
            const dMat = handles.sprinklerDrops.material as THREE.PointsMaterial;
            dMat.color.setHex(isSpiritSpray ? 0xd8b4fe : 0x7dd3fc);
            for (let i = 0; i < dArr.length; i += 3) {
              dArr[i + 1] -= 0.56 * dt;
              dArr[i] += Math.sin(now * 0.01 + i) * 0.06 * dt;
              if (dArr[i + 1] < handles.sprinklerDropBase[i + 1] - 0.25) {
                dArr[i] = handles.sprinklerDropBase[i] + (((i * 19) % 100) / 100 - 0.5) * 0.08;
                dArr[i + 1] = handles.sprinklerDropBase[i + 1];
                dArr[i + 2] = handles.sprinklerDropBase[i + 2] + (((i * 43) % 100) / 100 - 0.5) * 0.08;
              }
            }
            dAttr.needsUpdate = true;
          }
        }
      }

      // Feeding pipe fluid bolus beads
      if (handles.feedingBeads) {
        const feedActive = s.controls.feedingPumpOn || s.environment.feedingValveOpen;
        for (let i = 0; i < handles.feedingBeads.length; i++) {
          const fb = handles.feedingBeads[i];
          fb.mesh.visible = feedActive;
          if (feedActive) {
            const tBead = (fb.offset + now * 0.00048) % 1;
            fb.curve.getPointAt(tBead, _vPos);
            fb.mesh.position.copy(_vPos);
          }
        }
      }

      // Thermal Heat / Cool Plume Ribbons
      if (handles.thermalPlumeGroup && handles.thermalPlumeMat) {
        const thermalOn = s.controls.heatingOn || s.controls.coolingOn;
        handles.thermalPlumeGroup.visible = thermalOn;
        if (thermalOn) {
          handles.thermalPlumeMat.color.setHex(s.controls.coolingOn ? 0x38bdf8 : 0xf97316);
          handles.thermalPlumeMat.opacity = 0.14 * pulse;
        }
      }

      // 9. Airflow streamlines
      handles.airflowGroup.visible =
        s.viewport.showAirflow && (s.controls.hepaBlowerOn || s.controls.exhaustFanOn);
      if (handles.airflowGroup.visible) {
        const flowSpeed = Math.max(0.14, (s.environment.airflowM3h / 180) * 0.28);
        airflowClock = (airflowClock + dt * flowSpeed) % 1;
        for (let i = 0; i < handles.airflowMarkers.length; i++) {
          const m = handles.airflowMarkers[i];
          const t = (m.offset + airflowClock) % 1;
          m.curve.getPointAt(t, _vPos);
          m.curve.getPointAt((t + 0.02) % 1, _vLook);
          m.mesh.position.copy(_vPos);
          m.mesh.lookAt(_vLook);
        }
      }

      handles.sensorsGroup.visible = s.viewport.showSensors;
      handles.camerasGroup.visible = s.viewport.showCameras;

      // 10. Sync Trays/Shelves, Telescopic Rails, Selection Outlines & Ganoderma Mats
      const activeIdx = Math.max(
        0,
        (s.batches.find((b) => b.id === s.activeBatchId)?.rackIndex ?? 0)
      );
      const selectedTrayLevel =
        s.viewport.selectedObject3D?.type === 'block' && s.viewport.selectedObject3D.trayLevel
          ? s.viewport.selectedObject3D.trayLevel
          : activeIdx + 1;

      const doorsClearForTray =
        (s.hygiene.doorOpen && Math.abs(currentDoorAngle) >= Math.PI * 0.34) ||
        s.viewport.cutawayMode ||
        s.viewport.explodedMode;

      let anyTrayExtended = false;
      for (let i = 0; i < handles.trays.length; i++) {
        const tray = handles.trays[i];
        const batch = s.batches.find((b) => b.rackIndex === tray.levelIndex);
        const targetProgress = batch?.growthProgress ?? 50;

        if (tray.displayProgress === 0 && targetProgress > 0) {
          tray.displayProgress = targetProgress;
        } else {
          tray.displayProgress = THREE.MathUtils.damp(
            tray.displayProgress,
            targetProgress,
            3.6,
            dt
          );
        }

        const flagged =
          !!batch &&
          (batch.contaminationStatus === 'Under Inspection' ||
            batch.contaminationStatus === 'Critical' ||
            batch.contaminationStatus === 'Isolated');

        updateSheetTrayVisual(
          tray,
          tray.displayProgress,
          handles.stageTextures,
          handles.bumpTextures,
          handles.flaggedTexture,
          handles.flaggedBumpTexture,
          flagged,
          batch?.harvested ?? false,
          batch?.speciesId ?? s.selectedSpeciesId,
          handles.speciesStageTextures
        );

        const levelNum = tray.levelIndex + 1;
        const isSelectedTray = selectedTrayLevel === levelNum;
        const isHoveredTray = hoveredTrayRef.current === levelNum;
        const isExtractedTray =
          mode === 'chamber' && extractedTrayLevelRef.current === levelNum;

        let targetSlide = 0;
        if (mode === 'chamber') {
          if (isExtractedTray && doorsClearForTray) {
            targetSlide = tray.maxSlideZ;
          } else if (isSelectedTray && s.hygiene.doorOpen && extractedTrayLevelRef.current === null) {
            targetSlide = 0.08;
          } else if (isHoveredTray && s.hygiene.doorOpen && extractedTrayLevelRef.current === null) {
            targetSlide = 0.04;
          }
        } else if (mode === 'growth' && isSelectedTray && doorsClearForTray) {
          targetSlide = 0.16;
        }

        const nextSlideZ = THREE.MathUtils.damp(tray.currentSlideZ, targetSlide, 6.2, dt);
        if (nextSlideZ > 0.06) {
          anyTrayExtended = true;
        }
        syncTrayMechanicsAndHighlight(
          tray,
          nextSlideZ,
          mode === 'chamber' ? isSelectedTray : false,
          isHoveredTray,
          dt
        );
      }

      if (pendingDoorCloseRef.current && !anyTrayExtended) {
        pendingDoorCloseRef.current = false;
        if (s.hygiene.doorOpen) {
          toggleDoorRef.current();
        }
      }

      syncAlertHighlights3D(
        handles.highlightBoxes,
        s.alerts,
        s.batches,
        s.viewport.showContaminationOverlay
      );

      if (mode === 'chamber') {
        controls.autoRotate = autoRotate360Ref.current;
        controls.target.x = THREE.MathUtils.clamp(controls.target.x, -1.65, 1.65);
        controls.target.y = THREE.MathUtils.clamp(controls.target.y, 0.12, 2.25);
        controls.target.z = THREE.MathUtils.clamp(controls.target.z, -1.45, 2.1);
      }

      controls.update();
      updateEquipmentMarker();
      renderer.render(scene, camera);

      if (mode === 'chamber' && s.viewport.showCallouts && handles.calloutAnchors.length > 0) {
        const cw = renderer.domElement.clientWidth || 1;
        const ch = renderer.domElement.clientHeight || 1;
        for (let i = 0; i < handles.calloutAnchors.length; i++) {
          const anchor = handles.calloutAnchors[i];
          const el = calloutPinRefs.current[anchor.id];
          if (!el) continue;
          _vProj.copy(anchor.position).project(camera);
          const visible = _vProj.z >= -1 && _vProj.z <= 1;
          if (!visible) {
            el.style.opacity = '0';
            el.style.pointerEvents = 'none';
            continue;
          }
          const sx = (_vProj.x * 0.5 + 0.5) * cw;
          const sy = (-_vProj.y * 0.5 + 0.5) * ch;
          el.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -100%)`;
          el.style.opacity = '1';
          el.style.pointerEvents = 'auto';
        }
      }

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    }

    tick();

    return () => {
      disposed = true;
      camTweenRef.current?.kill();
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObserver.disconnect();
      controls.removeEventListener('start', onControlStart);
      controls.dispose();
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);
      studioEnv.dispose();
      handles.dispose();
      equipmentOutline?.dispose();
      equipmentOverlayMaterial?.dispose();
      envTarget.dispose();
      renderer.dispose();
    };
  }, [mode, state.viewport.chamberModel]);

  if (mode === 'automation') {
    return (
      <div className="automation-viewport">
        <div ref={mountRef} className="absolute inset-0" />
        {equipmentFocus && !webglError && (
          <div ref={equipmentMarkerRef} className="automation-equipment-marker"
            data-confirmed={equipmentFocus.confirmed} data-equipment={equipmentFocus.objectId} data-tray={equipmentFocus.tray}>
            <div className="automation-equipment-label">
              <strong>{equipmentFocus.label}</strong>
              <span>{equipmentFocus.detail}</span>
            </div>
          </div>
        )}
        {liveChangeLabel && !webglError && <div className="automation-live-overlay" role="status">{liveChangeLabel}</div>}
        {webglError ? (
          <div className="absolute inset-0 grid place-items-center p-6 text-center text-white">{webglError}</div>
        ) : (
          <div className="automation-viewport-controls">
            <span>Drag to orbit</span>
            <button type="button" className="dash-btn small" aria-pressed={state.viewport.cutawayMode}
              onClick={() => updateViewport({ cutawayMode: !state.viewport.cutawayMode })}>
              <Layers size={14} /> Cutaway
            </button>
            <button type="button" className="dash-btn small"
              onClick={() => glideCameraTo(activePresets.isometric.pos, activePresets.isometric.target)}>
              <RotateCcw size={14} /> Reset view
            </button>
          </div>
        )}
      </div>
    );
  }

  const activeSpecies = state.speciesProfiles[activeBatch.speciesId];
  const currentStageObj = getStageFromProgress(activeBatch.growthProgress, activeSpecies.stages);
  const estHarvest = estimateHarvestDate(
    activeBatch.cultivationDate,
    activeBatch.growthProgress,
    activeSpecies.cycleDays
  );

  const selectedObj = state.viewport.selectedObject3D;
  const selectedBatch = selectedObj?.batchId
    ? state.batches.find((b) => b.id === selectedObj.batchId)
    : activeBatch;
  const selectedLevelReading =
    shelfReadings.find((r) => r.level === (selectedBatch?.rackIndex ?? 0) + 1) ?? shelfReadings[0];

  const activeTrayBatch =
    state.batches.find((b) => b.rackIndex === activeTrayLevel - 1) ?? activeBatch;
  const currentDemoStage: MyceliumStageDemoId = progressToDemoStage(activeTrayBatch.growthProgress);
  const isSelectedTrayExtracted = extractedTrayLevel === activeTrayLevel;

  if (mode === 'preview') {
    return (
      <div className={'relative w-full h-full bg-[#0c1116] overflow-hidden select-none ' + (embedded ? '' : 'min-h-[380px]')}>
        <div ref={mountRef} className="absolute inset-0 w-full h-full" />
        {webglError && <div className="absolute inset-0 grid place-items-center p-6 text-center text-white">{webglError}</div>}
        {!embedded && <>
        <div className="pointer-events-none absolute top-3 left-3 flex items-center gap-2 border border-[#22303a] bg-[#0f151b]/90 px-3 py-1.5 text-[11px] font-mono-tabular text-[#b8c7d4]">
          <span className="h-2 w-2 rounded-full bg-[#38b77c]" />
          <span>
            {is4x3
              ? 'CLIENT 4×3 FT ENCLOSED · 3 TIERS (~2 FT SPACING)'
              : is1642
                ? '1,642 L SS304 DOUBLE-DOOR · 2255 × 820 × 2010 MM · 4 SHELVES'
                : 'COMPACT POLYCARBONATE · 3 FT × 2 FT × 6 FT 5 IN · 4 LEVELS'}
          </span>
        </div>
        <div className="pointer-events-none absolute bottom-3 left-3 border border-[#22303a] bg-[#0f151b]/90 px-3 py-1.5 text-[11px] text-[#98a8b8]">
          Drag to orbit · Scroll to zoom · Click doors, HMI, or shelves
        </div>
        </>}
        {hoveredLevel && (
          <div className="pointer-events-none absolute top-3 right-3 border border-[#2e9e6b]/60 bg-[#10221a]/95 px-2.5 py-1 text-[11px] font-mono-tabular text-[#7be0ad]">
            Shelf Level {hoveredLevel}
          </div>
        )}
      </div>
    );
  }

  const chamberOverviewContent = (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-sm font-semibold text-[#eef2f5]">
          {is4x3
            ? 'Client 4×3 ft Enclosed Chamber (3 Tiers · ~2 ft)'
            : is1642
              ? '1,642 L Ganoderma SS304 Chamber'
              : 'Compact 4-Level Polycarbonate Prototype'}
        </h2>
        <span
          className={`px-2 py-0.5 text-[10px] font-mono-tabular font-semibold ${
            state.operatingMode === 'simulation'
              ? 'bg-[#2c2112] text-[#f5b65b] border border-[#b45f1c]/60'
              : 'bg-[#12291f] text-[#7be0ad] border border-[#2e9e6b]/60'
          }`}
        >
          {state.operatingMode === 'simulation' ? 'LIVE TWIN' : 'LIVE PLC/ESP32'}
        </span>
        <ContaminationStatusLabel status={overallHygieneStatus} />

        {/* Chamber Model Switcher */}
        <div className="flex border border-[#2a3744] bg-[#0d1318] p-0.5 text-[10px] font-mono-tabular w-fit">
          <button
            type="button"
            onClick={() => setChamberModel('industrial_1642l')}
            className={`px-2 py-0.5 transition-colors ${
              is1642 ? 'bg-[#2e9e6b] text-[#06120c] font-semibold' : 'text-[#9aa8b6] hover:text-white'
            }`}
          >
            1,642L SS304
          </button>
          <button
            type="button"
            onClick={() => setChamberModel('client_4x3_2ft')}
            className={`px-2 py-0.5 transition-colors ${
              is4x3 ? 'bg-[#2e9e6b] text-[#06120c] font-semibold' : 'text-[#9aa8b6] hover:text-white'
            }`}
          >
            4×3 ft (3-Tier)
          </button>
          <button
            type="button"
            onClick={() => setChamberModel('compact_polycarbonate')}
            className={`px-2 py-0.5 transition-colors ${
              !is1642 && !is4x3 ? 'bg-[#2e9e6b] text-[#06120c] font-semibold' : 'text-[#9aa8b6] hover:text-white'
            }`}
          >
            Compact Poly
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs font-mono-tabular text-[#a9b8c6]">
        <span>{state.environment.temperature.toFixed(1)}°C</span>
        <span aria-hidden="true">·</span>
        <span>{state.environment.humidity.toFixed(1)}% RH</span>
        <span aria-hidden="true">·</span>
        <span>{state.environment.co2} ppm CO₂</span>
        <span aria-hidden="true">·</span>
        <span>+{state.environment.pressureDiffPa.toFixed(1)} Pa</span>
        <span aria-hidden="true">·</span>
        <span>
          {is4x3
            ? '4 ft × 3 ft × ~6.2 ft · 3 Tiers (~2 ft)'
            : is1642
              ? '2255 × 820 × 2010 mm · 75 mm PUF'
              : '3 ft × 2 ft × 6 ft 5 in'}
        </span>
      </div>

      {/* Shelf / Tray Selector Strip */}
      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
        {Array.from({ length: maxLevels }, (_, lvlIdx) => {
          const b = state.batches.find((item) => item.rackIndex === lvlIdx);
          const isSelected = activeBatch.rackIndex === lvlIdx;
          const reading = shelfReadings[lvlIdx] ?? shelfReadings[0];
          return (
            <button
              key={lvlIdx}
              type="button"
              onClick={() => {
                if (b) {
                  setActiveBatch(b.id);
                  updateViewport({
                    selectedObject3D: {
                      type: 'block',
                      id: `tray-level-${lvlIdx + 1}`,
                      label: `Shelf Level ${lvlIdx + 1}`,
                      batchId: b.id,
                      trayLevel: lvlIdx + 1,
                      details: `${reading.temperatureC}°C · ${reading.humidityPct}% RH · ${reading.co2Ppm} ppm CO₂`,
                    },
                  });
                }
              }}
              className={`px-2 py-1 text-[11px] font-mono-tabular transition-colors ${
                isSelected
                  ? 'bg-[#2e9e6b] text-[#07110c] font-semibold'
                  : 'border border-[#26323c] bg-[#161d24] text-[#b8c4d0] hover:text-white'
              }`}
            >
              L{lvlIdx + 1} · {b ? `${b.growthProgress}%` : 'Empty'}
            </button>
          );
        })}
      </div>
    </div>
  );

  const selectedRecordContent = (selectedObj || selectedBatch) && (
    <div className="text-xs">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-[10px] font-mono-tabular uppercase tracking-wider text-[#7be0ad]">
            {selectedObj?.type === 'equipment'
              ? 'Chamber Hardware'
              : `Shelf Level ${(selectedBatch?.rackIndex ?? 0) + 1} Record`}
          </p>
          <p className="font-semibold text-[#eef2f5] mt-0.5">
            {selectedObj?.label ?? `Shelf Level ${(selectedBatch?.rackIndex ?? 0) + 1}`}
          </p>
          <p className="mt-0.5 text-[#8b99a8]">{selectedObj?.details ?? selectedBatch?.name}</p>
        </div>
        {selectedObj && (
          <button
            type="button"
            aria-label="Close inspector"
            onClick={() => updateViewport({ selectedObject3D: null })}
            className="p-1 text-[#8b99a8] hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {(!selectedObj || selectedObj.type === 'block') && selectedBatch && (
        <div className="mt-2.5 border-t border-[#222d37] pt-2.5 space-y-1.5">
          <div className="flex justify-between font-mono-tabular">
            <span className="text-[#8b99a8]">Batch ID</span>
            <span className="text-[#eef2f5]">{selectedBatch.id}</span>
          </div>
          <div className="flex justify-between font-mono-tabular">
            <span className="text-[#8b99a8]">Inoculation Date</span>
            <span className="text-[#eef2f5]">{selectedBatch.cultivationDate}</span>
          </div>
          <div className="flex justify-between font-mono-tabular">
            <span className="text-[#8b99a8]">Stage</span>
            <span className="text-[#eef2f5]">
              {selectedBatch.stage}/7 · {selectedBatch.growthProgress}%
            </span>
          </div>
          <div className="flex justify-between font-mono-tabular">
            <span className="text-[#8b99a8]">Shelf Microclimate</span>
            <span className="text-[#93c5fd]">
              {selectedLevelReading.temperatureC}°C · {selectedLevelReading.humidityPct}% ·{' '}
              {selectedLevelReading.co2Ppm} ppm
            </span>
          </div>
          <div className="flex justify-between items-center">
            <span className="text-[#8b99a8]">Latest Inspection</span>
            <span className="text-[11px] font-mono-tabular text-[#dce4ec]">
              {selectedBatch.finalInspectionResult}
            </span>
          </div>
          <div className="flex gap-2 pt-1.5">
            <button
              type="button"
              onClick={() => {
                setActiveBatch(selectedBatch.id);
                setActiveNav('growth');
              }}
              className="flex-1 bg-[#2e9e6b] px-2.5 py-1.5 font-semibold text-[#08120d] hover:bg-[#38b77c] transition-colors"
            >
              Sheet Timeline
            </button>
            <button
              type="button"
              onClick={() => toggleBatchIsolation(selectedBatch.id)}
              className="border border-[#36424f] bg-[#1a2129] px-2.5 py-1.5 font-medium text-[#eef2f5] hover:bg-[#232c36] transition-colors"
            >
              {selectedBatch.isolated ? 'Release' : 'Isolate'}
            </button>
          </div>
        </div>
      )}
    </div>
  );

  return (
    <div
      className="relative w-full h-full min-h-[540px] bg-[#0c1116] overflow-hidden select-none"
      data-testid="chamber-3d-viewport"
      data-stage={currentStageObj.stage}
      data-door-open={state.hygiene.doorOpen ? 'true' : 'false'}
    >
      <div ref={mountRef} className="absolute inset-0 w-full h-full" />

      {mode === 'chamber' && liveShowcaseIdx !== null && (
        <div className="pointer-events-auto absolute top-4 left-4 z-30 max-w-md border border-[#38b77c]/75 bg-[#0a131a]/92 backdrop-blur-md p-3.5 shadow-2xl space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="px-2 py-0.5 bg-[#2e9e6b] text-[#05120b] text-[10px] font-mono-tabular font-bold">
              LIVE SHOWCASE · STEP {LIVE_SHOWCASE_STEPS[liveShowcaseIdx].stepNum} / {LIVE_SHOWCASE_STEPS.length}
            </span>
            <button
              type="button"
              onClick={stopLiveShowcase}
              className="text-[11px] font-mono-tabular text-[#8b99a8] hover:text-white"
            >
              Exit Demo
            </button>
          </div>
          <h3 className="text-sm font-bold text-[#eef2f5]">
            {LIVE_SHOWCASE_STEPS[liveShowcaseIdx].title}
          </h3>
          <p className="text-xs text-[#c2cfd9] leading-relaxed">
            {LIVE_SHOWCASE_STEPS[liveShowcaseIdx].narration}
          </p>
          {LIVE_SHOWCASE_STEPS[liveShowcaseIdx].safetyNote && (
            <p className="border border-[#f87171]/60 bg-[#2b1417] px-2 py-1 text-[10px] font-mono-tabular text-[#fca5a5]">
              {LIVE_SHOWCASE_STEPS[liveShowcaseIdx].safetyNote}
            </p>
          )}
          <div className="h-1 bg-[#1b2733]">
            <div
              className="h-full bg-[#38b77c] transition-all duration-300"
              style={{ width: `${((liveShowcaseIdx + 1) / LIVE_SHOWCASE_STEPS.length) * 100}%` }}
            />
          </div>
          <div className="flex items-center justify-between gap-2 pt-0.5 text-[11px] font-mono-tabular">
            <button
              type="button"
              onClick={() => {
                setLiveShowcasePlaying(false);
                applyLiveShowcaseStep(liveShowcaseIdx - 1);
              }}
              className="inline-flex items-center gap-1 border border-[#2a3642] bg-[#141c24] px-2 py-1 text-[#b8c4d0] hover:text-white"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              <span>Prev</span>
            </button>
            <button
              type="button"
              onClick={() => setLiveShowcasePlaying((p) => !p)}
              className="inline-flex items-center gap-1 bg-[#2e9e6b] px-3 py-1 font-semibold text-[#06120c] hover:bg-[#38b77c]"
            >
              {liveShowcasePlaying ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
              <span>{liveShowcasePlaying ? 'Pause' : 'Resume'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setLiveShowcasePlaying(false);
                applyLiveShowcaseStep(liveShowcaseIdx + 1);
              }}
              className="inline-flex items-center gap-1 border border-[#2a3642] bg-[#141c24] px-2 py-1 text-[#7be0ad] hover:text-white"
            >
              <span>Next</span>
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {mode === 'chamber' && state.viewport.showCallouts && calloutAnchors.length > 0 && (
        <div className="pointer-events-none absolute inset-0 z-10 overflow-hidden">
          {calloutAnchors.map((anchor) => (
            <button
              key={anchor.id}
              ref={(el) => {
                calloutPinRefs.current[anchor.id] = el;
              }}
              type="button"
              onClick={() => activateShowcasePart(mapCalloutToPartId(anchor.id))}
              style={{ opacity: 0 }}
              className="absolute top-0 left-0 flex items-center gap-1.5 border border-[#2e9e6b]/65 bg-[#0e151c]/88 backdrop-blur-sm px-2 py-0.5 text-[10px] font-mono-tabular text-[#eef2f5] hover:border-[#7be0ad] hover:bg-[#13241d] transition-colors shadow-lg whitespace-nowrap"
            >
              <span className="h-1.5 w-1.5 rounded-full bg-[#38b77c] shrink-0" />
              <span className="font-semibold">{anchor.label}</span>
              <span className="text-[#7be0ad] hidden xl:inline">· {anchor.badge}</span>
            </button>
          ))}
        </div>
      )}

      {webglError && (
        <div className="absolute inset-0 z-20 flex items-center justify-center bg-[#0e1114]/95 p-6">
          <div className="max-w-md border border-[#262f38] bg-[#151a1f] p-5 text-sm">
            <p className="font-semibold text-[#eef2f5]">3D Viewport Fallback</p>
            <p className="mt-2 text-[#8b99a8]">{webglError}</p>
          </div>
        </div>
      )}

      {/* Top HUD: Minimal Identity Pill + Contextual Part Arrival Text Card in Showcase Mode */}
      {mode === 'chamber' ? (
        <>
          {/* Minimal Top-Left Brand + Live Telemetry Pill */}
          <div className="pointer-events-none absolute top-4 left-4 z-20 flex flex-wrap items-center gap-2 border border-[#22303a] bg-[#0e141a]/82 backdrop-blur-md px-3.5 py-2 text-[11px] font-mono-tabular">
            <span className="font-bold tracking-tight text-[#eef2f5]">MYCO-VAULT</span>
            <span className="text-[#47c98e]">
              {is1642 ? '1,642L SS304' : is4x3 ? '4×3 FT (3-TIER)' : 'COMPACT POLY'}
            </span>
            <span className="text-[#354452]">|</span>
            <span className="text-[#a9b8c6]">
              {state.environment.temperature.toFixed(1)}°C · {state.environment.humidity.toFixed(1)}% RH ·{' '}
              {state.environment.co2} ppm · +{state.environment.pressureDiffPa.toFixed(1)} Pa
            </span>
          </div>

          {/* Part-Arrival Contextual Text Card ("which part comes then the text appear") */}
          {partTextVisible ? (
            (() => {
              const partIdx = Math.max(0, SHOWCASE_PARTS.findIndex((p) => p.id === activePart));
              const part = SHOWCASE_PARTS[partIdx] ?? SHOWCASE_PARTS[0];
              return (
                <div
                  key={`${part.id}-${revealNonce}`}
                  ref={partCardRef}
                  className="pointer-events-auto absolute top-4 right-4 z-20 w-[min(365px,calc(100vw-2rem))] max-h-[calc(100vh-11rem)] overflow-y-auto border border-[#2e9e6b]/55 bg-[#0e151c]/88 backdrop-blur-md shadow-2xl p-4 space-y-3"
                >
                  <div className="flex items-start justify-between gap-2 border-b border-[#1f2c37] pb-2.5">
                    <div>
                      <p className="text-[10px] font-mono-tabular uppercase tracking-wider text-[#7be0ad]">
                        {part.badge}
                      </p>
                      <h2 className="mt-0.5 text-sm font-bold text-[#eef2f5]">{part.title}</h2>
                    </div>
                    <button
                      type="button"
                      aria-label="Hide part description"
                      onClick={() => setPartTextVisible(false)}
                      className="p-1 text-[#8b99a8] hover:text-white transition-colors"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <p className="text-xs leading-relaxed text-[#c4d0dc]">{part.summary}</p>

                  {/* Contextual Live Working Controls for the Active Part */}
                  {part.id === 'overview' && (
                    <div className="space-y-2 border-t border-[#1f2c37] pt-2.5 text-xs">
                      <div className="grid grid-cols-2 gap-2 font-mono-tabular text-[11px]">
                        <div className="border border-[#1f2c37] bg-[#121a22] px-2.5 py-1.5">
                          <span className="text-[#7a8896] block text-[10px]">DIMENSIONS</span>
                          <span className="text-[#eef2f5]">
                            {is4x3 ? '4×3×6.2 ft (3 Tiers)' : is1642 ? '2255×820×2010 mm' : '3×2×6.5 ft'}
                          </span>
                        </div>
                        <div className="border border-[#1f2c37] bg-[#121a22] px-2.5 py-1.5">
                          <span className="text-[#7a8896] block text-[10px]">HYGIENE</span>
                          <ContaminationStatusLabel status={overallHygieneStatus} />
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setLiveShowcasePlaying(true);
                          applyLiveShowcaseStep(0);
                        }}
                        className="w-full inline-flex items-center justify-center gap-1.5 bg-[#2e9e6b] px-3 py-2 text-xs font-semibold text-[#06120c] hover:bg-[#38b77c] transition-colors"
                      >
                        <Play className="h-3.5 w-3.5" />
                        <span>Play Real-Time Working Showcase</span>
                      </button>
                    </div>
                  )}

                  {part.id === 'doors' && (
                    <div className="space-y-2 border-t border-[#1f2c37] pt-2.5 text-xs">
                      <div className="flex items-center justify-between font-mono-tabular text-[11px]">
                        <span className="text-[#8b99a8]">Seal &amp; Pressure</span>
                        <span className={state.hygiene.doorOpen ? 'text-[#f5b65b]' : 'text-[#7be0ad]'}>
                          {state.hygiene.doorOpen
                            ? `OPEN (${state.hygiene.doorOpenSinceSec}s) · +${state.environment.pressureDiffPa.toFixed(1)} Pa`
                            : `SEALED · +${state.environment.pressureDiffPa.toFixed(1)} Pa`}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={handleToggleDoorInteractive}
                        className={`w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold transition-colors ${
                          state.hygiene.doorOpen
                            ? 'bg-[#d94a4a] text-white hover:bg-[#e55a5a]'
                            : 'bg-[#2e9e6b] text-[#06120c] hover:bg-[#38b77c]'
                        }`}
                      >
                        <DoorOpen className="h-3.5 w-3.5" />
                        <span>{state.hygiene.doorOpen ? 'Close & Latch Doors' : 'Open Double Doors'}</span>
                      </button>
                    </div>
                  )}

                  {part.id === 'trays' && (
                    <div className="space-y-2.5 border-t border-[#1f2c37] pt-2.5 text-xs">
                      <div className="flex flex-wrap gap-1">
                        {Array.from({ length: maxLevels }, (_, lvlIdx) => {
                          const b = state.batches.find((item) => item.rackIndex === lvlIdx);
                          const isSel = activeTrayLevel === lvlIdx + 1;
                          return (
                            <button
                              key={lvlIdx}
                              type="button"
                              onClick={() => {
                                selectTrayByLevel(lvlIdx + 1);
                                setExtractedTrayLevel(lvlIdx + 1);
                              }}
                              className={`px-2 py-1 text-[10px] font-mono-tabular transition-colors ${
                                isSel
                                  ? 'bg-[#2e9e6b] text-[#06120c] font-semibold'
                                  : 'border border-[#26323c] bg-[#141c24] text-[#b8c4d0] hover:text-white'
                              }`}
                            >
                              L{lvlIdx + 1} · {b ? `${b.growthProgress}%` : '—'}
                            </button>
                          );
                        })}
                      </div>

                      <div className="grid grid-cols-2 gap-1.5">
                        {MYCELIUM_DEMO_STAGES.map((st) => {
                          const active = currentDemoStage === st.id;
                          return (
                            <button
                              key={st.id}
                              type="button"
                              onClick={() => handleSelectMyceliumStage(st.id)}
                              className={`px-2 py-1.5 text-left border transition-colors ${
                                active
                                  ? 'border-[#2e9e6b] bg-[#173024] text-[#eef2f5]'
                                  : 'border-[#232d37] bg-[#131a21] text-[#9aa8b6] hover:text-white'
                              }`}
                            >
                              <span className={`block text-[10px] font-semibold ${active ? 'text-[#7be0ad]' : ''}`}>
                                {st.label}
                              </span>
                              <span className="block text-[10px] text-[#8b99a8] truncate">{st.description}</span>
                            </button>
                          );
                        })}
                      </div>

                      <div className="flex items-center justify-between font-mono-tabular text-[10px] border border-[#1f2c37] bg-[#121a22] px-2 py-1">
                        <span className="text-[#8b99a8]">30-Day Lifecycle</span>
                        <span className="text-[#7be0ad]">
                          Day {phase30.day}/30 · {phase30.phase}
                        </span>
                      </div>

                      <div className="flex gap-1.5">
                        <button
                          type="button"
                          onClick={handleToggleTrayExtraction}
                          className="flex-1 inline-flex items-center justify-center gap-1.5 border border-[#2e9e6b]/60 bg-[#14261d] px-2.5 py-1.5 text-[11px] font-medium text-[#7be0ad] hover:bg-[#1a3327]"
                        >
                          <MoveHorizontal className="h-3.5 w-3.5" />
                          <span>{isSelectedTrayExtracted ? 'Slide Tray In' : 'Extract Tray'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={togglePlayGrowth}
                          className="inline-flex items-center justify-center gap-1 bg-[#2e9e6b] px-3 py-1.5 text-[11px] font-semibold text-[#06120c] hover:bg-[#38b77c]"
                        >
                          {state.isPlayingGrowth ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
                          <span>{state.isPlayingGrowth ? 'Pause' : 'Grow'}</span>
                        </button>
                      </div>

                      <div className="grid grid-cols-3 gap-1.5">
                        <button
                          type="button"
                          onClick={() => updateControls({ sprinklerOn: !state.controls.sprinklerOn })}
                          className={`px-2 py-1.5 text-[10px] font-semibold transition-colors ${
                            state.controls.sprinklerOn
                              ? 'bg-[#0284c7] text-white'
                              : 'border border-[#2a3642] bg-[#141c24] text-[#9aa8b6]'
                          }`}
                        >
                          Sprinkler: {state.controls.sprinklerOn ? 'ON' : 'OFF'}
                        </button>
                        <button
                          type="button"
                          disabled={state.environment.sprayOnceActive}
                          onClick={() => triggerTraySprayOnce('spirit_ipa')}
                          className={`px-2 py-1.5 text-[10px] font-semibold transition-colors ${
                            state.environment.sprayOnceActive
                              ? 'bg-[#6b21a8] text-[#f3e8ff] animate-pulse'
                              : 'border border-[#a855f7]/60 bg-[#231433] text-[#d8b4fe] hover:bg-[#311c47]'
                          }`}
                        >
                          {state.environment.sprayOnceActive
                            ? `Spraying (${state.environment.sprayOnceRemainingSec.toFixed(0)}s)`
                            : 'Spray Once'}
                        </button>
                        <button
                          type="button"
                          onClick={() => updateControls({ redLightOn: !state.controls.redLightOn })}
                          className={`px-2 py-1.5 text-[10px] font-semibold transition-colors ${
                            state.controls.redLightOn
                              ? 'bg-[#be123c] text-white'
                              : 'border border-[#2a3642] bg-[#141c24] text-[#9aa8b6]'
                          }`}
                        >
                          660nm Ray: {state.controls.redLightOn ? 'ON' : 'OFF'}
                        </button>
                      </div>
                    </div>
                  )}

                  {part.id === 'hepa' && (
                    <div className="space-y-2 border-t border-[#1f2c37] pt-2.5 text-xs">
                      <div className="flex justify-between font-mono-tabular text-[11px]">
                        <span className="text-[#8b99a8]">HEPA ΔP · Sterile Airflow</span>
                        <span className="text-[#7be0ad]">
                          {state.environment.hepaFilterDpPa} Pa · {state.environment.airflowUniformityPct}% unif.
                        </span>
                      </div>
                      <div className="flex justify-between font-mono-tabular text-[11px]">
                        <span className="text-[#8b99a8]">UV-C Inlet · ACH</span>
                        <span className="text-[#c084fc]">
                          {state.environment.airSterilized ? 'STERILIZED' : 'RAW'} · {state.environment.airChangesPerHour} ACH
                        </span>
                      </div>
                      <div className="flex justify-between font-mono-tabular text-[11px]">
                        <span className="text-[#8b99a8]">ESP32 CO₂ Loop</span>
                        <span className="text-[#f5b65b]">
                          {state.environment.co2} / {state.controls.co2TargetPpm} ppm ({state.environment.esp32VentState})
                        </span>
                      </div>
                      <div className="grid grid-cols-3 gap-1">
                        <button
                          type="button"
                          onClick={() => updateControls({ hepaBlowerOn: !state.controls.hepaBlowerOn })}
                          className={`px-2 py-1.5 text-[10px] font-semibold ${
                            state.controls.hepaBlowerOn
                              ? 'bg-[#2e9e6b] text-[#06120c]'
                              : 'border border-[#2a3642] bg-[#141c24] text-[#9aa8b6]'
                          }`}
                        >
                          HEPA Fan
                        </button>
                        <button
                          type="button"
                          onClick={() => updateControls({ uvAirSterilizerOn: !state.controls.uvAirSterilizerOn })}
                          className={`px-2 py-1.5 text-[10px] font-semibold ${
                            state.controls.uvAirSterilizerOn
                              ? 'bg-[#7c3aed] text-white'
                              : 'border border-[#2a3642] bg-[#141c24] text-[#9aa8b6]'
                          }`}
                        >
                          UV-C Air
                        </button>
                        <button
                          type="button"
                          onClick={() => updateViewport({ showAirflow: !state.viewport.showAirflow })}
                          className={`px-2 py-1.5 text-[10px] font-semibold ${
                            state.viewport.showAirflow
                              ? 'border border-[#2e9e6b]/60 bg-[#14261d] text-[#7be0ad]'
                              : 'border border-[#2a3642] bg-[#141c24] text-[#9aa8b6]'
                          }`}
                        >
                          Flow Lines
                        </button>
                      </div>
                    </div>
                  )}

                  {part.id === 'puf' && (
                    <div className="grid grid-cols-2 gap-1.5 border-t border-[#1f2c37] pt-2.5 text-xs">
                      <button
                        type="button"
                        onClick={() => updateViewport({ cutawayMode: !state.viewport.cutawayMode })}
                        className={`inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-[11px] font-semibold ${
                          state.viewport.cutawayMode
                            ? 'bg-[#2e9e6b] text-[#06120c]'
                            : 'border border-[#2a3642] bg-[#141c24] text-[#9aa8b6]'
                        }`}
                      >
                        <Eye className="h-3.5 w-3.5" />
                        <span>Cutaway {state.viewport.cutawayMode ? 'ON' : 'OFF'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => updateViewport({ explodedMode: !state.viewport.explodedMode })}
                        className={`inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-[11px] font-semibold ${
                          state.viewport.explodedMode
                            ? 'bg-[#2e9e6b] text-[#06120c]'
                            : 'border border-[#2a3642] bg-[#141c24] text-[#9aa8b6]'
                        }`}
                      >
                        <Layers className="h-3.5 w-3.5" />
                        <span>Explode {state.viewport.explodedMode ? 'ON' : 'OFF'}</span>
                      </button>
                    </div>
                  )}

                  {part.id === 'tech' && (
                    <div className="space-y-2 border-t border-[#1f2c37] pt-2.5 text-[11px]">
                      <div className="grid grid-cols-3 gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            updateControls({
                              autoControlEnabled: false,
                              coolingOn: !state.controls.coolingOn,
                              heatingOn: false,
                            })
                          }
                          className={`inline-flex items-center justify-center gap-1 py-1.5 font-semibold ${
                            state.controls.coolingOn
                              ? 'bg-[#2563eb] text-white'
                              : 'border border-[#2a3642] bg-[#141c24] text-[#9aa8b6]'
                          }`}
                        >
                          <Snowflake className="h-3 w-3" />
                          <span>Cool</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            updateControls({
                              autoControlEnabled: false,
                              heatingOn: !state.controls.heatingOn,
                              coolingOn: false,
                            })
                          }
                          className={`inline-flex items-center justify-center gap-1 py-1.5 font-semibold ${
                            state.controls.heatingOn
                              ? 'bg-[#d97724] text-white'
                              : 'border border-[#2a3642] bg-[#141c24] text-[#9aa8b6]'
                          }`}
                        >
                          <Flame className="h-3 w-3" />
                          <span>Heat</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            updateControls({
                              autoControlEnabled: false,
                              mistingOn: !state.controls.mistingOn,
                              humidifierOn: !state.controls.mistingOn,
                              ultrasonicHumidifierOn: !state.controls.ultrasonicHumidifierOn,
                            })
                          }
                          className={`inline-flex items-center justify-center gap-1 py-1.5 font-semibold ${
                            state.controls.ultrasonicHumidifierOn || state.controls.mistingOn || state.controls.humidifierOn
                              ? 'bg-[#0ea5e9] text-[#04111a]'
                              : 'border border-[#2a3642] bg-[#141c24] text-[#9aa8b6]'
                          }`}
                        >
                          <Droplets className="h-3 w-3" />
                          <span>Ultrasonic</span>
                        </button>
                      </div>
                      <div className="grid grid-cols-2 gap-1.5 font-mono-tabular text-[10px]">
                        <button
                          type="button"
                          onClick={() => updateControls({ feedingPumpOn: !state.controls.feedingPumpOn })}
                          className={`py-1.5 px-2 font-semibold ${
                            state.controls.feedingPumpOn
                              ? 'bg-[#0891b2] text-white'
                              : 'border border-[#2a3642] bg-[#141c24] text-[#9aa8b6]'
                          }`}
                        >
                          Feed Pipe ({state.environment.feedingPanLevelPct.toFixed(0)}%)
                        </button>
                        <button
                          type="button"
                          onClick={refillFeedingPan}
                          className="border border-[#2a3642] bg-[#141c24] py-1.5 px-2 text-[#93c5fd] hover:text-white"
                        >
                          Refill Feed Pan
                        </button>
                      </div>
                      <div className="flex justify-between font-mono-tabular text-[10px] text-[#9aa8b6] border border-[#1f2c37] bg-[#121a22] px-2 py-1">
                        <span>N-P-K {state.environment.nitrogenMgKg}/{state.environment.phosphorusMgKg}/{state.environment.potassiumMgKg}</span>
                        <span>pH {state.environment.substratePh.toFixed(2)}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setHmiOpen(true)}
                        className="w-full inline-flex items-center justify-center gap-1.5 bg-[#2e9e6b] py-2 text-xs font-semibold text-[#06120c] hover:bg-[#38b77c] transition-colors"
                      >
                        <Monitor className="h-3.5 w-3.5" />
                        <span>Touch / Open 7–10&quot; HMI Screen</span>
                      </button>
                    </div>
                  )}

                  {part.id === 'sensors' && (
                    <div className="space-y-1 border-t border-[#1f2c37] pt-2.5 text-[10px] font-mono-tabular">
                      {shelfReadings.map((r) => (
                        <div key={r.level} className="flex justify-between text-[#b8c4d0]">
                          <span className="text-[#7be0ad]">L{r.level}</span>
                          <span>
                            {r.temperatureC}°C · {r.humidityPct}% · {r.co2Ppm} ppm
                          </span>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Quick Prev / Next Part Stepper inside card */}
                  <div className="flex items-center justify-between border-t border-[#1f2c37] pt-2 text-[11px]">
                    <button
                      type="button"
                      onClick={() =>
                        activateShowcasePart(
                          SHOWCASE_PARTS[(partIdx - 1 + SHOWCASE_PARTS.length) % SHOWCASE_PARTS.length].id
                        )
                      }
                      className="inline-flex items-center gap-1 text-[#9aa8b6] hover:text-white"
                    >
                      <ChevronLeft className="h-3.5 w-3.5" />
                      <span>Prev Part</span>
                    </button>
                    <span className="font-mono-tabular text-[#6f7d8c]">
                      {partIdx + 1} / {SHOWCASE_PARTS.length}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        activateShowcasePart(
                          SHOWCASE_PARTS[(partIdx + 1) % SHOWCASE_PARTS.length].id
                        )
                      }
                      className="inline-flex items-center gap-1 text-[#7be0ad] hover:text-white"
                    >
                      <span>Next Part</span>
                      <ChevronRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })()
          ) : (
            <button
              type="button"
              onClick={() => setPartTextVisible(true)}
              className="pointer-events-auto absolute top-4 right-4 z-20 border border-[#2a3744] bg-[#0e151c]/88 backdrop-blur-md px-3 py-1.5 text-xs font-mono-tabular text-[#7be0ad] hover:border-[#2e9e6b] transition-colors"
            >
              Show Part Info
            </button>
          )}
        </>
      ) : (
        <div
          ref={hudRef}
          className="pointer-events-none absolute top-4 left-4 right-4 z-10 flex flex-wrap items-start justify-between gap-3"
        >
          <div className="pointer-events-auto border border-[#22303a] bg-[#10161c]/95 px-4 py-3 max-w-2xl">
            {chamberOverviewContent}
          </div>

          {selectedRecordContent && (
            <div className="pointer-events-auto w-80 border border-[#2a3744] bg-[#10161c]/95 p-3.5">
              {selectedRecordContent}
            </div>
          )}
        </div>
      )}

      {/* Single Bottom Navigation Dock */}
      <div className="pointer-events-none absolute bottom-4 left-1/2 z-20 w-[min(1140px,96%)] -translate-x-1/2 flex flex-col items-center">
        <button
          type="button"
          onClick={() => setDockCollapsed((c) => !c)}
          aria-expanded={!dockCollapsed}
          className="pointer-events-auto flex items-center gap-1.5 border border-b-0 border-[#26323c] bg-[#0e151c]/90 backdrop-blur-md px-3 py-1 text-[11px] font-medium text-[#a3b1bf] hover:text-white transition-colors"
        >
          {dockCollapsed ? (
            <>
              <ChevronUp className="h-3.5 w-3.5" />
              <span>Show Navigation</span>
            </>
          ) : (
            <>
              <ChevronDown className="h-3.5 w-3.5" />
              <span>Hide Navigation</span>
            </>
          )}
        </button>

        {!dockCollapsed && (
          <div className="pointer-events-auto w-full border border-[#26323c] bg-[#0e151c]/90 backdrop-blur-md px-3.5 py-2.5 shadow-2xl">
            {mode === 'chamber' ? (
              <div className="flex flex-col gap-2">
                {/* Primary Single Part Navigation Row */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1" role="navigation" aria-label="Chamber parts">
                    {SHOWCASE_PARTS.map((p) => {
                      const active = activePart === p.id;
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => activateShowcasePart(p.id)}
                          aria-current={active ? 'step' : undefined}
                          className={`px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                            active
                              ? 'bg-[#2e9e6b] text-[#06120c] font-semibold'
                              : 'bg-[#161e26] text-[#b8c4d0] hover:bg-[#202b36] hover:text-white'
                          }`}
                        >
                          {p.navLabel}
                        </button>
                      );
                    })}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setHmiOpen(true)}
                      className="inline-flex items-center gap-1.5 border border-[#38bdf8]/60 bg-[#102433] px-2.5 py-1.5 text-xs font-semibold text-[#93c5fd] hover:bg-[#163145] transition-colors whitespace-nowrap"
                    >
                      <Monitor className="h-3.5 w-3.5" />
                      <span>7–10&quot; HMI Screen</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        if (liveShowcaseIdx !== null) {
                          stopLiveShowcase();
                        } else {
                          setLiveShowcasePlaying(true);
                          applyLiveShowcaseStep(0);
                        }
                      }}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                        liveShowcaseIdx !== null
                          ? 'bg-[#2e9e6b] text-[#06120c]'
                          : 'border border-[#2e9e6b]/60 bg-[#12261d] text-[#7be0ad] hover:bg-[#183326]'
                      }`}
                    >
                      {liveShowcaseIdx !== null ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                      <span>{liveShowcaseIdx !== null ? 'Stop Live Demo' : 'Live How It Works'}</span>
                    </button>

                    {/* Model Switcher */}
                    <div className="flex border border-[#2a3744] bg-[#0b1015] p-0.5 text-[11px] font-mono-tabular">
                      <button
                        type="button"
                        onClick={() => setChamberModel('industrial_1642l')}
                        className={`px-2 py-1 transition-colors whitespace-nowrap ${
                          is1642 ? 'bg-[#2e9e6b] text-[#06120c] font-semibold' : 'text-[#8b99a8] hover:text-white'
                        }`}
                      >
                        1,642L
                      </button>
                      <button
                        type="button"
                        onClick={() => setChamberModel('client_4x3_2ft')}
                        className={`px-2 py-1 transition-colors whitespace-nowrap ${
                          is4x3 ? 'bg-[#2e9e6b] text-[#06120c] font-semibold' : 'text-[#8b99a8] hover:text-white'
                        }`}
                      >
                        4×3 ft (3-Tier)
                      </button>
                      <button
                        type="button"
                        onClick={() => setChamberModel('compact_polycarbonate')}
                        className={`px-2 py-1 transition-colors whitespace-nowrap ${
                          !is1642 && !is4x3 ? 'bg-[#2e9e6b] text-[#06120c] font-semibold' : 'text-[#8b99a8] hover:text-white'
                        }`}
                      >
                        Compact
                      </button>
                    </div>
                  </div>
                </div>

                {/* Real-Time Visual FX Micro-Bar */}
                <div className="flex flex-wrap items-center gap-1.5 border-t border-[#1d2730] pt-2 text-[10px] font-mono-tabular">
                  <span className="text-[#7be0ad] font-semibold mr-1">LIVE 3D FX:</span>
                  <button
                    type="button"
                    onClick={() => updateControls({ sprinklerOn: !state.controls.sprinklerOn })}
                    className={`px-2 py-1 font-semibold transition-colors ${
                      state.controls.sprinklerOn
                        ? 'bg-[#0284c7] text-white'
                        : 'border border-[#262f38] bg-[#161c22] text-[#9aa8b6] hover:text-white'
                    }`}
                  >
                    Sprinkler {state.controls.sprinklerOn ? 'ON' : 'OFF'}
                  </button>
                  <button
                    type="button"
                    disabled={state.environment.sprayOnceActive}
                    onClick={() => triggerTraySprayOnce('spirit_ipa')}
                    className={`px-2 py-1 font-semibold transition-colors ${
                      state.environment.sprayOnceActive
                        ? 'bg-[#7e22ce] text-white animate-pulse'
                        : 'border border-[#262f38] bg-[#161c22] text-[#d8b4fe] hover:text-white'
                    }`}
                  >
                    {state.environment.sprayOnceActive
                      ? `Spray (${state.environment.sprayOnceRemainingSec.toFixed(0)}s)`
                      : 'Spray Once'}
                  </button>
                  <button
                    type="button"
                    onClick={() => updateControls({ uvAirSterilizerOn: !state.controls.uvAirSterilizerOn })}
                    className={`px-2 py-1 font-semibold transition-colors ${
                      state.controls.uvAirSterilizerOn
                        ? 'bg-[#7c3aed] text-white'
                        : 'border border-[#262f38] bg-[#161c22] text-[#9aa8b6] hover:text-white'
                    }`}
                  >
                    UV-C Air Ray
                  </button>
                  <button
                    type="button"
                    onClick={() => updateControls({ uvCavitySanitizeOn: !state.controls.uvCavitySanitizeOn })}
                    className={`px-2 py-1 font-semibold transition-colors ${
                      state.controls.uvCavitySanitizeOn
                        ? 'bg-[#a21caf] text-white'
                        : 'border border-[#262f38] bg-[#161c22] text-[#9aa8b6] hover:text-white'
                    }`}
                  >
                    UV Cavity Ray
                  </button>
                  <button
                    type="button"
                    onClick={() => updateControls({ redLightOn: !state.controls.redLightOn })}
                    className={`px-2 py-1 font-semibold transition-colors ${
                      state.controls.redLightOn
                        ? 'bg-[#be123c] text-white'
                        : 'border border-[#262f38] bg-[#161c22] text-[#9aa8b6] hover:text-white'
                    }`}
                  >
                    660nm Red Ray
                  </button>
                  <button
                    type="button"
                    onClick={() => updateControls({ feedingPumpOn: !state.controls.feedingPumpOn })}
                    className={`px-2 py-1 font-semibold transition-colors ${
                      state.controls.feedingPumpOn
                        ? 'bg-[#0891b2] text-white'
                        : 'border border-[#262f38] bg-[#161c22] text-[#9aa8b6] hover:text-white'
                    }`}
                  >
                    Feed Flow
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      updateControls({
                        autoControlEnabled: false,
                        heatingOn: !state.controls.heatingOn,
                        coolingOn: false,
                      })
                    }
                    className={`px-2 py-1 font-semibold transition-colors ${
                      state.controls.heatingOn
                        ? 'bg-[#d97724] text-white'
                        : 'border border-[#262f38] bg-[#161c22] text-[#9aa8b6] hover:text-white'
                    }`}
                  >
                    Heat Plume
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      updateControls({
                        autoControlEnabled: false,
                        coolingOn: !state.controls.coolingOn,
                        heatingOn: false,
                      })
                    }
                    className={`px-2 py-1 font-semibold transition-colors ${
                      state.controls.coolingOn
                        ? 'bg-[#2563eb] text-white'
                        : 'border border-[#262f38] bg-[#161c22] text-[#9aa8b6] hover:text-white'
                    }`}
                  >
                    Cool Plume
                  </button>
                </div>

                {/* Compact Working Scene Toggles */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#1d2730] pt-2 text-[11px]">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => updateViewport({ cutawayMode: !state.viewport.cutawayMode })}
                      className={`inline-flex items-center gap-1 px-2 py-1 font-medium transition-colors whitespace-nowrap ${
                        state.viewport.cutawayMode
                          ? 'border border-[#2e9e6b]/60 bg-[#182820] text-[#7be0ad]'
                          : 'border border-[#262f38] bg-[#161c22] text-[#9aa8b6] hover:text-white'
                      }`}
                    >
                      <Eye className="h-3 w-3" />
                      <span>Cutaway</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => updateViewport({ explodedMode: !state.viewport.explodedMode })}
                      className={`inline-flex items-center gap-1 px-2 py-1 font-medium transition-colors whitespace-nowrap ${
                        state.viewport.explodedMode
                          ? 'border border-[#2e9e6b]/60 bg-[#182820] text-[#7be0ad]'
                          : 'border border-[#262f38] bg-[#161c22] text-[#9aa8b6] hover:text-white'
                      }`}
                    >
                      <Layers className="h-3 w-3" />
                      <span>Explode</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => updateViewport({ showAirflow: !state.viewport.showAirflow })}
                      className={`inline-flex items-center gap-1 px-2 py-1 font-medium transition-colors whitespace-nowrap ${
                        state.viewport.showAirflow
                          ? 'border border-[#2e9e6b]/60 bg-[#182820] text-[#7be0ad]'
                          : 'border border-[#262f38] bg-[#161c22] text-[#9aa8b6] hover:text-white'
                      }`}
                    >
                      <Wind className="h-3 w-3" />
                      <span>Airflow</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => updateViewport({ showCallouts: !state.viewport.showCallouts })}
                      className={`inline-flex items-center gap-1 px-2 py-1 font-medium transition-colors whitespace-nowrap ${
                        state.viewport.showCallouts
                          ? 'border border-[#2e9e6b]/60 bg-[#182820] text-[#7be0ad]'
                          : 'border border-[#262f38] bg-[#161c22] text-[#9aa8b6] hover:text-white'
                      }`}
                    >
                      <MapPin className="h-3 w-3" />
                      <span>Pins</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        camTweenRef.current?.kill();
                        setAutoRotate360((r) => !r);
                      }}
                      className={`inline-flex items-center gap-1 px-2 py-1 font-medium transition-colors whitespace-nowrap ${
                        autoRotate360
                          ? 'bg-[#2e9e6b] text-[#06120c] font-semibold'
                          : 'border border-[#262f38] bg-[#161c22] text-[#9aa8b6] hover:text-white'
                      }`}
                    >
                      <RotateCw className={`h-3 w-3 ${autoRotate360 ? 'animate-spin' : ''}`} />
                      <span>360°</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => activateShowcasePart('overview')}
                      className="inline-flex items-center gap-1 border border-[#262f38] bg-[#161c22] px-2 py-1 font-medium text-[#9aa8b6] hover:text-white whitespace-nowrap"
                    >
                      <RotateCcw className="h-3 w-3" />
                      <span>Reset</span>
                    </button>
                  </div>

                  <span className="hidden md:inline font-mono-tabular text-[10px] text-[#7a8896]">
                    Click any part on the 3D chamber to focus &amp; reveal details · Drag to orbit
                  </span>
                </div>
              </div>
            ) : (
              <div className="flex flex-col gap-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={togglePlayGrowth}
                      className="inline-flex items-center gap-1.5 bg-[#2e9e6b] px-3 py-1.5 text-xs font-semibold text-[#07110c] hover:bg-[#38b77c] transition-colors whitespace-nowrap"
                    >
                      {state.isPlayingGrowth ? (
                        <>
                          <Pause className="h-3.5 w-3.5" />
                          <span>Pause Growth</span>
                        </>
                      ) : (
                        <>
                          <Play className="h-3.5 w-3.5" />
                          <span>Play Growth</span>
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={resetActiveBatchGrowth}
                      className="inline-flex items-center gap-1.5 border border-[#2e3a46] bg-[#1a2128] px-2.5 py-1.5 text-xs font-medium text-[#cfd8e0] hover:bg-[#242e38] whitespace-nowrap"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      <span>Reset</span>
                    </button>

                    <div className="flex items-center gap-1 border border-[#262f38] bg-[#161c22] p-0.5" role="group" aria-label="Growth speed">
                      {[0.5, 1, 2, 5].map((spd) => (
                        <button
                          key={spd}
                          type="button"
                          onClick={() => setGrowthSpeed(spd)}
                          className={`px-2 py-1 text-[11px] font-mono-tabular font-medium transition-colors ${
                            state.growthSpeed === spd
                              ? 'bg-[#2e9e6b] text-[#07110c]'
                              : 'text-[#9aa8b6] hover:text-white'
                          }`}
                        >
                          {spd}x
                        </button>
                      ))}
                    </div>

                    <select
                      aria-label="Select shelf batch"
                      value={activeBatch.id}
                      onChange={(e) => setActiveBatch(e.target.value)}
                      className="border border-[#2e3a46] bg-[#181e25] px-2.5 py-1.5 text-xs text-[#eef2f5] focus:outline-none focus:border-[#2e9e6b]"
                    >
                      {state.batches.filter((b) => isAssigned(b, state.viewport.chamberModel)).map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.id} · Shelf {b.rackIndex + 1} ({b.growthProgress}%)
                        </option>
                      ))}
                    </select>

                    <button
                      type="button"
                      onClick={() => updateViewport({ cutawayMode: !state.viewport.cutawayMode })}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                        state.viewport.cutawayMode
                          ? 'border border-[#2e9e6b]/60 bg-[#182820] text-[#7be0ad]'
                          : 'border border-[#262f38] bg-[#181e25] text-[#9aa8b6]'
                      }`}
                    >
                      <Eye className="h-3.5 w-3.5" />
                      <span>Cutaway</span>
                    </button>
                  </div>

                  <div className="flex items-center gap-3 text-xs font-mono-tabular">
                    <span className="text-[#eef2f5] font-semibold">{currentStageObj.shortName}</span>
                    <span className="text-[#38b77c] font-semibold">{activeBatch.growthProgress}%</span>
                    <span className="text-[#8b99a8] hidden sm:inline">Est. Mat Harvest: {estHarvest}</span>
                    {activeBatch.growthProgress >= 84 && !activeBatch.harvested && !activeBatch.isolated && (
                      <button
                        type="button"
                        onClick={() => harvestBatch(activeBatch.id)}
                        className="bg-[#2e9e6b] px-2.5 py-1 text-xs font-semibold text-[#07110c] hover:bg-[#38b77c] whitespace-nowrap"
                      >
                        Harvest Sheet
                      </button>
                    )}
                  </div>
                </div>

                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center gap-3">
                    <label htmlFor="growth-timeline-slider" className="text-[11px] text-[#8b99a8] whitespace-nowrap">
                      Sheet Lifecycle
                    </label>
                    <input
                      id="growth-timeline-slider"
                      type="range"
                      min={0}
                      max={100}
                      step={1}
                      value={activeBatch.growthProgress}
                      onChange={(e) => setBatchProgress(activeBatch.id, Number(e.target.value))}
                      className="w-full h-1.5 cursor-pointer"
                    />
                  </div>
                  <div className="grid grid-cols-7 gap-1 text-[10px]">
                    {activeSpecies.stages.map((st) => {
                      const active = currentStageObj.stage === st.stage;
                      return (
                        <button
                          key={st.stage}
                          type="button"
                          onClick={() =>
                            setBatchProgress(
                              activeBatch.id,
                              Math.round((st.progressRange[0] + st.progressRange[1]) / 2)
                            )
                          }
                          className={`truncate px-1.5 py-1 text-left transition-colors ${
                            active
                              ? 'bg-[#1c3227] text-[#7be0ad] font-semibold border border-[#2e9e6b]/50'
                              : 'bg-[#161c22] text-[#8b99a8] hover:text-[#eef2f5]'
                          }`}
                        >
                          {st.stage}. {st.shortName}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
      <TouchscreenHmiModal open={hmiOpen} onClose={() => setHmiOpen(false)} />
    </div>
  );
};
