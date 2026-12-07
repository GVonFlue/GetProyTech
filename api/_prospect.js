// api/_prospect.js — the pure rules behind /api/audit-prospect (the Client
// Finder's server-to-server door into the teardown). No network, no env reads
// at import. Underscore prefix: not a route. Tested in tests/prospect.test.mjs.
import { createHash, timingSafeEqual } from 'node:crypto';

/* ------------------------------------------------------------- the key */

/** The caller's bearer token against PROSPECT_AUDIT_KEY, in constant time.
 *  A key shorter than 32 characters is treated as unset: the door stays shut. */
export function keyOk(header, secret) {
  if (typeof secret !== 'string' || secret.length < 32) return false;
  const got = String(header || '').replace(/^Bearer\s+/i, '').trim();
  if (!got) return false;
  const a = createHash('sha256').update(got).digest(), b = createHash('sha256').update(secret).digest();
  return timingSafeEqual(a, b);
}

/* -------------------------------------------------- public email addresses */

/* The Client Finder may only draft an EMAIL to a cold business (never a text),
   so it needs an address the business itself published. We read it off the
   pages the teardown already read; we never guess one (info@ + domain), never
   buy one, and never use one that looks like a platform's or a placeholder. */
const EMAIL_RE = /[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9.-]{1,190}\.[A-Za-z]{2,24}/g;
const JUNK_LOCAL = /^(no-?reply|do-?not-?reply|donotreply|mailer-daemon|postmaster|abuse|privacy|webmaster|example|test|user|name|your(name|email)?|email|someone|john(doe)?|jane(doe)?)$/i;
const JUNK_DOMAIN = /(^|\.)(example\.(com|org|net)|domain\.com|email\.com|yourdomain\.com|yoursite\.com|sentry\.io|sentry-next\.wixpress\.com|wixpress\.com|wix\.com|godaddy\.com|squarespace\.com|mysite\.com|company\.com|test\.com|sentry\.wixpress\.com)$/i;
const FILE_TAIL = /\.(png|jpe?g|gif|webp|svg|css|js)$/i;
const FREE_MAIL = /(^|\.)(gmail|yahoo|outlook|hotmail|icloud|aol|msn|live|comcast|att|sbcglobal|cox|me)\.(com|net)$/i;
const baseOf = h => String(h || '').toLowerCase().replace(/^www\./, '');

/** Up to 3 published addresses from the pages' text, best first: the site's
 *  own domain, then a free-mail inbox (common for small shops), nothing else.
 *  An address on some other business's domain is dropped (it is usually the
 *  web designer's). */
export function emailsOf(texts, host) {
  const own = baseOf(host);
  const seen = new Set(), ownList = [], freeList = [];
  for (const t of Array.isArray(texts) ? texts : []) {
    for (const m of String(t || '').match(EMAIL_RE) || []) {
      const e = m.replace(/^[._%+-]+|[._-]+$/g, '').toLowerCase();
      if (seen.has(e)) continue;
      seen.add(e);
      const [local, domain] = e.split('@');
      if (!local || !domain || JUNK_LOCAL.test(local) || JUNK_DOMAIN.test(domain) || FILE_TAIL.test(e)) continue;
      if (domain === own || domain.endsWith('.' + own) || own.endsWith('.' + domain)) ownList.push(e);
      else if (FREE_MAIL.test(domain)) freeList.push(e);
    }
  }
  return [...ownList, ...freeList].slice(0, 3);
}

/* ------------------------------------------------------------- the body */

const S = (v, n) => (v == null ? '' : String(v)).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const BIZ_KEYS = ['company', 'phone', 'city', 'state', 'businessType', 'market', 'niche', 'email', 'placeId'];

/** The business block the bot sends with a report. Unknown keys refused by name. */
export function cleanBusiness(b) {
  if (!b || typeof b !== 'object' || Array.isArray(b)) return { ok: false, error: 'invalid', fields: ['business'] };
  const extra = Object.keys(b).filter(k => !BIZ_KEYS.includes(k));
  if (extra.length) return { ok: false, error: 'invalid', fields: extra.slice(0, 5).map(k => 'business.' + k) };
  const company = S(b.company, 160);
  if (!company) return { ok: false, error: 'invalid', fields: ['business.company'] };
  const email = S(b.email, 200).toLowerCase();
  return { ok: true, business: { company, phone: S(b.phone, 40), city: S(b.city, 80), state: S(b.state, 40), businessType: S(b.businessType, 80),
    market: S(b.market, 60), niche: S(b.niche, 60), email: /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) ? email : '', placeId: S(b.placeId, 200) } };
}

/** The dedupe list for step 'check': at most 60 { website, phone }. */
export function cleanSites(list) {
  if (!Array.isArray(list) || !list.length || list.length > 60) return null;
  return list.map(x => ({ website: S(x && x.website, 300), phone: S(x && x.phone, 40) }));
}

export const REPORT_URL = /^https:\/\/(www\.)?getproytech\.com\/report\?t=[A-Za-z0-9_-]{8,128}$/;

/* Caps for the whole door, per day (Central). The bot's own weekly cap is 15
   reports; these only stop a runaway or a leaked key. */
export const PROSPECT_CAPS = { check: 40, scan: 80, speed: 40, report: 15, perHostScans: 2 };
