/**
 * Payment settings and friend-trip options. Payments themselves run through
 * Paystack (routes/api.js /pay, webhook.js).
 *
 *   GET  /api/payments/config                  — fees and whether bank lookup works
 *   GET  /api/banks                            — banks for the payout picker (Paystack)
 *   POST /api/banks/resolve                    — the name on an account (Paystack)
 *   GET  /api/auth/plans/:tripId/collection    — a friend trip's option and any fee due
 *   POST /api/auth/plans/:tripId/collection    — choose free / reminders / Karije books it
 *   POST /api/auth/plans/:tripId/managed       — accept or decline Karije's price
 */
const { Router } = require('express');
const db = require('../db/client');
const paystack = require('../services/paystack');
const premium = require('../services/premium');
const { requireAuth } = require('../middleware/auth');
const { limit } = require('../services/rateLimit');
const { TIERS, tripKind } = require('../services/collection');

const api = Router();      // mounted at /api

const frontend = () => (process.env.FRONTEND_URL || 'https://karije.com').replace(/\/$/, '');

// ── Config and banks ───────────────────────────────────────────────────────

api.get('/payments/config', (_req, res) => {
  res.json({
    provider: 'paystack',
    bankLookup: paystack.available(),
    tiers: Object.fromEntries(Object.entries(TIERS).map(([k, v]) => [k, { ...v, amount: premium.LOCKED ? 0 : v.amount, listAmount: v.amount }])),
    feesWaived: premium.LOCKED,
    organiserFeePercent: require('../services/fees').percent(),
    organiserFeeCapMonthly: require('../services/fees').monthlyCap(),
  });
});

api.get('/banks', async (_req, res) => {
  if (!paystack.available()) return res.status(503).json({ error: 'Bank lookup is not available yet.' });
  try {
    res.json({ banks: await paystack.listBanks() });
  } catch (err) {
    console.error('[api/banks]', err.message);
    res.status(502).json({ error: 'Could not load the bank list. Try again shortly.' });
  }
});

api.post('/banks/resolve', limit({ name: 'bank-resolve', max: 30, windowMs: 15 * 60 * 1000 }), requireAuth, async (req, res) => {
  if (!paystack.available()) return res.status(503).json({ error: 'Bank lookup is not available yet.' });
  const bankCode = String(req.body?.bankCode || '').trim();
  const accountNumber = String(req.body?.accountNumber || '').replace(/\D/g, '');
  if (!bankCode || accountNumber.length !== 10) {
    return res.status(400).json({ error: 'Pick a bank and enter the 10-digit account number.' });
  }
  try {
    res.json(await paystack.resolveAccount({ bankCode, accountNumber }));
  } catch (err) {
    res.status(400).json({ error: 'We could not find that account. Check the bank and number.' });
  }
});

// ── Friend-trip options ────────────────────────────────────────────────────

async function ownTripOr(res, req) {
  const trip = await db.trips.get(req.params.tripId);
  if (!trip) { res.status(404).json({ error: 'Plan not found.' }); return null; }
  if (trip.user_id !== req.user.uid) { res.status(403).json({ error: 'This is not your plan.' }); return null; }
  if (tripKind(trip) !== 'friend') { res.status(400).json({ error: 'This trip is run by an agency or by Karije.' }); return null; }
  return trip;
}

async function collectionState(trip) {
  // A fee paid at Paystack but not yet reported by the webhook is picked up
  // here, by asking Paystack directly (processPayment is idempotent).
  let fee = await db.raw(`SELECT * FROM trip_fees WHERE trip_id = ? ORDER BY created_at DESC LIMIT 1`, [trip.id]);
  if (fee && fee.status === 'awaiting' && paystack.available()) {
    try {
      const { processPayment } = require('../webhook');
      if (await processPayment(fee.reference)) {
        trip = await db.trips.get(trip.id);
        fee = await db.raw('SELECT * FROM trip_fees WHERE reference = ?', [fee.reference]);
      }
    } catch (_) { /* not paid yet, or Paystack unreachable — show it as pending */ }
  }
  return {
    tier: trip.collection_tier || 'none',
    // "Karije books it": requested → quoted → accepted (or declined).
    managed: trip.collection_tier === 'managed' || trip.managed_status ? {
      status: trip.managed_status || null,
      price:  trip.managed_price ? Number(trip.managed_price) : null,
      payBy:  trip.managed_pay_by || null,
      note:   trip.managed_note || null,
    } : null,
    feesWaived: premium.LOCKED,
    pendingFee: fee && fee.status === 'awaiting' ? {
      tier: fee.tier, amount: Number(fee.amount), reference: fee.reference, checkoutUrl: fee.checkout_url || null,
    } : null,
  };
}

api.get('/auth/plans/:tripId/collection', requireAuth, async (req, res) => {
  const trip = await ownTripOr(res, req);
  if (!trip) return;
  res.json(await collectionState(trip));
});

async function paymentsOn(tripId) {
  const row = await db.raw('SELECT COUNT(*) AS n FROM participant_payments WHERE trip_id = ?', [tripId]);
  return Number(row?.n || 0) > 0;
}

/** Body: { tier: "none" | "notify" | "managed" } */
api.post('/auth/plans/:tripId/collection', requireAuth, async (req, res) => {
  try {
    const trip = await ownTripOr(res, req);
    if (!trip) return;
    const tier = String(req.body?.tier || '');
    if (!TIERS[tier]) return res.status(400).json({ error: 'Choose free, reminders or Karije books it.' });

    // Asking Karije to book the trip: free to ask; Karije replies with a price.
    if (tier === 'managed') {
      if (trip.collection_tier !== 'managed' || trip.managed_status === 'declined') {
        await db.raw(
          `UPDATE trips SET collection_tier = 'managed', managed_status = 'requested', managed_requested_at = unixepoch(),
                  managed_price = NULL, managed_pay_by = NULL, managed_note = NULL, managed_quoted_at = NULL, managed_decided_at = NULL
            WHERE id = ?`, [trip.id]);
      }
      return res.json(await collectionState(await db.trips.get(trip.id)));
    }
    // Leaving a Karije-booked trip is only possible before anyone has paid.
    if (trip.collection_tier === 'managed') {
      if (await paymentsOn(trip.id)) {
        return res.status(409).json({ error: 'Friends have already paid Karije for this trip. Email hello@karije.com to change it.' });
      }
      await db.raw(`UPDATE trips SET managed_status = NULL WHERE id = ?`, [trip.id]);
      trip.collection_tier = 'none';
    }

    const current = TIERS[trip.collection_tier] ? trip.collection_tier : 'none';
    // Free, stepping down, or fees waived: no payment.
    if (premium.LOCKED || TIERS[tier].amount <= TIERS[current].amount) {
      await db.raw('UPDATE trips SET collection_tier = ? WHERE id = ?', [tier, trip.id]);
      return res.json(await collectionState(await db.trips.get(trip.id)));
    }
    if (!paystack.available()) return res.status(503).json({ error: 'Payments are not enabled yet.' });

    // Upgrading to Reminders: the organiser pays the fee at Paystack; the
    // webhook (or the next look at this page) switches it on.
    const owed = TIERS[tier].amount - TIERS[current].amount;
    const user = await db.users.get(req.user.uid);
    const email = user?.email || req.user.email;
    if (!email) return res.status(400).json({ error: 'Add an email to your account first — it\'s where your receipt goes.' });
    const { reference, authorization_url } = await paystack.initializeTripFee({
      tripId: trip.id, email, amountNGN: owed, callbackUrl: `${frontend()}/plan/${trip.id}?fee=1`,
    });
    await db.raw(
      `INSERT INTO trip_fees (reference, trip_id, tier, amount, checkout_url) VALUES (?, ?, ?, ?, ?)`,
      [reference, trip.id, tier, owed, authorization_url]
    );
    res.json(await collectionState(trip));
  } catch (err) {
    console.error('[api/collection]', err.message);
    res.status(502).json({ error: 'Could not set that up. Please try again.' });
  }
});

/** Body: { accept: boolean } — the organiser's answer to Karije's quote. */
api.post('/auth/plans/:tripId/managed', requireAuth, async (req, res) => {
  const trip = await ownTripOr(res, req);
  if (!trip) return;
  if (trip.collection_tier !== 'managed' || trip.managed_status !== 'quoted') {
    return res.status(409).json({ error: 'There’s no price waiting for your answer.' });
  }
  if (req.body?.accept === true) {
    await db.raw(`UPDATE trips SET managed_status = 'accepted', managed_decided_at = unixepoch() WHERE id = ?`, [trip.id]);
  } else {
    await db.raw(`UPDATE trips SET managed_status = 'declined', collection_tier = 'none', managed_decided_at = unixepoch() WHERE id = ?`, [trip.id]);
  }
  res.json(await collectionState(await db.trips.get(trip.id)));
});

module.exports = { api };
