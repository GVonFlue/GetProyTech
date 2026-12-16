// api/suitenight-invoice.js — creates a Square invoice for a Suite Night
// reservation and returns the hosted pay link, so the reserver can pay on the
// spot (and Square emails them a copy too).
//
// The page's reserve form still captures every signup the old way (the Apps
// Script sheet + the web3forms alert). This endpoint is ADDITIVE: on reserve
// the page also calls here; if it returns a payUrl, the page shows a "Pay now"
// button. If the Square token is not set yet, or Square errors, this returns
// {ok:false} and the page falls back to the "I'll text you the link" step —
// so nothing on the page breaks before the token exists.
//
// THE SQUARE TOKEN IS READ FROM THE ENVIRONMENT AND NOWHERE ELSE. With
// SQUARE_ACCESS_TOKEN unset the endpoint does nothing and says so in the log:
// an unset secret closes the door rather than opening it.
//
// Env:
//   SQUARE_ACCESS_TOKEN   PRODUCTION access token (server-only secret). Required.
//   SQUARE_LOCATION_ID    defaults to ProyTech Automations' location.
//   SEAT_PRICE_CENTS      defaults to 5000 ($50), matching the page.
//
// Guarded with the site's own limiter + the shared hidden-"fax" honeypot.
import { guard, sweep } from './_guard.js';

// Event-specific config for the current Suite Night. Update per event.
const EVENT = {
  date: '2027-01-16',
  source: 'thunderjan16',
  lineItem: 'Suite Night seat — Jan 16, 2027',
  title: 'Suite Night Seats',
};
const SQUARE_BASE = 'https://connect.squareup.com';
const HONEYPot = 'fax';
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const S = (v, n) => (typeof v === 'string' || typeof v === 'number' ? String(v) : '')
  .replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);

/** Square wants 9–16 digits, optional + and country code. Normalise a US number;
 *  return '' (omit it) if it doesn't look valid rather than failing the invoice. */
function phoneE164(raw) {
  const d = String(raw || '').replace(/[^\d]/g, '');
  if (d.length === 10) return '+1' + d;
  if (d.length === 11 && d[0] === '1') return '+' + d;
  return '';
}

function todayInChicago() {
  // due "on receipt": the invoice's timezone is the location's (America/Chicago)
  return new Date().toLocaleDateString('en-CA', { timeZone: 'America/Chicago' });
}

async function sq(path, token, body) {
  const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), 12000);
  try {
    const r = await fetch(SQUARE_BASE + path, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: ctl.signal,
    });
    const j = await r.json().catch(() => null);
    return { ok: r.ok, status: r.status, j };
  } finally { clearTimeout(timer); }
}

export default async function handler(req, res) {
  const gate = await guard(req, res, { name: 'suitenight-invoice', perIp: 6, windowMin: 10, perDay: 800, maxChars: 6000 });
  if (!gate.ok) return;
  sweep();
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ ok: false });

  const b = req.body && typeof req.body === 'object' ? req.body : {};
  // bot filled the hidden field: answer like a success, do nothing
  if (S(b[HONEYPot], 10)) return res.status(200).json({ ok: false });

  const token = process.env.SQUARE_ACCESS_TOKEN;
  if (!token) {
    console.error('[suitenight-invoice] SQUARE_ACCESS_TOKEN is not set: no invoice created (page falls back to the text step)');
    return res.status(200).json({ ok: false, reason: 'not_configured' });
  }
  const locationId = process.env.SQUARE_LOCATION_ID || 'LN9B97JQRBGT6';
  const priceCents = parseInt(process.env.SEAT_PRICE_CENTS || '5000', 10) || 5000;
  // 3.3% card-processing service charge, added as its own line so the invoice
  // total equals what the page shows (seat price + fee), no surprise at checkout.
  const servicePct = parseFloat(process.env.SEAT_SERVICE_PCT || '0.033') || 0.033;
  const feePerSeat = Math.round(priceCents * servicePct);

  const name = S(b.name, 120);
  const email = S(b.email, 160).toLowerCase();
  const phone = phoneE164(b.phone);
  const company = S(b.business, 120);
  let seats = parseInt(b.seatCount, 10);
  if (!Number.isFinite(seats)) seats = parseInt(String(b.seats || '').replace(/[^\d]/g, ''), 10);
  if (!Number.isFinite(seats) || seats < 1) seats = 1;
  if (seats > 20) seats = 20;

  if (!name || !EMAIL.test(email)) return res.status(400).json({ ok: false, reason: 'missing_fields' });

  const rnd = Math.random().toString(36).slice(2, 10);
  const parts = name.split(' ');
  const given = parts.shift() || name;
  const family = parts.join(' ');

  try {
    // 1) customer. Square 400s on a phone it considers invalid; the invoice
    // only needs the email, and we keep the phone in the sheet/CRM anyway, so
    // on a 400 retry once WITHOUT the phone rather than lose the whole invoice.
    const custBody = (withPhone) => ({
      idempotency_key: `sn-cust-${rnd}${withPhone ? '' : '-np'}`,
      given_name: given, family_name: family || undefined,
      email_address: email,
      phone_number: withPhone ? (phone || undefined) : undefined,
      company_name: company || undefined,
      note: `Suite Night reservation (${EVENT.source}) — ${seats} seat(s)`,
    });
    let cust = await sq('/v2/customers', token, custBody(!!phone));
    if (!cust.ok && cust.status === 400 && phone) {
      cust = await sq('/v2/customers', token, custBody(false));
    }
    if (!cust.ok || !cust.j?.customer?.id) throw new Error('customer ' + cust.status);
    const customerId = cust.j.customer.id;

    // 2) order: seats at $50 + a 3.3% service-charge line, so the invoice total
    // matches the total the page shows.
    const order = await sq('/v2/orders', token, {
      idempotency_key: `sn-order-${rnd}`,
      order: {
        location_id: locationId,
        customer_id: customerId,
        line_items: [
          { name: EVENT.lineItem, quantity: String(seats), base_price_money: { amount: priceCents, currency: 'USD' } },
          { name: `Service charge (${(servicePct * 100).toFixed(1)}%)`, quantity: String(seats), base_price_money: { amount: feePerSeat, currency: 'USD' } },
        ],
      },
    });
    if (!order.ok || !order.j?.order?.id) throw new Error('order ' + order.status);
    const orderId = order.j.order.id;

    // 3) draft invoice
    const inv = await sq('/v2/invoices', token, {
      idempotency_key: `sn-inv-${rnd}`,
      invoice: {
        location_id: locationId,
        order_id: orderId,
        primary_recipient: { customer_id: customerId },
        delivery_method: 'EMAIL',
        accepted_payment_methods: { card: true, bank_account: true, cash_app_pay: true },
        payment_requests: [{ request_type: 'BALANCE', due_date: todayInChicago() }],
        title: EVENT.title,
        description: `${seats} seat${seats > 1 ? 's' : ''} for Suite Night on Jan 16, 2027 at INTRUST Bank Arena.`,
        sale_or_service_date: EVENT.date,
        store_payment_method_enabled: false,
      },
    });
    if (!inv.ok || !inv.j?.invoice?.id) throw new Error('invoice ' + inv.status);
    const invoiceId = inv.j.invoice.id;
    const version = inv.j.invoice.version || 0;

    // 4) publish -> emails the customer AND returns the hosted pay page
    const pub = await sq(`/v2/invoices/${encodeURIComponent(invoiceId)}/publish`, token, {
      idempotency_key: `sn-pub-${rnd}`, version,
    });
    if (!pub.ok || !pub.j?.invoice) throw new Error('publish ' + pub.status);

    const payUrl = pub.j.invoice.public_url || '';
    const number = pub.j.invoice.invoice_number || '';
    return res.status(200).json({ ok: true, payUrl, invoiceNumber: number, seats });
  } catch (e) {
    console.error('[suitenight-invoice]', String((e && e.message) || 'error'));
    return res.status(200).json({ ok: false, reason: 'square_error' });
  }
}
