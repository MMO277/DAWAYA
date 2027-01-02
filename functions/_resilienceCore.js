/**
 * Cascade-failure prevention for Dawaya edge functions.
 * Isolate-local circuit breakers + bulkheads: a failing/slow external
 * service fails fast instead of tying up every request, and one busy
 * section cannot consume the concurrency of the others.
 * State is per-isolate (Cloudflare), so this is a safety valve, not a
 * global coordinator. No retries for non-idempotent calls by default.
 */
export class CircuitOpenError extends Error {
  constructor(service, retryAfterMs) {
    super(`CIRCUIT_OPEN:${service}`);
    this.code = 'CIRCUIT_OPEN'; this.service = service; this.retryAfterMs = retryAfterMs;
  }
}
export class BulkheadFullError extends Error {
  constructor(section) { super(`BULKHEAD_FULL:${section}`); this.code='BULKHEAD_FULL'; this.section=section; }
}

export function createCircuitBreaker({ failureThreshold=5, cooldownMs=30000, now=()=>Date.now() }={}) {
  const state = new Map();
  function entry(service){ if(!state.has(service)) state.set(service,{failures:0,openUntil:0,halfOpenInFlight:false}); return state.get(service); }
  return {
    snapshot(service){ const e=entry(service); return {...e, open:e.openUntil>now()}; },
    async run(service, fn) {
      const e=entry(service); const t=now();
      if (e.openUntil>t) throw new CircuitOpenError(service, e.openUntil-t);
      const halfOpen = e.openUntil>0 && e.openUntil<=t;
      if (halfOpen) {
        if (e.halfOpenInFlight) throw new CircuitOpenError(service, 1000);
        e.halfOpenInFlight=true;
      }
      try {
        const result=await fn();
        e.failures=0; e.openUntil=0; e.halfOpenInFlight=false;
        return result;
      } catch(err) {
        e.halfOpenInFlight=false; e.failures+=1;
        if (halfOpen || e.failures>=failureThreshold) e.openUntil=now()+cooldownMs;
        throw err;
      }
    },
    recordFailure(service){ const e=entry(service); e.failures+=1; if(e.failures>=failureThreshold) e.openUntil=now()+cooldownMs; },
    recordSuccess(service){ const e=entry(service); e.failures=0; e.openUntil=0; e.halfOpenInFlight=false; },
    reset(){ state.clear(); },
  };
}

export function createBulkhead(limits={}) {
  const active=new Map();
  return {
    activeCount(section){ return active.get(section)||0; },
    async run(section, fn) {
      const limit=limits[section] ?? limits.default ?? 50;
      const current=active.get(section)||0;
      if (current>=limit) throw new BulkheadFullError(section);
      active.set(section,current+1);
      try { return await fn(); }
      finally { active.set(section,Math.max(0,(active.get(section)||1)-1)); }
    },
  };
}

export async function withTimeout(fn, timeoutMs, parentSignal) {
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(new Error('UPSTREAM_TIMEOUT')), timeoutMs);
  const onAbort=()=>controller.abort(parentSignal?.reason);
  if (parentSignal) {
    if (parentSignal.aborted) controller.abort(parentSignal.reason);
    else parentSignal.addEventListener('abort',onAbort,{once:true});
  }
  try { return await fn(controller.signal); }
  finally { clearTimeout(timer); if(parentSignal) parentSignal.removeEventListener?.('abort',onAbort); }
}

export const sharedBreaker=createCircuitBreaker();
export const sharedBulkhead=createBulkhead({ai:24,push:32,maintenance:4,auth:32,orders:64,chat:48,default:64});

export function sectionForPath(pathname='') {
  if (pathname.startsWith('/api/ai')) return 'ai';
  if (pathname.startsWith('/api/push')||pathname.includes('push-broadcast')) return 'push';
  if (pathname.startsWith('/api/maintenance')) return 'maintenance';
  if (pathname.startsWith('/api/auth')) return 'auth';
  if (pathname.startsWith('/api/orders')||pathname.startsWith('/api/pharmacy/orders')) return 'orders';
  if (pathname.startsWith('/api/rx-threads')) return 'chat';
  return 'default';
}

export function serviceForUrl(url='') {
  let host='';
  try { host=new URL(String(url)).hostname.toLowerCase(); } catch { return 'external'; }
  const isHost=(domain)=>host===domain||host.endsWith('.'+domain);
  if (host==='firestore.googleapis.com') return 'firestore';
  if (host==='fcm.googleapis.com'||host==='android.googleapis.com') return 'fcm';
  if (isHost('push.apple.com')||isHost('notify.windows.com')||host==='push.services.mozilla.com') return 'web-push';
  if (isHost('brevo.com')) return 'brevo';
  if (isHost('resend.com')) return 'resend';
  if (host==='generativelanguage.googleapis.com') return 'gemini';
  if (isHost('groq.com')) return 'groq';
  if (isHost('openrouter.ai')) return 'openrouter';
  if (host==='oauth2.googleapis.com'||host==='identitytoolkit.googleapis.com') return 'google-auth';
  return host||'external';
}

/**
 * fetch with timeout + circuit breaker. 5xx/429 count as service failures;
 * 4xx (caller error) does not trip the breaker. Retries only when
 * idempotent:true (safe GETs), never for orders/payment/email sends.
 */
export async function resilientFetch(url, init={}, options={}) {
  const fetchFn=options.fetchFn||fetch;
  const service=options.service||serviceForUrl(url);
  const timeoutMs=options.timeoutMs??8000;
  const attempts=options.idempotent ? Math.min(3,(options.retries??1)+1) : 1;
  let lastError;
  for(let attempt=0;attempt<attempts;attempt++){
    try {
      const resp=await sharedBreaker.run(service, async()=>{
        const r=await withTimeout((signal)=>fetchFn(url,{...init,signal:init.signal||signal}),timeoutMs,init.signal);
        if (r.status>=500||r.status===429) {
          const err=new Error(`UPSTREAM_${r.status}`); err.response=r; err.status=r.status; throw err;
        }
        return r;
      });
      return resp;
    } catch(err) {
      if (err?.response) {
        if (attempt+1<attempts) { await sleep(200*(attempt+1)); continue; }
        return err.response; // preserve caller handling of 5xx/429
      }
      lastError=err;
      if (err?.code==='CIRCUIT_OPEN') throw err;
      if (attempt+1<attempts) await sleep(200*(attempt+1));
    }
  }
  throw lastError;
}
const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));

export function degradedJson(section) {
  return new Response(JSON.stringify({
    ok:false,error:'SERVICE_DEGRADED',section,
    message:'الخدمة دي مضغوطة أو واقفة مؤقتًا، باقي دوايا شغال. جرّب تاني بعد شوية.',
  }),{status:503,headers:{'Content-Type':'application/json; charset=utf-8','Retry-After':'30','Cache-Control':'no-store'}});
}
