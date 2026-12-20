// Admin API: users, purchases, credit grants, catalog editing, simulation.
const express = require('express');
const db = require('../db');
const { requireAdmin } = require('../lib/auth');
const ledger = require('../lib/ledger');
const engine = require('../lib/engine');
const { nowIso, addDays } = require('../lib/util');

const router = express.Router();
router.use(requireAdmin);

router.get('/users', (req, res) => {
  const users = db.prepare('SELECT * FROM users ORDER BY id').all();
  const out = users.map(u => {
    const s = engine.getSettings(u.id);
    return {
      id: u.id, name: u.name, email: u.email, phone: u.phone, role: u.role,
      status: s.status, dnd_minutes_today: engine.dndMinutesToday(s),
      days: s.days, calls_per_day: s.calls_per_day,
      calls_today: engine.callsOn(u.id, require('../lib/util').etDateStr()),
      balance: ledger.balance(u.id)
    };
  });
  res.json({ users: out });
});

router.get('/purchases', (req, res) => {
  const rows = db.prepare(
    `SELECT p.*, u.name AS user_name, u.email AS user_email FROM purchases p JOIN users u ON u.id = p.user_id ORDER BY p.id DESC LIMIT 200`
  ).all();
  res.json({ purchases: rows });
});

router.get('/overview', (req, res) => {
  const eligible = engine.eligibleAgents().map(e => ({ id: e.user.id, name: e.user.name, dnd_minutes: e.dndMinutes, calls_today: e.todayCount, balance: e.balance }));
  const totals = {
    users: db.prepare('SELECT COUNT(*) AS n FROM users').get().n,
    calls: db.prepare('SELECT COUNT(*) AS n FROM calls').get().n,
    revenue_cents: db.prepare("SELECT COALESCE(SUM(amount_cents),0) AS n FROM purchases WHERE status = 'paid'").get().n,
    open_checkouts: db.prepare("SELECT COUNT(*) AS n FROM checkout_sessions WHERE status = 'open'").get().n
  };
  res.json({ totals, eligible, trickle: engine.trickleOn() });
});

// Hand-added credit: expires 14 days after it is added (the portal's rule).
router.post('/grant', (req, res) => {
  const { user_id, amount, note } = req.body || {};
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(Number(user_id));
  if (!user) return res.status(404).json({ error: 'User not found' });
  const n = Number(amount);
  if (!Number.isInteger(n) || n <= 0) return res.status(400).json({ error: 'Amount must be a positive whole number of calls' });
  const expiresAt = new Date(Date.now() + 14 * 864e5).toISOString();
  const id = ledger.grant(user.id, n, { source: 'manual', refId: null, note: note || 'Added by admin', expiresAt });
  res.json({ ok: true, ledger_id: id, expires_at: expiresAt, balance: ledger.balance(user.id) });
});

router.post('/simulate', (req, res) => {
  const out = engine.simulateCall({ agentId: req.body && req.body.agent_id ? Number(req.body.agent_id) : null, createdBy: 'admin' });
  if (!out.ok) return res.status(400).json({ error: out.error });
  res.json({ ok: true, call: out.call, agent: { id: out.agent.id, name: out.agent.name } });
});

router.post('/trickle', (req, res) => {
  engine.setTrickle(!!(req.body && req.body.on));
  res.json({ ok: true, trickle: engine.trickleOn() });
});

router.get('/catalog', (req, res) => {
  res.json({ items: db.prepare('SELECT * FROM catalog ORDER BY sort').all() });
});

router.patch('/catalog/:id', (req, res) => {
  const item = db.prepare('SELECT * FROM catalog WHERE id = ?').get(req.params.id);
  if (!item) return res.status(404).json({ error: 'Catalog item not found' });
  const { name, price_cents, calls_included, per_day_max, blurb, active, streak_eligible } = req.body || {};
  db.prepare('UPDATE catalog SET name = ?, price_cents = ?, calls_included = ?, per_day_max = ?, blurb = ?, active = ?, streak_eligible = ? WHERE id = ?')
    .run(
      name ?? item.name,
      price_cents !== undefined ? Math.round(Number(price_cents)) : item.price_cents,
      calls_included !== undefined ? Math.round(Number(calls_included)) : item.calls_included,
      per_day_max !== undefined ? (per_day_max === null ? null : Math.round(Number(per_day_max))) : item.per_day_max,
      blurb ?? item.blurb,
      active !== undefined ? (active ? 1 : 0) : item.active,
      streak_eligible !== undefined ? (streak_eligible ? 1 : 0) : item.streak_eligible,
      item.id
    );
  res.json({ ok: true, item: db.prepare('SELECT * FROM catalog WHERE id = ?').get(item.id) });
});

router.get('/promos', (req, res) => {
  res.json({ promos: db.prepare('SELECT * FROM promos ORDER BY code').all() });
});

router.post('/promos', (req, res) => {
  const { code, kind, value, max_uses } = req.body || {};
  if (!code || !['fixed', 'percent'].includes(kind)) return res.status(400).json({ error: 'code and kind (fixed|percent) required' });
  db.prepare('INSERT INTO promos (code, kind, value, active, max_uses, uses, created_at) VALUES (?, ?, ?, 1, ?, 0, ?)')
    .run(String(code).toUpperCase().trim(), kind, Math.round(Number(value)), max_uses ? Number(max_uses) : null, nowIso());
  res.json({ ok: true });
});

module.exports = router;
