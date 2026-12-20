// Auth: email + 6-digit code (the real portal's flow). Codes are stored hashed,
// expire in 10 minutes, and are single-use. The code itself is delivered by
// "mail": today that means a row in the outbox table shown on the dev inbox
// page; a real provider replaces that one insert (see routes/auth.js).
const crypto = require('crypto');
const db = require('../db');
const { nowIso } = require('./util');

const SESSION_COOKIE = 'vtr_session';
const SESSION_DAYS = 30;

function hashCode(code) { return crypto.createHash('sha256').update(String(code)).digest('hex'); }

function createSession(userId) {
  const id = crypto.randomBytes(32).toString('hex');
  const expires = new Date(Date.now() + SESSION_DAYS * 864e5).toISOString();
  db.prepare('INSERT INTO sessions (id, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)').run(id, userId, nowIso(), expires);
  return id;
}

function sessionUser(req) {
  const sid = req.cookies && req.cookies[SESSION_COOKIE];
  if (!sid) return null;
  const row = db.prepare(
    'SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.id = ? AND s.expires_at > ?'
  ).get(sid, nowIso());
  return row || null;
}

function requireAuth(req, res, next) {
  const user = sessionUser(req);
  if (!user) return res.status(401).json({ error: 'Not signed in' });
  req.user = user;
  next();
}
function requireAdmin(req, res, next) {
  const user = sessionUser(req);
  if (!user) return res.status(401).json({ error: 'Not signed in' });
  if (user.role !== 'admin') return res.status(403).json({ error: 'Admin only' });
  req.user = user;
  next();
}

module.exports = { SESSION_COOKIE, hashCode, createSession, sessionUser, requireAuth, requireAdmin };
