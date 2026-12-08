// tests/industry-pages.test.mjs — the four industry landing pages (/realtors, /lenders, /home-services,
// /attorneys). What we prove: each page has ONE call to action (every /book link carries that page's
// door), the quiz link carries the same door, the quiz API knows the door's lead source, prices are
// exactly the confirmed price book (Website, Growth OS, Business Suite, Automations add-on), Empire OS
// shows no price, there are no testimonials or star ratings, and the shared shell matches /work.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { INDUSTRY_SOURCES } from '../api/score.js';

const read = f => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const PAGES = { realtors: 'industry-realtor', lenders: 'industry-lender', 'home-services': 'industry-home-services', attorneys: 'industry-attorney' };
/* The confirmed price book (Jarvis, "ProyTech Funnels & One Source of Truth", Dec 7 2026). */
const PRICE_BOOK = ['$1,499', '$149', '$2,999', '$299', '$1,999', '$199', '$249'];
const ALLOWED_DOLLARS = new Set([...PRICE_BOOK, '$5,000' /* site-wide giveaway banner */, '$1M']);

for (const [slug, src] of Object.entries(PAGES)) {
  const html = read(`${slug}.html`);
  const main = html.slice(html.indexOf('<main>'), html.indexOf('</main>'));

  test(`${slug}: one call to action, to /book with this door's src`, () => {
    const books = [...html.matchAll(/href="(\/book[^"]*)"/g)].map(m => m[1]);
    assert.ok(books.length >= 3);
    assert.deepEqual([...new Set(books)], [`/book?src=${src}`]);
    const ctas = [...main.matchAll(/class="btn btn-o" href="([^"]+)"/g)].map(m => m[1]);
    assert.deepEqual([...new Set(ctas)], [`/book?src=${src}`], 'the orange button only ever goes to /book');
  });

  test(`${slug}: the quiz link carries the same door, and that door has a real lead source`, () => {
    assert.deepEqual([...html.matchAll(/href="(\/score[^"]*)"/g)].map(m => m[1]), [`/score?src=${src}`]);
    assert.match(INDUSTRY_SOURCES[src], /^Industry page: /);
    assert.ok(src.length <= 24, 'cleanSrc keeps 24 characters');
    assert.ok(html.includes(`data-lead-source="${INDUSTRY_SOURCES[src]}"`));
  });

  test(`${slug}: prices are the price book exactly; no Empire OS price`, () => {
    for (const p of PRICE_BOOK) assert.ok(main.includes(p), `missing ${p}`);
    for (const d of html.match(/\$[0-9][0-9,]*M?/g)) assert.ok(ALLOWED_DOLLARS.has(d), `${d} is not in the price book`);
    assert.match(main, /Empire OS is by application/);
    assert.doesNotMatch(main, /Empire OS[^<]{0,80}\$/, 'Empire OS never shows a price');
  });

  test(`${slug}: no testimonials, ratings or invented stats`, () => {
    const text = main.replace(/<[^>]+>/g, ' ');
    assert.doesNotMatch(text, /★|5\.0|stars?\b|testimonial from|\d+%/i);
    assert.doesNotMatch(main, /<blockquote/i);
    assert.match(main, /Case studies with numbers go up only after the client says yes/);
  });

  test(`${slug}: same shell as /work (stylesheet, nav, footer, analytics once, canonical on www)`, () => {
    const work = read('work.html');
    assert.ok(html.includes('<link rel="stylesheet" href="/css/pt-site.css?v=3">'));
    assert.equal(html.split('<script type="module" src="/js/analytics.js"></script>').length, 2);
    assert.ok(html.includes(`<link rel="canonical" href="https://www.getproytech.com/${slug}" />`));
    const foot = s => s.slice(s.indexOf('<footer>'), s.indexOf('</footer>')).replace(/href="\/book[^"]*"/g, 'href="/book"');
    assert.equal(foot(html), foot(work));
  });
}

test('attorneys: says plainly there is no law firm build yet', () => {
  assert.match(read('attorneys.html'), /you&#39;d be our first law firm|you'd be our first law firm/i);
});

/* Logan, Dec 7 8:45pm: Agent Kidd / Cornerstone (Justus Kidd) did NOT OK being featured. Mortgage Punk,
   dwell and Kleen Stripe did. Keep the client off every public marketing page until he says yes in writing.
   (onboard-website.html is his own intake form, noindexed, not a feature.) */
test('Agent Kidd / Cornerstone is not featured on any public marketing page', () => {
  for (const f of ['index.html', 'work.html', 'realtors.html', 'lenders.html', 'home-services.html', 'attorneys.html', 'OPTIONAL-classic-hero/index.html']) {
    assert.doesNotMatch(read(f), /Agent Kidd|Cornerstone/i, f);
  }
  for (const [f, name] of [['work.html', 'Mortgage Punk'], ['work.html', 'dwell Wichita'], ['work.html', 'Kleen Stripe'], ['index.html', 'Mortgage Punk']]) assert.ok(read(f).includes(name), `${f} still shows ${name}`);
});
