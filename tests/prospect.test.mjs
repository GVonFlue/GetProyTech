// tests/prospect.test.mjs — the Client Finder's door (api/audit-prospect.js)
// and its pure rules (api/_prospect.js). Plain node, no network:
//   node --test tests/*.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { keyOk, emailsOf, cleanBusiness, cleanSites, PROSPECT_CAPS } from '../api/_prospect.js';
import { makeHandler } from '../api/audit-prospect.js';
import { mockScan, mockSpeed, mockSite, mockClaude } from '../api/_audit-mock.js';
import { open } from '../api/_audit.js';

const KEY = 'prospect-key-prospect-key-prospect-key-01';
const SIGN = 'sign-key-sign-key-sign-key-sign-key-0123';
const ENV = { PROSPECT_AUDIT_KEY: KEY, AUDIT_SIGNING_KEY: SIGN, SITE_LEAD_KEY: 'pts_x', ANTHROPIC_API_KEY: 'sk-test' };
const NOW = Date.now();

function call(handler, body, { auth = `Bearer ${KEY}`, method = 'POST' } = {}) {
  return new Promise(resolve => {
    const res = { code: 0, headers: {}, setHeader(k, v) { this.headers[k] = v; }, status(c) { this.code = c; return this; }, json(b) { resolve({ code: this.code, body: b }); } };
    handler({ method, headers: { authorization: auth }, body }, res);
  });
}
function rig(over = {}) {
  const calls = { crm: [], limit: [], claude: 0 };
  const h = makeHandler({
    scan: async host => ({ ...(await mockScan(host)), texts: ['Email us at Office@Acme-Roofing.com or acmeroof@gmail.com', 'noreply@acme-roofing.com designer@webshop.com'] }),
    speed: mockSpeed, crawl: mockSite,
    claude: async x => { calls.claude++; return mockClaude(x); },
    crm: async p => { calls.crm.push(p); return over.crm ? over.crm(p) : (p.check ? { ok: true, status: 200, body: { ok: true, known: [1] } } : { ok: true, status: 200, body: { ok: true, leadId: 'L1', reportUrl: 'https://getproytech.com/report?t=abcdef0123456789' } }); },
    limit: async (bucket, n) => { calls.limit.push([bucket, n]); return over.limit ? over.limit(bucket) : 'ok'; },
    limiterGaps: () => [], now: () => NOW, env: { ...ENV, ...(over.env || {}) },
  });
  return { h, calls };
}

test('keyOk: exact key only, constant-time; a short or unset secret keeps the door shut', () => {
  assert.equal(keyOk(`Bearer ${KEY}`, KEY), true);
  assert.equal(keyOk(KEY, KEY), true);
  assert.equal(keyOk(`Bearer ${KEY}x`, KEY), false);
  assert.equal(keyOk('', KEY), false);
  assert.equal(keyOk('Bearer short', 'short'), false);
  assert.equal(keyOk(`Bearer ${KEY}`, undefined), false);
});

test('emailsOf: own domain first, then free mail; never noreply, a placeholder, a file name or someone else\'s domain', () => {
  const got = emailsOf(['Write to info@acme.com, owner@gmail.com', 'no-reply@acme.com you@example.com logo@2x.png bob@webdesigner.net', 'INFO@ACME.COM'], 'www.acme.com');
  assert.deepEqual(got, ['info@acme.com', 'owner@gmail.com']);
  assert.deepEqual(emailsOf([], 'acme.com'), []);
  assert.deepEqual(emailsOf(['a@sentry.wixpress.com email@email.com'], 'acme.com'), []);
});

test('cleanBusiness / cleanSites: unknown keys refused by name; a company is required; at most 60 sites', () => {
  assert.equal(cleanBusiness({ company: 'Acme', hack: 1 }).ok, false);
  assert.deepEqual(cleanBusiness({ company: 'Acme', hack: 1 }).fields, ['business.hack']);
  assert.equal(cleanBusiness({ phone: '1' }).ok, false);
  assert.equal(cleanBusiness({ company: 'Acme', email: 'not-an-email' }).business.email, '');
  assert.equal(cleanSites([]), null);
  assert.equal(cleanSites(Array.from({ length: 61 }, () => ({ website: 'a.com' }))), null);
  assert.equal(cleanSites([{ website: 'a.com', phone: '316' }]).length, 1);
});

test('the key is checked before anything else: no key, no limiter row, no CRM call', async () => {
  const { h, calls } = rig();
  const r = await call(h, { step: 'scan', url: 'acme.com' }, { auth: 'Bearer nope' });
  assert.equal(r.code, 401);
  assert.equal(calls.limit.length, 0);
  assert.equal(calls.crm.length, 0);
});

test('refuses by name when a variable is missing (fails closed)', async () => {
  const { h } = rig({ env: { ANTHROPIC_API_KEY: '' } });
  const r = await call(h, { step: 'report', token: 'x', business: { company: 'A' } });
  assert.equal(r.code, 503);
  assert.deepEqual(r.body.missing, ['ANTHROPIC_API_KEY']);
});

test('scan: free, sealed token, teaser, published emails only (own domain first)', async () => {
  const { h, calls } = rig();
  const r = await call(h, { step: 'scan', url: 'https://acme-roofing.com/about' });
  assert.equal(r.code, 200);
  assert.equal(r.body.ok, true);
  assert.equal(r.body.host, 'acme-roofing.com');
  assert.deepEqual(r.body.emails, ['office@acme-roofing.com', 'acmeroof@gmail.com']);
  assert.ok(r.body.checked > 0 && r.body.needWork > 0);
  assert.equal(calls.claude, 0, 'a scan never calls the model');
  assert.ok(open(r.body.token, SIGN, NOW), 'the token opens with the signing key');
  assert.ok(calls.limit.some(([b]) => b === 'site:audit-prospect:scan'));
});

test('daily cap: the report step stops at its cap and says which', async () => {
  const { h, calls } = rig({ limit: b => (b === 'site:audit-prospect:report' ? 'limit' : 'ok') });
  const r = await call(h, { step: 'report', token: 'x', business: { company: 'A' } });
  assert.equal(r.code, 429);
  assert.equal(r.body.cap, PROSPECT_CAPS.report);
  assert.equal(calls.claude, 0);
});

test('report: one review, saved to the CRM as a prospect (no visitor, no email), the CRM\'s own link comes back', async () => {
  const { h, calls } = rig();
  const s = await call(h, { step: 'scan', url: 'acme-roofing.com' });
  const sp = await call(h, { step: 'speed', token: s.body.token });
  assert.equal(sp.body.ok, true);
  const r = await call(h, { step: 'report', token: sp.body.token, business: { company: 'Acme Roofing', phone: '(316) 555-0142', city: 'Wichita', state: 'KS', market: 'Wichita', niche: 'roofers', email: 'office@acme-roofing.com' } });
  assert.equal(r.code, 200, JSON.stringify(r.body));
  assert.equal(r.body.reportUrl, 'https://getproytech.com/report?t=abcdef0123456789');
  assert.match(r.body.grade, /^[A-F]$/);
  assert.equal(calls.claude, 1, 'exactly one model call');
  const saved = calls.crm.at(-1);
  assert.deepEqual(Object.keys(saved).sort(), ['business', 'teardown']);
  assert.equal(saved.business.website, 'acme-roofing.com', 'the website comes from the sealed scan, never from the body');
  assert.equal('lead' in saved, false, 'no visitor block: the CRM route for visitors is not used');
});

test('report: a business the CRM already has comes back as exists, and nothing else happens', async () => {
  const { h } = rig({ crm: p => (p.check ? { ok: true, status: 200, body: { ok: true, known: [] } } : { ok: false, status: 409, body: { ok: false, error: 'exists' } }) });
  const s = await call(h, { step: 'scan', url: 'acme-roofing.com' });
  const r = await call(h, { step: 'report', token: s.body.token, business: { company: 'Acme Roofing' } });
  assert.equal(r.body.ok, false);
  assert.equal(r.body.error, 'exists');
});

test('report: a CRM answer without a real report link is a failure, not a success', async () => {
  const { h } = rig({ crm: () => ({ ok: true, status: 200, body: { ok: true, reportUrl: 'https://evil.example/report?t=abcdefgh12' } }) });
  const s = await call(h, { step: 'scan', url: 'acme-roofing.com' });
  const r = await call(h, { step: 'report', token: s.body.token, business: { company: 'Acme Roofing' } });
  assert.equal(r.code, 502);
});

test('check: passes the list to the CRM and returns only valid indexes', async () => {
  const { h, calls } = rig({ crm: () => ({ ok: true, status: 200, body: { ok: true, known: [0, 7, -1, 'x'] } }) });
  const r = await call(h, { step: 'check', sites: [{ website: 'a.com', phone: '' }, { website: 'b.com', phone: '' }] });
  assert.deepEqual(r.body.known, [0]);
  assert.deepEqual(calls.crm[0], { check: [{ website: 'a.com', phone: '' }, { website: 'b.com', phone: '' }] });
});

test('unknown fields and steps are refused by name', async () => {
  const { h } = rig();
  assert.equal((await call(h, { step: 'nuke' })).code, 400);
  const r = await call(h, { step: 'scan', url: 'a.com', email: 'x@y.com' });
  assert.deepEqual(r.body.fields, ['email']);
});
