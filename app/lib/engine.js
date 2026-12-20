// Call delivery engine (simulator).
//
// An inbound call rings the highest-priority eligible agent:
//   - today is one of the agent's call days (Settings)
//   - agent status is Available (not Do not disturb)
//   - agent is under their calls-per-day cap (Settings)
//   - agent has call balance in the credits ledger (purchases and grants)
// Priority: least DND time today first, then fewest calls today.
// Every delivered call consumes one unit from the ledger (FIFO), which is how
// "first calls of the week are free, taken out of your credit" and purchased
// week allotments share one mechanism.
const db = require('../db');
const ledger = require('./ledger');
const { etDateStr, etWeekday, weekStartOf, nowIso } = require('./util');

const PRODUCTS = ['Final Expense', 'Final Expense', 'Final Expense', 'Term Life', 'Whole Life', 'IUL'];
const STATES = ['FL', 'TX', 'GA', 'NC', 'SC', 'OH', 'PA', 'VA', 'AL', 'TN', 'KY', 'AZ'];

function getSettings(userId) {
  let s = db.prepare('SELECT * FROM settings WHERE user_id = ?').get(userId);
  if (!s) {
    db.prepare('INSERT INTO settings (user_id) VALUES (?)').run(userId);
    s = db.prepare('SELECT * FROM settings WHERE user_id = ?').get(userId);
  }
  return s;
}

// DND minutes banked for today, including the current DND stretch.
function dndMinutesToday(s) {
  const today = etDateStr();
  let mins = s.dnd_date === today ? s.dnd_base_minutes : 0;
  if (s.status === 'dnd' && s.dnd_since) {
    mins += Math.max(0, Math.floor((Date.now() - new Date(s.dnd_since).getTime()) / 60000));
  }
  return mins;
}

function setStatus(userId, status) {
  const s = getSettings(userId);
  const today = etDateStr();
  let base = s.dnd_date === today ? s.dnd_base_minutes : 0;
  if (s.status === 'dnd' && s.dnd_since) {
    base += Math.max(0, Math.floor((Date.now() - new Date(s.dnd_since).getTime()) / 60000));
  }
  db.prepare('UPDATE settings SET status = ?, dnd_base_minutes = ?, dnd_since = ?, dnd_date = ? WHERE user_id = ?')
    .run(status, base, status === 'dnd' ? nowIso() : null, today, userId);
  return getSettings(userId);
}

function callsOn(userId, etDate) {
  return db.prepare('SELECT COUNT(*) AS n FROM calls WHERE user_id = ? AND et_date = ?').get(userId, etDate).n;
}

function eligibleAgents() {
  const today = etDateStr();
  const weekday = etWeekday();
  const users = db.prepare('SELECT * FROM users ORDER BY id').all();
  const out = [];
  for (const u of users) {
    const s = getSettings(u.id);
    const days = s.days.split(',').map(x => x.trim());
    if (!days.includes(weekday)) continue;
    if (s.status !== 'available') continue;
    const todayCount = callsOn(u.id, today);
    if (todayCount >= s.calls_per_day) continue;
    const bal = ledger.balance(u.id);
    if (bal <= 0) continue;
    out.push({ user: u, settings: s, todayCount, balance: bal, dndMinutes: dndMinutesToday(s) });
  }
  out.sort((a, b) => (a.dndMinutes - b.dndMinutes) || (a.todayCount - b.todayCount) || (a.user.id - b.user.id));
  return out;
}

// Deliver one simulated inbound call. Pass agentId to force a target
// (still validated); otherwise the engine picks by priority.
function simulateCall({ agentId = null, createdBy = 'simulator' } = {}) {
  let target = null;
  const eligible = eligibleAgents();
  if (agentId) {
    target = eligible.find(e => e.user.id === Number(agentId)) || null;
    if (!target) return { ok: false, error: 'That agent is not eligible right now (status, call day, daily cap, or no call balance).' };
  } else {
    target = eligible[0] || null;
    if (!target) return { ok: false, error: 'No eligible agent right now (status, call day, daily cap, or call balance).' };
  }
  const now = new Date();
  const etDate = etDateStr(now);
  const call = {
    user_id: target.user.id,
    created_at: nowIso(),
    et_date: etDate,
    week_start: weekStartOf(etDate),
    product: PRODUCTS[Math.floor(Math.random() * PRODUCTS.length)],
    age: 52 + Math.floor(Math.random() * 33),
    state: STATES[Math.floor(Math.random() * STATES.length)],
    source: Math.random() < 0.7 ? 'google' : 'organic',
    created_by: createdBy
  };
  const info = db.prepare(
    `INSERT INTO calls (user_id, created_at, et_date, week_start, product, age, state, source, created_by)
     VALUES (@user_id, @created_at, @et_date, @week_start, @product, @age, @state, @source, @created_by)`
  ).run(call);
  const useId = ledger.consumeOne(target.user.id, info.lastInsertRowid);
  db.prepare('UPDATE calls SET ledger_use_id = ? WHERE id = ?').run(useId, info.lastInsertRowid);
  return { ok: true, call: db.prepare('SELECT * FROM calls WHERE id = ?').get(info.lastInsertRowid), agent: target.user };
}

// Trickle mode: when on, one call every TRICKLE_MS if an agent is eligible.
const TRICKLE_MS = 45000;
let trickleTimer = null;
function trickleOn() {
  const row = db.prepare("SELECT value FROM meta WHERE key = 'trickle'").get();
  return row && row.value === 'on';
}
function setTrickle(on) {
  db.prepare("INSERT INTO meta (key, value) VALUES ('trickle', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(on ? 'on' : 'off');
  syncTrickleTimer();
}
function syncTrickleTimer() {
  if (trickleOn() && !trickleTimer) {
    trickleTimer = setInterval(() => { try { simulateCall({ createdBy: 'trickle' }); } catch (e) { /* keep ticking */ } }, TRICKLE_MS);
    trickleTimer.unref();
  } else if (!trickleOn() && trickleTimer) {
    clearInterval(trickleTimer); trickleTimer = null;
  }
}

module.exports = { getSettings, dndMinutesToday, setStatus, callsOn, eligibleAgents, simulateCall, trickleOn, setTrickle, syncTrickleTimer };
