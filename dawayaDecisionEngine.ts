/**
 * DAWAYA Core — Deterministic Pharmaceutical Decision Intelligence Engine (`dawayaDecisionEngine.ts`)
 *
 * Pure mathematical Operations Research & Optimization solvers running 100% locally on-device:
 * - ZERO Firebase Firestore reads/writes
 * - ZERO external Generative AI API calls or probabilistic guesswork
 * - Deterministic, explainable, priority-ranked operational decisions across:
 *   1. Patient Prescription Budget Solver (Exact Bioequivalent Cost-Minimization)
 *   2. Pharmacy Priority Deficit, Reorder Knapsack, Dead-Stock & FEFO Expiry Rescue Solver
 *   3. Contracted Drug Warehouse Best-Supplier Matcher (Discount + Delivery Speed + Availability)
 *   4. Courier & Warehouse GPS Route Optimizer (Nearest-Neighbor + 2-Opt TSP)
 *   5. Multi-Criteria Best Pharmacy Matcher for Patient Cart
 */

import {
  DawayaCompactIndexItem,
  getDawayaClassifiedAlternatives,
} from './dawayaDrugDatabaseService';
import {
  DawayaCommerceOrder,
  DawayaCommerceState,
  DrugWarehouse,
  LostDemandEntry,
  PharmacyMedStock,
  WarehouseCatalogItem,
} from './dawayaCommerceStore';

/* ============================================================================
 * 1. PATIENT PRESCRIPTION BUDGET SOLVER
 * ============================================================================ */

const NTI_KEYWORDS = [
  'warfarin',
  'levothyroxine',
  'eltroxin',
  'euthyrox',
  'digoxin',
  'lanoxin',
  'carbamazepine',
  'tegretol',
  'phenytoin',
  'epanutin',
  'lithium',
  'priadel',
  'theophylline',
  'valpro',
  'depakine',
  'lamotrigine',
  'cyclosporine',
  'tacrolimus',
  'insulin',
];

export function isNarrowTherapeuticIndex(item: DawayaCompactIndexItem): boolean {
  const hay = `${item.n || ''} ${item.a || ''} ${item.g || ''}`.toLowerCase();
  return NTI_KEYWORDS.some((kw) => hay.includes(kw));
}

export interface RxBudgetInputLine {
  item: DawayaCompactIndexItem;
  qty: number;
}

export interface RxBudgetSolvedLine {
  original: DawayaCompactIndexItem;
  qty: number;
  originalUnitPrice: number;
  selected: DawayaCompactIndexItem;
  selectedUnitPrice: number;
  switched: boolean;
  savedEgp: number;
  isNtiSensitive: boolean;
  reasonAr: string;
  availableEquivalentsCount: number;
}

export interface RxBudgetSolverResult {
  budgetEgp: number;
  originalTotalEgp: number;
  optimizedTotalEgp: number;
  totalSavedEgp: number;
  savedPct: number;
  fitsBudget: boolean;
  remainingBudgetEgp: number;
  shortfallEgp: number;
  lines: RxBudgetSolvedLine[];
  hasNtiWarning: boolean;
  summaryAr: string;
}

export function solvePrescriptionBudget(
  inputLines: RxBudgetInputLine[],
  budgetEgp: number
): RxBudgetSolverResult {
  const safeBudget = Math.max(0, Number(budgetEgp) || 0);
  const cleanLines = (inputLines || []).filter((l) => l && l.item && l.qty > 0);

  // Step 1: Collect strictly bioequivalent cheaper candidates for every Rx line
  const candidates = cleanLines.map((line) => {
    const origPrice = Number(line.item.p) > 0 ? Number(line.item.p) : 0;
    const nti = isNarrowTherapeuticIndex(line.item);
    const classified = getDawayaClassifiedAlternatives(line.item, 24);
    const cheaperExact = (classified.exactEquivalents || [])
      .filter((alt) => Number(alt.p) > 0 && (origPrice === 0 || Number(alt.p) < origPrice))
      .sort((a, b) => Number(a.p) - Number(b.p));

    const bestCheaper = cheaperExact[0] || null;
    const maxPotentialSave =
      bestCheaper && origPrice > 0
        ? Math.max(0, (origPrice - Number(bestCheaper.p)) * line.qty)
        : 0;

    return {
      line,
      origPrice,
      nti,
      cheaperExact,
      bestCheaper,
      maxPotentialSave,
      chosen: line.item,
      chosenPrice: origPrice,
    };
  });

  const originalTotalEgp = Math.round(
    candidates.reduce((sum, c) => sum + c.origPrice * c.line.qty, 0) * 100
  ) / 100;

  let currentTotal = originalTotalEgp;

  // Step 2: Deterministic greedy optimization — switch non-NTI items with highest savings first
  // If budget === 0, optimize for maximum possible safe savings across all non-NTI items.
  // If budget > 0 and originalTotal > budget, switch highest-saving exact bioequivalents until <= budget.
  const needSavings = safeBudget === 0 || currentTotal > safeBudget;
  if (needSavings) {
    const ordered = [...candidates].sort((a, b) => {
      if (a.nti !== b.nti) return a.nti ? 1 : -1; // Protect NTI drugs first
      return b.maxPotentialSave - a.maxPotentialSave;
    });

    for (const c of ordered) {
      if (safeBudget > 0 && currentTotal <= safeBudget) break;
      if (!c.bestCheaper || c.maxPotentialSave <= 0) continue;
      // Never auto-switch NTI drugs unless user explicitly has a budget deficit that cannot be met otherwise
      if (c.nti && safeBudget === 0) continue;
      c.chosen = c.bestCheaper;
      c.chosenPrice = Number(c.bestCheaper.p);
      currentTotal = Math.max(0, Math.round((currentTotal - c.maxPotentialSave) * 100) / 100);
    }
  }

  const lines: RxBudgetSolvedLine[] = candidates.map((c) => {
    const switched = c.chosen.i !== c.line.item.i;
    const savedEgp = switched
      ? Math.max(0, Math.round((c.origPrice - c.chosenPrice) * c.line.qty * 100) / 100)
      : 0;

    let reasonAr = 'تم الإبقاء على الصنف الأصلي (السعر مناسب ضمن الميزانية).';
    if (switched) {
      reasonAr = c.nti
        ? `مثيل اقتصادي بنفس المادة الفعالة والتركيز (يوفر ${savedEgp} ج.م) — صنف حساس: يلزم موافقة الطبيب أو الصيدلي قبل التبديل.`
        : `مثيل مصري مطابق تماماً في المادة الفعالة والتركيز والشكل الدوائي — يوفر ${savedEgp} ج.م.`;
    } else if (c.nti && c.bestCheaper) {
      reasonAr = 'تم الحفاظ على الصنف الأصلي لأنه من أدوية النطاق العلاجي الدقيق (يُفضّل عدم التبديل دون الطبيب).';
    } else if (!c.bestCheaper && c.origPrice > 0) {
      reasonAr = 'لا يوجد مثيل مسجّل أرخص بنفس التركيز والشكل الدوائي حالياً.';
    }

    return {
      original: c.line.item,
      qty: c.line.qty,
      originalUnitPrice: c.origPrice,
      selected: c.chosen,
      selectedUnitPrice: c.chosenPrice,
      switched,
      savedEgp,
      isNtiSensitive: c.nti,
      reasonAr,
      availableEquivalentsCount: c.cheaperExact.length,
    };
  });

  const optimizedTotalEgp = Math.round(
    lines.reduce((s, l) => s + l.selectedUnitPrice * l.qty, 0) * 100
  ) / 100;
  const totalSavedEgp = Math.max(0, Math.round((originalTotalEgp - optimizedTotalEgp) * 100) / 100);
  const savedPct = originalTotalEgp > 0 ? Math.round((totalSavedEgp / originalTotalEgp) * 100) : 0;
  const fitsBudget = safeBudget === 0 ? true : optimizedTotalEgp <= safeBudget;
  const remainingBudgetEgp = safeBudget > 0 ? Math.max(0, Math.round((safeBudget - optimizedTotalEgp) * 100) / 100) : 0;
  const shortfallEgp = safeBudget > 0 ? Math.max(0, Math.round((optimizedTotalEgp - safeBudget) * 100) / 100) : 0;
  const hasNtiWarning = lines.some((l) => l.isNtiSensitive && l.switched);

  let summaryAr = '';
  if (lines.length === 0) {
    summaryAr = 'أضف أصناف الروشتة أولاً ليحسب لك المحرك أمثل توليفة اقتصادية.';
  } else if (safeBudget > 0 && fitsBudget && totalSavedEgp > 0) {
    summaryAr = `تم ضبط الروشتة داخل ميزانيتك (${safeBudget} ج.م) بتوفير ${totalSavedEgp} ج.م (${savedPct}%) مع الحفاظ على نفس المادة الفعالة والتركيز.`;
  } else if (safeBudget > 0 && fitsBudget && totalSavedEgp === 0) {
    summaryAr = `الروشتة الأصلية (${originalTotalEgp} ج.م) تناسب ميزانيتك بالفعل دون الحاجة لتبديل أي صنف.`;
  } else if (safeBudget > 0 && !fitsBudget) {
    summaryAr = `تم الوصول لأقل تكلفة ممكنة (${optimizedTotalEgp} ج.م بتوفير ${totalSavedEgp} ج.م) — يتبقى فرق ${shortfallEgp} ج.م، ويمكنك طلب شريط واحد بدل علبة كاملة لتقليل التكلفة.`;
  } else {
    summaryAr = `أقل تكلفة آمنة للروشتة هي ${optimizedTotalEgp} ج.م بتوفير ${totalSavedEgp} ج.م (${savedPct}%).`;
  }

  return {
    budgetEgp: safeBudget,
    originalTotalEgp,
    optimizedTotalEgp,
    totalSavedEgp,
    savedPct,
    fitsBudget,
    remainingBudgetEgp,
    shortfallEgp,
    lines,
    hasNtiWarning,
    summaryAr,
  };
}

/* ============================================================================
 * 2. PHARMACY PRIORITY DEFICIT, KNAPSACK REORDER, FEFO & WAREHOUSE MATCHER
 * ============================================================================ */

export type DecisionSeverity = 'critical' | 'high' | 'medium' | 'expiry_risk' | 'dead_stock';

export interface WarehouseOfferMatch {
  warehouseId: string;
  warehouseName: string;
  discountPct: number;
  deliveryHours: number;
  netUnitCostEgp: number;
  totalNetCostEgp: number;
  availableBoxes: number;
  minOrderEgp: number;
  score: number;
}

export interface PharmacyDecisionCard {
  rank: number;
  medId: string;
  medName: string;
  severity: DecisionSeverity;
  priorityScore: number;
  currentBoxes: number;
  minShelfBoxes: number;
  dailyVelocity: number;
  daysOfSupply: number;
  lostDemandCount: number;
  recommendedOrderBoxes: number;
  estimatedNetCostEgp: number;
  freedCashEgp: number;
  daysToExpiry: number | null;
  bestWarehouse: WarehouseOfferMatch | null;
  headlineAr: string;
  primaryActionAr: string;
  secondaryActionAr: string;
  reasonBreakdownAr: string;
}

export interface PharmacyDecisionReport {
  pharmacyId: string;
  budgetEgp: number;
  allocatedBudgetEgp: number;
  remainingBudgetEgp: number;
  totalFreedCashEgp: number;
  criticalDeficitsCount: number;
  expiryRiskCount: number;
  deadStockCount: number;
  decisions: PharmacyDecisionCard[];
  computedInMs: number;
}

function estimateDaysUntilExpiry(expiryDate?: string, now = Date.now()): number | null {
  if (!expiryDate) return null;
  const parsed = Date.parse(expiryDate);
  if (Number.isNaN(parsed)) return null;
  return Math.ceil((parsed - now) / (24 * 60 * 60 * 1000));
}

export function matchBestWarehouseForMed(
  warehouses: DrugWarehouse[],
  medId: string,
  medName: string,
  retailBoxPrice: number,
  neededBoxes: number
): WarehouseOfferMatch | null {
  const activeWhs = (warehouses || []).filter((w) => w && w.active);
  if (activeWhs.length === 0 || neededBoxes <= 0) return null;

  const normName = (medName || '').toLowerCase().trim();
  const offers: WarehouseOfferMatch[] = [];

  for (const wh of activeWhs) {
    const item: WarehouseCatalogItem | undefined = (wh.catalog || []).find(
      (c) =>
        c.medId === medId ||
        (normName && (c.medName || '').toLowerCase().trim() === normName)
    );
    const discountPct = item ? item.discountPct : wh.defaultDiscountPct;
    const availBoxes = item ? item.availableBoxes : 999;
    if (availBoxes <= 0) continue;

    const basePrice = item && item.publicPriceEgp > 0 ? item.publicPriceEgp : Math.max(10, retailBoxPrice);
    const netUnit = Math.round(basePrice * (1 - Math.min(60, Math.max(0, discountPct)) / 100) * 100) / 100;
    const deliveryHrs = Math.max(1, Number(wh.deliveryHours) || 6);
    // Deterministic multi-objective score: higher discount + faster delivery + full stock coverage
    const coverageRatio = Math.min(1, availBoxes / neededBoxes);
    const score = Math.round((discountPct * 3.2 + (24 / deliveryHrs) * 4 + coverageRatio * 30) * 10) / 10;

    offers.push({
      warehouseId: wh.id,
      warehouseName: wh.name,
      discountPct,
      deliveryHours: deliveryHrs,
      netUnitCostEgp: netUnit,
      totalNetCostEgp: Math.round(netUnit * neededBoxes * 100) / 100,
      availableBoxes: availBoxes,
      minOrderEgp: wh.minOrderEgp || 0,
      score,
    });
  }

  offers.sort((a, b) => b.score - a.score);
  return offers[0] || null;
}

export function solvePharmacyOperationalDecisions(params: {
  state: DawayaCommerceState;
  pharmacyId: string;
  budgetEgp: number;
  medNameById?: Record<string, { name: string; price: number }>;
}): PharmacyDecisionReport {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const { state, pharmacyId, budgetEgp, medNameById = {} } = params;
  const safeBudget = Math.max(0, Number(budgetEgp) || 0);
  const now = Date.now();

  const phInv: Record<string, PharmacyMedStock> = (state.inventories && state.inventories[pharmacyId]) || {};
  const phRules = (state.unitRules && state.unitRules[pharmacyId]) || {};
  const phLost: LostDemandEntry[] = (state.lostDemands || []).filter((l) => l && l.pharmacyId === pharmacyId);
  const warehouses: DrugWarehouse[] = state.warehouses || [];

  // Map lost demand counts per medId (last 14 days)
  const lostByMed = new Map<string, { count: number; name: string }>();
  for (const ld of phLost) {
    if (now - (ld.timestamp || now) > 14 * 24 * 60 * 60 * 1000) continue;
    const prev = lostByMed.get(ld.medId) || { count: 0, name: ld.medName };
    lostByMed.set(ld.medId, { count: prev.count + (ld.qty || 1), name: prev.name || ld.medName });
  }

  // Union of all tracked inventory medIds + any medIds with lost demand
  const allMedIds = new Set<string>([...Object.keys(phInv), ...Array.from(lostByMed.keys())]);

  interface RawCandidate {
    medId: string;
    medName: string;
    severity: DecisionSeverity;
    priorityScore: number;
    currentBoxes: number;
    minShelfBoxes: number;
    dailyVelocity: number;
    daysOfSupply: number;
    lostDemandCount: number;
    idealOrderBoxes: number;
    retailBoxPrice: number;
    unitCostEgp: number;
    daysToExpiry: number | null;
    freedCashEgp: number;
    bestWarehouse: WarehouseOfferMatch | null;
  }

  const rawList: RawCandidate[] = [];

  allMedIds.forEach((medId) => {
    const stock = phInv[medId] || { shelfUnits: 0, warehouseBoxes: 0, outOfStock: true };
    const rule = phRules[medId];
    const tabsPerBox = Math.max(1, (rule?.stripsPerBox || 2) * (rule?.tabsPerStrip || 10));
    const shelfBoxes = Math.round(((stock.shelfUnits || 0) / tabsPerBox) * 10) / 10;
    const currentBoxes = Math.max(0, Math.round((shelfBoxes + (stock.warehouseBoxes || 0)) * 10) / 10);

    const meta = medNameById[medId];
    const lostEntry = lostByMed.get(medId);
    const medName = meta?.name || lostEntry?.name || medId;
    const retailBoxPrice = Math.max(10, Number(rule?.boxPrice) || Number(meta?.price) || 65);
    const unitCostEgp = Math.max(5, Number(stock.costPrice) || Math.round(retailBoxPrice * 0.78 * 100) / 100);
    const minShelfBoxes = Math.max(1, Number(stock.minShelfBoxes) || 5);
    const lostDemandCount = lostEntry?.count || 0;
    const dailyVelocity = Math.max(
      0,
      Number(stock.dailyVelocity) || (lostDemandCount > 0 ? Math.max(1, lostDemandCount / 3) : 0.6)
    );
    const daysOfSupply = dailyVelocity > 0 ? Math.round((currentBoxes / dailyVelocity) * 10) / 10 : 999;
    const daysToExpiry = estimateDaysUntilExpiry(stock.expiryDate, now);

    const daysSinceLastSale = stock.lastSoldAt
      ? Math.floor((now - stock.lastSoldAt) / (24 * 60 * 60 * 1000))
      : 0;

    // Case A: Expiry Risk (FEFO) — expires within 90 days and still has stock
    if (daysToExpiry !== null && daysToExpiry <= 90 && currentBoxes > 0) {
      const urgency = daysToExpiry <= 30 ? 96 : daysToExpiry <= 60 ? 84 : 72;
      const freedCash = Math.round(currentBoxes * unitCostEgp);
      rawList.push({
        medId,
        medName,
        severity: 'expiry_risk',
        priorityScore: urgency,
        currentBoxes,
        minShelfBoxes,
        dailyVelocity,
        daysOfSupply,
        lostDemandCount,
        idealOrderBoxes: 0,
        retailBoxPrice,
        unitCostEgp,
        daysToExpiry,
        freedCashEgp: freedCash,
        bestWarehouse: null,
      });
      return;
    }

    // Case B: Dead Stock — overstocked (> 2.5x minShelf or > 45 days supply) & slow velocity / stale
    if (
      currentBoxes >= Math.max(6, minShelfBoxes * 2) &&
      (daysOfSupply > 45 || daysSinceLastSale >= 30) &&
      lostDemandCount === 0
    ) {
      const excessBoxes = Math.max(1, Math.floor(currentBoxes - minShelfBoxes));
      const freedCash = Math.round(excessBoxes * unitCostEgp);
      rawList.push({
        medId,
        medName,
        severity: 'dead_stock',
        priorityScore: 55 + Math.min(20, Math.round(freedCash / 200)),
        currentBoxes,
        minShelfBoxes,
        dailyVelocity,
        daysOfSupply,
        lostDemandCount: 0,
        idealOrderBoxes: 0,
        retailBoxPrice,
        unitCostEgp,
        daysToExpiry,
        freedCashEgp: freedCash,
        bestWarehouse: null,
      });
      return;
    }

    // Case C: Deficit / Reorder Needed (critical or high or medium)
    const targetStock = Math.ceil(Math.max(minShelfBoxes * 1.5, dailyVelocity * 10 + lostDemandCount * 1.5));
    const deficit = Math.max(0, Math.ceil(targetStock - currentBoxes));
    if (deficit > 0 || stock.outOfStock || lostDemandCount > 0) {
      const orderBoxes = Math.max(2, deficit);
      let severity: DecisionSeverity = 'medium';
      if (currentBoxes <= 1 || stock.outOfStock || daysOfSupply <= 2 || lostDemandCount >= 2) {
        severity = 'critical';
      } else if (currentBoxes <= minShelfBoxes || daysOfSupply <= 5 || lostDemandCount >= 1) {
        severity = 'high';
      }
      const baseScore = severity === 'critical' ? 90 : severity === 'high' ? 75 : 58;
      const priorityScore = Math.min(
        100,
        Math.round(baseScore + Math.min(10, lostDemandCount * 4 + dailyVelocity * 1.5))
      );
      const bestWh = matchBestWarehouseForMed(warehouses, medId, medName, retailBoxPrice, orderBoxes);

      rawList.push({
        medId,
        medName,
        severity,
        priorityScore,
        currentBoxes,
        minShelfBoxes,
        dailyVelocity,
        daysOfSupply,
        lostDemandCount,
        idealOrderBoxes: orderBoxes,
        retailBoxPrice,
        unitCostEgp: bestWh ? bestWh.netUnitCostEgp : unitCostEgp,
        daysToExpiry,
        freedCashEgp: 0,
        bestWarehouse: bestWh,
      });
    }
  });

  // Sort strictly by deterministic priorityScore descending
  rawList.sort((a, b) => b.priorityScore - a.priorityScore);

  // Knapsack / Budget Allocation across Reorder items in strict priority order
  let remainingBudget = safeBudget;
  let allocatedBudget = 0;

  const decisions: PharmacyDecisionCard[] = rawList.map((c, idx) => {
    let recBoxes = 0;
    let estCost = 0;

    if (c.idealOrderBoxes > 0) {
      if (safeBudget <= 0) {
        recBoxes = c.idealOrderBoxes;
        estCost = Math.round(recBoxes * c.unitCostEgp * 100) / 100;
      } else if (remainingBudget >= c.unitCostEgp) {
        const affordable = Math.floor(remainingBudget / c.unitCostEgp);
        recBoxes = Math.min(c.idealOrderBoxes, affordable);
        estCost = Math.round(recBoxes * c.unitCostEgp * 100) / 100;
        remainingBudget = Math.max(0, Math.round((remainingBudget - estCost) * 100) / 100);
        allocatedBudget = Math.round((allocatedBudget + estCost) * 100) / 100;
      }
    }

    const whUpdated =
      recBoxes > 0 && c.bestWarehouse
        ? {
            ...c.bestWarehouse,
            totalNetCostEgp: Math.round(c.bestWarehouse.netUnitCostEgp * recBoxes * 100) / 100,
          }
        : c.bestWarehouse;

    let headlineAr = '';
    let primaryActionAr = '';
    let secondaryActionAr = '';
    let reasonBreakdownAr = '';

    if (c.severity === 'expiry_risk') {
      const disc = c.daysToExpiry !== null && c.daysToExpiry <= 30 ? 25 : 15;
      headlineAr = `إنقاذ صلاحية: ${c.medName} (متبقي ${c.daysToExpiry} يوم • ${c.currentBoxes} علبة)`;
      primaryActionAr = `تفعيل صرف FEFO أولاً + خصم سريع ${disc}% أو تبديل مع صيدلية شريكة لإنقاذ ${c.freedCashEgp} ج.م.`;
      secondaryActionAr = 'إيقاف أي طلبيات شراء جديدة لهذا الصنف حتى تصريف التشغيلة الحالية.';
      reasonBreakdownAr = `الصنف يقترب من تاريخ الانتهاء خلال ${c.daysToExpiry} يوماً وقيمة المخزون المعرض للخسارة ${c.freedCashEgp} ج.م.`;
    } else if (c.severity === 'dead_stock') {
      headlineAr = `تجميد شراء راكد: ${c.medName} (مخزون يكفي ${Math.min(99, Math.round(c.daysOfSupply))} يوم)`;
      primaryActionAr = `لا تطلب الآن — وفّر ${c.freedCashEgp} ج.م سيولة ووجّهها للنواقص الحرجة.`;
      secondaryActionAr = 'اقترح تبديل الفائض مع صيدلية قريبة أو تقديم عرض ترويجي خفيف.';
      reasonBreakdownAr = `الرصيد الحالي (${c.currentBoxes} علبة) يتجاوز ضعف الحد الأدنى مع معدل سحب بطيء.`;
    } else {
      const urgLabel = c.severity === 'critical' ? 'عجز حرج' : c.severity === 'high' ? 'نقص وشيك' : 'إعادة تعبئة متوازنة';
      headlineAr = `${urgLabel}: ${c.medName} (متبقي ${c.currentBoxes} علبة)`;
      if (recBoxes > 0 && whUpdated) {
        primaryActionAr = `اطلب ${recBoxes} علبة من ${whUpdated.warehouseName} (خصم ${whUpdated.discountPct}% • توصيل خلال ${whUpdated.deliveryHours} ساعات • صافي ${whUpdated.totalNetCostEgp} ج.م).`;
      } else if (recBoxes > 0) {
        primaryActionAr = `اطلب ${recBoxes} علبة فورًا (التكلفة التقديرية ${estCost} ج.م).`;
      } else {
        primaryActionAr = `تجاوز سقف الميزانية الحالية — ارفع الميزانية بـ ${Math.round(c.idealOrderBoxes * c.unitCostEgp)} ج.م لتغطية هذا الصنف.`;
      }
      secondaryActionAr =
        c.lostDemandCount > 0
          ? `تم تسجيل ${c.lostDemandCount} طلب مفقود من مرضى مؤخراً — فعّل اقتراح المثيل المتوفر بالصيدلية حتى وصول الطلبية.`
          : 'اعرض المثيل المطابق في المادة الفعالة للمرضى لحين استلام الطلبية.';
      reasonBreakdownAr = `معدل السحب ~${c.dailyVelocity.toFixed(1)} علبة/يوم • يكفي ${c.daysOfSupply < 100 ? `${c.daysOfSupply} يوم` : 'فترة قصيرة'}${c.lostDemandCount > 0 ? ` • ${c.lostDemandCount} طلبات مفقودة` : ''}.`;
    }

    return {
      rank: idx + 1,
      medId: c.medId,
      medName: c.medName,
      severity: c.severity,
      priorityScore: c.priorityScore,
      currentBoxes: c.currentBoxes,
      minShelfBoxes: c.minShelfBoxes,
      dailyVelocity: c.dailyVelocity,
      daysOfSupply: c.daysOfSupply,
      lostDemandCount: c.lostDemandCount,
      recommendedOrderBoxes: recBoxes,
      estimatedNetCostEgp: estCost,
      freedCashEgp: c.freedCashEgp,
      daysToExpiry: c.daysToExpiry,
      bestWarehouse: whUpdated,
      headlineAr,
      primaryActionAr,
      secondaryActionAr,
      reasonBreakdownAr,
    };
  });

  const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();

  return {
    pharmacyId,
    budgetEgp: safeBudget,
    allocatedBudgetEgp: allocatedBudget,
    remainingBudgetEgp: safeBudget > 0 ? remainingBudget : 0,
    totalFreedCashEgp: decisions.reduce((s, d) => s + d.freedCashEgp, 0),
    criticalDeficitsCount: decisions.filter((d) => d.severity === 'critical' || d.severity === 'high').length,
    expiryRiskCount: decisions.filter((d) => d.severity === 'expiry_risk').length,
    deadStockCount: decisions.filter((d) => d.severity === 'dead_stock').length,
    decisions,
    computedInMs: Math.max(1, Math.round(t1 - t0)),
  };
}

/* ============================================================================
 * 3. COURIER & WAREHOUSE GPS ROUTE SOLVER (NEAREST-NEIGHBOR + 2-OPT)
 * ============================================================================ */

export interface RouteStop {
  orderId: string;
  label: string;
  address: string;
  phone: string;
  lat: number | null;
  lng: number | null;
  legDistanceKm: number;
}

export interface CourierRouteSolution {
  orderedStops: RouteStop[];
  optimizedDistanceKm: number;
  naiveDistanceKm: number;
  savedDistanceKm: number;
  savedMinutes: number;
  hasGpsData: boolean;
}

function parseGpsString(gps?: string): { lat: number; lng: number } | null {
  if (!gps) return null;
  const parts = String(gps)
    .split(/[,;\s]+/)
    .map((p) => Number(p.trim()))
    .filter((n) => Number.isFinite(n));
  if (parts.length >= 2 && Math.abs(parts[0]) <= 90 && Math.abs(parts[1]) <= 180) {
    return { lat: parts[0], lng: parts[1] };
  }
  return null;
}

function haversineKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const h =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((a.lat * Math.PI) / 180) *
      Math.cos((b.lat * Math.PI) / 180) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  return R * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

export function solveCourierOptimalRoute(
  orders: DawayaCommerceOrder[],
  startGps?: { lat: number; lng: number } | null
): CourierRouteSolution {
  const active = (orders || []).filter(
    (o) => o && (o.status === 'ready' || o.status === 'partial_ready' || o.status === 'picked_up')
  );
  if (active.length === 0) {
    return {
      orderedStops: [],
      optimizedDistanceKm: 0,
      naiveDistanceKm: 0,
      savedDistanceKm: 0,
      savedMinutes: 0,
      hasGpsData: false,
    };
  }

  const parsed = active.map((o) => ({
    order: o,
    coords: parseGpsString(o.savedGps),
  }));

  const withGps = parsed.filter((p) => p.coords !== null) as Array<{
    order: DawayaCommerceOrder;
    coords: { lat: number; lng: number };
  }>;
  const withoutGps = parsed.filter((p) => p.coords === null);

  if (withGps.length < 2) {
    return {
      orderedStops: active.map((o) => {
        const c = parseGpsString(o.savedGps);
        return {
          orderId: o.id,
          label: `${o.patientName} (${o.id})`,
          address: o.savedAddress,
          phone: o.savedPhone,
          lat: c?.lat ?? null,
          lng: c?.lng ?? null,
          legDistanceKm: 0,
        };
      }),
      optimizedDistanceKm: 0,
      naiveDistanceKm: 0,
      savedDistanceKm: 0,
      savedMinutes: 0,
      hasGpsData: withGps.length > 0,
    };
  }

  const origin = startGps || withGps[0].coords;

  const pathDist = (seq: typeof withGps): number => {
    let total = 0;
    let cur = origin;
    for (const s of seq) {
      total += haversineKm(cur, s.coords);
      cur = s.coords;
    }
    return total;
  };

  const naiveDist = pathDist(withGps);

  // Nearest-neighbor construction
  const unvisited = [...withGps];
  const route: typeof withGps = [];
  let cur = origin;
  while (unvisited.length > 0) {
    let bestIdx = 0;
    let bestD = Infinity;
    for (let i = 0; i < unvisited.length; i++) {
      const d = haversineKm(cur, unvisited[i].coords);
      if (d < bestD) {
        bestD = d;
        bestIdx = i;
      }
    }
    const next = unvisited.splice(bestIdx, 1)[0];
    route.push(next);
    cur = next.coords;
  }

  // 2-opt deterministic improvement
  let improved = true;
  let guard = 0;
  while (improved && guard < 40) {
    improved = false;
    guard++;
    for (let i = 0; i < route.length - 1; i++) {
      for (let k = i + 1; k < route.length; k++) {
        const candidate = [
          ...route.slice(0, i),
          ...route.slice(i, k + 1).reverse(),
          ...route.slice(k + 1),
        ];
        if (pathDist(candidate) + 0.01 < pathDist(route)) {
          route.splice(0, route.length, ...candidate);
          improved = true;
        }
      }
    }
  }

  const optDist = pathDist(route);
  const savedKm = Math.max(0, Math.round((naiveDist - optDist) * 10) / 10);
  // Average urban Egyptian courier speed ~22 km/h => ~2.7 min/km
  const savedMinutes = Math.round(savedKm * 2.7);

  let prevPt = origin;
  const stops: RouteStop[] = route.map((r) => {
    const leg = Math.round(haversineKm(prevPt, r.coords) * 10) / 10;
    prevPt = r.coords;
    return {
      orderId: r.order.id,
      label: `${r.order.patientName} (${r.order.id})`,
      address: r.order.savedAddress,
      phone: r.order.savedPhone,
      lat: r.coords.lat,
      lng: r.coords.lng,
      legDistanceKm: leg,
    };
  });

  withoutGps.forEach((w) => {
    stops.push({
      orderId: w.order.id,
      label: `${w.order.patientName} (${w.order.id})`,
      address: w.order.savedAddress,
      phone: w.order.savedPhone,
      lat: null,
      lng: null,
      legDistanceKm: 0,
    });
  });

  return {
    orderedStops: stops,
    optimizedDistanceKm: Math.round(optDist * 10) / 10,
    naiveDistanceKm: Math.round(naiveDist * 10) / 10,
    savedDistanceKm: savedKm,
    savedMinutes,
    hasGpsData: true,
  };
}
