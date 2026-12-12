import * as THREE from 'three';
import {
  BUILDING,
  FloorId,
  RECEPTION_DESK,
  ROOMS,
  STAIRS,
  STOREY_HEIGHT,
  WALL_THICKNESS,
  WALLS,
  WallDef,
} from './openWorldInteriorLayout';

export interface FloorObstacle {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  floor: FloorId;
}

export interface HospitalBuildingRuntime {
  floorRoots: Record<FloorId, THREE.Group>;
  setFloorActive: (floor: FloorId) => void;
  dispose: () => void;
}

function makeSignTexture(titleAr: string, titleEn: string, accentHex: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 144;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#0b1a2b';
    ctx.fillRect(0, 0, 512, 144);
    ctx.strokeStyle = accentHex;
    ctx.lineWidth = 7;
    ctx.strokeRect(5, 5, 502, 134);
    ctx.fillStyle = accentHex;
    ctx.fillRect(5, 5, 14, 134);
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 42px sans-serif';
    ctx.fillText(titleAr.slice(0, 30), 486, 54);
    ctx.fillStyle = accentHex;
    ctx.font = '600 26px sans-serif';
    ctx.fillText(titleEn.slice(0, 34), 486, 104);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

function hexOf(color: number): string {
  return '#' + color.toString(16).padStart(6, '0');
}

export function buildHospitalBuilding(
  scene: THREE.Scene,
  obstacles: FloorObstacle[],
): HospitalBuildingRuntime {
  const texturesToDispose: THREE.Texture[] = [];
  const floorRoots: Record<FloorId, THREE.Group> = {
    0: new THREE.Group(),
    1: new THREE.Group(),
  };
  floorRoots[0].position.y = 0;
  floorRoots[1].position.y = STOREY_HEIGHT;
  scene.add(floorRoots[0], floorRoots[1]);

  const wallMat = new THREE.MeshStandardMaterial({ color: 0xd7dfe8, roughness: 0.72 });
  const wallAccentMat = new THREE.MeshStandardMaterial({ color: 0xb0bdcc, roughness: 0.78 });
  const slabMat = new THREE.MeshStandardMaterial({ color: 0xc3ccd8, roughness: 0.92 });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x93c5fd,
    transparent: true,
    opacity: 0.35,
    roughness: 0.2,
    metalness: 0.3,
  });
  const railMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.5, roughness: 0.4 });

  const makeSignBoard = (
    group: THREE.Group,
    tex: THREE.Texture,
    w: number,
    h: number,
    x: number,
    y: number,
    z: number,
    rotY = 0,
  ) => {
    const board = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshStandardMaterial({ map: tex, roughness: 0.45, side: THREE.FrontSide }),
    );
    board.position.set(x, y, z);
    board.rotation.y = rotY;
    board.userData.decor = true;
    group.add(board);
    return board;
  };

  const addBox = (
    group: THREE.Group,
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    mat: THREE.Material,
    collide?: { floor: FloorId; pad?: number },
  ) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    if (collide) {
      const pad = collide.pad ?? 0.3;
      obstacles.push({
        minX: x - w / 2 - pad,
        maxX: x + w / 2 + pad,
        minZ: z - d / 2 - pad,
        maxZ: z + d / 2 + pad,
        floor: collide.floor,
      });
    }
    return mesh;
  };

  const buildWall = (wall: WallDef, group: THREE.Group) => {
    const thickness = wall.thickness ?? WALL_THICKNESS;
    const height = wall.height ?? BUILDING.wallHeight;
    const mat = wall.color ? new THREE.MeshStandardMaterial({ color: wall.color, roughness: 0.65 }) : wallMat;
    const gaps = (wall.gaps || []).slice().sort((a, b) => a.from - b.from);
    const segments: Array<{ from: number; to: number }> = [];
    let cursor = wall.from;
    for (const gap of gaps) {
      if (gap.from > cursor) segments.push({ from: cursor, to: gap.from });
      cursor = Math.max(cursor, gap.to);
    }
    if (cursor < wall.to) segments.push({ from: cursor, to: wall.to });

    for (const seg of segments) {
      const length = seg.to - seg.from;
      if (length <= 0.02) continue;
      const mid = (seg.from + seg.to) / 2;
      if (wall.axis === 'x') {
        addBox(group, length, height, thickness, mid, height / 2, wall.at, mat, { floor: wall.floor, pad: 0.22 });
      } else {
        addBox(group, thickness, height, length, wall.at, height / 2, mid, mat, { floor: wall.floor, pad: 0.22 });
      }
    }

    // Door lintels above every gap so the opening reads as a doorway.
    for (const gap of gaps) {
      const width = gap.to - gap.from;
      if (width <= 0.2) continue;
      const mid = (gap.from + gap.to) / 2;
      const lintelHeight = height - BUILDING.doorHeight;
      if (lintelHeight <= 0.1) continue;
      if (wall.axis === 'x') {
        addBox(group, width, lintelHeight, thickness, mid, BUILDING.doorHeight + lintelHeight / 2, wall.at, wallAccentMat);
      } else {
        addBox(group, thickness, lintelHeight, width, wall.at, BUILDING.doorHeight + lintelHeight / 2, mid, wallAccentMat);
      }
    }
  };

  // ---------- Room floor tiles
  for (const room of ROOMS) {
    const group = floorRoots[room.floor];
    const w = room.rect.maxX - room.rect.minX;
    const d = room.rect.maxZ - room.rect.minZ;
    const tile = new THREE.Mesh(
      new THREE.BoxGeometry(w - 0.1, 0.06, d - 0.1),
      new THREE.MeshStandardMaterial({ color: room.floorColor, roughness: 0.72 }),
    );
    tile.position.set((room.rect.minX + room.rect.maxX) / 2, 0.07, (room.rect.minZ + room.rect.maxZ) / 2);
    tile.receiveShadow = true;
    group.add(tile);
  }

  // ---------- Structural slabs
  const addSlab = (group: THREE.Group, minX: number, maxX: number, minZ: number, maxZ: number) => {
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(maxX - minX, 0.16, maxZ - minZ),
      slabMat,
    );
    mesh.position.set((minX + maxX) / 2, -0.05, (minZ + maxZ) / 2);
    mesh.receiveShadow = true;
    group.add(mesh);
  };
  addSlab(floorRoots[0], BUILDING.minX, BUILDING.maxX, BUILDING.minZ, BUILDING.maxZ);
  // Ceiling over the ground floor. It lives on floor 0's root, so it travels with
  // that floor: without it the ground floor opens straight onto the sky and the
  // people walking upstairs show through the roof.
  const groundCeiling = new THREE.Mesh(
    new THREE.BoxGeometry(BUILDING.maxX - BUILDING.minX, 0.16, BUILDING.maxZ - BUILDING.minZ),
    slabMat,
  );
  groundCeiling.position.set(0, STOREY_HEIGHT - 0.12, (BUILDING.minZ + BUILDING.maxZ) / 2);
  groundCeiling.receiveShadow = true;
  floorRoots[0].add(groundCeiling);
  // Ceiling over the first floor, so the wards are not open to the sky.
  const upperCeiling = new THREE.Mesh(
    new THREE.BoxGeometry(BUILDING.maxX - BUILDING.minX, 0.16, BUILDING.maxZ - BUILDING.minZ),
    slabMat,
  );
  upperCeiling.position.set(0, STOREY_HEIGHT - 0.12, (BUILDING.minZ + BUILDING.maxZ) / 2);
  upperCeiling.receiveShadow = true;
  floorRoots[1].add(upperCeiling);
  // Upper slab with a stairwell opening.
  addSlab(floorRoots[1], BUILDING.minX, STAIRS.well.minX, BUILDING.minZ, BUILDING.upperMaxZ);
  addSlab(floorRoots[1], STAIRS.well.maxX, BUILDING.maxX, BUILDING.minZ, BUILDING.upperMaxZ);
  addSlab(floorRoots[1], STAIRS.well.minX, STAIRS.well.maxX, STAIRS.well.maxZ, BUILDING.upperMaxZ);

  // ---------- Walls
  for (const wall of WALLS) buildWall(wall, floorRoots[wall.floor]);

  // ---------- Entrance: canopy, pillars, main sign, glass doors
  const entrance = new THREE.Group();
  entrance.position.set(0, 0, 0);
  scene.add(entrance);
  addBox(entrance, 9.2, 0.34, 4.6, 0, 3.95, BUILDING.maxZ + 2.1, wallAccentMat);
  addBox(entrance, 0.34, 3.95, 0.34, -4.1, 1.97, BUILDING.maxZ + 4.1, railMat, { floor: 0, pad: 0.2 });
  addBox(entrance, 0.34, 3.95, 0.34, 4.1, 1.97, BUILDING.maxZ + 4.1, railMat, { floor: 0, pad: 0.2 });
  const doorPaneL = new THREE.Mesh(new THREE.BoxGeometry(1.3, BUILDING.doorHeight - 0.15, 0.1), glassMat);
  const doorPaneR = new THREE.Mesh(new THREE.BoxGeometry(1.3, BUILDING.doorHeight - 0.15, 0.1), glassMat);
  doorPaneL.position.set(-3.1, (BUILDING.doorHeight - 0.15) / 2, BUILDING.maxZ + 0.1);
  doorPaneR.position.set(3.1, (BUILDING.doorHeight - 0.15) / 2, BUILDING.maxZ + 0.1);
  entrance.add(doorPaneL, doorPaneR);

  const mainSignTex = makeSignTexture('مستشفى دوايا التخصصي', 'DAWAYA General Hospital', '#38bdf8');
  texturesToDispose.push(mainSignTex);
  makeSignBoard(entrance, mainSignTex, 11, 2.1, 0, 5.5, BUILDING.maxZ + 0.25);

  const erSignTex = makeSignTexture('الطوارئ', 'EMERGENCY', '#dc2626');
  texturesToDispose.push(erSignTex);
  makeSignBoard(entrance, erSignTex, 4.4, 1.2, -9.5, 3.2, BUILDING.maxZ + 0.25);

  // ---------- Room signboards beside each doorway (upper floor wards + ground rooms)
  const signSpecs: Array<{ floor: FloorId; x: number; y: number; z: number; rotY: number; ar: string; en: string; accent: string }> = [
    { floor: 0, x: -7.6, y: 2.95, z: 12.5, rotY: -Math.PI / 2, ar: 'قسم الطوارئ والفرز', en: 'Emergency & Triage', accent: '#dc2626' },
    { floor: 0, x: 7.6, y: 2.95, z: 12.5, rotY: Math.PI / 2, ar: 'صيدلية المستشفى', en: 'Hospital Pharmacy', accent: '#059669' },
    { floor: 0, x: -3.0, y: 2.95, z: -6, rotY: -Math.PI / 2, ar: 'المعمل المركزي', en: 'Central Laboratory', accent: '#7c3aed' },
    { floor: 0, x: 3.0, y: 2.95, z: -6, rotY: Math.PI / 2, ar: 'قسم الأشعة', en: 'Radiology', accent: '#2563eb' },
    { floor: 1, x: -3.0, y: 2.95, z: -5, rotY: -Math.PI / 2, ar: 'غرفة 101', en: 'Room 101', accent: '#0284c7' },
    { floor: 1, x: -3.0, y: 2.95, z: 7, rotY: -Math.PI / 2, ar: 'غرفة 102', en: 'Room 102', accent: '#0284c7' },
    { floor: 1, x: 3.0, y: 2.95, z: -5, rotY: Math.PI / 2, ar: 'غرفة 103', en: 'Room 103', accent: '#0284c7' },
    { floor: 1, x: 3.0, y: 2.95, z: 7, rotY: Math.PI / 2, ar: 'غرفة 104', en: 'Room 104', accent: '#0284c7' },
  ];
  for (const spec of signSpecs) {
    const tex = makeSignTexture(spec.ar, spec.en, spec.accent);
    texturesToDispose.push(tex);
    makeSignBoard(floorRoots[spec.floor], tex, 2.4, 0.7, spec.x, spec.y, spec.z, spec.rotY);
  }

  // ---------- Reception desk (ground floor lobby)
  const receptionMat = new THREE.MeshStandardMaterial({ color: 0x0ea5e9, roughness: 0.45 });
  const receptionTopMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.3 });
  addBox(
    floorRoots[0],
    RECEPTION_DESK.w,
    1.05,
    RECEPTION_DESK.d,
    RECEPTION_DESK.x,
    0.53,
    RECEPTION_DESK.z,
    receptionMat,
    { floor: 0, pad: 0.15 },
  );
  addBox(
    floorRoots[0],
    RECEPTION_DESK.w + 0.24,
    0.1,
    RECEPTION_DESK.d + 0.24,
    RECEPTION_DESK.x,
    1.1,
    RECEPTION_DESK.z,
    receptionTopMat,
  );
  const receptionSignTex = makeSignTexture('الاستقبال', 'RECEPTION', '#0ea5e9');
  texturesToDispose.push(receptionSignTex);
  makeSignBoard(floorRoots[0], receptionSignTex, 2.8, 0.8, RECEPTION_DESK.x, 2.5, RECEPTION_DESK.z + 0.4);

  // ---------- Staircase (built in both floor roots so it reads correctly from either floor)
  const buildStairs = (group: THREE.Group) => {
    const stepMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.7 });
    const totalRise = STOREY_HEIGHT;
    const rise = totalRise / STAIRS.steps;
    for (let i = 0; i < STAIRS.steps; i += 1) {
      const top = rise * (i + 1);
      const z = STAIRS.bottomZ - STAIRS.stepDepth * i - STAIRS.stepDepth / 2;
      const step = new THREE.Mesh(
        new THREE.BoxGeometry(STAIRS.well.maxX - STAIRS.well.minX - 0.2, top, STAIRS.stepDepth),
        stepMat,
      );
      step.position.set(0, top / 2, z);
      step.castShadow = true;
      step.receiveShadow = true;
      group.add(step);
    }
    // Handrails
    addBox(group, 0.12, 1.0, 6.2, STAIRS.well.minX + 0.16, 2.4, -13, railMat);
    addBox(group, 0.12, 1.0, 6.2, STAIRS.well.maxX - 0.16, 2.4, -13, railMat);
    // Upper landing guard rails around the stairwell opening
    addBox(group, 0.12, 1.05, 6.2, STAIRS.well.minX - 0.06, STOREY_HEIGHT + 0.52, -13, railMat);
    addBox(group, 0.12, 1.05, 6.2, STAIRS.well.maxX + 0.06, STOREY_HEIGHT + 0.52, -13, railMat);
  };
  buildStairs(floorRoots[0]);
  buildStairs(floorRoots[1]);

  const stairSignTex = makeSignTexture('السلالم — الدور الثاني', 'Stairs — Upper Floor', '#38bdf8');
  texturesToDispose.push(stairSignTex);
  makeSignBoard(floorRoots[0], stairSignTex, 2.6, 0.75, 0, 2.9, STAIRS.bottomZ + 0.3);

  const stairSignUpTex = makeSignTexture('السلالم — الدور الأرضي', 'Stairs — Ground Floor', '#38bdf8');
  texturesToDispose.push(stairSignUpTex);
  makeSignBoard(floorRoots[1], stairSignUpTex, 2.6, 0.75, 0, 2.9, STAIRS.well.maxZ + 0.35);

  // ---------- Corridor floor direction strips
  const stripMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x0284c7,
    emissiveIntensity: 0.35,
  });
  const corridor0 = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.02, 20), stripMat);
  corridor0.position.set(0, 0.1, -4);
  floorRoots[0].add(corridor0);
  const corridor1 = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.02, 26), stripMat);
  corridor1.position.set(0, 0.1, 4);
  floorRoots[1].add(corridor1);

  // ---------- Ceiling / roof parapet on the upper floor so the building reads as two storeys
  const parapetMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.7 });
  addBox(floorRoots[1], BUILDING.maxX - BUILDING.minX, 0.5, 0.35, 0, 3.85, BUILDING.upperMaxZ, parapetMat);
  addBox(floorRoots[1], BUILDING.maxX - BUILDING.minX, 0.5, 0.35, 0, 3.85, BUILDING.minZ, parapetMat);
  addBox(floorRoots[1], 0.35, 0.5, BUILDING.upperMaxZ - BUILDING.minZ, BUILDING.minX, 3.85, 1, parapetMat);
  addBox(floorRoots[1], 0.35, 0.5, BUILDING.upperMaxZ - BUILDING.minZ, BUILDING.maxX, 3.85, 1, parapetMat);

  // ---------- Exterior band between the two storeys
  const bandMat = new THREE.MeshStandardMaterial({ color: 0x0ea5e9, roughness: 0.5 });
  const bandY = STOREY_HEIGHT - 0.1;
  const bandW = BUILDING.maxX - BUILDING.minX + 0.5;
  const bandD = BUILDING.maxZ - BUILDING.minZ + 0.5;
  // Perimeter band only: a full slab here would be a ceiling that hides the
  // ground floor from the camera, so the middle stays open.
  const bandSouth = new THREE.Mesh(new THREE.BoxGeometry(bandW, 0.35, 0.5), bandMat);
  bandSouth.position.set(0, bandY, (BUILDING.minZ + BUILDING.maxZ) / 2 + bandD / 2);
  const bandNorth = bandSouth.clone();
  bandNorth.position.z = (BUILDING.minZ + BUILDING.maxZ) / 2 - bandD / 2;
  const bandWest = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.35, bandD), bandMat);
  bandWest.position.set(BUILDING.minX - 0.25, bandY, (BUILDING.minZ + BUILDING.maxZ) / 2);
  const bandEast = bandWest.clone();
  bandEast.position.x = BUILDING.maxX + 0.25;
  scene.add(bandSouth, bandNorth, bandWest, bandEast);

  const setFloorActive = (floor: FloorId) => {
    floorRoots[0].visible = floor === 0;
    floorRoots[1].visible = floor === 1;
  };
  setFloorActive(0);

  const dispose = () => {
    texturesToDispose.forEach((t) => t.dispose());
  };

  return { floorRoots, setFloorActive, dispose };
}
