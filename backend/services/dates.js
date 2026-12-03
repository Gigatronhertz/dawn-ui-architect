/**
 * Trip and event dates are calendar days ("2026-12-15"), always in Lagos
 * time. A date has passed once that whole day is over in Lagos.
 */

/** Today in Lagos, as YYYY-MM-DD. */
function todayLagos(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Lagos', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

/** True when `date` (YYYY-MM-DD, or anything starting with it) is before today in Lagos. */
function isPast(date, now = new Date()) {
  const d = typeof date === 'string' ? date.slice(0, 10) : '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return false; // no date, or not one we can read: never "past"
  return d < todayLagos(now);
}

module.exports = { todayLagos, isPast };
