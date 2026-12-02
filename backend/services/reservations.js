/**
 * Reserved places on trips that take payment through Karije.
 *
 * Joining a trip that collects payment reserves a place; the traveller's
 * first payment (in full, or a first instalment) confirms it. A reservation
 * nobody pays for is released after the trip's reservation time — set by its
 * owner, a day by default — once the payment reminders sent inside that
 * window (services/reminders.js) have had their chance. A released
 * traveller drops out of the trip's counts and reminders; paying from an old
 * link brings them straight back (db.participants.recordPayment).
 *
 * Trips that don't take payment through Karije (most friend trips) have no
 * reservations: joining is just saying you're in.
 */
const db = require('../db/client');
const { collects } = require('./collection');
const paystack = require('./paystack');

const HOUR = 3600;
const DEFAULT_HOURS = 24;
const ALLOWED_HOURS = [6, 12, 24, 48, 72, 168];

/** How long an unpaid place is held on this trip: its owner's choice, else a day. */
function reservationHours(trip) {
  const h = Number(trip?.reservation_hours);
  return Number.isFinite(h) && h > 0 ? Math.min(Math.round(h), 24 * 30) : DEFAULT_HOURS;
}

/** Whether places on this trip are reserved until paid. */
function reservesPlaces(trip) {
  return !!trip && collects(trip) && paystack.available();
}

/** When an unpaid reservation made at `createdAt` (unix seconds) on `trip` is released. */
function reservedUntil(createdAt, trip) {
  return Number(createdAt) + reservationHours(trip) * HOUR;
}

/** Release every unpaid reservation past its time. Safe to run repeatedly. */
async function releaseExpired(now = Math.floor(Date.now() / 1000)) {
  const rows = await db.rawAll(
    `SELECT p.id, p.trip_id, p.created_at,
            t.agent_id, t.status, t.plan, t.intake_json, t.collection_tier, t.managed_status, t.managed_price, t.reservation_hours
       FROM participants p JOIN trips t ON t.id = p.trip_id
      WHERE p.released_at IS NULL AND p.paid = 0
        AND p.created_at <= ?
        AND NOT EXISTS (SELECT 1 FROM participant_payments pp WHERE pp.participant_id = p.id)`,
    [now - HOUR]
  );
  let released = 0;
  for (const r of rows) {
    const trip = { ...r, id: r.trip_id };
    if (!reservesPlaces(trip) || reservedUntil(r.created_at, trip) > now) continue;
    await db.raw('UPDATE participants SET released_at = ? WHERE id = ? AND released_at IS NULL', [now, r.id]);
    released++;
  }
  if (released) console.log(`[reservations] released ${released} unpaid reservation${released === 1 ? '' : 's'}`);
  return released;
}

module.exports = { reservationHours, reservesPlaces, reservedUntil, releaseExpired, ALLOWED_HOURS, DEFAULT_HOURS };
