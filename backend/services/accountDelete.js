/**
 * Admin deletes someone's account.
 *
 * Their sign-in stops working at once (every token issued before now is
 * refused), their profile and community content go, and their trips go the
 * same way admin deletes a trip. Money records stay: a place they paid for is
 * kept on the organiser's list without the link to the account, so payments,
 * refunds and payouts still add up. If they sign up again with the same
 * email they start a brand-new, empty account.
 *
 * Refused while a trip they planned still has money Karije holds: refund
 * that first, or the people who paid would be left with no organiser.
 */
const db = require('../db/client');

class DeleteError extends Error {
  constructor(message, code, status = 409) { super(message); this.code = code; this.status = status; }
}

// Rows that are only this person's: removed with the account.
const OWN_ROWS = [
  ['post_members', 'user_id'], ['statuses', 'user_id'], ['room_members', 'user_id'], ['messages', 'user_id'],
  ['saves', 'user_id'], ['notifications', 'user_id'], ['community_uploads', 'user_id'], ['reviews', 'user_id'],
  ['blocks', 'user_id'], ['blocks', 'blocked_id'], ['reports', 'reporter_id'], ['wallet_items', 'user_id'],
  ['flight_requests', 'user_id'],
];

async function deleteAccount(userId) {
  const u = await db.raw('SELECT id, email FROM users WHERE id = ?', [userId]);
  if (!u) throw new DeleteError('Account not found.', 'NOT_FOUND', 404);
  const agency = await db.raw('SELECT id FROM agents WHERE user_id = ?', [u.id]).catch(() => null);
  if (agency) throw new DeleteError('This account runs an agency. Remove the agency in Agencies first.', 'AGENCY');

  const trips = await db.rawAll(
    `SELECT t.id,
            (SELECT COUNT(*) FROM participant_payments pp WHERE pp.trip_id = t.id) AS n,
            (SELECT COALESCE(SUM(pp.amount),0) FROM participant_payments pp WHERE pp.trip_id = t.id) AS held
       FROM trips t WHERE t.user_id = ? AND t.deleted_at IS NULL`, [u.id]);
  const holding = trips.filter((t) => Number(t.held) > 0);
  if (holding.length) {
    const total = holding.reduce((s, t) => s + Number(t.held), 0);
    throw new DeleteError(
      `They organise ${holding.length} trip${holding.length > 1 ? 's' : ''} where Karije still holds ₦${total.toLocaleString('en-NG')}. Cancel and refund ${holding.length > 1 ? 'those trips' : 'that trip'} in Planned trips first.`,
      'MONEY_HELD');
  }

  // Block their existing sign-ins before anything else.
  await db.raw('INSERT OR REPLACE INTO deleted_accounts (user_id, email, deleted_at) VALUES (?, ?, unixepoch())', [u.id, u.email || null]);

  // Trips they planned: gone if nobody ever paid, hidden (history kept) if everyone was refunded.
  for (const t of trips) {
    if (Number(t.n) === 0) {
      await db.raw('DELETE FROM participants WHERE trip_id = ?', [t.id]);
      await db.raw('DELETE FROM trips WHERE id = ?', [t.id]);
    } else {
      await db.raw('UPDATE trips SET deleted_at = unixepoch(), cancelled_at = COALESCE(cancelled_at, unixepoch()), user_id = NULL WHERE id = ?', [t.id]);
    }
  }
  // Places they took on other people's trips: unpaid ones go; paid ones stay on
  // the organiser's list (the money is real) without the link to the account.
  await db.raw(
    `DELETE FROM participants WHERE user_id = ?
        AND NOT EXISTS (SELECT 1 FROM participant_payments pp WHERE pp.participant_id = participants.id)`, [u.id]);
  await db.raw('UPDATE participants SET user_id = NULL WHERE user_id = ?', [u.id]);
  await db.raw('UPDATE bookings SET user_id = NULL WHERE user_id = ?', [u.id]).catch(() => {});

  // Their community posts and everything hanging off them.
  await db.raw('DELETE FROM post_members WHERE post_id IN (SELECT id FROM posts WHERE user_id = ?)', [u.id]).catch(() => {});
  await db.raw('DELETE FROM posts WHERE user_id = ?', [u.id]).catch(() => {});
  for (const [table, col] of OWN_ROWS) {
    await db.raw(`DELETE FROM ${table} WHERE ${col} = ?`, [u.id]).catch((err) => console.warn(`[accountDelete] ${table}:`, err.message));
  }
  if (u.email) await db.raw('DELETE FROM magic_links WHERE lower(email) = lower(?)', [u.email]).catch(() => {});
  await db.raw('DELETE FROM users WHERE id = ?', [u.id]);
  return { deleted: true, trips: trips.length };
}

module.exports = { deleteAccount, DeleteError };
