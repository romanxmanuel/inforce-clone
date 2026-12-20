// Purchase fulfillment: the single code path that turns a paid checkout into
// purchases, subscriptions, ledger grants and an invoice. The test checkout
// calls it on confirm; a Stripe webhook would call it with the same shape.
const db = require('../db');
const ledger = require('./ledger');
const { nowIso, etDateStr, weekStartOf, addDays } = require('./util');

function nextInvoiceNumber() {
  const row = db.prepare('SELECT COUNT(*) AS n FROM invoices').get();
  return `INV-${new Date().getFullYear()}-${String(row.n + 1).padStart(4, '0')}`;
}

function fulfillCheckout(cs) {
  if (cs.status === 'paid') {
    return db.prepare('SELECT * FROM purchases WHERE id = ?').get(cs.purchase_id);
  }
  const catalog = db.prepare('SELECT * FROM catalog WHERE id = ?').get(cs.catalog_id);
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(cs.user_id);
  const today = etDateStr();
  const thisWeek = weekStartOf(today);

  const purchaseInfo = db.prepare(`
    INSERT INTO purchases (user_id, catalog_id, label, kind, mode, amount_cents, list_cents,
      discount_cents, streak_cents, promo_code, status, week_start, provider, provider_ref, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'paid', ?, ?, ?, ?)`
  ).run(cs.user_id, catalog.id, catalog.name, catalog.kind, cs.mode, cs.amount_cents, cs.list_cents,
    cs.discount_cents, cs.streak_cents, cs.promo_code, catalog.kind === 'week' || catalog.kind === 'day' ? thisWeek : null,
    cs.provider, cs.provider_ref || null, cs.created_at || nowIso());
  const purchaseId = purchaseInfo.lastInsertRowid;

  // Subscription record for subscribe mode (week packs renew weekly, seat monthly).
  if (cs.mode === 'subscribe') {
    const periodDays = catalog.kind === 'seat' ? 30 : 7;
    db.prepare(`
      INSERT INTO subscriptions (user_id, catalog_id, label, amount_cents, status, period_start, period_end, created_at)
      VALUES (?, ?, ?, ?, 'active', ?, ?, ?)`
    ).run(cs.user_id, catalog.id, catalog.name, cs.amount_cents, today, addDays(today, periodDays), nowIso());
  }

  // Ledger grant for call allotments.
  if (catalog.calls_included > 0) {
    // Week packs: unused calls kept 2 weeks past the week they cover.
    // Day passes / Saturday: valid 7 days. Backup week: 5 business days ~ 7 days.
    const validDays = catalog.kind === 'week' ? 21 : 7;
    const expiresAt = new Date(Date.now() + validDays * 864e5).toISOString();
    ledger.grant(cs.user_id, catalog.calls_included, {
      source: 'purchase', refId: purchaseId,
      note: `${catalog.name} purchase`, expiresAt
    });
  }

  // Days chosen at checkout land in Settings (the real portal does this).
  if (cs.days) {
    try {
      const days = JSON.parse(cs.days);
      if (Array.isArray(days) && days.length) {
        db.prepare('INSERT INTO settings (user_id, days) VALUES (?, ?) ON CONFLICT(user_id) DO UPDATE SET days = excluded.days')
          .run(cs.user_id, days.join(','));
      }
    } catch (e) { /* malformed days are ignored */ }
  }

  const number = nextInvoiceNumber();
  db.prepare('INSERT INTO invoices (number, user_id, purchase_id, description, amount_cents, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(number, cs.user_id, purchaseId, `${catalog.name} (${cs.mode === 'subscribe' ? 'subscription' : 'one-time'})`, cs.amount_cents, nowIso());

  db.prepare("UPDATE checkout_sessions SET status = 'paid', paid_at = ?, purchase_id = ? WHERE id = ?")
    .run(nowIso(), purchaseId, cs.id);

  if (cs.promo_code) {
    db.prepare('UPDATE promos SET uses = uses + 1 WHERE code = ?').run(cs.promo_code);
  }
  return db.prepare('SELECT * FROM purchases WHERE id = ?').get(purchaseId);
}

module.exports = { fulfillCheckout };
