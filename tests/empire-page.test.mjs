// tests/empire-page.test.mjs — /empire (Empire OS, by application).
// Plain node, no dependencies.  node --test tests/
//
// What is asserted:
//   no prices       no price or dollar amount on the page. The only "$" allowed
//                   are the "$1M" revenue line from the copy and the site-wide
//                   giveaway bar every page carries
//   one door        every Apply / Nucleus Session link is /book?src=empire-page
//   same shell      header and footer are suite.html's (nav untouched)
//   13 questions    nine on the application, four on the call, numbered 1 to 13
//   named proof     the switch exists, is OFF, and no client name is in the file
//   linked          /book's Empire card links here; /empire is in the sitemap
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = f => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const page = read('empire.html'), suite = read('suite.html');
const PROMO = /<div class="promo">[\s\S]*?<\/div>/;

test('NO PRICES: no dollar amount except the $1M revenue line and the site-wide promo bar', () => {
  const body = page.replace(PROMO, '');
  const dollars = body.match(/\$[\d,.]+[kKmM]?/g) || [];
  assert.deepEqual([...new Set(dollars)], ['$1M']);
  assert.doesNotMatch(body, /per month|\/mo\b|a month<\/small>|class="price"/i);
});

test('ONE DOOR: every /book link that asks for a session carries src=empire-page', () => {
  const ctas = [...page.matchAll(/<a[^>]*href="(\/book[^"]*)"[^>]*>([^<]*)<\/a>/g)]
    .filter(m => /Apply|Nucleus Session/.test(m[2]));
  assert.ok(ctas.length >= 4, 'hero, final, nav button, mobile bar');
  for (const [, href, text] of ctas) {
    if (/Free Nucleus Session/.test(text) && page.indexOf('<footer>') < page.indexOf(href + '">' + text)) continue; // footer stays identical to the site
    assert.equal(href, '/book?src=empire-page', text);
  }
});

test('SAME SHELL: footer identical to suite.html, nav identical apart from the CTA door and "current" marker', () => {
  const foot = h => h.slice(h.indexOf('<footer>'), h.indexOf('</footer>'));
  assert.equal(foot(page), foot(suite));
  const nav = h => h.slice(h.indexOf('<nav class="nav"'), h.indexOf('</nav>'));
  const norm = s => s.replace('<div class="dd cur">', '<div class="dd">').replace('/book?src=empire-page', '/book');
  assert.equal(norm(nav(page)), norm(nav(suite)));
  assert.doesNotMatch(nav(page), /href="\/empire"/, 'nav left alone');
});

test('13 QUESTIONS: nine on the application, four on the Nucleus Session', () => {
  const lists = [...page.matchAll(/<ol class="empire-q" start="(\d+)">([\s\S]*?)<\/ol>/g)];
  assert.equal(lists.length, 2);
  assert.equal(lists[0][1], '1'); assert.equal(lists[1][1], '10');
  assert.equal((lists[0][2].match(/<li>/g) || []).length, 9);
  assert.equal((lists[1][2].match(/<li>/g) || []).length, 4);
  assert.match(lists[1][2], /Who else signs off/);
});

test('NAMED PROOF: switch present and OFF; no client name in the file', () => {
  assert.match(page, /var EMPIRE_NAMED_PROOF = null;/);
  assert.match(page, /data-proof-name>A national mortgage brand</);
  assert.doesNotMatch(page, /mortgage ?punk|waipa|\bchris\b/i, 'no client name anywhere in the served file, comments included');
});

test('LINKED: /book Empire card links to /empire; sitemap has /empire', () => {
  assert.match(read('book.html'), /<h3>Empire OS<\/h3><p>[^<]*<a href="\/empire"/);
  assert.match(read('sitemap.xml'), /<loc>https:\/\/www\.getproytech\.com\/empire<\/loc>/);
});

test('META: title, description and OG tags are the plan\'s', () => {
  assert.match(page, /<title>Empire OS · By application · ProyTech<\/title>/);
  assert.match(page, /og:title" content="Empire OS · By application · ProyTech"/);
  assert.match(page, /og:description" content="The operating system and AI team for companies around \$1M and up\. By application\."/);
  assert.match(page, /rel="canonical" href="https:\/\/www\.getproytech\.com\/empire"/);
});
