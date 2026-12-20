# Deploying the VTR Leads portal

This is the full-stack version of the Inforce Leads clone: real accounts,
billing, a credits ledger, a call delivery simulator, and stats, all computed
from a SQLite database. The static marketing site on GitHub Pages is separate
and untouched.

## Run it locally (this machine, right now)

```sh
cd ~/workspace/inforce-clone/app
npm install
npm run seed     # one time: Roman's week-of-12/14 shape + a demo agent
npm start        # http://localhost:3100
```

Sign in with `romanxmanuel@gmail.com` (or `agent@demo.local`). There is no
mail server: the 6-digit code lands on the dev inbox page at
`http://localhost:3100/inbox`. Payments run in TEST MODE (a banner says so);
test card `4242 4242 4242 4242` pays, a card ending `0002` declines.

## Run it on the Mac mini behind Tailscale (later, Roman's call)

The mini is the home base for Roman's services. Suggested shape, mirroring
the existing board/music services:

1. Copy `app/` to the mini (leave `node_modules` and `data/` behind):
   `rsync -av --exclude node_modules --exclude data ~/workspace/inforce-clone/app/ romanempirevtr@100.87.195.7:~/vtr-leads-portal/`
   (SSH goes through the Tailscale proxy helper in TOOLS.md.)
2. On the mini: `cd ~/vtr-leads-portal && npm install --omit=dev && npm run seed`
   Use the mini's node (`~/muse-build/node/bin/node`) if the system node is old; Node 20+ required.
3. Run it as a LaunchAgent like the other services, for example
   `com.romanempire.vtrleads`, with `KeepAlive` true, working directory
   `~/vtr-leads-portal`, command `node server.js`, and environment
   `PORT=3200`. Follow the mini rules: background work only, never disturb
   Roman's foreground apps.
4. Expose it on the tailnet only: bind through the existing Tailscale serve
   setup, e.g. `tailscale serve --bg 3200`, giving an
   `https://romans-mac-mini.tail78e8af.ts.net/...` style URL on the private
   tailnet. Do NOT publish it to the public internet: the dev inbox page
   shows sign-in codes to anyone who can open it.
5. Back up `data/vtr-leads.db` with the other mini data. It is the whole
   business state (accounts, ledger, calls).

## Going live for real (checklist, in order)

1. **Mail**: replace the outbox insert in `routes/auth.js` with a real
   provider (SES, Postmark, or SMTP) and delete or lock down `/inbox` and
   `GET /api/auth/dev/inbox`. Until then, anyone with the URL can read
   sign-in codes.
2. **Stripe**: `npm install stripe`, set `STRIPE_SECRET_KEY` (and use a
   restricted key). The adapter switches automatically; the checkout page
   becomes Stripe's hosted page. Add a webhook endpoint for
   `checkout.session.completed` that calls `fulfillCheckout()` so a closed
   browser tab cannot lose a paid purchase. Set prices in the admin catalog
   page, they are data, not code.
3. **Telephony**: the delivery engine is a simulator. A real provider
   (Twilio, Telnyx, or the existing dialer) replaces `simulateCall()`'s
   call generation: inbound webhook -> same eligibility/priority logic ->
   bridge the call -> write the same calls row -> put real audio behind
   `GET /api/calls/:id/recording`.
4. **Domain + TLS**: put it behind the tailnet name or a real domain with
   HTTPS before anyone outside the tailnet touches it. Session cookies are
   httpOnly and SameSite=Lax; add `Secure` once it is HTTPS-only (one-line
   change where the cookie is set in `routes/auth.js`).
5. **Backups**: nightly copy of `data/vtr-leads.db` (WAL mode: copy the
   `.db`, `.db-wal`, and `.db-shm` files together, or use
   `sqlite3 .backup`).

## Environment variables

| Var | Default | Meaning |
| --- | --- | --- |
| `PORT` | `3100` | listen port |
| `DB_PATH` | `./data/vtr-leads.db` | SQLite file |
| `STRIPE_SECRET_KEY` | unset | set to switch payments from test mode to Stripe |

## What is intentionally not here yet

- Subscription auto-renewal billing: subscriptions record their period and
  the cancel-at-period-end state; a renewal job (charge + grant the next
  week) is the next build once Stripe is live, because charging is Stripe's
  job in that mode.
- Real call audio and a real dialer (see Telephony above).
- Password auth: the real portal is email-code only, so the clone is too.
