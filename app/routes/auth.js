// Auth routes: sign-up, code request/verify, sign-out, dev inbox.
const express = require('express');
const crypto = require('crypto');
const db = require('../db');
const { nowIso } = require('../lib/util');
const { SESSION_COOKIE, hashCode, createSession, sessionUser } = require('../lib/auth');
const engine = require('../lib/engine');

const router = express.Router();

function findOrCreateUser({ email, name, phone, npn }) {
  let user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
  if (!user) {
    const display = (name && name.trim()) || email.split('@')[0];
    const info = db.prepare('INSERT INTO users (name, email, phone, npn, role, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(display, email, phone || '', npn || '', 'agent', nowIso());
    user = db.prepare('SELECT * FROM users WHERE id = ?').get(info.lastInsertRowid);
    engine.getSettings(user.id); // create default settings row
  } else if (name || phone || npn) {
    db.prepare('UPDATE users SET name = COALESCE(NULLIF(?, \'\'), name), phone = COALESCE(NULLIF(?, \'\'), phone), npn = COALESCE(NULLIF(?, \'\'), npn) WHERE id = ?')
      .run(name || '', phone || '', npn || '', user.id);
    user = db.prepare('SELECT * FROM users WHERE id = ?').get(user.id);
  }
  return user;
}

// POST /api/auth/signup { name, email, phone, npn } -> creates the account (no code yet)
router.post('/signup', (req, res) => {
  const { name, email, phone, npn } = req.body || {};
  if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return res.status(400).json({ error: 'A valid email is required' });
  const existed = !!db.prepare('SELECT 1 FROM users WHERE email = ?').get(email.toLowerCase());
  const user = findOrCreateUser({ email: email.toLowerCase(), name, phone, npn });
  res.json({ ok: true, existed, user: { id: user.id, name: user.name, email: user.email } });
});

// POST /api/auth/request-code { email } -> writes the code to the outbox ("mail")
router.post('/request-code', (req, res) => {
  const { email, name, phone, npn } = req.body || {};
  if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return res.status(400).json({ error: 'A valid email is required' });
  const user = findOrCreateUser({ email: email.toLowerCase(), name, phone, npn });
  const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  const expires = new Date(Date.now() + 10 * 60000).toISOString();
  db.prepare('INSERT INTO login_codes (email, code_hash, expires_at, created_at) VALUES (?, ?, ?, ?)')
    .run(user.email, hashCode(code), expires, nowIso());
  // === MAIL DELIVERY POINT ===
  // Today: a row in the outbox table, readable on the dev inbox page (/inbox).
  // A real provider (SES / Postmark / SMTP) replaces this insert with a send.
  db.prepare('INSERT INTO outbox (to_email, subject, body, created_at) VALUES (?, ?, ?, ?)')
    .run(user.email, 'Your VTR Leads sign-in code', `Your sign-in code is ${code}. It expires in 10 minutes.`, nowIso());
  res.json({ ok: true, message: 'Code sent. Dev build: read it on the dev inbox page.', inbox: '/inbox' });
});

// POST /api/auth/verify { email, code } -> session cookie
router.post('/verify', (req, res) => {
  const { email, code } = req.body || {};
  if (!email || !code) return res.status(400).json({ error: 'Email and code are required' });
  const row = db.prepare(
    `SELECT * FROM login_codes WHERE email = ? AND code_hash = ? AND used_at IS NULL AND expires_at > ? ORDER BY id DESC LIMIT 1`
  ).get(email.toLowerCase(), hashCode(code), nowIso());
  if (!row) return res.status(400).json({ error: 'That code is wrong or expired. Request a new one.' });
  db.prepare('UPDATE login_codes SET used_at = ? WHERE id = ?').run(nowIso(), row.id);
  const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email.toLowerCase());
  const sid = createSession(user.id);
  res.cookie(SESSION_COOKIE, sid, { httpOnly: true, sameSite: 'lax', maxAge: 30 * 864e5 });
  res.json({ ok: true, user: { id: user.id, name: user.name, email: user.email, role: user.role } });
});

router.post('/signout', (req, res) => {
  const sid = req.cookies && req.cookies[SESSION_COOKIE];
  if (sid) db.prepare('DELETE FROM sessions WHERE id = ?').run(sid);
  res.clearCookie(SESSION_COOKIE);
  res.json({ ok: true });
});

router.get('/me', (req, res) => {
  const user = sessionUser(req);
  if (!user) return res.status(401).json({ error: 'Not signed in' });
  res.json({ user: { id: user.id, name: user.name, email: user.email, phone: user.phone, npn: user.npn, role: user.role } });
});

// Dev inbox: every "email" the app has sent. Local/dev builds only in spirit;
// there is no mail server in this deployment, so this page IS the mailbox.
router.get('/dev/inbox', (req, res) => {
  const rows = db.prepare('SELECT * FROM outbox ORDER BY id DESC LIMIT 50').all();
  res.json({ messages: rows });
});

module.exports = router;
