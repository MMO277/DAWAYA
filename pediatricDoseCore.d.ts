export declare const round1: (v: number) => number;
export declare const round2: (v: number) => number;
export declare const floorToTenth: (v: number) => number;
export declare function oralDose(input: {
  weightKg: number; mgPerKgPerDay: number; dosesPerDay: number; mgPerMl: number;
  maxSingleMgPerKg?: number; maxMgPerDay?: number;
}): { totalMgPerDay: number; singleMg: number; exactMl: number; syringeMl: number; deliveredMg: number; capped: boolean } | null;
export declare function injectionCheck(input: {
  weightKg: number; prescribedMgPerKg: number; basis: 'perDose' | 'perDay'; dosesPerDay?: number;
  vialMg: number; diluentAddedMl?: number; finalVolumeMl: number;
  maxMgPerKgPerDay?: number; maxMgPerDay?: number; dilutionFinalMl?: number;
}): {
  singleMg: number; totalMgPerDay: number; mgPerKgPerDay: number;
  concentrationMgPerMl: number; drawMl: number; diluentAddedMl: number | null;
  finalVolumeMl: number; displacementMl: number | null;
  dilution: { finalMl: number; concentrationMgPerMl: number; addMl: number } | null;
  warnings: string[];
} | null;
export declare function suppositoryOptions(input: { weightKg: number; targetMgPerKg: number; strengthsMg: number[] }):
  { targetMg: number; options: { strengthMg: number; diffMg: number; diffPct: number }[]; cutAllowed: boolean } | null;
export declare function dropsDose(input: { doseMg: number; mgPerMl: number; dropsPerMl?: number }):
  { ml: number; drops: number | null } | null;
export declare function tabletDose(input: { doseMg: number; tabletMg: number; scored?: boolean }):
  { exactTablets: number; usable: boolean; tablets: number | null } | null;
