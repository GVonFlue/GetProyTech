// api/_teardown-core.js — the teardown's review-and-score step, shared by the
// two routes that finish a teardown:
//   /api/audit-report    a visitor who gave their details (the public /audit)
//   /api/audit-prospect  the Client Finder, server to server (no visitor)
// ONE teardown, two doors. Before Dec 7 2026 this lived inside audit-report.js;
// it was moved here, unchanged, so the Client Finder could not drift into a
// second, slightly different teardown. Underscore prefix: not a route.
//
// What it does: reads the site again for its words (up to 8 pages), makes the
// ONE Claude call, runs the answer through the evidence guard and the
// never-claim filter (checkAi), and scores everything with the one rubric. It
// stores nothing and sends nothing; the caller decides where the report goes.
import { ruleResults, checkAi, buildReport, topPainsOf, slugOf, aiSummary, cleanFacts } from './_rubric.js';
import { cleanSite, cleanTools } from './_crawl.js';

export const centralDate = now => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(now));

/** `result` is the opened (unsealed) scan result. `crawl(host)` and
 *  `claude({ pages, summary, shot })` are passed in so tests and mock mode
 *  never touch the network.
 *  -> { report, slug, builtOn, topPains, judged, asked }
 *     judged: Claude's answer passed the guard; asked: a model call was made
 *     (so it cost money even if the answer was then thrown away). */
export async function reviewAndBuild({ result, shot = '', crawl, claude, now = () => Date.now(), tag = 'audit-report' }) {
  const read = await crawl(result.host).catch(() => null);
  const pages = read && Array.isArray(read.pages) ? read.pages.filter(p => p && typeof p.text === 'string' && p.text) : [];
  /* the fresh numbers when the site was read again, else the sealed ones */
  const facts = (read && cleanFacts(read.facts)) || result.facts;
  const site = read ? (read.site ? cleanSite(read.site) : null) : result.site;
  const tools = read ? cleanTools(read.tools) : result.tools;
  const asked = pages.length > 0;
  const raw = asked ? await claude({ pages, summary: aiSummary({ site, tools, pages }), shot }).catch(() => null) : null;
  const ai = raw ? checkAi(raw, pages, { hadImage: !!shot }) : null;
  if (raw && !ai) console.error(`[${tag}] the review answer was unusable; reporting on the rule items alone`);

  const results = { ...ruleResults(facts, result, result.speed, site, tools), ...(ai ? ai.results : {}) };
  const builtOn = centralDate(now());
  const report = buildReport({ host: result.host, builtOn, results, ai, speed: result.speed, judgment: !!ai, pages, site, tools });
  return { report, slug: slugOf(result.host), builtOn, topPains: topPainsOf(report), judged: !!ai, asked };
}
