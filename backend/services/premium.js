/**
 * Premium features — on.
 *
 * Paid features (AI drafting/suggestions, AI plan packs, pay-monthly
 * instalments, the Pro money/bookkeeping views, Pro subscription billing,
 * the friend-trip Reminders fee) are live. Setting PREMIUM_LOCKED=true
 * switches them all off again — here, so they can't be reached through the
 * API, and in the UI through the matching VITE_PREMIUM_LOCKED switch.
 */
const LOCKED = process.env.PREMIUM_LOCKED === 'true';

/** Express middleware: refuse the request while premium is locked. */
function premiumOnly(req, res, next) {
  if (!LOCKED) return next();
  return res.status(403).json({ code: 'PREMIUM', error: 'This is a Premium feature — coming soon.' });
}

module.exports = { LOCKED, premiumOnly };
