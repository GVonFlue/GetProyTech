// api/audit-prospect.js — the Client Finder's door into the SAME teardown the
// public /audit runs. Server to server only: the caller is the bots service
// (proytech-bots, bot `client-finder`), never a browser.
//
// WHY A SECOND DOOR AND NOT A SECOND TEARDOWN. The public door needs a visitor's
// name, email and mobile, and its last step emails that visitor the report. The
// Client Finder has no visitor: it audits a business that never asked, and
// NOTHING may be sent to them. So this door runs the very same scan, speed test,
// review and rubric (./_audit-net.js, ./_teardown-core.js), then hands the
// report to the CRM's /api/teardown-prospect, which saves it on a NEW lead
// (source "Client Finder teardown") and sends nothing at all.
//
// Body: { step, ... }  Authorization: Bearer <PROSPECT_AUDIT_KEY>
//   check  { sites:[{ website, phone }] }   -> { ok, known:[index] }   (asks the CRM; free)
//   scan   { url }                          -> { ok, host, token, needWork, checked, misses, emails, platform }   (free)
//   speed  { token }                        -> { ok, token, speedRan }   (Google PageSpeed; free)
//   report { token, business }              -> { ok, grade, score, needWork, reportUrl, leadId, topPains, judged, asked }
//                                              or { ok:false, error:'exists' } when the CRM already has them
// The token is the same sealed result the public door uses (AUDIT_SIGNING_KEY).
//
// ORDER, and why: the key is checked FIRST, before the limiter, so a stranger
// cannot even spend our limiter rows. Then the per-step daily cap. Only
// `report` spends on a model (one Sonnet call, the same as the public door).
//
// FAILS CLOSED, naming the variable: PROSPECT_AUDIT_KEY (32+ characters), the
// limiter's three, AUDIT_SIGNING_KEY; for check/report also SITE_LEAD_KEY; for
// report also ANTHROPIC_API_KEY.
import { validateUrl, open, seal, teaser, secretOk } from './_audit.js';
import { scanSite, runPageSpeed, readSite, askClaude, take, hashed, limiterMissing } from './_audit-net.js';
import { reviewAndBuild } from './_teardown-core.js';
import { keyOk, emailsOf, cleanBusiness, cleanSites, REPORT_URL, PROSPECT_CAPS } from './_prospect.js';

export const CRM_TEARDOWN_PROSPECT = 'https://proytech-crm.vercel.app/api/teardown-prospect';
const crmUrl = () => (process.env.CRM_TEARDOWN_PROSPECT || '').trim() || CRM_TEARDOWN_PROSPECT;
const STEPS = ['check', 'scan', 'speed', 'report'];
const KEYS = { check: ['step', 'sites'], scan: ['step', 'url'], speed: ['step', 'token'], report: ['step', 'token', 'business'] };
const WHY = { private: 'private', bad_address: 'bad_address', not_html: 'not_html', http_status: 'blocked', too_many_redirects: 'unreachable', timeout: 'unreachable', tls: 'unreachable', network: 'unreachable' };

/** POST to the CRM with the teardown-kind site key. { ok, status, body }. Never throws. */
export async function askCrm(payload, { fetchImpl = fetch } = {}) {
  try {
    const r = await fetchImpl(crmUrl(), { method: 'POST', headers: { authorization: `Bearer ${process.env.SITE_LEAD_KEY}`, 'content-type': 'application/json' }, body: JSON.stringify(payload) });
    let j = null; try { j = await r.json(); } catch { j = null; }
    return { ok: r.ok && !!j && j.ok === true, status: r.status, body: j };
  } catch { return { ok: false, status: 0, body: null }; }
}

export function makeHandler({ scan = scanSite, speed = runPageSpeed, crawl = readSite, claude = askClaude, crm = askCrm, limit = take, limiterGaps = limiterMissing, now = () => Date.now(), env = process.env } = {}) {
  return async function handler(req, res) {
    const send = (code, body) => res.status(code).json(body);
    if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return send(405, { ok: false, error: 'method' }); }
    if (!keyOk(req.headers && req.headers.authorization, env.PROSPECT_AUDIT_KEY)) {
      if (!secretOk(env.PROSPECT_AUDIT_KEY)) console.error('[audit-prospect] refusing: PROSPECT_AUDIT_KEY is unset or shorter than 32 characters');
      return send(401, { ok: false, error: 'unauthorized' });
    }
    let b = req.body;
    if (typeof b === 'string') { try { b = JSON.parse(b); } catch { b = null; } }
    if (!b || typeof b !== 'object' || Array.isArray(b) || !STEPS.includes(b.step)) return send(400, { ok: false, error: 'invalid', fields: ['step'] });
    const step = b.step;
    const extra = Object.keys(b).filter(k => !KEYS[step].includes(k));
    if (extra.length) return send(400, { ok: false, error: 'invalid', fields: extra.slice(0, 5) });

    const need = [...limiterGaps(), ...(['AUDIT_SIGNING_KEY', ...(step === 'check' || step === 'report' ? ['SITE_LEAD_KEY'] : []), ...(step === 'report' ? ['ANTHROPIC_API_KEY'] : [])]).filter(k => !env[k])];
    if (need.length) { console.error(`[audit-prospect] refusing ${step}: not set on this project: ${need.join(', ')}`); return send(503, { ok: false, error: 'not_configured', missing: need }); }
    const key = env.AUDIT_SIGNING_KEY;
    if (!secretOk(key)) return send(503, { ok: false, error: 'not_configured', missing: ['AUDIT_SIGNING_KEY'] });

    const day = await limit(`site:audit-prospect:${step}`, PROSPECT_CAPS[step], 60 * 24);
    if (day === 'down') return send(503, { ok: false, error: 'limiter_unavailable' });
    if (day === 'limit') { console.error(`[audit-prospect] DAILY CAP HIT for ${step} (${PROSPECT_CAPS[step]})`); return send(429, { ok: false, error: 'daily_cap', step, cap: PROSPECT_CAPS[step] }); }

    try {
      if (step === 'check') {
        const sites = cleanSites(b.sites);
        if (!sites) return send(400, { ok: false, error: 'invalid', fields: ['sites'] });
        const r = await crm({ check: sites });
        if (!r.ok || !Array.isArray(r.body.known)) return send(502, { ok: false, error: 'crm_unavailable', status: r.status });
        return send(200, { ok: true, known: r.body.known.filter(i => Number.isInteger(i) && i >= 0 && i < sites.length) });
      }

      if (step === 'scan') {
        const v = validateUrl(b.url);
        if (!v.ok) return send(400, { ok: false, error: v.why === 'private_name' || v.why === 'ip_literal' ? 'private' : 'bad_address' });
        const host = await limit(`site:audit-prospect-host:${hashed(v.host)}`, PROSPECT_CAPS.perHostScans, 60 * 24);
        if (host === 'down') return send(503, { ok: false, error: 'limiter_unavailable' });
        if (host === 'limit') return send(429, { ok: false, error: 'host_limit' });
        const r = await scan(v.host);
        if (!r.ok) return send(200, { ok: false, error: WHY[r.why] || 'unreachable' });
        const st = r.stack && typeof r.stack === 'object' ? r.stack : null;
        return send(200, { ok: true, host: v.host, token: seal(r.data, key), ...teaser(r.data), emails: emailsOf(r.texts, v.host), platform: st ? String(st.platform || '') : '' });
      }

      const result = open(b.token, key, now());
      if (!result) return send(400, { ok: false, error: 'bad_token' });

      if (step === 'speed') {
        let sp = null;
        try { sp = await speed(`${result.https ? 'https' : 'http'}://${result.host}/`, env.PAGESPEED_API_KEY || ''); } catch { sp = null; }
        result.speed = sp ? { lcpMs: sp.lcpMs, cls: sp.cls, weightBytes: sp.weightBytes, fontOk: sp.fontOk, tapOk: sp.tapOk } : null;
        /* no screenshot travels on this door: the review reads the words only, so nothing can be swapped in */
        result.shot = '';
        return send(200, { ok: true, token: seal(result, key), speedRan: !!(sp && Number.isFinite(sp.lcpMs)) });
      }

      /* step === 'report' */
      const biz = cleanBusiness(b.business);
      if (!biz.ok) return send(400, biz);
      const built = await reviewAndBuild({ result, shot: '', crawl, claude, now, tag: 'audit-prospect' });
      const saved = await crm({
        business: { ...biz.business, website: result.host },
        teardown: { grade: built.report.grade, score: built.report.score, slug: built.slug, topPains: built.topPains, report: built.report, builtOn: built.builtOn },
      });
      if (saved.status === 409 && saved.body && saved.body.error === 'exists') return send(200, { ok: false, error: 'exists', asked: built.asked });
      if (!saved.ok || typeof saved.body.reportUrl !== 'string' || !REPORT_URL.test(saved.body.reportUrl)) {
        console.error('[audit-prospect] TEARDOWN NOT SAVED: the CRM answered', saved.status);
        return send(502, { ok: false, error: 'save_failed', asked: built.asked });
      }
      return send(200, { ok: true, grade: built.report.grade, score: built.report.score, needWork: built.report.needWork, reportUrl: saved.body.reportUrl,
        leadId: String(saved.body.leadId || ''), topPains: built.topPains, judged: built.judged, asked: built.asked });
    } catch (e) {
      console.error('[audit-prospect]', step, String((e && e.message) || e).slice(0, 200));
      return send(502, { ok: false, error: 'failed' });
    }
  };
}
export default makeHandler();
