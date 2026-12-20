// Database setup and schema. SQLite file lives in ./data (override with DB_PATH).
const path = require('path');
const fs = require('fs');
const Database = require('better-sqlite3');

const DB_PATH = process.env.DB_PATH || path.join(__dirname, 'data', 'vtr-leads.db');
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  phone TEXT DEFAULT '',
  npn TEXT DEFAULT '',
  role TEXT NOT NULL DEFAULT 'agent',           -- 'agent' | 'admin' (admins can also take calls)
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS login_codes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

-- Dev mail outbox. A real mail provider (SES/Postmark/SMTP) drops in by
-- replacing the single insert in routes/auth.js; the dev inbox page reads this.
CREATE TABLE IF NOT EXISTS outbox (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  to_email TEXT NOT NULL,
  subject TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS catalog (
  id TEXT PRIMARY KEY,                          -- 'lite-week' etc.
  name TEXT NOT NULL,
  kind TEXT NOT NULL,                           -- 'week' | 'day' | 'seat' | 'backup'
  price_cents INTEGER NOT NULL,
  calls_included INTEGER NOT NULL DEFAULT 0,
  per_day_max INTEGER,                          -- first-in-line calls per day cap for week packs
  blurb TEXT DEFAULT '',
  streak_eligible INTEGER NOT NULL DEFAULT 0,   -- subscriber streak discount applies
  active INTEGER NOT NULL DEFAULT 1,
  sort INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS promos (
  code TEXT PRIMARY KEY,
  kind TEXT NOT NULL,                           -- 'fixed' | 'percent'
  value INTEGER NOT NULL,                       -- cents off, or percent
  active INTEGER NOT NULL DEFAULT 1,
  max_uses INTEGER,
  uses INTEGER NOT NULL DEFAULT 0,
  expires_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS checkout_sessions (
  id TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  catalog_id TEXT NOT NULL REFERENCES catalog(id),
  mode TEXT NOT NULL,                           -- 'subscribe' | 'once'
  promo_code TEXT,
  amount_cents INTEGER NOT NULL,                -- final amount after promo + streak
  list_cents INTEGER NOT NULL,
  discount_cents INTEGER NOT NULL DEFAULT 0,
  streak_cents INTEGER NOT NULL DEFAULT 0,
  days TEXT,                                    -- call days chosen at checkout (JSON)
  status TEXT NOT NULL DEFAULT 'open',          -- 'open' | 'paid' | 'canceled'
  provider TEXT NOT NULL DEFAULT 'test',
  provider_ref TEXT,
  purchase_id INTEGER,
  created_at TEXT NOT NULL,
  paid_at TEXT
);

CREATE TABLE IF NOT EXISTS purchases (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  catalog_id TEXT REFERENCES catalog(id),
  label TEXT NOT NULL,
  kind TEXT NOT NULL,                           -- 'week' | 'day' | 'seat' | 'backup'
  mode TEXT NOT NULL DEFAULT 'once',            -- 'once' | 'subscription'
  amount_cents INTEGER NOT NULL,
  list_cents INTEGER NOT NULL,
  discount_cents INTEGER NOT NULL DEFAULT 0,
  streak_cents INTEGER NOT NULL DEFAULT 0,
  promo_code TEXT,
  status TEXT NOT NULL DEFAULT 'paid',
  week_start TEXT,                              -- Monday (ET) the purchase applies to, for week/day packs
  provider TEXT NOT NULL DEFAULT 'test',
  provider_ref TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS subscriptions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  catalog_id TEXT NOT NULL REFERENCES catalog(id),
  label TEXT NOT NULL,
  amount_cents INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',        -- 'active' | 'cancel_at_period_end' | 'canceled'
  period_start TEXT NOT NULL,
  period_end TEXT NOT NULL,                     -- next renewal date
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS invoices (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  number TEXT NOT NULL UNIQUE,
  user_id INTEGER NOT NULL REFERENCES users(id),
  purchase_id INTEGER REFERENCES purchases(id),
  description TEXT NOT NULL,
  amount_cents INTEGER NOT NULL,
  created_at TEXT NOT NULL
);

-- THE credits ledger. Balances are always computed from these rows, never stored.
-- kind: 'grant' (adds calls, has expires_at), 'use' (a delivered call consumed one),
--       'expire' (sweep row removing the unused remainder of a grant)
CREATE TABLE IF NOT EXISTS ledger (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  kind TEXT NOT NULL,                           -- 'grant' | 'use' | 'expire'
  amount INTEGER NOT NULL,                      -- +calls for grant, -1 for use, -n for expire
  source TEXT NOT NULL,                         -- 'purchase' | 'manual' | 'call' | 'sweep'
  ref_id INTEGER,                               -- purchase id, grant ledger id, or call id
  note TEXT DEFAULT '',
  expires_at TEXT,                              -- grants only
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ledger_user ON ledger(user_id, kind);

CREATE TABLE IF NOT EXISTS settings (
  user_id INTEGER PRIMARY KEY REFERENCES users(id),
  days TEXT NOT NULL DEFAULT 'Mon,Tue,Wed,Thu,Fri',   -- comma list of Mon..Sun
  calls_per_day INTEGER NOT NULL DEFAULT 10,
  status TEXT NOT NULL DEFAULT 'dnd',                 -- 'available' | 'dnd'
  dnd_base_minutes INTEGER NOT NULL DEFAULT 0,        -- banked DND minutes for dnd_date
  dnd_since TEXT,                                     -- ISO when current DND stretch began
  dnd_date TEXT                                       -- ET date the banked minutes belong to
);

CREATE TABLE IF NOT EXISTS calls (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,                     -- ISO UTC
  et_date TEXT NOT NULL,                        -- ET calendar date YYYY-MM-DD
  week_start TEXT NOT NULL,                     -- ET Monday YYYY-MM-DD
  product TEXT NOT NULL,
  age INTEGER NOT NULL,
  state TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'google',        -- 'google' | 'organic'
  answered INTEGER NOT NULL DEFAULT 1,
  billable INTEGER NOT NULL DEFAULT 1,
  outcome TEXT,                                 -- null until the agent sets it
  ap_cents INTEGER,
  ledger_use_id INTEGER,                        -- ledger 'use' row that paid for this call
  created_by TEXT NOT NULL DEFAULT 'simulator'
);
CREATE INDEX IF NOT EXISTS idx_calls_user_week ON calls(user_id, week_start);

CREATE TABLE IF NOT EXISTS meta (
  key TEXT PRIMARY KEY,
  value TEXT
);
`);

module.exports = db;
