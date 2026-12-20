// Subscriber streak: $25 off per consecutive subscribed week, up to $100,
// on streak-eligible week packages (Core and Overtime per the catalog flag).
// A week counts when the agent holds a paid week purchase or an active
// subscription covering that week. Computed from real purchase rows.
const db = require('../db');
const { weekStartOf, addDays, etDateStr } = require('./util');

// Consecutive eligible weeks immediately before targetWeek (a Monday string).
function consecutiveWeeksBefore(userId, targetWeek) {
  let count = 0;
  let wk = addDays(targetWeek, -7);
  for (let i = 0; i < 52; i++) {
    const covered = db.prepare(`
      SELECT 1 FROM purchases
      WHERE user_id = ? AND week_start = ? AND kind IN ('week') AND status = 'paid'
        AND catalog_id IN (SELECT id FROM catalog WHERE streak_eligible = 1)
      LIMIT 1`).get(userId, wk);
    const sub = db.prepare(`
      SELECT 1 FROM subscriptions s JOIN catalog c ON c.id = s.catalog_id
      WHERE s.user_id = ? AND c.streak_eligible = 1 AND s.status != 'canceled'
        AND date(s.period_start) <= date(?) AND date(s.period_end) > date(?)
      LIMIT 1`).get(userId, wk, wk);
    if (covered || sub) { count++; wk = addDays(wk, -7); } else break;
  }
  return count;
}

function streakDiscountCents(userId, catalogRow, targetWeek) {
  if (!catalogRow.streak_eligible) return 0;
  const weeks = consecutiveWeeksBefore(userId, targetWeek);
  return Math.min(100, weeks * 25) * 100;
}

module.exports = { consecutiveWeeksBefore, streakDiscountCents };
