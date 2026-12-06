/**
 * TEMPORARY read-only counter for the pre-HARDLOCK-11 order migration.
 * Endpoint: GET /api/migrate-count
 *
 * Returns counts only: how many order documents still carry the customer's phone or
 * address, and of those how many already have a commerceOrderContacts document. No
 * content, no ids, nothing else. Deleted as soon as the number is read.
 */

const PROJECT_ID = 'dawaya-343f8';
const BASE = `https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/(default)/documents`;

function toBase64Url(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function pemToArrayBuffer(pem) {
  const body = String(pem || '')
    .replace(/-----BEGIN PRIVATE KEY-----/, '')
    .replace(/-----END PRIVATE KEY-----/, '')
    .replace(/\s+/g, '');
  const bin = atob(body);
  const buf = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) buf[i] = bin.charCodeAt(i);
  return buf.buffer;
}

async function getToken(sa) {
  const now = Math.floor(Date.now() / 1000);
  const header = toBase64Url(new TextEncoder().encode(JSON.stringify({ alg: 'RS256', typ: 'JWT' })));
  const claim = toBase64Url(
    new TextEncoder().encode(
      JSON.stringify({
        iss: sa.client_email,
        scope: 'https://www.googleapis.com/auth/datastore',
        aud: 'https://oauth2.googleapis.com/token',
        iat: now,
        exp: now + 3600,
      })
    )
  );
  const input = `${header}.${claim}`;
  const key = await crypto.subtle.importKey(
    'pkcs8',
    pemToArrayBuffer(sa.private_key),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(input));
  const assertion = `${input}.${toBase64Url(new Uint8Array(sig))}`;
  const resp = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: `grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=${encodeURIComponent(assertion)}`,
  });
  const data = await resp.json();
  return data.access_token;
}

export async function onRequestGet(context) {
  const headers = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' };
  const saJson = String(context.env?.FIREBASE_SERVICE_ACCOUNT_JSON || '').trim();
  if (!saJson) return new Response(JSON.stringify({ ok: false }), { status: 503, headers });
  try {
    const token = await getToken(JSON.parse(saJson));
    let pageToken = '';
    let total = 0;
    let withPhone = 0;
    let withAddress = 0;
    let withEither = 0;
    let contactsExist = 0;
    do {
      const url = `${BASE}/commerceOrders?pageSize=300${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''}`;
      const resp = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
      if (!resp.ok) return new Response(JSON.stringify({ ok: false, status: resp.status }), { status: 503, headers });
      const data = await resp.json();
      const docs = Array.isArray(data.documents) ? data.documents : [];
      total += docs.length;
      for (const d of docs) {
        const f = d.fields || {};
        const phone = Boolean(f.savedPhone);
        const address = Boolean(f.savedAddress);
        if (phone) withPhone += 1;
        if (address) withAddress += 1;
        if (!phone && !address) continue;
        withEither += 1;
        const id = String(d.name || '').split('/').pop();
        const c = await fetch(`${BASE}/commerceOrderContacts/${id}`, { headers: { Authorization: `Bearer ${token}` } });
        if (c.ok) contactsExist += 1;
      }
      pageToken = data.nextPageToken || '';
    } while (pageToken);
    return new Response(
      JSON.stringify({ ok: true, total, withPhone, withAddress, withEither, contactsExist }),
      { status: 200, headers }
    );
  } catch {
    return new Response(JSON.stringify({ ok: false }), { status: 500, headers });
  }
}
