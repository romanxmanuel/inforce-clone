# VTR Leads portal API

Base URL: the app server (default `http://localhost:3100`). All business time
is America/New_York. Weeks start Monday. Money is integer cents everywhere.

Auth is a session cookie (`vtr_session`, httpOnly) set by the verify call.
Every route below except the auth routes requires it. Admin routes also
require the user's role to be `admin`.

## Auth

| Route | Body / notes | Returns |
| --- | --- | --- |
| `POST /api/auth/signup` | `{ name, email, phone, npn }` creates the account (no code yet) | `{ ok, existed, user }` |
| `POST /api/auth/request-code` | `{ email, name?, phone?, npn? }` find-or-create user, generate a 6-digit code (hashed at rest, 10 min expiry, single use) and "send" it: a row in the outbox table | `{ ok, inbox: "/inbox" }` |
| `POST /api/auth/verify` | `{ email, code }` | sets the session cookie, `{ ok, user }` |
| `POST /api/auth/signout` | | `{ ok }` |
| `GET /api/auth/me` | | `{ user }` or 401 |
| `GET /api/auth/dev/inbox` | the dev mailbox: every email the app has sent | `{ messages: [...] }` |

Mail delivery point: the single outbox insert in `routes/auth.js`. Replace it
with SES / Postmark / SMTP to send real mail; the dev inbox page (`/inbox`)
reads the same table.

## Agent portal

| Route | Notes |
| --- | --- |
| `GET /api/settings` | user profile + settings (days, calls/day, status, DND minutes today) |
| `PUT /api/settings` | `{ name, phone, npn, days: ["Mon",...], calls_per_day: 5|7|10|12|15 }` |
| `POST /api/status` | `{ status: "available" | "dnd" }`; leaving DND banks the elapsed minutes into today's DND meter |
| `GET /api/catalog` | active catalog items + `payment_mode` (`test` or `stripe`) |
| `POST /api/billing/quote` | `{ catalog_id, mode: "once"|"subscribe", promo_code? }` -> priced quote with promo and streak broken out |
| `POST /api/billing/checkout` | `{ catalog_id, mode, promo_code?, days? }` -> `{ checkout_id, url }` (test checkout page, or Stripe hosted page in Stripe mode) |
| `GET /api/billing/checkout-session/:id` | checkout page data (test mode) |
| `POST /api/billing/checkout-session/:id/confirm` | test-mode payment. Card `4242 4242 4242 4242` pays; a number ending `0002` declines with 402. On success the purchase is fulfilled (purchase row, subscription, ledger grant, invoice) |
| `GET /api/billing/purchases` | `{ purchases, subscriptions, invoices }` for the signed-in agent |
| `POST /api/billing/subscription/:id/cancel` | sets `cancel_at_period_end` |
| `GET /api/billing/invoice/:id` | one invoice (the printable receipt page at `/receipt/:id` renders it) |
| `GET /api/credit` | `{ balance, rows, purchases }`. Balance is computed from the ledger, never stored. Rows are grants with used / remaining / expires / status |
| `GET /api/calls` | filters: `range=today|week|last-week|custom` (+ `week`, `from`, `to`), `filter=answered|sold`, `source=google`, `outcome=<outcome>` |
| `PATCH /api/calls/:id` | `{ outcome, ap }` (ap in dollars). Setting a positive AP marks the call Sold, like the real portal's AP editor |
| `GET /api/calls/:id/recording` | recording placeholder: duration + generated transcript |
| `POST /api/calls/simulate` | deliver a simulated inbound call to yourself through the real engine rules |
| `GET /api/stats?week=YYYY-MM-DD` | per-day received/answered/billable + totals (calls, answered, billable, sold, sales %, AP cents, cost at $30/billable call, Google count) and the current credit balance |
| `POST /api/message` | "Message us": stored in the outbox table addressed to support |

Outcomes: Not sold, Sold, Already had a policy, No answer, Not qualified,
Voicemail, Wrong number, Hung up, Will call back, No AP entered.

## Admin (role `admin`)

| Route | Notes |
| --- | --- |
| `GET /api/admin/overview` | totals (agents, calls, revenue, open checkouts), the eligible-agent list right now, trickle state |
| `GET /api/admin/users` | every agent with status, DND minutes today, days, cap, calls today, ledger balance |
| `GET /api/admin/purchases` | latest 200 purchases across agents |
| `POST /api/admin/grant` | `{ user_id, amount, note }` hand-added credit; expires 14 days after it is added |
| `POST /api/admin/simulate` | `{ agent_id? }` deliver a call (engine picks by priority when no agent is given) |
| `POST /api/admin/trickle` | `{ on: true|false }` automatic delivery, one call every ~45 s while any agent is eligible |
| `GET /api/admin/catalog` / `PATCH /api/admin/catalog/:id` | read / edit catalog rows (name, price_cents, calls_included, per_day_max, blurb, active, streak_eligible) |
| `GET /api/admin/promos` / `POST /api/admin/promos` | list / create promo codes (`kind: fixed` = cents off, `percent` = % off) |

## Delivery engine rules (lib/engine.js)

An agent is eligible when: today (ET) is one of their call days, status is
Available, calls today are under their calls-per-day cap, and their ledger
balance is above zero. Priority: least DND minutes today, then fewest calls
today. Every delivered call consumes one ledger unit FIFO (oldest expiring
grant first) and lands in the calls table with product, age, state, and
source (Google ads / organic).

## Credits ledger (lib/ledger.js)

One table, three row kinds: `grant` (+n, with expiry), `use` (-1 per delivered
call), `expire` (-remainder, written by the sweep when a grant passes its
expiry unused). Balances and the Credit page are computed from these rows.
Week purchases grant their calls for 21 days (the week plus the 2-week
carryover); day products grant for 7 days; hand-added credit expires in
14 days.

## Payments (lib/payments.js)

Adapter interface: `createCheckout(...)` and `confirm(...)`.
`TestPaymentAdapter` is the default and never charges. `StripePaymentAdapter`
is written against the official Stripe SDK (`stripe.checkout.sessions.create`)
and activates when `STRIPE_SECRET_KEY` is set and the `stripe` package is
installed; fulfillment is shared (`lib/fulfill.js`), so the Stripe success
return / a `checkout.session.completed` webhook calls the same code path as
the test confirm.
