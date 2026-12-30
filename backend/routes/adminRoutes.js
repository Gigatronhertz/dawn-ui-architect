/**
 * Karije admin API — key-protected CRUD for everything the single admin curates.
 *
 * All routes require the X-Admin-Key header to match ADMIN_KEY env var.
 * Default dev key: "karije-admin-dev" (override in production via ADMIN_KEY).
 *
 * Routes:
 *   POST /admin/auth/verify              — check admin key
 *   GET  /admin/experiences?state=Lagos  — list all (incl. unpublished)
 *   POST /admin/experiences              — create
 *   PUT  /admin/experiences/:id          — update
 *   DELETE /admin/experiences/:id        — delete
 *   POST /admin/seed                     — re-seed Lagos defaults (idempotent)
 *   GET  /admin/attractions/states       — per-state row + unpriced counts
 *   GET  /admin/attractions?state=Lagos  — attractions for one state
 *   POST /admin/attractions              — create
 *   PUT  /admin/attractions/:id          — update (prices)
 *   DELETE /admin/attractions/:id        — delete
 *   GET/POST/PUT/DELETE /admin/nightlife — curated venues for Explore's Nightlife section
 *   GET/POST/PUT/DELETE /admin/events    — curated events for Explore's Events section
 */
const express    = require('express');
const { Router } = require('express');
const crypto     = require('crypto');
const db         = require('../db/client');
const { LAGOS_EXPERIENCES_SEED } = require('../services/experiencesSeed');
const ledger = require('../services/ledger');
const { failures, safeEqual } = require('../services/rateLimit');
const revenue = require('../services/revenue');
const risk = require('../services/risk');
const { sendManagedQuoteEmail } = require('../services/email');
const { hashPassword } = require('./emailAuth');
const { sendPayoutReleasedEmail } = require('../services/email');

const router = Router();

// ── Auth middleware ────────────────────────────────────────────────────────────

/**
 * The expected admin key, or null when the panel should be sealed.
 *
 * The dev default is public — it lives in this file, in a public repo — so it
 * is only ever honoured outside production. If ADMIN_KEY is missing in
 * production we fail closed rather than fall back to a key anyone can read.
 */
function expectedAdminKey() {
  if (process.env.ADMIN_KEY) return process.env.ADMIN_KEY;
  if (process.env.NODE_ENV === 'production') return null;
  return 'karije-admin-dev';
}

function checkAdminKey(key) {
  const expected = expectedAdminKey();
  if (!expected) {
    console.error('[admin] ADMIN_KEY is not set in production — admin panel is disabled.');
    return false;
  }
  // Constant-time, and safe for any input — a wrong key can't be recovered
  // by timing the response, and odd characters can't crash the check.
  return safeEqual(key, expected);
}

// Ten wrong keys from one address locks it out for 15 minutes.
const adminGuesses = failures({ name: 'admin', max: 10, windowMs: 15 * 60 * 1000 });

// Header only: a key in the URL ends up in logs and browser history.
function requireAdmin(req, res, next) {
  if (adminGuesses.blocked(req, res)) return;
  if (!checkAdminKey(req.headers['x-admin-key'])) {
    adminGuesses.fail(req);
    return res.status(401).json({ error: 'Invalid or missing admin key.' });
  }
  next();
}

// ── POST /admin/auth/verify ────────────────────────────────────────────────────
router.post('/auth/verify', (req, res) => {
  if (adminGuesses.blocked(req, res)) return;
  const { key } = req.body || {};
  if (checkAdminKey(key)) return res.json({ ok: true });
  adminGuesses.fail(req);
  return res.status(401).json({ error: 'Invalid admin key.' });
});

// ── POST /admin/trip-images ────────────────────────────────────────────────────
// Accepts raw image bytes and stores them in the DB, returning the path to save
// on the trip. The browser shrinks the photo before sending, so the cap here is
// a backstop against a bad client rather than the expected size.
//
// express.raw is applied on this route only — the global JSON parser keeps its
// small default limit so no other endpoint accepts multi-megabyte bodies.
const MAX_IMAGE_BYTES = 6 * 1024 * 1024;
const ALLOWED_MIME    = ['image/jpeg', 'image/png', 'image/webp'];

router.post(
  '/trip-images',
  requireAdmin,
  express.raw({ type: ALLOWED_MIME, limit: MAX_IMAGE_BYTES }),
  async (req, res) => {
    try {
      const mime = (req.headers['content-type'] || '').split(';')[0].trim();
      if (!ALLOWED_MIME.includes(mime)) {
        return res.status(415).json({ error: 'Upload a JPEG, PNG or WebP image.' });
      }
      if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
        return res.status(400).json({ error: 'No image data received.' });
      }

      const id = `img_${crypto.randomBytes(12).toString('hex')}`;
      await db.tripImages.insert({ id, mime, bytes: req.body });

      // Stored on the trip as-is; tripImageUrl() passes through leading-slash
      // paths untouched, so no other code needs to know where photos live.
      res.json({ ok: true, id, url: `/api/trip-image/${id}`, bytes: req.body.length });
    } catch (err) {
      console.error('[admin] image upload failed:', err.message);
      res.status(500).json({ error: err.message });
    }
  }
);

// ── GET /admin/revenue ─────────────────────────────────────────────────────────
// Karije's own income: Pro subscriptions and AI plan packs.
router.get('/revenue', requireAdmin, async (req, res) => {
  try {
    res.json(await revenue.report());
  } catch (err) {
    console.error('[admin] GET revenue failed:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// ── Payments feed ──────────────────────────────────────────────────────────────
// Every payment Karije has recorded, newest first: who paid, how much, for
// which trip and whose trip it is, and what it was (in full / instalment k of n).
router.get('/payments', requireAdmin, async (req, res) => {
  try {
    const limit = Math.min(500, Math.max(1, Number(req.query.limit) || 200));
    const rows = await db.rawAll(
      `SELECT pp.id, pp.amount, pp.reference, pp.created_at, pp.trip_id, pp.participant_id,
              p.name, p.email, p.payment_plan, p.installment_months, p.paid,
              (SELECT COUNT(*) FROM participant_payments x WHERE x.participant_id = pp.participant_id AND x.amount > 0 AND x.rowid <= pp.rowid) AS seq,
              t.title, t.destination, t.agent_id, t.collection_tier, t.plan, a.agency_name
         FROM participant_payments pp
         LEFT JOIN participants p ON p.id = pp.participant_id
         LEFT JOIN trips t ON t.id = pp.trip_id
         LEFT JOIN agents a ON a.id = t.agent_id
        ORDER BY pp.created_at DESC, pp.rowid DESC
        LIMIT ?`, [limit]);
    const totals = await db.raw(
      `SELECT COALESCE(SUM(CASE WHEN created_at >= unixepoch('now', 'start of day') THEN amount END), 0) AS today,
              COALESCE(SUM(CASE WHEN created_at >= unixepoch('now', 'start of month') THEN amount END), 0) AS month,
              COALESCE(SUM(amount), 0) AS all_time
         FROM participant_payments`);
    res.json({
      totals: { today: Number(totals?.today || 0), month: Number(totals?.month || 0), allTime: Number(totals?.all_time || 0) },
      payments: rows.map((r) => {
        let plan = null; try { plan = r.plan ? JSON.parse(r.plan) : null; } catch (_) { /* bad JSON */ }
        return {
          id: r.id, amount: Number(r.amount), reference: r.reference, at: Number(r.created_at),
          tripId: r.trip_id, tripName: r.title || plan?.curated?.name || r.destination || 'Trip',
          seller: r.agent_id ? (r.agency_name || 'Agency') : r.collection_tier === 'managed' ? 'Karije books it' : 'Karije',
          traveller: { name: r.name || null, email: r.email || null },
          what: Number(r.amount) < 0 ? 'Refund' : r.payment_plan === 'installment'
            ? `Instalment ${Number(r.seq)}${r.installment_months ? ` of ${Number(r.installment_months)}` : ''}`
            : 'Full payment',
        };
      }),
    });
  } catch (err) {
    console.error('[admin] payments feed failed:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// ── "Karije books it" requests ─────────────────────────────────────────────────
// Friend trips whose organiser asked Karije to book and sell the trip. Admin
// quotes a price per person (Karije's margin included) and a pay-by date; the
// organiser accepts, then friends pay Karije.
router.get('/managed', requireAdmin, async (req, res) => {
  try {
    const rows = await db.rawAll(
      `SELECT t.id, t.destination, t.origin, t.days, t.squad_size, t.selected_date, t.plan, t.notify_email, t.notify_wa,
              t.managed_status, t.managed_price, t.managed_pay_by, t.managed_note, t.managed_requested_at, t.managed_quoted_at,
              u.email AS organiser_email, u.name AS organiser_name,
              (SELECT COUNT(*) FROM participants p WHERE p.trip_id = t.id) AS joined,
              (SELECT COALESCE(SUM(pp.amount), 0) FROM participant_payments pp WHERE pp.trip_id = t.id) AS collected
         FROM trips t LEFT JOIN users u ON u.id = t.user_id
        WHERE t.collection_tier = 'managed' OR t.managed_status IS NOT NULL
        ORDER BY CASE t.managed_status WHEN 'requested' THEN 0 WHEN 'quoted' THEN 1 WHEN 'accepted' THEN 2 ELSE 3 END,
                 t.managed_requested_at DESC`);
    res.json({ trips: rows.map((r) => {
      let plan = null; try { plan = r.plan ? JSON.parse(r.plan) : null; } catch (_) { /* bad plan JSON */ }
      return {
        tripId: r.id, destination: r.destination, origin: r.origin, days: Number(r.days) || null,
        squadSize: Number(r.squad_size) || null, date: r.selected_date || null,
        planEstimate: Number(plan?.cost_breakdown?.per_person) || null,
        hotel: plan?.hotel?.name || null, transport: plan?.transport?.summary || plan?.transport?.mode || null,
        organiser: { name: r.organiser_name || null, email: r.organiser_email || r.notify_email || null, phone: r.notify_wa || null },
        status: r.managed_status, price: r.managed_price ? Number(r.managed_price) : null,
        payBy: r.managed_pay_by || null, note: r.managed_note || null,
        requestedAt: Number(r.managed_requested_at) || null, joined: Number(r.joined), collected: Number(r.collected),
      };
    }) });
  } catch (err) {
    console.error('[admin] managed list failed:', err.message);
    res.status(500).json({ error: err.message });
  }
});

/** Body: { pricePerPerson, payBy: "YYYY-MM-DD", note? } */
router.post('/managed/:tripId/quote', requireAdmin, async (req, res) => {
  const trip = await db.trips.get(req.params.tripId);
  if (!trip || trip.collection_tier !== 'managed') return res.status(404).json({ error: 'No booking request for that trip.' });
  const price = Math.round(Number(req.body?.pricePerPerson));
  const payBy = String(req.body?.payBy || '');
  if (!(price > 0)) return res.status(400).json({ error: 'Enter the price per person.' });
  if (!/^\d{4}-\d{2}-\d{2}$/.test(payBy)) return res.status(400).json({ error: 'Enter the pay-by date.' });
  const paid = await db.raw('SELECT COUNT(*) AS n FROM participant_payments WHERE trip_id = ?', [trip.id]);
  if (Number(paid?.n || 0) > 0) return res.status(409).json({ error: 'Friends have already paid at the current price, so it can’t change.' });
  // A new or changed price goes back to the organiser to accept.
  await db.raw(
    `UPDATE trips SET managed_status = 'quoted', managed_price = ?, managed_pay_by = ?, managed_note = ?, managed_quoted_at = unixepoch(), managed_decided_at = NULL
      WHERE id = ?`, [price, payBy, String(req.body?.note || '').trim().slice(0, 1000) || null, trip.id]);
  // Tell the organiser; a mail failure doesn't undo the quote.
  try {
    const user = trip.user_id ? await db.users.get(trip.user_id) : null;
    const fe = (process.env.FRONTEND_URL || 'https://karije.com').replace(/\/$/, '');
    await sendManagedQuoteEmail({
      to: user?.email || trip.notify_email, name: user?.name || null, tripName: trip.destination || 'your trip',
      price, payBy, note: req.body?.note || null, link: `${fe}/plan/${trip.id}`,
    });
  } catch (err) {
    console.warn('[admin] quote email failed:', err.message);
  }
  res.json({ ok: true });
});

/** Body: { note? } — Karije can't book this one. */
router.post('/managed/:tripId/decline', requireAdmin, async (req, res) => {
  const trip = await db.trips.get(req.params.tripId);
  if (!trip || trip.collection_tier !== 'managed') return res.status(404).json({ error: 'No booking request for that trip.' });
  const paid = await db.raw('SELECT COUNT(*) AS n FROM participant_payments WHERE trip_id = ?', [trip.id]);
  if (Number(paid?.n || 0) > 0) return res.status(409).json({ error: 'Friends have already paid; refund them before declining.' });
  await db.raw(`UPDATE trips SET managed_status = 'declined', collection_tier = 'none', managed_note = ?, managed_decided_at = unixepoch() WHERE id = ?`,
    [String(req.body?.note || '').trim().slice(0, 1000) || null, trip.id]);
  res.json({ ok: true });
});

// ── Community moderation ──────────────────────────────────────────────────────
// Reports from the community side (routes/community.js), grouped by what was
// reported. Three reports hide something until it's reviewed here.
router.get('/community/reports', requireAdmin, async (req, res) => {
  try {
    const rows = await db.rawAll(
      `SELECT target_kind, target_id, target_user, COUNT(*) AS n, GROUP_CONCAT(DISTINCT reason) AS reasons,
              MIN(created_at) AS first_at, MAX(created_at) AS last_at, GROUP_CONCAT(details, ' | ') AS details
         FROM reports WHERE resolved_at IS NULL GROUP BY target_kind, target_id ORDER BY n DESC, last_at DESC LIMIT 200`);
    const out = [];
    for (const r of rows) {
      let content = null;
      if (r.target_kind === 'post') content = (await db.raw('SELECT title, body FROM posts WHERE id = ?', [r.target_id])) || null;
      if (r.target_kind === 'message') content = (await db.raw('SELECT body, room_id FROM messages WHERE id = ?', [r.target_id])) || null;
      if (r.target_kind === 'status') content = (await db.raw('SELECT text FROM statuses WHERE user_id = ?', [r.target_id])) || null;
      const user = r.target_user ? await db.raw('SELECT id, name, handle, email, banned_at, created_at FROM users WHERE id = ?', [r.target_user]) : null;
      const priorRemovals = r.target_user ? await db.raw(`SELECT COUNT(DISTINCT target_id) AS n FROM reports WHERE target_user = ? AND action = 'removed'`, [r.target_user]) : null;
      out.push({
        kind: r.target_kind, id: r.target_id, reports: Number(r.n), reasons: String(r.reasons || '').split(','),
        details: r.details || null, firstAt: Number(r.first_at), lastAt: Number(r.last_at), content,
        user: user ? { id: user.id, name: user.name, handle: user.handle, email: user.email, banned: !!user.banned_at, joinedAt: Number(user.created_at), priorRemovals: Number(priorRemovals?.n || 0) } : null,
      });
    }
    const stats = await db.raw(`SELECT
        (SELECT COUNT(*) FROM users WHERE public_profile = 1) AS profiles,
        (SELECT COUNT(*) FROM posts WHERE status = 'open' AND starts_at > unixepoch()) AS open_plans,
        (SELECT COUNT(*) FROM statuses WHERE expires_at > unixepoch()) AS statuses,
        (SELECT COUNT(*) FROM messages WHERE created_at > unixepoch() - 86400) AS messages_24h,
        (SELECT COUNT(*) FROM users WHERE banned_at IS NOT NULL) AS banned`);
    res.json({ reports: out, stats });
  } catch (err) {
    console.error('[admin] community reports failed:', err.message);
    res.status(500).json({ error: err.message });
  }
});

/** Body: { action: 'dismiss' | 'remove' | 'ban', note? } — applies to every open report on that thing. */
router.post('/community/reports/:kind/:id', requireAdmin, async (req, res) => {
  const { kind, id } = req.params;
  const action = String(req.body?.action || '');
  if (!['dismiss', 'remove', 'ban'].includes(action)) return res.status(400).json({ error: 'Choose dismiss, remove or ban.' });
  const any = await db.raw('SELECT target_user FROM reports WHERE target_kind = ? AND target_id = ? LIMIT 1', [kind, id]);
  if (!any) return res.status(404).json({ error: 'No reports for that.' });
  const t = Math.floor(Date.now() / 1000);
  if (action === 'remove' || action === 'ban') {
    if (kind === 'post') await db.raw(`UPDATE posts SET status = 'removed' WHERE id = ?`, [id]);
    if (kind === 'message') await db.raw('UPDATE messages SET removed_at = ? WHERE id = ?', [t, id]);
    if (kind === 'status') await db.raw('DELETE FROM statuses WHERE user_id = ?', [id]);
  }
  if (action === 'ban' && any.target_user) {
    await db.raw('UPDATE users SET banned_at = ?, banned_reason = ?, public_profile = 0 WHERE id = ?', [t, String(req.body?.note || 'Community rules').slice(0, 300), any.target_user]);
    await db.raw('DELETE FROM statuses WHERE user_id = ?', [any.target_user]);
    await db.raw(`UPDATE posts SET status = 'removed' WHERE user_id = ? AND status <> 'removed'`, [any.target_user]);
  }
  await db.raw(`UPDATE reports SET resolved_at = ?, action = ? WHERE target_kind = ? AND target_id = ? AND resolved_at IS NULL`,
    [t, action === 'dismiss' ? 'dismissed' : 'removed', kind, id]);
  res.json({ ok: true });
});

router.post('/community/users/:id/unban', requireAdmin, async (req, res) => {
  await db.raw('UPDATE users SET banned_at = NULL, banned_reason = NULL WHERE id = ?', [req.params.id]);
  res.json({ ok: true });
});

// ── Risk flags (docs/AML_RISK_POLICY.md) ───────────────────────────────────────
router.get('/risk/flags', requireAdmin, async (req, res) => {
  try {
    res.json(await risk.computeFlags());
  } catch (err) {
    console.error('[admin] risk flags failed:', err.message);
    res.status(500).json({ error: err.message });
  }
});

/** Body: { status: "cleared" | "escalated" | "reported", note, reviewer? } */
router.post('/risk/flags/:flagId/review', requireAdmin, async (req, res) => {
  try {
    await risk.review({ flagId: req.params.flagId, ...(req.body || {}) });
    res.json(await risk.computeFlags());
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// ── GET /admin/money ───────────────────────────────────────────────────────────
// Every trip holding money: what came in, what's owed to whoever
// is running it, and what's already been released.
router.get('/money', requireAdmin, async (req, res) => {
  try {
    const trips = await ledger.outstandingTrips();
    const totals = trips.reduce((t, x) => ({
      collected:   t.collected   + x.collected,
      paidOut:     t.paidOut     + x.paidOut,
      outstanding: t.outstanding + x.outstanding,
      karijeFee:   t.karijeFee   + (x.karijeFee || 0),
    }), { collected: 0, paidOut: 0, outstanding: 0, karijeFee: 0 });
    res.json({ trips, totals });
  } catch (err) {
    console.error('[admin] GET money failed:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// ── GET /admin/planned-trips ───────────────────────────────────────────────────
// Every trip planned from a Karije listing: who planned it, who's in, what's
// been paid, and the two switches admin controls (monthly payments, and the
// planner's Organiser view).
router.get('/planned-trips', requireAdmin, async (req, res) => {
  try {
    const rows = await db.rawAll(
      `SELECT t.id, t.title, t.destination, t.status, t.selected_date, t.plan, t.squad_size, t.created_at, t.monthly_off, t.user_id, t.agent_id,
              t.cancelled_at, t.cancel_reason, t.karije_runs,
              (SELECT COALESCE(SUM(o.amount),0) FROM payouts o WHERE o.trip_id = t.id AND o.status = 'paid') AS paid_out,
              (SELECT COUNT(*) FROM participants p WHERE p.trip_id = t.id AND p.refund_requested_at IS NOT NULL AND p.refunded_at IS NULL) AS refund_requests,
              u.email AS owner_email, u.name AS owner_name, u.organiser_tools, u.payout_bank_name, u.payout_account_no, u.payout_account_name,
              (SELECT COUNT(*) FROM participants p WHERE p.trip_id = t.id AND p.released_at IS NULL) AS joined,
              (SELECT COUNT(*) FROM participants p WHERE p.trip_id = t.id AND p.paid = 1) AS paid_count,
              (SELECT COALESCE(SUM(pp.amount),0) FROM participant_payments pp WHERE pp.trip_id = t.id) AS collected
         FROM trips t LEFT JOIN users u ON u.id = t.user_id
        WHERE t.status = 'curated' AND t.agent_id IS NULL AND t.deleted_at IS NULL
        ORDER BY t.created_at DESC LIMIT 300`);
    const fees = require('../services/fees');
    const feeMap = await fees.feesForOwners(rows.map((r) => fees.ownerKey(r)));
    res.json({ feePercent: fees.percent(), feeCap: fees.monthlyCap(), trips: rows.map((r) => {
      const plan = r.plan ? JSON.parse(r.plan) : null;
      const collected = Number(r.collected); const karijeFee = feeMap.get(r.id) || 0;
      const karijeRuns = !!r.karije_runs;
      const due = karijeRuns ? 0 : collected - karijeFee; const paidOut = Number(r.paid_out);
      return {
        karijeRuns,
        money: { collected, karijeFee: karijeRuns ? 0 : karijeFee, due, paidOut, outstanding: Math.max(0, due - paidOut), overpaid: Math.max(0, paidOut - due) },
        cancelled: r.cancelled_at ? { at: Number(r.cancelled_at), reason: r.cancel_reason || null } : null,
        refundRequests: Number(r.refund_requests),
        tripId: r.id, name: r.title || plan?.curated?.name || r.destination || 'Trip',
        kind: plan?.curated?.kind === 'event' ? 'event' : 'trip',
        date: r.selected_date || null, squadSize: Number(r.squad_size) || null, createdAt: Number(r.created_at),
        joined: Number(r.joined), paidCount: Number(r.paid_count), collected: Number(r.collected),
        monthlyOff: !!r.monthly_off,
        owner: r.user_id ? { id: r.user_id, email: r.owner_email || null, name: r.owner_name || null, organiserTools: true,
          payout: r.payout_account_no ? { bank: r.payout_bank_name || null, accountNumber: r.payout_account_no, accountName: r.payout_account_name || null } : null } : null,
      };
    }) });
  } catch (err) {
    console.error('[admin] GET planned-trips failed:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// ── PATCH /admin/planned-trips/:id   Body: { title?, squadSize?, selectedDate? }
// Admin can change any trip a user planned.
router.patch('/planned-trips/:id', requireAdmin, async (req, res) => {
  try {
    const trip = await db.trips.get(req.params.id);
    if (!trip || trip.deleted_at) return res.status(404).json({ error: 'Trip not found.' });
    const b = req.body || {}; const sets = []; const args = [];
    if (b.title !== undefined) {
      const t = String(b.title || '').trim().slice(0, 120);
      sets.push('title = ?'); args.push(t || null);
    }
    if (b.squadSize !== undefined) {
      const n = Math.round(Number(b.squadSize));
      if (!(n >= 1 && n <= 5000)) return res.status(400).json({ error: 'Group size must be between 1 and 5000.' });
      sets.push('squad_size = ?'); args.push(n);
      const plan = trip.plan ? JSON.parse(trip.plan) : null;
      if (plan?.cost_breakdown) {
        const pp = Number(plan.cost_breakdown.per_person) || 0;
        plan.cost_breakdown = { ...plan.cost_breakdown, total: pp * n, activities_total: pp * n };
        sets.push('plan = ?'); args.push(JSON.stringify(plan));
      }
    }
    if (b.selectedDate !== undefined) {
      const d = b.selectedDate ? String(b.selectedDate) : null;
      if (d && !/^\d{4}-\d{2}-\d{2}$/.test(d)) return res.status(400).json({ error: 'That date does not look right.' });
      sets.push('selected_date = ?'); args.push(d);
    }
    if (!sets.length) return res.status(400).json({ error: 'Nothing to change.' });
    await db.raw(`UPDATE trips SET ${sets.join(', ')} WHERE id = ?`, [...args, trip.id]);
    res.json({ ok: true });
  } catch (err) {
    console.error('[admin] PATCH planned trip failed:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// ── DELETE /admin/planned-trips/:id ─────────────────────────────────────────────
// Nobody ever paid: gone for good. Everyone paid was refunded: hidden, with
// the payment history kept. Money still held: refund first.
router.delete('/planned-trips/:id', requireAdmin, async (req, res) => {
  try {
    const trip = await db.trips.get(req.params.id);
    if (!trip || trip.deleted_at) return res.status(404).json({ error: 'Trip not found.' });
    const m = await db.raw(
      `SELECT COUNT(*) AS n, COALESCE(SUM(amount),0) AS held FROM participant_payments WHERE trip_id = ?`, [trip.id]);
    const held = Number(m?.held || 0);
    if (held > 0) {
      return res.status(409).json({ code: 'MONEY_HELD',
        error: `Karije still holds ₦${held.toLocaleString('en-NG')} for this trip. Refund everyone first (Cancel this trip, then Refund everyone who paid), then delete it.` });
    }
    if (Number(m?.n || 0) === 0) {
      await db.raw('DELETE FROM participants WHERE trip_id = ?', [trip.id]);
      await db.raw('DELETE FROM trips WHERE id = ?', [trip.id]);
      return res.json({ ok: true, removed: 'deleted' });
    }
    await db.raw('UPDATE trips SET deleted_at = unixepoch(), cancelled_at = COALESCE(cancelled_at, unixepoch()) WHERE id = ?', [trip.id]);
    res.json({ ok: true, removed: 'hidden' });
  } catch (err) {
    console.error('[admin] DELETE planned trip failed:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// ── GET /admin/trips/:id/people ────────────────────────────────────────────────
// Who's on a trip and who has paid.
router.get('/trips/:id/people', requireAdmin, async (req, res) => {
  try {
    const trip = await db.trips.get(req.params.id);
    if (!trip) return res.status(404).json({ error: 'Trip not found.' });
    res.json(await require('../services/tripPeople').forTrip(trip));
  } catch (err) {
    console.error('[admin] GET trip people failed:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// ── GET /admin/users ───────────────────────────────────────────────────────────
// Every account: who they are, what kind of account, and what they've done.
router.get('/users', requireAdmin, async (req, res) => {
  try {
    const rows = await db.rawAll(
      `SELECT u.id, u.email, u.name, u.phone, u.created_at, u.email_verified, u.organiser_tools, u.banned_at, u.last_seen_at,
              u.payout_bank_name, u.payout_account_no, u.payout_account_name,
              a.id AS agent_id, a.agency_name, a.verification_status,
              (SELECT COUNT(*) FROM trips t WHERE t.user_id = u.id) AS trips_planned,
              (SELECT COUNT(*) FROM participants p WHERE p.user_id = u.id AND p.released_at IS NULL) AS places,
              (SELECT COALESCE(SUM(pp.amount),0) FROM participant_payments pp JOIN participants p ON p.id = pp.participant_id WHERE p.user_id = u.id) AS paid_total
         FROM users u LEFT JOIN agents a ON a.user_id = u.id
        ORDER BY u.created_at DESC LIMIT 2000`);
    res.json({ users: rows.map((r) => ({
      id: r.id, email: r.email, name: r.name || null, phone: r.phone || null,
      createdAt: Number(r.created_at), lastSeenAt: r.last_seen_at ? Number(r.last_seen_at) : null,
      verified: !!r.email_verified,
      // Planning a trip makes someone an organiser.
      type: r.banned_at ? 'banned' : r.agent_id ? 'agency' : (Number(r.trips_planned) > 0 || r.organiser_tools) ? 'organiser' : 'traveller',
      organiserTools: Number(r.trips_planned) > 0 || !!r.organiser_tools,
      payout: r.payout_account_no ? { bank: r.payout_bank_name || null, accountNumber: r.payout_account_no, accountName: r.payout_account_name || null } : null,
      agency: r.agent_id ? { id: r.agent_id, name: r.agency_name, status: r.verification_status || null } : null,
      tripsPlanned: Number(r.trips_planned), places: Number(r.places), paidTotal: Number(r.paid_total),
    })) });
  } catch (err) {
    console.error('[admin] GET users failed:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// ── DELETE /admin/users/:id ────────────────────────────────────────────────────
router.delete('/users/:id', requireAdmin, async (req, res) => {
  try { res.json(await require('../services/accountDelete').deleteAccount(req.params.id)); }
  catch (err) {
    if (err.code && err.status) return res.status(err.status).json({ error: err.message, code: err.code });
    console.error('[admin] DELETE user failed:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// ── GET /admin/users/:id ───────────────────────────────────────────────────────
// One account's trips: the ones they planned, and the ones they joined.
router.get('/users/:id', requireAdmin, async (req, res) => {
  try {
    const u = await db.raw('SELECT id, email, name FROM users WHERE id = ?', [req.params.id]);
    if (!u) return res.status(404).json({ error: 'User not found.' });
    const nameOf = (t) => { try { return t.title || JSON.parse(t.plan || '{}')?.curated?.name || t.destination || 'Trip'; } catch { return t.destination || 'Trip'; } };
    const planned = await db.rawAll(
      `SELECT t.id, t.title, t.destination, t.plan, t.status, t.selected_date, t.squad_size, t.created_at,
              (SELECT COUNT(*) FROM participants p WHERE p.trip_id = t.id AND p.released_at IS NULL) AS joined,
              (SELECT COUNT(*) FROM participants p WHERE p.trip_id = t.id AND p.paid = 1) AS paid_count,
              (SELECT COALESCE(SUM(pp.amount),0) FROM participant_payments pp WHERE pp.trip_id = t.id) AS collected
         FROM trips t WHERE t.user_id = ? ORDER BY t.created_at DESC`, [u.id]);
    const joined = await db.rawAll(
      `SELECT p.trip_id, p.paid, p.gender, p.ticket_code, p.created_at, t.title, t.destination, t.plan, t.selected_date,
              (SELECT COALESCE(SUM(pp.amount),0) FROM participant_payments pp WHERE pp.participant_id = p.id) AS paid_amount
         FROM participants p JOIN trips t ON t.id = p.trip_id WHERE p.user_id = ? ORDER BY p.created_at DESC`, [u.id]);
    res.json({
      user: u,
      planned: planned.map((t) => ({ tripId: t.id, name: nameOf(t), status: t.status, date: t.selected_date || null, squadSize: Number(t.squad_size) || null,
        joined: Number(t.joined), paidCount: Number(t.paid_count), collected: Number(t.collected), createdAt: Number(t.created_at) })),
      joined: joined.map((p) => ({ tripId: p.trip_id, name: nameOf(p), date: p.selected_date || null, paid: !!p.paid, paidAmount: Number(p.paid_amount),
        gender: p.gender || null, ticketCode: p.ticket_code || null, joinedAt: Number(p.created_at) })),
    });
  } catch (err) {
    console.error('[admin] GET user failed:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// ── POST /admin/trips/:id/monthly   Body: { off: boolean } ─────────────────────
router.post('/trips/:id/monthly', requireAdmin, async (req, res) => {
  try {
    const n = await db.exec('UPDATE trips SET monthly_off = ? WHERE id = ?', [req.body?.off ? 1 : 0, req.params.id]);
    if (!n) return res.status(404).json({ error: 'Trip not found.' });
    res.json({ ok: true, monthlyOff: !!req.body?.off });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── POST /admin/users/:id/organiser   Body: { on: boolean } ────────────────────
router.post('/users/:id/organiser', requireAdmin, async (req, res) => {
  try {
    const n = await db.exec('UPDATE users SET organiser_tools = ? WHERE id = ?', [req.body?.on ? 1 : 0, req.params.id]);
    if (!n) return res.status(404).json({ error: 'User not found.' });
    res.json({ ok: true, organiserTools: !!req.body?.on });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── GET /admin/money/:tripId ───────────────────────────────────────────────────
// One trip's position, plus every payout recorded against it.
router.get('/money/:tripId', requireAdmin, async (req, res) => {
  try {
    const position = await ledger.forTrip(req.params.tripId);
    if (!position) return res.status(404).json({ error: 'Trip not found.' });
    const payouts = await db.rawAll(
      `SELECT id, amount, note, status, reference, created_at, paid_at
         FROM payouts WHERE trip_id = ? ORDER BY created_at DESC`,
      [req.params.tripId]
    );
    res.json({ ...position, payouts });
  } catch (err) {
    console.error('[admin] GET money/:tripId failed:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// ── POST /admin/money/:tripId/payout ───────────────────────────────────────────
// Record money released to the trip's organiser. Payouts are made by bank
// transfer and recorded here — deliberately not automated, so nothing leaves
// an account without a person deciding it should.
router.post('/money/:tripId/payout', requireAdmin, async (req, res) => {
  try {
    const amount = Math.round(Number(req.body?.amount) || 0);
    if (amount <= 0) return res.status(400).json({ error: 'Enter an amount greater than zero.' });

    const position = await ledger.forTrip(req.params.tripId);
    if (!position) return res.status(404).json({ error: 'Trip not found.' });
    const tripRow = await db.trips.get(req.params.tripId);
    if (tripRow?.karije_runs) return res.status(409).json({ error: 'Karije runs this trip, so nobody is paid out for it.' });
    // Guard against releasing more than the squad actually paid in.
    if (amount > position.outstanding) {
      return res.status(400).json({
        error: `That's more than is owed. Outstanding is ₦${position.outstanding.toLocaleString()}.`,
      });
    }

    const id = `po_${crypto.randomBytes(8).toString('hex')}`;
    await db.raw(
      `INSERT INTO payouts (id, trip_id, amount, note, status, reference, paid_at)
       VALUES (?, ?, ?, ?, 'paid', ?, unixepoch())`,
      [id, req.params.tripId, amount, req.body?.note || null, req.body?.reference || null]
    );

    const newPosition = await ledger.forTrip(req.params.tripId);

    // A trip someone planned and runs: tell them the money is on its way.
    await require('../services/paymentAlerts').payoutSent({
      trip: await db.trips.get(req.params.tripId), amount, position: newPosition, reference: req.body?.reference,
    }).catch((err) => console.warn('[admin] payout email failed:', err.message));

    // Tell every paid traveller once the balance actually clears to zero —
    // not on a partial/staged release (e.g. a bus deposit before the trip
    // is even full), only when the agency has been paid in full.
    if (newPosition && newPosition.outstanding === 0) {
      const trip = await db.trips.get(req.params.tripId);
      const agent = trip?.agent_id ? await db.agents.getById(trip.agent_id) : null;
      const tripName = trip?.title || trip?.destination || 'your trip';
      const paidTravellers = await db.rawAll(
        `SELECT name, email FROM participants WHERE trip_id = ? AND paid = 1 AND email IS NOT NULL`,
        [req.params.tripId]
      );
      for (const t of paidTravellers) {
        sendPayoutReleasedEmail({
          to: t.email, name: t.name, tripName,
          agencyName: agent?.agency_name || 'the organiser',
        }).catch((err) => console.warn('[admin] payout-released email failed:', err.message));
      }
    }

    res.json({ ok: true, payoutId: id, position: newPosition });
  } catch (err) {
    console.error('[admin] POST payout failed:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// ── Refunds and cancellations ──────────────────────────────────────────────────
// Money goes back through Paystack to the card or account each payment came
// from. force=true refunds even when Karije has already paid the organiser
// more than it still holds for the trip.
function refundErr(res, err, where) {
  if (err.code && err.status) return res.status(err.status).json({ error: err.message, code: err.code, holding: err.holding, amount: err.amount });
  console.error(where, err.message);
  return res.status(500).json({ error: err.message });
}

router.post('/participants/:id/refund', requireAdmin, async (req, res) => {
  try { res.json(await require('../services/refunds').refundParticipant(req.params.id, { force: !!req.body?.force })); }
  catch (err) { refundErr(res, err, '[admin] refund failed:'); }
});

router.post('/trips/:id/refund-all', requireAdmin, async (req, res) => {
  try { res.json(await require('../services/refunds').refundAll(req.params.id, { force: !!req.body?.force, onlyRequested: !!req.body?.onlyRequested })); }
  catch (err) { refundErr(res, err, '[admin] refund-all failed:'); }
});

router.post('/trips/:id/cancel', requireAdmin, async (req, res) => {
  try {
    const trip = await db.trips.get(req.params.id);
    if (!trip) return res.status(404).json({ error: 'Trip not found.' });
    res.json(await require('../services/refunds').cancelTrip(trip, { reason: req.body?.reason, by: 'admin' }));
  } catch (err) { refundErr(res, err, '[admin] cancel failed:'); }
});

// ── PUT /admin/money/:tripId/account ───────────────────────────────────────────
// Where this trip's payouts should go.
router.put('/money/:tripId/account', requireAdmin, async (req, res) => {
  try {
    const { bankCode, accountNo, accountName } = req.body || {};
    await db.raw(
      `UPDATE trips SET payout_bank_code=?, payout_account_no=?, payout_account_name=? WHERE id=?`,
      [bankCode || null, accountNo || null, accountName || null, req.params.tripId]
    );
    res.json({ ok: true });
  } catch (err) {
    console.error('[admin] PUT payout account failed:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// ── Agencies (verified onboarding) ──────────────────────────────────────────────
//
// Self-signup exists (/pro/login?mode=signup) but requires the agency's own
// email to click a verification link before it can log in at all — no good
// when the plan is "I create the account and hand over the login." These
// routes create a working, pre-verified login directly, and record the KYC
// outcome (NIN + a photo of their ID or passport, plus business registration
// documentation) that gates whether their trips can show up publicly.
//
// An agency's trips only surface in /api/listings once verification_status
// is 'verified' — see that route. Nothing here disables their dashboard;
// they can still build trips and share the link while pending, it just
// won't appear in the public catalog yet.

// GET /admin/agents — every agency, newest first.
router.get('/agents', requireAdmin, async (req, res) => {
  try {
    const rows = await db.agents.list();
    res.json({ agents: rows });
  } catch (err) {
    console.error('[admin] GET agents failed:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// GET /admin/agents/:id — one agency's full record.
router.get('/agents/:id', requireAdmin, async (req, res) => {
  try {
    const agent = await db.agents.getById(req.params.id);
    if (!agent) return res.status(404).json({ error: 'Agency not found.' });
    res.json({ agent });
  } catch (err) {
    console.error('[admin] GET agents/:id failed:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// POST /admin/agents — create the login and the agency profile together.
// Returns the password once, in the response, so it can be handed to the
// agency directly — it is never retrievable again after this (only its hash
// is stored), same as any other account.
router.post('/agents', requireAdmin, async (req, res) => {
  try {
    const { email, password, agencyName, phone, waNumber, tagline, color } = req.body || {};

    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: 'A valid email address is required.' });
    }
    if (!password || password.length < 8) {
      return res.status(400).json({ error: 'Password must be at least 8 characters.' });
    }
    if (!agencyName || !agencyName.trim()) {
      return res.status(400).json({ error: 'Agency name is required.' });
    }
    if (!phone || phone.trim().length < 5) {
      return res.status(400).json({ error: 'A valid phone number is required.' });
    }

    const emailNorm = email.trim().toLowerCase();
    const existing  = await db.raw('SELECT id FROM users WHERE email = ?', [emailNorm]);
    if (existing) {
      return res.status(409).json({ error: 'An account already exists for this email.' });
    }

    const cleanPhone = phone.trim().replace(/\s+/g, '');
    const uid        = `ep_${crypto.randomBytes(12).toString('hex')}`;
    const passwordHash = await hashPassword(password);

    // Pre-verified — no email click needed, this login works immediately.
    await db.raw(
      `INSERT INTO users (id, email, name, photo_url, password_hash, email_verified)
       VALUES (?, ?, NULL, NULL, ?, 1)`,
      [uid, emailNorm, passwordHash]
    );

    const agentId = `agent_${cleanPhone}`;
    await db.agents.upsert({
      id:          agentId,
      phone:       cleanPhone,
      agency_name: agencyName.trim(),
      wa_number:   waNumber?.trim()?.replace(/\s+/g, '') || cleanPhone,
      color:       typeof color === 'string' && color ? color : '#0B0B0B',
      tagline:     typeof tagline === 'string' ? tagline.trim() : '',
    });
    await db.agents.linkToUser({ phone: cleanPhone, user_id: uid, email: emailNorm });

    const agent = await db.agents.getById(agentId);
    res.json({ ok: true, agent, credentials: { email: emailNorm, password } });
  } catch (err) {
    console.error('[admin] POST agents failed:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// PUT /admin/agents/:id/verification — record the KYC outcome. Documents are
// uploaded separately (POST .../documents/:kind) since they're binary;
// this route only ever carries JSON.
router.put('/agents/:id/verification', requireAdmin, async (req, res) => {
  try {
    const { status, nin, socialLinks } = req.body || {};
    if (!['pending', 'verified', 'rejected'].includes(status)) {
      return res.status(400).json({ error: "status must be 'pending', 'verified' or 'rejected'." });
    }
    const agent = await db.agents.getById(req.params.id);
    if (!agent) return res.status(404).json({ error: 'Agency not found.' });

    await db.agents.updateVerification({
      id: req.params.id,
      status,
      nin: typeof nin === 'string' ? nin.trim() : null,
      socialLinks: socialLinks && typeof socialLinks === 'object' ? JSON.stringify(socialLinks) : null,
    });
    res.json({ ok: true, agent: await db.agents.getById(req.params.id) });
  } catch (err) {
    console.error('[admin] PUT agents verification failed:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// PUT /admin/agents/:id/subscription — the grandfather-clause lever. Every
// currently-onboarded agency lands on 'exempt' by default (never billed);
// this is how you flip one to 'active' when it's time to actually start
// charging them, or manually reset a 'suspended' one back after they've
// sorted their card out. Never sets subscription_next_charge_at itself —
// that only ever comes from a real successful card-capture charge, so
// flipping to 'active' here doesn't start billing on its own; the agency
// still has to complete their own "Add billing" flow.
router.put('/agents/:id/subscription', requireAdmin, async (req, res) => {
  try {
    const { status } = req.body || {};
    if (!['exempt', 'active', 'past_due', 'suspended'].includes(status)) {
      return res.status(400).json({ error: "status must be 'exempt', 'active', 'past_due' or 'suspended'." });
    }
    const agent = await db.agents.getById(req.params.id);
    if (!agent) return res.status(404).json({ error: 'Agency not found.' });

    await db.agents.setSubscriptionStatus({ id: req.params.id, status });
    res.json({ ok: true, agent: await db.agents.getById(req.params.id) });
  } catch (err) {
    console.error('[admin] PUT agents subscription failed:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// POST /admin/agents/:id/documents/:kind — kind is 'id' or 'business'.
// Same raw-upload shape as /admin/trip-images, but stored under a field that
// is never exposed through the public /api/trip-image/:id route — see
// GET /admin/agent-document/:id below.
router.post(
  '/agents/:id/documents/:kind',
  requireAdmin,
  express.raw({ type: ALLOWED_MIME, limit: MAX_IMAGE_BYTES }),
  async (req, res) => {
    try {
      const { id, kind } = req.params;
      if (!['id', 'business'].includes(kind)) {
        return res.status(400).json({ error: "kind must be 'id' or 'business'." });
      }
      const agent = await db.agents.getById(id);
      if (!agent) return res.status(404).json({ error: 'Agency not found.' });

      const mime = (req.headers['content-type'] || '').split(';')[0].trim();
      if (!ALLOWED_MIME.includes(mime)) {
        return res.status(415).json({ error: 'Upload a JPEG, PNG or WebP image.' });
      }
      if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
        return res.status(400).json({ error: 'No image data received.' });
      }

      const imageId = `doc_${crypto.randomBytes(12).toString('hex')}`;
      await db.tripImages.insert({ id: imageId, mime, bytes: req.body });
      await db.agents.updateVerification({
        id,
        status: agent.verification_status || 'pending',
        idDocumentImageId:  kind === 'id'       ? imageId : null,
        businessDocImageId: kind === 'business' ? imageId : null,
      });

      res.json({ ok: true, imageId });
    } catch (err) {
      console.error('[admin] POST agent document failed:', err.message);
      res.status(500).json({ error: err.message });
    }
  }
);

// GET /admin/agent-document/:id — serves a stored KYC image. Admin-key-gated,
// deliberately separate from the public, unauthenticated /api/trip-image/:id
// route: an ID or passport photo is not meant to be fetchable by anyone who
// guesses the id.
router.get('/agent-document/:id', requireAdmin, async (req, res) => {
  try {
    const img = await db.tripImages.get(req.params.id);
    if (!img) return res.status(404).json({ error: 'Not found.' });
    res.set({ 'Content-Type': img.mime, 'Cache-Control': 'private, no-store' });
    res.send(Buffer.isBuffer(img.bytes) ? img.bytes : Buffer.from(img.bytes));
  } catch (err) {
    console.error('[admin] GET agent-document failed:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// ── GET /admin/experiences ─────────────────────────────────────────────────────
router.get('/experiences', requireAdmin, async (req, res) => {
  try {
    const { state } = req.query;
    const rows = state
      ? await db.rawAll('SELECT * FROM experiences WHERE state = ? ORDER BY sort_order, created_at', [state])
      : await db.rawAll('SELECT * FROM experiences ORDER BY state, sort_order, created_at');
    res.json({ experiences: rows.map(db.parseExpRow) });
  } catch (err) {
    console.error('[admin] GET experiences failed:', err.message);
    res.status(500).json({ error: err.message });
  }
});

/** "Different prices for men and women" needs both prices. */
function genderPricingError(b) {
  if (!b || !b.genderPricing) return null;
  if (!(Number(b.priceMale) > 0) || !(Number(b.priceFemale) > 0)) return 'Enter both the men\'s and the women\'s price, or untick "Different prices for men and women".';
  return null;
}

// ── POST /admin/experiences ────────────────────────────────────────────────────
router.post('/experiences', requireAdmin, async (req, res) => {
  try {
    const body = req.body || {};
    const gErr = genderPricingError(body);
    if (gErr) return res.status(400).json({ error: gErr });
    const id   = body.id || `exp_${crypto.randomBytes(6).toString('hex')}`;
    const exp  = { id, ...body };
    const created = await db.experiences.upsert(exp);
    res.json({ ok: true, experience: created });
  } catch (err) {
    console.error('[admin] POST experience failed:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// ── PUT /admin/experiences/:id ─────────────────────────────────────────────────
router.put('/experiences/:id', requireAdmin, async (req, res) => {
  try {
    const gErr = genderPricingError(req.body);
    if (gErr) return res.status(400).json({ error: gErr });
    const exp = { id: req.params.id, ...req.body };
    const updated = await db.experiences.upsert(exp);
    res.json({ ok: true, experience: updated });
  } catch (err) {
    console.error('[admin] PUT experience failed:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// ── DELETE /admin/experiences/:id ──────────────────────────────────────────────
router.delete('/experiences/:id', requireAdmin, async (req, res) => {
  try {
    await db.raw('DELETE FROM experiences WHERE id = ?', [req.params.id]);
    res.json({ ok: true });
  } catch (err) {
    console.error('[admin] DELETE experience failed:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// ── POST /admin/seed — re-seed Lagos defaults (idempotent INSERT OR IGNORE) ─────
router.post('/seed', requireAdmin, async (req, res) => {
  try {
    let count = 0;
    for (const exp of LAGOS_EXPERIENCES_SEED) {
      await db.raw(
        `INSERT OR IGNORE INTO experiences
         (id, name, tagline, description, price_per_person_per_day, max_days, category,
          location, image_id, color_fallback, included, schedule, schedule_overrides,
          highlights, group_min, group_max, notes, state)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [
          exp.id, exp.name, exp.tagline, exp.description,
          exp.pricePerPersonPerDay, exp.maxDays, exp.category, exp.location,
          exp.imageId, exp.colorFallback,
          JSON.stringify(exp.included            || []),
          JSON.stringify(exp.schedule            || []),
          JSON.stringify(exp.scheduleOverrides   || {}),
          JSON.stringify(exp.highlights          || []),
          exp.groupMin, exp.groupMax, exp.notes || null, 'Lagos',
        ]
      );
      count++;
    }
    res.json({ ok: true, seeded: count });
  } catch (err) {
    console.error('[admin] seed failed:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// ── GET /admin/nightlife ────────────────────────────────────────────────────────
router.get('/nightlife', requireAdmin, async (req, res) => {
  try {
    const { state } = req.query;
    const venues = await db.nightlifeVenues.list({ state: state || null, all: true });
    res.json({ venues });
  } catch (err) {
    console.error('[admin] GET nightlife failed:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// ── POST /admin/nightlife ───────────────────────────────────────────────────────
router.post('/nightlife', requireAdmin, async (req, res) => {
  try {
    const body = req.body || {};
    const id = body.id || `night_${crypto.randomBytes(6).toString('hex')}`;
    const gErr = genderPricingError(body);
    if (gErr) return res.status(400).json({ error: gErr });
    const venue = await db.nightlifeVenues.upsert({ id, ...body });
    res.json({ ok: true, venue });
  } catch (err) {
    console.error('[admin] POST nightlife failed:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// ── PUT /admin/nightlife/:id ─────────────────────────────────────────────────────
router.put('/nightlife/:id', requireAdmin, async (req, res) => {
  try {
    const gErr = genderPricingError(req.body);
    if (gErr) return res.status(400).json({ error: gErr });
    const venue = await db.nightlifeVenues.upsert({ id: req.params.id, ...req.body });
    res.json({ ok: true, venue });
  } catch (err) {
    console.error('[admin] PUT nightlife failed:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// ── DELETE /admin/nightlife/:id ──────────────────────────────────────────────────
router.delete('/nightlife/:id', requireAdmin, async (req, res) => {
  try {
    await db.nightlifeVenues.remove(req.params.id);
    res.json({ ok: true });
  } catch (err) {
    console.error('[admin] DELETE nightlife failed:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// ── GET /admin/events ────────────────────────────────────────────────────────────
router.get('/events', requireAdmin, async (req, res) => {
  try {
    const { state } = req.query;
    const events = await db.events.list({ state: state || null, all: true });
    res.json({ events });
  } catch (err) {
    console.error('[admin] GET events failed:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// ── POST /admin/events ────────────────────────────────────────────────────────────
router.post('/events', requireAdmin, async (req, res) => {
  try {
    const body = req.body || {};
    const id = body.id || `evt_${crypto.randomBytes(6).toString('hex')}`;
    const gErr = genderPricingError(body);
    if (gErr) return res.status(400).json({ error: gErr });
    const event = await db.events.upsert({ id, ...body });
    res.json({ ok: true, event });
  } catch (err) {
    console.error('[admin] POST event failed:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// ── PUT /admin/events/:id ──────────────────────────────────────────────────────────
router.put('/events/:id', requireAdmin, async (req, res) => {
  try {
    const gErr = genderPricingError(req.body);
    if (gErr) return res.status(400).json({ error: gErr });
    const event = await db.events.upsert({ id: req.params.id, ...req.body });
    res.json({ ok: true, event });
  } catch (err) {
    console.error('[admin] PUT event failed:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// ── DELETE /admin/events/:id ─────────────────────────────────────────────────────────
router.delete('/events/:id', requireAdmin, async (req, res) => {
  try {
    await db.events.remove(req.params.id);
    res.json({ ok: true });
  } catch (err) {
    console.error('[admin] DELETE event failed:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// ── GET /admin/events/:id/registrations ──────────────────────────────────────────────
// WhatsApp numbers captured on the standalone event page's "notify me" form —
// stored in the generic waitlist table under source `event:<id>`.
router.get('/events/:id/registrations', requireAdmin, async (req, res) => {
  try {
    const registrations = await db.waitlist.list({ source: `event:${req.params.id}` });
    res.json({ registrations });
  } catch (err) {
    console.error('[admin] GET event registrations failed:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// ── Ready-made trips ───────────────────────────────────────────────────────────

/** Slugify a trip name into a stable, URL-safe id. */
function slugify(name) {
  return String(name || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}

// ── Attractions (the price table the AI planner quotes from) ───────────────────

// ── GET /admin/attractions/states ──────────────────────────────────────────────
// Coverage overview: how many rows per state, and how many still have no price.
// Declared before /attractions/:id-style routes so "states" is never read as an id.
router.get('/attractions/states', requireAdmin, async (req, res) => {
  try {
    res.json({ states: await db.attractions.stateCounts() });
  } catch (err) {
    console.error('[admin] GET attraction states failed:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// A PhotoField's value is a full `/api/trip-image/<id>` path (or an absolute
// URL, or empty) — the attractions column stores the bare blob id, so strip
// the known prefix rather than double it up in the exposed imageUrl.
function toImageId(value) {
  if (!value) return null;
  const m = /\/api\/trip-image\/(.+)$/.exec(value);
  return m ? m[1] : value;
}
function withImageUrl(a) {
  return { ...a, imageUrl: a.image_id ? `/api/trip-image/${a.image_id}` : null };
}

// ── GET /admin/attractions?state=Lagos ─────────────────────────────────────────
router.get('/attractions', requireAdmin, async (req, res) => {
  try {
    const { state } = req.query;
    if (!state) return res.status(400).json({ error: 'A state query param is required.' });
    const rows = await db.attractions.byState(state);
    res.json({ attractions: rows.map(withImageUrl) });
  } catch (err) {
    console.error('[admin] GET attractions failed:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// ── POST /admin/attractions ────────────────────────────────────────────────────
router.post('/attractions', requireAdmin, async (req, res) => {
  try {
    const {
      state, name, fee_min = 0, fee_max = 0, fee_note = null,
      imageUrl, address = null, phone = null, google_maps_link = null,
      description = null, source_url = null,
    } = req.body || {};
    if (!state || !name) return res.status(400).json({ error: 'state and name are required.' });

    const attraction = await db.attractions.upsert({
      state, name, fee_min, fee_max, fee_note,
      image_id: toImageId(imageUrl), address, phone, google_maps_link, description, source_url,
    });
    res.json({ ok: true, attraction: withImageUrl(attraction) });
  } catch (err) {
    // UNIQUE(state, name) — surface the clash rather than a raw SQLite error
    if (/UNIQUE/i.test(err.message)) {
      return res.status(409).json({ error: 'That attraction already exists in this state.' });
    }
    console.error('[admin] POST attraction failed:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// ── PUT /admin/attractions/:id ─────────────────────────────────────────────────
router.put('/attractions/:id', requireAdmin, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const existing = await db.attractions.get(id);
    if (!existing) return res.status(404).json({ error: 'Attraction not found.' });

    const attraction = await db.attractions.upsert({
      id,
      state:    req.body.state    ?? existing.state,
      name:     req.body.name     ?? existing.name,
      fee_min:  req.body.fee_min  ?? existing.fee_min,
      fee_max:  req.body.fee_max  ?? existing.fee_max,
      fee_note: req.body.fee_note ?? existing.fee_note,
      image_id:         req.body.imageUrl !== undefined ? toImageId(req.body.imageUrl) : existing.image_id,
      address:          req.body.address          ?? existing.address,
      phone:            req.body.phone            ?? existing.phone,
      google_maps_link: req.body.google_maps_link ?? existing.google_maps_link,
      description:      req.body.description      ?? existing.description,
      source_url:       req.body.source_url       ?? existing.source_url,
    });
    res.json({ ok: true, attraction: withImageUrl(attraction) });
  } catch (err) {
    if (/UNIQUE/i.test(err.message)) {
      return res.status(409).json({ error: 'Another attraction in this state already has that name.' });
    }
    console.error('[admin] PUT attraction failed:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// ── DELETE /admin/attractions/:id ──────────────────────────────────────────────
router.delete('/attractions/:id', requireAdmin, async (req, res) => {
  try {
    await db.attractions.remove(Number(req.params.id));
    res.json({ ok: true });
  } catch (err) {
    console.error('[admin] DELETE attraction failed:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// ── Flight requests ──────────────────────────────────────────────────────────
// Travellers ask for a flight; Karije prices it with its ticketing partner
// and records the price here. Booking the ticket itself happens outside
// Karije until a flight supplier is connected.
router.get('/flights', requireAdmin, async (_req, res) => {
  const rows = await db.rawAll(
    `SELECT f.*, u.email, u.name FROM flight_requests f LEFT JOIN users u ON u.id = f.user_id ORDER BY f.created_at DESC LIMIT 200`);
  res.json({ requests: rows });
});

router.post('/flights/:id/quote', requireAdmin, async (req, res) => {
  const quote = Math.round(Number(req.body?.quote));
  if (!(quote > 0)) return res.status(400).json({ error: 'Enter the price in naira.' });
  const note = String(req.body?.note || '').slice(0, 300) || null;
  const n = await db.exec(`UPDATE flight_requests SET quote = ?, quote_note = ?, status = 'quoted' WHERE id = ?`, [quote, note, req.params.id]);
  if (!n) return res.status(404).json({ error: 'Not found.' });
  res.json({ ok: true });
});

module.exports = { router };
