// api/christmas-suggest.js — the suggestion box on getproytech.com/christmas.
//
// Visitors tell us about an event we missed, or an idea to make the page
// better. The page posts { type, what, when, link, name, email, fax } here and
// this function forwards it to the CRM's existing website-lead door
// (proytech-crm api/site-lead.js) with the site's INTAKE key, exactly like
// api/christmas-signup.js. Nothing new is created in the CRM: no table, no
// route, no mail path. The owners get the usual alert email and the
// suggestion lands as a lead with source "Christmas calendar suggestion",
// so it can be filtered out of the sales pipeline by that source.
//
// WHY AN EMAIL IS REQUIRED: the CRM door refuses a lead with no email or
// phone, and we want to be able to reply "added it, thanks". No phone is
// asked for, so nobody is texted from this form, and no marketing consent is
// asked for or implied: the note says it was a suggestion, not a signup.
//
// THE SITE KEY IS READ FROM THE ENVIRONMENT AND NOWHERE ELSE (score.js
// siteKey). With it unset every submission is answered "try again later" and
// NOTHING IS SENT anywhere. Rate limited with the site's own guard, plus the
// same hidden "fax" honeypot the other forms use.
import { guard, sweep } from './_guard.js';
import { siteKey, KEY_ENV, CRM_URL } from './score.js';

export const SOURCE = 'Christmas calendar suggestion';
export const FORM = 'christmas-suggest';
export const HONEYPOT = 'fax';
export const TYPES = Object.freeze({ event: 'An event to add', idea: 'An idea to make the page better' });
export const LATER = 'That did not go through. Try again in a minute.';

const S = (v, n) => (typeof v === 'string' || typeof v === 'number' ? String(v) : '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/* only an http(s) link rides along; anything else is dropped, not "fixed" */
const LINK = v => { const s = S(v, 300); return /^https?:\/\/[^\s]+\.[^\s]+$/i.test(s) ? s : ''; };

/** What is sent to the CRM, built key by key so nothing else the browser sent
 *  rides along. -> { ok, body, fields } */
export function payload(b) {
  const src = b && typeof b === 'object' ? b : {};
  const fields = [];
  const type = Object.prototype.hasOwnProperty.call(TYPES, src.type) ? src.type : '';
  const what = S(src.what, 800);
  const when = S(src.when, 200);
  const link = LINK(src.link);
  const name = S(src.name, 59);
  const email = S(src.email, 160).toLowerCase();
  if (!type) fields.push('type');
  if (what.length < 3) fields.push('what');
  if (!EMAIL.test(email)) fields.push('email');
  const message = [
    `Suggestion from the Wichita Christmas calendar (not a sales inquiry, no marketing consent given). ${TYPES[type] || 'Suggestion'}: ${what}`,
    when && `When and where: ${when}.`,
    link && `Link: ${link}`,
  ].filter(Boolean).join(' ').slice(0, 2000);
  const body = { kind: 'lead', source: SOURCE, form: FORM, page: '/christmas', name: name || 'Christmas calendar visitor', email, message };
  return { ok: !fields.length, body, fields };
}

export default async function handler(req, res) {
  const gate = await guard(req, res, { name: 'christmas-suggest', perIp: 6, windowMin: 10, perDay: 800, maxChars: 6000 });
  if (!gate.ok) return;
  sweep();
  res.setHeader('Cache-Control', 'no-store');
  const b = req.body && typeof req.body === 'object' ? req.body : {};
  try {
    /* a bot filled the hidden field: answered like a success, nothing sent */
    if (S(b[HONEYPOT], 10)) return res.status(200).json({ ok: true });
    const key = siteKey();
    if (!key) {
      console.error(`[christmas-suggest] ${KEY_ENV} is not set on this project (or is not a site key): nothing was sent to the CRM`);
      return res.status(503).json({ ok: false, error: LATER });
    }
    const p = payload(b);
    if (!p.ok) return res.status(400).json({ ok: false, error: 'Tell us what it is and leave a real email so we can thank you.', fields: p.fields });
    const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), 12000);
    let r, j = null;
    try {
      r = await fetch(CRM_URL, { method: 'POST', signal: ctl.signal, headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` }, body: JSON.stringify(p.body) });
      j = await r.json().catch(() => null);
    } finally { clearTimeout(timer); }
    if (r.ok && j && j.ok) return res.status(200).json({ ok: true });
    console.error(`[christmas-suggest] the CRM did not save the suggestion (status ${r.status})`);
    return res.status(502).json({ ok: false, error: LATER });
  } catch (e) {
    console.error('[christmas-suggest]', String((e && e.name) || 'error'));
    return res.status(502).json({ ok: false, error: LATER });
  }
}
