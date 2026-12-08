// tests/class.test.mjs — the free monthly class (/class, /class/replay,
// api/class.js, data/class.json). Plain node, no dependencies, the CRM played
// by a stubbed fetch. The key below is a test value, not a secret.
//
// What is asserted:
//   key unset       "try again later" and nothing leaves the function
//   lead source     every signup goes to the CRM as "Monthly AI class", page
//                   /class, form class-YYYY-MM (class-next while the date is a
//                   blank) plus " · <src>"; nothing the browser sends can change it
//   blanks          data/class.json ships with date and teacher as BLANKs, and
//                   no class date is written into either page
//   nothing sent    no email, no text: the only request is the one to the CRM
//   shell           footer identical to suite.html; replay page is noindex
//   no prices       no dollar amounts on the class pages
//   node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import handler, { KEY_ENV, CRM_URL, SOURCE, LATER, payload, loadClass, classDate, filled, longDate } from '../api/class.js';

const read = f => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const KEY = 'pts_' + 'c'.repeat(43);
const SUB = (o = {}) => ({ firstName: 'Sam', lastName: 'Reed', business: 'Reed Roofing', email: 'Sam@Reed.test', phone: '', src: 'Jumpstart', fax: '', ...o });
const ENV_KEYS = [KEY_ENV, 'SUPABASE_URL', 'VITE_SUPABASE_URL', 'SUPABASE_ANON_KEY', 'SITE_LIMIT_SALT'];
const realFetch = globalThis.fetch;

async function hit(body, { env = { [KEY_ENV]: KEY }, crm = () => ({ status: 200, json: { ok: true, id: 'lead-1' } }), type = 'application/json' } = {}) {
  const old = {}; for (const k of ENV_KEYS) { old[k] = process.env[k]; delete process.env[k]; }
  Object.assign(process.env, env);
  const calls = [], logs = [], origErr = console.error;
  console.error = (...a) => logs.push(a.join(' '));
  globalThis.fetch = async (url, init = {}) => {
    const call = { url: String(url), headers: init.headers || {}, body: init.body ? JSON.parse(init.body) : null };
    calls.push(call);
    const a = crm(call);
    return { ok: a.status >= 200 && a.status < 300, status: a.status, json: async () => a.json };
  };
  const res = { code: 0, body: null, html: null, headers: {} };
  res.status = c => { res.code = c; return res; }; res.json = b => { res.body = b; return res; }; res.send = h => { res.html = h; return res; };
  res.setHeader = (k, v) => { res.headers[k.toLowerCase()] = v; }; res.end = () => res;
  try { await handler({ method: 'POST', headers: { 'content-type': type, 'x-forwarded-for': '10.2.2.2' }, socket: {}, body }, res); }
  finally { console.error = origErr; globalThis.fetch = realFetch; for (const k of ENV_KEYS) { if (old[k] === undefined) delete process.env[k]; else process.env[k] = old[k]; } }
  return { res, calls, logs, all: JSON.stringify([res.body, res.html, logs]) };
}

test('KEY UNSET: try again later, nothing sent', async () => {
  for (const env of [{}, { [KEY_ENV]: '' }, { [KEY_ENV]: 'nope' }]) {
    const w = await hit(SUB(), { env });
    assert.equal(w.res.code, 503);
    assert.deepEqual(w.res.body, { ok: false, error: LATER });
    assert.equal(w.calls.length, 0);
    assert.ok(w.logs.some(l => l.includes(KEY_ENV)));
  }
  assert.equal(KEY_ENV, 'CRM_CLASS_SITE_KEY');
});

test('LEAD SOURCE: one call to the CRM, source "Monthly AI class", key only as bearer', async () => {
  const w = await hit(SUB({ source: 'Hacked', form: 'x', page: '/evil', kind: 'client' }));
  assert.equal(w.res.code, 200);
  assert.deepEqual(w.res.body, { ok: true });
  assert.equal(w.calls.length, 1, 'the CRM is the only request: no email, no text');
  const c = w.calls[0];
  assert.equal(c.url, CRM_URL);
  assert.equal(c.headers.authorization, 'Bearer ' + KEY);
  assert.equal(SOURCE, 'Monthly AI class');
  assert.equal(c.body.source, 'Monthly AI class');
  assert.equal(c.body.kind, 'lead');
  assert.equal(c.body.page, '/class');
  assert.equal(c.body.form, 'class-next · jumpstart', 'date is still a BLANK in data/class.json');
  assert.equal(c.body.email, 'sam@reed.test');
  assert.deepEqual(Object.keys(c.body).sort(), ['email', 'form', 'kind', 'message', 'name', 'page', 'phone', 'source']);
  assert.ok(!w.all.includes(KEY));
});

test('FORM: class-YYYY-MM once the date is filled in; src optional; phone optional but real', () => {
  const cls = { date: '2027-01-21' };
  assert.equal(payload(SUB({ src: '' }), cls).body.form, 'class-2027-01');
  assert.equal(payload(SUB({ src: 'FB' }), cls).body.form, 'class-2027-01 · fb');
  assert.match(payload(SUB(), cls).body.message, /Registered for the 2027-01-21 class/);
  assert.equal(payload(SUB({ phone: '(316) 555-0101' }), cls).body.phone, '3165550101');
  assert.deepEqual(payload(SUB({ phone: '555' }), cls).fields, ['phone']);
  assert.deepEqual(payload({}, cls).fields, ['firstName', 'lastName', 'business', 'email']);
  assert.equal(longDate('2027-01-21'), 'Thursday, January 21');
});

test('HONEYPOT and bad input: nothing sent', async () => {
  const bot = await hit(SUB({ fax: 'buy now' }));
  assert.equal(bot.res.code, 200); assert.equal(bot.calls.length, 0);
  const bad = await hit(SUB({ email: 'nope' }));
  assert.equal(bad.res.code, 400); assert.equal(bad.calls.length, 0);
  const down = await hit(SUB(), { crm: () => ({ status: 500, json: null }) });
  assert.equal(down.res.code, 502);
});

test('BLANKS: date and teacher ship as marked BLANKs; no date is published on the pages', () => {
  const c = loadClass();
  assert.match(c.date, /^BLANK/); assert.match(c.teacher, /^BLANK/);
  assert.equal(filled(c.date), false); assert.equal(classDate(c), '');
  for (const f of ['class/index.html', 'class/replay.html']) {
    const h = read(f);
    assert.doesNotMatch(h, /January 21|Jan 21|2027-01|Thursday, /, f);
    assert.doesNotMatch(h, /Garrett Von Flue/, f + ': teacher is a blank');
  }
  assert.match(read('class/index.html'), /Date coming soon/);
});

test('SHELL: footer identical to suite.html; replay is noindex and out of the sitemap; /class is in it', () => {
  const foot = h => h.slice(h.indexOf('<footer>'), h.indexOf('</footer>'));
  const suite = read('suite.html');
  for (const f of ['class/index.html', 'class/replay.html']) assert.equal(foot(read(f)), foot(suite), f);
  assert.match(read('class/replay.html'), /<meta name="robots" content="noindex, nofollow">/);
  const sm = read('sitemap.xml');
  assert.match(sm, /getproytech\.com\/class<\/loc>/);
  assert.doesNotMatch(sm, /class\/replay/);
  assert.match(read('class/replay.html'), /href="\/book\?src=class-replay"/);
  assert.match(read('class/replay.html'), /href="\/score\?src=class-replay"/);
});

test('NO PRICES on the class pages', () => {
  for (const f of ['class/index.html', 'class/replay.html']) {
    const h = read(f).replace(/<div class="promo">[\s\S]*?<\/div>/, '').replace(/<script>[\s\S]*?<\/script>/g, '');
    assert.doesNotMatch(h, /\$\d/, f);
  }
});
