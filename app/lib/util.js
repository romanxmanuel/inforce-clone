// Time helpers. All business time is America/New_York (ET), weeks start Monday.
const TZ = 'America/New_York';

const fmtDate = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
const fmtWeekday = new Intl.DateTimeFormat('en-US', { timeZone: TZ, weekday: 'short' });

function etDateStr(d = new Date()) {
  return fmtDate.format(d); // YYYY-MM-DD in ET
}
function etWeekday(d = new Date()) {
  return fmtWeekday.format(d); // Mon, Tue, ...
}
// Monday (ET) of the week containing the given ET date string.
function weekStartOf(etDate) {
  const [y, m, dd] = etDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, dd));
  const dow = dt.getUTCDay(); // 0 Sun .. 6 Sat
  const diff = (dow + 6) % 7; // days since Monday
  dt.setUTCDate(dt.getUTCDate() - diff);
  return dt.toISOString().slice(0, 10);
}
function addDays(dateStr, n) {
  const [y, m, dd] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, dd + n));
  return dt.toISOString().slice(0, 10);
}
function nowIso() { return new Date().toISOString(); }
function money(cents) { return '$' + (cents / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }

const OUTCOMES = [
  'Not sold', 'Sold', 'Already had a policy', 'No answer', 'Not qualified',
  'Voicemail', 'Wrong number', 'Hung up', 'Will call back', 'No AP entered'
];
const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

module.exports = { TZ, etDateStr, etWeekday, weekStartOf, addDays, nowIso, money, OUTCOMES, DAY_NAMES };
