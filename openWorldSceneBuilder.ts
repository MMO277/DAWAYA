import * as THREE from 'three';
import { buildHospitalBuilding } from './openWorldHospitalBuilding';
import { FloorId, STOREY_HEIGHT } from './openWorldInteriorLayout';
import { CharacterHandle, placeProp, spawnCharacter } from './openWorldModels';
import { placeBlenderModel } from './openWorldBlenderModels';
import { dressHospitalRooms, registerCeilingLamp } from './openWorldRoomKit';
import {
  EquipmentId,
  HOSPITAL_DEPARTMENTS,
  HOSPITAL_EQUIPMENT_ITEMS,
  HOSPITAL_PATIENTS,
  HOSPITAL_STAFF_NPCS,
  HOSPITAL_WORKSTATIONS,
  PatientDef,
  PatientSimState,
} from './openWorldHospitalData';

export interface BoxObstacle {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  floor: FloorId;
}

export interface PatientVisualRig {
  def: PatientDef;
  group: THREE.Group;
  marker: THREE.Mesh<THREE.SphereGeometry, THREE.MeshStandardMaterial>;
}

export interface EquipmentVisualRig {
  id: EquipmentId;
  mesh: THREE.Group;
  homePos: THREE.Vector3;
  worldPos: THREE.Vector3;
  holder: 'world'| 'player'| 'placed';
  floor: FloorId;
}

export interface WalkerWaypoint {
  x: number;
  z: number;
  floor: FloorId;
}

export interface WalkingPedestrian {
  id: string;
  kind: 'staff' | 'patient';
  group: THREE.Group;
  legs: THREE.Mesh[];
  arms: THREE.Mesh[];
  agent: CharacterHandle | null;
  route: WalkerWaypoint[];
  seg: number;
  t: number;
  speed: number;
  swing: number;
  pos: { x: number; z: number; floor: FloorId };
}

// Hand-authored walking routes. Every waypoint sits inside a room and every
// doorway crossing goes through the gap left in the wall, so nobody walks
// through a wall. A segment that changes floor is walked up the stairwell,
// which is what makes staff and patients move between floors.
export const STAFF_ROUTES: Record<string, WalkerWaypoint[]> = {
  'staff-charge-nurse': [
    { x: 0, z: 15.4, floor: 1 },
    { x: 0, z: 10, floor: 1 },
    { x: -2.6, z: 7, floor: 1 },
    { x: -7, z: 7, floor: 1 },
    { x: -12, z: 6, floor: 1 },
    { x: -7, z: 7, floor: 1 },
    { x: -2.6, z: 7, floor: 1 },
    { x: 0, z: 4, floor: 1 },
    { x: 0, z: -3, floor: 1 },
    { x: 2.6, z: -5, floor: 1 },
    { x: 8, z: -5, floor: 1 },
    { x: 12, z: -4, floor: 1 },
    { x: 8, z: -5, floor: 1 },
    { x: 2.6, z: -5, floor: 1 },
    { x: 0, z: -8, floor: 1 },
    { x: 0, z: -13, floor: 1 },
    { x: 0, z: -13, floor: 0 },
    { x: 0, z: -8.4, floor: 0 },
    { x: 0, z: 2, floor: 0 },
    { x: 0, z: 10, floor: 0 },
    { x: -3.2, z: 12.6, floor: 0 },
    { x: -1.5, z: 16, floor: 0 },
    { x: 0, z: 12, floor: 0 },
    { x: 0, z: 2, floor: 0 },
    { x: 0, z: -8.4, floor: 0 },
    { x: 0, z: -13, floor: 0 },
    { x: 0, z: -13, floor: 1 },
    { x: 0, z: -8, floor: 1 },
  ],
  'staff-receptionist': [
    { x: -3.0, z: 15.5, floor: 0 },
    { x: -3.0, z: 18.6, floor: 0 },
    { x: 0.8, z: 18.6, floor: 0 },
    { x: 4.8, z: 17.6, floor: 0 },
    { x: 5.8, z: 12.8, floor: 0 },
    { x: 2.6, z: 9.2, floor: 0 },
    { x: -1.6, z: 9.6, floor: 0 },
    { x: -4.0, z: 12.4, floor: 0 },
  ],
  'staff-er-physician': [
    { x: -11, z: 14.5, floor: 0 },
    { x: -13.5, z: 15.4, floor: 0 },
    { x: -16.5, z: 14.4, floor: 0 },
    { x: -18.6, z: 13.2, floor: 0 },
    { x: -18, z: 9.6, floor: 0 },
    { x: -14.5, z: 9.2, floor: 0 },
    { x: -11.2, z: 11.4, floor: 0 },
  ],
  'staff-radiologist': [
    { x: 13, z: -7.5, floor: 0 },
    { x: 10, z: -9, floor: 0 },
    { x: 8, z: -12, floor: 0 },
    { x: 13, z: -13.5, floor: 0 },
    { x: 17, z: -11, floor: 0 },
    { x: 17, z: -6, floor: 0 },
    { x: 14, z: -4, floor: 0 },
  ],
  'staff-lab-specialist': [
    { x: -13, z: -7.5, floor: 0 },
    { x: -10, z: -10, floor: 0 },
    { x: -8, z: -13, floor: 0 },
    { x: -13, z: -14, floor: 0 },
    { x: -17, z: -12, floor: 0 },
    { x: -18, z: -8, floor: 0 },
    { x: -16, z: -4.5, floor: 0 },
  ],
  'staff-pharmacist': [
    { x: 11, z: 15, floor: 0 },
    { x: 11.6, z: 17.6, floor: 0 },
    { x: 14.6, z: 17.2, floor: 0 },
    { x: 17.6, z: 15.4, floor: 0 },
    { x: 15, z: 11.4, floor: 0 },
    { x: 11.4, z: 12, floor: 0 },
  ],
};

// Ambulatory patients: people who are not confined to a bed and walk the
// lobby, the ER waiting area, and (for one of them) up to the wards and back.
export const AMBULATORY_PATIENTS: { id: string; color: number; speed: number; route: WalkerWaypoint[] }[] = [
  {
    id: 'walker-patient-lobby',
    color: 0x94a3b8,
    speed: 0.95,
    route: [
      { x: 0, z: -6, floor: 0 },
      { x: 0, z: 2, floor: 0 },
      { x: 0, z: 10, floor: 0 },
      { x: -2.2, z: 14, floor: 0 },
      { x: -2.2, z: 18.4, floor: 0 },
      { x: 2.2, z: 18.6, floor: 0 },
      { x: 3.2, z: 11, floor: 0 },
      { x: 0, z: 4, floor: 0 },
    ],
  },
  {
    id: 'walker-patient-crossfloor',
    color: 0xa5b4fc,
    speed: 0.9,
    route: [
      { x: -9, z: -6, floor: 1 },
      { x: -2.6, z: -5, floor: 1 },
      { x: 0, z: -5, floor: 1 },
      { x: 0, z: -12, floor: 1 },
      { x: 0, z: -13, floor: 1 },
      { x: 0, z: -13, floor: 0 },
      { x: 0, z: -8.4, floor: 0 },
      { x: 0, z: 3, floor: 0 },
      { x: 0, z: 10, floor: 0 },
      { x: 3.4, z: 12.4, floor: 0 },
      { x: 6.6, z: 12.6, floor: 0 },
      { x: 10.4, z: 13.4, floor: 0 },
      { x: 6.6, z: 12.6, floor: 0 },
      { x: 0, z: 10, floor: 0 },
      { x: 0, z: 3, floor: 0 },
      { x: 0, z: -8.4, floor: 0 },
      { x: 0, z: -13, floor: 0 },
      { x: 0, z: -13, floor: 1 },
      { x: 0, z: -12, floor: 1 },
      { x: 0, z: -5, floor: 1 },
      { x: -2.6, z: -5, floor: 1 },
    ],
  },
  {
    id: 'walker-patient-er',
    color: 0xfcd34d,
    speed: 0.8,
    route: [
      { x: -9.5, z: 9.5, floor: 0 },
      { x: -12, z: 8.2, floor: 0 },
      { x: -16, z: 8.4, floor: 0 },
      { x: -19.4, z: 10.2, floor: 0 },
      { x: -20, z: 14.4, floor: 0 },
      { x: -16, z: 17.8, floor: 0 },
      { x: -12.4, z: 18.2, floor: 0 },
      { x: -9.6, z: 16, floor: 0 },
    ],
  },
];

export interface OpenWorldSceneRuntime {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  playerGroup: THREE.Group;
  playerCarryAnchor: THREE.Group;
  playerTorso: THREE.Mesh;
  playerLimbs: THREE.Mesh[];
  playerShoes: THREE.Mesh[];
  waypointGroup: THREE.Group;
  waypointRing: THREE.Mesh;
  compassArrow: THREE.Group;
  patientRigs: Record<string, PatientVisualRig>;
  equipmentRigs: Record<string, EquipmentVisualRig>;
  playerAgent: CharacterHandle;
  walkers: WalkingPedestrian[];
  walkerPos: Record<string, { x: number; z: number; floor: FloorId }>;
  updateWalkers: (dt: number) => void;
  ambulanceBeaconRed: THREE.Mesh<THREE.SphereGeometry, THREE.MeshStandardMaterial>;
  ambulanceBeaconBlue: THREE.Mesh<THREE.SphereGeometry, THREE.MeshStandardMaterial>;
  obstacles: BoxObstacle[];
  checkBlocked: (x: number, z: number, floor: FloorId) => boolean;
  setFloor: (floor: FloorId) => void;
  cameraOccluders: THREE.Object3D[];
  syncEquipmentAttachments: (
    carriedItemId: EquipmentId | null,
    placedItems: Record<string, EquipmentId[]>,
    droppedPositions: Record<string, { x: number; z: number }>,
  ) => void;
  syncPatientVisuals: (patientStates: Record<string, PatientSimState>) => void;
  dispose: () => void;
}

function createSignCanvasTexture(
  titleAr: string,
  titleEn: string,
  badgeIcon: string,
  accentHex: string,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 160;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#241610';
    ctx.fillRect(0, 0, 512, 160);
    ctx.strokeStyle = accentHex;
    ctx.lineWidth = 8;
    ctx.strokeRect(6, 6, 500, 148);

    ctx.fillStyle = accentHex;
    ctx.fillRect(14, 14, 88, 132);

    ctx.font = 'bold 54px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffffff';
    ctx.fillText(badgeIcon, 58, 80);

    ctx.textAlign = 'left';
    ctx.fillStyle = '#FBF3E9';
    ctx.font = 'bold 28px sans-serif';
    ctx.fillText(titleAr.slice(0, 34), 118, 56);

    ctx.fillStyle = '#F0A173';
    ctx.font = '600 22px sans-serif';
    ctx.fillText(titleEn.slice(0, 38), 118, 108);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

export function buildOpenWorldHospitalScene(
  width: number,
  height: number,
): OpenWorldSceneRuntime {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xdbeafe);
  scene.fog = new THREE.FogExp2(0xdbeafe, 0.0085);

  const camera = new THREE.PerspectiveCamera(56, width / height, 0.1, 220);
  camera.position.set(0, 8.5, 5);

  const hemi = new THREE.HemisphereLight(0xf8fbff, 0x27313d, 0.03);
  scene.add(hemi);

  const sun = new THREE.DirectionalLight(0xfffbeb, 1.15);
  sun.position.set(22, 36, 18);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.radius = 3.5;
  sun.shadow.bias = -0.0006;
  sun.shadow.camera.near = 2;
  sun.shadow.camera.far = 110;
  const d = 48;
  sun.shadow.camera.left = -d;
  sun.shadow.camera.right = d;
  sun.shadow.camera.top = d;
  sun.shadow.camera.bottom = -d;
  scene.add(sun);

  const obstacles: BoxObstacle[] = [];
  const texturesToDispose: THREE.Texture[] = [];

  // Campus Ground & Hospital Courtyard
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(116, 116),
    new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.92 }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);

  // Green landscaped hospital park border
  const lawn = new THREE.Mesh(
    new THREE.PlaneGeometry(104, 104),
    new THREE.MeshStandardMaterial({ color: 0x86efac, roughness: 0.94 }),
  );
  lawn.rotation.x = -Math.PI / 2;
  lawn.position.y = 0.01;
  lawn.receiveShadow = true;
  scene.add(lawn);

  // ---------------------------------------------------------------------
  // The hospital is one building with a ground floor and an upper floor.
  // Every floor-scoped object is parented to its floor root, so switching
  // floors is a visibility swap: no roof over the floor the player is on,
  // and the other floor's walls and furniture never block the camera.
  // ---------------------------------------------------------------------
  const building = buildHospitalBuilding(scene, obstacles);
  const floorRoots: Record<FloorId, THREE.Group> = building.floorRoots;
  const floorRoot = (floor: FloorId) => floorRoots[floor] ?? floorRoots[0];

  // Paved forecourt and ambulance approach in front of the main entrance
  const forecourtMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.9 });
  const forecourt = new THREE.Mesh(new THREE.BoxGeometry(30, 0.06, 14), forecourtMat);
  forecourt.position.set(0, 0.03, 28);
  forecourt.receiveShadow = true;
  scene.add(forecourt);
  const bayLineMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.8 });
  for (let i = -2; i <= 2; i += 1) {
    const line = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.02, 6), bayLineMat);
    line.position.set(i * 2.6, 0.07, 30);
    scene.add(line);
  }

  // Build Workstations & Recognizable Department Equipment (Nursing Station, X-Ray Scanner, Lab Analyzer, Pharmacy Counter, Exam Table, Supply Shelf)
  for (const ws of HOSPITAL_WORKSTATIONS) {
    const wsGroup = new THREE.Group();
    wsGroup.position.set(ws.x, 0, ws.z);
    floorRoot(ws.floor ?? 0).add(wsGroup);

    if (ws.kind === 'nursing_station') {
      const counter = new THREE.Mesh(
        new THREE.BoxGeometry(4.6, 1.08, 1.5),
        new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.45 }),
      );
      counter.position.y = 0.54;
      counter.castShadow = true;
      const top = new THREE.Mesh(
        new THREE.BoxGeometry(4.8, 0.12, 1.65),
        new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.3 }),
      );
      top.position.y = 1.12;
      const monitor = new THREE.Mesh(
        new THREE.BoxGeometry(0.85, 0.55, 0.08),
        new THREE.MeshStandardMaterial({ color: 0x0f172a, emissive: 0x38bdf8, emissiveIntensity: 0.45 }),
      );
      monitor.position.set(-0.9, 1.48, 0);
      wsGroup.add(counter, top, monitor);
      obstacles.push({ floor: ws.floor ?? 0, minX: ws.x - 2.5, maxX: ws.x + 2.5, minZ: ws.z - 0.9, maxZ: ws.z + 0.9 });
    } else if (ws.kind === 'xray_console') {
      // X-Ray Gantry Table + Lead Shielded Console
      const scannerTable = new THREE.Mesh(
        new THREE.BoxGeometry(2.6, 0.85, 1.2),
        new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.5 }),
      );
      scannerTable.position.set(-1.5, 0.42, -1.6);
      const xrayArch = new THREE.Mesh(
        new THREE.TorusGeometry(1.15, 0.18, 12, 28, Math.PI),
        new THREE.MeshStandardMaterial({ color: 0x3b82f6, metalness: 0.3, roughness: 0.35 }),
      );
      xrayArch.position.set(-1.5, 0.85, -1.6);
      const consoleDesk = new THREE.Mesh(
        new THREE.BoxGeometry(1.8, 1.05, 1.0),
        new THREE.MeshStandardMaterial({ color: 0x2563eb, roughness: 0.4 }),
      );
      consoleDesk.position.set(0, 0.52, 0);
      const lightbox = new THREE.Mesh(
        new THREE.BoxGeometry(1.1, 0.75, 0.1),
        new THREE.MeshStandardMaterial({ color: 0xe0f2fe, emissive: 0x38bdf8, emissiveIntensity: 0.85 }),
      );
      lightbox.position.set(0, 1.45, 0);
      wsGroup.add(scannerTable, xrayArch, consoleDesk, lightbox);
      obstacles.push({ floor: ws.floor ?? 0, minX: ws.x - 1.1, maxX: ws.x + 1.1, minZ: ws.z - 0.7, maxZ: ws.z + 0.7 });
    } else if (ws.kind === 'lab_analyzer') {
      const bench = new THREE.Mesh(
        new THREE.BoxGeometry(3.2, 0.98, 1.25),
        new THREE.MeshStandardMaterial({ color: 0x6d28d9, roughness: 0.45 }),
      );
      bench.position.y = 0.49;
      const centrifuge = new THREE.Mesh(
        new THREE.CylinderGeometry(0.35, 0.38, 0.48, 16),
        new THREE.MeshStandardMaterial({ color: 0xf8fafc, metalness: 0.25 }),
      );
      centrifuge.position.set(-0.7, 1.22, 0);
      const microscope = new THREE.Mesh(
        new THREE.BoxGeometry(0.35, 0.62, 0.35),
        new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.5 }),
      );
      microscope.position.set(0.65, 1.28, 0);
      wsGroup.add(bench, centrifuge, microscope);
      obstacles.push({ floor: ws.floor ?? 0, minX: ws.x - 1.7, maxX: ws.x + 1.7, minZ: ws.z - 0.8, maxZ: ws.z + 0.8 });
    } else if (ws.kind === 'pharmacy_counter') {
      const counter = new THREE.Mesh(
        new THREE.BoxGeometry(3.4, 1.05, 1.2),
        new THREE.MeshStandardMaterial({ color: 0x059669, roughness: 0.45 }),
      );
      counter.position.y = 0.52;
      const shelf = new THREE.Mesh(
        new THREE.BoxGeometry(3.2, 2.2, 0.5),
        new THREE.MeshStandardMaterial({ color: 0xecfdf5, roughness: 0.6 }),
      );
      shelf.position.set(0, 1.1, 1.4);
      wsGroup.add(counter, shelf);
      obstacles.push({ floor: ws.floor ?? 0, minX: ws.x - 1.8, maxX: ws.x + 1.8, minZ: ws.z - 0.75, maxZ: ws.z + 0.75 });
    } else {
      // The generic workstation is the triage desk and the treatment table. In
      // near-black navy it read as a shipping container against the pale room,
      // so it is a clinical white counter now.
      const table = new THREE.Mesh(
        new THREE.BoxGeometry(2.1, 0.92, 1.1),
        new THREE.MeshStandardMaterial({ color: 0xdbe4ee, roughness: 0.55 }),
      );
      table.position.y = 0.46;
      wsGroup.add(table);
      obstacles.push({ floor: ws.floor ?? 0, minX: ws.x - 1.15, maxX: ws.x + 1.15, minZ: ws.z - 0.65, maxZ: ws.z + 0.65 });
    }
  }

  // Blender models replace the primitive workstation furniture in place.
  const WS_BLENDER: Record<string, { model: string; rotY: number; scale?: number }> = {
    'nursing_station': { model: 'nursing-station', rotY: Math.PI },
    'triage_desk': { model: 'triage-desk', rotY: Math.PI },
    'treatment_table': { model: 'exam-bed', rotY: Math.PI / 2 },
    'er_supply_cart': { model: 'emergency-cart', rotY: Math.PI },
    'xray_console': { model: 'xray-machine', rotY: 0 },
    'lab_analyzer': { model: 'lab-analyzer', rotY: Math.PI },
    'pharmacy_counter': { model: 'pharmacy-counter-shelves', rotY: Math.PI },
    'reception_desk': { model: 'reception-desk', rotY: Math.PI },
    'supply_shelf': { model: 'supply-shelf', rotY: Math.PI },
  };
  for (const ws of HOSPITAL_WORKSTATIONS) {
    const spec = WS_BLENDER[ws.kind];
    if (!spec) continue;
    const root = floorRoot(ws.floor ?? 0);
    const placeholders = root.children.filter(
      (c) => Math.abs(c.position.x - ws.x) < 0.01 && Math.abs(c.position.z - ws.z) < 0.01,
    );
    placeBlenderModel(root, spec.model, {
      x: ws.x, z: ws.z, rotY: spec.rotY, scale: spec.scale, replaces: placeholders,
    });
  }

  // Emergency Ambulance Parked at ER Entrance (-14.5, -9.5)
  const ambGroup = new THREE.Group();
  ambGroup.position.set(11.5, 0, 27.5);
  ambGroup.rotation.y = -Math.PI / 2;
  const ambBody = new THREE.Mesh(
    new THREE.BoxGeometry(2.5, 1.85, 4.6),
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.4 }),
  );
  ambBody.position.y = 1.15;
  ambBody.castShadow = true;
  const ambStripe = new THREE.Mesh(
    new THREE.BoxGeometry(2.54, 0.36, 4.62),
    new THREE.MeshStandardMaterial({ color: 0xef4444 }),
  );
  ambStripe.position.y = 1.12;
  const ambulanceBeaconRed = new THREE.Mesh(
    new THREE.SphereGeometry(0.18, 12, 12),
    new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0xef4444, emissiveIntensity: 1.1 }),
  );
  ambulanceBeaconRed.position.set(-0.55, 2.18, 1.4);
  const ambulanceBeaconBlue = new THREE.Mesh(
    new THREE.SphereGeometry(0.18, 12, 12),
    new THREE.MeshStandardMaterial({ color: 0x3b82f6, emissive: 0x3b82f6, emissiveIntensity: 1.1 }),
  );
  ambulanceBeaconBlue.position.set(0.55, 2.18, 1.4);
  ambGroup.add(ambBody, ambStripe, ambulanceBeaconRed, ambulanceBeaconBlue);
  scene.add(ambGroup);
  placeBlenderModel(ambGroup, 'ambulance', { x: 0, z: 0, rotY: Math.PI / 2, replaces: [ambBody, ambStripe] });
  obstacles.push({ floor: 0, minX: 8.6, maxX: 14.4, minZ: 24.6, maxZ: 30.4 });

  // Build Interactive Patients with Hospital Beds, IV Poles, Headboards, and Status Beacons
  const patientRigs: Record<string, PatientVisualRig> = {};
  const bedFrameMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.4, roughness: 0.5 });
  const skinMat = new THREE.MeshStandardMaterial({ color: 0xfdba74, roughness: 0.65 });
  const mattressMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.7 });
  const blanketMat = new THREE.MeshStandardMaterial({ color: 0xbae6fd, roughness: 0.75 });

  const PATIENT_MODELS = ['Casual_Female', 'Casual_Male', 'Casual2_Female'];

  // Every character whose animation mixer must run each frame, walkers included.
  const animatedAgents: CharacterHandle[] = [];

  for (const pt of HOSPITAL_PATIENTS) {
    const pGroup = new THREE.Group();
    pGroup.position.set(pt.x, 0, pt.z);
    floorRoot(pt.floor ?? 0).add(pGroup);

    if (pt.inBed) {
      // A real hospital bed, and the patient lying on it.
      placeProp(pGroup, 'Bed_Single', { x: 0, y: 0, z: 0, rotY: Math.PI });
      const ivPole = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.9, 8), bedFrameMat);
      ivPole.position.set(0.95, 0.95, -0.8);
      const ivBag = new THREE.Mesh(
        new THREE.CapsuleGeometry(0.09, 0.22, 6, 10),
        new THREE.MeshStandardMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.8 }),
      );
      ivBag.position.set(0.95, 1.72, -0.8);
      pGroup.add(ivPole, ivBag);
      // The bed model is ~2 m long along Z with the mattress top near 0.45 m,
      // so the patient lies along it with the head towards the headboard.
      const lying = spawnCharacter(PATIENT_MODELS[pt.id.length % PATIENT_MODELS.length]);
      lying.breathe = true;
      animatedAgents.push(lying);
      // Bed_Single is 3.94 x 1.98 x 1.36 m in the pack's units, so at the 0.5
      // author scale it is a real 1.97 m single bed with the mattress top near
      // 0.45 m. Lay the patient along it: feet towards +Z, back on the mattress.
      // Lay the whole body down on its back instead of using the pack's Death
      // clip: that clip ends face down, which is a body on a table, not a
      // patient. Tipping the standing model backwards about X puts it face up
      // with its arms at its sides, and the idle breathing overlay keeps the
      // chest moving. The Y half turn puts the head at the pillow end (+Z,
      // where Bed_Single puts it) and -0.85 centres the 1.7 m body on the
      // 1.97 m mattress.
      lying.pose('Idle', 0.25);
      lying.root.rotation.order = 'YXZ';
      lying.root.rotation.set(-Math.PI / 2, Math.PI, 0);
      lying.root.position.set(0, 0.60, -0.85);
      pGroup.add(lying.root);
      obstacles.push({ floor: pt.floor ?? 0, minX: pt.x - 0.9, maxX: pt.x + 0.9, minZ: pt.z - 1.35, maxZ: pt.z + 1.35 });
    } else {
      // Exam chair
      placeProp(pGroup, 'Chair_2', { x: 0, y: 0, z: 0, rotY: Math.PI });
      const seated = spawnCharacter(PATIENT_MODELS[pt.id.length % PATIENT_MODELS.length]);
      seated.breathe = true;
      animatedAgents.push(seated);
      // Chair_2 seat is ~0.45 m off the floor at this scale.
      seated.root.position.set(0, 0.06, 0);
      seated.root.rotation.y = Math.PI;
      seated.setState('sit');
      pGroup.add(seated.root);
      obstacles.push({ floor: pt.floor ?? 0, minX: pt.x - 0.65, maxX: pt.x + 0.65, minZ: pt.z - 0.65, maxZ: pt.z + 0.65 });
    }

    const markerMat = new THREE.MeshStandardMaterial({
      color: pt.initialVisualState === 'distress'? 0xef4444 : 0xf59e0b,
      emissive: pt.initialVisualState === 'distress'? 0xef4444 : 0xd97706,
      emissiveIntensity: 0.95,
    });
    const marker = new THREE.Mesh(new THREE.SphereGeometry(0.085, 12, 12), markerMat);
    // A small status beacon over the patient, not a beach ball in the room.
    marker.position.set(0, pt.inBed ? 1.95 : 2.05, 0);
    // Off by default: a floating ball over an occupied bed reads as a glitch.
    marker.visible = false;

    pGroup.add(marker);
    patientRigs[pt.id] = { def: pt, group: pGroup, marker };
  }

  // Build Hospital Staff NPCs. Anyone with a walking route is driven along it by
  // updateWalkers, so the staff are moving through the building instead of
  // standing where they were placed.
  const walkers: WalkingPedestrian[] = [];
  const walkerPos: Record<string, { x: number; z: number; floor: FloorId }> = {};
  const legMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.8 });
  const armMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.7 });

  const STAFF_MODELS: Record<string, string> = {
    'staff-charge-nurse': 'Doctor_Female_Young',
    'staff-receptionist': 'Suit_Male',
    'staff-er-physician': 'Doctor_Male_Young',
    'staff-radiologist': 'Worker_Male',
    'staff-lab-specialist': 'Worker_Female',
    'staff-pharmacist': 'Suit_Male',
  };

  for (const st of HOSPITAL_STAFF_NPCS) {
    const sGroup = new THREE.Group();
    sGroup.position.set(st.x, 0, st.z);
    const agent = spawnCharacter(STAFF_MODELS[st.id] || 'Worker_Male');
    sGroup.add(agent.root);
    animatedAgents.push(agent);
    const route = STAFF_ROUTES[st.id];
    if (route && route.length > 1) {
      const start = route[0];
      scene.add(sGroup);
      sGroup.position.set(start.x, start.floor * STOREY_HEIGHT, start.z);
      walkers.push({
        id: st.id,
        kind: 'staff',
        group: sGroup,
        legs: [],
        arms: [],
        agent,
        route,
        seg: 0,
        t: 0,
        speed: 1.15 + (st.id.length % 3) * 0.12,
        swing: 0,
        pos: { x: start.x, z: start.z, floor: start.floor },
      });
      walkerPos[st.id] = { x: start.x, z: start.z, floor: start.floor };
    } else {
      floorRoot(st.floor ?? 0).add(sGroup);
      agent.setState('idle');
    }
  }

  // Build Pickable & Carryable 3D Medical Equipment Items
  const equipmentRigs: Record<string, EquipmentVisualRig> = {};
  for (const eq of HOSPITAL_EQUIPMENT_ITEMS) {
    const eqGroup = new THREE.Group();
    const baseBox = new THREE.Mesh(
      new THREE.BoxGeometry(0.46, 0.32, 0.36),
      new THREE.MeshStandardMaterial({
        // Packaging, not toys: the box is a muted tint and the ring carries the colour.
        color: new THREE.Color(eq.color).lerp(new THREE.Color(0xc2ccd6), 0.62),
        roughness: 0.55,
        metalness: 0.05,
      }),
    );
    baseBox.position.y = 0.22;
    baseBox.castShadow = true;

    const handleCross = new THREE.Mesh(
      new THREE.BoxGeometry(0.22, 0.08, 0.38),
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        emissive: new THREE.Color(eq.color).lerp(new THREE.Color(0xc2ccd6), 0.5),
        emissiveIntensity: 0.25,
      }),
    );
    handleCross.position.y = 0.41;

    const beaconRing = new THREE.Mesh(
      new THREE.RingGeometry(0.28, 0.36, 20),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(eq.color).lerp(new THREE.Color(0xc2ccd6), 0.45), side: THREE.DoubleSide }),
    );
    beaconRing.rotation.x = -Math.PI / 2;
    beaconRing.position.y = 0.05;

    eqGroup.add(baseBox, handleCross, beaconRing);

    const homePos = new THREE.Vector3(eq.spawnX, 0.85, eq.spawnZ);
    eqGroup.position.copy(homePos);
    if (eq.id === 'eq-collected-specimen') {
      eqGroup.visible = false;
    }
    floorRoot(eq.floor ?? 0).add(eqGroup);

    equipmentRigs[eq.id] = {
      id: eq.id,
      mesh: eqGroup,
      homePos,
      worldPos: homePos.clone(),
      holder: 'world',
      floor: eq.floor ?? 0,
    };
  }

  // Build Nurse Player Avatar with Carry Anchor & Stethoscope
  const playerGroup = new THREE.Group();
  playerGroup.position.set(0, 0, 26.5);

  const shadowDisc = new THREE.Mesh(
    new THREE.CircleGeometry(0.62, 24),
    new THREE.MeshBasicMaterial({ color: 0x0f172a, transparent: true, opacity: 0.28 }),
  );
  shadowDisc.rotation.x = -Math.PI / 2;
  shadowDisc.position.y = 0.03;

  const scrubMat = new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.55 });
  const coatTrimMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.5 });
  const trouserMat = new THREE.MeshStandardMaterial({ color: 0x1e3a8a, roughness: 0.65 });
  const hairMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.75 });
  const shoeMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5 });

  const playerTorso = new THREE.Mesh(new THREE.CapsuleGeometry(0.32, 0.56, 8, 16), scrubMat);
  playerTorso.position.y = 1.35;
  playerTorso.castShadow = true;

  const nurseBadge = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.1, 0.04), coatTrimMat);
  nurseBadge.position.set(0.15, 1.5, 0.31);

  const playerHead = new THREE.Mesh(new THREE.SphereGeometry(0.26, 24, 24), skinMat);
  playerHead.position.y = 2.02;
  playerHead.castShadow = true;

  // A clean hemisphere of hair sitting on the scalp. The old cap wrapped past the
  // equator on 16 segments, so its rim cut a jagged edge across the face.
  const hairCap = new THREE.Mesh(
    new THREE.SphereGeometry(0.268, 32, 20, 0, Math.PI * 2, 0, Math.PI * 0.5),
    hairMat,
  );
  hairCap.position.y = 2.02;

  const leftArm = new THREE.Mesh(new THREE.CapsuleGeometry(0.095, 0.44, 6, 10), scrubMat);
  leftArm.position.set(-0.44, 1.34, 0);
  const rightArm = new THREE.Mesh(new THREE.CapsuleGeometry(0.095, 0.44, 6, 10), scrubMat);
  rightArm.position.set(0.44, 1.34, 0);

  const leftLeg = new THREE.Mesh(new THREE.CapsuleGeometry(0.115, 0.48, 6, 10), trouserMat);
  leftLeg.position.set(-0.17, 0.56, 0);
  const rightLeg = new THREE.Mesh(new THREE.CapsuleGeometry(0.115, 0.48, 6, 10), trouserMat);
  rightLeg.position.set(0.17, 0.56, 0);

  const leftShoe = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.14, 0.38), shoeMat);
  leftShoe.position.set(-0.17, 0.16, 0.06);
  const rightShoe = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.14, 0.38), shoeMat);
  rightShoe.position.set(0.17, 0.16, 0.06);

  // Anchor point in front of nurse hands for visibly carrying medical equipment
  const playerCarryAnchor = new THREE.Group();
  playerCarryAnchor.position.set(0, 1.26, 0.52);

  const playerAgent = spawnCharacter('Doctor_Female_Young');
  playerGroup.add(playerAgent.root);

  // The capsule body stays in the graph as the carry anchor's frame of
  // reference but is no longer drawn: the animated character is the player.
  [playerTorso, nurseBadge, playerHead, hairCap, leftArm, rightArm, leftLeg, rightLeg, leftShoe, rightShoe].forEach(
    (part) => {
      part.visible = false;
    },
  );

  playerGroup.add(
    shadowDisc,
    playerTorso,
    nurseBadge,
    playerHead,
    hairCap,
    leftArm,
    rightArm,
    leftLeg,
    rightLeg,
    leftShoe,
    rightShoe,
    playerCarryAnchor,
  );
  scene.add(playerGroup);

  // Active Mission 3D Waypoint Beacon & Overhead Direction Arrow
  const waypointGroup = new THREE.Group();
  const waypointRing = new THREE.Mesh(
    new THREE.RingGeometry(0.75, 1.15, 28),
    new THREE.MeshBasicMaterial({
      color: 0x10b981,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.85,
    }),
  );
  waypointRing.rotation.x = -Math.PI / 2;
  waypointRing.position.y = 0.08;

  const waypointPillar = new THREE.Mesh(
    new THREE.CylinderGeometry(0.18, 0.55, 3.8, 18, 1, true),
    new THREE.MeshBasicMaterial({
      color: 0x34d399,
      transparent: true,
      opacity: 0.24,
      side: THREE.DoubleSide,
    }),
  );
  waypointPillar.position.y = 1.9;
  waypointGroup.add(waypointRing, waypointPillar);
  scene.add(waypointGroup);

  // The old floating cone above the player's head is gone: from the indoor camera
  // it sat right in the lens and read as a green wedge hanging in the air. The
  // waypoint ring on the floor and the radar still point at the objective.
  const compassArrow = new THREE.Group();
  scene.add(compassArrow);

  // Courtyard Trees & Benches + Walking Hospital Visitors
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.9 });
  const leafMat = new THREE.MeshStandardMaterial({ color: 0x16a34a, roughness: 0.8 });
  const treeCoords: Array<[number, number]> = [
    [-28, -20],
    [28, -20],
    [-28, 6],
    [28, 6],
    [-30, 28],
    [30, 28],
    [-14, 34],
    [14, 34],
  ];
  for (const [tx, tz] of treeCoords) {
    const tGroup = new THREE.Group();
    tGroup.position.set(tx, 0, tz);
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.3, 1.5, 8), trunkMat);
    trunk.position.y = 0.75;
    const crown = new THREE.Mesh(new THREE.SphereGeometry(1.15, 12, 12), leafMat);
    crown.position.y = 2.1;
    tGroup.add(trunk, crown);
    scene.add(tGroup);
    obstacles.push({ floor: 0, minX: tx - 0.55, maxX: tx + 0.55, minZ: tz - 0.55, maxZ: tz + 0.55 });
  }

  // Ambulatory patients walking the lobby, the ER waiting area, and the wards.
  AMBULATORY_PATIENTS.forEach((ap, idx) => {
    const g = new THREE.Group();
    const agent = spawnCharacter(PATIENT_MODELS[idx % PATIENT_MODELS.length]);
    g.add(agent.root);
    scene.add(g);
    const startPoint = ap.route[0];
    g.position.set(startPoint.x, startPoint.floor * STOREY_HEIGHT, startPoint.z);
    walkers.push({
      id: ap.id,
      kind: 'patient',
      group: g,
      legs: [],
      arms: [],
      agent,
      route: ap.route,
      seg: 0,
      t: 0,
      speed: ap.speed,
      swing: 0,
      pos: { x: startPoint.x, z: startPoint.z, floor: startPoint.floor },
    });
    walkerPos[ap.id] = { x: startPoint.x, z: startPoint.z, floor: startPoint.floor };
  });

  // Walks every agent along its route. A segment that changes floor is walked
  // up or down the stairwell, so the y position follows the storey height.
  const updateWalkers = (dt: number) => {
    // Every character's mixer runs, so a standing NPC keeps breathing instead of
    // freezing on the first frame of its idle clip.
    for (const ag of animatedAgents) ag.update(dt);
    for (const w of walkers) {
      let remaining = w.speed * dt;
      let guard = 0;
      while (remaining > 0 && guard < 12) {
        guard += 1;
        const a = w.route[w.seg];
        const b = w.route[(w.seg + 1) % w.route.length];
        const segLen = Math.hypot(b.x - a.x, b.z - a.z) || 0.0001;
        const left = segLen * (1 - w.t);
        if (remaining < left) {
          w.t += remaining / segLen;
          remaining = 0;
        } else {
          remaining -= left;
          w.seg = (w.seg + 1) % w.route.length;
          w.t = 0;
        }
      }
      const a = w.route[w.seg];
      const b = w.route[(w.seg + 1) % w.route.length];
      const x = a.x + (b.x - a.x) * w.t;
      const z = a.z + (b.z - a.z) * w.t;
      const y = (a.floor + (b.floor - a.floor) * w.t) * STOREY_HEIGHT;
      w.group.position.set(x, y, z);
      const dirX = b.x - a.x;
      const dirZ = b.z - a.z;
      if (Math.abs(dirX) > 0.001 || Math.abs(dirZ) > 0.001) {
        w.group.rotation.y = Math.atan2(dirX, dirZ);
      }
      const floor: FloorId = y > STOREY_HEIGHT / 2 ? 1 : 0;
      w.pos = { x, z, floor };
      walkerPos[w.id] = w.pos;
      if (w.agent) {
        w.agent.setState('walk');
        w.agent.update(dt);
      } else {
        w.swing += dt * 7.5;
        w.legs.forEach((leg, i) => {
          leg.rotation.x = Math.sin(w.swing + (i ? Math.PI : 0)) * 0.52;
        });
        w.arms.forEach((arm, i) => {
          arm.rotation.x = -Math.sin(w.swing + (i ? Math.PI : 0)) * 0.42;
        });
        w.group.position.y += Math.abs(Math.sin(w.swing)) * 0.03;
      }
    }
  };

  // Furniture, fittings and interior light. Props are placed on the floor root
  // of the room they belong to, so they swap with the floor.
  const g0 = floorRoot(0);
  const g1 = floorRoot(1);

  // Lobby: reception counter, waiting chairs, plants, lights.
  placeProp(g0, 'Kitchen_1Drawers', { x: -5.6, y: 0, z: 15, rotY: 0, scale: [1.5, 1.15, 1.1] });
  for (let i = 0; i < 4; i += 1) {
    placeProp(g0, 'Chair_1', { x: -1.6 + i * 1.1, y: 0, z: 17.6, rotY: Math.PI });
    placeProp(g0, 'Chair_1', { x: -1.6 + i * 1.1, y: 0, z: 18.7, rotY: Math.PI });
  }
  placeProp(g0, 'Couch_Medium1', { x: 5.6, y: 0, z: 17.2, rotY: Math.PI * 0.5, tint: 0x93a7bd });
  placeProp(g0, 'Houseplant_2', { x: -7.2, y: 0, z: 7.6 });
  placeProp(g0, 'Houseplant_5', { x: 7.2, y: 0, z: 7.6 });
  placeProp(g0, 'Carpet_Round', { x: 0, y: 0.02, z: 12.5, scale: 1.6 });

  // Pharmacy: drug fridge, cabinets, sink.
  placeProp(g0, 'Kitchen_Fridge', { x: 19.4, y: 0, z: 17.4, rotY: -Math.PI / 2 });
  placeProp(g0, 'Kitchen_Cabinet1', { x: 20.6, y: 0, z: 13.4, rotY: -Math.PI / 2 });
  placeProp(g0, 'Kitchen_Cabinet1', { x: 20.6, y: 0, z: 11.4, rotY: -Math.PI / 2 });
  placeProp(g0, 'Kitchen_Sink', { x: 20.4, y: 0, z: 9.6, rotY: -Math.PI / 2 });

  // ER: monitor shelf, bedside tables, waiting seats, a bin.
  placeProp(g0, 'Shelf_Large', { x: -21, y: 0, z: 8.4, rotY: Math.PI / 2, tint: 0xb9c2cd });
  placeProp(g0, 'Chair_1', { x: -19.5, y: 0, z: 18.6, rotY: 0 });
  placeProp(g0, 'Trashcan_Cylindric', { x: -8.8, y: 0, z: 7.4 });
  placeProp(g0, 'NightStand_1', { x: -16.9, y: 0, z: 16.5, rotY: Math.PI / 2 });
  placeProp(g0, 'NightStand_1', { x: -12.1, y: 0, z: 8.5, rotY: -Math.PI / 2 });
  placeProp(g0, 'Chair_1', { x: -10.2, y: 0, z: 10.6, rotY: -Math.PI / 2 });
  placeProp(g0, 'Chair_1', { x: -10.2, y: 0, z: 9.2, rotY: -Math.PI / 2 });
  placeProp(g0, 'Couch_Medium1', { x: -19.2, y: 0, z: 7.4, rotY: 0, tint: 0x93a7bd });
  placeProp(g0, 'Houseplant_5', { x: -21, y: 0, z: 19.2 });
  placeProp(g0, 'Carpet_Round', { x: -18.4, y: 0.02, z: 8.2, scale: 1.1 });

  // Lab and radiology.
  placeProp(g0, 'Shelf_Large', { x: -21, y: 0, z: -14.4, rotY: Math.PI / 2, tint: 0xb9c2cd });
  placeProp(g0, 'Kitchen_Cabinet1', { x: -4.6, y: 0, z: -14.6 });
  placeProp(g0, 'Table_RoundSmall', { x: 10.5, y: 0, z: -12.4 });
  placeProp(g0, 'Stool', { x: 12.6, y: 0, z: -12.4 });

  // Upper floor: bedside tables, plants, a waiting couch.
  for (const [bx, bz] of [[-15, -5], [15, -5], [-15, 7], [9.5, -26.5]] as Array<[number, number]>) {
    placeProp(g1, 'NightStand_1', { x: bx + 1.5, y: 0, z: bz - 0.9 });
  }
  // The ward rooms are large, so one occupied bed left each of them reading as
  // an empty hall. Fill them out with the other beds of the bay.
  const wardBeds: Array<[number, number, number]> = [
    // West wards mirror the east ones: two rows either side of a walkway.
    [-5.8, -8.0, 0], [-9.6, -8.0, Math.PI], [-13.4, -8.0, 0],
    [-5.8, -2.0, Math.PI], [-9.6, -2.0, 0],
    [-5.8, 3.9, 0], [-9.6, 3.9, Math.PI], [-13.4, 3.9, 0],
    [-5.8, 9.6, Math.PI], [-9.6, 9.6, 0],
    // East wards: two rows of beds facing each other across a central walkway.
    [6.6, -8.0, 0], [10.4, -8.0, Math.PI], [14.2, -8.0, 0],
    [6.6, -2.0, Math.PI], [10.4, -2.0, 0],
    [6.6, 3.9, 0], [10.4, 3.9, Math.PI], [14.2, 3.9, 0],
    [6.6, 9.6, Math.PI], [10.4, 9.6, 0],
  ];
  for (const [bx, bz, br] of wardBeds) {
    placeProp(g1, 'Bed_Single', { x: bx, y: 0, z: bz, rotY: br });
    placeProp(g1, 'NightStand_1', { x: bx + 1.4, y: 0, z: bz + (br ? -0.9 : 0.9), rotY: Math.PI / 2 });
  }

  // Ward rooms: a chair at each bedside, and a corner to sit in room 104.
  placeProp(g1, 'Chair_1', { x: -5.0, y: 0, z: -5.0, rotY: -Math.PI * 0.5 });
  placeProp(g1, 'Chair_1', { x: -5.0, y: 0, z: 8.4, rotY: -Math.PI * 0.5 });
  placeProp(g1, 'Chair_1', { x: 5.0, y: 0, z: -5.0, rotY: Math.PI * 0.5 });

  placeProp(g1, 'Houseplant_2', { x: 14.6, y: 0, z: 0.4 });
  placeProp(g1, 'Trashcan_Cylindric', { x: 4.6, y: 0, z: -9.2 });
  placeProp(g1, 'Couch_Medium1', { x: 0, y: 0, z: 17.4, rotY: Math.PI, tint: 0x93a7bd });
  placeProp(g1, 'Houseplant_2', { x: -2.8, y: 0, z: -8.6 });
  placeProp(g1, 'Houseplant_5', { x: 2.8, y: 0, z: -8.6 });
  placeProp(g1, 'Carpet_Round', { x: 0, y: 0.02, z: 10, scale: 1.3 });

  // Ceiling lights, both floors.
  const lightSpots: Array<[number, number, FloorId]> = [
    [0, 16, 0], [0, 10, 0], [-13, 13, 0], [13, 13, 0], [-13, -6, 0], [13, -6, 0], [0, -6, 0],
    [0, 15, 1], [0, 6, 1], [-12, -4, 1], [12, -4, 1], [-12, 8, 1], [12, 8, 1],
  ];
  for (const [lx, lz, lf] of lightSpots) {
    placeProp(floorRoot(lf), 'Light_Ceiling1', { x: lx, y: STOREY_HEIGHT - 0.55, z: lz, castShadow: false, drop: false });
    const lamp = new THREE.PointLight(0xfff4e0, 22, 18, 2);
    lamp.position.set(lx, STOREY_HEIGHT - 0.9, lz);
    floorRoot(lf).add(lamp);
    registerCeilingLamp(lamp, lx, lz, lf);
  }

  const checkBlocked = (x: number, z: number, floor: FloorId = 0): boolean => {
    if (x < -45 || x > 45 || z < -45 || z > 45) return true;
    for (const b of obstacles) {
      if (b.floor !== floor) continue;
      if (x > b.minX && x < b.maxX && z > b.minZ && z < b.maxZ) {
        return true;
      }
    }
    return false;
  };

  const cameraOccluders: THREE.Object3D[] = [floorRoots[0]];
  const setFloor = (floor: FloorId) => {
    building.setFloorActive(floor);
    cameraOccluders.length = 0;
    cameraOccluders.push(floorRoots[floor]);
  };

  const syncEquipmentAttachments = (
    carriedItemId: EquipmentId | null,
    placedItems: Record<string, EquipmentId[]>,
    droppedPositions: Record<string, { x: number; z: number }>,
  ) => {
    for (const eq of HOSPITAL_EQUIPMENT_ITEMS) {
      const rig = equipmentRigs[eq.id];
      if (!rig) continue;

      if (carriedItemId === eq.id) {
        if (rig.mesh.parent !== playerCarryAnchor) {
          playerCarryAnchor.add(rig.mesh);
        }
        rig.mesh.visible = true;
        rig.mesh.position.set(0, 0, 0);
        rig.mesh.rotation.set(0, 0, 0);
        rig.holder = 'player';
        rig.worldPos.copy(playerGroup.position);
        continue;
      }

      const targetRoot = floorRoot(rig.floor);
      if (rig.mesh.parent !== targetRoot) {
        targetRoot.add(rig.mesh);
      }

      // Check if placed at a workstation
      let placedWsId: string | null = null;
      for (const [wsId, list] of Object.entries(placedItems)) {
        if (Array.isArray(list) && list.includes(eq.id)) {
          placedWsId = wsId;
          break;
        }
      }

      if (placedWsId) {
        const ws = HOSPITAL_WORKSTATIONS.find((w) => w.id === placedWsId);
        if (ws) {
          rig.mesh.visible = true;
          rig.mesh.position.set(ws.x + 0.45, 1.08, ws.z);
          rig.worldPos.set(ws.x + 0.45, 1.08, ws.z);
          rig.holder = 'placed';
          continue;
        }
      }

      // Check if dropped on the floor by the player
      const dropped = droppedPositions[eq.id];
      if (dropped) {
        rig.mesh.visible = true;
        rig.mesh.position.set(dropped.x, 0.15, dropped.z);
        rig.worldPos.set(dropped.x, 0.15, dropped.z);
        rig.holder = 'world';
        continue;
      }

      // Default spawn position
      if (eq.id === 'eq-collected-specimen') {
        rig.mesh.visible = false;
      } else {
        rig.mesh.visible = true;
      }
      rig.mesh.position.copy(rig.homePos);
      rig.worldPos.copy(rig.homePos);
      rig.holder = 'world';
    }
  };

  const syncPatientVisuals = (patientStates: Record<string, PatientSimState>) => {
    for (const [ptId, rig] of Object.entries(patientRigs)) {
      const st = patientStates[ptId];
      if (!st) continue;
      if (st.visualState === 'stabilized'|| st.chartRecorded || st.medicationAdministered) {
        rig.marker.material.color.setHex(0x10b981);
        rig.marker.material.emissive.setHex(0x059669);
      } else if (st.visualState === 'distress') {
        rig.marker.material.color.setHex(0xef4444);
        rig.marker.material.emissive.setHex(0xdc2626);
      } else {
        rig.marker.material.color.setHex(0xf59e0b);
        rig.marker.material.emissive.setHex(0xd97706);
      }
    }
  };

  const dispose = () => {
    texturesToDispose.forEach((t) => t.dispose());
    scene.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.geometry) {
        mesh.geometry.dispose();
      }
      if (mesh.material) {
        if (Array.isArray(mesh.material)) {
          mesh.material.forEach((m) => m.dispose());
        } else {
          mesh.material.dispose();
        }
      }
    });
  };

  // Floor finish, skirting, doors, windows, signage, ceiling panels and the
  // bedside kit, so each room reads as a built place rather than a box.
  dressHospitalRooms(floorRoots);

  // Remaining Blender set: combined in-use scenes and props placed in their
  // rooms, clear of the walking routes. Static characters stand at posts;
  // animated NPCs keep walking as before.
  const B = (
    model: string, floor: FloorId, x: number, z: number, rotY = 0, scale?: number,
  ) => placeBlenderModel(floorRoot(floor), model, { x, z, rotY, scale });
  B('patient-bed-patient', 1, -6, -2, Math.PI / 2);
  B('doctor-with-patient-bed', 1, 6, -2, Math.PI / 2);
  B('exam-bed-patient', 0, -19.5, 14.5, Math.PI / 2);
  B('wheelchair-patient', 0, -4.5, 18.5, Math.PI);
  B('nurse-pushing-wheelchair-patient', 0, 3.5, 18.5, Math.PI);
  B('wheelchair', 0, -7.5, 18.5, Math.PI);
  B('patient-bed', 1, -6, 3, Math.PI / 2);
  B('iv-stand', 1, -4.6, -3.2);
  B('vital-monitor', 1, 7.6, -3.2, Math.PI);
  B('vitals-kit-bag', 0, -10.4, 11.4);
  B('nurse', 1, -2.4, 15.4, Math.PI);
  B('doctor', 0, -11, 16.8, Math.PI);
  B('patient', 0, 6.5, 15, Math.PI);
  // Entrance facade model outside, scaled as a wayfinding landmark.
  placeBlenderModel(scene, 'hospital-building', { x: -17, z: 31, rotY: Math.PI, scale: 0.55 });

  return {
    scene,
    camera,
    playerGroup,
    playerCarryAnchor,
    playerTorso,
    playerLimbs: [leftArm, rightArm, leftLeg, rightLeg],
    playerShoes: [leftShoe, rightShoe],
    waypointGroup,
    waypointRing,
    compassArrow,
    patientRigs,
    equipmentRigs,
    playerAgent,
    walkers,
    walkerPos,
    updateWalkers,
    ambulanceBeaconRed,
    ambulanceBeaconBlue,
    obstacles,
    checkBlocked,
    setFloor,
    cameraOccluders,
    syncEquipmentAttachments,
    syncPatientVisuals,
    dispose,
  };
}
