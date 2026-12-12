// Hospital interior layout: one building, two floors, real rooms, stairs.
// All coordinates are building-local (the building sits at the world origin).
// Floor 0 = ground floor (entrance, reception/lobby, emergency, pharmacy, lab, radiology).
// Floor 1 = upper floor (nursing station, inpatient wards 101-104).

export type FloorId = 0 | 1;

export interface Rect {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface RoomDef {
  id: string;
  floor: FloorId;
  rect: Rect;
  labelAr: string;
  labelEn: string;
  floorColor: number;
  accent: number;
}

export interface WallGap {
  // start/end along the wall axis (x for east-west walls, z for north-south walls)
  from: number;
  to: number;
}

export interface WallDef {
  floor: FloorId;
  axis: 'x' | 'z';
  // fixed coordinate of the wall line
  at: number;
  from: number;
  to: number;
  gaps?: WallGap[];
  height?: number;
  thickness?: number;
  color?: number;
}

export const STOREY_HEIGHT = 4.2;
export const WALL_THICKNESS = 0.42;
export const BUILDING = {
  minX: -22,
  maxX: 22,
  minZ: -16,
  maxZ: 20,
  upperMaxZ: 18,
  doorX: 0,
  doorWidth: 5.6,
  doorHeight: 3.4,
  wallHeight: 3.6,
};

export const ROOMS: RoomDef[] = [
  {
    id: 'lobby',
    floor: 0,
    rect: { minX: -8, maxX: 8, minZ: 6, maxZ: 20 },
    labelAr: 'الاستقبال وصالة الانتظار',
    labelEn: 'Reception & Waiting Lobby',
    floorColor: 0xe2e8f0,
    accent: 0x0ea5e9,
  },
  {
    id: 'er',
    floor: 0,
    rect: { minX: -22, maxX: -8, minZ: 6, maxZ: 20 },
    labelAr: 'قسم الطوارئ والفرز',
    labelEn: 'Emergency Department & Triage',
    floorColor: 0xfee2e2,
    accent: 0xdc2626,
  },
  {
    id: 'pharmacy',
    floor: 0,
    rect: { minX: 8, maxX: 22, minZ: 6, maxZ: 20 },
    labelAr: 'صيدلية المستشفى',
    labelEn: 'Hospital Pharmacy',
    floorColor: 0xd1fae5,
    accent: 0x059669,
  },
  {
    id: 'corridor0',
    floor: 0,
    rect: { minX: -3.4, maxX: 3.4, minZ: -16, maxZ: 6 },
    labelAr: 'الممر الرئيسي',
    labelEn: 'Main Corridor',
    floorColor: 0xf1f5f9,
    accent: 0x64748b,
  },
  {
    id: 'lab',
    floor: 0,
    rect: { minX: -22, maxX: -3.4, minZ: -16, maxZ: 4 },
    labelAr: 'المعمل المركزي',
    labelEn: 'Central Laboratory',
    floorColor: 0xede9fe,
    accent: 0x7c3aed,
  },
  {
    id: 'radiology',
    floor: 0,
    rect: { minX: 3.4, maxX: 22, minZ: -16, maxZ: 4 },
    labelAr: 'قسم الأشعة التشخيصية',
    labelEn: 'Diagnostic Radiology',
    floorColor: 0xdbeafe,
    accent: 0x2563eb,
  },
  {
    id: 'corridor1',
    floor: 1,
    rect: { minX: -3.4, maxX: 3.4, minZ: -10, maxZ: 18 },
    labelAr: 'ممر الدور الثاني',
    labelEn: 'Upper Floor Corridor',
    floorColor: 0xf1f5f9,
    accent: 0x64748b,
  },
  {
    id: 'ward101',
    floor: 1,
    rect: { minX: -22, maxX: -3.4, minZ: -10, maxZ: 1 },
    labelAr: 'غرفة 101',
    labelEn: 'Room 101',
    floorColor: 0xe0f2fe,
    accent: 0x0284c7,
  },
  {
    id: 'ward102',
    floor: 1,
    rect: { minX: -22, maxX: -3.4, minZ: 1, maxZ: 12 },
    labelAr: 'غرفة 102',
    labelEn: 'Room 102',
    floorColor: 0xe0f2fe,
    accent: 0x0284c7,
  },
  {
    id: 'ward103',
    floor: 1,
    rect: { minX: 3.4, maxX: 22, minZ: -10, maxZ: 1 },
    labelAr: 'غرفة 103',
    labelEn: 'Room 103',
    floorColor: 0xe0f2fe,
    accent: 0x0284c7,
  },
  {
    id: 'ward104',
    floor: 1,
    rect: { minX: 3.4, maxX: 22, minZ: 1, maxZ: 12 },
    labelAr: 'غرفة 104',
    labelEn: 'Room 104',
    floorColor: 0xe0f2fe,
    accent: 0x0284c7,
  },
];

export const WALLS: WallDef[] = [
  // ---- Ground floor perimeter
  { floor: 0, axis: 'x', at: 20, from: -22, to: 22, gaps: [{ from: -2.8, to: 2.8 }] },
  { floor: 0, axis: 'x', at: -16, from: -22, to: 22 },
  { floor: 0, axis: 'z', at: -22, from: -16, to: 20 },
  { floor: 0, axis: 'z', at: 22, from: -16, to: 20 },
  // ---- Ground floor interior
  { floor: 0, axis: 'z', at: -8, from: 6, to: 20, gaps: [{ from: 11, to: 14 }] },
  { floor: 0, axis: 'z', at: 8, from: 6, to: 20, gaps: [{ from: 11, to: 14 }] },
  { floor: 0, axis: 'x', at: 6, from: -8, to: -3.4 },
  { floor: 0, axis: 'x', at: 6, from: 3.4, to: 8 },
  { floor: 0, axis: 'z', at: -3.4, from: -16, to: 6, gaps: [{ from: -7.5, to: -4.5 }] },
  { floor: 0, axis: 'z', at: 3.4, from: -16, to: 6, gaps: [{ from: -7.5, to: -4.5 }] },
  { floor: 0, axis: 'x', at: 4, from: -22, to: -3.4 },
  { floor: 0, axis: 'x', at: 4, from: 3.4, to: 22 },
  { floor: 0, axis: 'x', at: 6, from: -22, to: -8 },
  { floor: 0, axis: 'x', at: 6, from: 8, to: 22 },
  // ---- Upper floor perimeter
  { floor: 1, axis: 'x', at: 18, from: -22, to: 22 },
  { floor: 1, axis: 'x', at: -16, from: -22, to: 22 },
  { floor: 1, axis: 'z', at: -22, from: -16, to: 18 },
  { floor: 1, axis: 'z', at: 22, from: -16, to: 18 },
  // ---- Upper floor interior (wards open onto the corridor)
  {
    floor: 1,
    axis: 'z',
    at: -3.4,
    from: -10,
    to: 18,
    gaps: [
      { from: -6.5, to: -3.5 },
      { from: 5.5, to: 8.5 },
    ],
  },
  {
    floor: 1,
    axis: 'z',
    at: 3.4,
    from: -10,
    to: 18,
    gaps: [
      { from: -6.5, to: -3.5 },
      { from: 5.5, to: 8.5 },
    ],
  },
  { floor: 1, axis: 'x', at: 1, from: -22, to: -3.4 },
  { floor: 1, axis: 'x', at: 1, from: 3.4, to: 22 },
  { floor: 1, axis: 'x', at: 12, from: -22, to: -3.4 },
  { floor: 1, axis: 'x', at: 12, from: 3.4, to: 22 },
];

// Stairwell: north end of the ground corridor, rising towards -z.
export const STAIRS = {
  well: { minX: -3.2, maxX: 3.2, minZ: -16, maxZ: -10 },
  steps: 12,
  stepDepth: 0.5,
  bottomZ: -10,
  topZ: -16,
  // Zone that triggers a floor change (both floors use the same footprint).
  trigger: { minX: -3.0, maxX: 3.0, minZ: -15.6, maxZ: -9.6 },
  // Where the player is placed after arriving on the other floor.
  arrivalFloor0: { x: 0, z: -8.4 },
  arrivalFloor1: { x: 0, z: -8.4 },
};

export const RECEPTION_DESK = { x: -5.6, z: 15, w: 3.0, d: 3.6 };
export const NURSING_COUNTER = { x: 0, z: 16.6, w: 5.0, d: 1.6 };

export interface InteriorPoint {
  x: number;
  z: number;
  floor: FloorId;
}

// New interior position for every entity that used to live on the outdoor campus.
export const INTERIOR_POINTS: Record<string, InteriorPoint> = {
  // departments (used for the "department" proximity card and the radar dots)
  'dept-hospital': { x: 0, z: 4, floor: 1 },
  'dept-emergency': { x: -15, z: 13, floor: 0 },
  'dept-radiology': { x: 13, z: -6, floor: 0 },
  'dept-lab': { x: -13, z: -6, floor: 0 },
  'dept-pharmacy': { x: 15, z: 13, floor: 0 },
  'dept-reception-plaza': { x: 0, z: 15, floor: 0 },
  // workstations
  'ws-nursing-station': { x: 0, z: 15.4, floor: 1 },
  'ws-triage-desk': { x: -12, z: 12, floor: 0 },
  'ws-treatment-table': { x: -19.5, z: 17.5, floor: 0 },
  'ws-er-supply-cart': { x: -9.6, z: 8.6, floor: 0 },
  'ws-xray-console': { x: 15, z: -5, floor: 0 },
  'ws-lab-analyzer': { x: -15, z: -5, floor: 0 },
  'ws-pharmacy-counter': { x: 13, z: 13, floor: 0 },
  'ws-supply-shelf': { x: 18, z: 16.5, floor: 0 },
  'ws-reception-desk': { x: -5.6, z: 15, floor: 0 },
  // patients
  'patient-triage': { x: -15, z: 16.5, floor: 0 },
  'patient-treatment': { x: -19.5, z: 11, floor: 0 },
  'patient-deterioration': { x: -14, z: 8.5, floor: 0 },
  // Lab and radiology patients belong in their own rooms, not in a ward bed:
  // each point below is clear floor measured against the room's benches, island,
  // shelving, props and the neighbouring bed rows.
  'patient-radiology': { x: 12, z: -2, floor: 0 },
  'patient-lab': { x: -8, z: -1, floor: 0 },
  'patient-fatigue': { x: 12.5, z: -5, floor: 1 },
  // staff
  'staff-charge-nurse': { x: 2.4, z: 15.4, floor: 1 },
  'staff-receptionist': { x: -6.6, z: 15, floor: 0 },
  'staff-er-physician': { x: -11, z: 14.5, floor: 0 },
  'staff-radiologist': { x: 13, z: -7.5, floor: 0 },
  'staff-lab-specialist': { x: -13, z: -7.5, floor: 0 },
  'staff-pharmacist': { x: 11, z: 15, floor: 0 },
  // equipment
  'eq-vitals-kit': { x: -11, z: 11, floor: 0 },
  'eq-xray-request-chart': { x: -13, z: -3.6, floor: 1 },
  'eq-specimen-container': { x: -13, z: -5, floor: 0 },
  'eq-collected-specimen': { x: 15, z: -3.6, floor: 1 },
  'eq-med-amoxicillin-pkg': { x: 16, z: 12, floor: 0 },
  'eq-med-azithromycin-pkg': { x: 16, z: 14, floor: 0 },
  'eq-med-paracetamol-pkg': { x: 18.2, z: 12, floor: 0 },
  'eq-med-nitrofurantoin-pkg': { x: 18.2, z: 14, floor: 0 },
  'eq-sterile-dressing-kit': { x: 18, z: 18, floor: 0 },
  'eq-supply-box': { x: 16, z: 18, floor: 0 },
  'eq-sbar-handover-binder': { x: 2.6, z: 14.4, floor: 1 },
  'eq-stethoscope': { x: -2.2, z: 14.4, floor: 1 },
  'eq-thermometer': { x: -2.2, z: 12.4, floor: 1 },
  'eq-bp-monitor': { x: -13.6, z: 10.6, floor: 0 },
  'eq-pulse-oximeter': { x: 2.2, z: 12.4, floor: 1 },
};

export function interiorPointFor(id: string): InteriorPoint | null {
  return INTERIOR_POINTS[id] || null;
}

export function floorLabel(floor: FloorId, lang: 'ar' | 'en'): string {
  if (lang === 'ar') return floor === 1 ? 'الدور الثاني' : 'الدور الأرضي';
  return floor === 1 ? 'Upper floor' : 'Ground floor';
}


// Which floor a point is on. Used when a saved position is restored so the
// player comes back on the floor they were standing on.
export function floorAtPoint(x: number, z: number): FloorId {
  for (const room of ROOMS) {
    if (room.floor !== 1) continue;
    if (x >= room.rect.minX && x <= room.rect.maxX && z >= room.rect.minZ && z <= room.rect.maxZ) {
      return 1;
    }
  }
  return 0;
}
