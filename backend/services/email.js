/**
 * Email notifications via Resend.
 * Lazy-init — a missing RESEND_API_KEY disables sending without crashing startup.
 */
const { Resend } = require('resend');

let _resend = null;

function getResend() {
  if (_resend) return _resend;
  if (!process.env.RESEND_API_KEY) {
    console.warn('[email] RESEND_API_KEY not set — email notifications disabled');
    return null;
  }
  const client = new Resend(process.env.RESEND_API_KEY);
  // Values arrive HTML-escaped (see safe() below). A subject line is plain
  // text, so turn the entities back into characters there.
  _resend = { emails: { send: (msg) => client.emails.send({ ...msg, subject: unescapeHtml(msg.subject) }) } };
  return _resend;
}

// ── Escaping ─────────────────────────────────────────────────────────────
// Names, trip titles and notes are typed by travellers, organisers and
// agencies. They go into email HTML, so they are escaped once, as each send
// function is called, rather than at every place a template uses them: a
// traveller called "<a href=…>" must not put a link in Karije's email.
const esc = (v) => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
function unescapeHtml(v) {
  return typeof v === 'string'
    ? v.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
    : v;
}
const TEXT_FIELDS = ['name', 'tripName', 'destination', 'origin', 'agencyName', 'card', 'note', 'dueDate', 'payBy', 'detail', 'item'];
function escapeArgs(opts) {
  if (!opts || typeof opts !== 'object') return opts;
  const out = { ...opts };
  for (const k of TEXT_FIELDS) if (typeof out[k] === 'string') out[k] = esc(out[k]);
  if (Array.isArray(out.trips)) {
    out.trips = out.trips.map((t) => ({
      ...t,
      name: typeof t.name === 'string' ? esc(t.name) : t.name,
      subscribers: Array.isArray(t.subscribers)
        ? t.subscribers.map((x) => ({ ...x, name: typeof x.name === 'string' ? esc(x.name) : x.name }))
        : t.subscribers,
    }));
  }
  return out;
}
const safe = (fn) => (opts, ...rest) => fn(escapeArgs(opts), ...rest);

const FRONTEND = process.env.FRONTEND_URL || 'https://karije.com';
const FROM     = process.env.EMAIL_FROM    || 'Karije <hello@karije.com>';

/**
 * Sends a "plan is ready" email.
 * @param {{ to: string, destination: string, origin: string, days: number, squadSize: number, perPerson: number, tripId: string }} opts
 */
async function sendPlanReadyEmail({ to, destination, origin, days, squadSize, perPerson, tripId }) {
  const resend = getResend();
  if (!resend || !to) return;

  const planUrl = `${FRONTEND}/start/trip?job=${tripId}`;
  // Signing up while on the plan's page ties the plan to the new account.
  const signupUrl = `${FRONTEND}/login?mode=signup&next=${encodeURIComponent(`/start/trip?job=${tripId}`)}`;
  const fmtNGN  = (n) => new Intl.NumberFormat('en-NG', { style: 'currency', currency: 'NGN', maximumFractionDigits: 0 }).format(n);

  const html = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Your squad plan is ready</title></head>
<body style="margin:0;padding:0;background:#f9fafb;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;color:#111827">
  <table width="100%" cellpadding="0" cellspacing="0" style="padding:32px 16px">
    <tr><td align="center">
      <table width="100%" style="max-width:520px;background:#fff;border-radius:16px;overflow:hidden;box-shadow:0 1px 4px rgba(0,0,0,.08)">
        <!-- Header -->
        <tr><td style="background:linear-gradient(135deg,#6366f1,#8b5cf6);padding:32px 32px 24px;text-align:center">
          <div style="font-size:28px;margin-bottom:8px">🎉</div>
          <h1 style="margin:0;color:#fff;font-size:22px;font-weight:700;letter-spacing:-0.3px">Your squad plan is ready!</h1>
          <p style="margin:8px 0 0;color:rgba(255,255,255,0.8);font-size:14px">${origin} → ${destination}</p>
        </td></tr>

        <!-- Trip summary -->
        <tr><td style="padding:28px 32px 20px">
          <table width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #e5e7eb;border-radius:12px;overflow:hidden">
            <tr style="background:#f9fafb">
              <td style="padding:14px 20px;border-right:1px solid #e5e7eb">
                <div style="font-size:10px;font-weight:600;text-transform:uppercase;letter-spacing:0.1em;color:#6b7280;margin-bottom:4px">Duration</div>
                <div style="font-size:18px;font-weight:700;color:#111827">${days} day${days === 1 ? '' : 's'}</div>
              </td>
              <td style="padding:14px 20px;border-right:1px solid #e5e7eb">
                <div style="font-size:10px;font-weight:600;text-transform:uppercase;letter-spacing:0.1em;color:#6b7280;margin-bottom:4px">Squad</div>
                <div style="font-size:18px;font-weight:700;color:#111827">${squadSize} people</div>
              </td>
              <td style="padding:14px 20px">
                <div style="font-size:10px;font-weight:600;text-transform:uppercase;letter-spacing:0.1em;color:#6366f1;margin-bottom:4px">Per person</div>
                <div style="font-size:18px;font-weight:700;color:#6366f1">${fmtNGN(perPerson)}</div>
              </td>
            </tr>
          </table>
        </td></tr>

        <!-- CTA -->
        <tr><td style="padding:0 32px 32px;text-align:center">
          <a href="${planUrl}"
             style="display:inline-block;background:linear-gradient(135deg,#6366f1,#8b5cf6);color:#fff;text-decoration:none;padding:14px 36px;border-radius:100px;font-weight:600;font-size:15px;letter-spacing:-0.1px;box-shadow:0 4px 12px rgba(99,102,241,0.35)">
            View &amp; share your plan →
          </a>
          <p style="margin:16px 0 0;font-size:12px;color:#9ca3af">
            Or paste this link: <a href="${planUrl}" style="color:#6366f1">${planUrl}</a>
          </p>
        </td></tr>

        <!-- Save it: create an account -->
        <tr><td style="padding:0 32px 28px">
          <div style="border:1px solid #e5e7eb;border-radius:12px;padding:18px 20px;text-align:center">
            <div style="font-size:14px;font-weight:600;color:#111827">Keep this plan</div>
            <p style="margin:6px 0 14px;font-size:13px;color:#6b7280">Create a free account to save it, edit it and share it with your squad.</p>
            <a href="${signupUrl}" style="display:inline-block;border:2px solid #111827;color:#111827;text-decoration:none;padding:10px 24px;border-radius:100px;font-weight:600;font-size:13px">Create your account →</a>
          </div>
        </td></tr>

        <!-- Footer -->
        <tr><td style="padding:20px 32px;border-top:1px solid #f3f4f6;text-align:center">
          <p style="margin:0;font-size:11px;color:#d1d5db">MySquadGo · Group travel, made easy.</p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;

  try {
    await resend.emails.send({
      from: FROM,
      to,
      subject: `Your squad plan for ${destination} is ready! 🎉`,
      html,
    });
    console.log(`[email] plan-ready sent to ${to}`);
  } catch (err) {
    console.warn('[email] send failed:', err.message);
  }
}

/** True when email can actually be sent — callers use this to pick a channel. */
function available() {
  return !!process.env.RESEND_API_KEY;
}

const fmtNGN = (n) =>
  new Intl.NumberFormat('en-NG', { style: 'currency', currency: 'NGN', maximumFractionDigits: 0 }).format(n);

/** Shared shell so every Karije email looks like the same company sent it. */
function shell({ heading, body, ctaLabel, ctaUrl, footnote }) {
  return `<!doctype html><html><body style="margin:0;padding:24px;background:#f7f1e7;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
  <div style="max-width:520px;margin:0 auto;background:#fff;border-radius:12px;overflow:hidden;">
    <div style="background:#2f4a33;padding:20px 24px;">
      <span style="color:#f7f1e7;font-size:18px;font-weight:600;letter-spacing:.02em;">Karije</span>
    </div>
    <div style="padding:28px 24px;">
      <h1 style="margin:0 0 14px;font-size:20px;line-height:1.3;color:#22321f;">${heading}</h1>
      <div style="font-size:15px;line-height:1.6;color:#5c6b5c;">${body}</div>
      ${ctaUrl ? `<a href="${ctaUrl}" style="display:inline-block;margin-top:22px;background:#b0682f;color:#fff;text-decoration:none;padding:13px 26px;border-radius:999px;font-size:15px;font-weight:600;">${ctaLabel}</a>` : ''}
      ${footnote ? `<p style="margin-top:22px;font-size:12px;line-height:1.5;color:#8b978a;">${footnote}</p>` : ''}
    </div>
  </div>
</body></html>`;
}

/**
 * Nudge someone who joined a trip and hasn't paid.
 * Tone escalates across the reminder schedule — see services/reminders.js.
 */
async function sendPaymentReminderEmail({ to, name, tripName, perPerson, link, daysLeft, tone }) {
  const resend = getResend();
  if (!resend || !to) return;

  const who = name ? `${name}, ` : '';
  const heading = tone === 'final'
    ? `Last call for ${tripName}`
    : tone === 'chase'
      ? `Still holding your spot on ${tripName}`
      : `You're on the list for ${tripName}`;

  const urgency = daysLeft != null
    ? ` The trip is <strong>${daysLeft} day${daysLeft === 1 ? '' : 's'}</strong> away.`
    : '';

  await resend.emails.send({
    from: FROM,
    to,
    subject: tone === 'final' ? `Last call — ${tripName}` : `Your share for ${tripName}`,
    html: shell({
      heading,
      body: `<p style="margin:0;">${who}your share is <strong style="color:#22321f;">${fmtNGN(perPerson)}</strong>.` +
            ` The squad is confirmed once everyone has paid.${urgency}</p>`,
      ctaLabel: 'Pay my share',
      ctaUrl: link,
      footnote: `Not going any more? Ignore this and we'll stop reminding you after a few tries.`,
    }),
  });
}

/**
 * Sent the moment an organiser confirms their interstate plan — this is the
 * email equivalent of the old "DM the organiser to add our bot to your
 * WhatsApp group" step. It just points them at the share link; there is no
 * group-bot mechanic to walk them through any more.
 */
async function sendPlanConfirmedEmail({ to, destination, tripId, squadSize, selectedDate }) {
  const resend = getResend();
  if (!resend || !to) return;

  const planUrl = `${FRONTEND}/plan/${tripId}`;
  const dateLine = selectedDate
    ? ` on <strong style="color:#22321f;">${new Date(selectedDate).toLocaleDateString('en-NG', { day: 'numeric', month: 'long', year: 'numeric' })}</strong>`
    : '';

  await resend.emails.send({
    from: FROM,
    to,
    subject: `Your ${destination} trip is confirmed 🎉`,
    html: shell({
      heading: `You're all set for ${destination}`,
      body: `<p style="margin:0 0 12px;">Your plan for <strong style="color:#22321f;">${squadSize} people</strong> is confirmed${dateLine}.</p>
             <p style="margin:0;">Share the link below with your squad so they can join and pay their share.</p>`,
      ctaLabel: 'View & share your plan',
      ctaUrl: planUrl,
      footnote: `Keep this email — it's how you get back to the plan.`,
    }),
  });
}

/** Confirmation that money was actually taken. People go looking for these. */
async function sendPaymentReceiptEmail({ to, name, tripName, amount, link, reference }) {
  const resend = getResend();
  if (!resend || !to) return;

  await resend.emails.send({
    from: FROM,
    to,
    subject: `You're paid up for ${tripName} ✓`,
    html: shell({
      heading: `You're in 🎉`,
      body: `<p style="margin:0 0 12px;">${name ? name + ', y' : 'Y'}our spot on <strong style="color:#22321f;">${tripName}</strong> is paid for.</p>
             <p style="margin:0;">Amount paid: <strong style="color:#22321f;">${fmtNGN(amount)}</strong></p>`,
      ctaLabel: 'See the trip',
      ctaUrl: link,
      footnote: `Reference: ${reference}. Keep this email — it's your receipt.`,
    }),
  });
}

/**
 * The trust signal the whole held-and-released model runs on: Karije held
 * the money until the trip filled, and now it's actually gone out to the
 * agency — every paid traveller on the trip gets this, not just whoever
 * organised it.
 */
async function sendPayoutReleasedEmail({ to, name, tripName, agencyName }) {
  const resend = getResend();
  if (!resend || !to) return;

  await resend.emails.send({
    from: FROM,
    to,
    subject: `Funds released for ${tripName}`,
    html: shell({
      heading: `You're confirmed — funds are out 💸`,
      body: `<p style="margin:0;">${name ? name + ', y' : 'Y'}our squad's full amount for
             <strong style="color:#22321f;">${tripName}</strong> has been released to
             <strong style="color:#22321f;">${agencyName}</strong>. The trip is officially running.</p>`,
      footnote: `Karije held everyone's payment until the trip was fully paid up, then paid it out — that's why this arrives now rather than the moment you paid.`,
    }),
  });
}

/**
 * Monthly nudge for someone paying a trip off in installments — same tone
 * escalation as sendPaymentReminderEmail, but with a running balance instead
 * of a single flat share, since they've likely already paid something.
 */
async function sendInstallmentReminderEmail({
  to, name, tripName, monthNumber, totalMonths, amountDue, paidSoFar, targetAmount, remaining, monthsUntilTrip, link, tone,
}) {
  const resend = getResend();
  if (!resend || !to) return;

  const who = name ? `${name}, ` : '';
  const heading = tone === 'overdue'
    ? `A payment on ${tripName} is overdue`
    : `Month ${monthNumber} of ${totalMonths} — ${tripName}`;

  const untilTrip = monthsUntilTrip != null
    ? ` ${monthsUntilTrip <= 0 ? 'The trip is coming up.' : `${monthsUntilTrip} month${monthsUntilTrip === 1 ? '' : 's'} left until the trip.`}`
    : '';

  await resend.emails.send({
    from: FROM,
    to,
    subject: tone === 'overdue' ? `Overdue — ${tripName}` : `This month's payment — ${tripName}`,
    html: shell({
      heading,
      body: `<p style="margin:0 0 12px;">${who}this month's payment is <strong style="color:#22321f;">${fmtNGN(amountDue)}</strong>.</p>
             <p style="margin:0 0 12px;">You've paid <strong style="color:#22321f;">${fmtNGN(paidSoFar)}</strong> of
             <strong style="color:#22321f;">${fmtNGN(targetAmount)}</strong> so far — <strong style="color:#22321f;">${fmtNGN(remaining)}</strong> left to go.${untilTrip}</p>`,
      ctaLabel: 'Pay this month',
      ctaUrl: link,
      footnote: `Karije holds every payment until your trip is fully paid up, then releases it to the agency — same protection as paying in full.`,
    }),
  });
}

/**
 * One periodic email to an agency summarizing every installment subscriber
 * across their trips — a digest, not a per-subscriber stream, so it doesn't
 * turn into a message an agency dreads opening.
 */
async function sendInstallmentDigestEmail({ to, agencyName, link, trips }) {
  const resend = getResend();
  if (!resend || !to || !trips?.length) return;

  const tripRows = trips.map((t) => `
    <div style="margin:0 0 16px;">
      <div style="font-weight:600;color:#22321f;margin-bottom:6px;">${t.name}</div>
      ${t.subscribers.map((s) => `
        <div style="display:flex;justify-content:space-between;font-size:13px;color:#5c6b5c;padding:4px 0;border-top:1px solid #eee;">
          <span>${s.name || 'Traveller'}</span>
          <span>${fmtNGN(s.paidAmount)} / ${fmtNGN(s.targetAmount)}</span>
        </div>`).join('')}
    </div>`).join('');

  await resend.emails.send({
    from: FROM,
    to,
    subject: `Installment subscribers update — ${agencyName}`,
    html: shell({
      heading: `How your installment subscribers are tracking`,
      body: `<div style="margin:0 0 16px;">${tripRows}</div>`,
      ctaLabel: 'See the full breakdown',
      ctaUrl: link,
      footnote: `Sent roughly monthly — one summary rather than one email per subscriber.`,
    }),
  });
}

/**
 * The agency's own ₦10k/month subscription charge failed. Tone escalates
 * with attempts, same shape as the payment-reminder tones — the last one
 * says plainly that the trips have come off the public catalog, so there's
 * no ambiguity about what suspension actually did (and didn't do).
 */
async function sendSubscriptionPaymentFailedEmail({ to, agencyName, attempts, suspended }) {
  const resend = getResend();
  if (!resend || !to) return;

  const who = agencyName ? `${agencyName}, ` : '';
  const heading = suspended
    ? `Your Karije Pro billing has lapsed`
    : `We couldn't charge your card this month`;

  const body = suspended
    ? `<p style="margin:0 0 12px;">${who}we tried ${attempts} times and couldn't process your ₦10,000 monthly charge. Your trips have come off Karije's public catalog — existing share links, payments, and payouts are completely unaffected, nothing there has changed.</p>
       <p style="margin:0;">Update your card in your Pro dashboard and your trips are back in the catalog right away.</p>`
    : `<p style="margin:0;">${who}your ₦10,000 monthly Karije Pro charge didn't go through. We'll try again in a few days — update your card in your Pro dashboard if it needs a fix.</p>`;

  await resend.emails.send({
    from: FROM,
    to,
    subject: suspended ? `Action needed — your trips are off the Karije catalog` : `Payment issue — Karije Pro`,
    html: shell({
      heading,
      body,
      ctaLabel: 'Update billing',
      ctaUrl: `${FRONTEND}/pro/setup`,
      footnote: suspended
        ? `Nothing about money already moving through your trips has changed — this only affects new discovery on Karije.`
        : undefined,
    }),
  });
}

/**
 * A payment just landed — to the agency running the trip and to Karije.
 * `detail` says what it was ("Paid in full", "Instalment 2 of 6"…).
 */
async function sendPaymentAlertEmail({ to, name, tripName, amount, detail, collected, link }) {
  const resend = getResend();
  if (!resend || !to) return;
  await resend.emails.send({
    from: FROM,
    to,
    subject: `${name || 'A traveller'} paid ${fmtNGN(amount)} for ${tripName}`,
    html: shell({
      heading: `${fmtNGN(amount)} received`,
      body: `<p style="margin:0 0 12px;"><strong style="color:#22321f;">${name || 'A traveller'}</strong> paid
             <strong style="color:#22321f;">${fmtNGN(amount)}</strong> for <strong style="color:#22321f;">${tripName}</strong>.</p>
             <p style="margin:0 0 12px;">${detail}</p>
             <p style="margin:0;">Collected for this trip so far: <strong style="color:#22321f;">${fmtNGN(collected)}</strong></p>`,
      ctaLabel: 'See the trip',
      ctaUrl: link,
    }),
  });
}

/** Three days before an instalment auto-pay charge — no charge without notice. */
async function sendAutopayNoticeEmail({ to, name, tripName, amount, card, dueDate, link }) {
  const resend = getResend();
  if (!resend || !to) return;
  await resend.emails.send({
    from: FROM,
    to,
    subject: `${fmtNGN(amount)} for ${tripName} will be charged on ${dueDate}`,
    html: shell({
      heading: 'Your next instalment',
      body: `<p style="margin:0 0 12px;">${name ? name + ', w' : 'W'}e'll charge <strong style="color:#22321f;">${fmtNGN(amount)}</strong>
             to your ${card || 'saved card'} on <strong style="color:#22321f;">${dueDate}</strong> for your place on
             <strong style="color:#22321f;">${tripName}</strong>.</p>
             <p style="margin:0;">Nothing to do if that's fine. To turn auto-pay off, or pay another way, open your trip.</p>`,
      ctaLabel: 'Open my trip',
      ctaUrl: link,
    }),
  });
}

/** Karije's price for a friend trip it has been asked to book. */
async function sendManagedQuoteEmail({ to, name, tripName, price, payBy, note, link }) {
  const resend = getResend();
  if (!resend || !to) return;
  await resend.emails.send({
    from: FROM,
    to,
    subject: `Karije can book ${tripName}: ${fmtNGN(price)} per person`,
    html: shell({
      heading: 'Your trip, booked by Karije',
      body: `<p style="margin:0 0 12px;">${name ? name + ', w' : 'W'}e can book and run <strong style="color:#22321f;">${tripName}</strong>
             for <strong style="color:#22321f;">${fmtNGN(price)} per person</strong>. Everyone pays Karije by <strong style="color:#22321f;">${payBy}</strong>.</p>
             ${note ? `<p style="margin:0 0 12px;">${note}</p>` : ''}
             <p style="margin:0;">Accept on your trip page and your friends can start paying.</p>`,
      ctaLabel: 'See the price',
      ctaUrl: link,
    }),
  });
}

/** Book now: the booking is paid and confirmed. This email is the confirmation. */
async function sendBookingConfirmedEmail({ to, name, item, date, quantity, total, code, link }) {
  const resend = getResend();
  if (!resend || !to) return;
  const when = date ? new Date(`${date}T12:00:00`).toLocaleDateString('en-NG', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) : '';
  await resend.emails.send({
    from: FROM,
    to,
    subject: `Booked: ${item}`,
    html: shell({
      heading: `You're booked`,
      body: `<p style="margin:0 0 12px;">${name ? name + ', y' : 'Y'}our booking for <strong style="color:#22321f;">${item}</strong> is confirmed${when ? ` for <strong style="color:#22321f;">${when}</strong>` : ''}.</p>
             <p style="margin:0 0 12px;">${quantity} ${Number(quantity) === 1 ? 'person' : 'people'} · ${fmtNGN(total)} paid</p>
             <p style="margin:0;">Confirmation code: <strong style="color:#22321f;font-size:18px;">${code}</strong></p>`,
      ctaLabel: 'See your booking',
      ctaUrl: link,
      footnote: 'Show the confirmation code on the day. Keep this email.',
    }),
  });
}

/**
 * A traveller's ticket: sent once their place is paid in full. They show the
 * code (or the ticket page it links to) at the door. On a trip priced for men
 * and women, it says which ticket they paid for.
 */
async function sendTicketEmail({ to, name, itemName, kind, date, location, gender, code, link }) {
  const resend = getResend();
  if (!resend || !to) return;
  const noun = kind === 'event' ? 'event' : 'trip';
  const when = date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? new Date(`${date}T12:00:00`).toLocaleDateString('en-NG', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) : '';
  const type = gender === 'male' ? 'MALE' : gender === 'female' ? 'FEMALE' : '';
  await resend.emails.send({
    from: FROM,
    to,
    subject: `Your ticket: ${itemName}`,
    html: shell({
      heading: `Your ticket 🎟️`,
      body: `<p style="margin:0 0 14px;">${name ? name + ', y' : 'Y'}ou're paid up for <strong style="color:#22321f;">${itemName}</strong>${when ? ` on <strong style="color:#22321f;">${when}</strong>` : ''}${location ? `, ${location}` : ''}.</p>
             <div style="border:2px dashed #22321f;border-radius:14px;padding:18px;text-align:center;margin:0 0 14px;">
               ${type ? `<div style="font-size:13px;letter-spacing:.12em;color:#555;">TICKET TYPE</div><div style="font-size:30px;font-weight:800;color:#22321f;margin:2px 0 12px;">${type}</div>` : ''}
               <div style="font-size:13px;letter-spacing:.12em;color:#555;">TICKET CODE</div>
               <div style="font-size:26px;font-weight:800;color:#22321f;letter-spacing:.08em;">${code}</div>
               ${name ? `<div style="margin-top:8px;color:#333;">${name}</div>` : ''}
             </div>
             <p style="margin:0;">Show this ticket at the ${noun}. Open it below for a QR code.${type ? ` It's a ${type.toLowerCase()} ticket and only admits a ${type === 'MALE' ? 'man' : 'woman'}.` : ''}</p>`,
      ctaLabel: 'Open my ticket',
      ctaUrl: link,
      footnote: 'Keep this email. Your ticket is also on the trip page when you are signed in.',
    }),
  });
}

/** A plain notice: refunds, cancellations, payouts to organisers. */
async function sendNoticeEmail({ to, subject, heading, body, footnote, ctaLabel, ctaUrl }) {
  const resend = getResend();
  if (!resend || !to) return;
  await resend.emails.send({ from: FROM, to, subject, html: shell({ heading, body, footnote, ctaLabel, ctaUrl }) });
}

module.exports = {
  sendNoticeEmail: safe(sendNoticeEmail),
  sendTicketEmail: safe(sendTicketEmail),
  sendBookingConfirmedEmail: safe(sendBookingConfirmedEmail),
  sendPaymentAlertEmail: safe(sendPaymentAlertEmail),
  sendAutopayNoticeEmail: safe(sendAutopayNoticeEmail),
  sendManagedQuoteEmail: safe(sendManagedQuoteEmail),
  sendPlanReadyEmail: safe(sendPlanReadyEmail),
  sendPlanConfirmedEmail: safe(sendPlanConfirmedEmail),
  sendPaymentReminderEmail: safe(sendPaymentReminderEmail),
  sendPaymentReceiptEmail: safe(sendPaymentReceiptEmail),
  sendPayoutReleasedEmail: safe(sendPayoutReleasedEmail),
  sendInstallmentReminderEmail: safe(sendInstallmentReminderEmail),
  sendInstallmentDigestEmail: safe(sendInstallmentDigestEmail),
  sendSubscriptionPaymentFailedEmail: safe(sendSubscriptionPaymentFailedEmail),
  available: available,
};
