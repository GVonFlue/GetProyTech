/* js/analytics.js — Vercel Web Analytics for getproytech.com. One module, loaded
   on every public page:   <script type="module" src="/js/analytics.js"></script>

   PRODUCTION ONLY. The script loads, and events are sent, only on the real
   domain. Preview deployments (*.vercel.app), localhost and file:// count
   nothing, so testing a branch never shows up as a visit.

   PINNED. The loader is @vercel/analytics 2.0.1, vendored under js/vendor/
   (this site has no build step, so a pin means a file in the repo). Vercel
   serves the tracking script itself at /_vercel/insights/script.js once Web
   Analytics is turned on for the project; until then that request 404s and
   nothing is counted.

   NO PERSONAL DATA. Nine events, each sent with a name only and no
   properties: no email, phone, business name, website or src tag. The page
   view is Vercel's own (path and referrer, no cookies). */
import { inject, track } from './vendor/vercel-analytics-2.0.1.js';

export const PROD_HOSTS = ['getproytech.com', 'www.getproytech.com'];

/* The one vocabulary. A page calls window.ptTrack('<one of these names>'); a
   name that is not here is dropped, so a typo cannot start a new event.
   tests/analytics.test.mjs checks every name a page uses is in this list. */
export const EVENTS = Object.freeze({
  bookingStarted: 'Booking started',      // book.html: the visitor finished the first step
  bookingCompleted: 'Booking completed',  // book.html: the CRM confirmed the booking
  teardownStarted: 'Teardown started',    // audit.html: a website scan began
  scoreStarted: 'Score started',          // score.html: the visitor picked their first answer
  scoreCompleted: 'Score completed',      // score.html: the CRM returned their score
  ajSeatClick: 'AI Jumpstart seat click', // ai-jumpstart.html: tapped a "Grab your seat / $88" button (out to the host's Stripe)
  ajTextJason: 'AI Jumpstart text Jason', // ai-jumpstart.html: tapped a "Text Jason" / phone sms: link
  christmasStarred: 'Christmas event starred',      // christmas.html: an event went on a visitor's plan
  christmasToCalendar: 'Christmas plan to calendar', // christmas.html: a Google link or calendar file was used
  christmasShared: 'Christmas plan shared',          // christmas.html: share sheet, text or copy link
  christmasSignup: 'Christmas signup',               // christmas.html: the CRM saved an email signup
  christmasSuggest: 'Christmas suggestion',         // christmas.html: the CRM saved a suggestion box entry
  christmasSkipped: 'Christmas skipped film',       // christmas.html: tapped Skip to the calendar on the Santa film
  christmasCalSeen: 'Christmas calendar seen',      // christmas.html: the December calendar scrolled into view
  christmasScroll25: 'Christmas scrolled 25%',      // christmas.html: scroll depth
  christmasScroll50: 'Christmas scrolled 50%',
  christmasScroll75: 'Christmas scrolled 75%',
  christmasScroll100: 'Christmas scrolled 100%',
  christmasFilter: 'Christmas filter used',         // christmas.html: a category, city, free or sort change
  christmasSearched: 'Christmas searched',          // christmas.html: typed in the search box
  christmasDetails: 'Christmas details opened',     // christmas.html: opened an event's Details card
  christmasToSite: 'Christmas to ProyTech',          // christmas.html: tapped a link to another page of getproytech.com
});
const NAMES = Object.values(EVENTS);

export const isProd = host => PROD_HOSTS.includes(String(host || '').toLowerCase());

/* OWNER OPT-OUT. Visiting any page with ?notrack=1 marks this browser as ours
   (localStorage 'pt-notrack'), and from then on it counts nothing: no page
   views, no events. ?notrack=0 undoes it. Per browser, so each phone, laptop
   and in-app browser (Facebook, Instagram) is marked once. Vercel Web
   Analytics has no IP filter, so this is the way to keep our own visits out. */
export const OPT_KEY = 'pt-notrack';
export function optedOut(search, store) {
  try {
    const q = new URLSearchParams(String(search || '')).get('notrack');
    if (q === '1') store.setItem(OPT_KEY, '1');
    if (q === '0') store.removeItem(OPT_KEY);
    return store.getItem(OPT_KEY) === '1';
  } catch (_) { return false; }
}
const on = typeof location !== 'undefined' && isProd(location.hostname)
  && !optedOut(location.search, typeof localStorage !== 'undefined' ? localStorage : null);
if (on) inject({ mode: 'production' });

if (typeof window !== 'undefined') {
  window.PT_EVENTS = EVENTS;
  window.ptTrack = name => {
    if (!on || !NAMES.includes(name)) return;
    track(name);
  };
}
