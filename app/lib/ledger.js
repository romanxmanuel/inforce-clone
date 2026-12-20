// Credits ledger. Every balance is computed from ledger rows; nothing stores
// a mutable balance. Grants carry an expiry; a sweep materializes 'expire'
// rows for the unused remainder of any grant whose expiry has passed.
const db = require('../db');
const { nowIso } = require('./util');

function grant(userId, amount, { source = 'manual', refId = null, note = '', expiresAt = null } = {}) {
  const info = db.prepare(
    `INSERT INTO ledger (user_id, kind, amount, source, ref_id, note, expires_at, created_at)
     VALUES (?, 'grant', ?, ?, ?, ?, ?, ?)`
  ).run(userId, amount, source, refId, note, expiresAt, nowIso());
  return info.lastInsertRowid;
}

// How much of one grant is still unused (grants are consumed FIFO by 'use' rows
// whose ref_id points at the grant, and by 'expire' rows the same way).
function grantRemaining(grantId) {
  const g = db.prepare(`SELECT * FROM ledger WHERE id = ? AND kind = 'grant'`).get(grantId);
  if (!g) return 0;
  const consumed = db.prepare(
    `SELECT COALESCE(SUM(-amount), 0) AS used FROM ledger WHERE ref_id = ? AND kind IN ('use', 'expire')`
  ).get(grantId).used;
  return g.amount - consumed;
}

// Materialize expiry rows for grants past their expiry. Returns rows created.
function sweepExpiries(userId = null) {
  const now = nowIso();
  const rows = db.prepare(
    `SELECT * FROM ledger WHERE kind = 'grant' AND expires_at IS NOT NULL AND expires_at < ? ${userId ? 'AND user_id = ?' : ''} ORDER BY id`
  ).all(...(userId ? [now, userId] : [now]));
  let created = 0;
  for (const g of rows) {
    const remaining = grantRemaining(g.id);
    if (remaining > 0) {
      db.prepare(
        `INSERT INTO ledger (user_id, kind, amount, source, ref_id, note, expires_at, created_at)
         VALUES (?, 'expire', ?, 'sweep', ?, 'Grant expired unused', NULL, ?)`
      ).run(g.user_id, -remaining, g.id, now);
      created++;
    }
  }
  return created;
}

// Current usable balance: unexpired grant remainders.
function balance(userId) {
  sweepExpiries(userId);
  const grants = db.prepare(
    `SELECT id FROM ledger WHERE user_id = ? AND kind = 'grant' AND (expires_at IS NULL OR expires_at >= ?)`
  ).all(userId, nowIso());
  return grants.reduce((sum, g) => sum + grantRemaining(g.id), 0);
}

// Consume one call unit FIFO from the oldest unexpired grant. Returns the
// ledger 'use' row id, or null when the balance is empty.
function consumeOne(userId, callId = null) {
  sweepExpiries(userId);
  const grants = db.prepare(
    `SELECT id FROM ledger WHERE user_id = ? AND kind = 'grant' AND (expires_at IS NULL OR expires_at >= ?) ORDER BY COALESCE(expires_at, '9999') ASC, id ASC`
  ).all(userId, nowIso());
  for (const g of grants) {
    if (grantRemaining(g.id) > 0) {
      const info = db.prepare(
        `INSERT INTO ledger (user_id, kind, amount, source, ref_id, note, expires_at, created_at)
         VALUES (?, 'use', -1, 'call', ?, ?, NULL, ?)`
      ).run(userId, g.id, callId ? `Call #${callId}` : 'Delivered call', nowIso());
      return info.lastInsertRowid;
    }
  }
  return null;
}

// Full ledger view for the Credit page: grants with used/expires/status.
function creditRows(userId) {
  sweepExpiries(userId);
  const grants = db.prepare(
    `SELECT * FROM ledger WHERE user_id = ? AND kind = 'grant' ORDER BY created_at DESC, id DESC`
  ).all(userId);
  const now = nowIso();
  return grants.map(g => {
    const remaining = grantRemaining(g.id);
    const expiredAmt = expiredAmount(g.id);
    return {
      id: g.id, amount: g.amount, remaining,
      used: g.amount - remaining - expiredAmt,
      source: g.source, note: g.note,
      added_at: g.created_at, expires_at: g.expires_at,
      status: remaining > 0 ? 'Available' : (expiredAmount(g.id) > 0 ? 'Expired' : 'Used')
    };
  });
}
function expiredAmount(grantId) {
  return db.prepare(`SELECT COALESCE(SUM(-amount),0) AS e FROM ledger WHERE ref_id = ? AND kind = 'expire'`).get(grantId).e;
}
function grantWasExpired(grantId) { return expiredAmount(grantId) > 0; }

module.exports = { grant, balance, consumeOne, creditRows, sweepExpiries, grantRemaining };
