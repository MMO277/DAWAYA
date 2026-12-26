/**
 * POST /api/maintenance/retention-cleanup
 *
 * Deletes expired order-chat / Rx-thread CONTENT server-side (24h
 * policy, see functions/_retentionCore.js). Triggered hourly by the
 * GitHub Actions schedule (.github/workflows/retention-cleanup.yml)
 * with header x-retention-secret. Fail-closed: allow-listed project
 * only, no/short secret in env -> 503, wrong secret -> 401.
 * Response and logs carry counts only, never message content.
 * Writes use updateTime preconditions, so a message arriving during
 * cleanup is never silently erased (that doc is retried next run).
 */
import {
  ALLOWED_PROJECTS, googleAccessToken, decodeFields, encodeFields, enforceRateLimit,
} from '../../_orderFlowCore.js';
import {
  RETENTION_MS, RETENTION_BATCH_LIMIT, planOrderChatPurge,
  planRxThreadPurge, planPaymentProofPurge, retentionSecretOk, dueQuery,
} from '../../_retentionCore.js';

const reply = (body, status) => new Response(JSON.stringify(body), {
  status,
  headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
});

export async function onRequestPost({ request, env }) {
  try {
    const projectId = String(env.FIREBASE_PROJECT_ID || '').trim();
    if (!ALLOWED_PROJECTS.has(projectId)) return reply({ ok: false, error: 'NOT_CONFIGURED' }, 503);
    if (!(await retentionSecretOk(request.headers.get('x-retention-secret'), env.RETENTION_CLEANUP_SECRET)))
      return reply({ ok: false, error: 'UNAUTHORIZED' }, 401);
    enforceRateLimit('retention-cleanup', 12); // per-isolate abuse brake
    let sa;
    try { sa = JSON.parse(String(env.FIREBASE_SERVICE_ACCOUNT_JSON || '')); } catch { sa = null; }
    if (!sa?.client_email || !sa?.private_key || sa.project_id !== projectId)
      return reply({ ok: false, error: 'NOT_CONFIGURED' }, 503);

    const now = Date.now();
    const accessToken = await googleAccessToken(sa, fetch);
    const base = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents`;
    const headers = { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' };

    const runQuery = async (body) => {
      const resp = await fetch(`${base}:runQuery`, { method: 'POST', headers, body: JSON.stringify(body) });
      if (!resp.ok) throw new Error('runQuery failed');
      const rows = await resp.json();
      return (Array.isArray(rows) ? rows : []).map((r) => r.document).filter(Boolean);
    };

    // Due sets: stamped docs by expiry; legacy docs (no stamp, or a
    // stamp a reply did not slide) by last activity. Planners decide
    // purge vs re-stamp; already-purged docs plan to null.
    const [ordersStamped, ordersLegacy, rxStamped, rxLegacy, proofDue] = await Promise.all([
      runQuery(dueQuery('commerceOrders', 'chatExpiresAt', now)),
      runQuery(dueQuery('commerceOrders', 'updatedAt', now - RETENTION_MS)),
      runQuery(dueQuery('commerceRxThreads', 'retentionExpiresAt', now)),
      runQuery(dueQuery('commerceRxThreads', 'updatedAt', now - RETENTION_MS)),
      // Confirmed payment-proof screenshots expire 24h after settlement.
      runQuery(dueQuery('commerceOrderPaymentProofs', 'expiresAt', now)),
    ]);

    const writes = [];
    let purgedOrderChats = 0;
    let purgedRxThreads = 0;
    let purgedMessages = 0;
    let purgedImages = 0;
    let purgedPaymentProofImages = 0;
    let restamped = 0;

    const collect = (docs, planFn, onPurge) => {
      const seen = new Set();
      for (const doc of docs) {
        if (writes.length >= RETENTION_BATCH_LIMIT * 5) break;
        if (seen.has(doc.name)) continue;
        seen.add(doc.name);
        const plan = planFn(decodeFields(doc.fields), now);
        if (!plan) continue;
        writes.push({
          update: { name: doc.name, fields: encodeFields(plan.patch) },
          updateMask: { fieldPaths: [...Object.keys(plan.patch), ...plan.deleteFields] },
          currentDocument: { updateTime: doc.updateTime },
        });
        if (plan.restamped) restamped += 1;
        else onPurge(plan);
      }
    };

    collect([...ordersStamped, ...ordersLegacy], planOrderChatPurge, (plan) => {
      purgedOrderChats += 1;
      purgedMessages += plan.purgedMessages;
    });
    collect([...rxStamped, ...rxLegacy], planRxThreadPurge, (plan) => {
      purgedRxThreads += 1;
      purgedMessages += plan.purgedMessages;
      if (plan.purgedImage) purgedImages += 1;
    });
    collect(proofDue, planPaymentProofPurge, (plan) => {
      if (plan.purgedImage) purgedPaymentProofImages += 1;
    });

    if (writes.length) {
      const commit = await fetch(`${base}:commit`, {
        method: 'POST', headers, body: JSON.stringify({ writes }),
      });
      // 409/400 = a doc changed mid-run; next hourly run retries it.
      if (!commit.ok && commit.status !== 409 && commit.status !== 400)
        return reply({ ok: false, error: 'CLEANUP_UNAVAILABLE' }, 503);
      if (!commit.ok)
        return reply({ ok: false, error: 'CLEANUP_CONFLICT_RETRY' }, 409);
    }
    return reply({
      ok: true, purgedOrderChats, purgedRxThreads, purgedMessages, purgedImages,
      purgedPaymentProofImages, restamped,
    }, 200);
  } catch {
    return reply({ ok: false, error: 'CLEANUP_UNAVAILABLE' }, 503);
  }
}
