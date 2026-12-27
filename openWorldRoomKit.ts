import * as THREE from 'three';
import { BUILDING, FloorId, ROOMS, RoomDef, STOREY_HEIGHT } from './openWorldInteriorLayout';

/**
 * Room dressing: the parts that make a room read as a built place rather than a
 * box with furniture in it. Floor finish per zone, skirting, a door with frame
 * and handle, windows with daylight, signage over the door, a ceiling light
 * panel, and the kit that belongs in the room (bed monitor, oxygen outlet,
 * glove box, bin, visitor chair, curtain rail between beds).
 *
 * One palette for the whole building so the rooms look built by the same hands.
 */
export const HOSPITAL_PALETTE = {
  wall: 0xe9eef4,
  trim: 0xd7e0e9,
  skirting: 0x8fa0b3,
  door: 0x8fa9bd,
  doorTrim: 0xcdd9e4,
  handle: 0x5b6b7d,
  daylight: 0xeaf6ff,
  sign: 0x0d2b45,
  curtain: 0xbfe0f5,
  wallBand: 0x7d9aa1,
  steel: 0xa9b6c3,
};

let tileTexture: THREE.Texture | null = null;
let vinylTexture: THREE.Texture | null = null;

function makeTileTexture(): THREE.Texture {
  if (tileTexture) return tileTexture;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const g = c.getContext('2d');
  if (g) {
    g.fillStyle = '#F9E4D8';
    g.fillRect(0, 0, 256, 256);
    g.strokeStyle = '#EAD9C6';
    g.lineWidth = 5;
    for (let i = 0; i <= 256; i += 64) {
      g.beginPath();
      g.moveTo(i, 0);
      g.lineTo(i, 256);
      g.stroke();
      g.beginPath();
      g.moveTo(0, i);
      g.lineTo(256, i);
      g.stroke();
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  tileTexture = t;
  return t;
}

function makeVinylTexture(): THREE.Texture {
  if (vinylTexture) return vinylTexture;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const g = c.getContext('2d');
  if (g) {
    g.fillStyle = '#F9E4D8';
    g.fillRect(0, 0, 128, 128);
    // Sheet seams at the roll edges plus a light fleck, so vinyl is not a flat fill.
    g.strokeStyle = '#C9AE97';
    g.lineWidth = 3;
    g.strokeRect(1.5, 1.5, 125, 125);
    g.fillStyle = 'rgba(201, 174, 151, 0.55)';
    for (let i = 0; i < 40; i += 1) g.fillRect((i * 29) % 124, (i * 47) % 124, 3, 3);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  vinylTexture = t;
  return t;
}

function makeCeilingTexture(): THREE.Texture {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#FBF3E9';
  ctx.fillRect(0, 0, size, size);
  ctx.strokeStyle = '#EAD9C6';
  ctx.lineWidth = 3;
  ctx.strokeRect(0, 0, size, size);
  ctx.strokeStyle = '#F6E8D8';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(size / 2, 0);
  ctx.lineTo(size / 2, size);
  ctx.stroke();
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  return t;
}

let wallTileTexture: THREE.Texture | null = null;
let contactTexture: THREE.Texture | null = null;

/** Clinical wall tiles: a small canvas tiled across the wainscot. */
function makeWallTileTexture(): THREE.Texture {
  if (wallTileTexture) return wallTileTexture;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const g = c.getContext('2d');
  if (g) {
    g.fillStyle = '#FBF3E9';
    g.fillRect(0, 0, 128, 128);
    g.strokeStyle = '#F3C6A5';
    g.lineWidth = 4;
    for (let i = 0; i <= 128; i += 64) {
      g.beginPath();
      g.moveTo(i, 0);
      g.lineTo(i, 128);
      g.stroke();
      g.beginPath();
      g.moveTo(0, i);
      g.lineTo(128, i);
      g.stroke();
    }
    // A little glaze variation so the tiles are not one flat colour.
    g.fillStyle = 'rgba(255,255,255,0.35)';
    for (let i = 0; i < 6; i += 1) g.fillRect((i * 37) % 120, (i * 53) % 120, 14, 8);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  wallTileTexture = t;
  return t;
}

/** Soft radial darkening used as a contact shadow under furniture. */
function makeContactTexture(): THREE.Texture {
  if (contactTexture) return contactTexture;
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const g = c.getContext('2d');
  if (g) {
    const grad = g.createRadialGradient(32, 32, 2, 32, 32, 30);
    grad.addColorStop(0, 'rgba(0,0,0,0.55)');
    grad.addColorStop(0.55, 'rgba(0,0,0,0.22)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
  }
  const t = new THREE.CanvasTexture(c);
  return t;
}

/**
 * Interactives: doors that swing as the player walks up, bed curtains that slide
 * along their rail, and room lights with a switch by the door. Every one of them
 * animates toward a target instead of jumping, and every one is driven from the
 * game loop by updateHospitalInteractives().
 */
type DoorRig = { pivot: THREE.Object3D; at: THREE.Vector3; closed: number; open: number; cur: number };
type CurtainRig = { mesh: THREE.Object3D; at: THREE.Vector3; openZ: number; closedZ: number; wantOpen: boolean };
type CeilingLamp = { light: THREE.PointLight; base: number; x: number; z: number; floor: number };

type LightRig = {
  light: THREE.PointLight;
  lamps: CeilingLamp[];
  panels: THREE.Mesh[];
  base: number;
  panelBase: number;
  panelColor: THREE.Color;
  amount: number;
  on: boolean;
  at: THREE.Vector3;
};

/** A dead fluorescent panel is a dark grey slab, not a bright white one. */
const PANEL_OFF = new THREE.Color(0x2b3038);

const DOOR_RIGS: DoorRig[] = [];
const CURTAIN_RIGS: CurtainRig[] = [];
const LIGHT_RIGS: LightRig[] = [];
/** Building-wide ceiling lamps, claimed by the room their position falls in. */
const CEILING_LAMPS: CeilingLamp[] = [];

export function registerCeilingLamp(light: THREE.PointLight, x: number, z: number, floor: number): void {
  CEILING_LAMPS.push({ light, base: light.intensity, x, z, floor });
}

/** Nearest fixture the player can work, as a label for the interact prompt. */
export function nearestFixture(player: THREE.Vector3): { kind: 'curtain' | 'light'; distance: number } | null {
  let best: { kind: 'curtain' | 'light'; distance: number } | null = null;
  for (const rig of CURTAIN_RIGS) {
    const d = rig.at.distanceTo(player);
    if (d < 2.4 && (!best || d < best.distance)) best = { kind: 'curtain', distance: d };
  }
  for (const rig of LIGHT_RIGS) {
    const d = rig.at.distanceTo(player);
    if (d < 2.1 && (!best || d < best.distance)) best = { kind: 'light', distance: d };
  }
  return best;
}

/** Flips the nearest curtain or light. Returns what it worked, or null. */
export function toggleNearestFixture(player: THREE.Vector3): 'curtain' | 'light' | null {
  const near = nearestFixture(player);
  if (!near) return null;
  if (near.kind === 'curtain') {
    for (const rig of CURTAIN_RIGS) {
      if (rig.at.distanceTo(player) < 2.4) rig.wantOpen = !rig.wantOpen;
    }
    return 'curtain';
  }
  for (const rig of LIGHT_RIGS) {
    if (rig.at.distanceTo(player) < 2.1) rig.on = !rig.on;
  }
  return 'light';
}

export function updateHospitalInteractives(dt: number, player: THREE.Vector3): void {
  const step = Math.min(1, dt * 6);
  for (const rig of DOOR_RIGS) {
    const want = rig.at.distanceTo(player) < 3.0 ? rig.open : rig.closed;
    rig.cur += (want - rig.cur) * step;
    rig.pivot.rotation.y = rig.cur;
  }
  for (const rig of CURTAIN_RIGS) {
    const wantZ = rig.wantOpen ? rig.openZ : rig.closedZ;
    rig.mesh.position.z += (wantZ - rig.mesh.position.z) * Math.min(1, dt * 5);
  }
  for (const rig of LIGHT_RIGS) {
    rig.amount += ((rig.on ? 1 : 0) - rig.amount) * Math.min(1, dt * 7);
    rig.light.intensity = rig.base * rig.amount;
    // The building's own ceiling lamps sit inside a room too; leaving them on
    // is what made a switched-off room look merely dimmed.
    for (const lamp of rig.lamps) lamp.light.intensity = lamp.base * rig.amount;
    for (const panel of rig.panels) {
      const mat = panel.material as THREE.MeshStandardMaterial;
      mat.emissiveIntensity = rig.panelBase * (0.03 + 0.97 * rig.amount);
      // Off, the panel itself goes dark, so a switch is visible from below even
      // when the room is only dimmed.
      mat.color.copy(rig.panelColor).lerp(PANEL_OFF, 1 - rig.amount);
    }
  }
}

function makeSignTexture(line1: string, line2: string): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 160;
  const g = c.getContext('2d');
  if (g) {
    g.fillStyle = '#3A2113';
    g.fillRect(0, 0, 512, 160);
    g.fillStyle = '#FBF3E9';
    g.fillRect(0, 150, 512, 10);
    g.fillStyle = '#ffffff';
    g.font = 'bold 62px sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(line1, 256, 58);
    g.font = '38px sans-serif';
    g.fillStyle = '#F0A173';
    g.fillText(line2, 256, 116);
  }
  const t = new THREE.CanvasTexture(c);
  return t;
}

type DoorSpec = { floor: FloorId; x: number; z: number; axis: 'x' | 'z'; width: number; label1: string; label2: string };

/** One door per enclosed room, on the wall the corridor opens through. */
const DOORS: DoorSpec[] = [
  { floor: 0, x: -8, z: 12.5, axis: 'z', width: 3, label1: 'قسم الطوارئ', label2: 'EMERGENCY' },
  { floor: 0, x: 8, z: 12.5, axis: 'z', width: 3, label1: 'الصيدلية', label2: 'PHARMACY' },
  { floor: 0, x: -3.4, z: -6, axis: 'z', width: 3, label1: 'المعمل', label2: 'LABORATORY' },
  { floor: 0, x: 3.4, z: -6, axis: 'z', width: 3, label1: 'الأشعة', label2: 'RADIOLOGY' },
  { floor: 1, x: -3.4, z: -5, axis: 'z', width: 3, label1: 'غرفة 101', label2: 'ROOM 101' },
  { floor: 1, x: -3.4, z: 7, axis: 'z', width: 3, label1: 'غرفة 102', label2: 'ROOM 102' },
  { floor: 1, x: 3.4, z: -5, axis: 'z', width: 3, label1: 'غرفة 103', label2: 'ROOM 103' },
  { floor: 1, x: 3.4, z: 7, axis: 'z', width: 3, label1: 'غرفة 104', label2: 'ROOM 104' },
];

function addBox(
  parent: THREE.Object3D,
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  material: THREE.Material,
): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  mesh.position.set(x, y, z);
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function dressRoomFloor(root: THREE.Group, room: RoomDef, mat: THREE.Material): void {
  const w = room.rect.maxX - room.rect.minX;
  const d = room.rect.maxZ - room.rect.minZ;
  const patch = new THREE.Mesh(new THREE.PlaneGeometry(w, d), mat);
  patch.rotation.x = -Math.PI / 2;
  // The building's own room floor is a 0.06 m slab centred at y = 0.07, so its
  // top face sits at 0.10. The finish has to go above that or it never shows.
  patch.position.set((room.rect.minX + room.rect.maxX) / 2, 0.11, (room.rect.minZ + room.rect.maxZ) / 2);
  patch.receiveShadow = true;
  root.add(patch);
}

function dressSkirting(root: THREE.Group, room: RoomDef, mat: THREE.Material): void {
  const y = 0.09;
  const t = 0.07;
  const h = 0.18;
  const { minX, maxX, minZ, maxZ } = room.rect;
  addBox(root, maxX - minX, h, t, (minX + maxX) / 2, y, minZ + t / 2, mat);
  addBox(root, maxX - minX, h, t, (minX + maxX) / 2, y, maxZ - t / 2, mat);
  addBox(root, t, h, maxZ - minZ, minX + t / 2, y, (minZ + maxZ) / 2, mat);
  addBox(root, t, h, maxZ - minZ, maxX - t / 2, y, (minZ + maxZ) / 2, mat);
}

function dressDoor(root: THREE.Group, door: DoorSpec, trimMat: THREE.Material, doorMat: THREE.Material, handleMat: THREE.Material, signMat: THREE.Material): void {
  const h = 2.5;
  const post = 0.14;
  const frameMat = trimMat;
  const group = new THREE.Group();
  group.position.set(door.x, 0, door.z);
  // Frame: two posts and a lintel.
  addBox(group, post, h, post, 0, h / 2, -door.width / 2, frameMat);
  addBox(group, post, h, post, 0, h / 2, door.width / 2, frameMat);
  addBox(group, post, 0.18, door.width + post, 0, h + 0.09, 0, frameMat);
  // Leaf on a hinge at the jamb: it swings open as the player walks up and
  // closes again behind them, instead of standing permanently ajar.
  const pivot = new THREE.Group();
  pivot.position.set(0, 0, -door.width / 2 + 0.06);
  group.add(pivot);
  const leafW = door.width - 0.14;
  addBox(pivot, 0.06, h - 0.08, leafW, 0.0, (h - 0.08) / 2, leafW / 2, doorMat);
  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.16, 8), handleMat);
  handle.rotation.z = Math.PI / 2;
  handle.position.set(0.06, 1.05, leafW - 0.22);
  pivot.add(handle);
  const floorY = door.floor * STOREY_HEIGHT;
  DOOR_RIGS.push({
    pivot,
    at: new THREE.Vector3(door.x, floorY + 1.0, door.z),
    closed: 0,
    open: -Math.PI * 0.52,
    cur: -Math.PI * 0.52,
  });
  // Sign over the door, facing into the corridor.
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.47), signMat);
  sign.rotation.y = -Math.PI / 2;
  sign.position.set(0.09, h + 0.42, 0);
  group.add(sign);
  root.add(group);
}

function dressWindow(
  root: THREE.Group,
  cx: number,
  cz: number,
  axis: 'x' | 'z',
  width: number,
  frameMat: THREE.Material,
  glassMat: THREE.Material,
): void {
  const h = 1.35;
  const sill = 1.05;
  const group = new THREE.Group();
  group.position.set(cx, 0, cz);
  if (axis === 'x') group.rotation.y = Math.PI / 2;
  addBox(group, width + 0.16, 0.1, 0.18, 0, sill - 0.05, 0, frameMat);
  addBox(group, width + 0.16, 0.1, 0.18, 0, sill + h + 0.05, 0, frameMat);
  addBox(group, 0.1, h, 0.18, -width / 2, sill + h / 2, 0, frameMat);
  addBox(group, 0.1, h, 0.18, width / 2, sill + h / 2, 0, frameMat);
  addBox(group, 0.08, h, 0.1, 0, sill + h / 2, 0, frameMat);
  const pane = new THREE.Mesh(new THREE.PlaneGeometry(width, h), glassMat);
  pane.position.set(0, sill + h / 2, 0.03);
  group.add(pane);
  const blind = new THREE.Mesh(
    new THREE.BoxGeometry(width + 0.14, 0.42, 0.08),
    new THREE.MeshStandardMaterial({ color: 0xdbe3ec, roughness: 0.85 }),
  );
  blind.position.set(0, sill + h - 0.1, 0.07);
  group.add(blind);
  root.add(group);
}

function dressWallBand(root: THREE.Group, room: RoomDef, mat: THREE.Material): void {
  const h = 1.05;
  const t = 0.03;
  const { minX, maxX, minZ, maxZ } = room.rect;
  addBox(root, maxX - minX, h, t, (minX + maxX) / 2, h / 2, minZ + t / 2 + 0.01, mat);
  addBox(root, maxX - minX, h, t, (minX + maxX) / 2, h / 2, maxZ - t / 2 - 0.01, mat);
  addBox(root, t, h, maxZ - minZ, minX + t / 2 + 0.01, h / 2, (minZ + maxZ) / 2, mat);
  addBox(root, t, h, maxZ - minZ, maxX - t / 2 - 0.01, h / 2, (minZ + maxZ) / 2, mat);
}

function dressCeilingPlane(root: THREE.Group, room: RoomDef, mat: THREE.Material, w: number, d: number): void {
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(w, d), mat);
  plane.rotation.x = Math.PI / 2;
  const ceilY = STOREY_HEIGHT - 0.34;
  plane.position.set((room.rect.minX + room.rect.maxX) / 2, ceilY, (room.rect.minZ + room.rect.maxZ) / 2);
  root.add(plane);
}

function dressCeilingLight(root: THREE.Group, cx: number, cz: number, lightMat: THREE.Material): THREE.Mesh {
  const panel = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.06, 0.5), lightMat);
  panel.position.set(cx, STOREY_HEIGHT - 0.3, cz);
  root.add(panel);
  return panel;
}

function dressBedKit(
  root: THREE.Group,
  bx: number,
  bz: number,
  steelMat: THREE.Material,
  screenMat: THREE.Material,
  whiteMat: THREE.Material,
  curtainMat: THREE.Material,
  floorY: number,
): void {
  // Bedside monitor on a stand.
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.35, 8), steelMat);
  pole.position.set(bx + 1.25, 0.68, bz + 0.9);
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.26, 0.16), whiteMat);
  body.position.set(bx + 1.25, 1.4, bz + 0.9);
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.26, 0.18), screenMat);
  screen.position.set(bx + 1.25, 1.4, bz + 0.99);
  root.add(pole, body, screen);
  // Oxygen outlet and glove box on the wall behind the head of the bed.
  const outlet = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.22, 0.06), whiteMat);
  outlet.position.set(bx, 1.25, bz - 1.22);
  const glove = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.16, 0.12), whiteMat);
  glove.position.set(bx + 0.55, 1.35, bz - 1.22);
  root.add(outlet, glove);
  // IV stand on the other side of the head of the bed.
  const ivPole = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 1.55, 8), steelMat);
  ivPole.position.set(bx - 1.15, 0.78, bz + 0.9);
  const ivBase = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.3, 0.05, 12), steelMat);
  ivBase.position.set(bx - 1.15, 0.03, bz + 0.9);
  const ivBag = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.28, 0.07), whiteMat);
  ivBag.position.set(bx - 1.15, 1.42, bz + 0.9);
  root.add(ivPole, ivBase, ivBag);
  // Curtain rail and a pulled-back curtain at the side of the bay.
  const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 2.6, 8), steelMat);
  rail.rotation.x = Math.PI / 2;
  rail.position.set(bx + 1.6, 2.45, bz);
  root.add(rail);
  const curtain = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 1.9), curtainMat);
  // Hung along the rail (facing across the bay) so it can slide between beds.
  curtain.rotation.y = Math.PI / 2;
  curtain.position.set(bx + 1.6, 1.45, bz + 0.75);
  curtain.material.side = THREE.DoubleSide;
  root.add(curtain);
  CURTAIN_RIGS.push({
    mesh: curtain,
    at: new THREE.Vector3(bx + 1.6, floorY, bz + 0.2),
    openZ: bz + 0.9,
    closedZ: bz - 0.15,
    wantOpen: true,
  });
  // Contact darkening so the bed sits on the floor instead of floating over it.
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(2.4, 1.5),
    new THREE.MeshBasicMaterial({
      map: makeContactTexture(),
      transparent: true,
      depthWrite: false,
      opacity: 0.5,
    }),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.set(bx, 0.115, bz);
  root.add(shadow);
}

function dressDoorSideKit(
  root: THREE.Group,
  door: DoorSpec,
  room: RoomDef,
  whiteMat: THREE.Material,
  steelMat: THREE.Material,
  chartMat: THREE.Material,
): void {
  const inward = (room.rect.minX + room.rect.maxX) / 2 > door.x ? 1 : -1;
  // Waste bin just inside the door.
  const bin = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.18, 0.6, 12), steelMat);
  bin.position.set(door.x + inward * 0.9, 0.3, door.z + 1.9);
  root.add(bin);
  const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.05, 12), whiteMat);
  lid.position.set(door.x + inward * 0.9, 0.62, door.z + 1.9);
  root.add(lid);
  // Visitor chair against the wall beside the door.
  const seat = addBox(root, 0.46, 0.07, 0.46, door.x + inward * 0.55, 0.45, door.z - 3.1, whiteMat);
  const back = addBox(root, 0.46, 0.5, 0.07, door.x + inward * 0.55, 0.7, door.z - 3.36, whiteMat);
  seat.castShadow = false;
  back.castShadow = false;
  const legGeo = new THREE.BoxGeometry(0.05, 0.45, 0.05);
  for (const [dx, dz] of [[-0.18, -0.18], [0.18, -0.18], [-0.18, 0.18], [0.18, 0.18]]) {
    const leg = new THREE.Mesh(legGeo, steelMat);
    leg.position.set(door.x + inward * 0.55 + dx, 0.22, door.z - 3.1 + dz);
    root.add(leg);
  }
  // Hand-gel dispenser on the wall beside the door.
  const gelBody = addBox(root, 0.09, 0.24, 0.13, door.x + inward * 0.09, 1.15, door.z + 2.6, whiteMat);
  gelBody.castShadow = false;
  const gelSpout = addBox(root, 0.07, 0.05, 0.07, door.x + inward * 0.13, 1.01, door.z + 2.6, steelMat);
  gelSpout.castShadow = false;
  // Wall clock.
  const clock = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.19, 0.05, 20), whiteMat);
  clock.rotation.z = Math.PI / 2;
  clock.position.set(door.x + inward * 0.08, 2.25, door.z + 2.6);
  root.add(clock);
  // Whiteboard on the same wall, a little further along.
  const board = addBox(root, 0.05, 0.9, 1.5, door.x + inward * 0.08, 1.55, door.z - 3.4, whiteMat);
  board.castShadow = false;
  // Chart / clipboard on the wall beside the door, facing into the room.
  const chart = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.55), chartMat);
  chart.rotation.y = inward > 0 ? Math.PI / 2 : -Math.PI / 2;
  chart.position.set(door.x + inward * 0.09, 1.5, door.z - 1.9);
  root.add(chart);
  const clip = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.04, 0.16), steelMat);
  clip.position.set(door.x + inward * 0.12, 1.76, door.z - 1.9);
  root.add(clip);
}


function shelvingRun(
  root: THREE.Group,
  x: number,
  z: number,
  length: number,
  alongX: boolean,
  shelfMat: THREE.Material,
  stockMats: THREE.Material[],
  height = 2.6,
): void {
  const depth = 0.42;
  const levels = 5;
  for (let i = 0; i < levels; i += 1) {
    const y = 0.45 + (i * (height - 0.45)) / (levels - 1);
    if (alongX) addBox(root, length, 0.05, depth, x, y, z, shelfMat);
    else addBox(root, depth, 0.05, length, x, y, z, shelfMat);
  }
  const posts = Math.max(2, Math.round(length / 1.2) + 1);
  for (let i = 0; i < posts; i += 1) {
    const t = posts === 1 ? 0 : i / (posts - 1);
    const px = alongX ? x - length / 2 + t * length : x;
    const pz = alongX ? z : z - length / 2 + t * length;
    addBox(root, 0.06, height, 0.06, px, height / 2, pz, shelfMat);
  }
  // Filled rows: small cartons on every level, colour-cycled from the stock palette.
  for (let i = 0; i < levels; i += 1) {
    const y = 0.6 + (i * (height - 0.45)) / (levels - 1);
    const count = Math.max(2, Math.floor(length / 0.42));
    for (let j = 0; j < count; j += 1) {
      const t = (j + 0.5) / count;
      const px = alongX ? x - length / 2 + t * length : x + (j % 2 === 0 ? 0.03 : -0.03);
      const pz = alongX ? z + (j % 2 === 0 ? 0.03 : -0.03) : z - length / 2 + t * length;
      const mat = stockMats[(i + j) % stockMats.length];
      const h = 0.16 + ((i + j) % 3) * 0.06;
      addBox(root, alongX ? 0.24 : 0.3, h, alongX ? 0.3 : 0.24, px, y + h / 2 + 0.03, pz, mat);
    }
  }
}

function dressLaboratory(root: THREE.Group, room: RoomDef, mats: {
  bench: THREE.Material; steel: THREE.Material; white: THREE.Material; dark: THREE.Material; accent: THREE.Material;
}): void {
  const { minX, maxX, minZ, maxZ } = room.rect;
  const w = maxX - minX;
  const d = maxZ - minZ;
  // Bench along the far wall and down one side.
  addBox(root, w - 2.4, 0.08, 0.72, (minX + maxX) / 2, 0.9, minZ + 0.5, mats.bench);
  addBox(root, w - 2.4, 0.82, 0.06, (minX + maxX) / 2, 0.45, minZ + 0.18, mats.white);
  addBox(root, 0.72, 0.08, d - 3.2, minX + 0.5, 0.9, (minZ + maxZ) / 2, mats.bench);
  // Analyser stack on the far bench.
  for (let i = 0; i < 3; i += 1) {
    addBox(root, 0.62, 0.26, 0.5, minX + 1.4 + i * 0.0, 1.06 + i * 0.27, minZ + 0.52, mats.white);
    addBox(root, 0.34, 0.1, 0.02, minX + 1.4, 1.12 + i * 0.27, minZ + 0.78, mats.dark);
  }
  // Sample racks and tube trays along the bench.
  for (let i = 0; i < 5; i += 1) {
    addBox(root, 0.4, 0.1, 0.3, minX + 2.6 + i * 0.55, 0.99, minZ + 0.5, mats.steel);
    for (let j = 0; j < 4; j += 1) {
      const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.12, 8), mats.accent);
      tube.position.set(minX + 2.48 + i * 0.55 + j * 0.07, 1.1, minZ + 0.46);
      root.add(tube);
    }
  }
  // Sink with a tap on the side bench.
  addBox(root, 0.7, 0.14, 0.5, minX + 0.5, 0.93, minZ + 1.7, mats.steel);
  const tap = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.34, 8), mats.steel);
  tap.position.set(minX + 0.5, 1.14, minZ + 1.45);
  root.add(tap);
  // Centrifuge.
  const cent = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.26, 0.3, 16), mats.white);
  cent.position.set(minX + 0.5, 1.08, minZ + 2.9);
  root.add(cent);
  // Fridge with a biohazard label.
  addBox(root, 0.7, 1.7, 0.6, maxX - 0.9, 0.85, minZ + 0.6, mats.white);
  addBox(root, 0.3, 0.3, 0.02, maxX - 0.9, 1.25, minZ + 0.92, mats.accent);
  // Stool and a chair.
  const stool = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.06, 14), mats.dark);
  stool.position.set(minX + 1.5, 0.62, minZ + 1.6);
  root.add(stool);
  const stoolPole = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.6, 8), mats.steel);
  stoolPole.position.set(minX + 1.5, 0.3, minZ + 1.6);
  root.add(stoolPole);
  // Central island bench so the middle of the room is not empty floor.
  const cx = (minX + maxX) / 2;
  const cz = (minZ + maxZ) / 2;
  addBox(root, 3.4, 0.08, 1.0, cx, 0.9, cz, mats.bench);
  addBox(root, 3.2, 0.82, 0.06, cx, 0.45, cz - 0.4, mats.white);
  addBox(root, 3.2, 0.82, 0.06, cx, 0.45, cz + 0.4, mats.white);
  addBox(root, 0.7, 0.4, 0.55, cx - 0.9, 1.14, cz, mats.white);
  addBox(root, 0.4, 0.14, 0.02, cx - 0.9, 1.2, cz + 0.28, mats.dark);
  for (let i = 0; i < 3; i += 1) {
    addBox(root, 0.42, 0.12, 0.3, cx + 0.1 + i * 0.5, 1.0, cz, mats.steel);
  }
  // Wall signage strip over the bench.
  addBox(root, 2.2, 0.36, 0.03, (minX + maxX) / 2, 2.15, minZ + 0.14, mats.accent);
}

function dressPharmacyRoom(root: THREE.Group, room: RoomDef, mats: {
  shelf: THREE.Material; white: THREE.Material; steel: THREE.Material; accent: THREE.Material; stock: THREE.Material[];
}): void {
  const { minX, maxX, minZ, maxZ } = room.rect;
  const w = maxX - minX;
  const d = maxZ - minZ;
  shelvingRun(root, minX + 0.5, (minZ + maxZ) / 2, Math.min(d - 2.6, 8), false, mats.shelf, mats.stock, 3.0);
  shelvingRun(root, (minX + maxX) / 2, minZ + 0.5, Math.min(w - 3.0, 9), true, mats.shelf, mats.stock, 3.0);
  // Dispensing counter with a till and a scale.
  addBox(root, 3.2, 0.9, 0.8, maxX - 2.4, 0.45, maxZ - 1.6, mats.white);
  addBox(root, 0.42, 0.3, 0.34, maxX - 3.4, 1.05, maxZ - 1.6, mats.steel);
  addBox(root, 0.3, 0.12, 0.3, maxX - 2.2, 0.96, maxZ - 1.6, mats.steel);
  // Small fridge.
  addBox(root, 0.7, 1.4, 0.6, maxX - 0.8, 0.7, maxZ - 3.2, mats.white);
  // Lit sign on the wall above the counter.
  const litSign = new THREE.Mesh(
    new THREE.PlaneGeometry(2.0, 0.5),
    new THREE.MeshStandardMaterial({ color: 0x0f766e, emissive: 0x14b8a6, emissiveIntensity: 0.9 }),
  );
  litSign.position.set(maxX - 0.06, 2.5, maxZ - 1.6);
  litSign.rotation.y = -Math.PI / 2;
  root.add(litSign);
  // Queue barrier.
  for (let i = 0; i < 3; i += 1) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.09, 0.95, 10), mats.steel);
    post.position.set(maxX - 4.2 + i * 1.6, 0.48, maxZ - 3.0);
    root.add(post);
  }
  addBox(root, 3.2, 0.05, 0.05, maxX - 3.4, 0.9, maxZ - 3.0, mats.accent);
}

/**
 * Dresses every room on both floors. Call once, after the building and the
 * furniture exist, so the kit lands on top of the layout.
 */
export function dressHospitalRooms(floorRoots: Record<FloorId, THREE.Group>): void {
  const tile = makeTileTexture();
  const vinyl = makeVinylTexture();
  const frameMat = new THREE.MeshStandardMaterial({ color: HOSPITAL_PALETTE.doorTrim, roughness: 0.6 });
  const doorMat = new THREE.MeshStandardMaterial({ color: HOSPITAL_PALETTE.door, roughness: 0.55 });
  const handleMat = new THREE.MeshStandardMaterial({ color: HOSPITAL_PALETTE.handle, metalness: 0.2, roughness: 0.4 });
  const skirtingMat = new THREE.MeshStandardMaterial({ color: HOSPITAL_PALETTE.skirting, roughness: 0.7 });
  const glassMat = new THREE.MeshStandardMaterial({
    color: HOSPITAL_PALETTE.daylight,
    emissive: HOSPITAL_PALETTE.daylight,
    emissiveIntensity: 1.5,
    roughness: 0.2,
  });
  const lightMat = new THREE.MeshStandardMaterial({
    color: 0xf1f3f5,
    emissive: 0xfff6e6,
    emissiveIntensity: 0.5,
  });
  const bandMat = new THREE.MeshStandardMaterial({ color: HOSPITAL_PALETTE.wallBand, roughness: 0.72 });
  const ceilingTex = makeCeilingTexture();
  ceilingTex.repeat.set(8, 8);
  const ceilingMat = new THREE.MeshStandardMaterial({ map: ceilingTex, roughness: 0.9 });
  const steelMat = new THREE.MeshStandardMaterial({ color: HOSPITAL_PALETTE.steel, metalness: 0.25, roughness: 0.45 });
  const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf7fafc, roughness: 0.55 });
  const screenMat = new THREE.MeshStandardMaterial({ color: 0x123c2a, emissive: 0x1f8f5f, emissiveIntensity: 0.7 });
  const curtainMat = new THREE.MeshStandardMaterial({
    color: HOSPITAL_PALETTE.curtain,
    roughness: 0.85,
    transparent: true,
    opacity: 0.82,
    side: THREE.DoubleSide,
  });

  for (const room of ROOMS) {
    const root = floorRoots[room.floor] ?? floorRoots[0];
    const isCorridor = room.id.startsWith('corridor');
    const clinical = room.id === 'er' || room.id === 'pharmacy' || room.id === 'lab' || room.id === 'radiology';
    const zoneTex = (clinical ? tile : vinyl).clone();
    zoneTex.needsUpdate = true;
    // East wards: the shell is 18.6 m wide, which reads as a hangar around three
    // beds. Dress them as a bay that fits the beds instead, closed off at x = 16.
    const eastWard = room.id === 'ward103' || room.id === 'ward104';
    const westWard = room.id === 'ward101' || room.id === 'ward102';
    const bay = eastWard
      ? { ...room.rect, maxX: 16 }
      : westWard
        ? { ...room.rect, minX: -16 }
        : room.rect;
    const bayRoom: RoomDef = { ...room, rect: bay };
    const w = bay.maxX - bay.minX;
    const d = bay.maxZ - bay.minZ;
    // Tiles read at ~0.6 m, vinyl sheet seams at ~2.4 m.
    zoneTex.repeat.set(Math.max(1, w / (clinical ? 1.8 : 2.4)), Math.max(1, d / (clinical ? 1.8 : 2.4)));
    const floorMat = new THREE.MeshStandardMaterial({
      map: zoneTex,
      color: clinical ? 0xd6d9d4 : 0xc9bda6,
      roughness: clinical ? 0.55 : 0.85,
    });
    dressRoomFloor(root, bayRoom, floorMat);
    dressSkirting(root, bayRoom, skirtingMat);
    if (clinical) {
      // Tiled wainscot in the clinical rooms; a painted band elsewhere.
      const wallTex = makeWallTileTexture().clone();
      wallTex.needsUpdate = true;
      wallTex.repeat.set(Math.max(2, w / 1.6), 2);
      dressWallBand(root, bayRoom, new THREE.MeshStandardMaterial({ map: wallTex, color: 0xffffff, roughness: 0.35 }));
    } else {
      dressWallBand(root, bayRoom, bandMat);
    }
    dressCeilingPlane(root, bayRoom, ceilingMat, w, d);

    // One warm key light per room, hung under the ceiling, with falloff so the
    // far corners sit darker than the middle and the surfaces separate.
    const key = new THREE.PointLight(0xfff1dc, 60, Math.max(w, d) * 2.0, 2);
    key.position.set((room.rect.minX + room.rect.maxX) / 2, STOREY_HEIGHT - 0.6, (room.rect.minZ + room.rect.maxZ) / 2);
    root.add(key);

    // Ceiling light panels on a grid across the room. Each room gets its own
    // panel material so its switch can dim this room and no other.
    const roomLightMat = (lightMat as THREE.MeshStandardMaterial).clone();
    const panels: THREE.Mesh[] = [];
    const cols = Math.max(1, Math.round(w / 7));
    const rows = Math.max(1, Math.round(d / 7));
    for (let i = 0; i < cols; i += 1) {
      for (let j = 0; j < rows; j += 1) {
        panels.push(
          dressCeilingLight(
            root,
            room.rect.minX + (w * (i + 0.5)) / cols,
            room.rect.minZ + (d * (j + 0.5)) / rows,
            roomLightMat,
          ),
        );
      }
    }

    // A switch plate inside the door, and the light it works.
    if (!isCorridor) {
      const switchX = room.rect.minX < 0 ? room.rect.maxX - 0.08 : room.rect.minX + 0.08;
      const switchZ = (room.rect.minZ + room.rect.maxZ) / 2 + 1.9;
      const plate = addBox(root, 0.04, 0.16, 0.1, switchX, 1.15, switchZ, whiteMat);
      plate.castShadow = false;
      LIGHT_RIGS.push({
        light: key,
        lamps: CEILING_LAMPS.filter(
          (l) => l.floor === room.floor && l.x >= room.rect.minX && l.x <= room.rect.maxX && l.z >= room.rect.minZ && l.z <= room.rect.maxZ,
        ),
        panels,
        base: key.intensity,
        panelBase: (roomLightMat as THREE.MeshStandardMaterial).emissiveIntensity,
        panelColor: (roomLightMat as THREE.MeshStandardMaterial).color.clone(),
        amount: 1,
        on: true,
        at: new THREE.Vector3(switchX, root.position.y + 1.15, switchZ),
      });
    }

    if (room.id === 'lab') {
      dressLaboratory(root, room, {
        bench: skirtingMat,
        steel: steelMat,
        white: whiteMat,
        dark: new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.7 }),
        accent: new THREE.MeshStandardMaterial({ color: 0xb91c1c, roughness: 0.6 }),
      });
    }
    if (room.id === 'pharmacy') {
      dressPharmacyRoom(root, room, {
        shelf: steelMat,
        white: whiteMat,
        steel: steelMat,
        accent: new THREE.MeshStandardMaterial({ color: 0x0f766e, roughness: 0.6 }),
        stock: [
          new THREE.MeshStandardMaterial({ color: 0xf4f6f8, roughness: 0.7 }),
          new THREE.MeshStandardMaterial({ color: 0xe6ebf0, roughness: 0.7 }),
          new THREE.MeshStandardMaterial({ color: 0xcfdde8, roughness: 0.7 }),
          new THREE.MeshStandardMaterial({ color: 0xd6e4d9, roughness: 0.7 }),
          new THREE.MeshStandardMaterial({ color: 0xd3d7db, roughness: 0.7 }),
          new THREE.MeshStandardMaterial({ color: 0xe4d6c3, roughness: 0.7 }),
          new THREE.MeshStandardMaterial({ color: 0xeef1f3, roughness: 0.7 }),
          new THREE.MeshStandardMaterial({ color: 0x2f6f8f, roughness: 0.7 }),
        ],
      });
    }

    // Windows on the walls that face outside.
    const touchesWest = room.rect.minX <= BUILDING.minX + 0.01;
    const touchesEast = room.rect.maxX >= BUILDING.maxX - 0.01;
    const touchesNorth = room.rect.minZ <= BUILDING.minZ + 0.01;
    const touchesSouth = room.rect.maxZ >= BUILDING.maxZ - 0.01;
    const midZ = (room.rect.minZ + room.rect.maxZ) / 2;
    const midX = (room.rect.minX + room.rect.maxX) / 2;
    if (touchesWest) {
      dressWindow(root, BUILDING.minX + 0.26, midZ - d * 0.22, 'z', 2.6, skirtingMat, glassMat);
      if (d > 9) dressWindow(root, BUILDING.minX + 0.26, midZ + d * 0.22, 'z', 2.6, skirtingMat, glassMat);
    }
    if (touchesEast) {
      dressWindow(root, BUILDING.maxX - 0.26, midZ - d * 0.22, 'z', 2.6, skirtingMat, glassMat);
      if (d > 9) dressWindow(root, BUILDING.maxX - 0.26, midZ + d * 0.22, 'z', 2.6, skirtingMat, glassMat);
    }
    if (touchesNorth) {
      dressWindow(root, midX - w * 0.22, BUILDING.minZ + 0.26, 'x', 2.6, skirtingMat, glassMat);
      if (w > 9) dressWindow(root, midX + w * 0.22, BUILDING.minZ + 0.26, 'x', 2.6, skirtingMat, glassMat);
    }
    if (touchesSouth && !isCorridor) {
      dressWindow(root, midX - w * 0.22, BUILDING.maxZ - 0.26, 'x', 2.6, skirtingMat, glassMat);
    }
  }

  for (const door of DOORS) {
    const root = floorRoots[door.floor] ?? floorRoots[0];
    const signMat = new THREE.MeshStandardMaterial({
      map: makeSignTexture(door.label1, door.label2),
      roughness: 0.6,
      side: THREE.DoubleSide,
      emissive: 0x0d2b45,
      emissiveIntensity: 0.35,
    });
    dressDoor(root, door, frameMat, doorMat, handleMat, signMat);
  }

  // Ward partitions: the shell is 18 m wide, which reads as a hangar. A stud wall
  // at x = 16 closes the far end off as a service room and leaves a bay sized to
  // the beds, with a doorway through.
  const partitionMat = new THREE.MeshStandardMaterial({ color: 0xdde5ee, roughness: 0.8 });
  for (const wardId of ['ward101', 'ward102', 'ward103', 'ward104']) {
    const ward = ROOMS.find((r) => r.id === wardId);
    if (!ward) continue;
    const root = floorRoots[ward.floor] ?? floorRoots[0];
    const px = ward.rect.minX < 0 ? -16 : 16;
    const z0 = ward.rect.minZ + 0.15;
    const z1 = ward.rect.maxZ - 0.15;
    const gapFrom = (z0 + z1) / 2 - 1.1;
    const gapTo = (z0 + z1) / 2 + 1.1;
    addBox(root, 0.16, STOREY_HEIGHT, gapFrom - z0, px, STOREY_HEIGHT / 2, (z0 + gapFrom) / 2, partitionMat);
    addBox(root, 0.16, STOREY_HEIGHT, z1 - gapTo, px, STOREY_HEIGHT / 2, (gapTo + z1) / 2, partitionMat);
    addBox(root, 0.16, 0.5, gapTo - gapFrom, px, STOREY_HEIGHT - 0.25, (gapFrom + gapTo) / 2, partitionMat);
  }

  const chartMat = new THREE.MeshStandardMaterial({ color: 0xfdfefe, roughness: 0.8 });
  for (const door of DOORS) {
    const room = ROOMS.find(
      (r) =>
        r.floor === door.floor &&
        !r.id.startsWith('corridor') &&
        door.z > r.rect.minZ &&
        door.z < r.rect.maxZ &&
        (Math.abs(door.x - r.rect.minX) < 0.6 || Math.abs(door.x - r.rect.maxX) < 0.6),
    );
    if (room) dressDoorSideKit(floorRoots[door.floor] ?? floorRoots[0], door, room, whiteMat, steelMat, chartMat);
  }

  // Bedside kit for every ward bay and ER bed.
  const beds: Array<[number, number, FloorId]> = [
    [-15, 16.5, 0], [-14, 8.5, 0],
    [-15, -5, 1], [-15, 7, 1], [15, -5, 1],
    [-5.8, -8.0, 1], [-9.6, -8.0, 1], [-13.4, -8.0, 1],
    [-5.8, -2.0, 1], [-9.6, -2.0, 1],
    [-5.8, 3.9, 1], [-9.6, 3.9, 1], [-13.4, 3.9, 1],
    [-5.8, 9.6, 1], [-9.6, 9.6, 1],
    [6.6, -8.0, 1], [10.4, -8.0, 1], [14.2, -8.0, 1],
    [6.6, -2.0, 1], [10.4, -2.0, 1],
    [6.6, 3.9, 1], [10.4, 3.9, 1], [14.2, 3.9, 1],
    [6.6, 9.6, 1], [10.4, 9.6, 1],
  ];
  for (const [bx, bz, fl] of beds) {
    const bedRoot = floorRoots[fl] ?? floorRoots[0];
    dressBedKit(bedRoot, bx, bz, steelMat, screenMat, whiteMat, curtainMat, bedRoot.position.y);
  }
}
