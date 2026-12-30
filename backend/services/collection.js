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

/**
 * A Karije trip priced differently for men and women: { male, female } per
 * person, snapshotted onto the trip when it was created. Null otherwise.
 */
function genderPrices(trip, plan) {
  const p = plan || parseJson(trip.plan);
  // A Karije listing keeps it under curated; an organiser's own trip at the top of the plan.
  const g = p?.curated?.genderPrices || p?.genderPrices;
  return g && Number(g.male) > 0 && Number(g.female) > 0 ? { male: Number(g.male), female: Number(g.female) } : null;
}
const GENDERS = ['male', 'female'];

/**
 * What one traveller pays: Karije's quoted price on a trip it books, else the
 * plan's. On a trip with men's and women's prices, the price for the
 * traveller's choice; with no choice made yet there is no price (0), so
 * nobody is charged until they say which.
 */
function perPersonPrice(trip, plan, participant) {
  if (managedAccepted(trip)) return Number(trip.managed_price);
  const p = plan || parseJson(trip.plan);
  const g = genderPrices(trip, p);
  if (g) return GENDERS.includes(participant?.gender) ? g[participant.gender] : 0;
  return Number(p?.cost_breakdown?.per_person) || 0;
}

/** What this traveller pays: the trip's price less any discount code they used. */
function priceFor(trip, participant) {
  const base = perPersonPrice(trip, null, participant);
  const off = Number(participant?.discount_amount) || 0;
  return off > 0 ? Math.max(0, base - off) : base;
}

/**
 * Does Karije chase this trip's travellers? For now, every trip: reminders are
 * free and Karije emails them to everyone who hasn't paid. (Before, a friend
 * trip needed the paid "Reminders" option, chosen on the "How should this trip
 * work?" card, which is hidden while everything is free.)
 */
function remindersOn(_trip) {
  return true;
}

const MONTH = 30 * 24 * 60 * 60 * 1000;

/**
 * Monthly payments on this trip. Every trip Karije takes payment for offers
 * them: agency trips on the agency's own settings, Karije's own and
 * Karije-booked trips over 2–6 months. A plan always finishes by the pay-by
 * date (or, failing that, the trip date), so `maxMonths` is already capped.
 */
function installmentSettings(trip, now = Date.now()) {
  const off = { enabled: false, minMonths: 2, maxMonths: 2, minAmount: null };
  if (!trip || !collects(trip)) return off;
  // Turned off by admin for this trip (or the Karije listing it came from).
  if (Number(trip.monthly_off)) return off;
  const agency = tripKind(trip) === 'agency';
  if (agency && !trip.installments_enabled) return off;
  const minMonths = agency ? Math.max(2, Number(trip.installment_min_months) || 2) : 2;
  let maxMonths   = agency ? Math.max(minMonths, Number(trip.installment_max_months) || 12) : 6;
  const due = managedAccepted(trip) ? trip.managed_pay_by : (trip.pay_by || trip.selected_date);
  const dueAt = due ? new Date(due).getTime() : NaN;
  if (Number.isFinite(dueAt)) maxMonths = Math.min(maxMonths, Math.max(1, Math.ceil((dueAt - now) / MONTH)));
  return {
    enabled: true,
    minMonths,
    maxMonths,
    minAmount: agency && Number(trip.installment_min_amount) > 0 ? Number(trip.installment_min_amount) : null,
  };
}

module.exports = { TIERS, GENDERS, genderPrices, tripKind, collects, managedAccepted, perPersonPrice, priceFor, remindersOn, installmentSettings, parseJson };
