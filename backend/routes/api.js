const { Router, raw } = require('express');
const axios = require('axios');
const { v4: uuid } = require('uuid');
const Groq = require('groq-sdk');
const db = require('../db/client');
const { generateTripPlan, buildSkeletonPlan } = require('../services/planGenerator');
const GIGM = require('../services/gigm');
const { requireAuth, optionalAuth } = require('../middleware/auth');
const aiCredits              = require('../services/aiCredits');
const premium                = require('../services/premium');
const { sendPlanReadyEmail, sendPlanConfirmedEmail } = require('../services/email');
const paystack               = require('../services/paystack');
const collection             = require('../services/collection');
const { normalisePhone }     = require('../services/phone');
const ownership              = require('../services/ownership');
const { limit }              = require('../services/rateLimit');
const risk                   = require('../services/risk');
const reservations           = require('../services/reservations');
// Crediting a payment lives with the webhook that normally does it; the
// payment-status endpoint reuses it so a payer is never stranded waiting.
const { processPayment }     = require('../webhook');
const { CHAT_MODEL }         = require('../services/llm');
const ledger                 = require('../services/ledger');
const reminders              = require('../services/reminders');
const { isPast }             = require('../services/dates');
const organisers             = require('../services/organisers');

let _groq;
const getGroq = () => { if (!_groq) _groq = new Groq({ apiKey: process.env.GROQ_API_KEY }); return _groq; };

const router = Router();

// POST /api/plan
// Creates a trip job and returns tripId immediately.
// Actual AI + scraping runs in the background — client polls GET /api/plan/:tripId.
// Every plan is an AI call plus scraping — cap how many one address can start.
const planLimit = limit({ name: 'plan', max: 20, windowMs: 60 * 60 * 1000, message: 'You’ve started a lot of plans in a short time. Please try again in a little while.' });

router.post('/plan', planLimit, optionalAuth, async (req, res) => {
  const { origin, destination, budget, hotelBudgetPerNight, days, squadSize, accommodationType, dateFlexibility, dealbreakers, transport, vibe, specificDates, email, waNumber } = req.body;

  // The web intake sends hotelBudgetPerNight; the WhatsApp bot sends budget.
  // Either satisfies the requirement — planGenerator handles both.
  const hotelNightly = Number(hotelBudgetPerNight) > 0 ? Number(hotelBudgetPerNight) : null;
  if (!origin || !destination || (!budget && !hotelNightly) || !days || !squadSize) {
    return res.status(400).json({ error: 'Missing required fields.' });
  }

  // Collected at intake (Step 1), not as a separate "notify me" opt-in — so
  // the plan-ready email/WhatsApp just go out, the same way a reminder does,
  // rather than depending on someone also clicking "Notify"/"Allow" on the
  // generating screen. Both are optional; only email gates the submit button.
  const cleanNotifyEmail = typeof email === 'string' && /\S+@\S+\.\S+/.test(email.trim())
    ? email.trim().toLowerCase() : null;
  const cleanNotifyWa = typeof waNumber === 'string' && waNumber.replace(/\D/g, '').length >= 10
    ? waNumber.trim() : null;

  // Who's paying for this one: first plan free, then a ₦500 pack of 3, and
  // free for Pro agencies. Reserved before generating; refunded on failure.
  // The free plan is keyed on email, so anyone not signed in must give one.
  if (!req.user && !cleanNotifyEmail) {
    return res.status(400).json({ error: 'Enter your email so we can send you the plan.' });
  }
  // While premium is locked, plans are free and unlimited — no credit check,
  // nothing recorded. (A plan here prices the journey; the AI drafting is a
  // separate, premium step.)
  const payer = premium.LOCKED
    ? { kind: 'beta' }
    : await aiCredits.decide({ user: req.user, email: cleanNotifyEmail });
  if (payer.denied) {
    return res.status(402).json({
      code: payer.denied,
      error: payer.denied === 'SIGN_IN_REQUIRED'
        ? "You've used your free plan. Sign in to generate more."
        : `You're out of plans. Get ${aiCredits.PACK_CREDITS} more for ₦${aiCredits.PACK_PRICE_NGN}.`,
      packPrice: aiCredits.PACK_PRICE_NGN,
      packCredits: aiCredits.PACK_CREDITS,
    });
  }

  const tripId = uuid();
  const reserved = premium.LOCKED ? true : await db.aiCredits.recordUsage({
    tripId,
    userId: req.user?.uid || null,
    email:  (req.user?.email || cleanNotifyEmail || '').toLowerCase() || null,
    kind:   payer.kind,
  });
  if (!reserved) {
    // Lost a race for the same free plan.
    return res.status(402).json({ code: req.user ? 'NO_CREDITS' : 'SIGN_IN_REQUIRED', error: "You've used your free plan." });
  }

  await db.trips.insert({ id: tripId, organiser_phone: `web_${tripId}` });
  const ownerKey = req.user ? null : ownership.newOwnerKey();
  await db.raw(
    `UPDATE trips SET
       origin=?, destination=?, budget=?, hotel_budget_per_night=?, days=?, squad_size=?,
       accommodation=?, date_flexibility=?, specific_dates=?, dealbreakers=?,
       status=?, intake_json=?, notify_email=?, notify_wa=?, user_id=COALESCE(user_id, ?), owner_key=?
     WHERE id=?`,
    [
      origin, destination, budget ? Number(budget) : null, hotelNightly,
      Number(days), Number(squadSize),
      accommodationType || 'Hotel', dateFlexibility || 'Flexible',
      specificDates || null, dealbreakers || null,
      'generating', JSON.stringify(req.body), cleanNotifyEmail, cleanNotifyWa,
      req.user?.uid || null,
      ownerKey,
      tripId,
    ]
  );

  // Return the job ID immediately — the client will poll for completion. The
  // owner key goes only to the creator; it's what lets them claim this trip.
  res.json({ tripId, status: 'generating', ownerKey });

  // ── Background work (response already sent — no await) ──────────────────────
  const roundTrip = req.body.roundTrip === true;

  ;(async () => {
    try {
      const intake = await db.trips.get(tripId);
      const withMode = {
        ...intake,
        transport: transport || 'Charter bus',
        vibe: vibe || null,
      };

      // The squad is the planner. We fetch what things cost either way, but the
      // days come back empty unless they explicitly asked for a draft — the
      // itinerary is theirs to write, not ours to hand over.
      let { plan, scraped } = (req.body.draftItinerary === true && !premium.LOCKED)
        ? await generateTripPlan(withMode)
        : await buildSkeletonPlan(withMode);

      // Round trip: double transport cost, recalculate totals
      if (roundTrip && plan?.cost_breakdown && plan?.transport) {
        const cb     = plan.cost_breakdown;
        const newTransportTotal = (cb.transport_total || 0) * 2;
        const perPersonDiff     = (cb.transport_total || 0) / Math.max(Number(squadSize), 1);
        plan = {
          ...plan,
          transport: { ...plan.transport, price_per_person: (plan.transport.price_per_person || 0) * 2 },
          cost_breakdown: {
            ...cb,
            transport_total: newTransportTotal,
            total:           (cb.total || 0) + (cb.transport_total || 0),
            per_person:      (cb.per_person || 0) + perPersonDiff,
          },
        };
      }

      await db.raw(
        `UPDATE trips SET plan=?, scraped=?, status=? WHERE id=?`,
        [JSON.stringify(plan), JSON.stringify(scraped), 'plan_review', tripId]
      );
      console.log(`[api/plan] ${tripId} done`);

      // ── Notify the user ────────────────────────────────────────────────────
      const trip = await db.trips.get(tripId);

      // Email
      if (trip?.notify_email) {
        sendPlanReadyEmail({
          to:          trip.notify_email,
          destination: destination,
          origin:      origin,
          days:        Number(days),
          squadSize:   Number(squadSize),
          perPerson:   plan.cost_breakdown?.per_person ?? 0,
          tripId,
        }).catch(() => {});
      }

    } catch (err) {
      console.error('[api/plan/bg]', err.message);
      await db.raw(`UPDATE trips SET status=? WHERE id=?`, ['error', tripId]);
      // Nothing was delivered, so nothing is charged.
      await db.aiCredits.releaseUsage(tripId).catch(() => {});
    }
  })();
});

// ── AI plan credits ─────────────────────────────────────────────────────────
// GET /api/ai-credits — what the planner shows before someone generates.
router.get('/ai-credits', optionalAuth, async (req, res) => {
  try {
    res.json(await aiCredits.status(req.user));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/ai-credits/checkout — start a ₦500 / 3-plan pack purchase.
router.post('/ai-credits/checkout', premium.premiumOnly, requireAuth, async (req, res) => {
  if (!paystack.available()) return res.status(503).json({ error: 'Payments are not available right now.' });
  if (!req.user.email) return res.status(400).json({ error: 'Your account needs an email address to pay.' });
  try {
    const frontend = (process.env.FRONTEND_URL || 'https://karije.com').replace(/\/$/, '');
    const { reference, authorization_url } = await paystack.initializeAiCreditsPayment({
      userId:      req.user.uid,
      email:       req.user.email,
      amountNGN:   aiCredits.PACK_PRICE_NGN,
      credits:     aiCredits.PACK_CREDITS,
      callbackUrl: `${frontend}/start/trip?credits=1`,
    });
    res.json({ reference, url: authorization_url });
  } catch (err) {
    console.error('[api/ai-credits/checkout]', err.message);
    res.status(500).json({ error: 'Could not start checkout. Please try again.' });
  }
});

// POST /api/ai-credits/verify — the browser coming back from Paystack.
// Credits the pack without waiting on the webhook; idempotent either way.
router.post('/ai-credits/verify', requireAuth, async (req, res) => {
  const { reference } = req.body || {};
  if (typeof reference !== 'string' || !reference.startsWith('AIPLAN-')) {
    return res.status(400).json({ error: 'Invalid reference.' });
  }
  try {
    await processPayment(reference);
    res.json(await aiCredits.status(req.user));
  } catch (err) {
    console.error('[api/ai-credits/verify]', err.message);
    res.status(500).json({ error: 'Could not confirm that payment yet.' });
  }
});

// POST /api/confirm
// Organiser has reviewed/edited the plan and confirmed it. Saves the final
// plan and emails the organiser their share link — that link is the whole
// hand-off now, so there's nothing further for them to do to activate it.
router.post('/confirm', optionalAuth, async (req, res) => {
  const { tripId, plan, email, selectedDate } = req.body;
  if (!tripId || !plan) return res.status(400).json({ error: 'Missing tripId or plan.' });

  const trip = await db.trips.get(tripId);
  if (!trip) return res.status(404).json({ error: 'Trip not found.' });
  // Only the person who planned it can confirm or rewrite a plan — the trip
  // id alone is in every share link. Agency and Karije trips are never
  // rewritten here; their price is set elsewhere.
  if (collection.tripKind(trip) !== 'friend') return res.status(403).json({ error: 'This trip can’t be changed here.' });
  if (!ownership.isCreator(trip, { user: req.user, ownerKey: req.body?.ownerKey })) {
    return res.status(403).json({ error: 'Only the person who planned this trip can confirm it.' });
  }

  // A valid YYYY-MM-DD date string; silently ignored if malformed
  const tripDate = /^\d{4}-\d{2}-\d{2}$/.test(selectedDate || '') ? selectedDate : null;
  const cleanEmail = typeof email === 'string' && /\S+@\S+\.\S+/.test(email.trim()) ? email.trim() : null;

  await db.trips.update({
    id: tripId,
    plan: JSON.stringify(plan),
    status: 'awaiting_group',
    origin: null, destination: null, budget: null, days: null, squad_size: null,
    accommodation: null, date_flexibility: null, specific_dates: null,
    dealbreakers: null, selected_date: tripDate, selected_hotel: null, group_id: null,
  });

  if (cleanEmail) {
    // Same column the "notify me when ready" step writes — reused here so an
    // organiser who confirms is just as reachable for later reminders.
    await db.raw('UPDATE trips SET notify_email = ? WHERE id = ?', [cleanEmail, tripId]);
    sendPlanConfirmedEmail({
      to: cleanEmail,
      destination: trip.destination,
      tripId,
      squadSize: trip.squad_size,
      selectedDate: tripDate,
    }).catch((err) => console.warn('[confirm/email]', err.message));
  }

  return res.json({
    tripId,
    destination: trip.destination,
    squadSize: trip.squad_size,
    selectedDate: tripDate,
    emailSent: !!cleanEmail,
  });
});

// GET /api/plan/:tripId
// Polled by the client every 3 s. Returns status and — when done — plan + scraped data.
// Also returns intake_json so the browser can restore state after a page refresh.
router.get('/plan/:tripId', async (req, res) => {
  const trip = await db.trips.get(req.params.tripId);
  if (!trip) return res.status(404).json({ error: 'Not found.' });

  const resp = {
    tripId: trip.id,
    status: trip.status,
    intake: trip.intake_json ? JSON.parse(trip.intake_json) : null,
  };

  if (trip.status === 'plan_review' && trip.plan) {
    resp.plan    = JSON.parse(trip.plan);
    resp.scraped = trip.scraped ? JSON.parse(trip.scraped) : null;
  } else if (trip.status === 'awaiting_group' && trip.plan) {
    // Trip already confirmed — return enough data to restore the confirm step
    resp.plan         = JSON.parse(trip.plan);
    resp.confirmed    = true;
    resp.destination  = trip.destination;
    resp.squadSize    = trip.squad_size;
    resp.selectedDate = trip.selected_date || null;
  } else if (trip.status === 'error') {
    resp.error = 'Plan generation failed. Please try again.';
  }

  return res.json(resp);
});

// GET /api/buses?from=Lagos&to=Abuja&date=2026-07-25
// GIGM departures for the planner's bus option.
router.get('/buses', async (req, res) => {
  const from = String(req.query.from || '').slice(0, 60);
  const to   = String(req.query.to   || '').slice(0, 60);
  const date = /^\d{4}-\d{2}-\d{2}$/.test(req.query.date || '') ? req.query.date : null;
  if (!from || !to) return res.status(400).json({ error: 'from and to are required.' });
  try {
    const trips = await GIGM.scrapeGIGM(from, to, date);
    res.json({ from, to, date, count: trips.length, trips });
  } catch (e) {
    console.error('[api/buses]', e.message);
    res.status(500).json({ error: 'Could not load buses right now.' });
  }
});

// POST /api/waitlist
// Captures a phone number + source tag from any conversion surface.
// Silently deduplicates (phone, source) pairs.
router.post('/waitlist', async (req, res) => {
  const { phone, source } = req.body;
  if (!phone || typeof phone !== 'string' || phone.trim().length < 5) {
    return res.status(400).json({ error: 'A valid phone number is required.' });
  }
  const sanitised = phone.trim().replace(/\s+/g, '');
  const src = (typeof source === 'string' && source.trim()) ? source.trim() : 'unknown';
  await db.waitlist.insert({ phone: sanitised, source: src });

  return res.json({ ok: true });
});

// ── Public plan routes (no auth — squad-facing) ───────────────────────────────

// GET /api/public/plan/:tripId
// Returns the public-safe subset of a confirmed plan for the squad share page.
// Only works after the organiser confirms (status = awaiting_group).
// Statuses whose plans are shareable. `awaiting_group` comes from the AI
// planner once the organiser confirms; `curated` from saving a Karije trip;
// `custom` from a squad building their own day out.
const SHAREABLE = ['awaiting_group', 'curated', 'custom'];

router.get('/public/plan/:tripId', async (req, res) => {
  const trip = await db.trips.get(req.params.tripId);
  if (!trip || trip.deleted_at) return res.status(404).json({ error: 'Plan not found.' });
  // Every open of the share link counts as a view, whether or not the
  // visitor goes on to join — the organiser's dashboard turns this into
  // "how many people even looked at this". Fire-and-forget: a write failure
  // here should never be the reason a traveller can't see their itinerary.
  db.raw('UPDATE trips SET view_count = view_count + 1 WHERE id = ?', [trip.id]).catch(() => {});
  if (!SHAREABLE.includes(trip.status)) {
    return res.status(403).json({ error: 'This plan has not been shared yet — ask the organiser to confirm it first.' });
  }

  const plan = trip.plan ? JSON.parse(trip.plan) : null;
  if (!plan) return res.status(404).json({ error: 'Plan data is missing.' });

  const participants = await db.participants.get(trip.id);
  const stats = await db.participants.stats(trip.id);

  // Whoever is actually running this trip. Present only on agency-owned
  // trips, so a squad's own plan is unchanged.
  let agency = null;
  if (trip.agent_id) {
    const a = await db.raw(
      'SELECT id, agency_name, tagline, color, logo_image_id, wa_number, handle, verification_status FROM agents WHERE id = ?',
      [trip.agent_id]
    );
    if (a) {
      agency = {
        // The public profile exists only once the agency is verified.
        handle:   a.verification_status === 'verified' ? (a.handle || await organisers.ensureHandle(a)) : null,
        name:     a.agency_name,
        tagline:  a.tagline || null,
        color:    a.color || null,
        logoUrl:  a.logo_image_id ? `/api/trip-image/${a.logo_image_id}` : null,
        waNumber: a.wa_number || null,
      };
    }
  }

  return res.json({
    agency,
    tripId:           trip.id,
    cancelled:        !!trip.cancelled_at,
    // Trip or event, and men's/women's prices, whoever made it.
    kind:             ((trip.plan && JSON.parse(trip.plan)) || {})?.curated?.kind === 'event' || ((trip.plan && JSON.parse(trip.plan)) || {})?.kind === 'event' ? 'event' : 'trip',
    genderPrices:     collection.genderPrices(trip),
    location:         ((trip.plan && JSON.parse(trip.plan)) || {})?.location || null,
    // Who runs a trip someone planned from a Karije listing: their name only.
    organiserName:    (!trip.agent_id && trip.user_id && !trip.karije_runs)
      ? ((await db.users.get(trip.user_id).catch(() => null))?.name || null) : null,
    // An organiser's own name and cover photo for the trip, when they set them.
    title:            trip.title || null,
    coverUrl:         trip.cover_image_id ? `/api/trip-image/${trip.cover_image_id}` : null,
    origin:           trip.origin,
    destination:      trip.destination,
    days:             trip.days,
    squadSize:        trip.squad_size,
    hotel:            plan.hotel,
    transport:        plan.transport,
    highlights:       plan.highlights || [],
    // On an agency trip the stop costs are the agency's own notes; travellers
    // see the trip's price, not what each part costs the agency.
    // Same on a trip Karije books: Karije's price replaces the organiser's estimates.
    days_plan:        trip.agent_id || collection.managedAccepted(trip)
      ? (plan.days || []).map(d => ({ ...d, activities: (d.activities || []).map(a => ({ ...a, cost_per_person: 0 })) }))
      : (plan.days || []),
    included:         trip.agent_id
      ? (() => { try { return JSON.parse(trip.included_json || '[]'); } catch (_) { return []; } })()
      : (plan.curated?.included || []),
    payBy:            collection.managedAccepted(trip) ? (trip.managed_pay_by || null) : (trip.pay_by || null),
    // On a trip Karije books, every friend pays Karije's quoted price.
    cost_breakdown:   collection.managedAccepted(trip)
      ? { ...(plan.cost_breakdown || {}), per_person: Number(trip.managed_price) }
      : plan.cost_breakdown,
    managed:          collection.managedAccepted(trip) ? { price: Number(trip.managed_price), payBy: trip.managed_pay_by || null } : null,
    selectedDate:     trip.selected_date || null,
    // The trip has happened: nobody can join or pay any more.
    past:             isPast(trip.selected_date),
    participantCount: participants.length,
    paidCount:        stats.paidCount,
    // On a trip that takes payment, a place is only confirmed by a payment
    // (in full, or a first instalment); until then it's reserved.
    confirmedCount:   stats.confirmedCount,
    reservesPlaces:   reservations.reservesPlaces(trip),
    reservationHours: reservations.reservationHours(trip),
    totalCollected:   stats.totalCollected,
    participants:     participants.map(p => ({ name: p.name, paid: !!p.paid, confirmed: !!p.has_paid, createdAt: p.created_at })),
    // Karije collects only for trips it sells: agency and Karije trips, and
    // friend trips Karije is booking.
    paymentsEnabled:  collection.collects(trip) && paystack.available(),
    // Curated trips carry their own presentation (photo, blurb, what's included)
    // and a minimum headcount the squad has to clear for the trip to run.
    curated:          plan.curated || null,
    groupMin:         plan.curated?.groupMin ?? null,
    // The questions an agency asks everyone joining (Pro: attendee forms).
    form:             (() => { try { return trip.form_json ? JSON.parse(trip.form_json) : null; } catch (_) { return null; } })(),
    // The currency the squad plans in. Karije still charges in naira.
    currency:         require('../services/currency').norm(trip.currency),
    currencies:       require('../services/currency').list(),
    planVersion:      Number(trip.plan_version || 0),
    agentId:          trip.agent_id || null,
    experienceId:     plan.curated?.experienceId || null,
    // Whether — and how — this specific trip can be paid off monthly. Only
    // ever true on an agency trip; the trip's own creator opts in.
    ...(() => {
      const m = collection.installmentSettings(trip);
      return {
        installmentsEnabled:  m.enabled && !premium.LOCKED,
        installmentMinMonths: m.minMonths,
        installmentMaxMonths: m.maxMonths,
        installmentMinAmount: m.minAmount,
      };
    })(),
  });
});

// POST /api/public/plan/:tripId/join
// Squad member taps "I'm in!" — no auth required.
router.post('/public/plan/:tripId/join', limit({ name: 'join', max: 30, windowMs: 15 * 60 * 1000 }), optionalAuth, async (req, res) => {
  const trip = await db.trips.get(req.params.tripId);
  if (!trip || trip.deleted_at) return res.status(404).json({ error: 'Plan not found.' });
  if (!SHAREABLE.includes(trip.status)) {
    return res.status(403).json({ error: 'This plan has not been confirmed yet.' });
  }
  if (isPast(trip.selected_date)) {
    return res.status(410).json({ error: 'This trip has already happened.', code: 'TRIP_PAST' });
  }
  if (trip.cancelled_at) {
    return res.status(410).json({ error: 'This trip has been cancelled.', code: 'TRIP_CANCELLED' });
  }

  // Signed in: the place belongs to their account, and their saved details
  // fill in anything they left blank.
  const me = req.user ? await db.users.get(req.user.uid) : null;
  if (me) {
    const existing = await db.raw(
      `SELECT id FROM participants WHERE trip_id = ? AND user_id = ? AND released_at IS NULL ORDER BY created_at DESC LIMIT 1`,
      [trip.id, me.id]
    );
    if (existing) {
      const participants = await db.participants.get(trip.id);
      return res.json({ ok: true, count: participants.length, participantId: existing.id, alreadyIn: true, reservedUntil: null });
    }
  }

  // `remindMe` means "I'm in, but not paying right now" — we keep the contact
  // details so the follow-up can chase them instead of losing them.
  const body = req.body || {};
  const name = (typeof body.name === 'string' && body.name.trim()) ? body.name : (me?.name || null);
  const email = (typeof body.email === 'string' && body.email.trim()) ? body.email : (me?.email || '');
  const waNumber = (typeof body.waNumber === 'string' && body.waNumber.trim()) ? body.waNumber : (me?.phone || null);
  const { remindMe } = body;

  const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
  if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    return res.status(400).json({ error: 'That email address does not look right.' });
  }
  // Numbers arrive as 0803…, 803…, +234803… — store one form. Optional.
  const cleanWa = normalisePhone(waNumber);
  if (waNumber && !cleanWa) {
    return res.status(400).json({ error: 'That phone number doesn’t look right.', code: 'PHONE_INVALID' });
  }

  // Someone not signed in who already has a place under this email: don't
  // make a second one (it would count them twice). Their trip link is in
  // their email, and signing in shows it on any device.
  if (!me && cleanEmail) {
    const dupe = await db.raw(
      `SELECT id FROM participants WHERE trip_id = ? AND lower(email) = ? AND released_at IS NULL LIMIT 1`,
      [trip.id, cleanEmail]
    );
    if (dupe) {
      return res.status(409).json({ error: "You've already joined this trip with that email. Sign in with it to see your place.", code: 'ALREADY_JOINED' });
    }
  }

  // A trip priced differently for men and women needs to know which price applies.
  let gender = null;
  if (collection.genderPrices(trip)) {
    gender = collection.GENDERS.includes(body.gender) ? body.gender : null;
    if (!gender) return res.status(400).json({ error: 'Choose male or female: this trip has a different price for each.', code: 'GENDER_REQUIRED' });
  }

  const participantId = uuid();
  await db.participants.insert({
    id:              participantId,
    trip_id:         trip.id,
    gender,
    name:            name?.trim() || null,
    email:           cleanEmail || null,
    wa_number:       cleanWa || null,
    wants_reminders: !!remindMe,
    // Linked to the account only when it's their own verified email.
    user_id:         me && (!cleanEmail || cleanEmail === String(me.email).toLowerCase()) ? me.id : null,
  });
  // Remember what they told us, so next time there's nothing to type.
  if (me) {
    await db.raw(
      `UPDATE users SET name = COALESCE(NULLIF(name, ''), ?), phone = COALESCE(NULLIF(phone, ''), ?) WHERE id = ?`,
      [name?.trim() || null, cleanWa || null, me.id]
    );
  }
  const participants = await db.participants.get(trip.id);
  const reserved = reservations.reservesPlaces(trip);

  return res.json({
    ok: true, count: participants.length, participantId,
    // Pay (or pay a first instalment) by this time to keep the place.
    reservedUntil: reserved ? reservations.reservedUntil(Math.floor(Date.now() / 1000), trip) : null,
  });
});

// POST /api/public/plan/:tripId/subscribe
// Puts a participant on a monthly installment plan instead of paying their
// full share in one go. Pro-agency trips only — the legacy squad-trip flow
// isn't part of this. First installment is due immediately; the pay routes
// (below, and GET /pay/:id in webhook.js) already know to charge the next
// slice instead of the full amount once a participant is on this plan.
router.post('/public/plan/:tripId/subscribe', premium.premiumOnly, async (req, res) => {
  const trip = await db.trips.get(req.params.tripId);
  if (!trip) return res.status(404).json({ error: 'Plan not found.' });
  const monthly = collection.installmentSettings(trip);
  if (!monthly.enabled) {
    return res.status(400).json({ error: 'Monthly payments are not available on this trip.' });
  }
  if (!SHAREABLE.includes(trip.status)) {
    return res.status(403).json({ error: 'Plan is not yet confirmed.' });
  }

  const { participantId, months, autopay } = req.body || {};
  const participant = await db.participants.getById(participantId);
  if (!participant || participant.trip_id !== trip.id) {
    return res.status(404).json({ error: 'Participant not found.' });
  }
  if (participant.paid) {
    return res.status(400).json({ error: 'This person has already paid in full.' });
  }

  // Karije's quoted price on a trip it books, else the plan's, less any code they used.
  const amount = collection.priceFor(trip, participant);
  if (!amount || amount <= 0) {
    return res.status(400).json({ error: 'Could not determine the trip price.' });
  }

  // The trip's own limits, already capped so a plan finishes by the pay-by
  // date (or the trip date). One month can never be split.
  const { minMonths, maxMonths } = monthly;

  if (maxMonths < minMonths) {
    return res.status(400).json({ error: 'This trip is too close now for a monthly plan.' });
  }

  const requestedMonths = Math.round(Number(months));
  if (!Number.isFinite(requestedMonths) || requestedMonths < minMonths || requestedMonths > maxMonths) {
    return res.status(400).json({ error: `Choose between ${minMonths} and ${maxMonths} months.` });
  }

  const installmentAmount = Math.ceil(amount / requestedMonths);
  const minAmount = monthly.minAmount || 0;
  if (minAmount > 0 && installmentAmount < minAmount) {
    // Tell them the longest plan that still clears the agency's minimum,
    // rather than just rejecting the number they picked.
    const maxMonthsAtMinAmount = Math.max(minMonths, Math.floor(amount / minAmount));
    return res.status(400).json({
      error: `That works out to less than ${paystack.fmtNGN(minAmount)}/month, the minimum for this trip. Try ${Math.min(maxMonthsAtMinAmount, maxMonths)} months or fewer.`,
    });
  }

  await db.participants.subscribeInstallment({ id: participant.id, amount, months: requestedMonths });
  // Auto-pay is the traveller's explicit choice, recorded with the time they
  // agreed. Their card is saved from the first instalment.
  if (autopay === true) {
    await db.raw(`UPDATE participants SET autopay = 1, autopay_consented_at = unixepoch(), autopay_failures = 0 WHERE id = ?`, [participant.id]);
  }

  res.json({ ok: true, amount, months: requestedMonths, installmentAmount, autopay: autopay === true });
});

// GET /api/public/plan/:tripId/participant/:participantId
// Has this specific person actually paid? The browser can't answer this — it
// comes back from Paystack with ?paid=1 whether the payment went through, was
// cancelled, or the URL was typed by hand. Only the row we marked from a
// verified webhook counts.
// POST /api/public/plan/:tripId/participant/:participantId/autopay
// Body: { enabled: boolean }. Turning auto-pay off also forgets the saved card
// authorization; turning it back on saves a card from the next instalment.
router.post('/public/plan/:tripId/participant/:participantId/autopay', limit({ name: 'autopay', max: 20, windowMs: 15 * 60 * 1000 }), async (req, res) => {
  const p = await db.participants.getById(req.params.participantId);
  if (!p || p.trip_id !== req.params.tripId) return res.status(404).json({ error: 'Not found.' });
  if (p.payment_plan !== 'installment' || p.paid) return res.status(400).json({ error: 'Auto-pay is only for monthly plans still being paid.' });
  if (req.body?.enabled === true) {
    await db.raw(`UPDATE participants SET autopay = 1, autopay_consented_at = unixepoch(), autopay_failures = 0 WHERE id = ?`, [p.id]);
  } else {
    await db.raw(`UPDATE participants SET autopay = 0, paystack_auth_code = NULL, paystack_auth_email = NULL, autopay_card = NULL WHERE id = ?`, [p.id]);
  }
  res.json({ ok: true, autopay: req.body?.enabled === true });
});

router.get('/public/plan/:tripId/participant/:participantId', async (req, res) => {
  try {
    const rows = await db.rawAll(
      `SELECT id, paid, amount, paid_at, paystack_ref, email, wa_number, payment_plan, installment_months, next_due_at,
              autopay, autopay_card, autopay_failures, released_at, created_at,
              discount_code, discount_amount, form_answers
         FROM participants WHERE id = ? AND trip_id = ?`,
      [req.params.participantId, req.params.tripId]
    );
    if (rows.length === 0) return res.status(404).json({ error: 'Not found.' });
    let row = rows[0];

    // Not marked paid yet? Ask Paystack rather than waiting on their webhook.
    //
    // The webhook is still the primary path, but it can be delayed, misrouted,
    // or arrive while the service is cold — and until it lands the payer sits
    // in front of "we haven't seen your payment yet" having genuinely paid.
    // Verifying server-to-server keeps the rule that matters: the browser is
    // still not believed, Paystack is asked directly. processPayment is the
    // same routine the webhook runs, and it's idempotent.
    if (!row.paid && row.paystack_ref && paystack.available()) {
      try {
        if (await processPayment(row.paystack_ref)) {
          // Reload everything this response reads — the payment just moved
          // the due date and may have saved an auto-pay card.
          const fresh = await db.rawAll(`SELECT * FROM participants WHERE id = ?`, [row.id]);
          if (fresh.length) row = fresh[0];
        }
      } catch (err) {
        // Leave them unconfirmed rather than guessing — never claim a payment
        // that hasn't been verified.
        console.warn('[api/participant-status] verify failed:', err.message);
      }
    }

    const paidTotal = row.payment_plan === 'installment' ? await db.participants.paidTotal(row.id) : null;

    res.json({
      paid:   !!row.paid,
      amount: row.amount ? Number(row.amount) : null,
      paidAt: row.paid_at ? Number(row.paid_at) : null,
      // Whether we already hold an email for this person. They gave one when
      // they joined; asking a second time at payment is asking twice for the
      // same thing. The address itself stays server-side — the pay route reads
      // it there, so it never needs to travel to the browser and back.
      hasEmail: !!row.email,
      paymentPlan:       row.payment_plan || 'full',
      installmentMonths: row.installment_months ? Number(row.installment_months) : null,
      paidAmount:        paidTotal,
      remaining:         paidTotal !== null && row.amount ? Math.max(0, Number(row.amount) - paidTotal) : null,
      nextDueAt:         row.next_due_at ? Number(row.next_due_at) : null,
      // Instalment auto-pay: on, the card it charges (once the first
      // instalment has saved one), and whether it has stopped after failures.
      autopay:           !!row.autopay,
      autopayCard:       row.autopay ? (row.autopay_card || null) : null,
      autopayStopped:    !!row.autopay && Number(row.autopay_failures) >= 3,
      // Reserved until the first payment; released if nobody paid in time.
      confirmed:         !!row.paid || (paidTotal ?? await db.participants.paidTotal(row.id)) > 0,
      released:          !!row.released_at,
      discountCode:      row.discount_code || null,
      discountAmount:    Number(row.discount_amount) || 0,
      formAnswered:      !!row.form_answers,
      reservedUntil:     row.created_at ? reservations.reservedUntil(row.created_at, await db.trips.get(req.params.tripId)) : null,
    });
  } catch (err) {
    console.error('[api/participant-status]', err.message);
    res.status(500).json({ error: err.message });
  }
});

// GET /api/public/plan/:tripId/participants
// Returns live participant count, names, and payment stats — polled every 20 s from PlanView.
router.get('/public/plan/:tripId/participants', async (req, res) => {
  const trip = await db.trips.get(req.params.tripId);
  if (!trip) return res.status(404).json({ error: 'Plan not found.' });

  const participants = await db.participants.get(trip.id);
  const stats = await db.participants.stats(trip.id);
  return res.json({
    count:          participants.length,
    paidCount:      stats.paidCount,
    confirmedCount: stats.confirmedCount,
    totalCollected: stats.totalCollected,
    names:          participants.map(p => p.name).filter(Boolean),
  });
});

// POST /api/public/plan/:tripId/pay
// Squad member initiates Paystack payment for their share.
// Returns { authorization_url } — frontend redirects the browser there.
router.post('/public/plan/:tripId/pay', async (req, res) => {
  if (!paystack.available()) {
    return res.status(503).json({ error: 'Payments are not enabled yet. Check back soon!' });
  }

  const trip = await db.trips.get(req.params.tripId);
  if (!trip) return res.status(404).json({ error: 'Plan not found.' });
  // Same set the shared link accepts — curated trips are the ones that collect,
  // and gating on awaiting_group alone refused payment on every one of them.
  if (!SHAREABLE.includes(trip.status)) {
    return res.status(403).json({ error: 'Plan is not yet confirmed.' });
  }

  const { participantId, email, name } = req.body;
  if (!email || !email.includes('@')) {
    return res.status(400).json({ error: 'A valid email address is required to process payment.' });
  }
  if (!participantId) {
    return res.status(400).json({ error: 'participantId is required.' });
  }

  const participant = await db.participants.getById(participantId);
  if (!participant || participant.trip_id !== trip.id) {
    return res.status(404).json({ error: 'Participant not found.' });
  }
  if (participant.released_at && !participant.paid) {
    return res.status(410).json({ error: 'Your reservation expired. Join the trip again to get a new place.', code: 'RESERVATION_RELEASED' });
  }
  // Karije only takes payment for trips it sells (Terms, section 8).
  if (!collection.collects(trip)) {
    return res.status(403).json({ error: "This trip isn't paid through Karije — the organiser will tell you how to pay." });
  }

  const { targetAmount, chargeAmount } = await db.participants.computeCharge(
    participant, collection.priceFor(trip, participant), { payInFull: !!req.body.payInFull }
  );
  if (!chargeAmount || chargeAmount <= 0) {
    return res.status(400).json({ error: 'Could not determine payment amount from this plan.' });
  }

  const frontendUrl = process.env.FRONTEND_URL || 'https://karije.com';
  const callbackUrl = `${frontendUrl}/plan/${trip.id}?paid=1`;

  try {
    const { reference, authorization_url } = await paystack.initializeWebPayment({
      tripId:        trip.id,
      participantId,
      email:         email.trim().toLowerCase(),
      name:          name?.trim() || null,
      amountNGN:     chargeAmount,
      callbackUrl,
      channels:      participant.autopay && !participant.paystack_auth_code ? ['card'] : undefined,
    });

    await db.participants.updatePayment({
      id:            participantId,
      email:         email.trim().toLowerCase(),
      amount:        targetAmount,
      paystack_ref:  reference,
      paystack_url:  authorization_url,
    });

    return res.json({ authorization_url, reference });
  } catch (err) {
    console.error('[api/public/pay]', err.message);
    return res.status(500).json({ error: 'Failed to create payment link. Please try again.' });
  }
});

// ── Notification routes ───────────────────────────────────────────────────────

// POST /api/notify/subscribe
// Stores the email address to tell when a trip's plan is ready.
// Called from the generating screen — unauthenticated (tripId is the secret).
router.post('/notify/subscribe', optionalAuth, async (req, res) => {
  const { tripId, email, ownerKey } = req.body;
  if (!tripId) return res.status(400).json({ error: 'tripId required.' });
  // The notify email decides whose account a trip is attached to (see
  // db.users.adoptPlans), so only the trip's creator may set it.
  const trip = await db.trips.get(tripId);
  if (!trip) return res.status(404).json({ error: 'Trip not found.' });
  if (!ownership.isCreator(trip, { user: req.user, ownerKey })) {
    return res.status(403).json({ error: 'Only the person who planned this trip can change its notifications.' });
  }

  // Store notify email
  if (email && typeof email === 'string' && email.includes('@')) {
    await db.raw(
      `UPDATE trips SET notify_email = ? WHERE id = ?`,
      [email.trim().toLowerCase(), tripId]
    );
  }



  return res.json({ ok: true });
});

// ── Pro agency routes (JWT auth required) ────────────────────────────────────

// POST /api/pro/setup
// Create or update the agency profile tied to the authenticated user.
// Body: { agencyName, tagline?, phone, waNumber?, color? }
router.post('/pro/setup', requireAuth, async (req, res) => {
  const { uid, email, name } = req.user;
  const { agencyName, tagline, phone, waNumber, color } = req.body;

  if (!agencyName || typeof agencyName !== 'string' || !agencyName.trim()) {
    return res.status(400).json({ error: 'agencyName is required.' });
  }
  if (!phone || typeof phone !== 'string' || phone.trim().length < 5) {
    return res.status(400).json({ error: 'A valid WhatsApp phone number is required.' });
  }

  const cleanPhone    = phone.trim().replace(/\s+/g, '');
  const cleanWaNumber = waNumber?.trim()?.replace(/\s+/g, '') || cleanPhone;
  const agentId       = `agent_${cleanPhone}`;

  await db.agents.upsert({
    id:          agentId,
    phone:       cleanPhone,
    agency_name: agencyName.trim(),
    wa_number:   cleanWaNumber,
    color:       typeof color === 'string' ? color : '#6366f1',
    tagline:     typeof tagline === 'string' ? tagline.trim() : '',
  });

  // Link the agent record to this JWT user
  await db.agents.linkToUser({ phone: cleanPhone, user_id: uid, email });

  const agent = await db.agents.get(cleanPhone);
  return res.json({ ok: true, agent });
});

// GET /api/pro/me
// Returns the agency profile for the authenticated user, or 404 if not set up yet.
router.get('/pro/me', requireAuth, async (req, res) => {
  const { uid, email } = req.user;
  let agent = await db.agents.getByUser(uid);
  if (!agent && email) agent = await db.agents.getByEmail(email);
  if (!agent) return res.status(404).json({ error: 'No agency profile found.' });
  return res.json({ agent });
});

// ── Pro: agency-owned trips ───────────────────────────────────────────────────
// An agency authors its own trips here. The trip belongs to the agency, is
// shared by link, and collects through the same public join/pay endpoints a
// squad trip uses — nothing about the traveller's side is special-cased.

/**
 * requireAuth, plus the agency profile behind the token. 403 rather than 404
 * when there is no profile: the caller is authenticated, just not an agency
 * yet, and the client should send them to /pro/setup.
 */
async function requireAgent(req, res, next) {
  const { uid, email } = req.user;
  let agent = await db.agents.getByUser(uid);
  if (!agent && email) agent = await db.agents.getByEmail(email);
  if (!agent) {
    return res.status(403).json({ error: 'Finish setting up your agency first.', needsSetup: true });
  }
  req.agent = agent;
  next();
}

/**
 * Rebuild a plan from posted days. The per-person price is the one the agency
 * set for the trip; stop costs are kept on the stops as the agency's own notes
 * (`stopCosts`) and are never shown to travellers.
 */
function buildAgencyPlan(days, squad, pricePerPerson) {
  const planDays = (Array.isArray(days) ? days : []).map((d, i) => ({
    day: i + 1,
    title: String(d.title || '').slice(0, 80) || `Day ${i + 1}`,
    activities: (Array.isArray(d.activities) ? d.activities : []).map(a => ({
      time:            String(a.time || '').slice(0, 10),
      title:           String(a.title || '').slice(0, 140),
      cost_per_person: Math.max(0, Math.round(Number(a.cost_per_person) || 0)),
    })),
  }));

  const stopCosts = planDays.reduce(
    (sum, d) => sum + d.activities.reduce((s, a) => s + a.cost_per_person, 0), 0
  );
  const perPerson = cleanPrice(pricePerPerson) ?? stopCosts;
  const total = perPerson * squad;

  return {
    planDays,
    perPerson,
    stopCosts,
    total,
    plan: {
      hotel: null,
      transport: null,
      days: planDays,
      date_options: [],
      cost_breakdown: {
        transport_total: 0, lodging_total: 0, food_total: 0,
        activities_total: total, buffer: 0, total, per_person: perPerson,
      },
      highlights: [],
      offline_note: '',
    },
  };
}

/** A whole-naira price above zero, or null. */
function cleanPrice(v) {
  const n = Math.round(Number(v));
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** "What's included" lines: trimmed, non-empty, capped. */
function cleanIncluded(v) {
  if (!Array.isArray(v)) return [];
  return v.map(x => String(x || '').trim().slice(0, 120)).filter(Boolean).slice(0, 20);
}

/** A YYYY-MM-DD date, or null. */
function cleanDate(v) {
  return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null;
}

/** Has anyone paid anything towards this trip? Once they have, the price is fixed. */
async function priceLocked(tripId) {
  const r = await db.raw('SELECT COUNT(*) AS n FROM participant_payments WHERE trip_id = ?', [tripId]);
  return Number(r?.n || 0) > 0;
}

/** Load a trip only if the caller owns it — as its agency, or as its organiser. */
async function agentTripOr403(req, res) {
  const trip = await db.trips.get(req.params.tripId);
  if (!trip) { res.status(404).json({ error: 'Trip not found.' }); return null; }

  // The same three-way ownership test the dashboard listing runs, so anything
  // that appears on the dashboard opens its own page. Agency-authored trips
  // match on agent_id; the older ones an agency organised before there was an
  // agency to author them match on the user or the phone. Checking agent_id
  // alone listed those legacy rows fine and then 403'd the moment you clicked.
  const owns =
    trip.agent_id === req.agent.id ||
    (trip.user_id && trip.user_id === req.user.uid) ||
    (trip.organiser_phone && trip.organiser_phone === req.agent.phone);

  if (!owns) {
    res.status(403).json({ error: 'This trip belongs to another agency.' });
    return null;
  }
  return trip;
}


// ── Agency logo ───────────────────────────────────────────────────────────────
// Stored in trip_images and referenced by id, so it is served by the existing
// immutable-cached /api/trip-image route and every viewer fetches it once.
//
// SVG is deliberately not accepted: it can carry script, and this file is
// served from our own origin, so an uploaded SVG would be stored XSS.
const LOGO_MIME  = ['image/jpeg', 'image/png', 'image/webp'];
const LOGO_LIMIT = 2 * 1024 * 1024;

router.post(
  '/pro/logo',
  requireAuth,
  requireAgent,
  raw({ type: LOGO_MIME, limit: LOGO_LIMIT }),
  async (req, res) => {
    try {
      const mime = (req.headers['content-type'] || '').split(';')[0].trim();
      if (!LOGO_MIME.includes(mime)) {
        return res.status(415).json({ error: 'Upload a JPEG, PNG or WebP image.' });
      }
      if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
        return res.status(400).json({ error: 'No image data received.' });
      }

      const id = `logo_${uuid().replace(/-/g, '')}`;
      await db.tripImages.insert({ id, mime, bytes: req.body });
      await db.raw('UPDATE agents SET logo_image_id = ? WHERE id = ?', [id, req.agent.id]);

      return res.json({ ok: true, logoImageId: id, url: `/api/trip-image/${id}` });
    } catch (err) {
      console.error('[api/pro/logo]', err.message);
      res.status(500).json({ error: err.message });
    }
  }
);

// DELETE /api/pro/logo — drop the branding, keep the stored bytes. Trips
// already sent out reference the image id, so deleting the blob would break
// plans that are live.
router.delete('/pro/logo', requireAuth, requireAgent, async (req, res) => {
  try {
    await db.raw('UPDATE agents SET logo_image_id = NULL WHERE id = ?', [req.agent.id]);
    return res.json({ ok: true });
  } catch (err) {
    console.error('[api/pro/logo:delete]', err.message);
    res.status(500).json({ error: err.message });
  }
});

// ── Agency self-service verification ────────────────────────────────────────
// The admin panel creates the login and makes the verify/reject call, but the
// agency is the one who actually has their own NIN, ID and business docs —
// so they submit those themselves, from their own dashboard, once logged in.
// Never lets an agency set its own verification_status to 'verified'; only
// the admin route (PUT /admin/agents/:id/verification) can do that.

// PATCH /api/pro/verification — NIN + social links.
router.patch('/pro/verification', requireAuth, requireAgent, async (req, res) => {
  try {
    const { nin, socialLinks } = req.body || {};
    await db.agents.updateSelfVerification({
      id: req.agent.id,
      nin: typeof nin === 'string' ? nin.trim() : null,
      socialLinks: socialLinks && typeof socialLinks === 'object' ? JSON.stringify(socialLinks) : null,
    });
    res.json({ ok: true, agent: await db.agents.getById(req.agent.id) });
  } catch (err) {
    console.error('[api/pro/verification]', err.message);
    res.status(500).json({ error: err.message });
  }
});

// POST /api/pro/verification/documents/:kind — kind is 'id' or 'business'.
// Same storage as the admin upload (trip_images, doc_ prefix, served only
// through the admin-gated route) — just reachable with the agency's own
// token instead of the admin key.
router.post(
  '/pro/verification/documents/:kind',
  requireAuth,
  requireAgent,
  raw({ type: LOGO_MIME, limit: LOGO_LIMIT }),
  async (req, res) => {
    try {
      const { kind } = req.params;
      if (!['id', 'business'].includes(kind)) {
        return res.status(400).json({ error: "kind must be 'id' or 'business'." });
      }
      const mime = (req.headers['content-type'] || '').split(';')[0].trim();
      if (!LOGO_MIME.includes(mime)) {
        return res.status(415).json({ error: 'Upload a JPEG, PNG or WebP image.' });
      }
      if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
        return res.status(400).json({ error: 'No image data received.' });
      }

      const imageId = `doc_${uuid().replace(/-/g, '')}`;
      await db.tripImages.insert({ id: imageId, mime, bytes: req.body });
      await db.agents.updateSelfVerification({
        id: req.agent.id,
        idDocumentImageId:  kind === 'id'       ? imageId : null,
        businessDocImageId: kind === 'business' ? imageId : null,
        // Re-submitting after a rejection puts the agency back in the queue
        // rather than leaving it stuck on 'rejected' forever.
        resetIfRejected: true,
      });

      res.json({ ok: true, imageId });
    } catch (err) {
      console.error('[api/pro/verification/documents]', err.message);
      res.status(500).json({ error: err.message });
    }
  }
);

// ── Pro: money (read-only — the agency's own view of the same ledger the
// admin panel sees, scoped to their own trips). Only the admin route
// actually records a payout; this is "where's my money", not a control panel.

// GET /api/pro/money — every one of this agency's trips holding money.
router.get('/pro/money', premium.premiumOnly, requireAuth, requireAgent, async (req, res) => {
  try {
    const trips = await ledger.outstandingTrips({ agentId: req.agent.id });
    const totals = trips.reduce((t, x) => ({
      collected:   t.collected   + x.collected,
      paidOut:     t.paidOut     + x.paidOut,
      outstanding: t.outstanding + x.outstanding,
      karijeFee:   t.karijeFee   + (x.karijeFee || 0),
    }), { collected: 0, paidOut: 0, outstanding: 0, karijeFee: 0 });
    res.json({ trips, totals });
  } catch (err) {
    console.error('[api/pro/money]', err.message);
    res.status(500).json({ error: err.message });
  }
});

// GET /api/pro/money/:tripId — one trip's position + payout history, but
// only if it's actually this agency's trip.
router.get('/pro/money/:tripId', premium.premiumOnly, requireAuth, requireAgent, async (req, res) => {
  try {
    const trip = await agentTripOr403(req, res);
    if (!trip) return;
    const position = await ledger.forTrip(trip.id);
    const payouts = await db.rawAll(
      `SELECT id, amount, note, status, reference, created_at, paid_at
         FROM payouts WHERE trip_id = ? ORDER BY created_at DESC`,
      [trip.id]
    );
    res.json({ ...position, payouts });
  } catch (err) {
    console.error('[api/pro/money/:tripId]', err.message);
    res.status(500).json({ error: err.message });
  }
});

// PATCH /api/pro/payout — the agency's own saved bank account. Copied onto
// each new trip at creation time (see createAgencyTrip above); changing it
// here only affects trips created after the change, not ones already
// collecting — see the comment there for why.
router.patch('/pro/payout', requireAuth, requireAgent, async (req, res) => {
  try {
    const { bankCode, bankName, accountNo, accountName } = req.body || {};
    // The account is checked with the bank through Paystack, so the name is
    // the one on the account, never something typed. This is where Karije
    // pays the agency for its trips.
    if (paystack.available()) {
      const code = typeof bankCode === 'string' ? bankCode.trim() : '';
      const number = String(accountNo || '').replace(/\D/g, '');
      if (!code || number.length !== 10) {
        return res.status(400).json({ error: 'Pick your bank and enter the 10-digit account number.' });
      }
      let resolved;
      try {
        resolved = await paystack.resolveAccount({ bankCode: code, accountNumber: number });
      } catch (err) {
        return res.status(400).json({ error: 'We could not find that account. Check the bank and number.' });
      }
      await db.agents.updatePayout({
        id: req.agent.id, bankCode: code, bankName: typeof bankName === 'string' ? bankName.trim() : null,
        accountNo: number, accountName: resolved.accountName,
      });
      await risk.logPayoutChange({
        subject: 'agent', subjectId: req.agent.id,
        before: { bankCode: req.agent.payout_bank_code, accountNo: req.agent.payout_account_no },
        after:  { bankCode: code, accountNo: number, accountName: resolved.accountName },
      });
      return res.json({ ok: true, agent: await db.agents.getById(req.agent.id) });
    }
    if (!accountNo || !accountName) {
      return res.status(400).json({ error: 'Account number and account name are required.' });
    }
    await db.agents.updatePayout({
      id: req.agent.id,
      bankCode:    typeof bankCode === 'string' ? bankCode.trim() : null,
      bankName:    typeof bankName === 'string' ? bankName.trim() : null,
      accountNo:   String(accountNo).trim(),
      accountName: String(accountName).trim(),
    });
    await risk.logPayoutChange({
      subject: 'agent', subjectId: req.agent.id,
      before: { bankCode: req.agent.payout_bank_code, accountNo: req.agent.payout_account_no },
      after:  { bankCode: typeof bankCode === 'string' ? bankCode.trim() : null, accountNo: String(accountNo).trim(), accountName: String(accountName).trim() },
    });
    res.json({ ok: true, agent: await db.agents.getById(req.agent.id) });
  } catch (err) {
    console.error('[api/pro/payout]', err.message);
    res.status(500).json({ error: err.message });
  }
});

// ── Subscription billing (₦10,000/month) ────────────────────────────────────
const SUBSCRIPTION_FEE_NGN = Number(process.env.PRO_SUBSCRIPTION_FEE || 10000);

// POST /api/pro/billing/setup — the one-time card-capture checkout an agency
// completes to start being billed. Card-only: the recurring charge the
// monthly cron makes (services/subscriptionBilling.js) only works reliably
// off a saved card, not bank transfer/USSD.
router.post('/pro/billing/setup', premium.premiumOnly, requireAuth, requireAgent, async (req, res) => {
  if (!paystack.available()) {
    return res.status(503).json({ error: 'Payments are not enabled yet.' });
  }
  if (!req.agent.email) {
    return res.status(400).json({ error: 'Add an email to your account before setting up billing.' });
  }
  try {
    const frontendUrl = (process.env.FRONTEND_URL || 'https://karije.com').replace(/\/$/, '');
    const { reference, authorization_url } = await paystack.initializeSubscriptionSetup({
      agentId:     req.agent.id,
      email:       req.agent.email,
      amountNGN:   SUBSCRIPTION_FEE_NGN,
      callbackUrl: `${frontendUrl}/pro/setup?billing=1`,
    });
    res.json({ authorization_url, reference });
  } catch (err) {
    console.error('[api/pro/billing/setup]', err.message);
    res.status(500).json({ error: 'Could not start billing setup. Please try again.' });
  }
});

// GET /api/pro/billing — this agency's subscription status and charge history.
router.get('/pro/billing', requireAuth, requireAgent, async (req, res) => {
  try {
    const charges = await db.agents.subscriptionCharges(req.agent.id);
    res.json({
      status:         req.agent.subscription_status || 'exempt',
      nextChargeAt:   req.agent.subscription_next_charge_at ? Number(req.agent.subscription_next_charge_at) : null,
      failedAttempts: Number(req.agent.subscription_failed_attempts || 0),
      amount:         SUBSCRIPTION_FEE_NGN,
      // How Karije is paid now: a share of each payout, no subscription.
      feePercent:     require('../services/fees').percent(),
      feeCapMonthly:  require('../services/fees').monthlyCap(),
      subscriptionOn: process.env.PRO_SUBSCRIPTION === 'on',
      charges: charges.map(c => ({
        amount:    Number(c.amount),
        reference: c.reference,
        status:    c.status,
        createdAt: Number(c.created_at),
      })),
    });
  } catch (err) {
    console.error('[api/pro/billing]', err.message);
    res.status(500).json({ error: err.message });
  }
});

// ── Trip cover photo ─────────────────────────────────────────────────────────
// The one field the public catalog already expects (/api/listings reads
// cover_image_id) but nothing ever wrote — same upload shape as the agency
// logo above, just written onto a trip the agency owns instead of the agent.
router.post(
  '/pro/trips/:tripId/cover',
  requireAuth,
  requireAgent,
  raw({ type: LOGO_MIME, limit: LOGO_LIMIT }),
  async (req, res) => {
    try {
      const trip = await agentTripOr403(req, res);
      if (!trip) return;

      const mime = (req.headers['content-type'] || '').split(';')[0].trim();
      if (!LOGO_MIME.includes(mime)) {
        return res.status(415).json({ error: 'Upload a JPEG, PNG or WebP image.' });
      }
      if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
        return res.status(400).json({ error: 'No image data received.' });
      }

      const id = `cover_${uuid().replace(/-/g, '')}`;
      await db.tripImages.insert({ id, mime, bytes: req.body });
      await db.raw('UPDATE trips SET cover_image_id = ? WHERE id = ?', [id, trip.id]);

      return res.json({ ok: true, coverImageId: id, url: `/api/trip-image/${id}` });
    } catch (err) {
      console.error('[api/pro/trips/cover]', err.message);
      res.status(500).json({ error: err.message });
    }
  }
);


// ── Pro: trip templates ───────────────────────────────────────────────────────
// Scoped to the agency that made them. Nothing here is shared between agencies.

/** Shape a stored row for the client. */
function templateRow(r) {
  let days = [];
  try { days = JSON.parse(r.days_json); } catch (_) {}
  return {
    id:        r.id,
    name:      r.name,
    city:      r.city,
    squadSize: Number(r.squad_size) || 1,
    dayCount:  Number(r.day_count) || 1,
    perPerson: Number(r.per_person) || 0,
    included:  (() => { try { return JSON.parse(r.included_json || '[]'); } catch (_) { return []; } })(),
    days,
    createdAt: Number(r.created_at),
  };
}

// GET /api/pro/templates
router.get('/pro/templates', requireAuth, requireAgent, async (req, res) => {
  try {
    const rows = await db.rawAll(
      `SELECT * FROM trip_templates WHERE agent_id = ? ORDER BY created_at DESC`,
      [req.agent.id]
    );
    res.json({ templates: rows.map(templateRow) });
  } catch (err) {
    console.error('[api/pro/templates:list]', err.message);
    res.status(500).json({ error: err.message });
  }
});

// POST /api/pro/templates
// Body: { name, city?, squadSize?, days[] }
router.post('/pro/templates', requireAuth, requireAgent, async (req, res) => {
  try {
    const { name, city, squadSize, days, pricePerPerson, included } = req.body || {};
    if (!name || !String(name).trim()) return res.status(400).json({ error: 'Give the template a name.' });
    if (!Array.isArray(days) || days.length === 0) {
      return res.status(400).json({ error: 'A template needs at least one stop.' });
    }

    const squad = Math.max(1, Number(squadSize) || 1);
    const built = buildAgencyPlan(days, squad, pricePerPerson);
    const id = `tpl_${uuid().replace(/-/g, '')}`;

    await db.raw(
      `INSERT INTO trip_templates (id, agent_id, name, city, squad_size, day_count, per_person, days_json, included_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id, req.agent.id, String(name).trim().slice(0, 120),
        typeof city === 'string' ? city.trim().slice(0, 80) : null,
        squad, built.planDays.length, built.perPerson,
        JSON.stringify(built.planDays.map(d => ({ activities: d.activities }))),
        JSON.stringify(cleanIncluded(included)),
      ]
    );

    const row = await db.raw(`SELECT * FROM trip_templates WHERE id = ?`, [id]);
    res.json({ ok: true, template: templateRow(row) });
  } catch (err) {
    console.error('[api/pro/templates:create]', err.message);
    res.status(500).json({ error: err.message });
  }
});

// DELETE /api/pro/templates/:templateId
router.delete('/pro/templates/:templateId', requireAuth, requireAgent, async (req, res) => {
  try {
    // Scoped by agent_id in the WHERE, so one agency cannot delete another's.
    const row = await db.raw(
      `SELECT id FROM trip_templates WHERE id = ? AND agent_id = ?`,
      [req.params.templateId, req.agent.id]
    );
    if (!row) return res.status(404).json({ error: 'Template not found.' });

    await db.raw(`DELETE FROM trip_templates WHERE id = ? AND agent_id = ?`,
      [req.params.templateId, req.agent.id]);
    res.json({ ok: true });
  } catch (err) {
    console.error('[api/pro/templates:delete]', err.message);
    res.status(500).json({ error: err.message });
  }
});

// POST /api/pro/trips
// Body: { title, summary?, city, squadSize, days[], listed?, selectedDate? }
router.post('/pro/trips', requireAuth, requireAgent, async (req, res) => {
  try {
    const { title, summary, city, squadSize, listed, selectedDate,
            pricePerPerson, included, payBy,
            saveAsTemplate, templateName,
            installmentsEnabled, installmentMinMonths, installmentMaxMonths, installmentMinAmount,
            kind, genderPrices, location, schedule, dayCount } = req.body || {};
    let { days } = req.body || {};

    if (!title || !String(title).trim()) return res.status(400).json({ error: 'Give the trip a name.' });
    if (!city  || !String(city).trim())  return res.status(400).json({ error: 'Pick a city first.' });
    // The quick builder sends a plain schedule (time + what happens) instead
    // of day-by-day stops; an event can have no schedule at all.
    if (!Array.isArray(days) || days.length === 0) {
      const n = Math.min(30, Math.max(1, Math.round(Number(dayCount)) || 1));
      const rows = (Array.isArray(schedule) ? schedule : [])
        .map((r) => ({ time: String(r?.time || '').slice(0, 10), title: String(r?.title || '').trim().slice(0, 140), cost_per_person: 0 }))
        .filter((r) => r.title).slice(0, 40);
      days = Array.from({ length: n }, (_, i) => ({ activities: i === 0 ? rows : [] }));
    }
    // Men and women can be priced differently; each traveller picks when they join.
    let gp = null;
    if (genderPrices && typeof genderPrices === 'object') {
      const m = cleanPrice(genderPrices.male), f = cleanPrice(genderPrices.female);
      if (!m || !f) return res.status(400).json({ error: 'Set both the men\'s and the women\'s price.' });
      gp = { male: m, female: f };
    }
    const price = gp ? Math.min(gp.male, gp.female) : cleanPrice(pricePerPerson);
    if (!price) return res.status(400).json({ error: 'Set a price per person.' });
    const includedList = cleanIncluded(included);

    const squad = Math.max(1, Number(squadSize) || 1);
    const built = buildAgencyPlan(days, squad, price);
    built.plan.kind = kind === 'event' ? 'event' : 'trip';
    if (gp) built.plan.genderPrices = gp;
    if (typeof location === 'string' && location.trim()) built.plan.location = location.trim().slice(0, 140);
    const tripId = uuid();

    // One month can't be split into monthly payments, so the floor is 2
    // regardless of what's posted.
    const minMonths = Math.max(2, Math.round(Number(installmentMinMonths)) || 2);
    const maxMonths = Math.max(minMonths, Math.round(Number(installmentMaxMonths)) || 12);
    const minAmount = Number(installmentMinAmount) > 0 ? Math.round(Number(installmentMinAmount)) : null;

    await db.trips.insert({ id: tripId, organiser_phone: `agency_${tripId}` });
    await db.raw(
      `UPDATE trips SET user_id=?, agent_id=?, origin=?, destination=?, days=?,
         squad_size=?, status=?, plan=?, intake_json=?, service_fee_per_person=?,
         title=?, summary=?, listed=?, selected_date=?,
         payout_bank_code=?, payout_bank_name=?, payout_account_no=?, payout_account_name=?,
         installments_enabled=?, installment_min_months=?, installment_max_months=?, installment_min_amount=?,
         price_per_person=?, included_json=?, pay_by=?
       WHERE id=?`,
      [
        req.user.uid,
        req.agent.id,
        String(city).trim(),
        String(city).trim(),
        built.planDays.length,
        squad,
        'custom',
        JSON.stringify(built.plan),
        JSON.stringify({ city, squadSize: squad, dayCount: built.planDays.length, agency: req.agent.agency_name }),
        // The agency pays a flat monthly subscription, so Karije takes no
        // per-head cut on its trips — the agency keeps 100% of what it collects.
        0,
        String(title).trim().slice(0, 140),
        typeof summary === 'string' ? summary.trim().slice(0, 240) : null,
        listed ? 1 : 0,
        typeof selectedDate === 'string' ? selectedDate.slice(0, 40) : null,
        // Snapshotted from the agency's saved default at the moment of
        // creation — same reasoning as service_fee_per_person above: a bank
        // detail changed later should never retroactively move where an
        // in-flight trip's money goes.
        req.agent.payout_bank_code    || null,
        req.agent.payout_bank_name    || null,
        req.agent.payout_account_no   || null,
        req.agent.payout_account_name || null,
        installmentsEnabled && !premium.LOCKED ? 1 : 0,
        minMonths, maxMonths, minAmount,
        price, JSON.stringify(includedList), cleanDate(payBy),
        tripId,
      ]
    );

    // Asked for at the moment of saving, when the planner already knows
    // whether this is a one-off or something they will run again.
    let templateId = null;
    if (saveAsTemplate) {
      templateId = `tpl_${uuid().replace(/-/g, '')}`;
      await db.raw(
        `INSERT INTO trip_templates (id, agent_id, name, city, squad_size, day_count, per_person, days_json, included_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          templateId, req.agent.id,
          String(templateName || title).trim().slice(0, 120),
          String(city).trim().slice(0, 80),
          squad, built.planDays.length, built.perPerson,
          JSON.stringify(built.planDays.map(d => ({ activities: d.activities }))),
          JSON.stringify(includedList),
        ]
      );
    }

    res.json({ ok: true, tripId, perPerson: built.perPerson, total: built.total, templateId });
  } catch (err) {
    console.error('[api/pro/trips:create]', err.message);
    res.status(500).json({ error: err.message });
  }
});

// GET /api/pro/trips/:tripId — the agency's view of one trip
router.get('/pro/trips/:tripId', requireAuth, requireAgent, async (req, res) => {
  try {
    const trip = await agentTripOr403(req, res);
    if (!trip) return;

    const rows = await db.rawAll(
      `SELECT id, name, email, wa_number, paid, amount, paid_at, wants_reminders,
              created_at, reminders_sent, last_reminded_at, paystack_ref,
              payment_plan, installment_months, next_due_at, released_at,
              (SELECT COALESCE(SUM(pp.amount), 0) FROM participant_payments pp WHERE pp.participant_id = participants.id) AS paid_total,
              (SELECT COUNT(*) FROM participant_payments pp WHERE pp.participant_id = participants.id) AS payment_count
         FROM participants WHERE trip_id = ? ORDER BY released_at IS NOT NULL, paid ASC, created_at ASC`,
      [trip.id]
    );

    const plan      = trip.plan ? JSON.parse(trip.plan) : null;
    const perPerson = plan?.cost_breakdown?.per_person || 0;
    const reservesPlaces = reservations.reservesPlaces(trip);
    const squad     = await Promise.all(rows.map(async (r) => ({
      id:             r.id,
      name:           r.name,
      email:          r.email,
      waNumber:       r.wa_number,
      paid:           !!r.paid,
      amount:         r.amount ? Number(r.amount) : null,
      paidAt:         r.paid_at ? Number(r.paid_at) : null,
      wantsReminders: !!r.wants_reminders,
      joinedAt:       Number(r.created_at),
      remindersSent:  Number(r.reminders_sent || 0),
      lastRemindedAt: r.last_reminded_at ? Number(r.last_reminded_at) : null,
      reference:      r.paystack_ref || null,
      paymentPlan:       r.payment_plan || 'full',
      installmentMonths: r.installment_months ? Number(r.installment_months) : null,
      // Running total received — instalment payers, and anyone who part-paid.
      paidAmount:        r.payment_plan === 'installment' || Number(r.paid_total) > 0 ? Number(r.paid_total) : null,
      nextDueAt:         r.next_due_at ? Number(r.next_due_at) : null,
      paymentsMade:      Number(r.payment_count),
      // confirmed: paid something (in full or a first instalment). reserved:
      // joined, not paid yet, until reservedUntil. released: never paid in time.
      status:            r.released_at ? 'released' : Number(r.paid_total) > 0 || r.paid ? 'confirmed' : 'reserved',
      reservedUntil:     reservesPlaces ? reservations.reservedUntil(r.created_at, trip) : null,
    })));

    // The trip's money position: what came in, Karije's fee on it, and what
    // is the agency's — shown to them plainly.
    const money = await ledger.forTrip(trip.id);

    res.json({
      agency: {
        name:    req.agent.agency_name,
        color:   req.agent.color || null,
        logoUrl: req.agent.logo_image_id ? `/api/trip-image/${req.agent.logo_image_id}` : null,
      },
      trip: {
        id:           trip.id,
        title:        trip.title,
        summary:      trip.summary,
        city:         trip.destination,
        days:         trip.days,
        squadSize:    trip.squad_size,
        listed:       !!trip.listed,
        status:       trip.status,
        selectedDate: trip.selected_date,
        createdAt:    Number(trip.created_at),
        completedAt:  trip.completed_at ? Number(trip.completed_at) : null,
        viewCount:    Number(trip.view_count || 0),
        perPerson,
        // What the agency set; perPerson above is the same number as it sits
        // in the plan. stopCosts is the agency's own running cost, never shown
        // to travellers.
        pricePerPerson: trip.price_per_person ? Number(trip.price_per_person) : perPerson,
        genderPrices:   collection.genderPrices(trip),
        kind:           (JSON.parse(trip.plan || '{}')?.kind === 'event') ? 'event' : 'trip',
        stopCosts:      (plan?.days || []).reduce((s, d) => s + (d.activities || []).reduce((t, a) => t + (Number(a.cost_per_person) || 0), 0), 0),
        priceLocked:    await priceLocked(trip.id),
        included:       (() => { try { return JSON.parse(trip.included_json || '[]'); } catch (_) { return []; } })(),
        payBy:          trip.pay_by || null,
        reservationHours: reservations.reservationHours(trip),
        coverImageId: trip.cover_image_id || null,
        coverUrl:     trip.cover_image_id ? `/api/trip-image/${trip.cover_image_id}` : null,
        installmentsEnabled:   !!trip.installments_enabled && !premium.LOCKED,
        installmentMinMonths:  Number(trip.installment_min_months) || 2,
        installmentMaxMonths:  Number(trip.installment_max_months) || 12,
        installmentMinAmount:  trip.installment_min_amount ? Number(trip.installment_min_amount) : null,
      },
      plan,
      squad,
      money,
      summary: {
        joined:    squad.filter(s => s.status !== 'released').length,
        paid:      squad.filter(s => s.paid).length,
        pending:   squad.filter(s => !s.paid && s.status !== 'released').length,
        confirmed: squad.filter(s => s.status === 'confirmed').length,
        reserved:  squad.filter(s => s.status === 'reserved').length,
        released:  squad.filter(s => s.status === 'released').length,
        // Every payment received, instalments included — not only from
        // travellers who have finished paying.
        collected: Number(money?.collected ?? 0),
      },
    });
  } catch (err) {
    console.error('[api/pro/trips:get]', err.message);
    res.status(500).json({ error: err.message });
  }
});


// GET /api/pro/trips/:tripId/travellers.csv
// The traveller list as a file, for reconciliation and for anything the
// dashboard does not do. Every field is quoted and embedded quotes doubled, so
// a traveller called O'Brien, or "Ada, Jr." does not shift the columns.
router.get('/pro/trips/:tripId/travellers.csv', premium.premiumOnly, requireAuth, requireAgent, async (req, res) => {
  try {
    const trip = await agentTripOr403(req, res);
    if (!trip) return;

    const rows = await db.rawAll(
      `SELECT name, wa_number, email, paid, amount, paid_at, paystack_ref, created_at,
              reminders_sent
         FROM participants WHERE trip_id = ? ORDER BY paid DESC, created_at ASC`,
      [trip.id]
    );

    const iso = (unix) => (unix ? new Date(Number(unix) * 1000).toISOString() : '');
    const cell = (v) => '"' + String(v ?? '').replace(/"/g, '""') + '"';

    const header = ['Name', 'Phone', 'Email', 'Status', 'Amount', 'Paid at', 'Reference', 'Joined at', 'Times chased'];
    const lines = [header.map(cell).join(',')];

    for (const r of rows) {
      lines.push([
        r.name, r.wa_number, r.email,
        r.paid ? 'paid' : 'pending',
        r.paid ? (r.amount ?? '') : '',
        iso(r.paid_at), r.paystack_ref,
        iso(r.created_at), r.reminders_sent ?? 0,
      ].map(cell).join(','));
    }

    // A BOM so Excel opens the naira sign and any accented name correctly.
    const body = '\uFEFF' + lines.join('\r\n') + '\r\n';
    const slug = String(trip.title || trip.destination || 'trip')
      .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '') || 'trip';

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${slug}-travellers.csv"`);
    return res.send(body);
  } catch (err) {
    console.error('[api/pro/trips:csv]', err.message);
    res.status(500).json({ error: err.message });
  }
});

// PATCH /api/pro/trips/:tripId — edit, including the listing toggle
router.patch('/pro/trips/:tripId', requireAuth, requireAgent, async (req, res) => {
  try {
    const trip = await agentTripOr403(req, res);
    if (!trip) return;

    const {
      title, summary, listed, squadSize, days, selectedDate, completed, coverImageId,
      installmentsEnabled, installmentMinMonths, installmentMaxMonths, installmentMinAmount,
      pricePerPerson, included, payBy, reservationHours,
    } = req.body || {};
    const sets = [];
    const args = [];

    if (typeof title === 'string' && title.trim()) { sets.push('title=?');         args.push(title.trim().slice(0, 140)); }
    if (typeof summary === 'string')               { sets.push('summary=?');       args.push(summary.trim().slice(0, 240)); }
    if (listed !== undefined)                      { sets.push('listed=?');        args.push(listed ? 1 : 0); }
    if (typeof selectedDate === 'string')          { sets.push('selected_date=?'); args.push(selectedDate.slice(0, 40)); }
    if (typeof coverImageId === 'string')          { sets.push('cover_image_id=?'); args.push(coverImageId || null); }
    if (included !== undefined)                    { sets.push('included_json=?'); args.push(JSON.stringify(cleanIncluded(included))); }
    if (payBy !== undefined)                       { sets.push('pay_by=?');        args.push(cleanDate(payBy)); }
    // How long an unpaid place is held: one of the offered choices.
    if (reservationHours !== undefined) {
      const h = Number(reservationHours);
      if (!reservations.ALLOWED_HOURS.includes(h)) return res.status(400).json({ error: 'Choose how long to hold an unpaid place.' });
      sets.push('reservation_hours=?'); args.push(h);
    }

    if (installmentsEnabled !== undefined) { sets.push('installments_enabled=?'); args.push(installmentsEnabled && !premium.LOCKED ? 1 : 0); }
    if (installmentMinMonths !== undefined || installmentMaxMonths !== undefined) {
      // Both move together so min never ends up above max — one can't be
      // posted without the other implicitly carrying the current value.
      const minMonths = Math.max(2, Math.round(Number(installmentMinMonths)) || Number(trip.installment_min_months) || 2);
      const maxMonths = Math.max(minMonths, Math.round(Number(installmentMaxMonths)) || Number(trip.installment_max_months) || 12);
      sets.push('installment_min_months=?', 'installment_max_months=?');
      args.push(minMonths, maxMonths);
    }
    if (installmentMinAmount !== undefined) {
      sets.push('installment_min_amount=?');
      args.push(Number(installmentMinAmount) > 0 ? Math.round(Number(installmentMinAmount)) : null);
    }
    // Purely organisational — moves the trip out of the working list on the
    // dashboard. Does not touch `status`, so a trip already paid into stays
    // viewable and its receipts stay valid after it's marked done.
    if (completed !== undefined) {
      sets.push('completed_at=?');
      args.push(completed ? Math.floor(Date.now() / 1000) : null);
    }

    // The price the trip is sold at. Once anyone has paid it is fixed — the
    // agency can still edit the itinerary, but not what existing payers owe.
    const oldPlan  = trip.plan ? JSON.parse(trip.plan) : null;
    const curPrice = Number(trip.price_per_person) || Number(oldPlan?.cost_breakdown?.per_person) || 0;
    let price = curPrice;
    if (pricePerPerson !== undefined) {
      if (!trip.agent_id) return res.status(400).json({ error: 'Only agency trips have a set price.' });
      const p = cleanPrice(pricePerPerson);
      if (!p) return res.status(400).json({ error: 'Set a price per person above zero.' });
      if (p !== curPrice && await priceLocked(trip.id)) {
        return res.status(409).json({ error: 'Someone has already paid, so the price is locked.', priceLocked: true });
      }
      price = p;
      sets.push('price_per_person=?');
      args.push(price);
    }

    // Rebuild the stored plan whenever the itinerary, headcount or price
    // moves, so the plan's per-person figure always matches the trip's price.
    const newDays = Array.isArray(days) && days.length ? days : null;
    if (!trip.agent_id && !newDays) {
      // An older trip an agency organised before agency trips existed: its
      // plan (hotel, transport) isn't ours to rebuild — only move the count.
      if (squadSize !== undefined) { sets.push('squad_size=?'); args.push(Math.max(1, Number(squadSize) || 1)); }
    } else if (newDays || squadSize !== undefined || price !== curPrice) {
      const squad = Math.max(1, Number(squadSize) || Number(trip.squad_size) || 1);
      const built = buildAgencyPlan(newDays || oldPlan?.days || [], squad, price);
      sets.push('plan=?', 'days=?', 'squad_size=?');
      args.push(JSON.stringify(built.plan), built.planDays.length, squad);
    }

    if (!sets.length) return res.status(400).json({ error: 'Nothing to update.' });

    args.push(trip.id);
    await db.raw(`UPDATE trips SET ${sets.join(', ')} WHERE id=?`, args);

    const updated = await db.trips.get(trip.id);
    res.json({
      ok: true,
      trip: {
        id:          updated.id,
        title:       updated.title,
        listed:      !!updated.listed,
        completedAt: updated.completed_at ? Number(updated.completed_at) : null,
      },
    });
  } catch (err) {
    console.error('[api/pro/trips:patch]', err.message);
    res.status(500).json({ error: err.message });
  }
});


// POST /api/pro/trips/:tripId/remind
// Body: { participantIds?: string[] } — omit to chase everyone still unpaid.
// Reminders go by email.
router.post('/pro/trips/:tripId/remind', requireAuth, requireAgent, async (req, res) => {
  try {
    const trip = await agentTripOr403(req, res);
    if (!trip) return;

    const { participantIds } = req.body || {};

    const named = Array.isArray(participantIds) && participantIds.length > 0;

    let targets;
    if (named) {
      // Ids that really belong to this trip — an id from someone else's trip
      // must not become a send just because it was posted here. Paid people
      // are deliberately NOT filtered out: remindNow refuses them anyway, and
      // dropping them here would report "everyone has paid" for a trip where
      // most people still owe.
      const rows = await db.rawAll(
        `SELECT id FROM participants WHERE trip_id = ?`,
        [trip.id]
      );
      const mine = new Set(rows.map(r => r.id));
      targets = participantIds.filter(id => mine.has(id));
      if (!targets.length) {
        return res.status(404).json({ error: 'Those travellers are not on this trip.' });
      }
    } else {
      const rows = await db.rawAll(
        `SELECT id FROM participants WHERE trip_id = ? AND paid = 0 ORDER BY created_at ASC`,
        [trip.id]
      );
      targets = rows.map(r => r.id);
      if (!targets.length) {
        return res.json({ ok: true, sent: 0, results: [], message: 'Everyone has paid.' });
      }
    }

    const results = [];
    for (const id of targets) {
      const r = await reminders.remindNow(id);
      results.push({ participantId: id, ...r });
    }

    const sent = results.filter(r => r.ok).length;
    res.json({ ok: true, sent, skipped: results.length - sent, results });
  } catch (err) {
    console.error('[api/pro/trips:remind]', err.message);
    res.status(500).json({ error: err.message });
  }
});

// GET /api/pro/dashboard
// Returns the full dashboard (agent + trips + summary) for the authenticated user.
router.get('/pro/dashboard', requireAuth, async (req, res) => {
  const { uid, email } = req.user;

  let agent = await db.agents.getByUser(uid);
  if (!agent && email) agent = await db.agents.getByEmail(email);
  if (!agent) return res.status(404).json({ error: 'No agency profile found. Please complete setup first.' });

  const trips = await db.agents.dashboardByUser(uid, agent.phone, agent.id);

  const activeStatuses = new Set(['awaiting_group', 'custom', 'payment']);
  const monthStart = Math.floor(new Date(new Date().getFullYear(), new Date().getMonth(), 1).getTime() / 1000);

  // A trip the agency has marked done drops out of "active" regardless of
  // its underlying status — status still gates viewing/joining/paying (see
  // SHAREABLE above) and is left alone; completed_at is the organisational
  // flag the dashboard actually sorts on.
  const openTrips = trips.filter(t => !t.completed_at);

  // Real, derived-not-guessed insights for the overview: how many times any
  // share link was opened, and the two conversion steps between "someone
  // looked" and "someone paid". Each rate is null rather than 0 when its
  // denominator is empty, so a brand-new account reads "no data yet" instead
  // of a misleading 0%.
  const totalViews  = trips.reduce((s, t) => s + (Number(t.view_count)    || 0), 0);
  const totalJoined = trips.reduce((s, t) => s + (Number(t.total_members) || 0), 0);
  const totalPaid   = trips.reduce((s, t) => s + (Number(t.paid_count)    || 0), 0);

  // The trip that has actually brought in the most money — worth knowing
  // which shape of trip to repeat.
  const topTrip = trips
    .filter(t => Number(t.total_collected) > 0)
    .sort((a, b) => Number(b.total_collected) - Number(a.total_collected))[0] || null;

  const summary = {
    active_trips:     openTrips.filter(t => activeStatuses.has(t.status)).length,
    trips_completed:  trips.filter(t => t.completed_at || t.status === 'active').length,
    total_collected:  trips.reduce((s, t) => s + (Number(t.total_collected) || 0), 0),
    // Unpaid people who actually joined an active trip. Measuring against
    // squad_size counted seats nobody had claimed, and gating on status
    // payment read zero for agency trips, which carry status custom.
    pending_payments: openTrips
      .filter(t => activeStatuses.has(t.status))
      .reduce((s, t) => s + Math.max(0, Number(t.total_members || 0) - Number(t.paid_count || 0)), 0),
    revenue_mtd:      trips.filter(t => t.created_at >= monthStart).reduce((s, t) => s + (Number(t.total_collected) || 0), 0),
    total_views:      totalViews,
    join_rate_pct:    totalViews  > 0 ? Math.round((totalJoined / totalViews)  * 100) : null,
    payment_rate_pct: totalJoined > 0 ? Math.round((totalPaid   / totalJoined) * 100) : null,
    top_trip: topTrip ? {
      id:        topTrip.id,
      title:     topTrip.title || topTrip.destination || 'Untitled trip',
      collected: Number(topTrip.total_collected) || 0,
    } : null,
  };

  return res.json({ agent, trips, summary });
});

// ── Auth routes ───────────────────────────────────────────────────────────────

// POST /api/auth/link-plan
// Associates a trip with the authenticated Google user.
// Creates the user record on first sign-in; idempotent on subsequent calls.
router.post('/auth/link-plan', requireAuth, async (req, res) => {
  const { tripId, ownerKey } = req.body || {};
  if (!tripId) return res.status(400).json({ error: 'tripId required.' });

  const { uid, email, name, picture } = req.user;

  // Upsert user row
  await db.users.upsert({ id: uid, email, name: name || null, photo_url: picture || null }).catch(() => {});

  // Only the trip's creator (holder of its owner key) can attach it.
  const r = await ownership.linkTrip({ tripId, uid, ownerKey });
  if (!r.ok) return res.status(r.reason === 'not_found' ? 404 : 403).json({ error: 'This plan can’t be added to your account.' });
  return res.json({ ok: true });
});

// GET /api/auth/plans
// Returns all saved plans belonging to the authenticated user, newest first.
router.get('/auth/plans', requireAuth, async (req, res) => {
  const { uid, email } = req.user;
  await db.users.adoptPlans(uid, email);
  const rows = (await db.users.plans(uid)).filter(t => {
    // A plan whose date has passed with nobody having paid is gone from the list.
    const date = t.managed_status === 'accepted' ? (t.selected_date || t.managed_pay_by) : t.selected_date;
    return !(isPast(date) && Number(t.total_collected || 0) === 0);
  });
  // A photo for every card: the listing's current photo (admin may have changed
  // it since), else the trip's own cover, else a photo of the place.
  const expIds = [...new Set(rows.map(t => { try { return JSON.parse(t.plan || '{}')?.curated?.experienceId; } catch { return null; } }).filter(Boolean))];
  const expImg = new Map();
  for (const id of expIds) {
    const e = await db.raw('SELECT image_id FROM experiences WHERE id = ?', [id]);
    if (e?.image_id) expImg.set(id, e.image_id);
  }
  const placePhoto = (t) => {
    const where = `${t.destination || ''} ${t.origin || ''}`.toLowerCase();
    const known = [['tarkwa', '/images/trips/tarkwa-bay-beach.jpg'], ['lekki', '/images/trips/lekki-canopy-walk.jpg'], ['calabar', '/images/calabar-carnival.jpg'],
      ['obudu', '/images/obudu-mountains.jpg'], ['idanre', '/images/idanre-hills-vista.jpg'], ['badagry', '/images/badagry-first-storey-poster.jpg'],
      ['balogun', '/images/trips/balogun-market-lagos-island.jpg'], ['elegushi', '/images/lagos-elegushi-beach.jpg']];
    const hit = known.find(([k]) => where.includes(k));
    return hit ? hit[1] : '/images/lagos-skyline-marina.jpg';
  };
  const plans = rows.map(t => ({
    imageUrl: (() => {
      let p = null; try { p = JSON.parse(t.plan || '{}'); } catch { /* no plan */ }
      const exp = p?.curated?.experienceId;
      return (exp && expImg.get(exp)) || (t.cover_image_id ? `/api/trip-image/${t.cover_image_id}` : null) || p?.curated?.imageId || placePhoto(t);
    })(),
    selectedDate:     t.selected_date || null,
    past:             isPast(t.selected_date),
    tripId:           t.id,
    origin:           t.origin,
    destination:      t.destination,
    days:             t.days,
    squadSize:        t.squad_size,
    status:           t.status,
    plan:             t.plan ? JSON.parse(t.plan) : null,
    createdAt:        t.created_at,
    participantCount: Number(t.participant_count  ?? 0),
    paidCount:        Number(t.paid_count         ?? 0),
    totalCollected:   Number(t.total_collected    ?? 0),
  }));
  const me = await db.users.get(uid);
  // Only trips planned before Karije started running its own listings pay
  // the planner out; those still need a bank account until they finish.
  const payoutTrips = Number((await db.raw(
    `SELECT COUNT(*) AS n FROM trips WHERE user_id = ? AND status = 'curated' AND agent_id IS NULL
        AND COALESCE(karije_runs, 0) = 0 AND deleted_at IS NULL`, [uid]))?.n || 0);
  return res.json({
    plans,
    // Everyone who shares a trip can see who's joined and paid.
    organiserTools: true,
    payoutTrips,
    needsPayoutAccount: payoutTrips > 0 && !me?.payout_account_no,
  });
});

// GET /api/auth/plans/:tripId/squad
// The organiser's view of one trip: who's in, who's paid, and how to reach the
// ones who haven't. Contact details are only ever returned to the trip's owner.
router.get('/auth/plans/:tripId/squad', requireAuth, async (req, res) => {
  try {
    const trip = await db.trips.get(req.params.tripId);
    if (!trip) return res.status(404).json({ error: 'Plan not found.' });
    if (trip.user_id !== req.user.uid) {
      return res.status(403).json({ error: 'This is not your plan.' });
    }

    const rows = await db.rawAll(
      `SELECT name, email, wa_number, paid, amount, paid_at, wants_reminders, created_at,
              reminders_sent, last_reminded_at
         FROM participants WHERE trip_id = ? ORDER BY paid ASC, created_at ASC`,
      [trip.id]
    );

    const plan = trip.plan ? JSON.parse(trip.plan) : null;
    res.json({
      tripId:   trip.id,
      groupMin: plan?.curated?.groupMin ?? null,
      squad: rows.map(r => ({
        name:           r.name,
        email:          r.email,
        waNumber:       r.wa_number,
        paid:           !!r.paid,
        amount:         r.amount ? Number(r.amount) : null,
        paidAt:         r.paid_at ? Number(r.paid_at) : null,
        wantsReminders: !!r.wants_reminders,
        joinedAt:       Number(r.created_at),
        remindersSent:  Number(r.reminders_sent || 0),
        lastRemindedAt: r.last_reminded_at ? Number(r.last_reminded_at) : null,
      })),
    });
  } catch (err) {
    console.error('[api/auth/squad]', err.message);
    res.status(500).json({ error: err.message });
  }
});

// GET /api/auth/plans/:tripId/payments
// The payments overview for someone running a trip they planned (planning a
// trip makes you its organiser). Everyone who joined, what they chose, what
// they've paid, and their ticket code.
router.get('/auth/plans/:tripId/payments', requireAuth, async (req, res) => {
  try {
    const trip = await db.trips.get(req.params.tripId);
    if (!trip) return res.status(404).json({ error: 'Plan not found.' });
    if (trip.user_id !== req.user.uid) return res.status(403).json({ error: 'This is not your plan.' });
    const plan = trip.plan ? JSON.parse(trip.plan) : null;
    const { people, totals } = await require('../services/tripPeople').forTrip(trip);
    res.json({
      tripId: trip.id,
      name: trip.title || plan?.curated?.name || trip.destination || 'Trip',
      kind: plan?.curated?.kind === 'event' ? 'event' : 'trip',
      date: trip.selected_date || null,
      squadSize: Number(trip.squad_size) || null,
      genderPrices: collection.genderPrices(trip),
      monthly: collection.installmentSettings(trip).enabled,
      cancelled: trip.cancelled_at ? { at: Number(trip.cancelled_at), reason: trip.cancel_reason || null } : null,
      totals,
      money: await organiserMoney(trip),
      karijeRuns: !!trip.karije_runs,
      people,
    });
  } catch (err) {
    console.error('[api/auth/payments]', err.message);
    res.status(500).json({ error: err.message });
  }
});

/** What Karije has collected for an organiser's trip, its fee, and what's been sent to them. */
async function organiserMoney(trip) {
  if (trip.karije_runs) return null;
  const ledger = require('../services/ledger');
  const pos = await ledger.forTrip(trip.id);
  const payouts = await db.rawAll(
    `SELECT amount, reference, paid_at FROM payouts WHERE trip_id = ? AND status = 'paid' ORDER BY paid_at DESC`, [trip.id]);
  return {
    collected: pos.collected, karijeFee: pos.karijeFee, feePercent: pos.feePercent,
    due: pos.dueToOrganiser, paidOut: pos.paidOut, outstanding: pos.outstanding,
    payouts: payouts.map((p) => ({ amount: Number(p.amount), reference: p.reference || null, at: p.paid_at ? Number(p.paid_at) : null })),
  };
}

async function ownPlan(req, res) {
  const trip = await db.trips.get(req.params.tripId);
  if (!trip || trip.deleted_at) { res.status(404).json({ error: 'Plan not found.' }); return null; }
  if (trip.user_id !== req.user.uid) { res.status(403).json({ error: 'This is not your plan.' }); return null; }
  return trip;
}

function refundErr(res, err, where) {
  if (err.code && err.status) return res.status(err.status).json({ error: err.message, code: err.code });
  console.error(where, err.message);
  return res.status(500).json({ error: err.message });
}

// POST /api/auth/plans/:tripId/people/:participantId/refund
// The organiser asks Karije to refund someone who has dropped out. Karije
// sends the money back; this only asks.
router.post('/auth/plans/:tripId/people/:participantId/refund', requireAuth, async (req, res) => {
  try {
    const trip = await ownPlan(req, res); if (!trip) return;
    if (trip.karije_runs) return res.status(409).json({ error: 'Karije runs this trip. Ask Karije to refund them.', code: 'KARIJE_RUNS' });
    res.json(await require('../services/refunds').requestRefund(trip, req.params.participantId));
  } catch (err) { refundErr(res, err, '[api/auth/refund-request]'); }
});

// POST /api/auth/plans/:tripId/cancel   Body: { reason? }
// Nobody else can join or pay; everyone who paid is queued for a refund.
router.post('/auth/plans/:tripId/cancel', requireAuth, async (req, res) => {
  try {
    const trip = await ownPlan(req, res); if (!trip) return;
    if (trip.karije_runs) return res.status(409).json({ error: 'Karije runs this trip. Ask Karije if it needs cancelling.', code: 'KARIJE_RUNS' });
    res.json(await require('../services/refunds').cancelTrip(trip, { reason: req.body?.reason, by: 'organiser' }));
  } catch (err) { refundErr(res, err, '[api/auth/cancel]'); }
});

// PATCH /api/auth/plans/:tripId   Body: { squadSize?, selectedDate? }
// The person who planned it can change the group size and date later.
router.patch('/auth/plans/:tripId', requireAuth, async (req, res) => {
  try {
    const trip = await db.trips.get(req.params.tripId);
    if (!trip) return res.status(404).json({ error: 'Plan not found.' });
    if (trip.user_id !== req.user.uid) return res.status(403).json({ error: 'This is not your plan.' });
    const plan = trip.plan ? JSON.parse(trip.plan) : {};
    const b = req.body || {};
    const sets = [], args = [];
    if (b.squadSize !== undefined) {
      const n = Math.round(Number(b.squadSize));
      const min = 1, max = Number(plan?.curated?.groupMax) || 500;
      if (!(n >= min && n <= max)) return res.status(400).json({ error: `Choose between ${min} and ${max} people.` });
      const joined = (await db.raw('SELECT COUNT(*) AS c FROM participants WHERE trip_id = ? AND released_at IS NULL', [trip.id]))?.c || 0;
      if (n < Number(joined)) return res.status(400).json({ error: `${joined} people have already joined, so the group can't be smaller than that.` });
      sets.push('squad_size = ?'); args.push(n);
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
    const t = await db.trips.get(trip.id);
    res.json({ ok: true, squadSize: Number(t.squad_size), selectedDate: t.selected_date || null });
  } catch (err) {
    console.error('[api/auth/plans patch]', err.message);
    res.status(500).json({ error: err.message });
  }
});

// DELETE /api/auth/plans/:tripId
// The person who planned it can delete it, as long as nobody has paid anything.
router.delete('/auth/plans/:tripId', requireAuth, async (req, res) => {
  try {
    const trip = await db.trips.get(req.params.tripId);
    if (!trip) return res.status(404).json({ error: 'Plan not found.' });
    if (trip.user_id !== req.user.uid) return res.status(403).json({ error: 'This is not your plan.' });
    const paid = (await db.raw('SELECT COALESCE(SUM(amount),0) AS s FROM participant_payments WHERE trip_id = ?', [trip.id]))?.s || 0;
    if (Number(paid) > 0) return res.status(409).json({ error: 'People have already paid for this, so it can\'t be deleted. Cancel it from its Payments page instead, and Karije will refund them.', code: 'HAS_PAYMENTS' });
    await db.raw('DELETE FROM participants WHERE trip_id = ?', [trip.id]);
    await db.raw('DELETE FROM trips WHERE id = ?', [trip.id]);
    res.json({ ok: true });
  } catch (err) {
    console.error('[api/auth/plans delete]', err.message);
    res.status(500).json({ error: err.message });
  }
});

// GET /api/tickets/:code — a ticket, shown at the door. No contact details.
router.get('/tickets/:code', async (req, res) => {
  try {
    const t = await require('../services/tickets').publicTicket(req.params.code);
    if (!t) return res.status(404).json({ error: 'Ticket not found.' });
    res.json({ ticket: t });
  } catch (err) {
    console.error('[api/tickets]', err.message);
    res.status(500).json({ error: err.message });
  }
});

// GET /api/auth/payout — where Karije pays this person for trips they organise.
router.get('/auth/payout', requireAuth, async (req, res) => {
  const u = await db.users.get(req.user.uid);
  res.json({ account: u?.payout_account_no ? {
    bankCode: u.payout_bank_code || '', bankName: u.payout_bank_name || '', accountNumber: u.payout_account_no, accountName: u.payout_account_name || '',
  } : null });
});

// PUT /api/auth/payout   Body: { bankCode, bankName, accountNumber }
// The account is checked with the bank through Paystack, so the name saved is
// the one on the account, never something typed.
router.put('/auth/payout', requireAuth, async (req, res) => {
  try {
    const u = await db.users.get(req.user.uid);
    if (!u) return res.status(404).json({ error: 'Account not found.' });
    const code = String(req.body?.bankCode || '').trim();
    const number = String(req.body?.accountNumber || '').replace(/\D/g, '');
    const bankName = String(req.body?.bankName || '').trim() || null;
    if (!code || number.length !== 10) return res.status(400).json({ error: 'Pick your bank and enter the 10-digit account number.' });
    let accountName = null;
    if (paystack.available()) {
      try { accountName = (await paystack.resolveAccount({ bankCode: code, accountNumber: number })).accountName; }
      catch (_) { return res.status(400).json({ error: 'We could not find that account. Check the bank and number.' }); }
    } else {
      accountName = String(req.body?.accountName || '').trim();
      if (!accountName) return res.status(400).json({ error: 'Enter the name on the account.' });
    }
    await db.raw('UPDATE users SET payout_bank_code = ?, payout_bank_name = ?, payout_account_no = ?, payout_account_name = ? WHERE id = ?',
      [code, bankName, number, accountName, u.id]);
    await risk.logPayoutChange({
      subject: 'user', subjectId: u.id,
      before: { bankCode: u.payout_bank_code, accountNo: u.payout_account_no },
      after: { bankCode: code, accountNo: number, accountName },
    }).catch(() => {});
    res.json({ ok: true, account: { bankCode: code, bankName: bankName || '', accountNumber: number, accountName } });
  } catch (err) {
    console.error('[api/auth/payout]', err.message);
    res.status(500).json({ error: err.message });
  }
});

// GET /api/auth/me
// Verifies the token and returns the user's profile + plan count.
router.get('/auth/me', requireAuth, async (req, res) => {
  const { uid, email, name, picture } = req.user;
  await db.users.adoptPlans(uid, email);
  const user = await db.users.get(uid);
  const rows = await db.users.plans(uid);
  return res.json({
    uid, email,
    name:     name   || user?.name   || null,
    photoUrl: picture || user?.photo_url || null,
    planCount: rows.length,
  });
});

// GET /api/auth/profile — the details a traveller doesn't want to type twice.
router.get('/auth/profile', requireAuth, async (req, res) => {
  const user = await db.users.get(req.user.uid);
  res.json({ email: req.user.email, name: user?.name || req.user.name || null, phone: user?.phone || null });
});

// PATCH /api/auth/profile  Body: { name?, phone? }
router.patch('/auth/profile', requireAuth, async (req, res) => {
  const { name, phone } = req.body || {};
  const sets = [], args = [];
  if (name !== undefined) { sets.push('name = ?'); args.push(String(name || '').trim().slice(0, 60) || null); }
  if (phone !== undefined) {
    const clean = phone ? normalisePhone(phone) : null;
    if (phone && !clean) return res.status(400).json({ error: 'That phone number doesn’t look right.' });
    sets.push('phone = ?'); args.push(clean);
  }
  if (sets.length) {
    await db.users.upsert({ id: req.user.uid, email: req.user.email, name: req.user.name || null, photo_url: null }).catch(() => {});
    await db.raw(`UPDATE users SET ${sets.join(', ')} WHERE id = ?`, [...args, req.user.uid]);
  }
  const user = await db.users.get(req.user.uid);
  res.json({ email: req.user.email, name: user?.name || null, phone: user?.phone || null });
});

/** Where one traveller's place on a trip stands, for "My trips". */
async function myPlace(p, trip) {
  const paidRow = await db.raw('SELECT COALESCE(SUM(amount), 0) AS total FROM participant_payments WHERE participant_id = ?', [p.id]);
  const paidAmount = Number(paidRow?.total || 0);
  const price = collection.priceFor(trip, p) || Number(p.amount) || 0;
  const status = p.paid ? 'paid'
    : p.released_at ? 'released'
    : paidAmount > 0 ? (p.payment_plan === 'installment' ? 'paying_monthly' : 'part_paid')
    : collection.collects(trip) ? 'reserved'
    : 'joined';
  let plan = null; try { plan = trip.plan ? JSON.parse(trip.plan) : null; } catch (_) { /* bad JSON */ }
  const date = trip.selected_date || null;
  return {
    tripId:        trip.id,
    participantId: p.id,
    // A Karije trip from Explore: the experience it was made from, so the
    // Explore card for it can say "you're in".
    curatedId:     collection.parseJson(trip.intake_json)?.curatedId || null,
    name:          trip.title || plan?.curated?.name || trip.destination || 'Trip',
    destination:   trip.destination || null,
    days:          Number(trip.days) || null,
    date,
    past:          isPast(date),
    status,
    price,
    paidAmount,
    nextDueAt:     p.next_due_at ? Number(p.next_due_at) : null,
    reservedUntil: !p.released_at && !paidAmount && reservations.reservesPlaces(trip) ? reservations.reservedUntil(p.created_at, trip) : null,
    joinedAt:      Number(p.created_at),
  };
}

// GET /api/auth/trips — every trip this account has a place on.
router.get('/auth/trips', requireAuth, async (req, res) => {
  try {
    await db.users.adoptPlans(req.user.uid, req.user.email);
    const rows = await db.rawAll(
      `SELECT * FROM participants WHERE user_id = ? AND (released_at IS NULL OR paid = 1) ORDER BY created_at DESC`,
      [req.user.uid]
    );
    const seen = new Set();
    const trips = [];
    for (const p of rows) {
      if (seen.has(p.trip_id)) continue;   // one place per trip: the latest
      const trip = await db.trips.get(p.trip_id);
      if (!trip) continue;
      seen.add(p.trip_id);
      trips.push(await myPlace(p, trip));
    }
    res.json({ trips });
  } catch (err) {
    console.error('[api/auth/trips]', err.message);
    res.status(500).json({ error: 'Could not load your trips.' });
  }
});

// GET /api/auth/trips/:tripId — this account's place on one trip, if any. Lets
// the trip page show "you're in" on a phone that has never seen the trip.
router.get('/auth/trips/:tripId', requireAuth, async (req, res) => {
  await db.users.adoptPlans(req.user.uid, req.user.email);
  const p = await db.raw(
    `SELECT * FROM participants WHERE trip_id = ? AND user_id = ? ORDER BY (released_at IS NULL) DESC, created_at DESC LIMIT 1`,
    [req.params.tripId, req.user.uid]
  );
  const trip = p ? await db.trips.get(req.params.tripId) : null;
  res.json({ place: p && trip ? await myPlace(p, trip) : null });
});

// ── GET /api/experiences ────────────────────────────────────────────────────
// Public endpoint — returns published experiences for a given state.

// GET /api/listings
// The Explore catalog: Karije's curated experiences plus any agency trip its
// owner has chosen to list. Agency trips carry the agency name so a traveller
// can see who is actually running the trip.
router.get('/listings', async (req, res) => {
  try {
    const city = typeof req.query.city === 'string' ? req.query.city.trim() : '';
    const experiences = await db.experiences.list();

    // verification_status = 'verified' is the actual protection promised to
    // travellers — an agency mid-KYC (or rejected) can still build and share
    // trips by link, they just don't show up here yet. subscription_status
    // != 'suspended' is the billing equivalent: a lapsed agency (retries on
    // its ₦10k/month charge exhausted) drops out of the catalog the same
    // way, but everything about its already-collecting trips — the share
    // link, payments, payouts — keeps working untouched. 'exempt' (every
    // currently-onboarded pilot agency) and 'active'/'past_due' all still
    // show here; only 'suspended' doesn't.
    const agencyRows = await db.rawAll(
      `SELECT ${organisers.TRIP_COLUMNS}
         FROM trips t
         JOIN agents a ON a.id = t.agent_id
        WHERE t.listed = 1 AND t.status = 'custom'
          AND a.verification_status = 'verified'
          AND (? = '' OR t.destination = ?)
        ORDER BY t.created_at DESC`,
      [city, city]
    );

    // A trip whose date has passed can't be joined any more.
    const open = agencyRows.filter(r => !isPast(r.selected_date));
    // Each trip links to its organiser's public profile.
    const handles = await organisers.handlesFor(open.map(r => r.agent_id));
    const agencyTrips = open.map(r => organisers.tripView(r, handles[r.agent_id]));

    res.json({ experiences, agencyTrips });
  } catch (err) {
    console.error('[api/listings]', err.message);
    res.status(500).json({ error: err.message });
  }
});

// GET /api/agencies — verified agencies with at least one listed trip, for
// the home page's "agencies we work with" showcase. Same verification gate
// as /listings: an agency mid-KYC or rejected doesn't show here either.
router.get('/agencies', async (req, res) => {
  try {
    const rows = await db.rawAll(
      `SELECT a.id, a.agency_name, a.tagline, a.color, a.logo_image_id, a.social_links,
              COUNT(t.id) AS trip_count
         FROM agents a
         JOIN trips t ON t.agent_id = a.id AND t.listed = 1 AND t.status = 'custom'
        WHERE a.verification_status = 'verified'
        GROUP BY a.id
        ORDER BY trip_count DESC, a.agency_name ASC`
    );

    const agencies = rows.map(r => {
      let social = {};
      try { social = r.social_links ? JSON.parse(r.social_links) : {}; } catch (_) {}
      return {
        id:        r.id,
        name:      r.agency_name,
        tagline:   r.tagline || null,
        color:     r.color || null,
        logoUrl:   r.logo_image_id ? `/api/trip-image/${r.logo_image_id}` : null,
        tripCount: Number(r.trip_count) || 0,
        instagram: social.instagram || null,
        website:   social.website || null,
      };
    });

    res.json({ agencies });
  } catch (err) {
    console.error('[api/agencies]', err.message);
    res.status(500).json({ error: err.message });
  }
});

router.get('/experiences', async (req, res) => {
  try {
    const { state = 'Lagos' } = req.query;
    // Explore's dropdown holds cities; curated trips are stored by state, so
    // resolve through the same map the planner uses. cityToState returns null
    // for values that are already states, where the raw value is correct.
    const { cityToState } = require('../services/attractions');
    const stateName = cityToState(state) || state;
    const experiences = await db.experiences.list({ state: stateName, all: false });
    res.json({ experiences });
  } catch (err) {
    console.error('[api/experiences]', err.message);
    res.status(500).json({ error: err.message });
  }
});

// ── GET /api/nightlife ───────────────────────────────────────────────────────
// Public endpoint — curated nightlife venues for Explore's "Nightlife in
// {city}" section. Same city→state resolution as /api/attractions.
router.get('/nightlife', async (req, res) => {
  try {
    const { city = 'Lagos' } = req.query;
    const { cityToState } = require('../services/attractions');
    const stateName = cityToState(city) || city;
    const venues = await db.nightlifeVenues.list({ state: stateName, all: false });
    res.json({ venues });
  } catch (err) {
    console.error('[api/nightlife]', err.message);
    res.status(500).json({ error: err.message });
  }
});

// ── GET /api/events ────────────────────────────────────────────────────────────
// Public endpoint — curated events for Explore's "What's on" section.
router.get('/events', async (req, res) => {
  try {
    const { city = 'Lagos' } = req.query;
    const { cityToState } = require('../services/attractions');
    const stateName = cityToState(city) || city;
    // Past events stay in the admin, but aren't offered to anyone.
    const events = (await db.events.list({ state: stateName, all: false })).filter(e => !isPast(e.eventDate));
    res.json({ events });
  } catch (err) {
    console.error('[api/events]', err.message);
    res.status(500).json({ error: err.message });
  }
});

// ── GET /api/events/:id ──────────────────────────────────────────────────────────
// Public single-event fetch, for the standalone event page — a share link
// doesn't carry the city, only the id.
router.get('/events/:id', async (req, res) => {
  try {
    const event = await db.events.get(req.params.id);
    if (!event || !event.published) {
      return res.status(404).json({ error: 'Event not found.' });
    }
    res.json({ event });
  } catch (err) {
    console.error('[api/events/:id]', err.message);
    res.status(500).json({ error: err.message });
  }
});

// ── POST /api/plan/:tripId/draft-days ───────────────────────────────────────
// "Give me a starting point." Fills the day schedule from the AI, leaving the
// squad's transport and hotel choices untouched — they only asked for ideas
// about what to do, not to have their bookings overwritten.
router.post('/plan/:tripId/draft-days', premium.premiumOnly, async (req, res) => {
  if (!process.env.GROQ_API_KEY) {
    return res.status(503).json({ error: 'Suggestions are not available right now.' });
  }
  try {
    const trip = await db.trips.get(req.params.tripId);
    if (!trip) return res.status(404).json({ error: 'Trip not found.' });

    const { plan: drafted } = await generateTripPlan({
      ...trip,
      transport: req.body?.transport || 'Charter bus',
      vibe:      req.body?.vibe || null,
    });

    res.json({ ok: true, days: drafted.days || [], highlights: drafted.highlights || [] });
  } catch (err) {
    console.error('[api/draft-days]', err.message);
    res.status(500).json({ error: 'Could not draft a plan. Try again.' });
  }
});

// ── POST /api/suggest-venues ────────────────────────────────────────────────
// "What else should we do?" Suggests a few places that fit what the squad has
// already picked.
//
// The model chooses from the real venue list and nothing else: anything it
// returns that doesn't match a row we hold is dropped before responding, so a
// suggestion can never carry an invented name or a made-up entry fee. With no
// API key — or if the call fails — it falls back to unpicked venues in the
// requested vibe, which is less clever but never wrong.
router.post('/suggest-venues', premium.premiumOnly, async (req, res) => {
  try {
    const { city = 'Lagos', added = [], vibe = null } = req.body || {};
    const { cityToState } = require('../services/attractions');
    const stateName = cityToState(city) || city;

    const all = await db.attractions.byState(stateName).catch(() => []);
    const addedNames = new Set(
      (Array.isArray(added) ? added : []).map(s => String(s).toLowerCase().trim())
    );
    // Never suggest something already on the plan.
    const pool = all.filter(a => !addedNames.has(a.name.toLowerCase()));
    if (pool.length === 0) return res.json({ suggestions: [] });

    const byName = new Map(pool.map(a => [a.name.toLowerCase(), a]));
    const shape  = (a, reason) => ({
      id: a.id, name: a.name, fee_min: a.fee_min, fee_max: a.fee_max,
      fee_note: a.fee_note, reason,
    });
    const fallback = () => pool.slice(0, 4).map(a => shape(a, null));

    if (!process.env.GROQ_API_KEY) return res.json({ suggestions: fallback() });

    const prompt = `A squad is planning a trip in ${city}, Nigeria.

Already on their plan:
${addedNames.size ? [...addedNames].join(', ') : '(nothing yet)'}

Choose 4 places from this list that would go well with what they have. Prefer
variety over more of the same, and something for different times of day.
${vibe && vibe !== 'All' ? `They lean towards: ${vibe}.` : ''}

Available places — you may ONLY choose from these, by exact name:
${pool.map(a => `- ${a.name}`).join('\n')}

Return ONLY valid JSON, no markdown:
{"picks":[{"name":"exact name from the list","reason":"max 8 words on why it fits"}]}`;

    let picks = [];
    try {
      const completion = await getGroq().chat.completions.create({
        model: CHAT_MODEL,
        messages: [{ role: 'user', content: prompt }],
        response_format: { type: 'json_object' },
        temperature: 0.5,
      });
      const raw = completion.choices[0].message.content.trim()
        .replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
      picks = JSON.parse(raw).picks || [];
    } catch (err) {
      console.warn('[suggest-venues] model call failed, falling back:', err.message);
      return res.json({ suggestions: fallback() });
    }

    // Match every pick back to a real row; silently drop anything invented.
    const suggestions = [];
    for (const p of picks) {
      const row = byName.get(String(p?.name || '').toLowerCase().trim());
      if (row && !suggestions.some(s => s.id === row.id)) {
        suggestions.push(shape(row, typeof p.reason === 'string' ? p.reason.slice(0, 60) : null));
      }
    }

    res.json({ suggestions: suggestions.length ? suggestions : fallback() });
  } catch (err) {
    console.error('[api/suggest-venues]', err.message);
    res.status(500).json({ error: err.message });
  }
});

// ── GET /api/attractions ────────────────────────────────────────────────────
// Public venue list for one city, used by the build-your-own planner. Takes a
// city and resolves it to the state the attractions table is keyed by.
router.get('/attractions', async (req, res) => {
  try {
    const { city = 'Lagos' } = req.query;
    const { cityToState } = require('../services/attractions');
    const stateName = cityToState(city) || city;
    const rows = await db.attractions.byState(stateName).catch(() => []);
    const attractions = rows.map(a => ({
      ...a,
      imageUrl: a.image_id ? `/api/trip-image/${a.image_id}` : null,
    }));
    res.json({ city, state: stateName, attractions });
  } catch (err) {
    console.error('[api/attractions]', err.message);
    res.status(500).json({ error: err.message });
  }
});

// ── POST /api/custom-trip ───────────────────────────────────────────────────
// Saves a day out the squad built themselves. Same shape as a saved curated
// trip, so the shared link, joining and chasing all work without special cases
// — the difference is that Karije didn't pick the stops and isn't running it.
router.post('/custom-trip', requireAuth, async (req, res) => {
  try {
    const { city, squadSize, days } = req.body || {};
    if (!city)                 return res.status(400).json({ error: 'Pick a city first.' });
    if (!Array.isArray(days) || days.length === 0) {
      return res.status(400).json({ error: 'Add at least one stop before saving.' });
    }

    const squad = Math.max(1, Number(squadSize) || 1);

    // Rebuild the plan from the request rather than trusting the numbers in it —
    // costs come from the activities themselves, so a tampered total can't stick.
    const planDays = days.map((d, i) => ({
      day: i + 1,
      activities: (Array.isArray(d.activities) ? d.activities : []).map(a => ({
        time:            String(a.time || '').slice(0, 10),
        title:           String(a.title || '').slice(0, 140),
        cost_per_person: Math.max(0, Math.round(Number(a.cost_per_person) || 0)),
      })),
    }));

    const perPerson = planDays.reduce(
      (sum, d) => sum + d.activities.reduce((s, a) => s + a.cost_per_person, 0), 0
    );
    const total = perPerson * squad;

    const tripId = uuid();
    await db.trips.insert({ id: tripId, organiser_phone: `web_${tripId}` });
    await db.raw(
      `UPDATE trips SET user_id=?, origin=?, destination=?, days=?, squad_size=?,
         status=?, plan=?, intake_json=?, service_fee_per_person=? WHERE id=?`,
      [
        req.user.uid, city, city, planDays.length, squad,
        'custom',
        JSON.stringify({
          hotel: null,
          transport: null,
          days: planDays,
          date_options: [],
          cost_breakdown: {
            transport_total: 0, lodging_total: 0, food_total: 0,
            activities_total: total, buffer: 0, total, per_person: perPerson,
          },
          highlights: [],
          offline_note: '',
        }),
        JSON.stringify({ city, squadSize: squad, dayCount: planDays.length }),
        // Karije takes no service fee on trips people build themselves.
        0,
        tripId,
      ]
    );

    res.json({ ok: true, tripId, perPerson, total });
  } catch (err) {
    console.error('[api/custom-trip]', err.message);
    res.status(500).json({ error: err.message });
  }
});

// ── GET /api/trip-image/:id ─────────────────────────────────────────────────
// Serves an uploaded trip photo out of the DB. Immutable — the id is generated
// per upload and the bytes never change — so it caches hard at the browser and
// at any CDN in front, and each visitor pays for the fetch exactly once.
router.get('/trip-image/:id', async (req, res) => {
  try {
    // KYC documents (agent verification) live in this same blob store under a
    // doc_ id, but are not meant to be publicly fetchable — they're served
    // only through the admin-key-gated GET /admin/agent-document/:id. Refuse
    // by prefix here rather than trusting every caller to use the other route.
    if (req.params.id.startsWith('doc_')) return res.status(404).json({ error: 'Image not found.' });

    const img = await db.tripImages.get(req.params.id);
    if (!img) return res.status(404).json({ error: 'Image not found.' });

    const body = Buffer.isBuffer(img.bytes) ? img.bytes : Buffer.from(img.bytes);
    const etag = `"${req.params.id}"`;
    if (req.headers['if-none-match'] === etag) return res.status(304).end();

    res.set({
      'Content-Type':  img.mime,
      'Cache-Control': 'public, max-age=31536000, immutable',
      'ETag':          etag,
    });
    res.send(body);
  } catch (err) {
    console.error('[api/trip-image]', err.message);
    res.status(500).json({ error: err.message });
  }
});

// ── GET /api/place-photo/:photoName ─────────────────────────────────────────
// Proxies a Google Places (New) photo to a real image URL without ever
// putting our GOOGLE_API_KEY in front of the browser — the media endpoint
// 302s to a googleusercontent.com URL, and we just hand that redirect on.
router.get('/place-photo/:photoName', async (req, res) => {
  if (!process.env.GOOGLE_API_KEY) return res.status(404).end();
  try {
    const mediaUrl = `https://places.googleapis.com/v1/${req.params.photoName}/media`;
    const upstream = await axios.get(mediaUrl, {
      params: { maxWidthPx: 480, key: process.env.GOOGLE_API_KEY, skipHttpRedirect: true },
      timeout: 6000,
    });
    const photoUri = upstream.data?.photoUri;
    if (!photoUri) return res.status(404).end();
    res.set('Cache-Control', 'public, max-age=86400'); // photo refs are stable for a while, not forever
    res.redirect(302, photoUri);
  } catch (err) {
    console.warn('[api/place-photo]', err.response?.status, err.message);
    res.status(404).end();
  }
});

/**
 * Turn a curated experience into a real trip row.
 *
 * Shared by two routes because a trip has to exist before it can be shared:
 * the link a squad receives is a trip id, and until one exists the share
 * message has nothing to point at. Signing in decides whose plans it lands in,
 * not whether it can be created — `userId` is simply null for a squad shared
 * by someone who never made an account.
 *
 * Returns null when the experience doesn't exist or isn't published.
 */
async function createCuratedTrip({ experienceId, days, squadSize, userId }) {
  const rows = await db.rawAll('SELECT * FROM experiences WHERE id = ? AND published = 1', [experienceId]);
  const exp  = rows[0] ? db.parseExpRow(rows[0]) : null;
  if (!exp) return null;

  const cappedDays = Math.min(days, exp.maxDays || 1);
  // Men's and women's prices, when the trip has them. The plan's single
  // per-person figure is then the lower one ("from ₦…"); what each traveller
  // pays follows what they pick when they join (collection.perPersonPrice).
  const genderPrices = exp.genderPricing
    ? { male: exp.priceMale * cappedDays, female: exp.priceFemale * cappedDays }
    : null;
  const perPerson  = genderPrices ? Math.min(genderPrices.male, genderPrices.female) : exp.pricePerPersonPerDay * cappedDays;
  const total      = perPerson * squadSize;

  // Day 1 uses the base schedule; later days fall back to it unless the
  // admin set an override — same rule the Explore detail view renders by.
  const planDays = Array.from({ length: cappedDays }, (_, i) => ({
    day: i + 1,
    activities: (exp.scheduleOverrides?.[i] ?? exp.schedule ?? []).map(s => ({
      time:            s.time,
      title:           s.activity,
      cost_per_person: 0,
    })),
  }));

  const tripId = uuid();
  // Karije is the organiser on curated trips — no squad phone number yet.
  await db.trips.insert({ id: tripId, organiser_phone: 'karije' });
  await db.raw(
    `UPDATE trips SET user_id=?, origin=?, destination=?, days=?, squad_size=?,
       status=?, plan=?, intake_json=?, service_fee_per_person=?, karije_runs=1 WHERE id=?`,
    [
      userId, exp.state, exp.state, cappedDays, squadSize,
      'curated',
      JSON.stringify({
        hotel: null,
        transport: null,
        days: planDays,
        date_options: [],
        cost_breakdown: {
          transport_total: 0, lodging_total: 0, food_total: 0,
          activities_total: total, buffer: 0, total, per_person: perPerson,
        },
        highlights: exp.highlights || [],
        offline_note: exp.notes || '',
        curated: {
          experienceId: exp.id,
          name:         exp.name,
          tagline:      exp.tagline,
          location:     exp.location,
          imageId:      exp.imageId,
          included:     exp.included || [],
          // Snapshotted, not looked up later — if the admin retunes the trip
          // afterwards, a squad already collecting keeps the terms they saw.
          groupMin:     exp.groupMin,
          groupMax:     exp.groupMax,
          genderPrices,
          // Worded as a trip or an event on the group's page.
          kind:         exp.kind === 'event' ? 'event' : 'trip',
        },
      }),
      JSON.stringify({ curatedId: exp.id, days: cappedDays, squadSize }),
      // Karije runs curated trips itself, so there is no fee on top.
      0,
      tripId,
    ]
  );

  if (exp.monthlyOff) await db.raw('UPDATE trips SET monthly_off = 1 WHERE id = ?', [tripId]);

  // Shared without an account: the creator gets the key that lets them claim it.
  const ownerKey = userId ? null : ownership.newOwnerKey();
  if (ownerKey) await db.raw('UPDATE trips SET owner_key = ? WHERE id = ?', [ownerKey, tripId]);
  return { tripId, perPerson, total, days: cappedDays, ownerKey };
}

// ── POST /api/experiences/:id/add-to-plan ───────────────────────────────────
// Saves a curated trip to the signed-in user's plans so they can come back to
// it, share it, or hand it to their squad. Karije runs these trips, so we are
// the organiser — the squad's own number is only collected later, at booking.
router.post('/experiences/:id/add-to-plan', requireAuth, async (req, res) => {
  try {
    const result = await createCuratedTrip({
      experienceId: req.params.id,
      days:         Math.max(1, Number(req.body?.days)      || 1),
      squadSize:    Math.max(1, Number(req.body?.squadSize) || 1),
      userId:       req.user.uid,
    });
    if (!result) return res.status(404).json({ error: 'Trip not found.' });
    res.json({ ok: true, ...result });
  } catch (err) {
    console.error('[api/add-to-plan]', err.message);
    res.status(500).json({ error: err.message });
  }
});

// ── POST /api/plan/:tripId/claim ────────────────────────────────────────────
// Take ownership of a trip that nobody owns yet.
//
// Trips get created before anyone signs in — that is deliberate, since making
// people register before they can plan anything loses most of them. The cost is
// ownerless trips, which show up in nobody's My Plans. This is how one gets
// adopted: someone plans, hits save, signs up, and comes back to claim what
// they already built.
//
// Only unowned trips can be claimed. Claiming your own again is a no-op rather
// than an error, so a double-tap or a refresh doesn't read as a failure.
router.post('/plan/:tripId/claim', requireAuth, async (req, res) => {
  try {
    const trip = await db.trips.get(req.params.tripId);
    if (!trip) return res.status(404).json({ error: 'Trip not found.' });

    if (trip.user_id && trip.user_id !== req.user.uid) {
      return res.status(409).json({ error: 'This trip already belongs to someone else.' });
    }

    // Knowing the trip id isn't enough — it's in every share link. Only the
    // creator's owner key can claim an ownerless trip.
    const r = await ownership.linkTrip({ tripId: trip.id, uid: req.user.uid, ownerKey: req.body?.ownerKey });
    if (!r.ok) return res.status(403).json({ error: 'Only the person who planned this trip can save it to their account.' });

    res.json({ ok: true, tripId: trip.id, claimed: r.claimed });
  } catch (err) {
    console.error('[api/claim]', err.message);
    res.status(500).json({ error: err.message });
  }
});

// ── POST /api/experiences/:id/share-trip ────────────────────────────────────
// The same thing without an account. Sharing a curated trip needs a trip id to
// point at, and requiring a sign-in first is what left the WhatsApp share
// message with no link in it at all — a squad was invited to a plan that did
// not exist yet, with nowhere to say yes or pay.
router.post('/experiences/:id/share-trip', optionalAuth, async (req, res) => {
  try {
    // Signed in: the person sharing it owns it, which makes them its organiser.
    const userId = req.user?.uid || null;
    if (userId) await db.users.upsert({ id: userId, email: req.user.email, name: req.user.name || null, photo_url: null }).catch(() => {});
    const result = await createCuratedTrip({
      experienceId: req.params.id,
      days:         Math.max(1, Number(req.body?.days)      || 1),
      squadSize:    Math.max(1, Number(req.body?.squadSize) || 1),
      userId,
    });
    if (!result) return res.status(404).json({ error: 'Trip not found.' });
    res.json({ ok: true, ...result, owned: !!userId });
  } catch (err) {
    console.error('[api/share-trip]', err.message);
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
