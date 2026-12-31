/**
 * Cloudflare Pages Function
 * Endpoint: POST /api/auth/request-otp
 * Generates a 6-digit OTP, signs an HMAC-SHA256 challenge token (10-min TTL,
 * with jti + purpose), and delivers the OTP via Brevo (preferred), Resend,
 * or the GAS webhook (only when GAS_EMAIL_SECRET is explicitly set).
 *
 * Fail-closed: requires OTP_SIGNING_SECRET + OTP_DB (D1) + provider +
 * FIREBASE_SERVICE_ACCOUNT_JSON, else 503. Distributed D1 limits:
 * IP 8/10min, email 1/45s + 5/hour, global 300/hour.
 */
import {
  LIMITS, OTP_PURPOSE, OTP_TTL_MS, bumpWindowCounter, claimCooldown,
  corsHeaders, ensureSchema, generateOtp, hashedKey, hmacHex, isOriginAllowed,
  json, maybeCleanup, newJti, otpConfig, signChallenge,
} from '../../_otpCore.js';
import { googleOnly, lookupRegisteredEmail, notRegistered } from '../../_passwordResetCore.js';
import { ALLOWED_PROJECTS } from '../../_orderFlowCore.js';

function buildOtpEmailHtml(otp) {
  const digits = String(otp || '000000').split('');
  const digitCells = digits
    .map(
      (d) =>
        `<td style="padding:0 4px;">
          <div style="width:44px; height:58px; line-height:58px; background:linear-gradient(180deg,#241610 0%,#1D120C 100%); border:2px solid #A63D21; border-radius:14px; font-size:27px; font-weight:800; color:#FFFFFF; font-family:'Segoe UI',Tahoma,Arial,sans-serif; text-align:center; box-shadow:0 0 14px rgba(166, 61, 33, 0.22), inset 0 1px 0 rgba(207,210,157,0.4);">${d}</div>
        </td>`
    )
    .join('');

  return `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"></head>
<body style="margin:0; padding:0; background-color:#1D120C; font-family:'Noto Sans Arabic','Segoe UI',Tahoma,Arial,sans-serif;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#1D120C; padding:24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px; background:#1D120C; border-radius:24px; overflow:hidden; border:1.5px solid #3A2113; box-shadow:0 24px 64px rgba(0,0,0,0.72);">
          <!-- 3D Smart Medical Capsule Hero -->
          <tr>
            <td style="padding:0; background:#1D120C;">
              <img src="https://dawaya.online/otp-capsule-hero.jpg" alt="DAWAYA Smart Capsule Security" width="560" style="display:block; width:100%; height:auto; border:0;" />
            </td>
          </tr>

          <!-- Luminous Brand Ribbon -->
          <tr>
            <td style="background:linear-gradient(90deg,#241610 0%,#3A2113 50%,#241610 100%); border-top:2px solid #A63D21; border-bottom:1px solid rgba(207,210,157,0.2); padding:15px 26px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                <tr>
                  <td style="text-align:right; vertical-align:middle;">
                    <div style="font-size:20px; font-weight:800; color:#FFFFFF;">دوايا <span style="color:#CFD29D;">| DAWAYA</span></div>
                    <div style="font-size:11.5px; color:#F0A173; margin-top:2px;">كبسولة الأمان الطبي المشفّرة</div>
                  </td>
                  <td style="text-align:left; vertical-align:middle;">
                    <span style="display:inline-block; background:rgba(166, 61, 33, 0.14); border:1px solid #A63D21; color:#D97B4F; font-size:11px; font-weight:800; padding:5px 13px; border-radius:999px;">CAPSULE KEY</span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Main Body -->
          <tr>
            <td style="padding:28px 26px 24px 26px; text-align:right; color:#F9E4D8;">
              <h1 style="margin:0 0 10px 0; font-size:21px; font-weight:800; color:#FFFFFF;">تم فتح كبسولة التحقق الخاصة بك</h1>
              <p style="margin:0 0 22px 0; font-size:14px; line-height:1.8; color:#D97B4F;">
                أدخل الشفرة المكوّنة من 6 أرقام داخل تطبيق <strong style="color:#CFD29D;">دوايا</strong> لتفعيل الكبسولة وإعادة تعيين كلمة المرور بأمان فوري:
              </p>

              <!-- 6 Luminous Crystal Tiles -->
              <div style="background:linear-gradient(160deg,#241610 0%,#1D120C 100%); border:1.5px solid rgba(166, 61, 33, 0.38); border-radius:18px; padding:22px 10px; text-align:center; margin-bottom:22px;">
                <div style="font-size:11.5px; font-weight:700; color:#CFD29D; letter-spacing:0.6px; margin-bottom:14px;">شفرة كبسولة الأمان (صالحة لمدة 10 دقائق)</div>
                <table role="presentation" cellpadding="0" cellspacing="0" align="center" dir="ltr" style="margin:0 auto;">
                  <tr>${digitCells}</tr>
                </table>
                <div style="font-size:11.5px; color:#D97B4F; margin-top:14px;">
                  تشفير HMAC-SHA256 • للاستخدام مرة واحدة فقط
                </div>
              </div>

              <!-- Security Notice -->
              <div style="background:rgba(207,210,157,0.07); border-right:3.5px solid #CFD29D; border-radius:10px; padding:12px 15px; font-size:12.5px; line-height:1.7; color:#F3C6A5;">
                <strong style="color:#CFD29D;">تنبيه أمان:</strong> لا تشارك هذه الشفرة مع أي شخص. إذا لم تطلب تغيير كلمة المرور، تجاهل هذه الرسالة وسيبقى حسابك محمياً بالكامل.
              </div>
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="background:#1D120C; border-top:1px solid rgba(255,255,255,0.08); padding:15px 26px; text-align:center;">
              <div style="font-size:11.5px; color:#7A5C44;">
                منظومة الرعاية الصحية الذكية • <strong style="color:#A63D21;">دوايا (DAWAYA)</strong> • <span dir="ltr">dawaya.online</span>
              </div>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

export async function onRequestOptions(context) {
  return new Response(null, { status: 204, headers: corsHeaders(context.request, 'GET, POST, OPTIONS') });
}

export async function onRequestGet(context) {
  return json(corsHeaders(context.request, 'GET, POST, OPTIONS'), 405, { ok: false, error: 'METHOD_NOT_ALLOWED' }, { Allow: 'POST, OPTIONS' });
}

export async function onRequestPost(context) {
  const headers = corsHeaders(context.request, 'GET, POST, OPTIONS');
  try {
    if (!isOriginAllowed(context.request)) {
      return json(headers, 403, { ok: false, error: 'ORIGIN_NOT_ALLOWED' });
    }
    const body = await context.request.json().catch(() => ({}));
    const email = String(body.email || '').trim().toLowerCase();
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return json(headers, 400, { ok: false, error: 'INVALID_EMAIL' });
    }

    const cfg = otpConfig(context.env || {});
    if (!cfg) return json(headers, 503, { ok: false, error: 'OTP_UNAVAILABLE' });

    await ensureSchema(cfg.db);
    maybeCleanup(context, cfg.db);

    const clientIp = context.request.headers.get('cf-connecting-ip') || 'unknown';
    const [ipKey, emailKey] = await Promise.all([
      hashedKey(cfg.signingSecret, 'req-ip', clientIp),
      hashedKey(cfg.signingSecret, 'req-email', email),
    ]);

    const ipLimit = await bumpWindowCounter(cfg.db, ipKey, LIMITS.requestIp);
    if (!ipLimit.ok) {
      return json(headers, 429, { ok: false, error: 'TOO_MANY_REQUESTS', retryAfterSec: ipLimit.retryAfterSec }, { 'Retry-After': String(ipLimit.retryAfterSec) });
    }
    const emailLimit = await bumpWindowCounter(cfg.db, emailKey, LIMITS.requestEmailHour);
    if (!emailLimit.ok) {
      return json(headers, 429, { ok: false, error: 'TOO_MANY_REQUESTS', retryAfterSec: emailLimit.retryAfterSec }, { 'Retry-After': String(emailLimit.retryAfterSec) });
    }
    const globalLimit = await bumpWindowCounter(cfg.db, 'req-global', LIMITS.requestGlobalHour);
    if (!globalLimit.ok) {
      return json(headers, 429, { ok: false, error: 'TOO_MANY_REQUESTS', retryAfterSec: globalLimit.retryAfterSec }, { 'Retry-After': String(globalLimit.retryAfterSec) });
    }
    const cooldownKey = await hashedKey(cfg.signingSecret, 'req-cooldown', email);
    const cooldown = await claimCooldown(cfg.db, cooldownKey, LIMITS.emailCooldownSec);
    if (!cooldown.ok) {
      return json(headers, 429, { ok: false, error: 'COOLDOWN_ACTIVE', retryAfterSec: cooldown.retryAfterSec }, { 'Retry-After': String(cooldown.retryAfterSec) });
    }

    // Registered-email gate (owner decision 2026-12-31): no OTP for an
    // email that is not registered with a password. Fail closed.
    let sa;
    try { sa = JSON.parse(cfg.serviceAccountJson); } catch { sa = null; }
    if (!sa?.client_email || !sa?.private_key || !ALLOWED_PROJECTS.has(sa.project_id)) {
      return json(headers, 503, { ok: false, error: 'OTP_UNAVAILABLE' });
    }
    let found;
    try {
      found = await lookupRegisteredEmail({ projectId: sa.project_id, sa }, email);
    } catch {
      return json(headers, 503, { ok: false, error: 'OTP_UNAVAILABLE' });
    }
    if (!found.registered) return notRegistered(headers);
    if (!found.hasPassword) return googleOnly(headers);
    if (found.disabled) return json(headers, 403, { ok: false, error: 'ACCOUNT_DISABLED' });

    const otp = generateOtp();
    // Keyed hash: without the server secret the challenge token cannot be
    // brute-forced back to the 6-digit code.
    const otpHash = await hmacHex(cfg.signingSecret, `${email}:${otp}`);
    const exp = Date.now() + OTP_TTL_MS;
    const challengeToken = await signChallenge(
      { email, otpHash, exp, jti: newJti(), purpose: OTP_PURPOSE },
      cfg.signingSecret,
    );

    const subject = 'كود استعادة كلمة المرور - دوايا | DAWAYA OTP';
    const html = buildOtpEmailHtml(otp);
    const provider = cfg.provider;
    let sent = false;
    let providerStatus = 0;

    if (provider.kind === 'brevo') {
      const senderEmail = provider.fromEmail.replace(/.*<|>/g, '').trim();
      const resp = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: { 'api-key': provider.key, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sender: { name: 'DAWAYA', email: senderEmail },
          to: [{ email }],
          subject,
          htmlContent: html,
        }),
      });
      sent = resp.ok;
      providerStatus = resp.status;
    } else if (provider.kind === 'resend') {
      const resp = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${provider.key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from: provider.fromEmail, to: [email], subject, html }),
      });
      sent = resp.ok;
      providerStatus = resp.status;
    } else if (provider.kind === 'gas') {
      const resp = await fetch(provider.url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ secret: provider.secret, to: email, subject, html }),
      });
      providerStatus = resp.status;
      if (resp.ok) {
        const txt = await resp.text().catch(() => '');
        sent = !txt || txt.includes('"ok":true') || txt.includes('OK');
      }
    }

    if (!sent) {
      console.error('[DAWAYA OTP] email delivery failed', { provider: provider.kind, providerStatus });
      return json(headers, 502, { ok: false, error: 'EMAIL_DELIVERY_FAILED' });
    }

    return json(headers, 200, { ok: true, challengeToken, expiresInSec: OTP_TTL_MS / 1000 });
  } catch {
    return json(headers, 500, { ok: false, error: 'INTERNAL_ERROR' });
  }
}
