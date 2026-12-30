/**
 * Karije's fee on an organiser's trip: free to list, a percentage of what
 * the organiser's trips collect, kept when Karije pays them out, and capped
 * per organiser per calendar month (Lagos time). It applies only to trips
 * run by an agency or organiser on Karije; Karije's own trips and friend
 * trips Karije books carry their margin in the price instead.
 *
 * PLATFORM_FEE_PERCENT overrides the rate (default 2; 0 turns it off).
 * PLATFORM_FEE_CAP_MONTHLY overrides the monthly cap in naira (default
 * 30000; 0 means no cap).
 *
 * How the cap is shared out: for each organiser and month, the fee is the
 * rate times everything their trips collected that month, or the cap if
 * that is less. When the cap bites, each trip carries its share of the
 * capped fee in proportion to what it collected that month, so per-trip
 * figures always add up to the organiser's monthly fee.
 */
const db = require('../db/client');

const LAGOS_OFFSET = 3600;

function percent() {
  const v = Number(process.env.PLATFORM_FEE_PERCENT);
  return Number.isFinite(v) && v >= 0 && v <= 30 ? v : 2;
}

function monthlyCap() {
  const raw = process.env.PLATFORM_FEE_CAP_MONTHLY;
  if (raw === undefined || raw === '') return 30000;
  const v = Number(raw);
  return Number.isFinite(v) && v >= 0 ? v : 30000;
}

/** The fee on one month's takings for one organiser. */
function monthFee(collected) {
  const fee = (Number(collected) || 0) * percent() / 100;
  const cap = monthlyCap();
  return cap > 0 ? Math.min(fee, cap) : fee;
}

/**
 * Who a trip's fee is charged to: the agency running it, or the person who
 * planned it from a Karije listing (they run it themselves and Karije pays
 * them what's collected, less the fee). Other trips carry no fee.
 */
const OWNER_SQL = `CASE WHEN t.agent_id IS NOT NULL THEN t.agent_id
                        WHEN t.status = 'curated' AND t.user_id IS NOT NULL AND COALESCE(t.karije_runs, 0) = 0 THEN 'u:' || t.user_id END`;

function ownerKey(trip) {
  if (!trip) return null;
  if (trip.agent_id) return trip.agent_id;
  if (trip.status === 'curated' && trip.user_id && !trip.karije_runs) return `u:${trip.user_id}`;
  return null;
}

/**
 * Karije's fee per trip for the given owners (agency ids, or 'u:<userId>'
 * for people who planned a trip): Map<tripId, naira>. One query per call,
 * so a list of trips costs the same as one.
 */
async function feesForOwners(keys) {
  const ids = [...new Set((keys || []).filter(Boolean))];
  const out = new Map();
  if (!ids.length || percent() === 0) return out;
  const rows = await db.rawAll(
    `SELECT ${OWNER_SQL} AS owner, pp.trip_id,
            strftime('%Y-%m', pp.created_at + ${LAGOS_OFFSET}, 'unixepoch') AS m,
            SUM(pp.amount) AS v
       FROM participant_payments pp JOIN trips t ON t.id = pp.trip_id
      WHERE (${OWNER_SQL}) IN (${ids.map(() => '?').join(',')})
      GROUP BY owner, pp.trip_id, m`, ids);
  // Each owner's total per month, then each trip's share of that month's fee.
  const totals = new Map();
  for (const r of rows) {
    const k = `${r.owner}|${r.m}`;
    totals.set(k, (totals.get(k) || 0) + Number(r.v || 0));
  }
  const raw = new Map();
  for (const r of rows) {
    const total = totals.get(`${r.owner}|${r.m}`) || 0;
    if (total <= 0) continue;
    const share = monthFee(total) * (Number(r.v || 0) / total);
    raw.set(r.trip_id, (raw.get(r.trip_id) || 0) + share);
  }
  for (const [tripId, v] of raw) out.set(tripId, Math.max(0, Math.round(v)));
  return out;
}

const feesForAgents = feesForOwners;

/** Karije's fee on one trip so far, in whole naira. */
async function feeForTrip(trip) {
  const key = ownerKey(trip);
  if (!key) return 0;
  return (await feesForOwners([key])).get(trip.id) || 0;
}

/** Karije's fee income per month across all organisers: Map<'YYYY-MM', naira>. */
async function feesByMonth() {
  const rows = await db.rawAll(
    `SELECT ${OWNER_SQL} AS owner, strftime('%Y-%m', pp.created_at + ${LAGOS_OFFSET}, 'unixepoch') AS m, SUM(pp.amount) AS v
       FROM participant_payments pp JOIN trips t ON t.id = pp.trip_id
      WHERE (${OWNER_SQL}) IS NOT NULL
      GROUP BY owner, m`);
  const out = new Map();
  for (const r of rows) if (Number(r.v) > 0) out.set(r.m, (out.get(r.m) || 0) + monthFee(r.v));
  for (const [m, v] of out) out.set(m, Math.round(v));
  return out;
}

module.exports = { percent, monthlyCap, monthFee, ownerKey, feesForOwners, feesForAgents, feeForTrip, feesByMonth };
