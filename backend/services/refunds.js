/**
 * Refunds and cancellations for trips Karije collects money for.
 *
 * Money only goes back when admin presses Refund: an organiser can ask for a
 * refund (one person, or everyone by cancelling the trip), and admin sees the
 * request. A refund goes back through Paystack to the card or account each
 * payment came from, and is recorded as a negative row in
 * participant_payments, so every total of what someone paid, what was
 * collected and what the organiser is owed nets it off by itself.
 */
const crypto = require('crypto');
const db = require('../db/client');
const paystack = require('./paystack');
const ledger = require('./ledger');
const { sendNoticeEmail } = require('./email');
const fmtNGN = (n) => `₦${Math.round(Number(n) || 0).toLocaleString('en-NG')}`;

const frontend = () => (process.env.FRONTEND_URL || 'https://karije.com').replace(/\/$/, '');
const REFUND_PREFIX = 'refund:';
const tripName = (trip) => {
  let plan = null; try { plan = trip?.plan ? JSON.parse(trip.plan) : null; } catch (_) { /* bad JSON */ }
  return trip?.title || plan?.curated?.name || trip?.destination || 'your trip';
};

class RefundError extends Error {
  constructor(message, code, status = 400, extra = {}) { super(message); this.code = code; this.status = status; Object.assign(this, extra); }
}

/** Payments by this person that have not been refunded yet. */
async function refundablePayments(participantId) {
  return db.rawAll(
    `SELECT pp.* FROM participant_payments pp
      WHERE pp.participant_id = ? AND pp.amount > 0
        AND NOT EXISTS (SELECT 1 FROM participant_payments r WHERE r.reference = '${REFUND_PREFIX}' || pp.reference)
      ORDER BY pp.created_at ASC`, [participantId]);
}

/**
 * Stop someone being charged or reminded again: their place is released and
 * any monthly auto-pay is switched off.
 */
async function releasePlace(participantId) {
  await db.raw(
    `UPDATE participants SET released_at = COALESCE(released_at, unixepoch()), autopay = 0, next_due_at = NULL
      WHERE id = ?`, [participantId]);
}

/**
 * Refund everything one person has paid. Admin only.
 * force: refund even though Karije has already paid the organiser more than
 * it still holds for this trip (Karije covers the gap).
 */
async function refundParticipant(participantId, { force = false, note = null } = {}) {
  const p = await db.raw('SELECT * FROM participants WHERE id = ?', [participantId]);
  if (!p) throw new RefundError('Person not found.', 'NOT_FOUND', 404);
  if (p.refunded_at) throw new RefundError('Already refunded.', 'ALREADY_REFUNDED', 409);

  const payments = await refundablePayments(p.id);
  const total = payments.reduce((t, x) => t + Number(x.amount), 0);
  if (!payments.length) throw new RefundError('Nothing to refund: they haven\'t paid anything.', 'NOTHING_PAID', 409);

  const position = await ledger.forTrip(p.trip_id);
  const holding = position ? position.collected - position.paidOut : total;
  if (!force && total > holding) {
    throw new RefundError(
      `Karije has already paid the organiser, and only holds ${fmtNGN(Math.max(0, holding))} for this trip. Refunding ${fmtNGN(total)} means Karije covers the difference.`,
      'HOLDING_SHORT', 409, { holding: Math.max(0, holding), amount: total });
  }

  // Claim it, so two clicks can't send the money back twice.
  const claimed = await db.exec(
    'UPDATE participants SET refunding_at = unixepoch() WHERE id = ? AND refunding_at IS NULL AND refunded_at IS NULL', [p.id]);
  if (!claimed) throw new RefundError('A refund for this person is already in progress.', 'IN_PROGRESS', 409);

  let refunded = 0;
  const failed = [];
  try {
    for (const pay of payments) {
      try {
        await paystack.refund({ reference: pay.reference });
        await db.raw(
          `INSERT OR IGNORE INTO participant_payments (id, participant_id, trip_id, amount, reference)
           VALUES (?, ?, ?, ?, ?)`,
          [`rf_${crypto.randomBytes(8).toString('hex')}`, p.id, p.trip_id, -Number(pay.amount), REFUND_PREFIX + pay.reference]);
        refunded += Number(pay.amount);
      } catch (err) {
        failed.push({ reference: pay.reference, amount: Number(pay.amount), error: err.response?.data?.message || err.message });
      }
    }
  } finally {
    if (!failed.length) {
      await db.raw(
        `UPDATE participants SET refunded_at = unixepoch(), refunding_at = NULL, refund_requested_at = NULL, paid = 0
          WHERE id = ?`, [p.id]);
      await releasePlace(p.id);
    } else {
      await db.raw('UPDATE participants SET refunding_at = NULL WHERE id = ?', [p.id]);
    }
  }

  if (refunded > 0 && p.email) {
    const trip = await db.trips.get(p.trip_id);
    sendNoticeEmail({
      to: p.email,
      subject: `Your ${fmtNGN(refunded)} refund for ${tripName(trip)}`,
      heading: `We've refunded you ${fmtNGN(refunded)}`,
      body: `<p style="margin:0 0 12px;">${p.name ? p.name + ', w' : 'W'}e've sent back <strong style="color:#22321f;">${fmtNGN(refunded)}</strong>
             you paid for <strong style="color:#22321f;">${tripName(trip)}</strong>${trip?.cancelled_at ? ', which has been cancelled' : ''}.</p>
             <p style="margin:0;">It goes back to the card or account you paid with. Banks usually take a few working days to show it.</p>`,
      footnote: note || undefined,
    });
  }

  if (failed.length) {
    throw new RefundError(
      `${fmtNGN(refunded)} refunded, but Paystack turned down ${failed.length} payment${failed.length > 1 ? 's' : ''}: ${failed[0].error}`,
      'PARTIAL', 502, { refunded, failed });
  }
  return { refunded };
}

/** An organiser asks Karije to refund one person on their trip. */
async function requestRefund(trip, participantId) {
  const p = await db.raw('SELECT * FROM participants WHERE id = ? AND trip_id = ?', [participantId, trip.id]);
  if (!p) throw new RefundError('Person not found on this trip.', 'NOT_FOUND', 404);
  if (p.refunded_at) throw new RefundError('They have already been refunded.', 'ALREADY_REFUNDED', 409);
  if (!(await refundablePayments(p.id)).length) throw new RefundError('They haven\'t paid anything, so there is nothing to refund.', 'NOTHING_PAID', 409);
  await db.raw('UPDATE participants SET refund_requested_at = COALESCE(refund_requested_at, unixepoch()) WHERE id = ?', [p.id]);
  await releasePlace(p.id);
  return { requested: true };
}

/**
 * Cancel a trip: nobody else can join or pay, everyone who hasn't paid is
 * released, and everyone who has paid is marked for a refund. Admin then
 * refunds them (refundAll), or the admin cancel does it straight away.
 */
async function cancelTrip(trip, { reason = null, by = 'organiser' } = {}) {
  if (trip.cancelled_at) throw new RefundError('This trip is already cancelled.', 'ALREADY_CANCELLED', 409);
  await db.raw('UPDATE trips SET cancelled_at = unixepoch(), cancel_reason = ? WHERE id = ? AND cancelled_at IS NULL',
    [reason ? String(reason).slice(0, 500) : null, trip.id]);

  const people = await db.rawAll('SELECT * FROM participants WHERE trip_id = ?', [trip.id]);
  let toRefund = 0;
  for (const p of people) {
    const paid = !p.refunded_at && (await refundablePayments(p.id)).length > 0;
    if (paid) {
      toRefund += 1;
      await db.raw('UPDATE participants SET refund_requested_at = COALESCE(refund_requested_at, unixepoch()) WHERE id = ?', [p.id]);
    }
    await releasePlace(p.id);
    if (p.email && !p.refunded_at && (paid || !p.released_at)) {
      sendNoticeEmail({
        to: p.email,
        subject: `${tripName(trip)} has been cancelled`,
        heading: `${tripName(trip)} is cancelled`,
        body: `<p style="margin:0 0 12px;">${p.name ? p.name + ', s' : 'S'}orry: <strong style="color:#22321f;">${tripName(trip)}</strong> won't go ahead.</p>
               ${reason ? `<p style="margin:0 0 12px;">"${String(reason).replace(/[<>&]/g, '')}"</p>` : ''}
               <p style="margin:0;">${paid ? 'Karije is refunding what you paid. You\'ll get another email when it\'s on its way.' : 'You haven\'t paid anything, so there is nothing more to do.'}</p>`,
      });
    }
  }
  return { cancelled: true, toRefund, by };
}

/** Refund everyone on a trip who has paid and not been refunded (or only those the organiser asked about). Admin only. */
async function refundAll(tripId, { force = false, onlyRequested = false } = {}) {
  const people = await db.rawAll(
    `SELECT p.id FROM participants p WHERE p.trip_id = ? AND p.refunded_at IS NULL
        ${onlyRequested ? 'AND p.refund_requested_at IS NOT NULL' : ''}
        AND EXISTS (SELECT 1 FROM participant_payments pp WHERE pp.participant_id = p.id AND pp.amount > 0)`, [tripId]);
  const position = await ledger.forTrip(tripId);
  let owed = 0;
  for (const x of people) owed += (await refundablePayments(x.id)).reduce((t, y) => t + Number(y.amount), 0);
  const holding = position ? position.collected - position.paidOut : owed;
  if (!force && owed > holding) {
    throw new RefundError(
      `Karije has already paid the organiser, and only holds ${fmtNGN(Math.max(0, holding))} for this trip. Refunding everyone (${fmtNGN(owed)}) means Karije covers the difference.`,
      'HOLDING_SHORT', 409, { holding: Math.max(0, holding), amount: owed });
  }
  let refunded = 0; let people_ = 0; const failed = [];
  for (const x of people) {
    try { const r = await refundParticipant(x.id, { force: true }); refunded += r.refunded; people_ += 1; } catch (err) {
      if (err.code === 'NOTHING_PAID' || err.code === 'ALREADY_REFUNDED') continue;
      failed.push({ participantId: x.id, error: err.message });
      if (err.refunded) refunded += err.refunded;
    }
  }
  return { refunded, people: people_, failed };
}

module.exports = { refundParticipant, requestRefund, cancelTrip, refundAll, RefundError, REFUND_PREFIX };
