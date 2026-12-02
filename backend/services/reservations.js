/**
 * Reserved places on trips that take payment through Karije.
 *
 * Joining a trip that collects payment reserves a place; the traveller's
 * first payment (in full, or a first instalment) confirms it. A reservation
 * nobody pays for is released after RESERVATION_DAYS (default 7) — after the
 * day-1, day-3 and day-5 payment reminders have had their chance. A released
 * traveller drops out of the trip's counts and reminders; paying from an old
 * link brings them straight back (db.participants.recordPayment).
 *
 * Trips that don't take payment through Karije (most friend trips) have no
 * reservations: joining is just saying you're in.
 */
const db = require('../db/client');
const { collects } = require('./collection');
const paystack = require('./paystack');
const pandascrow = require('./pandascrow');

const DAY = 24 * 3600;

function reservationDays() {
  const n = Number(process.env.RESERVATION_DAYS);
  return Number.isFinite(n) && n > 0 ? n : 7;
}

/** Whether places on this trip are reserved until paid. */
function reservesPlaces(trip) {
  return !!trip && collects(trip) && (paystack.available() || pandascrow.available());
}

/** When an unpaid reservation made at `createdAt` (unix seconds) is released. */
function reservedUntil(createdAt) {
  return Number(createdAt) + reservationDays() * DAY;
}

/** Release every unpaid reservation past its date. Safe to run repeatedly. */
async function releaseExpired(now = Math.floor(Date.now() / 1000)) {
  const rows = await db.rawAll(
    `SELECT p.id, p.trip_id,
            t.agent_id, t.status, t.plan, t.intake_json, t.collection_tier, t.managed_status, t.managed_price
       FROM participants p JOIN trips t ON t.id = p.trip_id
      WHERE p.released_at IS NULL AND p.paid = 0
        AND p.created_at <= ?
        AND NOT EXISTS (SELECT 1 FROM participant_payments pp WHERE pp.participant_id = p.id)`,
    [now - reservationDays() * DAY]
  );
  let released = 0;
  for (const r of rows) {
    if (!reservesPlaces({ ...r, id: r.trip_id })) continue;
    await db.raw('UPDATE participants SET released_at = ? WHERE id = ? AND released_at IS NULL', [now, r.id]);
    released++;
  }
  if (released) console.log(`[reservations] released ${released} unpaid reservation${released === 1 ? '' : 's'}`);
  return released;
}

module.exports = { reservationDays, reservesPlaces, reservedUntil, releaseExpired };
