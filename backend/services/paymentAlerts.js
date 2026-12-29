/**
 * Tell the right people the moment a traveller's payment lands.
 *
 * - The agency running the trip, at its account email (agency trips).
 * - The person who planned a trip from a Karije listing (its organiser).
 * - Karije, at ADMIN_NOTIFY_EMAIL, for every trip — Karije is the seller and
 *   the money is in Karije's account.
 *
 * Called by processPayment after a payment is recorded, once per payment
 * (recording is idempotent on the Paystack reference, so a retried webhook
 * never alerts twice). Never throws: an alert failing must not affect the
 * payment.
 */
const db = require('../db/client');
const { sendPaymentAlertEmail } = require('./email');

const fe = () => (process.env.FRONTEND_URL || 'https://karije.com').replace(/\/$/, '');

/** What this payment was, in words: "Paid in full — place confirmed." etc. */
async function describe(participant, { amount, paid, paidTotal }) {
  if (participant.payment_plan === 'installment') {
    const n = Number(participant.installment_months) || null;
    const row = await db.raw('SELECT COUNT(*) AS k FROM participant_payments WHERE participant_id = ?', [participant.id]);
    const k = Number(row?.k || 1);
    const of = n ? ` of ${n}` : '';
    if (paid) return `Final instalment${of ? ` (${k}${of})` : ''} — fully paid.`;
    if (k === 1) return `Instalment 1${of} — their place is now confirmed. ${fmt(paidTotal)} paid so far.`;
    return `Instalment ${k}${of}. ${fmt(paidTotal)} paid so far.`;
  }
  if (paid) return 'Paid in full — place confirmed.';
  return `Part payment: ${fmt(paidTotal)} paid so far of ${fmt(participant.amount)}. Not yet fully paid.`;
}
const fmt = (n) => `₦${Math.round(Number(n) || 0).toLocaleString('en-NG')}`;

async function paymentReceived({ participant, amount, paid, paidTotal }) {
  try {
    const trip = await db.trips.get(participant.trip_id);
    if (!trip) return;
    let plan = null; try { plan = trip.plan ? JSON.parse(trip.plan) : null; } catch (_) { /* bad JSON */ }
    const tripName = trip.title || plan?.curated?.name || trip.destination || 'a trip';
    const collectedRow = await db.raw('SELECT COALESCE(SUM(amount), 0) AS total FROM participant_payments WHERE trip_id = ?', [trip.id]);
    const detail = await describe(participant, { amount, paid, paidTotal });
    const base = { name: participant.name || null, tripName, amount, detail, collected: Number(collectedRow?.total || 0) };

    const recipients = [];
    if (trip.agent_id) {
      const agent = await db.agents.getById(trip.agent_id);
      if (agent?.email) recipients.push({ to: agent.email, link: `${fe()}/pro/trips/${trip.id}` });
    }
    // Someone running a trip they planned from a Karije listing: they're its organiser.
    if (!trip.agent_id && trip.user_id) {
      const owner = await db.users.get(trip.user_id);
      if (owner?.email && !recipients.some((r) => r.to.toLowerCase() === owner.email.toLowerCase())) {
        recipients.push({ to: owner.email, link: `${fe()}/my-plans/${trip.id}/payments` });
      }
    }
    const admin = (process.env.ADMIN_NOTIFY_EMAIL || '').trim();
    if (admin && !recipients.some((r) => r.to.toLowerCase() === admin.toLowerCase())) {
      recipients.push({ to: admin, link: `${fe()}/admin` });
    }
    for (const r of recipients) {
      try {
        await sendPaymentAlertEmail({ ...base, to: r.to, link: r.link });
      } catch (err) {
        console.warn(`[paymentAlerts] email to ${r.to} failed: ${err.message}`);
      }
    }
  } catch (err) {
    console.warn('[paymentAlerts]', err.message);
  }
}

/** Karije sent money to the person running a trip they planned. */
async function payoutSent({ trip, amount, position, reference }) {
  if (!trip || trip.agent_id || !trip.user_id) return;
  const owner = await db.users.get(trip.user_id);
  if (!owner?.email) return;
  let plan = null; try { plan = trip.plan ? JSON.parse(trip.plan) : null; } catch (_) { /* bad JSON */ }
  const name = trip.title || plan?.curated?.name || trip.destination || 'your trip';
  const ng = (n) => `₦${Math.round(Number(n) || 0).toLocaleString('en-NG')}`;
  const left = Number(position?.outstanding || 0);
  await require('./email').sendNoticeEmail({
    to: owner.email,
    subject: `Karije sent you ${ng(amount)} for ${name}`,
    heading: `${ng(amount)} is on its way`,
    body: `<p style="margin:0 0 12px;">We've sent <strong style="color:#22321f;">${ng(amount)}</strong> for <strong style="color:#22321f;">${name}</strong>
           to ${owner.payout_account_name || 'your account'}${owner.payout_account_no ? ` (····${String(owner.payout_account_no).slice(-4)})` : ''}.</p>
           <p style="margin:0;">${left > 0 ? `Still to come: <strong style="color:#22321f;">${ng(left)}</strong>.` : 'That\'s everything collected so far, less Karije\'s fee.'}</p>`,
    footnote: reference ? `Transfer reference: ${String(reference).slice(0, 80)}` : undefined,
    ctaLabel: 'See your payments', ctaUrl: `${fe()}/my-plans/${trip.id}/payments`,
  });
}

module.exports = {
  payoutSent, paymentReceived, describe };
