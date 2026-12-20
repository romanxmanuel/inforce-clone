// VTR Leads portal server. Express + SQLite, vanilla JS frontend, no build step.
// Run: npm install && npm run seed && npm start   (http://localhost:3100)
const path = require('path');
const express = require('express');
const cookieParser = require('cookie-parser');
const db = require('./db');
const { seedCatalogIfEmpty } = require('./lib/catalog-seed');
const engine = require('./lib/engine');
const { sessionUser } = require('./lib/auth');

seedCatalogIfEmpty();
engine.syncTrickleTimer();

const app = express();
app.use(express.json());
app.use(cookieParser());

app.use('/api/auth', require('./routes/auth'));
app.use('/api/admin', require('./routes/admin'));
app.use('/api', require('./routes/api'));

// Stripe return (only used when STRIPE_SECRET_KEY is set): mark the checkout
// paid from the success redirect. A production deployment should ALSO listen
// to the checkout.session.completed webhook; the shape is the same
// fulfillCheckout() call used by the test flow.
app.get('/billing/return', (req, res) => {
  res.redirect('/app#billing');
});

// Test checkout page (test payment mode only; Stripe hosts its own page).
app.get('/checkout/test/:id', (req, res) => {
  if (!sessionUser(req)) return res.redirect('/');
  res.sendFile(path.join(__dirname, 'public', 'checkout.html'));
});

app.get('/', (req, res) => {
  if (sessionUser(req)) return res.redirect('/app');
  res.sendFile(path.join(__dirname, 'public', 'signin.html'));
});
app.get('/app', (req, res) => {
  if (!sessionUser(req)) return res.redirect('/');
  res.sendFile(path.join(__dirname, 'public', 'app.html'));
});
app.get('/admin', (req, res) => {
  const u = sessionUser(req);
  if (!u) return res.redirect('/');
  if (u.role !== 'admin') return res.status(403).send('Admin only');
  res.sendFile(path.join(__dirname, 'public', 'admin.html'));
});
app.get('/inbox', (req, res) => res.sendFile(path.join(__dirname, 'public', 'inbox.html')));
app.get('/receipt/:id', (req, res) => {
  if (!sessionUser(req)) return res.redirect('/');
  res.sendFile(path.join(__dirname, 'public', 'receipt.html'));
});

app.use(express.static(path.join(__dirname, 'public')));

app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: 'Server error: ' + err.message });
});

const PORT = process.env.PORT || 3100;
app.listen(PORT, () => {
  console.log(`VTR Leads portal on http://localhost:${PORT} (payments: ${process.env.STRIPE_SECRET_KEY ? 'stripe' : 'TEST MODE, no real charges'})`);
});
