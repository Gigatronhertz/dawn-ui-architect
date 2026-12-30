/**
 * Tickets: when a traveller's place is paid in full they get a ticket code and
 * an email with it. At the door they show the code or the ticket page
 * (/ticket/<code>), which says whose ticket it is and, on a trip with men's and
 * women's prices, whether it's a male or a female ticket.
 */
const crypto = require('crypto');
const db = require('../db/client');
const { sendTicketEmail } = require('./email');

// No 0/O/1/I/L: codes get read out loud and typed.
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
function newCode() {
  const b = crypto.randomBytes(8);
  let s = '';
  for (let i = 0; i < 8; i++) s += ALPHABET[b[i] % ALPHABET.length];
  return `KRJ-${s.slice(0, 4)}-${s.slice(4)}`;
}

const frontend = () => (process.env.FRONTEND_URL || 'https://karije.com').replace(/\/$/, '');
const parse = (s) => { try { return s ? JSON.parse(s) : null; } catch { return null; } };

/** What the trip is called, when, where, and whether it's a trip or an event. */
function tripFacts(trip) {
  const plan = parse(trip?.plan);
  return {
    itemName: trip?.title || plan?.curated?.name || trip?.destination || 'your trip',
    kind:     (plan?.curated?.kind || plan?.kind) === 'event' ? 'event' : 'trip',
    date:     trip?.selected_date || null,
    location: plan?.curated?.location || plan?.location || trip?.destination || null,
  };
}

/**
 * Give a fully paid traveller their ticket (once) and email it (once).
 * Safe to call more than once; returns the code, or null when not paid yet.
 */
async function issue(participantId) {
  let p = await db.raw('SELECT * FROM participants WHERE id = ?', [participantId]);
  if (!p || !p.paid) return null;
  if (!p.ticket_code) {
    for (let i = 0; i < 5 && !p.ticket_code; i++) {
      try {
        await db.exec('UPDATE participants SET ticket_code = ? WHERE id = ? AND ticket_code IS NULL', [newCode(), p.id]);
      } catch (_) { /* a clash with another code: try again */ }
      p = await db.raw('SELECT * FROM participants WHERE id = ?', [participantId]);
    }
  }
  if (!p.ticket_code) return null;
  if (!p.ticket_sent_at && p.email) {
    const trip = await db.trips.get(p.trip_id);
    // Claim the send first, so a retried webhook can't email it twice.
    const n = await db.exec('UPDATE participants SET ticket_sent_at = unixepoch() WHERE id = ? AND ticket_sent_at IS NULL', [p.id]);
    if (n) {
      try {
        await sendTicketEmail({ to: p.email, name: p.name, gender: p.gender, code: p.ticket_code, link: `${frontend()}/ticket/${p.ticket_code}`, ...tripFacts(trip) });
      } catch (err) {
        await db.exec('UPDATE participants SET ticket_sent_at = NULL WHERE id = ?', [p.id]);
        throw err;
      }
    }
  }
  return p.ticket_code;
}

/** The public view of a ticket: no email or phone. */
async function publicTicket(code) {
  const clean = String(code || '').toUpperCase().replace(/[^A-Z0-9-]/g, '');
  if (!clean) return null;
  const p = await db.raw('SELECT * FROM participants WHERE ticket_code = ?', [clean]);
  if (!p) return null;
  const trip = await db.trips.get(p.trip_id);
  return {
    code:     p.ticket_code,
    name:     p.name || null,
    gender:   p.gender === 'male' || p.gender === 'female' ? p.gender : null,
    paid:     !!p.paid && !p.refunded_at && !trip?.cancelled_at,
    refunded: !!p.refunded_at,
    cancelled: !!trip?.cancelled_at,
    tripId:   p.trip_id,
    ...tripFacts(trip),
  };
}

module.exports = { issue, publicTicket, newCode };
