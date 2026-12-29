const crypto = require('crypto');
const { Router } = require('express');
const { verifyPayment, initializeWebPayment } = require('./services/paystack');
const { sendPaymentReceiptEmail } = require('./services/email');
const db = require('./db/client');
const { collects, priceFor } = require('./services/collection');
const { safeEqual } = require('./services/rateLimit');

const router = Router();

// ── Pay now — a link that can't go stale ──────────────────────────────────────
//
// Reminder emails point here rather than at a checkout URL. A reminder can be
// opened five days after it was sent, and a Paystack link minted at send time
// may not still be good by then; this mints one at the moment it's clicked.
//
// It also means the email carries no frontend URL at all, which is what put a
// localhost link in front of people in the first place.
router.get('/pay/:participantId', async (req, res) => {
  const frontendUrl = (process.env.FRONTEND_URL || 'https://karije.com').replace(/\/$/, '');

  let planUrl = null;
  try {
    const participant = await db.participants.getById(req.params.participantId);
    if (!participant) {
      console.warn('[pay] no such participant', req.params.participantId);
      return res.redirect(`${frontendUrl}/my-plans`);
    }

    planUrl = `${frontendUrl}/plan/${participant.trip_id}`;

    // Never send someone to pay for something they've already paid for.
    if (participant.paid) return res.redirect(`${planUrl}?paid=1`);
    // A lapsed reservation: the plan page explains and lets them join again.
    if (participant.released_at) return res.redirect(planUrl);

    // Paystack can't raise a transaction without an email address, and the
    // amount comes off the plan (or, for an installment payer, off their own
    // next-due slice). Missing either, the plan page handles it — that's the
    // form that asks.
    const trip = await db.trips.get(participant.trip_id);
    // A friend trip Karije isn't booking doesn't take payments through Karije.
    if (!trip || !collects(trip)) {
      console.warn('[pay] trip does not take payment through Karije', participant.trip_id);
      return res.redirect(`${planUrl}?payerr=nopay`);
    }
    const { targetAmount, chargeAmount } = await db.participants.computeCharge(
      participant, priceFor(trip, participant), { payInFull: req.query.full === '1' }
    );
    if (!participant.email) return res.redirect(`${planUrl}?payerr=email`);
    if (!chargeAmount || chargeAmount <= 0) {
      console.warn('[pay] no amount to charge', participant.id, { price: priceFor(trip, participant) });
      return res.redirect(`${planUrl}?payerr=amount`);
    }

    const { reference, authorization_url } = await initializeWebPayment({
      tripId:        participant.trip_id,
      participantId: participant.id,
      email:         participant.email,
      name:          participant.name,
      amountNGN:     chargeAmount,
      callbackUrl:   `${planUrl}?paid=1`,
      // Setting up auto-pay needs a card to charge next month.
      channels:      participant.autopay && !participant.paystack_auth_code ? ['card'] : undefined,
    });

    await db.participants.updatePayment({
      id:           participant.id,
      email:        participant.email,
      amount:       targetAmount,
      paystack_ref: reference,
      paystack_url: authorization_url,
    });

    return res.redirect(authorization_url);
  } catch (err) {
    // A dead-end link is bad; a stack trace in the browser is worse. Send them
    // somewhere real and leave the reason in the logs.
    console.error('[pay]', req.params.participantId, err.message);
    return res.redirect(planUrl ? `${planUrl}?payerr=1` : frontendUrl);
  }
});

// ── Shared payment processing logic ───────────────────────────────────────────
async function processPayment(reference) {
  const result = await verifyPayment(reference);
  if (!result.success) return false;
  if (result.currency && result.currency !== 'NGN') {
    console.warn(`[processPayment] ${reference} was paid in ${result.currency}, not NGN — not credited; check it in the Paystack dashboard`);
    return false;
  }

  // Book now: an instant booking of a Karije trip. Confirmed here, once.
  if (reference.startsWith('BOOK-')) {
    const bk = await require('./routes/tripTools').confirmBooking(reference, result);
    return !!bk && bk.status === 'confirmed';
  }

  // ── Phase 6: web squad payments (participants table) ──────────────────────
  // References starting with WEBSQ- belong to web squad members.
  if (reference.startsWith('WEBSQ-')) {
    // The reference stored on the row is only ever the most recent one, and
    // someone can pay from an older reminder's link. Fall back to the
    // participant Paystack carries in the transaction metadata — without it the
    // money arrives and nobody gets credited for it.
    const participant =
      (await db.participants.getByRef(reference)) ||
      (result.participantId ? await db.participants.getById(result.participantId) : null);
    if (!participant) { console.warn('[processPayment] participant not found for ref', reference); return false; }

    // Idempotency lives on the reference now, not a boolean — a participant
    // on an installment plan legitimately pays more than once, each under a
    // fresh reference, so "already paid" can no longer be the only guard.
    const { credited, paid, paidTotal } = await db.participants.recordPayment({
      id:       participant.id,
      tripId:   participant.trip_id,
      amount:   result.amountNGN,
      reference,
    });
    if (!credited) return false; // this reference was already recorded

    // Tell the agency (and Karije) straight away. Non-blocking, and only on
    // the first recording of this reference, so never twice.
    require('./services/paymentAlerts').paymentReceived({
      participant: { ...participant, ...(await db.participants.getById(participant.id)) },
      amount: result.amountNGN, paid, paidTotal,
    });

    // Auto-pay: keep the card from this instalment, only if the traveller
    // opted in and Paystack marked the card reusable.
    if (!paid && participant.payment_plan === 'installment' && participant.autopay
        && result.authorization && result.authorization.channel === 'card') {
      await db.raw(
        `UPDATE participants SET paystack_auth_code = ?, paystack_auth_email = ?, autopay_card = ?, autopay_failures = 0
          WHERE id = ?`,
        [result.authorization.code, result.customerEmail || participant.email, result.authorization.label, participant.id]
      );
    }
    console.log(`[processPayment] web participant ${participant.id} paid ${result.amountNGN} for trip ${participant.trip_id}${paid ? ' — fully paid' : ' — installment recorded'}`);

    // Receipt. Non-blocking — a mail failure must never make a paid person
    // look unpaid, and the payment is already recorded either way.
    ;(async () => {
      try {
        const trip = await db.trips.get(participant.trip_id);
        const plan = trip?.plan ? JSON.parse(trip.plan) : null;
        await sendPaymentReceiptEmail({
          to:        participant.email,
          name:      participant.name,
          tripName:  plan?.curated?.name || trip?.destination || 'your trip',
          // The amount actually charged this time, not the full target — for
          // an installment payer these differ, and the receipt should say
          // what just happened, not the whole plan's price.
          amount:    result.amountNGN || 0,
          // Falling back to '' produced "/plan/abc" — a relative link, which is
          // meaningless in an email client.
          link:      `${(process.env.FRONTEND_URL || 'https://karije.com').replace(/\/$/, '')}/plan/${participant.trip_id}`,
          reference,
        });
      } catch (err) {
        console.warn('[processPayment] receipt email failed:', err.message);
      }
    })();

    // Paid in full: their ticket, by email.
    if (paid) {
      require('./services/tickets').issue(participant.id)
        .catch((err) => console.warn('[processPayment] ticket failed:', err.message));
    }

    return true;
  }

  // ── Agency ₦10k/month subscription billing ─────────────────────────────────
  // Covers both the one-time card-capture charge (a real browser checkout
  // redirect) and every later recurring charge (fired by the cron in
  // services/subscriptionBilling.js via charge_authorization — this webhook
  // arrives for those too, alongside the cron's own synchronous response;
  // db.agents.creditSubscriptionCharge is what makes handling both safe).
  if (reference.startsWith('PROSUB-')) {
    if (!result.agentId) { console.warn('[processPayment] no agent_id on ref', reference); return false; }
    if (!result.authorizationCode) {
      // A card-capture attempt that succeeded but wasn't marked reusable —
      // shouldn't happen given channels:['card'], but if it does, there's
      // no way to charge this agency again later, so don't pretend billing
      // is set up.
      console.warn('[processPayment] PROSUB- charge had no reusable authorization', reference);
      return false;
    }
    const credited = await db.agents.creditSubscriptionCharge({
      agentId:           result.agentId,
      authorizationCode: result.authorizationCode,
      amount:            result.amountNGN,
      reference,
    });
    if (credited) console.log(`[processPayment] agent ${result.agentId} subscription charged ${result.amountNGN}`);
    return credited;
  }

  // ── Friend-trip organiser fee (the Reminders option) ──────────────────────
  if (reference.startsWith('TRIPFEE-')) {
    const fee = await db.raw('SELECT * FROM trip_fees WHERE reference = ?', [reference]);
    if (!fee || fee.status !== 'awaiting') return false;
    if (result.amountNGN < Number(fee.amount)) {
      console.warn(`[processPayment] ${reference} paid ${result.amountNGN}, fee is ${fee.amount} — not switched on`);
      return false;
    }
    const marked = await db.exec(`UPDATE trip_fees SET status = 'paid', paid_at = unixepoch() WHERE reference = ? AND status = 'awaiting'`, [reference]);
    if (!marked) return false;
    await db.raw('UPDATE trips SET collection_tier = ? WHERE id = ?', [fee.tier, fee.trip_id]);
    console.log(`[processPayment] trip ${fee.trip_id} paid the ${fee.tier} fee (${result.amountNGN})`);
    return true;
  }

  // ── AI trip plan pack (₦500 for 3 plans) ──────────────────────────────────
  if (reference.startsWith('AIPLAN-')) {
    if (!result.userId || result.credits <= 0) { console.warn('[processPayment] AIPLAN- missing user/credits', reference); return false; }
    const credited = await db.aiCredits.recordPurchase({
      userId:    result.userId,
      email:     result.customerEmail,
      amount:    result.amountNGN,
      credits:   result.credits,
      reference,
    });
    if (credited) console.log(`[processPayment] user ${result.userId} bought ${result.credits} AI plan credits`);
    return credited;
  }

  console.warn('[processPayment] unrecognised reference', reference);
  return false;
}

// ── Paystack server-to-server webhook (POST) ──────────────────────────────────
router.post('/payment/webhook', async (req, res) => {
  if (!process.env.PAYSTACK_SECRET_KEY || typeof req.rawBody !== 'string') return res.sendStatus(400);
  const hash = crypto
    .createHmac('sha512', process.env.PAYSTACK_SECRET_KEY)
    .update(req.rawBody)
    .digest('hex');

  // Constant-time, so the signature can't be worked out from response times.
  if (!safeEqual(hash, String(req.headers['x-paystack-signature'] || ''))) {
    console.warn('[payment/webhook] invalid signature — ignoring');
    return res.sendStatus(400);
  }

  res.sendStatus(200);

  const { event, data } = req.body;
  if (event !== 'charge.success') return;

  try {
    await processPayment(data.reference);
  } catch (err) {
    console.error('[payment/webhook]', err.message);
  }
});

module.exports = router;

// The payment-status endpoint in routes/api.js needs this too: a browser coming
// back from Paystack shouldn't be stuck waiting on a webhook that may never
// arrive. Shared rather than reimplemented so crediting a payment, sending the
// receipt and staying idempotent happen in exactly one place.
module.exports.processPayment = processPayment;
