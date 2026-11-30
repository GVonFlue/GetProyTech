# UPDATE: security headers (GetProyTech)

## What changed
- `vercel.json`: added to the existing `/(.*)` headers block (which already had X-Content-Type-Options and Referrer-Policy, both kept): Strict-Transport-Security, X-Frame-Options DENY, Permissions-Policy, Content-Security-Policy. No other file touched.

## CSP decisions (origins confirmed by grep)
- Measured GHL/Turnstile origins: all present in the directives listed in CHANGE.md.
- `script-src 'unsafe-inline'`: REQUIRED. Nearly every page has inline `<script>` blocks and inline handlers (onerror/onclick), and there is no nonce/hash build step. Without it the site breaks.
- No `'unsafe-eval'`.
- connect-src extras the repo really calls: `proytech-crm.vercel.app` (CRM), `script.google.com` + `script.googleusercontent.com` (Apps Script forms, which redirect), `api.web3forms.com`, `pvobppbsoqelfdqwovgd.supabase.co` (https only, no realtime found).
- img-src extras: `img.chime.me`, `landing-page-app-hero-images.s3.amazonaws.com`, the Supabase host (storage images on the Erika preview), `grandframemedia.com`, `bearcreek-ks.com`, `imagescdn.homes.com`.
- frame-src extras: `maps.google.com` (iframe embeds on previews), `www.google.com` (embed redirect), `calendly.com`.
- script/style `assets.calendly.com`: only the old `getproytech website V1/` folder (deployed as static files) loads Calendly.
- `va.vercel-scripts.com` in script-src (referenced by the vendored analytics debug path). Production analytics loads from same-origin `/_vercel/insights`.
- GTM: appears only in a test mock and tests, never loaded by a served page, so NOT added.
- form-action: `'self'` + `https://erikachoriego.exprealty.com` (GET forms on that preview).
- No `*` or wildcard hosts.
- Permissions-Policy: all four features blocked. No page uses geolocation, camera or microphone (Maps are plain iframes). I could not test the chat widget. If it offers voice notes, microphone needs to be allowed for the widget.

## What I ran
- JSON parse of `vercel.json`: OK.
- `node --test tests/*.test.mjs` (repo has no package.json, so no build, lint or npm test): 136 tests, 135 pass, 1 fail.
- The failing test is "td-ping: once per load, slug or token only..." (tests/report-page.test.mjs:138). It fails on `assert.ok(reports.length >= 25)`, which counts report files, so it is unrelated to headers. I only changed the headers config, so it was not caused by this change. I did not run the suite on an unchanged copy to confirm. Not touched.
- Not run: curl of the six headers and the browser console check. The site is static with no local server that applies the headers config, and no browser tools were available.

## Migrations
none

## Look at this
- On the preview deployment, open the home page, the chat widget (including the Turnstile challenge), `/previews/*` (maps), the Erika Choriego preview (Supabase images, form), `/sponsors/*`, `/book` and `/coffee`. Check the console for CSP violations. If one shows up, add that exact origin.
- HSTS preload with includeSubDomains: every getproytech.com subdomain must serve HTTPS.
- `/report` sets `Referrer-Policy: no-referrer` in its own rule, which also matches `/(.*)`. This was already the case.

## Seen, not touched
- The failing td-ping test (above).
- The `getproytech website V1/` folder is publicly deployed, and `chat.js` in the root and in V1 duplicates the API function.
- Apps Script URLs and a Web3Forms key are hard-coded in page source.
