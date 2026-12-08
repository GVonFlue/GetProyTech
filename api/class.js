// api/class.js — signups for the free monthly class, "AI for Local Business"
// (getproytech.com/class). Garrett's #30, Logan's Build 11.
//
// The page posts the signup here. This function forwards it to the CRM's
// existing website-lead door (proytech-crm api/site-lead.js, the same door
// api/score.js uses) with its OWN intake key, and answers the page.
//
// THE SITE KEY IS READ FROM THE ENVIRONMENT AND NOWHERE ELSE.
//   Vercel -> Settings -> Environment Variables:
//     CRM_CLASS_SITE_KEY = an INTAKE key made in the CRM (Settings -> Site keys)
// With it unset (or not shaped like a site key) every signup is answered
// "try again later" and NOTHING IS SENT anywhere.
//
// EVERY SIGNUP GETS THE SAME LEAD SOURCE: "Monthly AI class". The browser
// cannot change it: the body below is built key by key.
//   form    class-YYYY-MM (from data/class.json), or class-next while the date
//           is still a blank, plus " · <src>" when the link carried one
//   page    /class
//
// NOTHING IS SENT TO THE PERSON. No email, no text. Reminders and the replay
// email are drafts that a person sends by hand (see the Bots project doc
// builds/empire-os-and-workshop.md). No text consent is asked for, so no texts.
//
// The month and date come from data/class.json on the server, never from the
// page. While its "date" is still a BLANK, signups are kept for "the next class".
//
// Rate limited with the site's own guard and the same honeypot as /book and
// /score (a hidden "fax" field a person never fills).
import fs from 'node:fs';
import { guard, sweep } from './_guard.js';
import { cleanSrc } from './chat.js';

export const KEY_ENV = 'CRM_CLASS_SITE_KEY';
export const CRM_URL = 'https://proytech-crm.vercel.app/api/site-lead';
export const SOURCE = 'Monthly AI class';
export const PAGE = '/class';
export const HONEYPOT = 'fax';
export const LATER = 'Signups are not working right now. Please try again later.';

const S = (v, n) => (typeof v === 'string' || typeof v === 'number' ? String(v) : '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const siteKey = (env = process.env) => { const k = String(env[KEY_ENV] || '').trim(); return /^pts_[A-Za-z0-9_-]{30,80}$/.test(k) ? k : ''; };

/** data/class.json, or {} when it can't be read. */
export function loadClass() {
  try { return JSON.parse(fs.readFileSync(new URL('../data/class.json', import.meta.url), 'utf8')) || {}; } catch { return {}; }
}
/** A value from class.json counts only when it is filled in: "" and anything
 *  starting "BLANK" are blanks. */
export const filled = v => typeof v === 'string' && v.trim() !== '' && !/^BLANK/i.test(v.trim());
/** The class date as YYYY-MM-DD, or '' while it is a blank. */
export const classDate = c => (filled(c && c.date) && DATE.test(c.date.trim()) ? c.date.trim() : '');

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export function longDate(d) {
  const m = DATE.exec(d || ''); if (!m) return '';
  const dt = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return `${DAYS[dt.getUTCDay()]}, ${MONTHS[dt.getUTCMonth()]} ${dt.getUTCDate()}`;
}

/** What is sent to the CRM for one signup, or the names of what is missing. */
export function payload(b, cls = {}) {
  const src0 = b && typeof b === 'object' ? b : {};
  const fields = [];
  const first = S(src0.firstName, 59), last = S(src0.lastName, 60);
  const business = S(src0.business, 160);
  const email = S(src0.email, 160).toLowerCase(), phone = S(src0.phone, 40);
  if (!first) fields.push('firstName');
  if (!last) fields.push('lastName');
  if (!business) fields.push('business');
  if (!EMAIL.test(email)) fields.push('email');
  const digits = phone.replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '');
  if (phone && digits.length !== 10) fields.push('phone');     // optional, but if typed it must be a real number
  const d = classDate(cls);
  const src = cleanSrc(src0.src);
  const form = (d ? `class-${d.slice(0, 7)}` : 'class-next') + (src ? ` · ${src}` : '');
  const when = d ? `${d} class` : 'next class (date not set yet)';
  const body = {
    kind: 'lead', source: SOURCE, form, page: PAGE,
    name: [first, last].join(' ').trim(), email, phone: phone ? digits : '',
    message: `Registered for the ${when}. Business: ${business}`,
  };
  return { ok: !fields.length, body, fields };
}

export function page(title, inner) {
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>${esc(title)} | ProyTech</title><link rel="stylesheet" href="/css/pt-site.css?v=3"></head><body><main><section class="sec sec-dark" style="min-height:100vh"><div class="wrap" style="max-width:680px">${inner}</div></section></main></body></html>`;
}
export function doneHtml(cls) {
  const d = classDate(cls);
  const when = d ? `${esc(longDate(d))}${filled(cls.time) ? ' · ' + esc(cls.time) : ''}` : 'We’ll email you the date and the link.';
  const join = d && filled(cls.meetUrl) && /^https:\/\/meet\.google\.com\//.test(cls.meetUrl) ? `<p>Join here: <a href="${esc(cls.meetUrl)}" style="color:var(--ice)">${esc(cls.meetUrl)}</a></p>` : '';
  return page('You’re in', `<h1 style="font-size:2rem">You’re in.</h1><p class="lede">${when}</p>${join}<p><i>Bring one question about your business. We’ll answer as many as we can live.</i></p>`);
}
export const messageHtml = text => page('AI for Local Business', `<h1 style="font-size:1.8rem">AI for Local Business</h1><p class="lede">${esc(text)}</p><p style="margin-top:26px"><a class="btn btn-o" href="/class">Back to the signup</a></p>`);

export default async function handler(req, res) {
  const gate = await guard(req, res, { name: 'class', perIp: 30, windowMin: 10, perDay: 500, maxChars: 2000 });
  if (!gate.ok) return;
  sweep();
  const b = req.body && typeof req.body === 'object' ? req.body : {};
  const asJson = /application\/json/i.test(String((req.headers && req.headers['content-type']) || ''));
  res.setHeader('Cache-Control', 'no-store');
  const out = (code, json, html) => (asJson ? res.status(code).json(json) : (res.setHeader('Content-Type', 'text/html; charset=utf-8'), res.status(code).send(html)));
  const cls = loadClass();

  try {
    if (S(b[HONEYPOT], 10)) return out(200, { ok: true }, doneHtml(cls));   // a bot: answered like a success, nothing sent

    const key = siteKey();
    if (!key) {
      console.error(`[class] ${KEY_ENV} is not set on this project (or is not a site key): nothing was sent to the CRM`);
      return out(503, { ok: false, error: LATER }, messageHtml(LATER));
    }
    const p = payload(b, cls);
    if (!p.ok) return out(400, { ok: false, error: 'Some details are missing.', fields: p.fields }, messageHtml('Some details are missing. Go back and fill in your name, business and email.'));

    const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), 12000);
    let r, j = null;
    try {
      r = await fetch(CRM_URL, { method: 'POST', signal: ctl.signal, headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` }, body: JSON.stringify(p.body) });
      j = await r.json().catch(() => null);
    } finally { clearTimeout(timer); }

    if (r.status === 400) return out(400, { ok: false, error: 'Some details could not be read.' }, messageHtml('Some details could not be read. Go back and check your email and mobile number.'));
    if (!(r.ok && j && j.ok)) {
      console.error(`[class] the CRM did not take the signup (status ${r.status})`);
      return out(502, { ok: false, error: LATER }, messageHtml(LATER));
    }
    return out(200, { ok: true }, doneHtml(cls));
  } catch (e) {
    console.error('[class]', String((e && e.name) || 'error'));
    return out(502, { ok: false, error: LATER }, messageHtml(LATER));
  }
}
