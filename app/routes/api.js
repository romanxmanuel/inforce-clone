// Portal API: catalog, billing/checkout, credit, calls, stats, settings.
const express = require('express');
const crypto = require('crypto');
const db = require('../db');
const { requireAuth } = require('../lib/auth');
const ledger = require('../lib/ledger');
const engine = require('../lib/engine');
const { streakDiscountCents } = require('../lib/streak');
const { getAdapter } = require('../lib/payments');
const { fulfillCheckout } = require('../lib/fulfill');
const { etDateStr, weekStartOf, addDays, nowIso, OUTCOMES, DAY_NAMES } = require('../lib/util');

const router = express.Router();
router.use(requireAuth);

// ---------- Settings / status ----------
router.get('/settings', (req, res) => {
  const s = engine.getSettings(req.user.id);
  res.json({
    user: { name: req.user.name, email: req.user.email, phone: req.user.phone, npn: req.user.npn, role: req.user.role },
    settings: {
      days: s.days.split(','), calls_per_day: s.calls_per_day, status: s.status,
      dnd_minutes_today: engine.dndMinutesToday(s)
    }
  });
});

router.put('/settings', (req, res) => {
  const { name, phone, npn, days, calls_per_day } = req.body || {};
  if (name !== undefined || phone !== undefined || npn !== undefined) {
    db.prepare('UPDATE users SET name = ?, phone = ?, npn = ? WHERE id = ?')
      .run(name ?? req.user.name, phone ?? req.user.phone, npn ?? req.user.npn, req.user.id);
  }
  const s = engine.getSettings(req.user.id);
  let newDays = s.days, newPerDay = s.calls_per_day;
  if (Array.isArray(days)) {
    const clean = days.filter(d => DAY_NAMES.includes(d));
    if (clean.length) newDays = DAY_NAMES.filter(d => clean.includes(d)).join(',');
  }
  if (calls_per_day !== undefined) {
    const n = Number(calls_per_day);
    if ([5, 7, 10, 12, 15].includes(n)) newPerDay = n;
  }
  db.prepare('UPDATE settings SET days = ?, calls_per_day = ? WHERE user_id = ?').run(newDays, newPerDay, req.user.id);
  res.json({ ok: true });
});

router.post('/status', (req, res) => {
  const { status } = req.body || {};
  if (!['available', 'dnd'].includes(status)) return res.status(400).json({ error: 'status must be available or dnd' });
  const s = engine.setStatus(req.user.id, status);
  res.json({ ok: true, status: s.status, dnd_minutes_today: engine.dndMinutesToday(s) });
});

// ---------- Catalog ----------
router.get('/catalog', (req, res) => {
  const items = db.prepare('SELECT * FROM catalog WHERE active = 1 ORDER BY sort').all();
  res.json({ items, payment_mode: process.env.STRIPE_SECRET_KEY ? 'stripe' : 'test' });
});

// ---------- Billing ----------
// POST /api/billing/quote { catalog_id, mode, promo_code } -> priced quote, no charge
router.post('/billing/quote', (req, res) => {
  const { catalog_id, mode, promo_code } = req.body || {};
  const catalog = db.prepare('SELECT * FROM catalog WHERE id = ? AND active = 1').get(catalog_id);
  if (!catalog) return res.status(404).json({ error: 'Package not found' });
  const priced = priceFor(req.user, catalog, mode === 'subscribe' ? 'subscribe' : 'once', promo_code);
  if (priced.error) return res.status(400).json({ error: priced.error });
  res.json(priced);
});

function priceFor(user, catalog, mode, promoCode) {
  const list = catalog.price_cents;
  let discount = 0, promo = null;
  if (promoCode) {
    const p = db.prepare('SELECT * FROM promos WHERE code = ?').get(String(promoCode).toUpperCase().trim());
    if (!p || !p.active) return { error: 'That promo code is not valid.' };
    if (p.expires_at && p.expires_at < nowIso()) return { error: 'That promo code has expired.' };
    if (p.max_uses !== null && p.uses >= p.max_uses) return { error: 'That promo code has been used up.' };
    discount = p.kind === 'percent' ? Math.round(list * p.value / 100) : Math.min(p.value, list);
    promo = p.code;
  }
  const thisWeek = weekStartOf(etDateStr());
  const streak = mode === 'subscribe' ? streakDiscountCents(user.id, catalog, thisWeek) : 0;
  const amount = Math.max(0, list - discount - streak);
  return { catalog_id: catalog.id, mode, list_cents: list, discount_cents: discount, streak_cents: streak, amount_cents: amount, promo_code: promo };
}

// POST /api/billing/checkout { catalog_id, mode, promo_code, days } -> checkout session + URL
router.post('/billing/checkout', async (req, res) => {
  const { catalog_id, mode, promo_code, days } = req.body || {};
  const catalog = db.prepare('SELECT * FROM catalog WHERE id = ? AND active = 1').get(catalog_id);
  if (!catalog) return res.status(404).json({ error: 'Package not found' });
  const m = mode === 'subscribe' ? 'subscribe' : 'once';
  const priced = priceFor(req.user, catalog, m, promo_code);
  if (priced.error) return res.status(400).json({ error: priced.error });
  const id = 'cs_' + crypto.randomBytes(10).toString('hex');
  const adapter = getAdapter();
  db.prepare(`
    INSERT INTO checkout_sessions (id, user_id, catalog_id, mode, promo_code, amount_cents, list_cents,
      discount_cents, streak_cents, days, status, provider, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, ?)`
  ).run(id, req.user.id, catalog.id, m, priced.promo_code, priced.amount_cents, priced.list_cents,
    priced.discount_cents, priced.streak_cents, Array.isArray(days) ? JSON.stringify(days) : null, adapter.name, nowIso());
  try {
    const baseUrl = `${req.protocol}://${req.get('host')}`;
    const out = await adapter.createCheckout({ checkoutId: id, user: req.user, catalog, mode: m, amountCents: priced.amount_cents, baseUrl });
    res.json({ ok: true, checkout_id: id, url: out.url, provider: out.provider, amount_cents: priced.amount_cents });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Test checkout page data + confirm. In Stripe mode these are unused
// (Stripe hosts the page and the return route below records the result).
router.get('/billing/checkout-session/:id', (req, res) => {
  const cs = db.prepare('SELECT * FROM checkout_sessions WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!cs) return res.status(404).json({ error: 'Checkout not found' });
  const catalog = db.prepare('SELECT * FROM catalog WHERE id = ?').get(cs.catalog_id);
  res.json({ session: cs, catalog });
});

router.post('/billing/checkout-session/:id/confirm', (req, res) => {
  const cs = db.prepare('SELECT * FROM checkout_sessions WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!cs) return res.status(404).json({ error: 'Checkout not found' });
  if (cs.provider !== 'test') return res.status(400).json({ error: 'Only test checkouts confirm here' });
  // Test adapter: any card "pays". Card number ending 0002 simulates a decline.
  const card = (req.body && req.body.card_number || '').replace(/\D/g, '');
  if (card.endsWith('0002')) return res.status(402).json({ error: 'Test card declined (that is what the 0002 card does). Use 4242 4242 4242 4242.' });
  const adapter = getAdapter();
  return adapter.confirm(cs.id, req.body).then(({ providerRef }) => {
    db.prepare('UPDATE checkout_sessions SET provider_ref = ? WHERE id = ?').run(providerRef, cs.id);
    const fresh = db.prepare('SELECT * FROM checkout_sessions WHERE id = ?').get(cs.id);
    const purchase = fulfillCheckout(fresh);
    res.json({ ok: true, purchase_id: purchase.id });
  });
});

router.get('/billing/purchases', (req, res) => {
  const purchases = db.prepare('SELECT * FROM purchases WHERE user_id = ? ORDER BY id DESC').all(req.user.id);
  const subscriptions = db.prepare('SELECT * FROM subscriptions WHERE user_id = ? ORDER BY id DESC').all(req.user.id);
  const invoices = db.prepare('SELECT * FROM invoices WHERE user_id = ? ORDER BY id DESC').all(req.user.id);
  res.json({ purchases, subscriptions, invoices });
});

router.post('/billing/subscription/:id/cancel', (req, res) => {
  const sub = db.prepare('SELECT * FROM subscriptions WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!sub) return res.status(404).json({ error: 'Subscription not found' });
  db.prepare("UPDATE subscriptions SET status = 'cancel_at_period_end' WHERE id = ?").run(sub.id);
  res.json({ ok: true, status: 'cancel_at_period_end', period_end: sub.period_end });
});

router.get('/billing/invoice/:id', (req, res) => {
  const inv = db.prepare('SELECT i.*, u.name AS user_name, u.email AS user_email FROM invoices i JOIN users u ON u.id = i.user_id WHERE i.id = ? AND i.user_id = ?').get(req.params.id, req.user.id);
  if (!inv) return res.status(404).json({ error: 'Invoice not found' });
  res.json({ invoice: inv });
});

// ---------- Credit ----------
router.get('/credit', (req, res) => {
  const balance = ledger.balance(req.user.id);
  const rows = ledger.creditRows(req.user.id);
  const purchases = db.prepare("SELECT * FROM purchases WHERE user_id = ? AND kind IN ('week','day','backup') ORDER BY id DESC").all(req.user.id);
  res.json({ balance, rows, purchases });
});

// ---------- Calls ----------
router.get('/calls', (req, res) => {
  const range = req.query.range || 'week';
  const today = etDateStr();
  let where = 'user_id = ?', params = [req.user.id];
  if (range === 'today') { where += ' AND et_date = ?'; params.push(today); }
  else if (range === 'week') { where += ' AND week_start = ?'; params.push(req.query.week || weekStartOf(today)); }
  else if (range === 'last-week') { where += ' AND week_start = ?'; params.push(addDays(weekStartOf(today), -7)); }
  else if (range === 'custom' && req.query.from && req.query.to) { where += ' AND et_date BETWEEN ? AND ?'; params.push(req.query.from, req.query.to); }
  if (req.query.outcome) { where += ' AND outcome = ?'; params.push(req.query.outcome); }
  if (req.query.source) { where += ' AND source = ?'; params.push(req.query.source); }
  if (req.query.filter === 'answered') where += ' AND answered = 1';
  if (req.query.filter === 'sold') where += " AND outcome = 'Sold'";
  const calls = db.prepare(`SELECT * FROM calls WHERE ${where} ORDER BY created_at DESC`).all(...params);
  res.json({ calls, outcomes: OUTCOMES });
});

router.patch('/calls/:id', (req, res) => {
  const call = db.prepare('SELECT * FROM calls WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!call) return res.status(404).json({ error: 'Call not found' });
  const { outcome, ap } = req.body || {};
  let newOutcome = call.outcome, newAp = call.ap_cents;
  if (outcome !== undefined) {
    if (outcome !== null && !OUTCOMES.includes(outcome)) return res.status(400).json({ error: 'Unknown outcome' });
    newOutcome = outcome;
  }
  if (ap !== undefined) {
    const n = ap === null || ap === '' ? null : Math.round(Number(ap) * 100);
    if (n !== null && (isNaN(n) || n < 0)) return res.status(400).json({ error: 'AP must be a positive amount' });
    newAp = n;
    if (newAp !== null && newAp > 0 && newOutcome !== 'Sold') newOutcome = 'Sold';
  }
  db.prepare('UPDATE calls SET outcome = ?, ap_cents = ? WHERE id = ?').run(newOutcome, newAp, call.id);
  res.json({ ok: true, call: db.prepare('SELECT * FROM calls WHERE id = ?').get(call.id) });
});

// Recording placeholder: a generated "recording" with a fake transcript so the
// player in the UI has something real to show. Swap for stored audio later.
router.get('/calls/:id/recording', (req, res) => {
  const call = db.prepare('SELECT * FROM calls WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!call) return res.status(404).json({ error: 'Call not found' });
  res.json({
    call_id: call.id, duration_sec: 240 + (call.id * 37) % 480, format: 'placeholder',
    note: 'Simulated recording. The delivery engine generates calls; real audio lands here when a telephony provider is wired in.',
    transcript: [
      { speaker: 'Caller', text: `Hi, I saw the ad and I wanted to check on a ${call.product.toLowerCase()} policy.` },
      { speaker: 'Agent', text: 'Happy to help. Can I ask your age and the state you live in?' },
      { speaker: 'Caller', text: `I am ${call.age}, in ${call.state}.` },
      { speaker: 'Agent', text: 'Perfect, let me pull up your options and we will go through them together.' }
    ]
  });
});

// Agent-triggered simulation (same engine the admin panel drives).
router.post('/calls/simulate', (req, res) => {
  const out = engine.simulateCall({ agentId: req.user.id, createdBy: 'self' });
  if (!out.ok) return res.status(400).json({ error: out.error });
  res.json({ ok: true, call: out.call });
});

// "Message us" from the More menu: stored in the outbox table so it is a real,
// readable record (the dev inbox page shows it). A support mailbox or ticket
// system replaces the outbox insert later.
router.post('/message', (req, res) => {
  const text = (req.body && req.body.message || '').trim();
  if (!text) return res.status(400).json({ error: 'Write a message first' });
  db.prepare('INSERT INTO outbox (to_email, subject, body, created_at) VALUES (?, ?, ?, ?)')
    .run('support@vtr.example', `Message us from ${req.user.name} <${req.user.email}>`, text, nowIso());
  res.json({ ok: true });
});

// ---------- Stats ----------
router.get('/stats', (req, res) => {
  const week = req.query.week || weekStartOf(etDateStr());
  const rows = db.prepare('SELECT * FROM calls WHERE user_id = ? AND week_start = ? ORDER BY created_at').all(req.user.id, week);
  const days = [];
  for (let i = 0; i < 7; i++) {
    const date = addDays(week, i);
    const dayRows = rows.filter(r => r.et_date === date);
    days.push({
      date, day: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][i],
      received: dayRows.length,
      answered: dayRows.filter(r => r.answered).length,
      billable: dayRows.filter(r => r.billable).length
    });
  }
  const sold = rows.filter(r => r.outcome === 'Sold');
  const totals = {
    calls: rows.length,
    answered: rows.filter(r => r.answered).length,
    billable: rows.filter(r => r.billable).length,
    sold: sold.length,
    sales_pct: rows.filter(r => r.answered).length ? Math.round(sold.length / rows.filter(r => r.answered).length * 100) : 0,
    ap_cents: sold.reduce((s, r) => s + (r.ap_cents || 0), 0),
    cost_cents: rows.filter(r => r.billable).length * 3000,
    google: rows.filter(r => r.source === 'google').length
  };
  const s = engine.getSettings(req.user.id);
  res.json({ week_start: week, days, totals, your_days: s.days.split(','), balance: ledger.balance(req.user.id) });
});

module.exports = router;
