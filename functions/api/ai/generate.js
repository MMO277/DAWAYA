/**
 * Cloudflare Pages Function (100% Free Tier)
 * Endpoint: POST /api/ai/generate
 *
 * One question goes to a pool of providers and the first one that answers wins:
 *   • Google Gemini (AIza...) — live model discovery via /v1beta/models, native image and audio
 *     understanding. The only provider trusted with a real patient file or a prescription image.
 *   • Groq (gsk_...) — OpenAI-compatible chat, Whisper for voice, vision only if a vision model is
 *     actually published on the account.
 *   • OpenRouter (sk-or-...) — free model variants only; optional, used when a key is configured.
 *   • Cloudflare Workers AI (context.env.AI) — last resort, needs no key.
 * A provider that fails, is rate limited or runs out of its daily allowance is parked with a
 * cooldown, so the next question starts on a provider that works. Two upstream attempts per request
 * is the ceiling. Answers are cached for an hour under a hash of the FULL
 * prompt only (never a client-declared question key: that let one caller
 * poison the answer another caller would receive for their question).
 *
 * Signed-in only: anonymous limits keyed on Origin/Referer/X-Forwarded-For
 * are spoofable by any script, and isolate-local IP counters reset across
 * isolates, so they were not a real budget. A valid Firebase ID token is
 * required and the budget is enforced per uid as well as per IP.
 */
import { resilientFetch } from '../../_resilienceCore.js';
const ipWindowMap = new Map();
const MAX_REQ_PER_IP_PER_MIN = 35;
const MAX_REQ_PER_UID_PER_MIN = 20;
const FIREBASE_PROJECT_ID = 'dawaya-343f8';
const JWK_URL = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
const ALLOWED_APP_HOSTS = new Set(['dawaya.online', 'www.dawaya.online', 'dawaya.pages.dev', 'mmo277.github.io', 'localhost', '127.0.0.1']);
let jwksCache = { at: 0, keys: null };



// A visitor with an empty profile still gets a patient block, written with placeholders. Those lines
// are identical for every such visitor, so an answer built from them is shareable. This is an exact
// line-by-line match: one real value on any line, or any other section attached, and the prompt is
// treated as carrying personal data and is never stored.
const PLACEHOLDER_PATIENT_LINES = new Set([
  '[ملف المريض الكامل المحدث في الحساب الآن]:',
  '• اسم المريض: مريض دوايا',
  '• السن: غير مسجل | الوزن: غير مسجل | فصيلة الدم: غير محددة',
  '• وظائف الكلى: طبيعية | وظائف الكبد: طبيعية',
  '• المهنة وطبيعة العمل: عام',
  '• المهنة وطبيعة العمل: general',
  '• الحساسية الدوائية الممنوعة: لا توجد حساسية مسجلة',
  '• الأمراض المزمنة: لا توجد أمراض مزمنة مسجلة',
  '• الأدوية الحالية التي يتناولها المريض بالفعل: لا توجد أدوية مسجلة حالياً',
]);
const OTHER_PATIENT_SECTIONS = [
  'سياق المحادثة السابقة',
  'سياق الحوار السابق',
  'الروشتات المحفوظة',
  'توجيه أمان',
  'النشرات الدوائية المرفوعة',
  'موعد الجرعة والمنبه القادم',
];

function patientBlockIsPlaceholderOnly(prompt) {
  const start = prompt.indexOf('[ملف المريض');
  if (start === -1) return !OTHER_PATIENT_SECTIONS.some((marker) => prompt.includes(marker));
  // The block runs from its header to the next bracketed section, or the end of the prompt.
  const nextSection = prompt.indexOf('\n[', start + 1);
  const end = nextSection === -1 ? prompt.length : nextSection;
  const block = prompt.slice(start, end).trim();
  const rest = prompt.slice(0, start) + '\n' + prompt.slice(end);
  if (OTHER_PATIENT_SECTIONS.some((marker) => rest.includes(marker))) return false;
  const lines = block.split('\n').map((line) => line.trim()).filter(Boolean);
  if (lines.length === 0) return false;
  return lines.every((line) => PLACEHOLDER_PATIENT_LINES.has(line));
}

/** Cache key source: the full sanitized prompt, and nothing the client declares. */
export function aiCacheKeySource(cleanPrompt, _body) {
  return String(cleanPrompt || '').replace(/\s+/g, ' ').trim().toLowerCase();
}
export function aiPromptCacheable(cleanPrompt, body) {
  return !body?.inlineImageBase64 && !body?.inlineAudioBase64
    && patientBlockIsPlaceholderOnly(String(cleanPrompt || ''));
}
/** Only Cloudflare's own connecting-IP header is trustworthy; XFF is client-spoofable. */
export function clientIpOf(request) {
  return request?.headers?.get('CF-Connecting-IP') || 'unknown';
}

function hostAllowed(value) {
  try {
    const u = new URL(String(value));
    if (u.protocol === 'capacitor:' || u.protocol === 'ionic:') return true;
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
    return ALLOWED_APP_HOSTS.has(u.hostname) || u.hostname.endsWith('.dawaya.pages.dev');
  } catch {
    return false;
  }
}


function base64UrlToBytes(b64u) {
  const b64 = String(b64u).replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((String(b64u).length + 3) % 4);
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

async function loadJwks() {
  const now = Date.now();
  if (jwksCache.keys && now - jwksCache.at < 3600 * 1000) return jwksCache.keys;
  const resp = await resilientFetch(JWK_URL, {}, { idempotent: true, timeoutMs: 5000 });
  if (!resp.ok) throw new Error('JWKS_UNAVAILABLE');
  const data = await resp.json();
  const keys = Array.isArray(data?.keys) ? data.keys : [];
  jwksCache = { at: now, keys };
  return keys;
}

/** Verifies a Firebase ID token against Google's public keys. Returns the uid, or null. */
async function verifyFirebaseIdToken(idToken) {
  try {
    const parts = String(idToken || '').split('.');
    if (parts.length !== 3) return null;
    const [headerB64, payloadB64, sigB64] = parts;
    const header = JSON.parse(new TextDecoder().decode(base64UrlToBytes(headerB64)));
    const payload = JSON.parse(new TextDecoder().decode(base64UrlToBytes(payloadB64)));
    if (header?.alg !== 'RS256' || !header.kid) return null;
    const nowSec = Math.floor(Date.now() / 1000);
    if (!payload?.sub || typeof payload.sub !== 'string' || payload.sub.length > 128) return null;
    if (payload.aud !== FIREBASE_PROJECT_ID) return null;
    if (payload.iss !== `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`) return null;
    if (!payload.exp || Number(payload.exp) <= nowSec) return null;
    if (!payload.iat || Number(payload.iat) > nowSec + 120) return null;
    if (payload.auth_time && Number(payload.auth_time) > nowSec + 120) return null;
    const keys = await loadJwks();
    const candidates = keys.filter((k) => k.kid === header.kid);
    for (const jwk of candidates) {
      try {
        const key = await crypto.subtle.importKey(
          'jwk',
          { kty: jwk.kty, n: jwk.n, e: jwk.e, alg: 'RS256', ext: true },
          { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
          false,
          ['verify']
        );
        const ok = await crypto.subtle.verify(
          'RSASSA-PKCS1-v1_5',
          key,
          base64UrlToBytes(sigB64),
          new TextEncoder().encode(`${headerB64}.${payloadB64}`)
        );
        if (ok) return payload.sub;
      } catch {
        /* try the next key */
      }
    }
    return null;
  } catch {
    return null;
  }
}
let cachedDiscoveredModels = null;
let cachedModelsTimestamp = 0;

function checkEdgeRateLimit(ip, maxPerMinute = MAX_REQ_PER_IP_PER_MIN) {
  const now = Date.now();
  if (!ipWindowMap.has(ip) && ipWindowMap.size >= 5000) {
    for (const [k, v] of ipWindowMap) if (!v.length || now - v[v.length - 1] >= 60000) ipWindowMap.delete(k);
    while (ipWindowMap.size >= 5000) ipWindowMap.delete(ipWindowMap.keys().next().value);
  }
  const prev = ipWindowMap.get(ip) || [];
  const recent = prev.filter((t) => now - t < 60000);
  if (recent.length >= maxPerMinute) return false;
  recent.push(now);
  ipWindowMap.set(ip, recent);
  return true;
}

function sanitizeEdgePromptPii(rawText) {
  return String(rawText || '')
    .replace(/\b[0-9\u0660-\u0669]{14}\b/g, '[REDACTED_NATIONAL_ID]')
    .replace(/\b(?:\+?20|0)?1[0125][0-9\u0660-\u0669]{8}\b/g, '[REDACTED_PHONE]')
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[REDACTED_EMAIL]')
    // The empty-profile placeholder is not a name, so it stays as it is; anything else after the
    // label is a real name and is still redacted before the prompt leaves us.
    .replace(/(?:اسم المريض|المريض|Patient Name|Name)\s*[:：-]\s*[^\n،,.]{2,40}/gi, (match) =>
      match.includes('مريض دوايا') ? match : '[REDACTED_PATIENT_NAME]'
    );
}

function sanitizeProfanityOutput(text) {
  const s = String(text || '');
  const badWordsPattern =
    /\b(fuck|shit|bitch|asshole|bastard|dick|pussy|whore|slut|cunt|motherfucker|كسمك|كس امك|ابن الكلب|ابن الوسخة|يا وسخ|يا شرموط|شرموطة|عرص|خول|متناك|منيوك|يلعن دين|قحبة)\b/gi;
  return s.replace(badWordsPattern, '***');
}

async function discoverGoogleModels(apiKey, preferAudio = false) {
  const now = Date.now();
  if (!preferAudio && cachedDiscoveredModels && cachedDiscoveredModels.length > 0 && now - cachedModelsTimestamp < 600000) {
    return cachedDiscoveredModels;
  }
  try {
    const resp = await resilientFetch(
      `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}`, {}, { idempotent: true, timeoutMs: 6000 }
    );
    if (!resp.ok) return [];
    const data = await resp.json();
    const list = Array.isArray(data?.models) ? data.models : [];
    const usable = list
      .filter((m) => {
        const methods = Array.isArray(m?.supportedGenerationMethods) ? m.supportedGenerationMethods : [];
        if (!methods.includes('generateContent')) return false;
        const id = String(m?.name || '').replace(/^models\//, '').toLowerCase();
        if (!id) return false;
        if (
          id.includes('embedding') ||
          id.includes('imagen') ||
          id.includes('veo') ||
          id.includes('tts') ||
          id.includes('aqa') ||
          id.includes('bisect') ||
          id.includes('thinking-exp') ||
          id.includes('robotics')
        ) {
          return false;
        }
        // Skip audio-only native-audio-dialog models unless requested; standard Gemini Flash handles audio input natively
        if (id.includes('native-audio')) return false;
        return true;
      })
      .map((m) => String(m.name).replace(/^models\//, ''));

    const scoreModel = (id) => {
      const lower = id.toLowerCase();
      if (lower === 'gemini-2.0-flash' || lower === 'gemini-2.0-flash-001') return -50;
      if (lower === 'gemini-2.5-flash') return 110;
      let score = 0;
      if (lower.includes('gemini-3')) score += 100;
      if (lower.includes('flash-lite')) score += 90;
      if (lower.includes('gemini-2.5-flash-lite')) score += 95;
      if (lower.includes('gemini-2.5-flash-preview')) score += 80;
      if (lower.includes('flash')) score += 60;
      // Gemma 3 doesn't support inline audio input well, so rank Gemini Flash above Gemma when audio is present
      if (preferAudio && lower.includes('gemma')) score -= 80;
      if (lower.includes('gemma-3-27b-it')) score += 75;
      if (lower.includes('gemma-3-12b-it')) score += 70;
      if (lower.includes('pro')) score += 40;
      if (lower.includes('latest')) score += 25;
      return score;
    };

    usable.sort((a, b) => scoreModel(b) - scoreModel(a));
    if (!preferAudio && usable.length > 0) {
      cachedDiscoveredModels = usable;
      cachedModelsTimestamp = now;
    }
    return usable;
  } catch {
    return [];
  }
}

async function transcribeAudioWithCloudflare(aiBinding, audioBase64) {
  try {
    const binaryString = atob(audioBase64);
    const bytes = new Uint8Array(binaryString.length);
    for (let i = 0; i < binaryString.length; i++) {
      bytes[i] = binaryString.charCodeAt(i);
    }
    const res = await aiBinding.run('@cf/openai/whisper', {
      audio: Array.from(bytes),
    });
    return String(res?.text || '').trim();
  } catch {
    return '';
  }
}

// ── Provider pool ───────────────────────────────────────────────────────────
// One question, one chain of providers, best first. A provider that just failed, ran out of its
// daily allowance or is cooling down is skipped, so the next question starts on one that works.
// Two upstream attempts per request is the ceiling: failover replaces the app's second attempt, it
// does not multiply it.
//
// A request carrying a real patient file, a prescription image or a patient recording goes only to
// a provider trusted for patient data (Gemini by default; AI_PERSONAL_PROVIDERS overrides). The
// free pool serves general, placeholder-only questions and nothing else.
const MAX_UPSTREAM_ATTEMPTS = 2;
const REQUEST_BUDGET_MS = 25000;
const PROVIDER_TIMEOUT_MS = 14000;
const QUOTA_FLOOR_REQUESTS = 25;

const providerHealth = new Map();
const modelDiscoveryCache = new Map();

function str(value) {
  return value === null || value === undefined ? '' : String(value).trim();
}

function healthOf(id) {
  let h = providerHealth.get(id);
  if (!h) {
    h = { failures: 0, cooldownUntil: 0, remainingDay: null, resetAt: 0, rpm: [], lastUsedAt: 0, lastError: '' };
    providerHealth.set(id, h);
  }
  return h;
}

/** "2m59.56s", "7.66s", "1h2m3s", "120ms" or a plain number of seconds, as milliseconds. */
function parseDurationMs(value) {
  const raw = str(value).toLowerCase();
  if (!raw) return 0;
  if (/^\d+(\.\d+)?$/.test(raw)) return Math.round(Number(raw) * 1000);
  let total = 0;
  let matched = false;
  const re = /(\d+(?:\.\d+)?)(h|ms|m|s)/g;
  let m;
  while ((m = re.exec(raw)) !== null) {
    matched = true;
    const n = Number(m[1]);
    const unit = m[2];
    total += unit === 'h' ? n * 3600000 : unit === 'm' ? n * 60000 : unit === 's' ? n * 1000 : n;
  }
  return matched ? Math.round(total) : 0;
}

/** A working answer clears the provider's record and remembers how much of its day is left. */
function noteSuccess(provider, result) {
  const h = healthOf(provider.id);
  h.failures = 0;
  h.cooldownUntil = 0;
  h.lastError = '';
  const headers = result && result.headers;
  const remaining = headers && headers.get ? headers.get('x-ratelimit-remaining-requests') : null;
  if (remaining !== null && remaining !== undefined && str(remaining) !== '') {
    const n = Number(remaining);
    if (Number.isFinite(n)) {
      h.remainingDay = n;
      const reset = parseDurationMs(headers.get('x-ratelimit-reset-requests'));
      h.resetAt = Date.now() + (reset > 0 ? reset : 3600000);
    }
  }
}

/** A failed answer parks the provider for a while, so the next question does not pay for it again. */
function noteFailure(provider, result) {
  const h = healthOf(provider.id);
  const now = Date.now();
  const status = Number(result && result.status) || 0;
  h.failures += 1;
  h.lastError = `${status}:${str(result && result.detail).slice(0, 120)}`;
  let ms;
  if (result && result.timedOut) {
    ms = 20000;
  } else if (status === 429) {
    const retryAfter = parseDurationMs(result.retryAfter);
    const resetAfter = parseDurationMs(result.resetAfter);
    ms = Math.min(Math.max(retryAfter, resetAfter, 20000), 3600000);
    if (resetAfter > 0) {
      h.remainingDay = 0;
      h.resetAt = now + resetAfter;
    }
  } else if (status === 401 || status === 403) {
    ms = 30 * 60000; // a rejected key stays rejected; stop spending requests on it
  } else if (status === 402) {
    ms = 6 * 3600000; // out of credits
  } else if (status >= 500 || status === 0) {
    ms = Math.min(15000 * Math.pow(2, Math.min(h.failures - 1, 4)), 300000);
  } else {
    ms = 60000; // a model that is gone, or an empty answer: try again soon, on someone else
  }
  h.cooldownUntil = Math.max(h.cooldownUntil, now + ms);
}

function noteRequestStart(provider) {
  const h = healthOf(provider.id);
  const now = Date.now();
  h.rpm = h.rpm.filter((t) => now - t < 60000);
  h.rpm.push(now);
  h.lastUsedAt = now;
}

function buildProviders(env) {
  const providers = [];
  const geminiKey = str(env && env.GEMINI_API_KEY);
  const groqKey = str(env && env.GROQ_API_KEY);
  const openRouterKey = str(env && env.OPENROUTER_API_KEY);
  const trusted = new Set(
    (str(env && env.AI_PERSONAL_PROVIDERS) || 'gemini')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean)
  );
  const order = (str(env && env.AI_PROVIDER_ORDER) || '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  const priorityOf = (id, fallback) => {
    const at = order.indexOf(id);
    return at === -1 ? fallback : at * 10;
  };

  // The prefix decides which provider a key belongs to, so a Groq key pasted into GEMINI_API_KEY
  // still works instead of being sent to Google and failing.
  const looksGroq = (k) => k.startsWith('gsk_');
  const looksOpenRouter = (k) => k.startsWith('sk-or-');
  const geminiOnly = geminiKey && !looksGroq(geminiKey) && !looksOpenRouter(geminiKey) ? geminiKey : '';
  const groqOnly = looksGroq(groqKey) ? groqKey : looksGroq(geminiKey) ? geminiKey : '';
  const openRouterOnly = looksOpenRouter(openRouterKey) ? openRouterKey : looksOpenRouter(geminiKey) ? geminiKey : '';

  if (geminiOnly.length >= 15) {
    providers.push({
      id: 'gemini',
      kind: 'gemini',
      key: geminiOnly,
      text: true,
      image: true,
      audio: true,
      rpm: 12,
      personalData: trusted.has('gemini'),
      priority: priorityOf('gemini', 20),
    });
  }
  if (groqOnly.length >= 15) {
    providers.push({
      id: 'groq',
      kind: 'openai',
      baseUrl: 'https://api.groq.com/openai/v1',
      key: groqOnly,
      text: true,
      image: true,
      audio: true,
      audioModel: 'whisper-large-v3-turbo',
      textModels: ['openai/gpt-oss-120b', 'openai/gpt-oss-20b', 'qwen/qwen3.8-27b'],
      visionModels: [],
      rpm: 30,
      personalData: trusted.has('groq'),
      priority: priorityOf('groq', 10),
    });
  }
  if (openRouterOnly.length >= 15) {
    providers.push({
      id: 'openrouter',
      kind: 'openai',
      baseUrl: 'https://openrouter.ai/api/v1',
      key: openRouterOnly,
      text: true,
      image: true,
      audio: false,
      freeOnly: true,
      textModels: [],
      visionModels: [],
      rpm: 20,
      personalData: trusted.has('openrouter'),
      priority: priorityOf('openrouter', 30),
    });
  }
  if (env && env.AI) {
    providers.push({
      id: 'workersai',
      kind: 'workers-ai',
      binding: env.AI,
      text: true,
      image: false,
      audio: true,
      rpm: 60,
      personalData: trusted.has('workersai'),
      priority: priorityOf('workersai', 40),
    });
  }
  return providers;
}

/** What this request needs, and whether it carries anything of the patient's. */
function classifyRequest(cleanPrompt, body) {
  const hasImage = Boolean(body && body.inlineImageBase64 && typeof body.inlineImageBase64 === 'string');
  const hasAudio = Boolean(body && body.inlineAudioBase64 && typeof body.inlineAudioBase64 === 'string');
  const personal = hasImage || !patientBlockIsPlaceholderOnly(cleanPrompt);
  return {
    hasImage,
    hasAudio,
    personal,
    modality: hasImage ? 'image' : hasAudio ? 'audio' : 'text',
  };
}

/** Providers that can serve this request, healthiest and highest priority first. */
function rankProviders(providers, need, now) {
  const capable = providers.filter((p) => p[need.modality]);
  const pool = need.personal ? capable.filter((p) => p.personalData) : capable;
  const ranked = [];
  for (const provider of pool) {
    const h = healthOf(provider.id);
    if (h.cooldownUntil > now) continue;
    if (h.remainingDay !== null && h.remainingDay <= 0 && h.resetAt > now) continue;
    let score = provider.priority;
    if (h.remainingDay !== null && h.remainingDay <= QUOTA_FLOOR_REQUESTS) score += 100;
    const recent = h.rpm.filter((t) => now - t < 60000);
    if (recent.length >= provider.rpm) score += 50;
    score += Math.min(h.failures, 5) * 5;
    ranked.push({ provider, score });
  }
  ranked.sort((a, b) => a.score - b.score);
  return ranked.map((r) => r.provider);
}

async function callGeminiProvider(provider, req, signal) {
  const parts = [{ text: req.cleanPrompt }];
  if (req.imageBase64) {
    parts.push({
      inline_data: {
        mime_type: req.mimeType || 'image/jpeg',
        data: String(req.imageBase64).slice(0, 5500000),
      },
    });
  }
  if (req.audioBase64) {
    parts.push({
      inline_data: {
        mime_type: req.audioMimeType || 'audio/webm',
        data: String(req.audioBase64).slice(0, 7500000),
      },
    });
  }

  const discovered = await discoverGoogleModels(provider.key, Boolean(req.audioBase64));
  const fallbackModels = [
    'gemini-2.5-flash-lite',
    'gemini-2.5-flash-lite-preview-06-17',
    'gemini-3-flash-preview',
    'gemini-2.5-pro',
    'gemini-1.5-flash',
    'gemini-1.5-flash-latest',
    'gemini-2.5-flash',
  ];
  const candidateModels = Array.from(new Set([...discovered, ...fallbackModels])).slice(0, 10);
  let lastStatus = 502;
  let lastDetail = '';

  for (const model of candidateModels) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(provider.key)}`;
    const upstream = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': provider.key,
      },
      body: JSON.stringify({
        contents: [{ parts }],
        safetySettings: [
          { category: 'HARM_CATEGORY_HARASSMENT', threshold: 'BLOCK_LOW_AND_ABOVE' },
          { category: 'HARM_CATEGORY_HATE_SPEECH', threshold: 'BLOCK_LOW_AND_ABOVE' },
          { category: 'HARM_CATEGORY_SEXUALLY_EXPLICIT', threshold: 'BLOCK_LOW_AND_ABOVE' },
          { category: 'HARM_CATEGORY_DANGEROUS_CONTENT', threshold: 'BLOCK_ONLY_HIGH' },
        ],
        generationConfig: { temperature: 0.25, maxOutputTokens: 2500 },
      }),
      signal,
    });
    if (upstream.ok) {
      const data = await upstream.json();
      const rawParts = (data && data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts) || [];
      const nonThought = rawParts.filter((p) => !p.thought && typeof p.text === 'string');
      const text = (nonThought.length > 0 ? nonThought : rawParts)
        .map((p) => (p && p.text) || '')
        .join('\n')
        .trim();
      if (text) return { ok: true, text, model, headers: upstream.headers };
      lastStatus = 502;
      lastDetail = 'EMPTY_MODEL_TEXT';
      continue;
    }
    lastStatus = upstream.status;
    lastDetail = await upstream.text().catch(() => '');
    // A rejected key, a rate limit or a provider outage is the same for every model, so stop here
    // instead of spending the request on the rest of the list. Only a model-specific 400/404 is
    // worth trying on the next model.
    if (upstream.status === 429 || upstream.status === 401 || upstream.status === 403 || upstream.status >= 500) {
      return {
        ok: false,
        status: upstream.status,
        detail: lastDetail,
        headers: upstream.headers,
        retryAfter: upstream.headers.get('retry-after'),
        resetAfter: upstream.headers.get('x-ratelimit-reset-requests'),
      };
    }
  }
  return { ok: false, status: lastStatus, detail: lastDetail };
}

async function discoverOpenAiModels(provider) {
  const now = Date.now();
  const cached = modelDiscoveryCache.get(provider.id);
  if (cached && now - cached.at < 600000) return cached.ids;
  try {
    const resp = await resilientFetch(`${provider.baseUrl}/models`, {
      headers: { Authorization: `Bearer ${provider.key}` },
    }, { idempotent: true, timeoutMs: 6000 });
    if (!resp.ok) return (cached && cached.ids) || [];
    const data = await resp.json();
    const ids = (Array.isArray(data && data.data) ? data.data : []).map((m) => str(m && m.id)).filter(Boolean);
    if (ids.length > 0) modelDiscoveryCache.set(provider.id, { at: now, ids });
    return ids;
  } catch {
    return (cached && cached.ids) || [];
  }
}

function scoreChatModel(provider, id, wantsVision) {
  const lower = id.toLowerCase();
  if (/whisper|tts|orpheus|guard|embed|moderation|rerank|dall-e|stable-diffusion/.test(lower)) return -1000;
  if (provider.freeOnly && !lower.endsWith(':free')) return -1000;
  const vision = /vision|[-\/]vl[-\/:]|llava|scout|maverick|llama-3\.2-11b|llama-3\.2-90b/.test(lower);
  if (wantsVision && !vision) return -1000;
  let score = wantsVision ? 0 : vision ? -50 : 0;
  if (lower.includes('gpt-oss-120b')) score += 60;
  else if (lower.includes('gpt-oss')) score += 50;
  else if (lower.includes('qwen')) score += 40;
  else if (lower.includes('gemma-3')) score += 30;
  else if (lower.includes('llama-3.3-70b')) score += 25;
  else if (lower.includes('llama')) score += 10;
  if (lower.includes('thinking') || lower.includes('reason')) score -= 20;
  if (lower.includes('preview') || lower.includes('experimental')) score -= 5;
  return score;
}

function pickChatModels(provider, ids, wantsVision) {
  const available = ids.length > 0 ? ids : wantsVision ? provider.visionModels : provider.textModels;
  const scored = available
    .map((id) => ({ id, score: scoreChatModel(provider, id, wantsVision) }))
    .filter((x) => x.score > -1000)
    .sort((a, b) => b.score - a.score);
  return scored.slice(0, 2).map((x) => x.id);
}

async function transcribeWithOpenAi(provider, req, signal) {
  try {
    const binaryString = atob(String(req.audioBase64));
    const bytes = new Uint8Array(binaryString.length);
    for (let i = 0; i < binaryString.length; i++) bytes[i] = binaryString.charCodeAt(i);
    const mime = req.audioMimeType || 'audio/webm';
    const ext = mime.includes('mp4') ? 'm4a' : mime.includes('wav') ? 'wav' : mime.includes('mpeg') ? 'mp3' : 'webm';
    const formData = new FormData();
    formData.append('file', new Blob([bytes], { type: mime }), `voice.${ext}`);
    formData.append('model', provider.audioModel || 'whisper-large-v3-turbo');
    const resp = await fetch(`${provider.baseUrl}/audio/transcriptions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${provider.key}` },
      body: formData,
      signal,
    });
    if (!resp.ok) {
      return {
        ok: false,
        status: resp.status,
        detail: await resp.text().catch(() => ''),
        headers: resp.headers,
        retryAfter: resp.headers.get('retry-after'),
      };
    }
    const data = await resp.json();
    return { ok: true, text: str(data && data.text), headers: resp.headers };
  } catch (error) {
    return { ok: false, status: 0, detail: String((error && error.message) || 'transcription_failed') };
  }
}

async function callOpenAiProvider(provider, req, signal) {
  let prompt = req.cleanPrompt;
  let transcript = '';

  if (req.audioBase64) {
    if (!provider.audio) return { ok: false, status: 0, detail: 'NO_AUDIO_SUPPORT' };
    const heard = await transcribeWithOpenAi(provider, req, signal);
    if (!heard.ok) return heard;
    if (!heard.text) return { ok: false, status: 0, detail: 'EMPTY_TRANSCRIPT' };
    transcript = heard.text;
    prompt = `${req.cleanPrompt}\n\n[كلام المستخدم المسجل صوتياً]: "${transcript}"`;
  }

  const ids = await discoverOpenAiModels(provider);
  const models = pickChatModels(provider, ids, Boolean(req.imageBase64));
  if (models.length === 0) return { ok: false, status: 0, detail: 'NO_MODEL_FOR_REQUEST' };

  let lastStatus = 502;
  let lastDetail = '';
  for (const model of models) {
    const content = req.imageBase64
      ? [
          { type: 'text', text: prompt },
          {
            type: 'image_url',
            image_url: { url: `data:${req.mimeType || 'image/jpeg'};base64,${String(req.imageBase64).slice(0, 5200000)}` },
          },
        ]
      : prompt;
    const resp = await fetch(`${provider.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${provider.key}`,
      },
      body: JSON.stringify({
        model,
        messages: [
          {
            role: 'system',
            content:
              'أنت مساعد ذكي ومنفتح ومحترم جداً، ترد على جميع الأسئلة بحرية وذكاء باللهجة المصرية أو لغة المستخدم، وتلتزم تماماً بمنع أي شتائم أو ألفاظ نابية.',
          },
          { role: 'user', content },
        ],
        temperature: 0.25,
        max_completion_tokens: 1500,
      }),
      signal,
    });
    if (resp.ok) {
      const data = await resp.json();
      const text = str(data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content);
      if (text) return { ok: true, text, model, transcript, headers: resp.headers };
      lastStatus = 502;
      lastDetail = 'EMPTY_MODEL_TEXT';
      continue;
    }
    lastStatus = resp.status;
    lastDetail = await resp.text().catch(() => '');
    if (resp.status === 429 || resp.status === 401 || resp.status === 402 || resp.status === 403 || resp.status >= 500) {
      return {
        ok: false,
        status: resp.status,
        detail: lastDetail,
        headers: resp.headers,
        retryAfter: resp.headers.get('retry-after'),
        resetAfter: resp.headers.get('x-ratelimit-reset-requests'),
      };
    }
  }
  return { ok: false, status: lastStatus, detail: lastDetail };
}

async function callWorkersAiProvider(provider, req) {
  const result = await callCloudflareWorkersAi(provider.binding, req.cleanPrompt, req.imageBase64, req.audioBase64);
  if (!result || !result.ok) return { ok: false, status: 0, detail: 'WORKERS_AI_FAILED' };
  return { ok: true, text: result.text, model: result.model, transcript: result.transcript || '' };
}

/** One provider attempt, with its own deadline so a slow provider cannot eat the whole request. */
async function callProvider(provider, req, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    if (provider.kind === 'gemini') return await callGeminiProvider(provider, req, controller.signal);
    if (provider.kind === 'openai') return await callOpenAiProvider(provider, req, controller.signal);
    if (provider.kind === 'workers-ai') return await callWorkersAiProvider(provider, req);
    return { ok: false, status: 0, detail: 'UNKNOWN_PROVIDER_KIND' };
  } catch (error) {
    return {
      ok: false,
      status: 0,
      detail: String((error && error.message) || 'provider_failed'),
      timedOut: controller.signal.aborted,
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function onRequestPost(context) {
  const providers = buildProviders(context.env);

  if (providers.length === 0) {
    return new Response(JSON.stringify({ error: 'AI_UNAVAILABLE' }), {
      status: 503,
      headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': 'https://dawaya.online' },
    });
  }

  const clientIp = clientIpOf(context.request);
  if (!checkEdgeRateLimit(`ip:${clientIp}`, MAX_REQ_PER_IP_PER_MIN)) {
    return new Response(JSON.stringify({ error: 'RATE_LIMIT_EXCEEDED' }), {
      status: 429,
      headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': 'https://dawaya.online' },
    });
  }

  // Signed-in only (see header): Origin/Referer/XFF are spoofable, so
  // there is no anonymous budget to bypass. An invalid/expired token is
  // a 401, never a silent downgrade to anonymous.
  const authHeader = context.request.headers.get('Authorization') || '';
  const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const signedInUid = idToken ? await verifyFirebaseIdToken(idToken) : null;
  if (!signedInUid) {
    return new Response(JSON.stringify({ error: 'UNAUTHORIZED' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': 'https://dawaya.online' },
    });
  }
  if (!checkEdgeRateLimit(`uid:${signedInUid}`, MAX_REQ_PER_UID_PER_MIN)) {
    return new Response(JSON.stringify({ error: 'RATE_LIMIT_EXCEEDED' }), {
      status: 429,
      headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': 'https://dawaya.online' },
    });
  }

  try {
    const rawBody = await context.request.text();
    if (rawBody.length > 8_000_000) {
      return new Response(JSON.stringify({ error: 'PAYLOAD_TOO_LARGE' }), { status: 413, headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': 'https://dawaya.online' } });
    }
    const body = JSON.parse(rawBody || '{}');
    if (String(body?.inlineImageBase64 || '').length > 5_500_000 || String(body?.inlineAudioBase64 || '').length > 7_500_000) {
      return new Response(JSON.stringify({ error: 'PAYLOAD_TOO_LARGE' }), { status: 413, headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': 'https://dawaya.online' } });
    }
    const hasAudio = Boolean(body?.inlineAudioBase64 && typeof body.inlineAudioBase64 === 'string');
    const rawPrompt = String(body?.prompt || (hasAudio ? 'اسمع التسجيل الصوتي ده، افهم كلام المستخدم بالعامية المصرية أو لغته، ورد عليه مباشرة.' : '')).slice(0, 12000);
    if (!rawPrompt && !hasAudio) {
      return new Response(JSON.stringify({ error: 'EMPTY_PROMPT' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': 'https://dawaya.online' },
      });
    }

    const cleanPrompt = sanitizeEdgePromptPii(rawPrompt);

    // ── Answer cache ───────────────────────────────────────────────────────────
    // The same prompt asked twice should cost one model call, not two.
    // Only a text-only prompt with no personal data is cached, and the
    // key is a hash of the FULL prompt. Client-declared questionKey /
    // contextFree fields are ignored entirely: trusting them let a
    // caller store an answer to their own poisoned prompt under another
    // caller's question. A crafted prompt now only ever caches under
    // itself, which no other caller's prompt will match.
    const cacheable = aiPromptCacheable(cleanPrompt, body);
    let answerCache = null;
    let answerCacheKey = null;
    if (cacheable && typeof caches !== 'undefined' && caches.default) {
      const normalized = aiCacheKeySource(cleanPrompt, body);
      if (normalized.length >= 12) {
        answerCache = caches.default;
        const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('dawaya-ai-answer-v2|' + normalized));
        const hex = Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('');
        answerCacheKey = new Request(`https://dawaya-ai-answer-cache.internal/v2/${hex}`);
        try {
          const hit = await answerCache.match(answerCacheKey);
          if (hit) {
            const cachedBody = await hit.json().catch(() => null);
            if (cachedBody && cachedBody.text) {
              return new Response(JSON.stringify({ ...cachedBody, cached: true }), {
                status: 200,
                headers: {
                  'Content-Type': 'application/json',
                  'Access-Control-Allow-Origin': 'https://dawaya.online',
                  'X-Answer-Cache': 'hit',
                },
              });
            }
          }
        } catch {
          /* a cache miss must never fail the request */
        }
      }
    }

    /** Success response; stores the answer for the next identical question. */
    const respond = async (payload) => {
      const headers = { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': 'https://dawaya.online' };
      if (answerCache && answerCacheKey && payload && payload.text) {
        headers['X-Answer-Cache'] = 'miss';
        try {
          await answerCache.put(
            answerCacheKey,
            new Response(JSON.stringify(payload), {
              headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=3600' },
            })
          );
        } catch {
          /* best effort */
        }
      }
      return new Response(JSON.stringify(payload), { status: 200, headers });
    };

    const need = classifyRequest(cleanPrompt, body);
    const startedAt = Date.now();
    const ranked = rankProviders(providers, need, startedAt);
    const deadline = startedAt + REQUEST_BUDGET_MS;
    let attempts = 0;
    let lastStatus = 502;
    let lastDetail = '';

    // The first provider that answers wins. Two attempts at most, so one question still costs at
    // most two model calls no matter how many providers are configured.
    for (const provider of ranked.slice(0, MAX_UPSTREAM_ATTEMPTS)) {
      const left = deadline - Date.now();
      if (left < 3000) break;
      attempts += 1;
      noteRequestStart(provider);
      const result = await callProvider(
        provider,
        {
          cleanPrompt,
          imageBase64: body?.inlineImageBase64,
          mimeType: body?.mimeType,
          audioBase64: body?.inlineAudioBase64,
          audioMimeType: body?.audioMimeType,
        },
        Math.min(PROVIDER_TIMEOUT_MS, left)
      );
      if (result.ok && result.text) {
        noteSuccess(provider, result);
        return respond({
          text: sanitizeProfanityOutput(String(result.text).trim()),
          transcript: result.transcript || '',
        });
      }
      noteFailure(provider, result);
      lastStatus = result.status || 502;
      lastDetail = str(result.detail);
    }

    if (attempts === 0) lastDetail = 'ALL_PROVIDERS_COOLING';
    return new Response(
      JSON.stringify({ error: 'AI_UNAVAILABLE' }),
      { status: 502, headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': 'https://dawaya.online' } }
    );
  } catch {
    return new Response(JSON.stringify({ error: 'INTERNAL_EDGE_ERROR' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': 'https://dawaya.online' },
    });
  }
}

export async function onRequestOptions() {
  return new Response(null, {
    status: 204,
    headers: {
      'Access-Control-Allow-Origin': 'https://dawaya.online',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    },
  });
}
