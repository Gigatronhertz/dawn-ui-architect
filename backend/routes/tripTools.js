/**
 * Planning a trip together, and the things around it. Mounted at /api.
 *
 * Who is "on" a trip: its creator (signed-in owner, owner key, or the agency
 * running it) and every traveller with a place. A traveller is recognised by
 * their account, or by the place id their browser kept when they joined
 * (header x-participant); the creator by account or header x-owner-key.
 *
 *   GET  /trips/:tripId/together               — me, members, roles, polls, costs, comments, plan version
 *   PUT  /trips/:tripId/roles                  — owner: make someone an editor or a viewer
 *   PUT  /trips/:tripId/plan                   — editor: save the days (409 if someone saved first)
 *   PUT  /trips/:tripId/currency               — owner: the currency the squad thinks in
 *   POST /trips/:tripId/polls                  — editor: ask the group (dates, places, hotels, activities)
 *   POST /trips/:tripId/polls/:pollId/vote     — anyone on the trip
 *   POST /trips/:tripId/polls/:pollId/close    — editor; a dates poll can set the trip's date
 *   POST /trips/:tripId/expenses               — anyone: "I paid for fuel, split it four ways"
 *   DELETE /trips/:tripId/expenses/:id         — whoever added it, or the owner
 *   POST /trips/:tripId/settle                 — record a settle-up payment between two people
 *   POST /trips/:tripId/comments               — comment on the trip or one stop
 *   DELETE /trips/:tripId/comments/:id         — the writer, or the owner
 *
 *   GET  /reviews?kind=&id=                    — ratings for a Karije trip, an agency or a trip
 *   GET  /reviews/summary?kind=&ids=a,b        — average and count for several
 *   POST /reviews                              — only someone who went on it, after it happened
 *
 *   POST /book                                 — book a Karije experience now (Paystack)
 *   GET  /bookings/:reference                  — check payment, confirm, return the booking
 *
 *   GET/POST /wallet, PUT/DELETE /wallet/:id   — my bookings and travel papers
 *   POST /wallet/:id/file, GET /wallet/:id/file
 *   POST /wallet/parse                         — read a pasted confirmation email
 *
 *   GET/POST /pro/discounts, DELETE /pro/discounts/:id
 *   POST /public/plan/:tripId/discount         — a traveller applies a code before paying
 *   PUT  /pro/trips/:tripId/form               — the questions travellers answer on joining
 *   GET  /pro/trips/:tripId/answers
 *   POST /public/plan/:tripId/participant/:participantId/answers
 *
 *   GET/POST /flights/requests                 — ask Karije to find and price a flight
 *   GET  /currencies
 */
const { Router, raw } = require('express');
const crypto = require('crypto');
const db = require('../db/client');
const { requireAuth, optionalAuth } = require('../middleware/auth');
const { limit } = require('../services/rateLimit');
const ownership = require('../services/ownership');
const collection = require('../services/collection');
const currency = require('../services/currency');
const paystack = require('../services/paystack');
const { isPast, todayLagos } = require('../services/dates');

const router = Router();
const uuid = () => crypto.randomUUID();
const clean = (v, n = 200) => String(v ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n);
const parse = (s, d = null) => { try { return s ? JSON.parse(s) : d; } catch { return d; } };
const frontend = () => (process.env.FRONTEND_URL || 'https://karije.com').replace(/\/$/, '');
const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));
const SHAREABLE = ['awaiting_group', 'curated', 'custom', 'completed'];

// ── Who is asking ───────────────────────────────────────────────────────────

async function agencyOwns(trip, user) {
  if (!trip.agent_id || !user) return false;
  const a = await db.raw('SELECT user_id FROM agents WHERE id = ?', [trip.agent_id]);
  return !!a && a.user_id === user.uid;
}

/** { key, name, role } for the caller on this trip, or null if they're not on it. */
async function whoIs(req, trip) {
  const user = req.user || null;
  if (ownership.isCreator(trip, { user, ownerKey: req.headers['x-owner-key'] }) || await agencyOwns(trip, user)) {
    return { key: 'owner', name: user?.name || 'Organiser', role: 'owner' };
  }
  let p = null;
  if (user) {
    p = await db.raw(
      'SELECT id, name FROM participants WHERE trip_id = ? AND user_id = ? AND released_at IS NULL ORDER BY created_at DESC LIMIT 1',
      [trip.id, user.uid]);
  }
  const pid = clean(req.headers['x-participant'], 80);
  if (!p && pid) {
    p = await db.raw('SELECT id, name FROM participants WHERE id = ? AND trip_id = ? AND released_at IS NULL', [pid, trip.id]);
  }
  if (!p) return null;
  const key = `p:${p.id}`;
  const r = await db.raw('SELECT role FROM trip_roles WHERE trip_id = ? AND member_key = ?', [trip.id, key]);
  return { key, name: p.name || 'Traveller', role: r?.role === 'editor' ? 'editor' : 'viewer' };
}

async function members(trip) {
  const ps = await db.rawAll(
    'SELECT id, name FROM participants WHERE trip_id = ? AND released_at IS NULL ORDER BY created_at ASC', [trip.id]);
  const roles = new Map((await db.rawAll('SELECT member_key, role FROM trip_roles WHERE trip_id = ?', [trip.id]))
    .map((r) => [r.member_key, r.role]));
  let ownerName = 'Organiser';
  if (trip.agent_id) {
    const a = await db.raw('SELECT agency_name FROM agents WHERE id = ?', [trip.agent_id]);
    if (a?.agency_name) ownerName = a.agency_name;
  } else if (trip.user_id) {
    const u = await db.raw('SELECT name FROM users WHERE id = ?', [trip.user_id]);
    if (u?.name) ownerName = u.name;
  }
  return [
    { key: 'owner', name: ownerName, role: 'owner' },
    ...ps.map((p) => ({ key: `p:${p.id}`, name: p.name || 'Traveller', role: roles.get(`p:${p.id}`) === 'editor' ? 'editor' : 'viewer' })),
  ];
}

/** Load the trip and the caller; answers 404/403 itself and returns null. */
async function onTrip(req, res, { need = 'member' } = {}) {
  const trip = await db.trips.get(req.params.tripId);
  if (!trip) { res.status(404).json({ error: 'Trip not found.' }); return null; }
  const me = await whoIs(req, trip);
  if (!me) { res.status(403).json({ error: 'Join this trip to plan it with the group.', code: 'NOT_ON_TRIP' }); return null; }
  if (need === 'editor' && me.role === 'viewer') { res.status(403).json({ error: 'Only the organiser and editors can change this.' }); return null; }
  if (need === 'owner' && me.role !== 'owner') { res.status(403).json({ error: 'Only the organiser can change this.' }); return null; }
  return { trip, me };
}

// ── Polls ───────────────────────────────────────────────────────────────────

const POLL_KINDS = ['dates', 'places', 'hotels', 'activities', 'other'];

async function pollsFor(trip, me) {
  const polls = await db.rawAll('SELECT * FROM trip_polls WHERE trip_id = ? ORDER BY created_at DESC', [trip.id]);
  if (!polls.length) return [];
  const votes = await db.rawAll(
    `SELECT poll_id, member_key, option_idx FROM trip_poll_votes WHERE poll_id IN (${polls.map(() => '?').join(',')})`,
    polls.map((p) => p.id));
  return polls.map((p) => {
    const options = parse(p.options, []);
    const mine = votes.filter((v) => v.poll_id === p.id);
    const counts = options.map((_, i) => mine.filter((v) => Number(v.option_idx) === i).length);
    return {
      id: p.id, kind: p.kind, question: p.question, options, counts,
      total: mine.length,
      myVote: (() => { const v = mine.find((x) => x.member_key === me.key); return v ? Number(v.option_idx) : null; })(),
      closed: !!p.closed_at, winner: p.winner === null || p.winner === undefined ? null : Number(p.winner),
      createdBy: p.created_by, createdAt: Number(p.created_at),
    };
  });
}

// ── Costs during the trip ───────────────────────────────────────────────────

/** Who is owed and who owes, in the trip's currency, and the fewest payments to settle. */
function balancesFor(expenses, people) {
  const bal = new Map(people.map((m) => [m.key, 0]));
  for (const e of expenses) {
    const among = parse(e.split_among, []).filter((k) => bal.has(k));
    if (!among.length || !bal.has(e.paid_by)) continue;
    const amt = Number(e.amount_trip);
    bal.set(e.paid_by, bal.get(e.paid_by) + amt);
    const share = Math.floor(amt / among.length);
    let rest = amt - share * among.length;
    for (const k of among) {
      const extra = rest > 0 ? 1 : 0; rest -= extra;
      bal.set(k, bal.get(k) - share - extra);
    }
  }
  const creditors = [...bal].filter(([, v]) => v > 0).map(([k, v]) => ({ k, v })).sort((a, b) => b.v - a.v);
  const debtors = [...bal].filter(([, v]) => v < 0).map(([k, v]) => ({ k, v: -v })).sort((a, b) => b.v - a.v);
  const transfers = [];
  let i = 0, j = 0;
  while (i < debtors.length && j < creditors.length) {
    const amt = Math.min(debtors[i].v, creditors[j].v);
    if (amt > 0) transfers.push({ from: debtors[i].k, to: creditors[j].k, amount: amt });
    debtors[i].v -= amt; creditors[j].v -= amt;
    if (debtors[i].v === 0) i++;
    if (creditors[j].v === 0) j++;
  }
  return { balances: Object.fromEntries(bal), transfers };
}

async function costsFor(trip, people) {
  const rows = await db.rawAll('SELECT * FROM trip_expenses WHERE trip_id = ? ORDER BY created_at DESC', [trip.id]);
  const { balances, transfers } = balancesFor(rows, people);
  const spent = rows.filter((r) => r.kind === 'expense').reduce((s, r) => s + Number(r.amount_trip), 0);
  return {
    items: rows.map((r) => ({
      id: r.id, kind: r.kind, description: r.description, amount: Number(r.amount), currency: r.currency,
      amountTrip: Number(r.amount_trip), paidBy: r.paid_by, splitAmong: parse(r.split_among, []),
      createdBy: r.created_by, createdAt: Number(r.created_at),
    })),
    spent, balances, transfers,
  };
}

// ── Together: everything the trip page needs in one call ────────────────────

router.get('/trips/:tripId/together', optionalAuth, async (req, res) => {
  const t = await onTrip(req, res); if (!t) return;
  const { trip, me } = t;
  const people = await members(trip);
  const comments = await db.rawAll(
    'SELECT id, target, member_key, name, body, created_at FROM trip_comments WHERE trip_id = ? ORDER BY created_at ASC LIMIT 500', [trip.id]);
  res.json({
    me, members: people,
    planVersion: Number(trip.plan_version || 0),
    canEditPlan: me.role !== 'viewer' && (!trip.agent_id || me.role === 'owner'),
    currency: currency.norm(trip.currency),
    currencies: currency.list(),
    polls: await pollsFor(trip, me),
    costs: await costsFor(trip, people),
    comments: comments.map((c) => ({ id: c.id, target: c.target, by: c.member_key, name: c.name, body: c.body, at: Number(c.created_at) })),
    chatRoom: `trip:${trip.id}`,
  });
});

router.put('/trips/:tripId/roles', optionalAuth, async (req, res) => {
  const t = await onTrip(req, res, { need: 'owner' }); if (!t) return;
  const key = clean(req.body?.key, 100);
  const role = req.body?.role === 'editor' ? 'editor' : 'viewer';
  const ok = (await members(t.trip)).some((m) => m.key === key && m.key !== 'owner');
  if (!ok) return res.status(404).json({ error: 'That person is not on this trip.' });
  await db.raw(
    `INSERT INTO trip_roles (trip_id, member_key, role) VALUES (?, ?, ?)
     ON CONFLICT (trip_id, member_key) DO UPDATE SET role = excluded.role`, [t.trip.id, key, role]);
  res.json({ ok: true, key, role });
});

/** Save the days. Concurrency: the client sends the version it edited; a stale one gets 409 and the latest days. */
router.put('/trips/:tripId/plan', optionalAuth, limit({ name: 'plan-edit', max: 240, windowMs: 60 * 60 * 1000 }), async (req, res) => {
  const t = await onTrip(req, res, { need: 'editor' }); if (!t) return;
  const { trip, me } = t;
  if (trip.agent_id && me.role !== 'owner') return res.status(403).json({ error: 'Only the agency changes this trip.' });
  const plan = parse(trip.plan);
  if (!plan) return res.status(409).json({ error: 'This trip has no plan to edit yet.' });
  const version = Number(trip.plan_version || 0);
  if (Number(req.body?.version) !== version) {
    return res.status(409).json({ error: 'Someone else saved a change. Here is the latest.', code: 'STALE', version, days: plan.days || [] });
  }
  const days = Array.isArray(req.body?.days) ? req.body.days.slice(0, 30) : null;
  if (!days || !days.length) return res.status(400).json({ error: 'Keep at least one day.' });
  // Prices on a trip people pay for are fixed by the organiser's price, so a
  // stop's cost can't be changed by an edit there: keep the old one by title.
  const collects = collection.collects(trip);
  const oldCost = new Map((plan.days || []).flatMap((d) => (d.activities || []).map((a) => [a.title, Number(a.cost_per_person) || 0])));
  plan.days = days.map((d, i) => ({
    day: i + 1,
    title: clean(d?.title, 80) || `Day ${i + 1}`,
    activities: (Array.isArray(d?.activities) ? d.activities : []).slice(0, 30).map((a) => {
      const title = clean(a?.title, 140);
      return {
        time: clean(a?.time, 10),
        title,
        cost_per_person: collects ? (oldCost.get(title) ?? 0) : Math.max(0, Math.round(Number(a?.cost_per_person) || 0)),
      };
    }).filter((a) => a.title),
  }));
  const n = await db.exec('UPDATE trips SET plan = ?, plan_version = plan_version + 1 WHERE id = ? AND plan_version = ?',
    [JSON.stringify(plan), trip.id, version]);
  if (!n) {
    const fresh = await db.trips.get(trip.id);
    return res.status(409).json({ error: 'Someone else saved a change. Here is the latest.', code: 'STALE', version: Number(fresh.plan_version), days: parse(fresh.plan, {}).days || [] });
  }
  res.json({ ok: true, version: version + 1, days: plan.days });
});

router.put('/trips/:tripId/currency', optionalAuth, async (req, res) => {
  const t = await onTrip(req, res, { need: 'owner' }); if (!t) return;
  const c = String(req.body?.currency || '').toUpperCase();
  if (!currency.supported(c)) return res.status(400).json({ error: 'Pick naira, cedi, CFA franc or dollar.' });
  await db.raw('UPDATE trips SET currency = ? WHERE id = ?', [c, t.trip.id]);
  res.json({ ok: true, currency: c });
});

router.post('/trips/:tripId/polls', optionalAuth, limit({ name: 'poll-new', max: 60, windowMs: 60 * 60 * 1000 }), async (req, res) => {
  const t = await onTrip(req, res, { need: 'editor' }); if (!t) return;
  const kind = POLL_KINDS.includes(req.body?.kind) ? req.body.kind : 'other';
  const question = clean(req.body?.question, 140);
  const options = (Array.isArray(req.body?.options) ? req.body.options : []).map((o) => clean(o, 100)).filter(Boolean).slice(0, 8);
  if (!question) return res.status(400).json({ error: 'Ask a question.' });
  if (options.length < 2) return res.status(400).json({ error: 'Give the group at least two options.' });
  if (new Set(options.map((o) => o.toLowerCase())).size !== options.length) return res.status(400).json({ error: 'Each option should be different.' });
  if (kind === 'dates' && !options.every(isDate)) return res.status(400).json({ error: 'Date options should be dates (YYYY-MM-DD).' });
  const id = uuid();
  await db.raw('INSERT INTO trip_polls (id, trip_id, kind, question, options, created_by) VALUES (?, ?, ?, ?, ?, ?)',
    [id, t.trip.id, kind, question, JSON.stringify(options), t.me.key]);
  res.json({ ok: true, polls: await pollsFor(t.trip, t.me) });
});

router.post('/trips/:tripId/polls/:pollId/vote', optionalAuth, async (req, res) => {
  const t = await onTrip(req, res); if (!t) return;
  const poll = await db.raw('SELECT * FROM trip_polls WHERE id = ? AND trip_id = ?', [req.params.pollId, t.trip.id]);
  if (!poll) return res.status(404).json({ error: 'Poll not found.' });
  if (poll.closed_at) return res.status(409).json({ error: 'This poll has closed.' });
  const idx = Number(req.body?.option);
  if (!Number.isInteger(idx) || idx < 0 || idx >= parse(poll.options, []).length) return res.status(400).json({ error: 'Pick one of the options.' });
  await db.raw(
    `INSERT INTO trip_poll_votes (poll_id, member_key, option_idx) VALUES (?, ?, ?)
     ON CONFLICT (poll_id, member_key) DO UPDATE SET option_idx = excluded.option_idx`, [poll.id, t.me.key, idx]);
  res.json({ ok: true, polls: await pollsFor(t.trip, t.me) });
});

router.post('/trips/:tripId/polls/:pollId/close', optionalAuth, async (req, res) => {
  const t = await onTrip(req, res, { need: 'editor' }); if (!t) return;
  const poll = await db.raw('SELECT * FROM trip_polls WHERE id = ? AND trip_id = ?', [req.params.pollId, t.trip.id]);
  if (!poll) return res.status(404).json({ error: 'Poll not found.' });
  const options = parse(poll.options, []);
  const votes = await db.rawAll('SELECT option_idx FROM trip_poll_votes WHERE poll_id = ?', [poll.id]);
  const counts = options.map((_, i) => votes.filter((v) => Number(v.option_idx) === i).length);
  const max = Math.max(...counts);
  // A tie, or nobody voted: the closer picks (body.option), else no winner.
  let winner = max > 0 && counts.filter((c) => c === max).length === 1 ? counts.indexOf(max) : null;
  if (Number.isInteger(req.body?.option) && req.body.option >= 0 && req.body.option < options.length) winner = req.body.option;
  await db.raw('UPDATE trip_polls SET closed_at = unixepoch(), winner = ? WHERE id = ?', [winner, poll.id]);
  let dateSet = null;
  // The group chose the date: make it the trip's date, if nobody has paid
  // against another date yet and the organiser asked for it.
  if (req.body?.apply && poll.kind === 'dates' && winner !== null && t.me.role === 'owner') {
    const paid = await db.raw('SELECT COUNT(*) AS n FROM participant_payments WHERE trip_id = ?', [t.trip.id]);
    if (Number(paid?.n || 0) === 0 && isDate(options[winner]) && !isPast(options[winner])) {
      await db.raw('UPDATE trips SET selected_date = ? WHERE id = ?', [options[winner], t.trip.id]);
      dateSet = options[winner];
    }
  }
  res.json({ ok: true, winner, dateSet, polls: await pollsFor(t.trip, t.me) });
});

router.post('/trips/:tripId/expenses', optionalAuth, limit({ name: 'expense', max: 300, windowMs: 60 * 60 * 1000 }), async (req, res) => {
  const t = await onTrip(req, res); if (!t) return;
  const people = await members(t.trip);
  const keys = new Set(people.map((m) => m.key));
  const description = clean(req.body?.description, 100);
  const amount = Math.round(Number(req.body?.amount));
  const cur = currency.norm(req.body?.currency || t.trip.currency);
  const paidBy = keys.has(req.body?.paidBy) ? req.body.paidBy : t.me.key;
  const among = [...new Set((Array.isArray(req.body?.splitAmong) ? req.body.splitAmong : []).filter((k) => keys.has(k)))];
  if (!description) return res.status(400).json({ error: 'Say what it was for.' });
  if (!Number.isFinite(amount) || amount <= 0 || amount > 100_000_000) return res.status(400).json({ error: 'Enter an amount.' });
  if (!among.length) return res.status(400).json({ error: 'Pick who it is split between.' });
  const tripCur = currency.norm(t.trip.currency);
  await db.raw(
    `INSERT INTO trip_expenses (id, trip_id, kind, description, amount, currency, amount_trip, paid_by, split_among, created_by)
     VALUES (?, ?, 'expense', ?, ?, ?, ?, ?, ?, ?)`,
    [uuid(), t.trip.id, description, amount, cur, currency.convert(amount, cur, tripCur), paidBy, JSON.stringify(among), t.me.key]);
  res.json({ ok: true, costs: await costsFor(t.trip, people) });
});

router.delete('/trips/:tripId/expenses/:id', optionalAuth, async (req, res) => {
  const t = await onTrip(req, res); if (!t) return;
  const e = await db.raw('SELECT created_by FROM trip_expenses WHERE id = ? AND trip_id = ?', [req.params.id, t.trip.id]);
  if (!e) return res.status(404).json({ error: 'Not found.' });
  if (e.created_by !== t.me.key && t.me.role !== 'owner') return res.status(403).json({ error: 'Only whoever added it can remove it.' });
  await db.raw('DELETE FROM trip_expenses WHERE id = ?', [req.params.id]);
  res.json({ ok: true, costs: await costsFor(t.trip, await members(t.trip)) });
});

/** "Ada paid Bola back ₦5,000." Either of the two, or the owner, can record it. */
router.post('/trips/:tripId/settle', optionalAuth, async (req, res) => {
  const t = await onTrip(req, res); if (!t) return;
  const people = await members(t.trip);
  const keys = new Set(people.map((m) => m.key));
  const { from, to } = req.body || {};
  const amount = Math.round(Number(req.body?.amount));
  if (!keys.has(from) || !keys.has(to) || from === to) return res.status(400).json({ error: 'Pick who paid whom.' });
  if (!Number.isFinite(amount) || amount <= 0) return res.status(400).json({ error: 'Enter an amount.' });
  if (![from, to].includes(t.me.key) && t.me.role !== 'owner') return res.status(403).json({ error: 'Only the two people involved can record this.' });
  const cur = currency.norm(t.trip.currency);
  const name = (k) => people.find((m) => m.key === k)?.name || 'Someone';
  await db.raw(
    `INSERT INTO trip_expenses (id, trip_id, kind, description, amount, currency, amount_trip, paid_by, split_among, created_by)
     VALUES (?, ?, 'settlement', ?, ?, ?, ?, ?, ?, ?)`,
    [uuid(), t.trip.id, `${name(from)} paid ${name(to)} back`, amount, cur, amount, from, JSON.stringify([to]), t.me.key]);
  res.json({ ok: true, costs: await costsFor(t.trip, people) });
});

router.post('/trips/:tripId/comments', optionalAuth, limit({ name: 'trip-comment', max: 300, windowMs: 60 * 60 * 1000 }), async (req, res) => {
  const t = await onTrip(req, res); if (!t) return;
  const target = /^(trip|day:\d{1,2}|stop:\d{1,2}:\d{1,2})$/.test(req.body?.target || '') ? req.body.target : 'trip';
  const body = clean(req.body?.body, 500);
  if (!body) return res.status(400).json({ error: 'Write something first.' });
  const id = uuid();
  await db.raw('INSERT INTO trip_comments (id, trip_id, target, member_key, name, body) VALUES (?, ?, ?, ?, ?, ?)',
    [id, t.trip.id, target, t.me.key, t.me.name, body]);
  res.json({ ok: true, comment: { id, target, by: t.me.key, name: t.me.name, body, at: Math.floor(Date.now() / 1000) } });
});

router.delete('/trips/:tripId/comments/:id', optionalAuth, async (req, res) => {
  const t = await onTrip(req, res); if (!t) return;
  const c = await db.raw('SELECT member_key FROM trip_comments WHERE id = ? AND trip_id = ?', [req.params.id, t.trip.id]);
  if (!c) return res.status(404).json({ error: 'Not found.' });
  if (c.member_key !== t.me.key && t.me.role !== 'owner') return res.status(403).json({ error: 'Only whoever wrote it can remove it.' });
  await db.raw('DELETE FROM trip_comments WHERE id = ?', [req.params.id]);
  res.json({ ok: true });
});

// ── Reviews ─────────────────────────────────────────────────────────────────

const REVIEW_KINDS = ['experience', 'agency', 'trip'];

/** The past trips this user really went on that count for this target. */
async function eligibleTrip(userId, kind, id) {
  const rows = await db.rawAll(
    `SELECT t.id, t.agent_id, t.intake_json, t.plan, t.selected_date, t.status FROM trips t
       JOIN participants p ON p.trip_id = t.id
      WHERE p.user_id = ? AND p.released_at IS NULL
        AND EXISTS (SELECT 1 FROM participant_payments pp WHERE pp.participant_id = p.id)`, [userId]);
  return rows.find((t) => {
    const happened = t.status === 'completed' || (t.selected_date && isPast(t.selected_date));
    if (!happened) return false;
    if (kind === 'trip') return t.id === id;
    if (kind === 'agency') return t.agent_id === id;
    const intake = parse(t.intake_json, {});
    const plan = parse(t.plan, {});
    return intake?.curatedId === id || plan?.curated?.experienceId === id;
  }) || null;
}

router.get('/reviews', optionalAuth, async (req, res) => {
  const kind = REVIEW_KINDS.includes(req.query.kind) ? req.query.kind : null;
  const id = clean(req.query.id, 80);
  if (!kind || !id) return res.status(400).json({ error: 'kind and id are required.' });
  const rows = await db.rawAll(
    `SELECT r.id, r.rating, r.body, r.created_at, r.user_id, u.name FROM reviews r LEFT JOIN users u ON u.id = r.user_id
      WHERE r.target_kind = ? AND r.target_id = ? AND r.hidden = 0 ORDER BY r.created_at DESC LIMIT 100`, [kind, id]);
  const count = rows.length;
  const avg = count ? Math.round((rows.reduce((s, r) => s + Number(r.rating), 0) / count) * 10) / 10 : null;
  let canReview = false, mine = null;
  if (req.user) {
    canReview = !!(await eligibleTrip(req.user.uid, kind, id));
    const m = rows.find((r) => r.user_id === req.user.uid);
    if (m) mine = { rating: Number(m.rating), body: m.body };
  }
  res.json({
    avg, count, canReview, mine,
    items: rows.map((r) => ({ id: r.id, rating: Number(r.rating), body: r.body, at: Number(r.created_at), name: (r.name || 'A traveller').split(' ')[0] })),
  });
});

router.get('/reviews/summary', async (req, res) => {
  const kind = REVIEW_KINDS.includes(req.query.kind) ? req.query.kind : null;
  const ids = String(req.query.ids || '').split(',').map((s) => clean(s, 80)).filter(Boolean).slice(0, 100);
  if (!kind || !ids.length) return res.json({ summary: {} });
  const rows = await db.rawAll(
    `SELECT target_id, AVG(rating) AS avg, COUNT(*) AS n FROM reviews
      WHERE target_kind = ? AND hidden = 0 AND target_id IN (${ids.map(() => '?').join(',')}) GROUP BY target_id`, [kind, ...ids]);
  res.json({ summary: Object.fromEntries(rows.map((r) => [r.target_id, { avg: Math.round(Number(r.avg) * 10) / 10, count: Number(r.n) }])) });
});

router.post('/reviews', requireAuth, limit({ name: 'review', max: 30, windowMs: 60 * 60 * 1000, by: (r) => r.user?.uid }), async (req, res) => {
  const kind = REVIEW_KINDS.includes(req.body?.kind) ? req.body.kind : null;
  const id = clean(req.body?.id, 80);
  const rating = Math.round(Number(req.body?.rating));
  const body = clean(req.body?.body, 1000) || null;
  if (!kind || !id) return res.status(400).json({ error: 'What are you reviewing?' });
  if (!(rating >= 1 && rating <= 5)) return res.status(400).json({ error: 'Give it one to five stars.' });
  const trip = await eligibleTrip(req.user.uid, kind, id);
  if (!trip) return res.status(403).json({ error: 'Only people who went on it can review it, once it has happened.', code: 'NOT_ELIGIBLE' });
  await db.raw(
    `INSERT INTO reviews (id, target_kind, target_id, user_id, trip_id, rating, body) VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (target_kind, target_id, user_id) DO UPDATE SET rating = excluded.rating, body = excluded.body, created_at = unixepoch()`,
    [uuid(), kind, id, req.user.uid, trip.id, rating, body]);
  res.json({ ok: true });
});

// ── Book now: Karije's own experiences, paid and confirmed at once ──────────

const bookCode = () => 'KJ-' + crypto.randomBytes(4).toString('hex').toUpperCase().slice(0, 6);

async function bookable(id) {
  const e = await db.raw('SELECT * FROM experiences WHERE id = ?', [id]);
  if (!e || e.published === 0) return null;
  const price = Number(e.price_per_person_per_day) || 0;
  if (price <= 0) return null;
  return { e, price, min: Number(e.group_min) || 1, max: Number(e.group_max) || 50 };
}

router.get('/book/:kind/:id', async (req, res) => {
  if (req.params.kind !== 'experience') return res.json({ bookable: false, reason: 'Only Karije trips can be booked instantly for now.' });
  const b = await bookable(req.params.id);
  if (!b) return res.json({ bookable: false, reason: 'This one is not bookable right now.' });
  const date = isDate(req.query.date) ? req.query.date : null;
  let left = b.max;
  if (date) {
    const used = await db.raw(`SELECT COALESCE(SUM(quantity), 0) AS n FROM bookings WHERE kind = 'experience' AND item_id = ? AND on_date = ? AND status = 'confirmed'`, [b.e.id, date]);
    left = Math.max(0, b.max - Number(used.n));
  }
  res.json({ bookable: paystack.available(), price: b.price, min: b.min, max: b.max, left, paymentsOn: paystack.available() });
});

router.post('/book', optionalAuth, limit({ name: 'book', max: 30, windowMs: 15 * 60 * 1000 }), async (req, res) => {
  if (req.body?.kind !== 'experience') return res.status(400).json({ error: 'Only Karije trips can be booked instantly for now.' });
  if (!paystack.available()) return res.status(503).json({ error: 'Payments are not on yet.' });
  const b = await bookable(clean(req.body?.id, 80));
  if (!b) return res.status(404).json({ error: 'This one is not bookable right now.' });
  const date = req.body?.date;
  const qty = Math.round(Number(req.body?.quantity));
  const name = clean(req.body?.name, 80);
  const email = clean(req.body?.email, 120).toLowerCase();
  const phone = clean(req.body?.phone, 30) || null;
  if (!isDate(date) || date <= todayLagos()) return res.status(400).json({ error: 'Pick a date from tomorrow on.' });
  if (!(qty >= b.min && qty <= b.max)) return res.status(400).json({ error: `Book for ${b.min} to ${b.max} people.` });
  if (!name || !email.includes('@')) return res.status(400).json({ error: 'Add your name and email for the confirmation.' });
  const used = await db.raw(`SELECT COALESCE(SUM(quantity), 0) AS n FROM bookings WHERE kind = 'experience' AND item_id = ? AND on_date = ? AND status = 'confirmed'`, [b.e.id, date]);
  if (Number(used.n) + qty > b.max) return res.status(409).json({ error: 'Not enough places left on that date. Try another day.' });
  const id = uuid();
  const reference = `BOOK-${id.slice(0, 8)}-${Date.now()}`;
  const total = b.price * qty;
  await db.raw(
    `INSERT INTO bookings (id, reference, kind, item_id, item_name, user_id, name, email, phone, on_date, quantity, unit_price, total)
     VALUES (?, ?, 'experience', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [id, reference, b.e.id, b.e.name, req.user?.uid || null, name, email, phone, date, qty, b.price, total]);
  try {
    const { authorization_url } = await paystack.initializeBooking({
      reference, email, amountNGN: total, bookingId: id, callbackUrl: `${frontend()}/bookings/${reference}`,
    });
    res.json({ reference, authorization_url, total });
  } catch (err) {
    console.error('[book]', err.message);
    await db.raw(`UPDATE bookings SET status = 'failed' WHERE id = ?`, [id]);
    res.status(502).json({ error: 'Could not start the payment. Try again.' });
  }
});

/** Called from the return page and from the webhook. Idempotent. */
async function confirmBooking(reference, verified) {
  const bk = await db.raw('SELECT * FROM bookings WHERE reference = ?', [reference]);
  if (!bk) return null;
  if (bk.status === 'confirmed') return bk;
  const v = verified || await paystack.verifyPayment(reference);
  if (!v?.success || (v.currency && v.currency !== 'NGN') || Number(v.amountNGN) < Number(bk.total)) return bk;
  const code = bookCode();
  const n = await db.exec(`UPDATE bookings SET status = 'confirmed', code = ?, paid_at = unixepoch() WHERE id = ? AND status != 'confirmed'`, [code, bk.id]);
  const fresh = await db.raw('SELECT * FROM bookings WHERE id = ?', [bk.id]);
  if (n && fresh.user_id) {
    await db.raw(
      `INSERT INTO wallet_items (id, user_id, kind, title, provider, reference, starts_on, booking_id, notes)
       VALUES (?, ?, 'booking', ?, 'Karije', ?, ?, ?, ?)`,
      [uuid(), fresh.user_id, fresh.item_name, fresh.code, fresh.on_date, fresh.id, `${fresh.quantity} ${fresh.quantity === 1 ? 'person' : 'people'}`]);
  }
  if (n) {
    require('../services/email').sendBookingConfirmedEmail?.({
      to: fresh.email, name: fresh.name, item: fresh.item_name, date: fresh.on_date, quantity: fresh.quantity,
      total: fresh.total, code: fresh.code, link: `${frontend()}/bookings/${fresh.reference}`,
    }).catch?.((e) => console.error('[booking email]', e.message));
  }
  return fresh;
}

router.get('/bookings/:reference', async (req, res) => {
  const ref = clean(req.params.reference, 80);
  if (!ref.startsWith('BOOK-')) return res.status(404).json({ error: 'Booking not found.' });
  let bk = await db.raw('SELECT * FROM bookings WHERE reference = ?', [ref]);
  if (!bk) return res.status(404).json({ error: 'Booking not found.' });
  if (bk.status === 'pending') {
    try { bk = await confirmBooking(ref); } catch (e) { console.error('[booking verify]', e.message); }
  }
  res.json({
    reference: bk.reference, status: bk.status, code: bk.code, item: bk.item_name, itemId: bk.item_id,
    date: bk.on_date, quantity: Number(bk.quantity), total: Number(bk.total), name: bk.name,
  });
});

// ── Wallet: bookings and travel papers ──────────────────────────────────────

const WALLET_KINDS = ['booking', 'flight', 'stay', 'bus', 'ticket', 'visa', 'passport', 'insurance', 'other'];
const DOC_MIME = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
const walletView = (w) => ({
  id: w.id, kind: w.kind, title: w.title, provider: w.provider, reference: w.reference,
  startsOn: w.starts_on, endsOn: w.ends_on, tripId: w.trip_id, notes: w.notes,
  hasFile: !!w.file_id, fileMime: w.file_mime, fromKarije: !!w.booking_id, createdAt: Number(w.created_at),
});

function walletFields(b) {
  return {
    kind: WALLET_KINDS.includes(b?.kind) ? b.kind : 'other',
    title: clean(b?.title, 120),
    provider: clean(b?.provider, 80) || null,
    reference: clean(b?.reference, 60) || null,
    starts_on: isDate(b?.startsOn) ? b.startsOn : null,
    ends_on: isDate(b?.endsOn) ? b.endsOn : null,
    trip_id: clean(b?.tripId, 80) || null,
    notes: clean(b?.notes, 500) || null,
  };
}

router.get('/wallet', requireAuth, async (req, res) => {
  const rows = await db.rawAll('SELECT * FROM wallet_items WHERE user_id = ? ORDER BY COALESCE(starts_on, \'9999\') ASC, created_at DESC', [req.user.uid]);
  res.json({ items: rows.map(walletView) });
});

router.post('/wallet', requireAuth, limit({ name: 'wallet', max: 120, windowMs: 60 * 60 * 1000, by: (r) => r.user?.uid }), async (req, res) => {
  const f = walletFields(req.body);
  if (!f.title) return res.status(400).json({ error: 'Give it a name, like "Air Peace to Abuja".' });
  const id = uuid();
  await db.raw(
    `INSERT INTO wallet_items (id, user_id, kind, title, provider, reference, starts_on, ends_on, trip_id, notes)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [id, req.user.uid, f.kind, f.title, f.provider, f.reference, f.starts_on, f.ends_on, f.trip_id, f.notes]);
  res.json({ item: walletView(await db.raw('SELECT * FROM wallet_items WHERE id = ?', [id])) });
});

router.put('/wallet/:id', requireAuth, async (req, res) => {
  const w = await db.raw('SELECT * FROM wallet_items WHERE id = ? AND user_id = ?', [req.params.id, req.user.uid]);
  if (!w) return res.status(404).json({ error: 'Not found.' });
  const f = walletFields({ ...walletView(w), ...req.body });
  if (!f.title) return res.status(400).json({ error: 'Give it a name.' });
  await db.raw(
    `UPDATE wallet_items SET kind = ?, title = ?, provider = ?, reference = ?, starts_on = ?, ends_on = ?, trip_id = ?, notes = ? WHERE id = ?`,
    [f.kind, f.title, f.provider, f.reference, f.starts_on, f.ends_on, f.trip_id, f.notes, w.id]);
  res.json({ item: walletView(await db.raw('SELECT * FROM wallet_items WHERE id = ?', [w.id])) });
});

router.delete('/wallet/:id', requireAuth, async (req, res) => {
  const w = await db.raw('SELECT * FROM wallet_items WHERE id = ? AND user_id = ?', [req.params.id, req.user.uid]);
  if (!w) return res.status(404).json({ error: 'Not found.' });
  if (w.file_id) await db.tripImages.remove(w.file_id).catch(() => {});
  await db.raw('DELETE FROM wallet_items WHERE id = ?', [w.id]);
  res.json({ ok: true });
});

router.post('/wallet/:id/file', requireAuth, limit({ name: 'wallet-file', max: 60, windowMs: 60 * 60 * 1000, by: (r) => r.user?.uid }),
  raw({ type: DOC_MIME, limit: 5 * 1024 * 1024 }), async (req, res) => {
    const w = await db.raw('SELECT * FROM wallet_items WHERE id = ? AND user_id = ?', [req.params.id, req.user.uid]);
    if (!w) return res.status(404).json({ error: 'Not found.' });
    const mime = (req.headers['content-type'] || '').split(';')[0].trim();
    if (!DOC_MIME.includes(mime)) return res.status(415).json({ error: 'Upload a photo or a PDF.' });
    if (!Buffer.isBuffer(req.body) || !req.body.length) return res.status(400).json({ error: 'No file received.' });
    // doc_ ids are never served by the public image route.
    const fileId = `doc_w_${crypto.randomUUID().replace(/-/g, '')}`;
    await db.tripImages.insert({ id: fileId, mime, bytes: req.body });
    if (w.file_id) await db.tripImages.remove(w.file_id).catch(() => {});
    await db.raw('UPDATE wallet_items SET file_id = ?, file_mime = ? WHERE id = ?', [fileId, mime, w.id]);
    res.json({ ok: true });
  });

router.get('/wallet/:id/file', requireAuth, async (req, res) => {
  const w = await db.raw('SELECT file_id FROM wallet_items WHERE id = ? AND user_id = ?', [req.params.id, req.user.uid]);
  if (!w?.file_id) return res.status(404).json({ error: 'No file.' });
  const img = await db.tripImages.get(w.file_id);
  if (!img) return res.status(404).json({ error: 'No file.' });
  res.set({ 'Content-Type': img.mime, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' });
  res.send(Buffer.isBuffer(img.bytes) ? img.bytes : Buffer.from(img.bytes));
});

const PROVIDERS = [
  'Air Peace', 'Arik Air', 'Ibom Air', 'United Nigeria', 'Overland Airways', 'Green Africa', 'ValueJet', 'Max Air', 'Dana Air',
  'Africa World Airlines', 'ASKY', 'Ethiopian', 'Kenya Airways', 'RwandAir', 'Emirates', 'Qatar Airways', 'British Airways',
  'Booking.com', 'Airbnb', 'Hotels.ng', 'Expedia', 'Agoda', 'Wakanow', 'Travelstart', 'Travelbeta', 'GIGM', 'ABC Transport',
  'GUO', 'Chisco', 'Peace Mass Transit', 'Eko Hotels', 'Radisson', 'Marriott', 'Hilton', 'Transcorp',
];
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** Pull the useful parts out of a pasted confirmation email. Best effort; the traveller checks it. */
function parseConfirmation(text) {
  const t = String(text || '').slice(0, 20000);
  const lower = t.toLowerCase();
  const provider = PROVIDERS.find((p) => lower.includes(p.toLowerCase())) || null;
  // The code after a label like "Booking reference:". A real code has a digit
  // in it; that skips the label's own words ("Booking reference").
  let ref = null;
  for (const m of t.matchAll(/(?:confirmation|booking|reservation|reference|ref\.?|pnr|record locator|ticket)(?:\s+(?:number|code|no\.?|id|reference|#))*\s*[:#-]?\s*([A-Z0-9][A-Z0-9-]{4,19})\b/gi)) {
    if (/\d/.test(m[1])) { ref = m; break; }
  }
  const dates = [];
  for (const m of t.matchAll(/\b(\d{4})-(\d{2})-(\d{2})\b/g)) dates.push(`${m[1]}-${m[2]}-${m[3]}`);
  for (const m of t.matchAll(/\b(\d{1,2})(?:st|nd|rd|th)?\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?,?\s+(\d{4})\b/gi)) {
    dates.push(`${m[3]}-${String(MONTHS.indexOf(m[2].toLowerCase()) + 1).padStart(2, '0')}-${m[1].padStart(2, '0')}`);
  }
  for (const m of t.matchAll(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2}),?\s+(\d{4})\b/gi)) {
    dates.push(`${m[3]}-${String(MONTHS.indexOf(m[1].toLowerCase()) + 1).padStart(2, '0')}-${m[2].padStart(2, '0')}`);
  }
  const valid = [...new Set(dates.filter(isDate))].sort();
  const AIRLINES = PROVIDERS.slice(0, PROVIDERS.indexOf('Booking.com'));
  let kind = 'booking';
  if (/\b(flight|boarding|pnr|airline|departure terminal|e-?ticket)\b/i.test(t) || AIRLINES.includes(provider)) kind = 'flight';
  else if (/\b(check-?in|check-?out|hotel|nights?|room|apartment|stay)\b/i.test(t)) kind = 'stay';
  else if (/\b(bus|coach|terminal|seat no)\b/i.test(t)) kind = 'bus';
  else if (/\b(visa)\b/i.test(t)) kind = 'visa';
  else if (/\b(ticket|admit|entry)\b/i.test(t)) kind = 'ticket';
  const label = { flight: 'flight', stay: 'stay', bus: 'bus', visa: 'visa', ticket: 'ticket', booking: 'booking' }[kind];
  return {
    kind, provider, reference: ref ? ref[1].toUpperCase() : null,
    startsOn: valid[0] || null, endsOn: valid.length > 1 ? valid[valid.length - 1] : null,
    title: provider ? `${provider} ${label}` : `My ${label}`,
  };
}

router.post('/wallet/parse', requireAuth, (req, res) => {
  const text = String(req.body?.text || '');
  if (text.trim().length < 20) return res.status(400).json({ error: 'Paste the whole confirmation email.' });
  res.json({ draft: parseConfirmation(text) });
});

// ── Pro organiser tools ─────────────────────────────────────────────────────

async function agentOf(req, res) {
  let agent = await db.agents.getByUser(req.user.uid);
  if (!agent && req.user.email) agent = await db.agents.getByEmail(req.user.email);
  if (!agent) { res.status(403).json({ error: 'Finish setting up your agency first.', needsSetup: true }); return null; }
  return agent;
}

const discountView = (d) => ({
  id: d.id, code: d.code, tripId: d.trip_id, percentOff: d.percent_off === null ? null : Number(d.percent_off),
  amountOff: d.amount_off === null ? null : Number(d.amount_off), maxUses: d.max_uses === null ? null : Number(d.max_uses),
  used: Number(d.used), expiresOn: d.expires_on, active: !!d.active,
});

router.get('/pro/discounts', requireAuth, async (req, res) => {
  const agent = await agentOf(req, res); if (!agent) return;
  const rows = await db.rawAll('SELECT * FROM discount_codes WHERE agent_id = ? ORDER BY created_at DESC', [agent.id]);
  res.json({ codes: rows.map(discountView) });
});

router.post('/pro/discounts', requireAuth, async (req, res) => {
  const agent = await agentOf(req, res); if (!agent) return;
  const code = String(req.body?.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 20);
  const pct = req.body?.percentOff != null && req.body.percentOff !== '' ? Math.round(Number(req.body.percentOff)) : null;
  const amt = req.body?.amountOff != null && req.body.amountOff !== '' ? Math.round(Number(req.body.amountOff)) : null;
  const maxUses = req.body?.maxUses ? Math.max(1, Math.round(Number(req.body.maxUses))) : null;
  const tripId = clean(req.body?.tripId, 80) || null;
  const expires = isDate(req.body?.expiresOn) ? req.body.expiresOn : null;
  if (code.length < 3) return res.status(400).json({ error: 'Codes are 3 to 20 letters or numbers.' });
  if ((pct == null) === (amt == null)) return res.status(400).json({ error: 'Give a percentage or a naira amount off, not both.' });
  if (pct != null && !(pct >= 1 && pct <= 90)) return res.status(400).json({ error: 'Percent off is 1 to 90.' });
  if (amt != null && !(amt >= 100)) return res.status(400).json({ error: 'Amount off is at least ₦100.' });
  if (tripId) {
    const t = await db.raw('SELECT agent_id FROM trips WHERE id = ?', [tripId]);
    if (t?.agent_id !== agent.id) return res.status(404).json({ error: 'That trip is not yours.' });
  }
  try {
    await db.raw(
      `INSERT INTO discount_codes (id, agent_id, trip_id, code, percent_off, amount_off, max_uses, expires_on) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [uuid(), agent.id, tripId, code, pct, amt, maxUses, expires]);
  } catch {
    return res.status(409).json({ error: 'You already have a code with that name.' });
  }
  const rows = await db.rawAll('SELECT * FROM discount_codes WHERE agent_id = ? ORDER BY created_at DESC', [agent.id]);
  res.json({ codes: rows.map(discountView) });
});

router.delete('/pro/discounts/:id', requireAuth, async (req, res) => {
  const agent = await agentOf(req, res); if (!agent) return;
  await db.raw('UPDATE discount_codes SET active = 0 WHERE id = ? AND agent_id = ?', [req.params.id, agent.id]);
  const rows = await db.rawAll('SELECT * FROM discount_codes WHERE agent_id = ? ORDER BY created_at DESC', [agent.id]);
  res.json({ codes: rows.map(discountView) });
});

router.post('/public/plan/:tripId/discount', limit({ name: 'discount', max: 20, windowMs: 15 * 60 * 1000 }), async (req, res) => {
  const trip = await db.trips.get(req.params.tripId);
  if (!trip || !trip.agent_id) return res.status(404).json({ error: 'Codes work on agency trips only.' });
  const p = await db.raw('SELECT * FROM participants WHERE id = ? AND trip_id = ? AND released_at IS NULL', [clean(req.body?.participantId, 80), trip.id]);
  if (!p) return res.status(404).json({ error: 'Join the trip first.' });
  if (p.discount_code) return res.status(409).json({ error: `You already used ${p.discount_code}.` });
  const paid = await db.participants.paidTotal(p.id);
  if (paid > 0) return res.status(409).json({ error: 'Codes can only be used before your first payment.' });
  const code = String(req.body?.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const d = await db.raw(
    `SELECT * FROM discount_codes WHERE agent_id = ? AND code = ? AND active = 1 AND (trip_id IS NULL OR trip_id = ?)`,
    [trip.agent_id, code, trip.id]);
  if (!d || (d.expires_on && d.expires_on < todayLagos())) {
    return res.status(404).json({ error: "That code doesn't work on this trip." });
  }
  if (d.max_uses != null && Number(d.used) >= Number(d.max_uses)) return res.status(409).json({ error: 'That code has been used up.' });
  const price = collection.perPersonPrice(trip, null, p);
  const off = Math.min(price - 100, d.percent_off != null ? Math.round(price * Number(d.percent_off) / 100) : Number(d.amount_off));
  if (!(off > 0)) return res.status(409).json({ error: "That code doesn't work on this trip." });
  // Claim a use first, so two people can't both take the last one.
  const n = await db.exec(`UPDATE discount_codes SET used = used + 1 WHERE id = ? AND (max_uses IS NULL OR used < max_uses)`, [d.id]);
  if (!n) return res.status(409).json({ error: 'That code has been used up.' });
  await db.raw('UPDATE participants SET discount_code = ?, discount_amount = ? WHERE id = ?', [d.code, off, p.id]);
  res.json({ ok: true, code: d.code, discount: off, price: price - off });
});

const FORM_TYPES = ['text', 'choice', 'yesno'];
function cleanForm(qs) {
  return (Array.isArray(qs) ? qs : []).slice(0, 12).map((q, i) => ({
    id: String(q?.id || `q${i + 1}`).replace(/[^a-z0-9_]/gi, '').slice(0, 20) || `q${i + 1}`,
    label: clean(q?.label, 140),
    type: FORM_TYPES.includes(q?.type) ? q.type : 'text',
    options: q?.type === 'choice' ? (Array.isArray(q.options) ? q.options : []).map((o) => clean(o, 60)).filter(Boolean).slice(0, 8) : undefined,
    required: !!q?.required,
  })).filter((q) => q.label && (q.type !== 'choice' || q.options.length >= 2));
}

router.put('/pro/trips/:tripId/form', requireAuth, async (req, res) => {
  const agent = await agentOf(req, res); if (!agent) return;
  const trip = await db.trips.get(req.params.tripId);
  if (!trip || trip.agent_id !== agent.id) return res.status(404).json({ error: 'Trip not found.' });
  const form = cleanForm(req.body?.questions);
  await db.raw('UPDATE trips SET form_json = ? WHERE id = ?', [form.length ? JSON.stringify(form) : null, trip.id]);
  res.json({ ok: true, questions: form });
});

router.get('/pro/trips/:tripId/answers', requireAuth, async (req, res) => {
  const agent = await agentOf(req, res); if (!agent) return;
  const trip = await db.trips.get(req.params.tripId);
  if (!trip || trip.agent_id !== agent.id) return res.status(404).json({ error: 'Trip not found.' });
  const rows = await db.rawAll(
    'SELECT name, email, form_answers, discount_code FROM participants WHERE trip_id = ? AND released_at IS NULL ORDER BY created_at ASC', [trip.id]);
  res.json({
    questions: parse(trip.form_json, []),
    answers: rows.map((r) => ({ name: r.name, email: r.email, discountCode: r.discount_code, answers: parse(r.form_answers, {}) })),
  });
});

router.post('/public/plan/:tripId/participant/:participantId/answers', limit({ name: 'form-answers', max: 30, windowMs: 15 * 60 * 1000 }), async (req, res) => {
  const trip = await db.trips.get(req.params.tripId);
  if (!trip) return res.status(404).json({ error: 'Trip not found.' });
  const p = await db.raw('SELECT id FROM participants WHERE id = ? AND trip_id = ?', [req.params.participantId, trip.id]);
  if (!p) return res.status(404).json({ error: 'Join the trip first.' });
  const form = parse(trip.form_json, []);
  const given = req.body?.answers && typeof req.body.answers === 'object' ? req.body.answers : {};
  const out = {};
  for (const q of form) {
    let v = given[q.id];
    if (q.type === 'yesno') v = v === true || v === 'yes' ? 'yes' : v === false || v === 'no' ? 'no' : '';
    else if (q.type === 'choice') v = q.options.includes(v) ? v : '';
    else v = clean(v, 500);
    if (q.required && !v) return res.status(400).json({ error: `Please answer: ${q.label}` });
    if (v) out[q.id] = v;
  }
  await db.raw('UPDATE participants SET form_answers = ? WHERE id = ?', [JSON.stringify(out), p.id]);
  res.json({ ok: true });
});

// ── Flights ─────────────────────────────────────────────────────────────────

const flightView = (f) => ({
  id: f.id, origin: f.origin, destination: f.destination, departOn: f.depart_on, returnOn: f.return_on,
  adults: Number(f.adults), cabin: f.cabin, payPlan: f.pay_plan, months: f.months === null ? null : Number(f.months),
  status: f.status, quote: f.quote === null ? null : Number(f.quote), quoteNote: f.quote_note, createdAt: Number(f.created_at),
});

router.get('/flights/requests', requireAuth, async (req, res) => {
  const rows = await db.rawAll('SELECT * FROM flight_requests WHERE user_id = ? ORDER BY created_at DESC', [req.user.uid]);
  res.json({ requests: rows.map(flightView) });
});

router.post('/flights/requests', requireAuth, limit({ name: 'flight-req', max: 20, windowMs: 60 * 60 * 1000, by: (r) => r.user?.uid }), async (req, res) => {
  const b = req.body || {};
  const origin = clean(b.origin, 60), destination = clean(b.destination, 60);
  const adults = Math.round(Number(b.adults) || 1);
  const payPlan = b.payPlan === 'monthly' ? 'monthly' : 'full';
  const months = payPlan === 'monthly' ? Math.round(Number(b.months) || 0) : null;
  if (!origin || !destination || origin.toLowerCase() === destination.toLowerCase()) return res.status(400).json({ error: 'Where from, and where to?' });
  if (!isDate(b.departOn) || b.departOn <= todayLagos()) return res.status(400).json({ error: 'Pick a departure date from tomorrow on.' });
  if (b.returnOn && (!isDate(b.returnOn) || b.returnOn < b.departOn)) return res.status(400).json({ error: 'The return is after the departure.' });
  if (!(adults >= 1 && adults <= 9)) return res.status(400).json({ error: '1 to 9 travellers.' });
  if (payPlan === 'monthly') {
    // Small small: the ticket must be paid off before the flight.
    const monthsToGo = Math.floor((Date.parse(b.departOn) - Date.now()) / (30 * 86400000));
    if (!(months >= 2 && months <= Math.min(6, monthsToGo))) {
      return res.status(400).json({ error: monthsToGo < 2 ? 'Monthly payments need a flight at least two months away.' : `Pick 2 to ${Math.min(6, monthsToGo)} months.` });
    }
  }
  const id = uuid();
  await db.raw(
    `INSERT INTO flight_requests (id, user_id, origin, destination, depart_on, return_on, adults, cabin, pay_plan, months, trip_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [id, req.user.uid, origin, destination, b.departOn, b.returnOn || null, adults, b.cabin === 'business' ? 'business' : 'economy', payPlan, months, clean(b.tripId, 80) || null]);
  res.json({ request: flightView(await db.raw('SELECT * FROM flight_requests WHERE id = ?', [id])) });
});

router.get('/currencies', (_req, res) => res.json({ currencies: currency.list() }));

module.exports = { router, confirmBooking, parseConfirmation, balancesFor, whoIs };
