// api/christmas-signup.js — the email signup on getproytech.com/christmas.
//
// The page posts { firstName, email, emailConsent, plan[], fax } here. This
// function forwards it to the CRM's existing website-lead door
// (proytech-crm api/site-lead.js) with the site's INTAKE key, so a signup
// becomes a new lead in the CRM (labelled Website lead, source
// "Wichita Christmas calendar") and the owners get the usual alert email.
// Nothing new is created in the CRM: no table, no route, no mail path.
//
// THE SITE KEY IS READ FROM THE ENVIRONMENT AND NOWHERE ELSE. It is the same
// intake key the score quiz uses (CRM_SCORE_SITE_KEY), so no new Vercel
// variable is needed. With it unset every submission is answered "try again
// later" and NOTHING IS SENT anywhere.
//
// CONSENT: email only. The box must be ticked (the boolean true); its exact
// wording rides along in the lead's note, so "they agreed" can always be
// answered with "to what". No phone is asked for, so nobody is texted from
// this form.
//
// Rate limited with the site's own guard, plus the same hidden "fax" honeypot
// /book and /score use.
import { guard, sweep } from './_guard.js';
import { siteKey, KEY_ENV, CRM_URL } from './score.js';

export const SOURCE = 'Wichita Christmas calendar';
export const FORM = 'christmas';
export const HONEYPOT = 'fax';
export const CONSENT_TEXT = "Email me when new Wichita Christmas events are added and when next year's calendar is out. I can unsubscribe anytime.";
export const LATER = 'That did not go through. Try again in a minute.';

const S = (v, n) => (typeof v === 'string' || typeof v === 'number' ? String(v) : '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** What is sent to the CRM, built key by key so nothing else the browser sent
 *  rides along. -> { ok, body, fields } */
export function payload(b) {
  const src = b && typeof b === 'object' ? b : {};
  const fields = [];
  const name = S(src.firstName, 59);
  const email = S(src.email, 160).toLowerCase();
  if (!name) fields.push('firstName');
  if (!EMAIL.test(email)) fields.push('email');
  if (src.emailConsent !== true) fields.push('emailConsent');
  const plan = (Array.isArray(src.plan) ? src.plan : []).slice(0, 40).map(p => S(p, 140)).filter(Boolean);
  const message = [
    `Signed up on the Wichita Christmas calendar for email updates. Consent (box ticked): "${CONSENT_TEXT}"`,
    plan.length ? `Their plan (${plan.length}): ${plan.join(' | ')}` : 'No events on their plan yet.',
  ].join(' ').slice(0, 2000);
  const body = { kind: 'lead', source: SOURCE, form: FORM, page: '/christmas', name, email, message };
  return { ok: !fields.length, body, fields };
}

export default async function handler(req, res) {
  const gate = await guard(req, res, { name: 'christmas-signup', perIp: 8, windowMin: 10, perDay: 1500, maxChars: 8000 });
  if (!gate.ok) return;
  sweep();
  res.setHeader('Cache-Control', 'no-store');
  const b = req.body && typeof req.body === 'object' ? req.body : {};
  try {
    /* a bot filled the hidden field: answered like a success, nothing sent */
    if (S(b[HONEYPOT], 10)) return res.status(200).json({ ok: true });
    const key = siteKey();
    if (!key) {
      console.error(`[christmas-signup] ${KEY_ENV} is not set on this project (or is not a site key): nothing was sent to the CRM`);
      return res.status(503).json({ ok: false, error: LATER });
    }
    const p = payload(b);
    if (!p.ok) return res.status(400).json({ ok: false, error: 'Add your first name, a real email, and tick the box.', fields: p.fields });
    const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), 12000);
    let r, j = null;
    try {
      r = await fetch(CRM_URL, { method: 'POST', signal: ctl.signal, headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` }, body: JSON.stringify(p.body) });
      j = await r.json().catch(() => null);
    } finally { clearTimeout(timer); }
    if (r.ok && j && j.ok) return res.status(200).json({ ok: true });
    console.error(`[christmas-signup] the CRM did not save the signup (status ${r.status})`);
    return res.status(502).json({ ok: false, error: LATER });
  } catch (e) {
    console.error('[christmas-signup]', String((e && e.name) || 'error'));
    return res.status(502).json({ ok: false, error: LATER });
  }
}
