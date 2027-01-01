// Pure pediatric dose arithmetic. This module never recommends a dose:
// oral entries come from the curated table, injections verify a dose that
// was already prescribed. All caps are explicit and exceedance is reported,
// never silently rounded away.
const pos = (v) => Number.isFinite(v) && v > 0;
export const round1 = (v) => Math.round(v * 10) / 10;
export const round2 = (v) => Math.round(v * 100) / 100;
// Syringe volume is truncated, never rounded up past the calculated dose.
export const floorToTenth = (v) => Math.floor(v * 10 + 1e-9) / 10;

export function oralDose({ weightKg, mgPerKgPerDay, dosesPerDay, mgPerMl, maxSingleMgPerKg, maxMgPerDay }) {
  if (![weightKg, mgPerKgPerDay, dosesPerDay, mgPerMl].every(pos)) return null;
  let totalMgPerDay = weightKg * mgPerKgPerDay;
  let capped = false;
  if (pos(maxMgPerDay) && totalMgPerDay > maxMgPerDay) { totalMgPerDay = maxMgPerDay; capped = true; }
  let singleMg = totalMgPerDay / dosesPerDay;
  if (pos(maxSingleMgPerKg) && singleMg > weightKg * maxSingleMgPerKg) {
    singleMg = weightKg * maxSingleMgPerKg;
    totalMgPerDay = singleMg * dosesPerDay;
    capped = true;
  }
  const exactMl = singleMg / mgPerMl;
  const syringeMl = floorToTenth(exactMl);
  return {
    totalMgPerDay: round1(totalMgPerDay),
    singleMg: round1(singleMg),
    exactMl: round2(exactMl),
    syringeMl,
    // mg actually delivered by the truncated syringe volume
    deliveredMg: round1(syringeMl * mgPerMl),
    capped,
  };
}

// Injection verification: prescribed dose in, volumes out.
// finalVolumeMl (after powder displacement) is distinct from diluentAddedMl;
// concentration uses the final volume only.
export function injectionCheck({
  weightKg, prescribedMgPerKg, basis, dosesPerDay = 1,
  vialMg, diluentAddedMl, finalVolumeMl,
  maxMgPerKgPerDay, maxMgPerDay, dilutionFinalMl,
}) {
  if (![weightKg, prescribedMgPerKg, vialMg, finalVolumeMl].every(pos)) return null;
  if (basis !== 'perDose' && basis !== 'perDay') return null;
  const doses = basis === 'perDay' ? dosesPerDay : 1;
  if (!pos(doses)) return null;
  const mgPerKgPerDay = basis === 'perDay' ? prescribedMgPerKg : prescribedMgPerKg * dosesPerDay;
  const singleMg = basis === 'perDay'
    ? (weightKg * prescribedMgPerKg) / doses
    : weightKg * prescribedMgPerKg;
  const totalMgPerDay = singleMg * (basis === 'perDay' ? doses : dosesPerDay);
  const concentrationMgPerMl = vialMg / finalVolumeMl;
  const drawMl = singleMg / concentrationMgPerMl;
  const warnings = [];
  if (pos(maxMgPerKgPerDay) && mgPerKgPerDay > maxMgPerKgPerDay) warnings.push('overMgPerKgPerDay');
  if (pos(maxMgPerDay) && totalMgPerDay > maxMgPerDay) warnings.push('overMgPerDay');
  if (drawMl > finalVolumeMl) warnings.push('drawExceedsVial');
  if (pos(diluentAddedMl) && finalVolumeMl < diluentAddedMl) warnings.push('finalLessThanDiluent');
  return {
    singleMg: round1(singleMg),
    totalMgPerDay: round1(totalMgPerDay),
    mgPerKgPerDay: round2(mgPerKgPerDay),
    concentrationMgPerMl: round2(concentrationMgPerMl),
    drawMl: round2(drawMl),
    diluentAddedMl: pos(diluentAddedMl) ? diluentAddedMl : null,
    finalVolumeMl,
    displacementMl: pos(diluentAddedMl) ? round2(finalVolumeMl - diluentAddedMl) : null,
    dilution: pos(dilutionFinalMl)
      ? { finalMl: dilutionFinalMl, concentrationMgPerMl: round2(singleMg / dilutionFinalMl), addMl: round2(Math.max(0, dilutionFinalMl - drawMl)) }
      : null,
    warnings,
  };
}

export function suppositoryOptions({ weightKg, targetMgPerKg, strengthsMg }) {
  if (!pos(weightKg) || !pos(targetMgPerKg) || !Array.isArray(strengthsMg)) return null;
  const targetMg = weightKg * targetMgPerKg;
  const options = strengthsMg.filter(pos).sort((a, b) => a - b).map((strengthMg) => ({
    strengthMg,
    diffMg: round1(strengthMg - targetMg),
    diffPct: Math.round(((strengthMg - targetMg) / targetMg) * 100),
  }));
  return { targetMg: round1(targetMg), options, cutAllowed: false };
}

export function dropsDose({ doseMg, mgPerMl, dropsPerMl }) {
  if (!pos(doseMg) || !pos(mgPerMl)) return null;
  const ml = doseMg / mgPerMl;
  return {
    ml: round2(ml),
    // Only when the product's own leaflet states drops/mL for its dropper.
    drops: pos(dropsPerMl) ? Math.round(ml * dropsPerMl) : null,
  };
}

export function tabletDose({ doseMg, tabletMg, scored }) {
  if (!pos(doseMg) || !pos(tabletMg)) return null;
  const exact = doseMg / tabletMg;
  const whole = Number.isInteger(Math.round(exact * 100) / 100) && Math.abs(exact - Math.round(exact)) < 1e-9;
  const half = Boolean(scored) && Math.abs(exact * 2 - Math.round(exact * 2)) < 1e-9;
  return { exactTablets: round2(exact), usable: whole || half, tablets: whole || half ? exact : null };
}
