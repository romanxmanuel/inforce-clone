// Payment adapter interface.
//
//   createCheckout({ user, catalog, mode, amountCents, ... }) -> { id, url, provider }
//   confirm(checkoutId, payload) -> { ok, providerRef }
//
// Two implementations:
// - TestPaymentAdapter (default): local checkout page, test card, never charges
//   anything. Used whenever STRIPE_SECRET_KEY is not set.
// - StripePaymentAdapter: written against the official Stripe SDK shape
//   (stripe.checkout.sessions.create). It activates automatically when
//   STRIPE_SECRET_KEY is set AND the 'stripe' package is installed
//   (npm install stripe). Until then it refuses loudly instead of charging.
const crypto = require('crypto');

class TestPaymentAdapter {
  constructor() { this.name = 'test'; }
  async createCheckout({ checkoutId }) {
    return { id: checkoutId, url: `/checkout/test/${checkoutId}`, provider: 'test' };
  }
  async confirm() { return { ok: true, providerRef: 'test_' + crypto.randomBytes(6).toString('hex') }; }
}

class StripePaymentAdapter {
  constructor(key) { this.name = 'stripe'; this.key = key; }
  stripe() {
    try { return require('stripe')(this.key); }
    catch (e) { throw new Error('STRIPE_SECRET_KEY is set but the stripe package is not installed. Run: npm install stripe'); }
  }
  async createCheckout({ user, catalog, mode, amountCents, checkoutId, baseUrl }) {
    const stripe = this.stripe();
    const session = await stripe.checkout.sessions.create({
      mode: mode === 'subscribe' ? 'subscription' : 'payment',
      customer_email: user.email,
      line_items: [{
        quantity: 1,
        price_data: {
          currency: 'usd',
          unit_amount: amountCents,
          product_data: { name: `VTR Leads: ${catalog.name}` },
          ...(mode === 'subscribe' ? { recurring: { interval: catalog.kind === 'seat' ? 'month' : 'week' } } : {})
        }
      }],
      metadata: { checkout_id: checkoutId },
      success_url: `${baseUrl}/billing/return?cs={CHECKOUT_SESSION_ID}`,
      cancel_url: `${baseUrl}/app#billing`
    });
    return { id: checkoutId, url: session.url, provider: 'stripe', providerSession: session.id };
  }
  async confirm() { throw new Error('Stripe checkouts confirm via webhook / success return, not confirm()'); }
}

function getAdapter() {
  if (process.env.STRIPE_SECRET_KEY) return new StripePaymentAdapter(process.env.STRIPE_SECRET_KEY);
  return new TestPaymentAdapter();
}

module.exports = { getAdapter, TestPaymentAdapter, StripePaymentAdapter };
