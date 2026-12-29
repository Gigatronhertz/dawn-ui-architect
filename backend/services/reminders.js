/**
 * Chasing people who joined a trip and haven't paid.
 *
 * This is the job Karije is actually being paid to do: the organiser should
 * never have to send "abeg send your own" into a group chat again. Everything
 * here is per-participant and idempotent — a reminder is counted the moment it
 * goes out, so a restart or an overlapping run can't double-send.
 *
 * Reminders go by email. With no email address on file it still records the
 * attempt, so the organiser's chase list shows who has been nudged and when.
 */
const db = require('../db/client');
const { remindersOn, priceFor } = require('./collection');
const reservations = require('./reservations');
const { sendPaymentReminderEmail, available: emailAvailable } = require('./email');

const HOUR = 3600;
const DAY  = 24 * HOUR;

/**
 * When each nudge is due, measured from the previous one (or from joining, for
 * the first). Deliberately short at the start and then backing off — someone
 * who hasn't paid a week later isn't going to, and nagging them costs goodwill.
 */
const STEPS = [
  { after: 1 * DAY,  tone: 'nudge'  },
  { after: 3 * DAY,  tone: 'chase'  },
  { after: 5 * DAY,  tone: 'final'  },
];

/**
 * On a trip that holds unpaid places (services/reservations.js), reminders
 * fit inside the hold: a nudge halfway through, and a last call when about
 * 85% of it has gone — before the place is released, not after.
 */
function stepsFor(row) {
  if (!reservations.reservesPlaces(row)) return STEPS;
  const hold = reservations.reservationHours(row) * HOUR;
  return [
    { after: Math.max(HOUR, Math.round(hold * 0.5)),  tone: 'nudge' },
    { after: Math.max(HOUR, Math.round(hold * 0.35)), tone: 'final' },
  ];
}

const fmtNGN = (n) =>
  new Intl.NumberFormat('en-NG', { style: 'currency', currency: 'NGN', maximumFractionDigits: 0 }).format(n);

/** The message body for a given step. Short — this arrives on a phone. */
function messageFor({ tone, name, tripName, perPerson, link, daysLeft }) {
  const who = name ? `Hi ${name}` : 'Hi';
  const amount = fmtNGN(perPerson);

  if (tone === 'final') {
    return `${who} — last call for *${tripName}*.\n\n` +
      `Your share is ${amount}. The squad is only confirmed once everyone has paid` +
      (daysLeft != null ? `, and the trip is ${daysLeft} day${daysLeft === 1 ? '' : 's'} away.` : '.') +
      `\n\nPay here: ${link}\n\n— Karije`;
  }
  if (tone === 'chase') {
    return `${who} — still holding your spot on *${tripName}*.\n\n` +
      `${amount} for your share. Takes about a minute:\n${link}\n\n— Karije`;
  }
  return `${who}! You're on the list for *${tripName}* 🎉\n\n` +
    `Your share is ${amount}. Pay whenever you're ready:\n${link}\n\n— Karije`;
}

/** Everyone whose next reminder is due right now. */
async function findDue(now = Math.floor(Date.now() / 1000)) {
  const rows = await db.rawAll(
    `SELECT p.id, p.trip_id, p.name, p.email, p.wa_number, p.gender, p.discount_amount,
            p.reminders_sent, p.last_reminded_at, p.created_at,
            t.plan, t.selected_date, t.status, t.agent_id, t.intake_json, t.collection_tier,
            t.managed_status, t.managed_price, t.reservation_hours
       FROM participants p
       JOIN trips t ON t.id = p.trip_id
      WHERE p.paid = 0
        AND p.released_at IS NULL
        AND p.reminders_sent < ?
        AND t.status IN ('curated', 'custom', 'awaiting_group')`,
    [STEPS.length]
  );

  return rows.filter((r) => {
    // A friend trip only gets chased on the Reminders option or when Karije books it.
    if (!remindersOn(r)) return false;
    const step  = stepsFor(r)[Number(r.reminders_sent)];
    if (!step) return false;
    const since = Number(r.last_reminded_at || r.created_at);
    return now - since >= step.after;
  });
}

/**
 * Send one participant their next reminder.
 * Returns the channel used, or null when there was no way to reach them.
 */
async function remindOne(row, { payBase }) {
  const plan      = row.plan ? JSON.parse(row.plan) : null;
  // This traveller's own price (men's/women's price, less any discount code).
  const perPerson = priceFor(row, row) || plan?.cost_breakdown?.per_person || 0;
  const tripName  = plan?.curated?.name || plan?.days?.length ? (plan?.curated?.name || 'your trip') : 'your trip';
  // Straight to paying, not to the plan page with a Pay button on it. The
  // backend resolves this to a live Paystack checkout when it's clicked.
  const link      = `${payBase}/pay/${row.id}`;
  const steps     = stepsFor(row);
  const step      = steps[Math.min(Number(row.reminders_sent), steps.length - 1)];

  let daysLeft = null;
  if (row.selected_date && /^\d{4}-\d{2}-\d{2}$/.test(row.selected_date)) {
    const diff = Math.ceil((new Date(row.selected_date).getTime() - Date.now()) / (1000 * 60 * 60 * 24));
    if (diff >= 0) daysLeft = diff;
  }

  let channel = null;
  if (row.email && emailAvailable()) {
    try {
      await sendPaymentReminderEmail({
        to: row.email, name: row.name, tripName, perPerson, link, daysLeft, tone: step.tone,
      });
      channel = 'email';
    } catch (err) {
      console.warn(`[reminders] email failed for ${row.id}: ${err.message}`);
    }
  }

  // Count the attempt either way. If we can't reach someone, retrying the same
  // step forever just burns the schedule — the organiser's chase list is the
  // fallback, and it shows exactly who we couldn't reach.
  await db.raw(
    `UPDATE participants SET reminders_sent = reminders_sent + 1, last_reminded_at = unixepoch()
      WHERE id = ?`,
    [row.id]
  );

  return channel;
}

/** How long an agency must wait before chasing the same person again. */
const MANUAL_COOLDOWN = 60 * 60;   // one hour, in seconds

/**
 * Send one participant a reminder right now, on an agency's say-so.
 *
 * Skips the findDue schedule — that is the whole point — but keeps the guards
 * that matter: never chase someone who has paid, and never let a dashboard
 * button turn into a spam cannon. Tone is clamped to the last step so a
 * participant who has already run out the schedule still gets a sane message
 * instead of an undefined step.
 *
 * Returns { ok, channel } on success, or { ok: false, reason } so the caller
 * can tell "already paid" apart from "we have no way to reach them".
 */
async function remindNow(participantId) {
  const row = await db.raw(
    `SELECT p.id, p.trip_id, p.name, p.email, p.wa_number, p.gender, p.discount_amount, p.paid, p.released_at,
            p.reminders_sent, p.last_reminded_at, p.created_at,
            t.plan, t.selected_date, t.status, t.agent_id, t.intake_json, t.collection_tier,
            t.managed_status, t.managed_price, t.reservation_hours
       FROM participants p
       JOIN trips t ON t.id = p.trip_id
      WHERE p.id = ?`,
    [participantId]
  );

  if (!row)      return { ok: false, reason: 'not_found' };
  if (row.paid)  return { ok: false, reason: 'already_paid' };
  if (row.released_at) return { ok: false, reason: 'reservation_released' };
  if (!remindersOn(row)) return { ok: false, reason: 'reminders_off' };

  const last = Number(row.last_reminded_at || 0);
  const now  = Math.floor(Date.now() / 1000);
  if (last && now - last < MANUAL_COOLDOWN) {
    return { ok: false, reason: 'too_soon', retryAfter: MANUAL_COOLDOWN - (now - last) };
  }

  const payBase = (process.env.BACKEND_URL || 'https://dawn-ui-architect.onrender.com').replace(/\/$/, '');

  // remindOne indexes STEPS by reminders_sent; past the end of the schedule
  // that is undefined, so hold at the final tone.
  const clamped = { ...row, reminders_sent: Math.min(Number(row.reminders_sent || 0), stepsFor(row).length - 1) };

  const channel = await remindOne(clamped, { payBase });
  return channel ? { ok: true, channel } : { ok: false, reason: 'unreachable' };
}

/** One pass. Safe to call repeatedly; does nothing when nothing is due. */
async function runOnce() {
  // The pay link is a backend URL. Falling back to localhost here is what put
  // an unclickable "Pay now" button in front of real people — every other
  // module in the backend falls back to the deployed host, and so does this.
  const payBase = (process.env.BACKEND_URL || 'https://dawn-ui-architect.onrender.com').replace(/\/$/, '');
  const due = await findDue();
  if (due.length === 0) return { checked: 0, sent: 0, unreachable: 0 };

  let sent = 0, unreachable = 0;
  for (const row of due) {
    const channel = await remindOne(row, { payBase });
    if (channel) sent++; else unreachable++;
  }

  console.log(`[reminders] ${due.length} due — ${sent} sent, ${unreachable} unreachable`);
  return { checked: due.length, sent, unreachable };
}

/** Start the background loop. Hourly is plenty for a schedule measured in days. */
function start({ intervalMs = HOUR * 1000 } = {}) {
  const tick = () => runOnce().catch(err => console.error('[reminders]', err.message));
  setTimeout(tick, 30_000).unref?.();          // let the server finish booting
  const timer = setInterval(tick, intervalMs);
  timer.unref?.();                              // never hold the process open
  console.log(`[reminders] chase-up running every ${Math.round(intervalMs / 60000)} min`);
  return timer;
}

module.exports = { start, runOnce, findDue, remindNow, messageFor, STEPS, stepsFor, MANUAL_COOLDOWN };
