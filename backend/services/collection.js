/**
 * What a trip is, and what Karije does for it.
 *
 *   agency  — an agency's own trip; Karije sells it, the agency is the supplier
 *   curated — Karije's own trip
 *   friend  — a squad's trip; the organiser picks an option (TIERS)
 *
 * Karije takes payment only for trips it sells: agency and curated trips, and
 * friend trips Karije books ("Karije books it"). It never collects friends'
 * shares to pass on to an organiser (Terms, section 8).
 */
const TIERS = {
  none:    { amount: 0,    label: 'Free' },
  notify:  { amount: 1000, label: 'Reminders' },
  // Karije books the trip and sells it to the friends at a quoted price; its
  // margin is in that price, so there's no organiser fee.
  managed: { amount: 0,    label: 'Karije books it' },
};

function parseJson(s) { try { return s ? JSON.parse(s) : null; } catch { return null; } }

function tripKind(trip) {
  if (trip.agent_id) return 'agency';
  const intake = parseJson(trip.intake_json);
  if (trip.status === 'curated' || intake?.curatedId) return 'curated';
  return 'friend';
}

/** A friend trip Karije has priced and the organiser has accepted: Karije sells it. */
function managedAccepted(trip) {
  return trip.collection_tier === 'managed' && trip.managed_status === 'accepted' && Number(trip.managed_price) > 0;
}

/** Does this trip take payments through Karije at all? */
function collects(trip) {
  return tripKind(trip) !== 'friend' || managedAccepted(trip);
}

/** What one traveller pays: Karije's quoted price on a trip it books, else the plan's. */
function perPersonPrice(trip, plan) {
  if (managedAccepted(trip)) return Number(trip.managed_price);
  const p = plan || parseJson(trip.plan);
  return Number(p?.cost_breakdown?.per_person) || 0;
}

/** Does Karije chase this trip's travellers? */
function remindersOn(trip) {
  if (tripKind(trip) !== 'friend') return true;
  return trip.collection_tier === 'notify' || managedAccepted(trip);
}

module.exports = { TIERS, tripKind, collects, managedAccepted, perPersonPrice, remindersOn, parseJson };
