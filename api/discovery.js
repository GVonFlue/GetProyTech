import { guard, sweep } from './_guard.js';
// api/discovery.js — the pre-meeting discovery questionnaire (getproytech.com/discovery).
//
// Two sinks, so one being down never loses the answers:
//   1. SHEETS_WEBHOOK_URL with type 'discovery' (and tab 'Discovery'): the
//      full answers, every field, one row per submission.
//   2. The CRM's website-lead door (proytech-crm api/site-lead.js) with the
//      same intake key the score quiz uses (CRM_SCORE_SITE_KEY). This is what
//      emails the owners right away. That door always makes a NEW lead, so the
//      prospect's existing lead is named in the message by its ?ref id and the
//      two are merged by hand. The message is capped at 2,000 characters by
//      the CRM, so it carries the short version; the sheet has the rest.
// Success is reported if EITHER sink took it. With both down the page is told
// to try again, and the full payload is logged as one recoverable line.

const CRM_URL = 'https://proytech-crm.vercel.app/api/site-lead';
const S = (v, n = 1500) => (v == null ? '' : Array.isArray(v) ? v.join(', ') : String(v))
  .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, ' ').trim().slice(0, n);

const FIELDS = ['ref', 'name', 'business', 'role', 'phone', 'email', 'links', 'what', 'years', 'hours',
  'different', 'best_customers', 'busy_slow', 'found_by', 'tried', 'spend_now', 'problem', 'success',
  'want_busier', 'events', 'ready', 'budget_monthly', 'budget_setup', 'start', 'decider', 'anything_else'];

function shortMessage(p) {
  const lines = [
    p.ref && `Existing CRM lead: ${p.ref} (merge this into it)`,
    p.business && `Business: ${p.business}${p.role ? ` (${p.role})` : ''}`,
    p.problem && `Biggest problem: ${p.problem}`,
    p.success && `Success in 6 months: ${p.success}`,
    p.found_by && `Found by now: ${p.found_by}`,
    p.ready && `Ready to invest: ${p.ready}`,
    p.budget_monthly && `Monthly budget: ${p.budget_monthly}`,
    p.budget_setup && `Setup budget: ${p.budget_setup}`,
    p.start && `Start: ${p.start}`,
    p.decider && `Decides: ${p.decider}`,
    'Full answers are in the Discovery tab of the onboarding sheet.'
  ].filter(Boolean);
  let out = '';
  for (const l of lines) { if ((out + l).length > 1900) break; out += (out ? '\n' : '') + l; }
  return out;
}

export default async function handler(req, res) {
  const gate = await guard(req, res, { name: 'discovery', perIp: 6, windowMin: 10, perDay: 300, maxChars: 30000 });
  if (!gate.ok) return;
  sweep();

  const body = req.body && typeof req.body === 'object' ? req.body : {};
  if (body.website_url) return res.status(200).json({ ok: true });        // honeypot
  const p = {};
  for (const k of FIELDS) p[k] = S(body[k], k === 'ref' ? 40 : 1500);
  if (!p.name || (!p.email && !p.phone)) return res.status(400).json({ ok: false, error: 'Name and a phone or email are needed.' });

  let sheetOk = false, crmOk = false;
  const hook = process.env.SHEETS_WEBHOOK_URL;
  if (hook) {
    try {
      const r = await fetch(hook, { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...p, type: 'discovery', tab: 'Discovery', submitted_at: new Date().toISOString() }) });
      sheetOk = r.ok;
      if (!r.ok) console.error('discovery: sheet responded', r.status);
    } catch (e) { console.error('discovery: sheet failed', String(e).slice(0, 200)); }
  } else console.error('discovery: SHEETS_WEBHOOK_URL is not set');

  const key = process.env.CRM_SCORE_SITE_KEY;
  if (key) {
    try {
      const r = await fetch(CRM_URL, { method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
        body: JSON.stringify({ kind: 'lead', source: 'Discovery questionnaire', form: 'discovery',
          name: p.name.slice(0, 120), email: p.email.slice(0, 200), phone: p.phone.slice(0, 40),
          page: '/discovery', message: shortMessage(p), fields: { timeline: p.start.slice(0, 120) } }) });
      crmOk = r.ok;
      if (!r.ok) console.error('discovery: crm responded', r.status);
    } catch (e) { console.error('discovery: crm failed', String(e).slice(0, 200)); }
  } else console.error('discovery: CRM_SCORE_SITE_KEY is not set');

  if (!sheetOk && !crmOk) {
    console.error('DISCOVERY_UNDELIVERED ' + JSON.stringify(p));
    return res.status(502).json({ ok: false, error: 'Could not save. Please try again.' });
  }
  return res.status(200).json({ ok: true });
}
