/**
 * Karije's fee on an organiser's trip: free to list, a percentage kept when
 * Karije pays the organiser out. It applies only to trips run by an agency
 * or organiser on Karije; Karije's own trips and friend trips Karije books
 * carry their margin in the price instead.
 *
 * PLATFORM_FEE_PERCENT overrides the default (2). 0 turns the fee off.
 */
function percent() {
  const v = Number(process.env.PLATFORM_FEE_PERCENT);
  return Number.isFinite(v) && v >= 0 && v <= 30 ? v : 2;
}

/** Karije's fee on what a trip has collected so far, in whole naira. */
function feeFor(trip, collected) {
  if (!trip?.agent_id) return 0;
  return Math.round((Number(collected) || 0) * percent() / 100);
}

module.exports = { percent, feeFor };
