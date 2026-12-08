/**
 * Keeps internal machine-readable output out of the assistant bubble (`aiReplySanitizer.ts`).
 *
 * Two things can reach the chat bubble even though neither is meant for the patient:
 *
 * 1. A JSON object (or a ```json fence) the AI model sometimes opens its reply with, describing
 *    the assistant itself: header/title, version, role, platform, data source id, clinical
 *    protocol, language, status. Nothing in the app asks for it and nothing in the app builds it,
 *    so it is model output; the bubble used to print it verbatim above the real answer.
 * 2. A `[[ACTION_CALL: ...]]` marker the model fills with a non-JSON placeholder (for example
 *    `NO_ACTION_REQUIRED`). The action pipeline only understands the JSON form, so the placeholder
 *    was never consumed and stayed visible at the end of the reply.
 *
 * The internal context headers the app itself prepends to the AI prompt (patient file, drug data,
 * conversation history, clinical safety directive) are stripped too, in case the model echoes them.
 *
 * Everything else in the reply is left exactly as the model wrote it.
 */

/** Field names that only ever appear in the assistant's self-describing metadata block. */
const METADATA_KEYS = new Set([
  'header',
  'title',
  'version',
  'role',
  'platform',
  'source',
  'source_id',
  'data_source',
  'data_source_id',
  'datasource',
  'datasource_id',
  'protocol',
  'clinical_protocol',
  'language',
  'status',
  'model',
  'assistant',
  'system',
]);

/** Leading lines that come from the app's own prompt scaffolding, never from the patient's answer. */
const INTERNAL_CONTEXT_PREFIXES = [
  '[ملف المريض',
  '[بيانات الدواء الرسمية',
  '[سياق المحادثة السابقة',
  '[توجيه أمان إكلينيكي',
  '[موعد الجرعة والمنبه القادم',
  '[الروشتات المحفوظة في حساب المريض',
  '[النشرات الدوائية المرفوعة في حساب المريض',
];

function normalizeKey(key: string): string {
  return key.trim().toLowerCase().replace(/[\s-]+/g, '_');
}

/** True when the JSON text is an assistant self-description rather than a real answer. */
function isAssistantMetadataJson(json: string): boolean {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return false;
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return false;
  let hits = 0;
  for (const key of Object.keys(parsed as Record<string, unknown>)) {
    if (METADATA_KEYS.has(normalizeKey(key))) hits += 1;
  }
  return hits >= 3;
}

/** Returns the leading `{...}` object of `text` (which must start with `{`), or null if unbalanced. */
function leadingJsonObject(text: string): string | null {
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) return text.slice(0, i + 1);
    }
  }
  return null;
}

function stripLeadingMetadataBlocks(text: string): string {
  let s = text;
  for (let guard = 0; guard < 5; guard += 1) {
    const trimmed = s.replace(/^\s+/, '');
    if (trimmed.startsWith('```')) {
      const close = trimmed.indexOf('```', 3);
      if (close === -1) return trimmed;
      const firstNewline = trimmed.indexOf('\n');
      const bodyStart = firstNewline !== -1 && firstNewline < close ? firstNewline + 1 : 3;
      if (!isAssistantMetadataJson(trimmed.slice(bodyStart, close))) return trimmed;
      s = trimmed.slice(close + 3);
      continue;
    }
    if (trimmed.startsWith('{')) {
      const obj = leadingJsonObject(trimmed);
      if (!obj || !isAssistantMetadataJson(obj)) return trimmed;
      s = trimmed.slice(obj.length);
      continue;
    }
    return trimmed;
  }
  return s.replace(/^\s+/, '');
}

function stripInternalContextHeaders(text: string): string {
  const lines = text.split(/\r?\n/);
  let start = 0;
  while (start < lines.length) {
    const line = lines[start].trim();
    if (!line) {
      start += 1;
      continue;
    }
    if (!INTERNAL_CONTEXT_PREFIXES.some((prefix) => line.startsWith(prefix))) break;
    start += 1;
  }
  return start > 0 ? lines.slice(start).join('\n') : text;
}

/**
 * Removes internal scaffolding from an assistant reply before it is displayed or spoken.
 * Safe on empty input, and leaves a normal answer untouched.
 */
export function stripInternalAiArtifacts(raw: string): string {
  if (!raw) return '';
  let s = String(raw);
  // Non-JSON ACTION_CALL placeholders are never consumed downstream, so drop them here.
  // JSON action calls are left in place: the action pipeline needs them.
  s = s.replace(/\[\[\s*ACTION_CALL\s*:([^\]]*)\]\]/gi, (whole: string, payload: string) =>
    payload.trim().startsWith('{') ? whole : ''
  );
  s = stripLeadingMetadataBlocks(s);
  s = stripInternalContextHeaders(s);
  return s.replace(/^\s+/, '');
}
