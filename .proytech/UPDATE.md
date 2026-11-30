# UPDATE — Security headers (re-push of 6cbf5106) — STOPPED, NO CHANGES MADE

## What changed
Nothing. No file in the repo was edited. Rule 6 of the rulebook: the tests were already failing before my change, so I stopped and changed nothing to hide it.

## What I ran
- Repo is a static site with no package.json, so there is no `npm run build`, `npm test` or lint. Headers live in the repo's `vercel.json` (the one place already used).
- BEFORE the change: `node --test tests/*.test.mjs` -> 136 tests, 135 pass, **1 fail**. (`node --test tests/` alone errors on the directory.)
- The failing test is `report-page.test.mjs:138`, "td-ping: once per load, slug or token only, to the CRM; on every hand-built report and on no preview homepage".
  Exact error: `The expression evaluated to a falsy value: assert.ok(reports.length >= 25)` (ERR_ASSERTION, report-page.test.mjs:166).
  It looks unrelated to headers: fewer than 25 hand-built report pages were found in this checkout.
- AFTER the change: not run, because there was no change.

## Migrations
None.

## Look at this
- The repo owner should decide whether the failing test is expected (report pages may be missing from the checkout) and fix or re-baseline it. Then this push can be re-run.
- Recipe findings gathered for the re-run (from grepping the code):
  - `vercel.json` already sends `X-Content-Type-Options` and `Referrer-Policy` on `/(.*)`. Keep those, and keep the stricter `no-referrer` on `/report*`.
  - Origins really loaded: `fonts.googleapis.com` (style), `fonts.gstatic.com` (font), `widgets.leadconnectorhq.com` (script, frame, connect), `api.web3forms.com` (connect), `proytech-crm.vercel.app` (connect; `book.html` and `js/td-ping.js`), `script.google.com` (connect; onboarding pages), same-origin `/_vercel/insights`.
  - Image hosts: `img.chime.me`, `imagescdn.homes.com`, `bearcreek-ks.com`, `grandframemedia.com`, `landing-page-app-hero-images.s3.amazonaws.com`.
  - `previews/` pages also use `maps.google.com` (frame), `assets.calendly.com` (script) and a supabase.co project (connect).
  - The CHANGE.md origins `msgsndr.com` and `challenges.cloudflare.com` are not referenced in the repo's own code. The GHL loader may pull them at runtime, so they are unverified.
  - `'unsafe-inline'` in `script-src` would genuinely be needed: 35 pages have inline `<script>` blocks and 56 inline `onclick`/`onsubmit` handlers, and a static site has no nonce.
  - I could not read the 6cbf5106 branch (no git), so I could not compare against its header set.

## Seen, not touched
- The pre-existing test failure above.
- `book.html` has an empty `#heroVideo` slot for a future iframe or video. A CSP `frame-src` would need that origin when it is filled.
