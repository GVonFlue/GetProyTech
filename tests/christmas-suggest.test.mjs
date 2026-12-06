// tests/christmas-suggest.test.mjs — the suggestion box on /christmas.
//
// What is asserted, on what reaches the CRM (the payload), not on the screen:
//   shape      only the site-lead door's known keys go out, source and form fixed
//   required   a type, a real description and a real email; else nothing is sent
//   no consent the note says it was a suggestion and that no marketing consent was given
//   link       only an http(s) link rides along; anything else is dropped
//   no key     with the site key unset, nothing is sent and the visitor is told to retry
import test from 'node:test';
import assert from 'node:assert/strict';
import { payload, SOURCE, FORM } from '../api/christmas-suggest.js';

const good = { type: 'event', what: 'Lights on Maple, synced to 101.3 FM', when: 'Nightly 6 to 10, 123 Maple', link: 'https://example.com/lights', name: 'Sam', email: 'Sam@Example.com', extra: 'should not ride along' };

test('SHAPE: only the CRM door keys go out, source and form are fixed', () => {
  const p = payload(good);
  assert.equal(p.ok, true);
  assert.deepEqual(Object.keys(p.body).sort(), ['email', 'form', 'kind', 'message', 'name', 'page', 'source']);
  assert.equal(p.body.kind, 'lead');
  assert.equal(p.body.source, SOURCE);
  assert.equal(p.body.form, FORM);
  assert.equal(p.body.email, 'sam@example.com');
  assert.ok(p.body.message.includes('Lights on Maple'));
  assert.ok(p.body.message.includes('https://example.com/lights'));
});

test('REQUIRED: type, description and email', () => {
  assert.deepEqual(payload({ ...good, type: 'spam' }).fields, ['type']);
  assert.deepEqual(payload({ ...good, what: ' ' }).fields, ['what']);
  assert.deepEqual(payload({ ...good, email: 'nope' }).fields, ['email']);
  assert.equal(payload(null).ok, false);
});

test('NO CONSENT: the note says this was not a signup', () => {
  assert.match(payload(good).body.message, /no marketing consent given/);
});

test('LINK: non http links are dropped, not kept', () => {
  assert.ok(!payload({ ...good, link: 'javascript:alert(1)' }).body.message.includes('javascript'));
});

test('NAME: optional, a placeholder stands in when blank', () => {
  assert.equal(payload({ ...good, name: '' }).body.name, 'Christmas calendar visitor');
});

test('NO KEY: nothing is sent and the visitor is told to retry', async () => {
  const prev = process.env.CRM_SCORE_SITE_KEY; delete process.env.CRM_SCORE_SITE_KEY;
  const realFetch = globalThis.fetch; let sent = 0; globalThis.fetch = async () => { sent++; return { ok: true, json: async () => ({ ok: true }) }; };
  try {
    const { default: handler } = await import('../api/christmas-suggest.js');
    let code = 0, out = null;
    const res = { setHeader() {}, status(c) { code = c; return this; }, json(o) { out = o; return this; }, end() { return this; } };
    await handler({ method: 'POST', headers: { 'x-forwarded-for': '203.0.113.9', 'content-type': 'application/json' }, body: good, socket: {} }, res);
    assert.ok(code === 503 || code === 429 || code === 405, `status ${code}`);
    assert.equal(sent, 0);
    assert.ok(out && out.ok === false);
  } finally { globalThis.fetch = realFetch; if (prev !== undefined) process.env.CRM_SCORE_SITE_KEY = prev; }
});
