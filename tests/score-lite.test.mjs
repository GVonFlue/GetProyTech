// tests/score-lite.test.mjs — the bad-Wi-Fi Business Nucleus Score
// (score-lite.html), served for /score?src=jumpstart by a redirect in
// vercel.json. Plain node, no dependencies.
//
// What is asserted:
//   same quiz     the nine questions and the consent box are byte-for-byte
//                 score.html's, so the CRM sees the same ids and wording
//   same door     a plain form post to /api/score; the script posts the same
//                 body as score.html, with src as its own cleaned field
//   light         one file: no web fonts, no stylesheet, no images; the only
//                 other request is js/analytics.js (a module, non-blocking)
//   bad signal    the submission is kept on the phone BEFORE the first try,
//                 retried on "online", on return to the tab and on a backoff;
//                 a 400 is never retried; storage expires in 24 hours and is
//                 cleared once sent; the consent box is never re-ticked
//   no PII in URLs only src goes in the link to /book
//   the route     /score?src=jumpstart lands here; /score alone does not
//   node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { QUESTIONS, CONSENT_TEXT } from '../api/score.js';

const read = f => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const lite = read('score-lite.html'), full = read('score.html');
const inline = lite.slice(lite.lastIndexOf('<script>') + 8, lite.lastIndexOf('</script>'));
const fieldsets = h => h.match(/<fieldset class="field" data-q="[\s\S]*?<\/fieldset>/g);
const consent = h => h.match(/<div class="sms-consent-wrap">[\s\S]*?<\/div>/)[0];

test('SAME QUIZ: the nine questions are score.html\'s, in order, character for character', () => {
  assert.deepEqual(fieldsets(lite), fieldsets(full), 'score-lite.html drifted from score.html: copy the fieldsets across again');
  const order = fieldsets(lite).map(f => f.match(/data-q="([A-Za-z]+)"/)[1]);
  assert.deepEqual(order, QUESTIONS);
  assert.match(inline, new RegExp('var QUESTIONS = ' + JSON.stringify(QUESTIONS).replace(/[[\]]/g, '\\$&') + ';'));
});

test('SAME CONSENT: the box is worded exactly as score.html (and so /book) words it, and is what is sent', () => {
  assert.equal(consent(lite), consent(full));
  const plain = s => s.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
  assert.equal(plain(consent(lite)), CONSENT_TEXT);
  assert.doesNotMatch(lite, /js-sms-consent|data-consent-gate/);
  assert.doesNotMatch(inline, /consent[^;]*\.checked *= *true/, 'the box is never ticked for them');
});

test('SAME DOOR: a plain post to /api/score with JavaScript off, and the same body with it on', () => {
  assert.match(lite, /<form id="scoreForm" method="post" action="\/api\/score" autocomplete="on">/);
  assert.match(lite, /<input type="hidden" name="src" value="">/);
  for (const n of ['firstName', 'lastName', 'phone', 'email']) assert.match(lite, new RegExp(`name="${n}"[^>]* required>`), n);
  assert.match(lite, /<div class="hp" aria-hidden="true"><label for="s_fax">Fax<\/label><input type="text" id="s_fax" name="fax" tabindex="-1" autocomplete="off"><\/div>/);
  assert.match(inline, /var body = \{ firstName: val\('firstName'\), lastName: val\('lastName'\), phone: val\('phone'\), email: val\('email'\), src: src,\s+fax: val\('fax'\), textConsent: \$\('\.js-score-consent', form\)\.checked \};/);
  assert.match(inline, /QUESTIONS\.forEach\(function\(q\)\{ body\[q\] = picked\(q\); \}\);/);
  assert.match(inline, /var src = \(params\.get\('src'\) \|\| ''\)\.toLowerCase\(\)\.replace\(\/\[\^a-z0-9_-\]\/g, ''\)\.slice\(0, 24\);/);
  assert.doesNotThrow(() => new Function(inline), 'the page script parses');
  assert.doesNotMatch(lite, /pts_[A-Za-z0-9_-]{20,}|CRM_SCORE_SITE_KEY|site-lead/i);
});

test('LIGHT: one file, no fonts, no stylesheet, no images; analytics is the one other request and does not block', () => {
  assert.doesNotMatch(lite, /fonts\.googleapis|fonts\.gstatic|<link rel="stylesheet"|<img\b|<script src=/);
  assert.equal(lite.split('<script type="module" src="/js/analytics.js"></script>').length - 1, 1);
  assert.ok(Buffer.byteLength(lite) < 40000, 'grew past 40 KB: ' + Buffer.byteLength(lite));
  assert.match(lite, /<meta name="robots" content="noindex">/);
  assert.match(lite, /<link rel="canonical" href="https:\/\/www\.getproytech\.com\/score">/);
});

test('BAD SIGNAL: kept on the phone before the first try, retried by itself, never retried after a 400', () => {
  const keep = inline.indexOf('store.set(PENDING,'), first = inline.indexOf('attempt();', keep);
  assert.ok(keep > 0 && first > keep, 'the submission must be saved before it is sent');
  assert.match(inline, /window\.addEventListener\('online', function\(\)\{ tries = 0; attempt\(\); \}\);/);
  assert.match(inline, /document\.addEventListener\('visibilitychange', function\(\)\{ if \(document\.visibilityState === 'visible'\) attempt\(\); \}\);/);
  assert.match(inline, /var DELAYS = \[4, 10, 25, 60, 120\];/);
  assert.match(inline, /var TIMEOUT_MS = 20000;/);
  const four = inline.indexOf('if (x.status === 400){');
  assert.ok(four > 0 && inline.indexOf('store.del(PENDING)', four) > four && inline.indexOf('store.del(PENDING)', four) < inline.indexOf("throw new Error('later')"), 'a 400 clears the queue: they fix it, nothing retries');
  assert.match(inline, /if \(store\.get\(PENDING\)\)\{\s+pendingUI\(/, 'a send that never landed goes first on the next visit');
  assert.match(inline, /if \(inflight\) return;/);
});

test('ON THE PHONE ONLY AS LONG AS NEEDED: 24 hours, cleared once sent', () => {
  assert.match(inline, /var KEEP_MS = 24 \* 3600 \* 1000;/);
  const ok = inline.indexOf('if (x.status === 200 && j.ok){');
  assert.ok(ok > 0 && inline.indexOf('store.del(PENDING); store.del(DRAFT);', ok) - ok < 80);
  assert.doesNotMatch(inline, /document\.cookie/);
});

test('NO PERSONAL DATA IN URLS: only src goes in the link to /book; the handoff is sessionStorage', () => {
  const hrefs = [...inline.matchAll(/setAttribute\('href', ([^;]+)\);/g)].map(m => m[1]);
  assert.deepEqual(hrefs, ["'/book?src=' + (src || 'score')"]);
  assert.doesNotMatch(inline, /location\.(href|assign|replace|search *=)|history\.(push|replace)State|window\.open|encodeURIComponent/);
  assert.match(inline, /var HANDOFF = 'nucleus-score-handoff-v1';/);
  assert.match(inline, /sessionStorage\.setItem\(HANDOFF, JSON\.stringify\(handoff\)\)/);
  assert.doesNotMatch(inline, /innerHTML|insertAdjacentHTML|document\.write/);
});

test('ANALYTICS: the same two listed events as /score, once each', () => {
  assert.equal(inline.split("countOnce('Score started')").length - 1, 1);
  assert.equal(inline.split("countOnce('Score completed')").length - 1, 1);
  assert.ok(inline.indexOf("countOnce('Score completed')") > inline.indexOf('function show(r){'));
});

test('THE ROUTE: /score?src=jumpstart is sent here (before the file system), /score alone is not', () => {
  const v = JSON.parse(read('vercel.json'));
  const r = (v.redirects || []).filter(x => x.source === '/score');
  assert.equal(r.length, 1);
  assert.deepEqual(r[0].has, [{ type: 'query', key: 'src', value: 'jumpstart' }], 'only the event link, never every /score visit');
  assert.equal(r[0].destination, '/score-lite?src=jumpstart');
  assert.equal(r[0].permanent, false, 'temporary: the slide link should not be cached as a forever-move');
});

test('THE TYPED LINK: getproytech.com/jumpstart lands on the same page with the same src', () => {
  const v = JSON.parse(read('vercel.json'));
  const r = (v.redirects || []).filter(x => x.source === '/jumpstart');
  assert.equal(r.length, 1);
  assert.equal(r[0].destination, '/score-lite?src=jumpstart');
  assert.equal(r[0].permanent, false);
  assert.ok(!fs.existsSync(new URL('../jumpstart.html', import.meta.url)), 'a jumpstart.html would be shadowed by the redirect');
});

test('A ROOM ON ONE IP: /api/score allows 60 per IP per 10 minutes, still capped per day', () => {
  assert.match(read('api/score.js'), /await guard\(req, res, \{ name: 'score', perIp: 60, windowMin: 10, perDay: 1000, maxChars: 4000 \}\);/);
});
