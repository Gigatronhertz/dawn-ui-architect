# Payments: how Karije takes money

Karije is the seller (merchant of record) for every trip it takes payment for.
All payments run through **Paystack** and settle into Karije's own account.
Agencies are suppliers: Karije pays them after each trip under the supplier
agreement.

## Which trips take payment

| Trip | Who sells it | Takes payment through Karije |
|---|---|---|
| Agency trip | Karije (agency is the supplier) | Yes |
| Curated trip | Karije | Yes |
| Friend trip, "Karije books it" (price accepted) | Karije | Yes |
| Friend trip, Free or Reminders | Nobody | No — friends pay the organiser themselves |

`services/collection.js` → `collects(trip)` decides this.

Friend-trip options (`TIERS`): **Free**, **Reminders** (₦1,000 per trip, paid
by the organiser at a Paystack checkout, reference `TRIPFEE-…`), and
**Karije books it** (free to ask; Karije quotes a price per person; the
organiser accepts or declines).

## Paying for a place

1. A traveller joins → their place is **reserved** until their first payment.
   The trip owner sets how long (6h, 12h, 1 day, 2 days, 3 days or 7 days;
   default 1 day). Unpaid places are released by the hourly tick
   (`services/reservations.js`). Paying from an old link restores the place.
2. `/api/public/plan/:tripId/pay` starts a Paystack checkout (reference
   `WEBSQ-…`), in full or a first instalment.
3. Paystack calls `/payment/webhook`. The signature (HMAC-SHA512) is checked
   in constant time; `processPayment` re-verifies the payment with Paystack,
   credits NGN payments only, and is idempotent on the reference.
4. The status page also verifies with Paystack, so a missed webhook heals
   itself.
5. The agency and `ADMIN_NOTIFY_EMAIL` get an email for each payment
   (`services/paymentAlerts.js`).

## Monthly payments

Travellers can pay monthly. The first instalment confirms the place. Later
instalments are charged automatically on the saved card (`chargeInstalment`);
if that fails, they get an email reminder with a pay link.

## Reminders

Email only (Resend). Inside the reservation window, a reminder goes out at
50% and 35% of the hold time (`reminders.stepsFor`). After that, instalment
reminders and daily digests run from the hourly tick.

## Other payments on the same webhook

- `PROSUB-…` — Pro subscription (`PRO_SUBSCRIPTION_FEE`)
- `AIPLAN-…` — AI plan packs
- `TRIPFEE-…` — the Reminders fee

These only charge when `PREMIUM_LOCKED` is not `"true"`.

## Admin

Admin → **Payments** (live feed), **Bookings** ("Karije books it" requests and
quotes), **Risk** (flags such as payments over `RISK_LARGE_PAYMENT_NGN`, payout
changes).

## Setup checklist

- `PAYSTACK_SECRET_KEY` set on the backend.
- Paystack dashboard → Settings → API Keys & Webhooks → webhook URL:
  `https://<backend>/payment/webhook`.
- `ADMIN_NOTIFY_EMAIL`, `RESEND_API_KEY`, `EMAIL_FROM` set so alerts send.
