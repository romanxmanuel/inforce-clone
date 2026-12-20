// Default catalog (the real portal pricing from the Dec 20, 2026 walk) and
// promo codes. Seeded on first boot when the tables are empty; afterwards the
// admin page owns the catalog.
const db = require('../db');
const { nowIso } = require('./util');

const CATALOG = [
  { id: 'lite-week', name: 'Lite Week', kind: 'week', price_cents: 105000, calls_included: 35, per_day_max: 7, streak_eligible: 0, sort: 1, blurb: '$30 a call, up to 35 calls over 7 days. Choose up to 7 first-in-line calls a day in Settings.' },
  { id: 'core-week', name: 'Core Week', kind: 'week', price_cents: 150000, calls_included: 50, per_day_max: 15, streak_eligible: 1, sort: 2, blurb: '$30 a call, up to 50 calls over 7 days. Choose 5, 7, 10, 12 or 15 first-in-line calls a day (10 to start).' },
  { id: 'overtime-week', name: 'Overtime Week', kind: 'week', price_cents: 180000, calls_included: 60, per_day_max: 15, streak_eligible: 1, sort: 3, blurb: '$30 a call, up to 60 calls over 7 days. First 2 calls each day come on the priority line.' },
  { id: 'day-pass-10', name: 'Day Pass (10 calls)', kind: 'day', price_cents: 30000, calls_included: 10, per_day_max: 10, streak_eligible: 0, sort: 4, blurb: '10 calls today, then free backup calls. Starts today if you pay by 10 AM ET, otherwise the next business day.' },
  { id: 'day-pass-7', name: 'Day Pass (7 calls)', kind: 'day', price_cents: 21000, calls_included: 7, per_day_max: 7, streak_eligible: 0, sort: 5, blurb: '7 calls today, then free backup calls. Starts today if you pay by 10 AM ET, otherwise the next business day.' },
  { id: 'saturday-day', name: 'Saturday Day', kind: 'day', price_cents: 30000, calls_included: 10, per_day_max: 10, streak_eligible: 0, sort: 6, blurb: 'The only way to get Saturday calls: 10 calls on Saturday, then free backup calls. Buy by 10 AM ET Saturday.' },
  { id: 'backup-day', name: 'Backup Agent (day)', kind: 'backup', price_cents: 7500, calls_included: 0, per_day_max: null, streak_eligible: 0, sort: 7, blurb: 'Steps in when every agent is busy. No promised count.' },
  { id: 'backup-week', name: 'Backup Agent (week)', kind: 'backup', price_cents: 37500, calls_included: 0, per_day_max: null, streak_eligible: 0, sort: 8, blurb: 'A week is 5 business days from the day you buy. No promised count.' },
  { id: 'dialer-seat', name: 'Dialer Seat', kind: 'seat', price_cents: 5000, calls_included: 0, per_day_max: null, streak_eligible: 0, sort: 9, blurb: '$50 a month per agent. Required to take calls.' }
];

const PROMOS = [
  { code: 'FIRSTWEEK', kind: 'fixed', value: 5000, max_uses: null },   // $50 off
  { code: 'VTR10', kind: 'percent', value: 10, max_uses: null }        // 10% off
];

function seedCatalogIfEmpty() {
  const n = db.prepare('SELECT COUNT(*) AS n FROM catalog').get().n;
  if (n === 0) {
    const ins = db.prepare(`INSERT INTO catalog (id, name, kind, price_cents, calls_included, per_day_max, blurb, streak_eligible, active, sort)
      VALUES (@id, @name, @kind, @price_cents, @calls_included, @per_day_max, @blurb, @streak_eligible, 1, @sort)`);
    for (const c of CATALOG) ins.run(c);
  }
  const p = db.prepare('SELECT COUNT(*) AS n FROM promos').get().n;
  if (p === 0) {
    const ins = db.prepare('INSERT INTO promos (code, kind, value, active, max_uses, uses, created_at) VALUES (?, ?, ?, 1, ?, 0, ?)');
    for (const pr of PROMOS) ins.run(pr.code, pr.kind, pr.value, pr.max_uses, nowIso());
  }
}

module.exports = { seedCatalogIfEmpty, CATALOG, PROMOS };
