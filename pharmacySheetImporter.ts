/**
 * DAWAYA Core — Zero-Dependency Local Excel (.xlsx) & CSV/TSV Importer (`pharmacySheetImporter.ts`)
 *
 * Unpacks and parses pharmacy & drug-warehouse spreadsheets 100% locally inside the browser:
 * - ZERO server uploads, ZERO Firebase reads, ZERO external npm dependencies
 * - Supports `.xlsx` (native ZIP + DecompressionStream('deflate-raw') + XML) and `.csv`/`.tsv`/`.txt`
 * - Auto-detects UTF-8 vs Windows-1256 (Arabic Excel CSV) and auto-maps Arabic & English column headers
 */

export interface ParsedSheetRow {
  medName: string;
  barcode: string;
  qty: number;
  expiryDate: string;
  costPrice: number;
  publicPrice: number;
  discountPct: number;
  minShelfBoxes: number;
  dailyVelocity: number;
}

const HEADER_ALIASES: Record<keyof ParsedSheetRow, string[]> = {
  medName: ['اسم الدواء', 'الدواء', 'الصنف', 'اسم الصنف', 'name', 'drug', 'medicine', 'product', 'item', 'trade'],
  barcode: ['الباركود', 'باركود', 'كود', 'barcode', 'ean', 'code', 'sku'],
  qty: ['الكمية', 'كمية', 'الرصيد', 'رصيد', 'عدد', 'علب', 'qty', 'quantity', 'stock', 'boxes', 'count'],
  expiryDate: ['الصلاحية', 'تاريخ الصلاحية', 'انتهاء', 'تاريخ الانتهاء', 'expiry', 'exp', 'expire', 'expiration'],
  costPrice: ['سعر الشراء', 'التكلفة', 'تكلفة', 'صافي', 'cost', 'buy', 'net', 'wholesale'],
  publicPrice: ['سعر البيع', 'سعر الجمهور', 'السعر', 'سعر', 'price', 'retail', 'public', 'mrp'],
  discountPct: ['الخصم', 'نسبة الخصم', 'خصم', 'discount', 'disc', '%'],
  minShelfBoxes: ['الحد الأدنى', 'حد أدنى', 'حد الطلب', 'min', 'minimum', 'reorder', 'threshold'],
  dailyVelocity: ['السحب اليومي', 'معدل السحب', 'مبيعات يومية', 'velocity', 'daily', 'rate'],
};

function normalizeHeader(h: string): string {
  return String(h || '')
    .replace(/^\uFEFF/, '')
    .trim()
    .toLowerCase()
    .replace(/[_\-\s]+/g, ' ');
}

function mapColumns(headers: string[]): Partial<Record<keyof ParsedSheetRow, number>> {
  const map: Partial<Record<keyof ParsedSheetRow, number>> = {};
  headers.forEach((raw, idx) => {
    const h = normalizeHeader(raw);
    if (!h) return;
    // Pick the field whose alias matches this header most specifically, so "سعر الشراء"
    // maps to the cost column and "سعر البيع" to the retail column instead of both
    // landing on whichever field happens to be checked first.
    const best: { field: keyof ParsedSheetRow | null; weight: number } = { field: null, weight: 0 };
    (Object.keys(HEADER_ALIASES) as Array<keyof ParsedSheetRow>).forEach((field) => {
      if (map[field] !== undefined) return;
      HEADER_ALIASES[field].forEach((alias) => {
        const a = normalizeHeader(alias);
        if (!a) return;
        const weight = h === a ? 1000 + a.length : h.includes(a) ? a.length : 0;
        if (weight > best.weight) {
          best.weight = weight;
          best.field = field;
        }
      });
    });
    if (best.field) map[best.field] = idx;
  });
  // Fallback: if no name column matched, assume column 0 is medName
  if (map.medName === undefined && headers.length > 0) map.medName = 0;
  if (map.qty === undefined && headers.length > 1 && map.medName === 0) map.qty = 1;
  return map;
}

function parseNumber(v: unknown, fallback = 0): number {
  const cleaned = String(v ?? '')
    .replace(/[^\d.,-]/g, '')
    .replace(',', '.');
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : fallback;
}

function normalizeExpiry(raw: unknown): string {
  const s = String(raw ?? '').trim();
  if (!s) return '';
  // Excel serial date number (e.g. 46200)
  if (/^\d{5}$/.test(s)) {
    const serial = Number(s);
    if (serial > 40000 && serial < 70000) {
      const ms = (serial - 25569) * 86400 * 1000;
      const d = new Date(ms);
      if (!Number.isNaN(d.getTime())) return d.toISOString().slice(0, 10);
    }
  }
  // YYYY-MM-DD or YYYY/MM/DD
  const iso = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
  if (iso) return `${iso[1]}-${iso[2].padStart(2, '0')}-${iso[3].padStart(2, '0')}`;
  // DD/MM/YYYY or DD-MM-YYYY
  const dmy = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (dmy) return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
  // MM/YYYY or MM-YYYY
  const my = s.match(/^(\d{1,2})[-/](\d{4})$/);
  if (my) return `${my[2]}-${my[1].padStart(2, '0')}-28`;
  return '';
}

function rowsToParsed(matrix: string[][]): ParsedSheetRow[] {
  const nonEmpty = matrix.filter((r) => r.some((cell) => String(cell || '').trim().length > 0));
  if (nonEmpty.length < 2) return [];
  const colMap = mapColumns(nonEmpty[0]);
  const out: ParsedSheetRow[] = [];

  for (let i = 1; i < nonEmpty.length; i++) {
    const row = nonEmpty[i];
    const get = (k: keyof ParsedSheetRow) => (colMap[k] !== undefined ? row[colMap[k] as number] || '' : '');
    const medName = String(get('medName')).trim();
    const barcode = String(get('barcode')).trim();
    if (!medName && !barcode) continue;
    out.push({
      medName,
      barcode,
      qty: Math.max(0, Math.round(parseNumber(get('qty'), 1))),
      expiryDate: normalizeExpiry(get('expiryDate')),
      costPrice: Math.max(0, parseNumber(get('costPrice'), 0)),
      publicPrice: Math.max(0, parseNumber(get('publicPrice'), 0)),
      discountPct: Math.max(0, Math.min(60, parseNumber(get('discountPct'), 0))),
      minShelfBoxes: Math.max(1, Math.round(parseNumber(get('minShelfBoxes'), 5))),
      dailyVelocity: Math.max(0.1, parseNumber(get('dailyVelocity'), 1)),
    });
  }
  return out;
}

function parseDelimitedText(text: string): string[][] {
  const clean = text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const firstLine = clean.split('\n')[0] || '';
  const delim =
    firstLine.includes('\t') ? '\t' : firstLine.split(';').length > firstLine.split(',').length ? ';' : ',';

  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"' && clean[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delim) {
      row.push(cell.trim());
      cell = '';
    } else if (ch === '\n') {
      row.push(cell.trim());
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell.trim());
    rows.push(row);
  }
  return rows;
}

async function inflateRaw(compressed: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('المتصفح لا يدعم فك ضغط Excel مباشرة — احفظ الملف كـ CSV وجرب مرة أخرى.');
  }
  const ds = new DecompressionStream('deflate-raw');
  const writer = ds.writable.getWriter();
  await writer.write(compressed as unknown as BufferSource);
  await writer.close();
  const reader = ds.readable.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(value);
      total += value.length;
    }
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}

async function extractZipEntries(buf: ArrayBuffer): Promise<Map<string, string>> {
  const view = new DataView(buf);
  const bytes = new Uint8Array(buf);
  const decoder = new TextDecoder('utf-8');
  const entries = new Map<string, string>();

  // Locate End of Central Directory (0x06054b50)
  let eocdOffset = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65558); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) throw new Error('ملف Excel غير صالح');

  const cdCount = view.getUint16(eocdOffset + 10, true);
  let cdPos = view.getUint32(eocdOffset + 16, true);

  for (let n = 0; n < cdCount && cdPos + 46 <= bytes.length; n++) {
    if (view.getUint32(cdPos, true) !== 0x02014b50) break;
    const method = view.getUint16(cdPos + 10, true);
    const compSize = view.getUint32(cdPos + 20, true);
    const nameLen = view.getUint16(cdPos + 28, true);
    const extraLen = view.getUint16(cdPos + 30, true);
    const commentLen = view.getUint16(cdPos + 32, true);
    const localOffset = view.getUint32(cdPos + 42, true);
    const name = decoder.decode(bytes.subarray(cdPos + 46, cdPos + 46 + nameLen));
    cdPos += 46 + nameLen + extraLen + commentLen;

    if (name === 'xl/sharedStrings.xml' || name === 'xl/worksheets/sheet1.xml') {
      const lNameLen = view.getUint16(localOffset + 26, true);
      const lExtraLen = view.getUint16(localOffset + 28, true);
      const dataStart = localOffset + 30 + lNameLen + lExtraLen;
      const slice = bytes.subarray(dataStart, dataStart + compSize);
      const raw = method === 0 ? slice : method === 8 ? await inflateRaw(slice) : null;
      if (raw) entries.set(name, decoder.decode(raw));
    }
  }
  return entries;
}

function colRefToIndex(ref: string): number {
  const letters = (ref.match(/^[A-Z]+/i)?.[0] || '').toUpperCase();
  let col = 0;
  for (let i = 0; i < letters.length; i++) {
    col = col * 26 + (letters.charCodeAt(i) - 64);
  }
  return Math.max(0, col - 1);
}

async function parseXlsxFile(file: File): Promise<string[][]> {
  const buf = await file.arrayBuffer();
  const entries = await extractZipEntries(buf);
  const sheetXml = entries.get('xl/worksheets/sheet1.xml');
  if (!sheetXml) throw new Error('لم يتم العثور على ورقة البيانات داخل ملف Excel');

  const parser = new DOMParser();
  const sharedStrings: string[] = [];
  const ssXml = entries.get('xl/sharedStrings.xml');
  if (ssXml) {
    const ssDoc = parser.parseFromString(ssXml, 'application/xml');
    const siNodes = Array.from(ssDoc.getElementsByTagName('si'));
    siNodes.forEach((si) => {
      const tNodes = Array.from(si.getElementsByTagName('t'));
      sharedStrings.push(tNodes.map((t) => t.textContent || '').join(''));
    });
  }

  const doc = parser.parseFromString(sheetXml, 'application/xml');
  const rowNodes = Array.from(doc.getElementsByTagName('row'));
  const matrix: string[][] = [];

  rowNodes.forEach((rNode) => {
    const rowArr: string[] = [];
    const cells = Array.from(rNode.getElementsByTagName('c'));
    cells.forEach((cNode) => {
      const ref = cNode.getAttribute('r') || '';
      const colIdx = ref ? colRefToIndex(ref) : rowArr.length;
      const type = cNode.getAttribute('t') || '';
      let val = '';
      if (type === 'inlineStr') {
        val = Array.from(cNode.getElementsByTagName('t'))
          .map((t) => t.textContent || '')
          .join('');
      } else {
        const vNode = cNode.getElementsByTagName('v')[0];
        const rawV = vNode?.textContent || '';
        val = type === 's' ? sharedStrings[Number(rawV)] || '' : rawV;
      }
      rowArr[colIdx] = val.trim();
    });
    matrix.push(rowArr);
  });

  return matrix;
}

export interface ParsedSheetFile {
  rows: ParsedSheetRow[];
  /** Header cells found in the first non-empty line, for diagnostics in the review screen. */
  headers: string[];
  /** True when the sheet carries a discount column, which this importer does not apply. */
  hasDiscountColumn: boolean;
}

/** Reads a sheet and also reports what the header row looked like. */
export async function parseSpreadsheetFileDetailed(file: File): Promise<ParsedSheetFile> {
  const lower = (file.name || '').toLowerCase();
  let matrix: string[][];
  if (lower.endsWith('.xlsx')) {
    matrix = await parseXlsxFile(file);
  } else {
    const buf = await file.arrayBuffer();
    let text = new TextDecoder('utf-8').decode(buf);
    // Auto-fallback to Arabic Windows-1256 if replacement char appears (Excel Arabic CSV)
    if (text.includes('\uFFFD')) {
      try {
        text = new TextDecoder('windows-1256').decode(buf);
      } catch {
        /* keep utf-8 */
      }
    }
    matrix = parseDelimitedText(text);
  }
  const firstFilled = matrix.find((r) => r.some((cell) => String(cell || '').trim().length > 0)) || [];
  const headers = firstFilled.map((h) => String(h || '').trim()).filter(Boolean);
  const hasDiscountColumn = headers.some((h) =>
    HEADER_ALIASES.discountPct.some((alias) => normalizeHeader(h) === alias || normalizeHeader(h).includes(alias))
  );
  return { rows: rowsToParsed(matrix), headers, hasDiscountColumn };
}

export async function parseSpreadsheetFile(file: File): Promise<ParsedSheetRow[]> {
  const parsed = await parseSpreadsheetFileDetailed(file);
  return parsed.rows;
}

export function downloadPharmacyStockTemplateCsv(mode: 'pharmacy' | 'warehouse' = 'pharmacy'): void {
  // The header matches exactly what the importer reads: no discount column, because the
  // importer does not apply a sheet discount to the shelf price.
  const header =
    mode === 'warehouse'
      ? 'اسم الدواء,الباركود,سعر الجمهور,الكمية المتاحة'
      : 'اسم الدواء,الباركود,الكمية,تاريخ الصلاحية,سعر الشراء,سعر البيع,الحد الأدنى,السحب اليومي';
  const sample =
    mode === 'warehouse'
      ? '\nAugmentin 1g,622100000001,115,120\nPanadol Extra,622100000002,48,250'
      : '\nAugmentin 1g,622100000001,15,2027-06-30,88,115,5,2\nPanadol Extra,622100000002,30,2027-02-15,38,48,8,3';
  const blob = new Blob(['\uFEFF' + header + sample], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = mode === 'warehouse' ? 'dawaya_warehouse_template.csv' : 'dawaya_pharmacy_stock_template.csv';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}


function csvEscape(v: unknown): string {
  const s = String(v ?? '');
  if (s.includes(',') || s.includes('"') || s.includes('\n')) {
    return '"' + s.replace(/"/g, '""') + '"';
  }
  return s;
}

export function exportPharmacyStockCsv(
  pharmacyName: string,
  rows: Array<{
    medName: string;
    barcode?: string;
    boxes: number;
    expiryDate?: string;
    costPrice?: number;
    publicPrice?: number;
    minShelfBoxes?: number;
    dailyVelocity?: number;
  }>
): void {
  const header = ['اسم الدواء', 'الباركود', 'الكمية (علبة)', 'تاريخ الصلاحية', 'سعر الشراء', 'سعر البيع', 'الحد الأدنى', 'السحب اليومي'];
  const lines = [header.map(csvEscape).join(',')];
  rows.forEach((r) => {
    lines.push(
      [
        r.medName,
        r.barcode || '',
        r.boxes,
        r.expiryDate || '',
        r.costPrice ?? '',
        r.publicPrice ?? '',
        r.minShelfBoxes ?? 5,
        r.dailyVelocity ?? 1,
      ]
        .map(csvEscape)
        .join(',')
    );
  });
  const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `dawaya_stock_${(pharmacyName || 'pharmacy').replace(/[^\w\u0600-\u06FF]+/g, '_')}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function exportCoreDecisionPlanCsv(
  pharmacyName: string,
  decisions: Array<{
    rank: number;
    medName: string;
    severity: string;
    currentBoxes: number;
    recommendedOrderBoxes: number;
    estimatedNetCostEgp: number;
    freedCashEgp: number;
    bestWarehouseName?: string;
    discountPct?: number;
    primaryActionAr: string;
  }>
): void {
  const header = ['الأولوية', 'اسم الدواء', 'التصنيف', 'الرصيد الحالي', 'الكمية المقترحة', 'التكلفة الصافية (ج.م)', 'سيولة موفرة (ج.م)', 'أفضل مخزن', 'الخصم %', 'القرار التشغيلي'];
  const lines = [header.map(csvEscape).join(',')];
  decisions.forEach((d) => {
    lines.push(
      [
        `#${d.rank}`,
        d.medName,
        d.severity,
        d.currentBoxes,
        d.recommendedOrderBoxes,
        d.estimatedNetCostEgp,
        d.freedCashEgp,
        d.bestWarehouseName || '',
        d.discountPct ?? '',
        d.primaryActionAr,
      ]
        .map(csvEscape)
        .join(',')
    );
  });
  const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `dawaya_core_plan_${(pharmacyName || 'pharmacy').replace(/[^\w\u0600-\u06FF]+/g, '_')}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
