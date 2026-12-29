/**
 * Everyone on one trip and where their payment stands. Used by the organiser's
 * Payments page (My Plans) and by admin.
 */
const db = require('../db/client');
const collection = require('./collection');

async function forTrip(trip) {
  const rows = await db.rawAll(
    `SELECT p.*, (SELECT COALESCE(SUM(pp.amount),0) FROM participant_payments pp WHERE pp.participant_id = p.id) AS paid_amount
       FROM participants p WHERE p.trip_id = ? ORDER BY p.created_at ASC`, [trip.id]);
  const people = rows.map((p) => {
    const price = collection.priceFor(trip, p) || Number(p.amount) || 0;
    const paidAmount = Number(p.paid_amount || 0);
    return {
      id: p.id,
      name: p.name || null, email: p.email || null, phone: p.wa_number || null,
      gender: p.gender || null,
      status: p.refunded_at ? 'refunded' : p.refund_requested_at ? 'refund_requested' : p.paid ? 'paid' : p.released_at ? 'released' : paidAmount > 0 ? (p.payment_plan === 'installment' ? 'paying_monthly' : 'part_paid') : 'not_paid',
      price, paidAmount,
      ticketCode: p.refunded_at ? null : p.ticket_code || null,
      refundRequestedAt: p.refund_requested_at ? Number(p.refund_requested_at) : null,
      refundedAt: p.refunded_at ? Number(p.refunded_at) : null,
      joinedAt: Number(p.created_at), paidAt: p.paid_at ? Number(p.paid_at) : null,
    };
  });
  const live = people.filter((x) => !['released', 'refunded', 'refund_requested'].includes(x.status));
  return {
    people,
    totals: {
      joined: live.length,
      paidInFull: live.filter((x) => x.status === 'paid').length,
      collected: people.reduce((t, x) => t + x.paidAmount, 0),
      expected: live.reduce((t, x) => t + x.price, 0),
      men: live.filter((x) => x.gender === 'male').length,
      women: live.filter((x) => x.gender === 'female').length,
      refundRequests: people.filter((x) => x.status === 'refund_requested').length,
      refunded: people.filter((x) => x.status === 'refunded').length,
    },
  };
}

module.exports = { forTrip };
