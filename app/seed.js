// Seed: Roman's account shaped like the real portal walk of Dec 20, 2026,
// built through the real code paths (checkout session -> fulfillCheckout ->
// ledger grants; calls inserted and paid for with ledger.consumeOne, exactly
// like the delivery engine does it).
//
//   Week of Mon 12/14: 14 calls, all answered and billable, $420 paid,
//   1 deal sold at $327.84 AP, 1 credit left, dialer seat active,
//   status Do not disturb, Mon-Fri, 10 calls a day.
//
// Also seeds a demo agent with a Core Week so the simulator has a second
// target, and an inactive catalog row that represents the 12/14 pay-per-call
// bundle ($30 x 14 = $420, 15th call is the leftover credit).
const db = require('./db');
const { seedCatalogIfEmpty } = require('./lib/catalog-seed');
const { fulfillCheckout } = require('./lib/fulfill');
const ledger = require('./lib/ledger');
const engine = require('./lib/engine');
const { nowIso } = require('./lib/util');

seedCatalogIfEmpty();

if (db.prepare('SELECT COUNT(*) AS n FROM users').get().n > 0) {
  console.log('Database already has users. Delete app/data/vtr-leads.db to reseed.');
  process.exit(0);
}

// Seed-only catalog row for the 12/14 bundle (inactive in the storefront).
db.prepare(`INSERT OR IGNORE INTO catalog (id, name, kind, price_cents, calls_included, per_day_max, blurb, streak_eligible, active, sort)
  VALUES ('seed-week-1214', 'Calls, week of Mon 12/14 (pay per call)', 'week', 42000, 15, 15, 'Seed bundle: 14 calls at $30 plus the 1 leftover credit.', 0, 0, 99)`).run();

function makeUser(name, email, phone, role) {
  const info = db.prepare('INSERT INTO users (name, email, phone, npn, role, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(name, email, phone, '', role, nowIso());
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(info.lastInsertRowid);
  engine.getSettings(user.id);
  return user;
}

function buyThroughCheckout(user, catalogId, mode, amountCents, listCents, createdAt) {
  const id = 'cs_seed_' + Math.random().toString(36).slice(2, 10);
  db.prepare(`INSERT INTO checkout_sessions (id, user_id, catalog_id, mode, promo_code, amount_cents, list_cents,
    discount_cents, streak_cents, days, status, provider, provider_ref, created_at)
    VALUES (?, ?, ?, ?, NULL, ?, ?, 0, 0, NULL, 'open', 'test', 'seed', ?)`)
    .run(id, user.id, catalogId, mode, amountCents, listCents, createdAt);
  const cs = db.prepare('SELECT * FROM checkout_sessions WHERE id = ?').get(id);
  return fulfillCheckout(cs);
}

// --- Roman ---
const roman = makeUser('Roman Manuel', 'romanxmanuel@gmail.com', '(732) 210-8032', 'admin');
db.prepare('UPDATE settings SET days = ?, calls_per_day = ?, status = ? WHERE user_id = ?')
  .run('Mon,Tue,Wed,Thu,Fri', 10, 'dnd', roman.id);
engine.setStatus(roman.id, 'dnd');

// $420 calls purchase for the week of 12/14 (paid Tue 12/15 in the real portal).
buyThroughCheckout(roman, 'seed-week-1214', 'once', 42000, 42000, '2026-12-15T14:00:00Z');
// Dialer seat subscription, $50/mo.
buyThroughCheckout(roman, 'dialer-seat', 'subscribe', 5000, 5000, '2026-12-14T14:00:00Z');

// 14 calls across Mon 12/14 - Fri 12/18, each consuming one ledger unit.
const callPlan = [
  ['2026-12-14', 'Final Expense', 67, 'FL'], ['2026-12-14', 'Final Expense', 71, 'TX'],
  ['2026-12-15', 'Final Expense', 62, 'GA'], ['2026-12-15', 'Term Life', 58, 'NC'],
  ['2026-12-15', 'Final Expense', 74, 'OH'], ['2026-12-16', 'Final Expense', 67, 'FL'],
  ['2026-12-16', 'Whole Life', 69, 'SC'], ['2026-12-16', 'Final Expense', 80, 'PA'],
  ['2026-12-17', 'Final Expense', 64, 'VA'], ['2026-12-17', 'Final Expense', 59, 'AL'],
  ['2026-12-17', 'IUL', 55, 'TN'], ['2026-12-18', 'Final Expense', 73, 'KY'],
  ['2026-12-18', 'Final Expense', 66, 'AZ'], ['2026-12-18', 'Term Life', 61, 'FL']
];
callPlan.forEach(([date, product, age, state], i) => {
  const hour = 14 + (i % 5); // 9 AM - 1 PM ET, stored as UTC
  const info = db.prepare(`INSERT INTO calls (user_id, created_at, et_date, week_start, product, age, state, source, answered, billable, created_by)
    VALUES (?, ?, ?, '2026-12-14', ?, ?, ?, ?, 1, 1, 'seed')`)
    .run(roman.id, `${date}T${hour}:1${i % 10}:00Z`, date, product, age, state, i % 4 === 3 ? 'organic' : 'google');
  const useId = ledger.consumeOne(roman.id, info.lastInsertRowid);
  db.prepare('UPDATE calls SET ledger_use_id = ? WHERE id = ?').run(useId, info.lastInsertRowid);
});
// One deal sold: $327.84 AP on the Wed 12/16 Florida call (matches the walk).
const soldCall = db.prepare("SELECT id FROM calls WHERE user_id = ? AND et_date = '2026-12-16' AND state = 'FL' LIMIT 1").get(roman.id);
db.prepare("UPDATE calls SET outcome = 'Sold', ap_cents = 32784 WHERE id = ?").run(soldCall.id);
db.prepare("UPDATE calls SET outcome = 'Not sold' WHERE user_id = ? AND outcome IS NULL").run(roman.id);

// --- Demo agent with a live Core Week ---
const demo = makeUser('Demo Agent', 'agent@demo.local', '(555) 010-3000', 'agent');
db.prepare('UPDATE settings SET days = ?, calls_per_day = ?, status = ? WHERE user_id = ?')
  .run('Mon,Tue,Wed,Thu,Fri,Sat', 10, 'available', demo.id);
buyThroughCheckout(demo, 'core-week', 'subscribe', 150000, 150000, nowIso());

console.log('Seeded.');
console.log('  Roman  romanxmanuel@gmail.com  balance:', ledger.balance(roman.id), 'credit(s), 14 calls in week of 2026-12-14, 1 sold at $327.84 AP');
console.log('  Demo   agent@demo.local        balance:', ledger.balance(demo.id), 'credits (Core Week), status Available');
console.log('  Sign in at / with either email; the code lands on the dev inbox page (/inbox).');
