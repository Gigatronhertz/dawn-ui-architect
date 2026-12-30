const { createClient } = require('@libsql/client');
const { randomUUID } = require('crypto');
const path = require('path');
const fs = require('fs');
const { SEED_DATA } = require('../services/attractions');
const { LAGOS_EXPERIENCES_SEED } = require('../services/experiencesSeed');
const { IMPORTED_TRIP_EXPERIENCES } = require('../services/curatedTripsSeed');
const { NIGHTLIFE_SEED, EVENTS_SEED } = require('../services/nightlifeEventsSeed');

const dataDir = path.join(__dirname, '../data');
if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });

// Local dev: file:./data/mysquadgo.db
// Production (Turso): set DATABASE_URL + DATABASE_AUTH_TOKEN env vars
//
// The remote URL is only honoured in production, or when someone opts in with
// USE_REMOTE_DB=1. backend/.env carries the live Turso credentials, so without
// this guard simply running the server locally would read and write production
// data — seeding it, taking test bookings against it, and deleting from it.
const wantsRemote = process.env.NODE_ENV === 'production' || process.env.USE_REMOTE_DB === '1';
const dbUrl = (wantsRemote && process.env.DATABASE_URL)
  ? process.env.DATABASE_URL
  : `file:${path.join(dataDir, 'mysquadgo.db')}`;

if (!wantsRemote && process.env.DATABASE_URL) {
  console.log('[db] Using the local file database. Set USE_REMOTE_DB=1 to talk to Turso.');
}
const client = createClient(
  (wantsRemote && process.env.DATABASE_AUTH_TOKEN)
    ? { url: dbUrl, authToken: process.env.DATABASE_AUTH_TOKEN }
    : { url: dbUrl }
);

// Initialize schema — runs once at startup before the server accepts requests
const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS agents (
    id          TEXT PRIMARY KEY,
    phone       TEXT UNIQUE NOT NULL,
    agency_name TEXT NOT NULL,
    wa_number   TEXT,
    service_fee INTEGER NOT NULL DEFAULT 10000,
    color       TEXT NOT NULL DEFAULT '#6366f1',
    plan_type   TEXT NOT NULL DEFAULT 'starter',
    tagline     TEXT,
    created_at  INTEGER NOT NULL DEFAULT (unixepoch())
  )`,
  `CREATE TABLE IF NOT EXISTS waitlist (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    phone       TEXT NOT NULL,
    source      TEXT NOT NULL DEFAULT 'unknown',
    created_at  INTEGER NOT NULL DEFAULT (unixepoch()),
    UNIQUE(phone, source)
  )`,
  `CREATE TABLE IF NOT EXISTS trips (
    id                TEXT PRIMARY KEY,
    organiser_phone   TEXT NOT NULL,
    group_id          TEXT,
    origin            TEXT,
    destination       TEXT,
    budget            INTEGER,
    days              INTEGER,
    squad_size        INTEGER,
    accommodation     TEXT,
    date_flexibility  TEXT,
    specific_dates    TEXT,
    dealbreakers      TEXT,
    plan              TEXT,
    selected_date     TEXT,
    selected_hotel    TEXT,
    status            TEXT NOT NULL DEFAULT 'intake',
    platform_fee      INTEGER NOT NULL DEFAULT 5000,
    created_at        INTEGER NOT NULL DEFAULT (unixepoch())
  )`,
  `CREATE TABLE IF NOT EXISTS attractions (
    id       INTEGER PRIMARY KEY AUTOINCREMENT,
    state    TEXT NOT NULL,
    name     TEXT NOT NULL,
    fee_min  INTEGER NOT NULL DEFAULT 0,
    fee_max  INTEGER NOT NULL DEFAULT 0,
    fee_note TEXT,
    UNIQUE(state, name)
  )`,
  `CREATE TABLE IF NOT EXISTS users (
    id          TEXT PRIMARY KEY,
    email       TEXT UNIQUE NOT NULL,
    name        TEXT,
    photo_url   TEXT,
    created_at  INTEGER NOT NULL DEFAULT (unixepoch())
  )`,
  `CREATE TABLE IF NOT EXISTS magic_links (
    token      TEXT PRIMARY KEY,
    email      TEXT NOT NULL,
    trip_id    TEXT,
    redirect   TEXT,
    expires_at INTEGER NOT NULL,
    used       INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL DEFAULT (unixepoch())
  )`,
  `CREATE TABLE IF NOT EXISTS agency_leads (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    name        TEXT NOT NULL,
    agency_name TEXT,
    phone       TEXT NOT NULL,
    email       TEXT NOT NULL,
    source      TEXT NOT NULL DEFAULT 'web',
    created_at  INTEGER NOT NULL DEFAULT (unixepoch()),
    UNIQUE(email)
  )`,
  `CREATE TABLE IF NOT EXISTS experiences (
    id                       TEXT PRIMARY KEY,
    name                     TEXT NOT NULL,
    tagline                  TEXT NOT NULL DEFAULT '',
    description              TEXT NOT NULL DEFAULT '',
    price_per_person_per_day INTEGER NOT NULL DEFAULT 0,
    max_days                 INTEGER NOT NULL DEFAULT 1,
    category                 TEXT NOT NULL DEFAULT 'leisure',
    location                 TEXT NOT NULL DEFAULT '',
    image_id                 TEXT NOT NULL DEFAULT '',
    color_fallback           TEXT NOT NULL DEFAULT '#2F4A33',
    included                 TEXT NOT NULL DEFAULT '[]',
    schedule                 TEXT NOT NULL DEFAULT '[]',
    schedule_overrides       TEXT NOT NULL DEFAULT '{}',
    highlights               TEXT NOT NULL DEFAULT '[]',
    group_min                INTEGER NOT NULL DEFAULT 2,
    group_max                INTEGER NOT NULL DEFAULT 40,
    notes                    TEXT,
    state                    TEXT NOT NULL DEFAULT 'Lagos',
    published                INTEGER NOT NULL DEFAULT 1,
    sort_order               INTEGER NOT NULL DEFAULT 0,
    created_at               INTEGER NOT NULL DEFAULT (unixepoch()),
    updated_at               INTEGER NOT NULL DEFAULT (unixepoch())
  )`,
  // NOTE: `curated_trips` was merged into `experiences` — see curatedTripsSeed.js.
  // The table is no longer created or read; existing databases keep their rows
  // untouched so the old data is recoverable until it is deliberately dropped.
  // `members` and `conversations` belonged to the retired WhatsApp group bot.
  // They are no longer created or read; existing rows are left untouched.
  `CREATE TABLE IF NOT EXISTS participants (
    id         TEXT PRIMARY KEY,
    trip_id    TEXT NOT NULL,
    name       TEXT,
    created_at INTEGER NOT NULL DEFAULT (unixepoch())
  )`,
  // Money paid out to whoever is running a trip. A table rather than columns
  // because payouts happen in stages — a release to book the bus, then the
  // balance — and every one of them needs its own record and reference.
  `CREATE TABLE IF NOT EXISTS payouts (
    id          TEXT PRIMARY KEY,
    trip_id     TEXT NOT NULL,
    amount      INTEGER NOT NULL,
    note        TEXT,
    status      TEXT NOT NULL DEFAULT 'pending',
    reference   TEXT,
    created_at  INTEGER NOT NULL DEFAULT (unixepoch()),
    paid_at     INTEGER
  )`,
  // Every successful charge against a participant — the full share in one
  // shot, or a single monthly installment. Append-only and keyed unique on
  // Paystack's reference so a replayed webhook event is a no-op. "How much
  // has this person actually paid" is always SUM(amount) over this table,
  // never a separately-maintained counter that could drift — same philosophy
  // as ledger.js's own derived-not-stored balances.
  `CREATE TABLE IF NOT EXISTS participant_payments (
    id             TEXT PRIMARY KEY,
    participant_id TEXT NOT NULL,
    trip_id        TEXT NOT NULL,
    amount         INTEGER NOT NULL,
    reference      TEXT NOT NULL UNIQUE,
    created_at     INTEGER NOT NULL DEFAULT (unixepoch())
  )`,
  // Every charge attempt against an agency's ₦10k/month subscription —
  // success or failure. Append-only, same shape as payouts/participant_payments,
  // so an agency (and admin) gets a real billing history without anything
  // separately maintaining a running total.
  `CREATE TABLE IF NOT EXISTS subscription_charges (
    id         TEXT PRIMARY KEY,
    agent_id   TEXT NOT NULL,
    amount     INTEGER NOT NULL,
    reference  TEXT NOT NULL UNIQUE,
    status     TEXT NOT NULL,
    created_at INTEGER NOT NULL DEFAULT (unixepoch())
  )`,
  // AI trip plan credits. One-off packs (₦500 for 3 plans), no expiry — a
  // row per successful purchase, idempotent on the Paystack reference.
  `CREATE TABLE IF NOT EXISTS ai_credit_purchases (
    id         TEXT PRIMARY KEY,
    user_id    TEXT NOT NULL,
    email      TEXT,
    amount     INTEGER NOT NULL,
    credits    INTEGER NOT NULL,
    reference  TEXT NOT NULL UNIQUE,
    created_at INTEGER NOT NULL DEFAULT (unixepoch())
  )`,
  // One row per AI plan generated through the web planner, recording how it
  // was paid for: 'free' (everyone's first plan), 'credit' (from a pack) or
  // 'pro' (Pro agencies generate free). A credit balance is always
  // SUM(purchases) - COUNT(credit rows) — derived, never stored — and a
  // generation that fails deletes its row, which is the refund.
  `CREATE TABLE IF NOT EXISTS ai_plan_usage (
    trip_id    TEXT PRIMARY KEY,
    user_id    TEXT,
    email      TEXT,
    kind       TEXT NOT NULL,
    created_at INTEGER NOT NULL DEFAULT (unixepoch())
  )`,
  // The free plan is one per email. Enforced here too, so two submits racing
  // each other can't both get one.
  `CREATE UNIQUE INDEX IF NOT EXISTS ai_plan_usage_one_free
     ON ai_plan_usage(email) WHERE kind = 'free'`,
  // Uploaded trip photos. Deliberately its own table: the Explore page does
  // SELECT * FROM experiences on every load, and image bytes must never ride
  // along with it. Trips reference a row here by URL path, not by join.
  `CREATE TABLE IF NOT EXISTS trip_images (
    id         TEXT PRIMARY KEY,
    mime       TEXT NOT NULL,
    bytes      BLOB NOT NULL,
    byte_size  INTEGER NOT NULL,
    created_at INTEGER NOT NULL DEFAULT (unixepoch())
  )`,
  // An agency runs the same shape of trip again and again — the same stops at
  // the same prices, with only the dates moving. A template stores that shape
  // so the next one starts from it instead of from an empty day.
  //
  // days_json holds the builder's own day/stop structure, so applying a
  // template is a straight restore rather than a lossy reconstruction.
  `CREATE TABLE IF NOT EXISTS trip_templates (
    id          TEXT PRIMARY KEY,
    agent_id    TEXT NOT NULL,
    name        TEXT NOT NULL,
    city        TEXT,
    squad_size  INTEGER NOT NULL DEFAULT 1,
    day_count   INTEGER NOT NULL DEFAULT 1,
    per_person  INTEGER NOT NULL DEFAULT 0,
    days_json   TEXT NOT NULL,
    created_at  INTEGER NOT NULL DEFAULT (unixepoch())
  )`,
  // Curated nightlife venues for Explore's "Nightlife in {city}" section.
  // Separate from `attractions` — that table is the AI planner's price sheet
  // and classifies "Nightlife" by name heuristic; this one is admin-picked,
  // with a photo and a tagline, the same way an experience is.
  `CREATE TABLE IF NOT EXISTS nightlife_venues (
    id             TEXT PRIMARY KEY,
    name           TEXT NOT NULL,
    tagline        TEXT NOT NULL DEFAULT '',
    vibe           TEXT NOT NULL DEFAULT 'Bar',
    location       TEXT NOT NULL DEFAULT '',
    image_id       TEXT NOT NULL DEFAULT '',
    color_fallback TEXT NOT NULL DEFAULT '#1A1A1A',
    fee_min        INTEGER NOT NULL DEFAULT 0,
    fee_max        INTEGER NOT NULL DEFAULT 0,
    fee_note       TEXT,
    weekly_program TEXT NOT NULL DEFAULT '[]',
    state          TEXT NOT NULL DEFAULT 'Lagos',
    published      INTEGER NOT NULL DEFAULT 1,
    sort_order     INTEGER NOT NULL DEFAULT 0,
    created_at     INTEGER NOT NULL DEFAULT (unixepoch()),
    updated_at     INTEGER NOT NULL DEFAULT (unixepoch())
  )`,
  // Curated events for Explore's "What's on" section — concerts, festivals,
  // pop-ups. Nothing generates these; an admin adds only events that are real.
  `CREATE TABLE IF NOT EXISTS events (
    id             TEXT PRIMARY KEY,
    name           TEXT NOT NULL,
    tagline        TEXT NOT NULL DEFAULT '',
    description    TEXT NOT NULL DEFAULT '',
    category       TEXT NOT NULL DEFAULT 'other',
    location       TEXT NOT NULL DEFAULT '',
    event_date     TEXT,
    image_id       TEXT NOT NULL DEFAULT '',
    color_fallback TEXT NOT NULL DEFAULT '#2F4A33',
    price_min      INTEGER NOT NULL DEFAULT 0,
    price_max      INTEGER NOT NULL DEFAULT 0,
    price_note     TEXT,
    ticket_url     TEXT,
    state          TEXT NOT NULL DEFAULT 'Lagos',
    published      INTEGER NOT NULL DEFAULT 1,
    sort_order     INTEGER NOT NULL DEFAULT 0,
    created_at     INTEGER NOT NULL DEFAULT (unixepoch()),
    updated_at     INTEGER NOT NULL DEFAULT (unixepoch())
  )`,
];

// Safe schema migrations — new columns added after initial release.
// Each statement is run once; duplicate-column errors are swallowed.
const MIGRATIONS = [
  `ALTER TABLE trips ADD COLUMN scraped       TEXT`,
  `ALTER TABLE trips ADD COLUMN intake_json   TEXT`,
  `ALTER TABLE trips ADD COLUMN user_id       TEXT`,
  `ALTER TABLE trips ADD COLUMN notify_email  TEXT`,
  // Phase C — link agents to JWT users
  `ALTER TABLE agents ADD COLUMN user_id TEXT`,
  `ALTER TABLE agents ADD COLUMN email   TEXT`,
  // Phase 6 — payment columns on participants
  `ALTER TABLE participants ADD COLUMN email        TEXT`,
  `ALTER TABLE participants ADD COLUMN paid         INTEGER NOT NULL DEFAULT 0`,
  `ALTER TABLE participants ADD COLUMN amount       INTEGER`,
  `ALTER TABLE participants ADD COLUMN paystack_ref TEXT`,
  `ALTER TABLE participants ADD COLUMN paystack_url TEXT`,
  `ALTER TABLE participants ADD COLUMN paid_at      INTEGER`,
  // Phase 7 — email + password auth
  `ALTER TABLE users ADD COLUMN password_hash   TEXT`,
  `ALTER TABLE users ADD COLUMN email_verified  INTEGER NOT NULL DEFAULT 0`,
  // Phase 8 — the web intake asks for a hotel ceiling per night instead of a
  // whole-trip budget. The WhatsApp bot still collects `budget`, so both live
  // side by side and planGenerator falls back when this is null.
  `ALTER TABLE trips ADD COLUMN hotel_budget_per_night INTEGER`,
  // Phase 9 — the shared link collects a way to follow someone up. Anyone who
  // isn't ready to pay yet can leave their details instead, so a "not now" is
  // a lead rather than a lost visitor.
  `ALTER TABLE participants ADD COLUMN wa_number      TEXT`,
  `ALTER TABLE participants ADD COLUMN wants_reminders INTEGER NOT NULL DEFAULT 0`,
  // Phase 10 — chasing unpaid squad members. Tracked per participant so a
  // reminder is never sent twice for the same step, even if the runner
  // restarts or two instances overlap.
  `ALTER TABLE participants ADD COLUMN reminders_sent  INTEGER NOT NULL DEFAULT 0`,
  `ALTER TABLE participants ADD COLUMN last_reminded_at INTEGER`,
  // Phase 11 — Karije collects for the trip and disburses to whoever is
  // running it. The fee is snapshotted per trip so changing the platform rate
  // never re-prices a squad that is already collecting.
  `ALTER TABLE trips ADD COLUMN service_fee_per_person INTEGER`,
  `ALTER TABLE trips ADD COLUMN payout_bank_code    TEXT`,
  `ALTER TABLE trips ADD COLUMN payout_account_no   TEXT`,
  `ALTER TABLE trips ADD COLUMN payout_account_name TEXT`,
  // Phase 12 — agency-owned trips. A Pro agency authors the trip itself, owns
  // it, and chooses whether it shows in the Karije catalog or lives only at
  // its share link. agent_id is kept separate from user_id on purpose:
  // user_id is whoever clicked save, agent_id is the agency the trip belongs
  // to, so the trip survives a change of login behind the agency.
  `ALTER TABLE trips ADD COLUMN agent_id       TEXT`,
  `ALTER TABLE trips ADD COLUMN listed         INTEGER NOT NULL DEFAULT 0`,
  `ALTER TABLE trips ADD COLUMN title          TEXT`,
  `ALTER TABLE trips ADD COLUMN summary        TEXT`,
  `ALTER TABLE trips ADD COLUMN cover_image_id TEXT`,
  // Phase 13 — agency branding. The id points into trip_images, which is a
  // generic blob store despite the name, so logos get the same immutable
  // caching the trip photos already have.
  `ALTER TABLE agents ADD COLUMN logo_image_id TEXT`,
  // Phase 14 — a nightlife venue's weekly line-up (Wednesday karaoke, Friday
  // party night, etc.), shown when someone opens the venue's detail view.
  `ALTER TABLE nightlife_venues ADD COLUMN weekly_program TEXT NOT NULL DEFAULT '[]'`,
  // Trips that charge men and women different prices (admin: "Different
  // prices for men and women"). Off by default; the single price still applies.
  `ALTER TABLE experiences ADD COLUMN gender_pricing INTEGER NOT NULL DEFAULT 0`,
  `ALTER TABLE experiences ADD COLUMN price_male     INTEGER`,
  `ALTER TABLE experiences ADD COLUMN price_female   INTEGER`,
  // What a traveller picked on such a trip: 'male' or 'female'.
  `ALTER TABLE participants ADD COLUMN gender TEXT`,
  // Same option on nightlife venues and events (shown on the site; they are
  // not paid through Karije).
  `ALTER TABLE nightlife_venues ADD COLUMN gender_pricing INTEGER NOT NULL DEFAULT 0`,
  `ALTER TABLE nightlife_venues ADD COLUMN price_male     INTEGER`,
  `ALTER TABLE nightlife_venues ADD COLUMN price_female   INTEGER`,
  `ALTER TABLE events ADD COLUMN gender_pricing INTEGER NOT NULL DEFAULT 0`,
  `ALTER TABLE events ADD COLUMN price_male     INTEGER`,
  `ALTER TABLE events ADD COLUMN price_female   INTEGER`,
  // Whether a Karije listing is worded as a trip or an event on the site
  // ("Plan this event", "Join this event").
  `ALTER TABLE experiences ADD COLUMN kind TEXT NOT NULL DEFAULT 'trip'`,
  // Admin can turn monthly payments off for a Karije listing (copied onto each
  // trip made from it) or for one trip already shared.
  `ALTER TABLE experiences ADD COLUMN monthly_off INTEGER NOT NULL DEFAULT 0`,
  `ALTER TABLE trips ADD COLUMN monthly_off INTEGER NOT NULL DEFAULT 0`,
  // Admin switches on "Organiser view" for a user: a payments overview of the
  // trips they planned, in My Plans.
  `ALTER TABLE users ADD COLUMN organiser_tools INTEGER NOT NULL DEFAULT 0`,
  // Where Karije pays someone who organises a trip from a Karije listing.
  `ALTER TABLE users ADD COLUMN payout_bank_code    TEXT`,
  `ALTER TABLE users ADD COLUMN payout_bank_name    TEXT`,
  `ALTER TABLE users ADD COLUMN payout_account_no   TEXT`,
  `ALTER TABLE users ADD COLUMN payout_account_name TEXT`,
  // A traveller's ticket, issued when their place is paid in full.
  `ALTER TABLE participants ADD COLUMN ticket_code    TEXT`,
  `ALTER TABLE participants ADD COLUMN ticket_sent_at INTEGER`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_participants_ticket ON participants(ticket_code)`,
  // Refunds and cancellations. A refund is a negative row in
  // participant_payments (reference 'refund:<original reference>'), so every
  // sum of what someone paid nets it off by itself.
  `ALTER TABLE participants ADD COLUMN refund_requested_at INTEGER`,
  `ALTER TABLE participants ADD COLUMN refunding_at        INTEGER`,
  `ALTER TABLE participants ADD COLUMN refunded_at         INTEGER`,
  `ALTER TABLE trips ADD COLUMN cancelled_at  INTEGER`,
  `ALTER TABLE trips ADD COLUMN cancel_reason TEXT`,
  // Deleted by admin after everyone was refunded: hidden everywhere, rows
  // kept so the payment and refund history still adds up.
  `ALTER TABLE trips ADD COLUMN deleted_at INTEGER`,
  // A trip planned from a Karije listing after Dec 2026: Karije runs it and
  // keeps the money; whoever shared it isn't paid out. Older planned trips
  // (0) keep their organiser payout until they finish.
  `ALTER TABLE trips ADD COLUMN karije_runs INTEGER NOT NULL DEFAULT 0`,
  // Accounts admin deleted: any sign-in token issued before deleted_at is
  // refused, so an old session can't bring the account back.
  `CREATE TABLE IF NOT EXISTS deleted_accounts (
    user_id    TEXT PRIMARY KEY,
    email      TEXT,
    deleted_at INTEGER NOT NULL
  )`,
  // Phase 15 — the attractions table started as a bare name+fee price sheet
  // for the AI planner; a real Lagos places import (Sept 2026) needs it to
  // carry a photo and contact details too, same as any other venue.
  `ALTER TABLE attractions ADD COLUMN image_id         TEXT`,
  `ALTER TABLE attractions ADD COLUMN address          TEXT`,
  `ALTER TABLE attractions ADD COLUMN phone            TEXT`,
  `ALTER TABLE attractions ADD COLUMN google_maps_link TEXT`,
  `ALTER TABLE attractions ADD COLUMN description      TEXT`,
  `ALTER TABLE attractions ADD COLUMN source_url       TEXT`,
  // Phase 16 — the Pro dashboard needed a way to get a finished trip out of
  // the working list without touching `status` (which every join/pay/view
  // route gates on — repurposing it to mean "done" would have locked
  // travellers out of a plan they already paid into). completed_at is
  // deliberately a separate, purely organisational flag the agency sets
  // themselves; nothing else in the app reads it. view_count is a plain
  // counter bumped every time the public share link is opened, so "how many
  // people have even looked at this" stops being a guess.
  `ALTER TABLE trips ADD COLUMN completed_at INTEGER`,
  `ALTER TABLE trips ADD COLUMN view_count   INTEGER NOT NULL DEFAULT 0`,
  // Phase 17 — same "notify me when it's ready" opt-in as notify_email, for
  // WhatsApp. Separate column rather than reusing notify_email's slot since
  // someone may give one, the other, or both.
  `ALTER TABLE trips ADD COLUMN notify_wa TEXT`,
  // Phase 18 — agency verification. An agency's trips only surface publicly
  // once verification_status is 'verified' (checked in /api/listings) — the
  // actual document review happens off-platform, this just records the
  // outcome. id_document_image_id / business_doc_image_id point into
  // trip_images (the existing blob store) but are served through a separate,
  // admin-key-gated route rather than the public /api/trip-image/:id one —
  // unlike a logo or trip photo, an ID/passport scan is not meant to be public.
  `ALTER TABLE agents ADD COLUMN verification_status  TEXT NOT NULL DEFAULT 'pending'`,
  `ALTER TABLE agents ADD COLUMN nin                  TEXT`,
  `ALTER TABLE agents ADD COLUMN id_document_image_id TEXT`,
  `ALTER TABLE agents ADD COLUMN business_doc_image_id TEXT`,
  `ALTER TABLE agents ADD COLUMN social_links         TEXT`,
  `ALTER TABLE agents ADD COLUMN verified_at          INTEGER`,
  // Phase 19 — held-and-released payments. An agency's own saved bank
  // details, copied onto each new trip at creation time (see trips.payout_*
  // below) so a later bank-detail change never retroactively moves where an
  // in-flight trip's money goes — same snapshot pattern as
  // service_fee_per_person.
  `ALTER TABLE agents ADD COLUMN payout_bank_code    TEXT`,
  `ALTER TABLE agents ADD COLUMN payout_account_no   TEXT`,
  `ALTER TABLE agents ADD COLUMN payout_account_name TEXT`,
  // Phase 20 — monthly installment payments on pro trips. A participant can
  // commit to paying their share over several months instead of one lump
  // sum; next_due_at is when their next installment/reminder is due, reset
  // forward ~30 days each time recordParticipantPayment credits one.
  // "Money paid so far" is deliberately not a column here — it's always
  // SUM(participant_payments.amount), which can't drift out of sync.
  `ALTER TABLE participants ADD COLUMN payment_plan       TEXT NOT NULL DEFAULT 'full'`,
  `ALTER TABLE participants ADD COLUMN installment_months INTEGER`,
  `ALTER TABLE participants ADD COLUMN next_due_at        INTEGER`,
  // An agency's installment subscribers get one periodic digest rather than
  // a message per trip per subscriber — this is when that last went out.
  `ALTER TABLE agents ADD COLUMN last_installment_digest_at INTEGER`,
  // Phase 21 — not every agency trip supports installments; the trip's own
  // creator opts in and sets the guardrails. min_months is floored at 2 by
  // every route that reads it (one month can't be split monthly), and
  // min_amount protects an agency from a plan so long-dated the monthly
  // charge becomes too small to be worth collecting.
  `ALTER TABLE trips ADD COLUMN installments_enabled    INTEGER NOT NULL DEFAULT 0`,
  `ALTER TABLE trips ADD COLUMN installment_min_months  INTEGER NOT NULL DEFAULT 2`,
  `ALTER TABLE trips ADD COLUMN installment_max_months  INTEGER NOT NULL DEFAULT 12`,
  `ALTER TABLE trips ADD COLUMN installment_min_amount  INTEGER`,
  // Phase 22 — ₦10,000/month agency subscription billing. DEFAULT 'exempt'
  // is deliberate, not just a placeholder: SQLite backfills it onto every
  // row that already exists the moment this column is added, which is
  // exactly the grandfather clause every currently-onboarded agency needs —
  // nobody gets surprise-billed. New agencies land here too; nothing flips
  // an agency to 'active' implicitly — only the agency's own "Add billing"
  // card-capture flow, or an explicit admin override, ever does that.
  `ALTER TABLE agents ADD COLUMN subscription_status TEXT NOT NULL DEFAULT 'exempt'`,
  `ALTER TABLE agents ADD COLUMN subscription_authorization_code TEXT`,
  `ALTER TABLE agents ADD COLUMN subscription_next_charge_at INTEGER`,
  `ALTER TABLE agents ADD COLUMN subscription_failed_attempts INTEGER NOT NULL DEFAULT 0`,
  // Phase 23 — fees reworked (Sept 2026). Karije takes no per-person fee and
  // no percentage on any trip: agencies pay the monthly subscription, and
  // Karije's own curated trips are Karije's to run. platform_fee_pct briefly
  // held a 10% margin on curated trips; it is zeroed and no longer read.
  `ALTER TABLE trips ADD COLUMN platform_fee_pct INTEGER NOT NULL DEFAULT 0`,
  // Both idempotent, so safe on every boot.
  `UPDATE trips SET service_fee_per_person = 0 WHERE service_fee_per_person IS NULL OR service_fee_per_person <> 0`,
  `UPDATE trips SET platform_fee_pct = 0 WHERE platform_fee_pct <> 0`,
  // Phase 24 — agency trips carry a price the agency sets, instead of one
  // added up from stop costs (which stay on the stops as the agency's own
  // notes). Plus what the price includes and a date payment closes.
  `ALTER TABLE trips ADD COLUMN price_per_person INTEGER`,
  `ALTER TABLE trips ADD COLUMN included_json    TEXT`,
  `ALTER TABLE trips ADD COLUMN pay_by           TEXT`,
  `ALTER TABLE trip_templates ADD COLUMN included_json TEXT`,
  // A friend-trip organiser's fee for the Reminders option.
  `CREATE TABLE IF NOT EXISTS trip_fees (
    reference      TEXT PRIMARY KEY,
    trip_id        TEXT NOT NULL,
    tier           TEXT NOT NULL,
    amount         INTEGER NOT NULL,
    account_number TEXT,
    account_name   TEXT,
    bank_name      TEXT,
    expires_at     TEXT,
    status         TEXT NOT NULL DEFAULT 'awaiting',
    paid_at        INTEGER,
    created_at     INTEGER NOT NULL DEFAULT (unixepoch())
  )`,
  // What a friend trip has switched on: none (free), notify or managed.
  `ALTER TABLE trips ADD COLUMN collection_tier TEXT NOT NULL DEFAULT 'none'`,
  `ALTER TABLE trips ADD COLUMN payout_bank_name TEXT`,
  `ALTER TABLE agents ADD COLUMN payout_bank_name TEXT`,
  // A trip planned before signing in gets a private owner key; only its holder
  // can attach the trip to an account or change it.
  `ALTER TABLE trips ADD COLUMN owner_key TEXT`,
  `ALTER TABLE magic_links ADD COLUMN owner_key TEXT`,
  // Risk flags (services/risk.js): payout account changes, and the review
  // recorded against each flag.
  `CREATE TABLE IF NOT EXISTS payout_changes (
    id               INTEGER PRIMARY KEY AUTOINCREMENT,
    subject          TEXT NOT NULL,
    subject_id       TEXT NOT NULL,
    old_account      TEXT,
    new_account      TEXT,
    new_account_name TEXT,
    created_at       INTEGER NOT NULL DEFAULT (unixepoch())
  )`,
  // "Karije books it" friend trips: the organiser asks, Karije quotes a price
  // per person and books the trip itself, as the seller (merchant of record).
  `ALTER TABLE trips ADD COLUMN managed_status       TEXT`,
  `ALTER TABLE trips ADD COLUMN managed_price        INTEGER`,
  `ALTER TABLE trips ADD COLUMN managed_pay_by       TEXT`,
  `ALTER TABLE trips ADD COLUMN managed_note         TEXT`,
  `ALTER TABLE trips ADD COLUMN managed_requested_at INTEGER`,
  `ALTER TABLE trips ADD COLUMN managed_quoted_at    INTEGER`,
  `ALTER TABLE trips ADD COLUMN managed_decided_at   INTEGER`,
  // Instalment auto-pay: the traveller's consent, the reusable Paystack card
  // authorization from their first instalment, and the charge attempts.
  `ALTER TABLE participants ADD COLUMN autopay                 INTEGER NOT NULL DEFAULT 0`,
  `ALTER TABLE participants ADD COLUMN autopay_consented_at    INTEGER`,
  `ALTER TABLE participants ADD COLUMN paystack_auth_code      TEXT`,
  `ALTER TABLE participants ADD COLUMN paystack_auth_email     TEXT`,
  `ALTER TABLE participants ADD COLUMN autopay_card            TEXT`,
  `ALTER TABLE participants ADD COLUMN autopay_failures        INTEGER NOT NULL DEFAULT 0`,
  `ALTER TABLE participants ADD COLUMN autopay_last_attempt_at INTEGER`,
  `ALTER TABLE participants ADD COLUMN autopay_notice_for      INTEGER`,
  // A place on a trip that takes payment is reserved until the traveller's
  // first payment; unpaid reservations are released (services/reservations.js).
  `ALTER TABLE participants ADD COLUMN released_at INTEGER`,
  // How long an unpaid place is held on this trip, set by its owner (default 24).
  `ALTER TABLE trips ADD COLUMN reservation_hours INTEGER`,
  // The Paystack checkout for a friend-trip fee.
  `ALTER TABLE trip_fees ADD COLUMN checkout_url TEXT`,
  // Friend-trip escrow was removed; a trip that had it keeps the reminders it included.
  `UPDATE trips SET collection_tier = 'notify' WHERE collection_tier = 'escrow'`,
  // A traveller's place belongs to their account, so it follows them to any
  // device; their phone is remembered so they don't type it again.
  `ALTER TABLE participants ADD COLUMN user_id TEXT`,
  `CREATE INDEX IF NOT EXISTS idx_participants_user ON participants(user_id)`,
  `ALTER TABLE users ADD COLUMN phone TEXT`,
  `CREATE TABLE IF NOT EXISTS risk_reviews (
    flag_id     TEXT PRIMARY KEY,
    status      TEXT NOT NULL,
    note        TEXT NOT NULL,
    reviewer    TEXT,
    reviewed_at INTEGER NOT NULL
  )`,
  // Existing agency trips keep the price they were already collecting at.
  `UPDATE trips SET price_per_person = CAST(json_extract(plan, '$.cost_breakdown.per_person') AS INTEGER)
     WHERE agent_id IS NOT NULL AND price_per_person IS NULL AND json_valid(plan)`,

  // ── Community (services/community.js, routes/community.js) ─────────────────
  // A public profile is opt-in: first name, photo, handle, a short bio.
  `ALTER TABLE users ADD COLUMN handle TEXT`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_users_handle ON users(lower(handle))`,
  `ALTER TABLE users ADD COLUMN bio TEXT`,
  `ALTER TABLE users ADD COLUMN public_profile INTEGER NOT NULL DEFAULT 0`,
  `ALTER TABLE users ADD COLUMN adult_confirmed_at INTEGER`,
  `ALTER TABLE users ADD COLUMN banned_at INTEGER`,
  `ALTER TABLE users ADD COLUMN banned_reason TEXT`,
  // A Karije face: small numbers for skin, hair, eyes… (see community.js FACE_LIMITS).
  `ALTER TABLE users ADD COLUMN face TEXT`,
  // Chat messages can be a photo or a face sticker; body keeps a text summary.
  `ALTER TABLE messages ADD COLUMN kind TEXT NOT NULL DEFAULT 'text'`,
  `ALTER TABLE messages ADD COLUMN image_id TEXT`,
  `ALTER TABLE messages ADD COLUMN sticker TEXT`,
  `ALTER TABLE users ADD COLUMN last_seen_at INTEGER`,
  `ALTER TABLE users ADD COLUMN last_city TEXT`,
  // An open plan: "Karaoke at Insomnia, Friday, looking for 3".
  `CREATE TABLE IF NOT EXISTS posts (
    id          TEXT PRIMARY KEY,
    user_id     TEXT NOT NULL,
    city        TEXT NOT NULL,
    area        TEXT,
    title       TEXT NOT NULL,
    body        TEXT,
    venue       TEXT,
    lat         REAL,
    lng         REAL,
    starts_at   INTEGER NOT NULL,
    spots       INTEGER NOT NULL DEFAULT 1,
    cost        INTEGER NOT NULL DEFAULT 0,
    event_id    TEXT,
    trip_id     TEXT,
    image_id    TEXT,
    status      TEXT NOT NULL DEFAULT 'open',
    created_at  INTEGER NOT NULL DEFAULT (unixepoch())
  )`,
  `CREATE INDEX IF NOT EXISTS idx_posts_city ON posts(city, starts_at)`,
  `CREATE TABLE IF NOT EXISTS post_members (
    post_id     TEXT NOT NULL,
    user_id     TEXT NOT NULL,
    status      TEXT NOT NULL DEFAULT 'pending',
    message     TEXT,
    created_at  INTEGER NOT NULL DEFAULT (unixepoch()),
    decided_at  INTEGER,
    PRIMARY KEY (post_id, user_id)
  )`,
  // The wall: "free now", "need a +1 for a gig". One per person, expires.
  `CREATE TABLE IF NOT EXISTS statuses (
    user_id     TEXT PRIMARY KEY,
    city        TEXT NOT NULL,
    area        TEXT,
    text        TEXT NOT NULL,
    created_at  INTEGER NOT NULL DEFAULT (unixepoch()),
    expires_at  INTEGER NOT NULL
  )`,
  // Chat: a room per plan, open area rooms, and direct messages (accepted first).
  `CREATE TABLE IF NOT EXISTS rooms (
    id          TEXT PRIMARY KEY,
    kind        TEXT NOT NULL,
    post_id     TEXT,
    city        TEXT,
    area        TEXT,
    name        TEXT,
    dm_key      TEXT,
    dm_from     TEXT,
    dm_accepted INTEGER NOT NULL DEFAULT 0,
    created_at  INTEGER NOT NULL DEFAULT (unixepoch())
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_rooms_dm ON rooms(dm_key)`,
  `CREATE TABLE IF NOT EXISTS room_members (
    room_id      TEXT NOT NULL,
    user_id      TEXT NOT NULL,
    joined_at    INTEGER NOT NULL DEFAULT (unixepoch()),
    last_read_id INTEGER NOT NULL DEFAULT 0,
    muted        INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (room_id, user_id)
  )`,
  `CREATE TABLE IF NOT EXISTS messages (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    room_id     TEXT NOT NULL,
    user_id     TEXT NOT NULL,
    body        TEXT NOT NULL,
    created_at  INTEGER NOT NULL DEFAULT (unixepoch()),
    removed_at  INTEGER
  )`,
  `CREATE INDEX IF NOT EXISTS idx_messages_room ON messages(room_id, id)`,
  `CREATE TABLE IF NOT EXISTS reports (
    id           TEXT PRIMARY KEY,
    reporter_id  TEXT NOT NULL,
    target_kind  TEXT NOT NULL,
    target_id    TEXT NOT NULL,
    target_user  TEXT,
    reason       TEXT NOT NULL,
    details      TEXT,
    created_at   INTEGER NOT NULL DEFAULT (unixepoch()),
    resolved_at  INTEGER,
    action       TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS blocks (
    user_id     TEXT NOT NULL,
    blocked_id  TEXT NOT NULL,
    created_at  INTEGER NOT NULL DEFAULT (unixepoch()),
    PRIMARY KEY (user_id, blocked_id)
  )`,
  `CREATE TABLE IF NOT EXISTS saves (
    user_id     TEXT NOT NULL,
    kind        TEXT NOT NULL,
    ref_id      TEXT NOT NULL,
    created_at  INTEGER NOT NULL DEFAULT (unixepoch()),
    PRIMARY KEY (user_id, kind, ref_id)
  )`,
  `CREATE TABLE IF NOT EXISTS notifications (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id     TEXT NOT NULL,
    kind        TEXT NOT NULL,
    title       TEXT NOT NULL,
    body        TEXT,
    link        TEXT,
    created_at  INTEGER NOT NULL DEFAULT (unixepoch()),
    read_at     INTEGER
  )`,
  `CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, id)`,
  // Addresses already looked up, so each one costs one Google call ever.
  `CREATE TABLE IF NOT EXISTS geo_cache (
    query       TEXT PRIMARY KEY,
    lat         REAL,
    lng         REAL,
    created_at  INTEGER NOT NULL DEFAULT (unixepoch())
  )`,
  // Photos people upload for a plan. Uploaded first (owner recorded), then
  // attached when the plan is posted, so nobody can attach someone else's.
  `CREATE TABLE IF NOT EXISTS community_uploads (
    id          TEXT PRIMARY KEY,
    user_id     TEXT NOT NULL,
    post_id     TEXT,
    created_at  INTEGER NOT NULL DEFAULT (unixepoch())
  )`,
  `CREATE TABLE IF NOT EXISTS post_images (
    post_id     TEXT NOT NULL,
    image_id    TEXT NOT NULL,
    position    INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (post_id, image_id)
  )`,

  // ── Planning together (routes/tripTools.js) ─────────────────────────────
  // Who may edit a trip's plan. The creator is always the owner; everyone
  // else on the trip is a viewer unless the owner makes them an editor.
  `CREATE TABLE IF NOT EXISTS trip_roles (
    trip_id    TEXT NOT NULL,
    member_key TEXT NOT NULL,
    role       TEXT NOT NULL DEFAULT 'viewer',
    PRIMARY KEY (trip_id, member_key)
  )`,
  `ALTER TABLE trips ADD COLUMN plan_version INTEGER NOT NULL DEFAULT 0`,
  `ALTER TABLE trips ADD COLUMN currency TEXT NOT NULL DEFAULT 'NGN'`,
  `CREATE TABLE IF NOT EXISTS trip_polls (
    id         TEXT PRIMARY KEY,
    trip_id    TEXT NOT NULL,
    kind       TEXT NOT NULL DEFAULT 'other',
    question   TEXT NOT NULL,
    options    TEXT NOT NULL,
    created_by TEXT NOT NULL,
    closed_at  INTEGER,
    winner     INTEGER,
    created_at INTEGER NOT NULL DEFAULT (unixepoch())
  )`,
  `CREATE TABLE IF NOT EXISTS trip_poll_votes (
    poll_id    TEXT NOT NULL,
    member_key TEXT NOT NULL,
    option_idx INTEGER NOT NULL,
    PRIMARY KEY (poll_id, member_key)
  )`,
  // Money spent during the trip, outside Karije: who paid, split among whom.
  // amount_trip is the amount in the trip's own currency, fixed when added.
  `CREATE TABLE IF NOT EXISTS trip_expenses (
    id          TEXT PRIMARY KEY,
    trip_id     TEXT NOT NULL,
    kind        TEXT NOT NULL DEFAULT 'expense',
    description TEXT NOT NULL,
    amount      INTEGER NOT NULL,
    currency    TEXT NOT NULL DEFAULT 'NGN',
    amount_trip INTEGER NOT NULL,
    paid_by     TEXT NOT NULL,
    split_among TEXT NOT NULL,
    created_by  TEXT NOT NULL,
    created_at  INTEGER NOT NULL DEFAULT (unixepoch())
  )`,
  `CREATE TABLE IF NOT EXISTS trip_comments (
    id         TEXT PRIMARY KEY,
    trip_id    TEXT NOT NULL,
    target     TEXT NOT NULL,
    member_key TEXT NOT NULL,
    name       TEXT,
    body       TEXT NOT NULL,
    created_at INTEGER NOT NULL DEFAULT (unixepoch())
  )`,
  // Ratings for a Karije trip (experience), a Pro agency, or one trip.
  `CREATE TABLE IF NOT EXISTS reviews (
    id          TEXT PRIMARY KEY,
    target_kind TEXT NOT NULL,
    target_id   TEXT NOT NULL,
    user_id     TEXT NOT NULL,
    trip_id     TEXT,
    rating      INTEGER NOT NULL,
    body        TEXT,
    hidden      INTEGER NOT NULL DEFAULT 0,
    created_at  INTEGER NOT NULL DEFAULT (unixepoch()),
    UNIQUE (target_kind, target_id, user_id)
  )`,
  // Book now: a Karije experience or an event ticket, paid and confirmed at once.
  `CREATE TABLE IF NOT EXISTS bookings (
    id           TEXT PRIMARY KEY,
    reference    TEXT UNIQUE NOT NULL,
    kind         TEXT NOT NULL,
    item_id      TEXT NOT NULL,
    item_name    TEXT NOT NULL,
    user_id      TEXT,
    name         TEXT NOT NULL,
    email        TEXT NOT NULL,
    phone        TEXT,
    on_date      TEXT,
    quantity     INTEGER NOT NULL DEFAULT 1,
    unit_price   INTEGER NOT NULL,
    total        INTEGER NOT NULL,
    status       TEXT NOT NULL DEFAULT 'pending',
    code         TEXT,
    paid_at      INTEGER,
    created_at   INTEGER NOT NULL DEFAULT (unixepoch())
  )`,
  // A traveller's own bookings and papers: tickets, stays, visas, passports.
  // Private to that traveller; files live in trip_images under a doc_ id,
  // which the public image route refuses to serve.
  `CREATE TABLE IF NOT EXISTS wallet_items (
    id          TEXT PRIMARY KEY,
    user_id     TEXT NOT NULL,
    kind        TEXT NOT NULL DEFAULT 'booking',
    title       TEXT NOT NULL,
    provider    TEXT,
    reference   TEXT,
    starts_on   TEXT,
    ends_on     TEXT,
    trip_id     TEXT,
    notes       TEXT,
    file_id     TEXT,
    file_mime   TEXT,
    booking_id  TEXT,
    created_at  INTEGER NOT NULL DEFAULT (unixepoch())
  )`,
  // Pro organiser tools: discount codes and the questions on a trip's sign-up.
  `CREATE TABLE IF NOT EXISTS discount_codes (
    id          TEXT PRIMARY KEY,
    agent_id    TEXT NOT NULL,
    trip_id     TEXT,
    code        TEXT NOT NULL,
    percent_off INTEGER,
    amount_off  INTEGER,
    max_uses    INTEGER,
    used        INTEGER NOT NULL DEFAULT 0,
    expires_on  TEXT,
    active      INTEGER NOT NULL DEFAULT 1,
    created_at  INTEGER NOT NULL DEFAULT (unixepoch()),
    UNIQUE (agent_id, code)
  )`,
  `ALTER TABLE participants ADD COLUMN discount_code   TEXT`,
  `ALTER TABLE participants ADD COLUMN discount_amount INTEGER NOT NULL DEFAULT 0`,
  `ALTER TABLE participants ADD COLUMN form_answers    TEXT`,
  `ALTER TABLE trips ADD COLUMN form_json TEXT`,
  // Flights: a request Karije's team prices with a ticketing partner.
  `CREATE TABLE IF NOT EXISTS flight_requests (
    id          TEXT PRIMARY KEY,
    user_id     TEXT NOT NULL,
    origin      TEXT NOT NULL,
    destination TEXT NOT NULL,
    depart_on   TEXT NOT NULL,
    return_on   TEXT,
    adults      INTEGER NOT NULL DEFAULT 1,
    cabin       TEXT NOT NULL DEFAULT 'economy',
    pay_plan    TEXT NOT NULL DEFAULT 'full',
    months      INTEGER,
    trip_id     TEXT,
    status      TEXT NOT NULL DEFAULT 'requested',
    quote       INTEGER,
    quote_note  TEXT,
    created_at  INTEGER NOT NULL DEFAULT (unixepoch())
  )`,
  // Organiser public profiles: a public slug, a short bio, an Instagram
  // handle, and a gallery of photos from trips they've run.
  `ALTER TABLE agents ADD COLUMN handle    TEXT`,
  `ALTER TABLE agents ADD COLUMN bio       TEXT`,
  `ALTER TABLE agents ADD COLUMN instagram TEXT`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_agents_handle ON agents(handle)`,
  `CREATE TABLE IF NOT EXISTS agent_gallery (
    id         TEXT PRIMARY KEY,
    agent_id   TEXT NOT NULL,
    image_id   TEXT NOT NULL,
    caption    TEXT,
    trip_id    TEXT,
    taken_on   TEXT,
    position   INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL DEFAULT (unixepoch())
  )`,
  `CREATE INDEX IF NOT EXISTS idx_agent_gallery_agent ON agent_gallery(agent_id, position)`,
];

const ready = (async () => {
  for (const sql of SCHEMA) await client.execute(sql);
  for (const sql of MIGRATIONS) {
    try { await client.execute(sql); } catch (_) { /* column already exists — safe to ignore */ }
  }
  // Backfill participant_payments for anyone who paid before this table
  // existed — ledger.js's `collected` now reads from here exclusively, so
  // without this, every already-paid trip would suddenly show ₦0 collected.
  // Synthetic, deterministic reference per participant, so this is safe to
  // run on every boot — INSERT OR IGNORE just no-ops once backfilled.
  {
    const unbacked = await client.execute(
      `SELECT id, trip_id, amount, paid_at, created_at FROM participants
        WHERE paid = 1 AND amount IS NOT NULL AND amount > 0
          AND id NOT IN (SELECT DISTINCT participant_id FROM participant_payments)`
    );
    for (const p of unbacked.rows) {
      await client.execute({
        sql: `INSERT OR IGNORE INTO participant_payments (id, participant_id, trip_id, amount, reference, created_at)
              VALUES (?, ?, ?, ?, ?, ?)`,
        args: [
          randomUUID(), p.id, p.trip_id, p.amount, `BACKFILL-${p.id}`,
          p.paid_at || p.created_at || Math.floor(Date.now() / 1000),
        ],
      });
    }
    if (unbacked.rows.length) {
      console.log(`[db] Backfilled ${unbacked.rows.length} participant_payments row(s) from already-paid participants`);
    }
  }
  // Seed attractions once — INSERT OR IGNORE is idempotent
  const existing = await client.execute('SELECT COUNT(*) as n FROM attractions');
  if ((existing.rows[0]?.n ?? 0) === 0) {
    console.log('[db] Seeding attractions table…');
    for (const [state, name, fee_min, fee_max, fee_note] of SEED_DATA) {
      await client.execute({
        sql: 'INSERT OR IGNORE INTO attractions (state, name, fee_min, fee_max, fee_note) VALUES (?, ?, ?, ?, ?)',
        args: [state, name, fee_min, fee_max, fee_note],
      });
    }
    console.log(`[db] Seeded ${SEED_DATA.length} attractions`);
  }
  // Seed curated trips (stored in the `experiences` table). No COUNT guard —
  // INSERT OR IGNORE is idempotent and never overwrites an admin edit, so any
  // entry missing from an existing DB gets backfilled on the next boot. That
  // is how the six former curated_trips rows arrive.
  {
    const seed = [...LAGOS_EXPERIENCES_SEED, ...IMPORTED_TRIP_EXPERIENCES];
    for (const exp of seed) {
      await client.execute({
        sql: `INSERT OR IGNORE INTO experiences
              (id, name, tagline, description, price_per_person_per_day, max_days, category,
               location, image_id, color_fallback, included, schedule, schedule_overrides,
               highlights, group_min, group_max, notes, state, sort_order)
              VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        args: [
          exp.id, exp.name, exp.tagline, exp.description,
          exp.pricePerPersonPerDay, exp.maxDays, exp.category, exp.location,
          exp.imageId, exp.colorFallback,
          JSON.stringify(exp.included  || []),
          JSON.stringify(exp.schedule  || []),
          JSON.stringify(exp.scheduleOverrides || {}),
          JSON.stringify(exp.highlights || []),
          exp.groupMin, exp.groupMax, exp.notes || null,
          exp.state || 'Lagos', exp.sortOrder || 0,
        ],
      });
    }
    console.log(`[db] Curated trips seed applied (${seed.length} entries)`);
  }
  // Demo content for the Nightlife and Events tabs. Same INSERT OR IGNORE
  // idempotency as the curated trips above — an admin edit or delete is
  // never overwritten by this running again.
  {
    for (const v of NIGHTLIFE_SEED) {
      await client.execute({
        sql: `INSERT OR IGNORE INTO nightlife_venues
              (id, name, tagline, vibe, location, image_id, color_fallback,
               fee_min, fee_max, fee_note, weekly_program, state, sort_order)
              VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        args: [
          v.id, v.name, v.tagline || '', v.vibe || 'Bar', v.location || '',
          v.imageId || '', v.colorFallback || '#1A1A1A',
          v.feeMin || 0, v.feeMax || 0, v.feeNote || null,
          JSON.stringify(v.weeklyProgram || []),
          v.state || 'Lagos', v.sortOrder || 0,
        ],
      });
    }
    for (const e of EVENTS_SEED) {
      await client.execute({
        sql: `INSERT OR IGNORE INTO events
              (id, name, tagline, description, category, location, event_date,
               image_id, color_fallback, price_min, price_max, price_note, ticket_url,
               state, sort_order)
              VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        args: [
          e.id, e.name, e.tagline || '', e.description || '', e.category || 'other',
          e.location || '', e.eventDate || null,
          e.imageId || '', e.colorFallback || '#2F4A33',
          e.priceMin || 0, e.priceMax || 0, e.priceNote || null, e.ticketUrl || null,
          e.state || 'Lagos', e.sortOrder || 0,
        ],
      });
    }
    // Backfill photos onto rows seeded before imageId was added to this file.
    // INSERT OR IGNORE above only fires for a row that doesn't exist yet, so
    // an install that already had these demo rows never picked up the photos
    // added later. Scoped to "still has no photo" so an admin's own edit —
    // including deliberately clearing a photo — is never overwritten.
    for (const v of NIGHTLIFE_SEED) {
      if (!v.imageId) continue;
      await client.execute({
        sql: `UPDATE nightlife_venues SET image_id = ? WHERE id = ? AND (image_id IS NULL OR image_id = '')`,
        args: [v.imageId, v.id],
      });
    }
    for (const e of EVENTS_SEED) {
      if (!e.imageId) continue;
      await client.execute({
        sql: `UPDATE events SET image_id = ? WHERE id = ? AND (image_id IS NULL OR image_id = '')`,
        args: [e.imageId, e.id],
      });
    }
    // Replace the known-wrong photos on the six home-page trips. Before the
    // honest, credited photos in public/images/trips existed, these rows were
    // given stock Unsplash photos through the admin panel that showed other
    // places (beach huts abroad, a dirt road, a truck with Ugandan plates, a
    // hillside town for Lekki Conservation Centre...), and the seed's old
    // '/__l5e/...' paths never loaded anywhere. Each UPDATE only fires while
    // the row still holds that exact known-wrong Unsplash id (as a full URL or
    // a bare id), an old '/__l5e/' path, or nothing — so any other photo an
    // admin chose is left alone, and once replaced this no-ops on every boot.
    // The ids are kept without the "photo-" prefix because a bare id is stored
    // that way (src/lib/tripImage.ts adds the prefix); a full URL contains it.
    const WRONG_TRIP_PHOTOS = {
      'beach-camp':         '1773146916270-e811bff4e923',
      'water-park':         '1560118386-f35cf6a0791d',
      'upside-down':        '1761986758241-77549539536a',
      'sneaker-art':        '1509099896299-af46ad97ff57',
      'lekki-conservation': '1577900190299-7316c32fe85f',
      'island-food':        '1761986756798-a13b39989361',
    };
    for (const exp of LAGOS_EXPERIENCES_SEED) {
      const wrongId = WRONG_TRIP_PHOTOS[exp.id];
      if (!wrongId || !exp.imageId) continue;
      await client.execute({
        sql: `UPDATE experiences SET image_id = ? WHERE id = ?
                AND (image_id IS NULL OR image_id = '' OR image_id LIKE ? OR image_id LIKE '/__l5e/%')`,
        args: [exp.imageId, exp.id, `%${wrongId}%`],
      });
    }
    console.log(`[db] Nightlife/events demo seed applied (${NIGHTLIFE_SEED.length} venues, ${EVENTS_SEED.length} events)`);
  }
})().catch((err) => {
  console.error('[db] schema init failed:', err.message);
  process.exit(1);
});

// ── Generic raw queries ────────────────────────────────────────────────────

/** Returns the first row, or null. */
async function raw(sql, args) {
  const res = await client.execute(args !== undefined ? { sql, args } : sql);
  return res.rows?.[0] ?? null;
}

/** Runs a write and returns how many rows it touched. */
async function exec(sql, args) {
  const res = await client.execute(args !== undefined ? { sql, args } : sql);
  return Number(res.rowsAffected || 0);
}

/** Returns all rows as an array. */
async function rawAll(sql, args) {
  const res = await client.execute(args !== undefined ? { sql, args } : sql);
  return res.rows ?? [];
}

// ── Trip helpers ───────────────────────────────────────────────────────────

async function insertTrip({ id, organiser_phone }) {
  await client.execute({
    sql: 'INSERT INTO trips (id, organiser_phone) VALUES (?, ?)',
    args: [id, organiser_phone],
  });
}

async function getTrip(id) {
  const res = await client.execute({
    sql: 'SELECT * FROM trips WHERE id = ?',
    args: [id],
  });
  return res.rows[0] ?? null;
}

async function updateTrip({
  id, origin, destination, budget, days, squad_size, accommodation,
  date_flexibility, specific_dates, dealbreakers, plan,
  selected_date, selected_hotel, group_id, status,
}) {
  await client.execute({
    sql: `UPDATE trips SET
      origin           = COALESCE(?, origin),
      destination      = COALESCE(?, destination),
      budget           = COALESCE(?, budget),
      days             = COALESCE(?, days),
      squad_size       = COALESCE(?, squad_size),
      accommodation    = COALESCE(?, accommodation),
      date_flexibility = COALESCE(?, date_flexibility),
      specific_dates   = COALESCE(?, specific_dates),
      dealbreakers     = COALESCE(?, dealbreakers),
      plan             = COALESCE(?, plan),
      selected_date    = COALESCE(?, selected_date),
      selected_hotel   = COALESCE(?, selected_hotel),
      group_id         = COALESCE(?, group_id),
      status           = COALESCE(?, status)
    WHERE id = ?`,
    args: [
      origin, destination, budget, days, squad_size, accommodation,
      date_flexibility, specific_dates, dealbreakers, plan,
      selected_date, selected_hotel, group_id, status,
      id,
    ],
  });
}

// ── Waitlist helpers ───────────────────────────────────────────────────────

async function insertWaitlist({ phone, source }) {
  await client.execute({
    sql: 'INSERT OR IGNORE INTO waitlist (phone, source) VALUES (?, ?)',
    args: [phone, source],
  });
}

/**
 * `source` is a free-text tag set by whoever calls POST /api/waitlist — the
 * event registration page passes `event:<eventId>`, so filtering by exact
 * source doubles as "who registered interest for this one event" with no
 * extra table.
 */
async function listWaitlist({ source } = {}) {
  if (source) {
    const res = await client.execute({
      sql: 'SELECT * FROM waitlist WHERE source = ? ORDER BY created_at DESC',
      args: [source],
    });
    return res.rows;
  }
  const res = await client.execute('SELECT * FROM waitlist ORDER BY created_at DESC');
  return res.rows;
}

// ── Agency leads helpers ───────────────────────────────────────────────────

async function insertAgencyLead({ name, agency_name, phone, email, source = 'web' }) {
  await client.execute({
    sql: `INSERT INTO agency_leads (name, agency_name, phone, email, source)
          VALUES (?, ?, ?, ?, ?)
          ON CONFLICT(email) DO UPDATE SET
            name        = excluded.name,
            agency_name = excluded.agency_name,
            phone       = excluded.phone,
            source      = excluded.source`,
    args: [name, agency_name || null, phone, email, source],
  });
}

async function listAgencyLeads() {
  const res = await client.execute('SELECT * FROM agency_leads ORDER BY created_at DESC');
  return res.rows;
}

// ── Attractions helpers ────────────────────────────────────────────────────

async function getAttractionsByState(state) {
  const res = await client.execute({
    sql: 'SELECT * FROM attractions WHERE state = ? ORDER BY name',
    args: [state],
  });
  return res.rows;
}

/** Row count + how many still have no price set, per state — drives the admin coverage view. */
async function getAttractionStateCounts() {
  const rows = await rawAll(
    `SELECT state,
            COUNT(*) AS total,
            SUM(CASE WHEN fee_min = 0 AND fee_max = 0 THEN 1 ELSE 0 END) AS unpriced
     FROM attractions
     GROUP BY state
     ORDER BY state`
  );
  return rows.map(r => ({
    state:    r.state,
    total:    Number(r.total),
    unpriced: Number(r.unpriced),
  }));
}

async function getAttraction(id) {
  return raw('SELECT * FROM attractions WHERE id = ?', [id]);
}

/** Insert when `id` is absent, update in place when present. */
async function upsertAttraction({
  id, state, name, fee_min, fee_max, fee_note,
  image_id, address, phone, google_maps_link, description, source_url,
}) {
  const args = [
    state, name, Number(fee_min) || 0, Number(fee_max) || 0, fee_note || null,
    image_id || null, address || null, phone || null, google_maps_link || null,
    description || null, source_url || null,
  ];
  if (id) {
    await client.execute({
      sql: `UPDATE attractions SET
              state=?, name=?, fee_min=?, fee_max=?, fee_note=?,
              image_id=?, address=?, phone=?, google_maps_link=?, description=?, source_url=?
            WHERE id=?`,
      args: [...args, id],
    });
    return getAttraction(id);
  }
  const res = await client.execute({
    sql: `INSERT INTO attractions
            (state, name, fee_min, fee_max, fee_note,
             image_id, address, phone, google_maps_link, description, source_url)
          VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
    args,
  });
  return getAttraction(Number(res.lastInsertRowid));
}

/**
 * Add the new fields (image/address/phone/etc.) onto an existing attraction
 * without touching its price — used by the bulk places import so re-running
 * it never clobbers a fee an admin already researched and set by hand.
 */
async function enrichAttraction(id, { image_id, address, phone, google_maps_link, description, source_url }) {
  await client.execute({
    sql: `UPDATE attractions SET
            image_id         = COALESCE(?, image_id),
            address          = COALESCE(?, address),
            phone            = COALESCE(?, phone),
            google_maps_link = COALESCE(?, google_maps_link),
            description      = COALESCE(?, description),
            source_url       = COALESCE(?, source_url)
          WHERE id = ?`,
    args: [image_id || null, address || null, phone || null, google_maps_link || null, description || null, source_url || null, id],
  });
  return getAttraction(id);
}

async function deleteAttraction(id) {
  await client.execute({ sql: 'DELETE FROM attractions WHERE id = ?', args: [id] });
}

// ── Agent helpers ──────────────────────────────────────────────────────────

// The old service_fee and plan_type columns stay on the table for existing
// rows but are no longer written: agencies pay one subscription, no per-head fee.
async function upsertAgent({ id, phone, agency_name, wa_number, color, tagline }) {
  await client.execute({
    sql: `INSERT INTO agents (id, phone, agency_name, wa_number, service_fee, color, tagline)
          VALUES (?, ?, ?, ?, 0, ?, ?)
          ON CONFLICT(phone) DO UPDATE SET
            agency_name = ?,
            wa_number   = ?,
            color       = ?,
            tagline     = ?`,
    args: [
      id, phone, agency_name, wa_number, color, tagline,
      agency_name, wa_number, color, tagline,
    ],
  });
}

async function getAgent(phone) {
  const res = await client.execute({
    sql: 'SELECT * FROM agents WHERE phone = ?',
    args: [phone],
  });
  return res.rows[0] ?? null;
}

/** Link an existing agent record to a JWT user (by phone as key). */
async function linkAgentToUser({ phone, user_id, email }) {
  await client.execute({
    sql: `UPDATE agents SET user_id = ?, email = ? WHERE phone = ?`,
    args: [user_id, email ? email.toLowerCase() : null, phone],
  });
}

/** Look up an agent by its own id (agent_<phone>). */
async function getAgentById(id) {
  const res = await client.execute({ sql: 'SELECT * FROM agents WHERE id = ?', args: [id] });
  return res.rows[0] ?? null;
}

/** Every agency, newest first — the admin "Agencies" panel's list. */
async function listAgents() {
  const res = await client.execute('SELECT * FROM agents ORDER BY created_at DESC');
  return res.rows;
}

/** Sets an agency's verification outcome and the documents it was checked
 *  against. Called from the admin panel only — see adminRoutes.js. */
async function updateAgentVerification({ id, status, nin, idDocumentImageId, businessDocImageId, socialLinks }) {
  await client.execute({
    sql: `UPDATE agents SET
            verification_status   = ?,
            nin                   = COALESCE(?, nin),
            id_document_image_id  = COALESCE(?, id_document_image_id),
            business_doc_image_id = COALESCE(?, business_doc_image_id),
            social_links          = COALESCE(?, social_links),
            verified_at           = CASE WHEN ? = 'verified' THEN unixepoch() ELSE verified_at END
          WHERE id = ?`,
    args: [status, nin ?? null, idDocumentImageId ?? null, businessDocImageId ?? null, socialLinks ?? null, status, id],
  });
}

/** An agency submitting or updating its own KYC info — NIN, social links,
 *  and (separately, per document) the uploaded images. Deliberately never
 *  touches verification_status except the one case where a rejected agency
 *  re-submits a document, which reopens it to 'pending' — an agency can
 *  never set itself to 'verified'; only the admin route does that. */
async function updateAgentSelfVerification({ id, nin, idDocumentImageId, businessDocImageId, socialLinks, resetIfRejected }) {
  await client.execute({
    sql: `UPDATE agents SET
            nin                   = COALESCE(?, nin),
            id_document_image_id  = COALESCE(?, id_document_image_id),
            business_doc_image_id = COALESCE(?, business_doc_image_id),
            social_links          = COALESCE(?, social_links),
            verification_status   = CASE WHEN ? = 1 AND verification_status = 'rejected' THEN 'pending' ELSE verification_status END
          WHERE id = ?`,
    args: [nin ?? null, idDocumentImageId ?? null, businessDocImageId ?? null, socialLinks ?? null, resetIfRejected ? 1 : 0, id],
  });
}

/** An agency's own saved payout account — the default copied onto each new
 *  trip at creation time (see routes/api.js createAgencyTrip). */
async function updateAgentPayout({ id, bankCode, bankName, accountNo, accountName }) {
  await client.execute({
    sql: `UPDATE agents SET payout_bank_code = ?, payout_bank_name = ?, payout_account_no = ?, payout_account_name = ? WHERE id = ?`,
    args: [bankCode || null, bankName || null, accountNo || null, accountName || null, id],
  });
}

// ── Subscription billing ───────────────────────────────────────────────────

const SUBSCRIPTION_INTERVAL_SECONDS = 30 * 24 * 60 * 60;

/** Called once a card-capture charge succeeds — the agency's first ever
 *  subscription payment. Starts the monthly clock from here. */
async function activateAgentSubscription({ id, authorizationCode }) {
  await client.execute({
    sql: `UPDATE agents SET
            subscription_status              = 'active',
            subscription_authorization_code  = ?,
            subscription_next_charge_at      = unixepoch() + ${SUBSCRIPTION_INTERVAL_SECONDS},
            subscription_failed_attempts     = 0
          WHERE id = ?`,
    args: [authorizationCode, id],
  });
}

/** Records one successful charge attempt against the running billing
 *  history. Idempotent on reference, same as participant_payments — a
 *  replayed webhook event for a charge already recorded is a no-op. */
async function recordSubscriptionCharge({ agentId, amount, reference, status }) {
  const insert = await client.execute({
    sql: `INSERT OR IGNORE INTO subscription_charges (id, agent_id, amount, reference, status, created_at)
          VALUES (?, ?, ?, ?, ?, unixepoch())`,
    args: [randomUUID(), agentId, amount, reference, status],
  });
  return !!insert.rowsAffected;
}

/**
 * Credits one successful charge — the first-ever card-capture charge and
 * every later recurring one are handled identically here. Reuses
 * `activateAgentSubscription` for both: re-storing the same authorization
 * code on a recurring charge is harmless (it's always the same code being
 * charged again), and either way the effect wanted is the same — active,
 * clock advanced a month, failure streak cleared.
 *
 * A recurring charge can be confirmed from two directions — the cron's own
 * synchronous `charge_authorization` response, and Paystack's async
 * `charge.success` webhook for the same event — so this has to tolerate
 * being called twice for one real charge. The reference-keyed insert above
 * is what makes that safe: only a genuinely new reference advances the
 * clock, a replay is a no-op.
 */
async function creditSubscriptionCharge({ agentId, authorizationCode, amount, reference }) {
  const credited = await recordSubscriptionCharge({ agentId, amount, reference, status: 'success' });
  if (credited) await activateAgentSubscription({ id: agentId, authorizationCode });
  return credited;
}

/**
 * A recurring charge failed. First failure moves the agency to `past_due`
 * and schedules a retry a few days out (matching the escalating cadence
 * `reminders.js` already uses for one-time payments); the third failure
 * gives up and suspends — which is the only status that actually delists a
 * trip (see GET /api/listings, GET /api/agencies). Nothing here ever
 * touches a trip's collected money or its payout — that's a fully separate
 * system.
 */
const SUBSCRIPTION_RETRY_STEPS = [3 * 24 * 60 * 60, 7 * 24 * 60 * 60]; // +3d, +7d after the first failure
async function markSubscriptionFailed(agentId) {
  const agent = await getAgentById(agentId);
  const attempts = Number(agent?.subscription_failed_attempts || 0) + 1;
  const suspended = attempts > SUBSCRIPTION_RETRY_STEPS.length;
  // Bound parameters are literal values, not SQL — the retry offset has to
  // be resolved to an actual timestamp in JS before it goes in args.
  const nextChargeAt = suspended
    ? null
    : Math.floor(Date.now() / 1000) + SUBSCRIPTION_RETRY_STEPS[attempts - 1];

  await client.execute({
    sql: `UPDATE agents SET
            subscription_status          = ?,
            subscription_failed_attempts = ?,
            subscription_next_charge_at  = ?
          WHERE id = ?`,
    args: [suspended ? 'suspended' : 'past_due', attempts, nextChargeAt, agentId],
  });
  return { attempts, suspended };
}

/** Agencies whose next subscription charge is due right now. `exempt` and
 *  `suspended` agencies are never picked up — exempt because they're not
 *  billed at all, suspended because retries are already exhausted and the
 *  agency needs to re-run billing setup with a new card to restart. */
async function findDueSubscriptions() {
  const res = await client.execute(
    `SELECT * FROM agents
      WHERE subscription_status IN ('active', 'past_due')
        AND subscription_next_charge_at IS NOT NULL
        AND subscription_next_charge_at <= unixepoch()`
  );
  return res.rows;
}

/** One agency's billing history, most recent first. */
async function getSubscriptionCharges(agentId) {
  const res = await client.execute({
    sql: `SELECT amount, reference, status, created_at FROM subscription_charges
           WHERE agent_id = ? ORDER BY created_at DESC`,
    args: [agentId],
  });
  return res.rows;
}

/** Admin override — the grandfather-clause lever: flip a pilot agency to
 *  `active` when it's time to actually start billing them, or manually
 *  reset a suspended one back to exempt/active after they've sorted their
 *  card out some other way. Never sets a next_charge_at itself; that only
 *  ever comes from a real successful card-capture charge. */
async function setAgentSubscriptionStatus({ id, status }) {
  await client.execute({
    sql: `UPDATE agents SET subscription_status = ? WHERE id = ?`,
    args: [status, id],
  });
}

/** Look up an agent by their JWT user_id. */
async function getAgentByUser(userId) {
  const res = await client.execute({
    sql: 'SELECT * FROM agents WHERE user_id = ?',
    args: [userId],
  });
  return res.rows[0] ?? null;
}

/** Look up an agent by email (fallback when user_id not set yet). */
async function getAgentByEmail(email) {
  const res = await client.execute({
    sql: 'SELECT * FROM agents WHERE email = ?',
    args: [email.toLowerCase()],
  });
  return res.rows[0] ?? null;
}

/**
 * Dashboard trips for an authenticated Pro user.
 * Matches trips by user_id (web-created) OR organiser_phone (WhatsApp-created).
 */
/**
 * Every trip an agency can see, with its live headcount and takings.
 *
 * Aggregates `participants`, not `members`. `members` is only ever written by
 * the retired WhatsApp group bot (backend/bot/, backend/webhook.js); everyone
 * who joins through a share link lands in `participants`. Joining the wrong
 * table is why this dashboard reported zero travellers and zero collected for
 * every trip.
 *
 * Matched three ways so nothing an agency owns falls out of view: trips it
 * authored (agent_id), trips saved under its login (user_id), and older trips
 * keyed only by the organiser phone.
 */
async function getAgentDashboardByUser(userId, phone, agentId = null) {
  const res = await client.execute({
    sql: `SELECT
      t.id, t.origin, t.destination, t.days, t.squad_size, t.status, t.created_at,
      t.title, t.summary, t.listed, t.agent_id, t.selected_date,
      t.completed_at, t.view_count,
      COUNT(p.id)                                                      AS total_members,
      COALESCE(SUM(CASE WHEN p.paid = 1 THEN 1 ELSE 0 END), 0)         AS paid_count,
      COALESCE(SUM(CASE WHEN p.paid = 1 THEN p.amount ELSE 0 END), 0)  AS total_collected
    FROM trips t
    LEFT JOIN participants p ON p.trip_id = t.id
    WHERE (? IS NOT NULL AND t.agent_id = ?)
       OR t.user_id = ?
       OR (? IS NOT NULL AND t.organiser_phone = ?)
    GROUP BY t.id
    ORDER BY t.created_at DESC`,
    args: [agentId || null, agentId || null, userId, phone || null, phone || null],
  });
  return res.rows;
}


// ── User helpers ───────────────────────────────────────────────────────────

async function upsertUser({ id, email, name, photo_url }) {
  await client.execute({
    sql: `INSERT INTO users (id, email, name, photo_url)
          VALUES (?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            email     = ?,
            name      = COALESCE(?, name),
            photo_url = COALESCE(?, photo_url)`,
    args: [id, email, name ?? null, photo_url ?? null, email, name ?? null, photo_url ?? null],
  });
}

/**
 * The account id already registered to this email, if any. One person is one
 * account whichever way they sign in — users.email is unique, so a second
 * sign-in method has to reuse this id rather than mint its own.
 */
async function getUserIdByEmail(email) {
  if (!email) return null;
  const res = await client.execute({
    sql: 'SELECT id FROM users WHERE lower(email) = lower(?) LIMIT 1',
    args: [email],
  });
  return res.rows[0]?.id ?? null;
}

async function getUser(id) {
  const res = await client.execute({ sql: 'SELECT * FROM users WHERE id = ?', args: [id] });
  return res.rows[0] ?? null;
}

async function getUserPlans(userId) {
  const res = await client.execute({
    sql: `SELECT t.id, t.origin, t.destination, t.days, t.squad_size, t.status, t.plan, t.created_at, t.title, t.cover_image_id,
          t.selected_date, t.pay_by, t.managed_pay_by, t.managed_status, t.collection_tier,
          (SELECT COUNT(*)                FROM participants p WHERE p.trip_id = t.id AND p.released_at IS NULL) AS participant_count,
          (SELECT COUNT(*)                FROM participants p WHERE p.trip_id = t.id AND p.paid=1)              AS paid_count,
          (SELECT COALESCE(SUM(pp.amount),0) FROM participant_payments pp WHERE pp.trip_id = t.id)              AS total_collected
          FROM trips t WHERE t.user_id = ? AND t.deleted_at IS NULL ORDER BY t.created_at DESC`,
    args: [userId],
  });
  return res.rows;
}

/**
 * Attach trips planned before signing in. The AI planner takes an email
 * instead of an account, so those trips carry notify_email and no owner;
 * every sign-in method verifies the email, so it is safe to hand them over.
 */
async function adoptUserPlansByEmail(userId, email) {
  if (!userId || !email) return;
  await client.execute({
    sql: `UPDATE trips SET user_id = ? WHERE user_id IS NULL AND agent_id IS NULL
            AND notify_email IS NOT NULL AND lower(notify_email) = lower(?)`,
    args: [userId, email],
  });
  // Places on trips joined with this email before signing in.
  await client.execute({
    sql: `UPDATE participants SET user_id = ? WHERE user_id IS NULL
            AND email IS NOT NULL AND lower(email) = lower(?)`,
    args: [userId, email],
  });
  // And the name and phone they gave when joining, if the account has none.
  await client.execute({
    sql: `UPDATE users SET
            name  = COALESCE(NULLIF(name, ''),  (SELECT p.name      FROM participants p WHERE p.user_id = users.id AND p.name      IS NOT NULL ORDER BY p.created_at DESC LIMIT 1)),
            phone = COALESCE(NULLIF(phone, ''), (SELECT p.wa_number FROM participants p WHERE p.user_id = users.id AND p.wa_number IS NOT NULL ORDER BY p.created_at DESC LIMIT 1))
          WHERE id = ?`,
    args: [userId],
  });
}

// ── Participant helpers ────────────────────────────────────────────────────

async function insertParticipant({ id, trip_id, name, email, wa_number, wants_reminders, user_id, gender }) {
  await client.execute({
    sql: `INSERT INTO participants (id, trip_id, name, email, wa_number, wants_reminders, user_id, gender)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    args: [
      id, trip_id, name ?? null, email ?? null, wa_number ?? null,
      wants_reminders ? 1 : 0, user_id ?? null, gender ?? null,
    ],
  });
}

async function getParticipants(tripId) {
  const res = await client.execute({
    // Released reservations are left out; has_paid marks a confirmed place
    // (any payment at all — full, or a first instalment).
    sql: `SELECT p.id, p.name, p.paid, p.amount, p.created_at,
                 EXISTS (SELECT 1 FROM participant_payments pp WHERE pp.participant_id = p.id) AS has_paid
            FROM participants p
           WHERE p.trip_id = ? AND p.released_at IS NULL
           ORDER BY p.created_at ASC`,
    args: [tripId],
  });
  return res.rows;
}

/** One participant by id — the pay link resolves against this. */
async function getParticipantById(id) {
  const r = await client.execute({
    sql: 'SELECT * FROM participants WHERE id = ?',
    args: [id],
  });
  return r.rows[0] || null;
}

async function getParticipantByRef(paystackRef) {
  const res = await client.execute({
    sql: 'SELECT * FROM participants WHERE paystack_ref = ?',
    args: [paystackRef],
  });
  return res.rows[0] ?? null;
}

async function updateParticipantPayment({ id, email, amount, paystack_ref, paystack_url }) {
  await client.execute({
    sql: `UPDATE participants SET email=?, amount=?, paystack_ref=?, paystack_url=? WHERE id=?`,
    args: [email, amount, paystack_ref, paystack_url, id],
  });
}

async function markParticipantPaid({ paystack_ref }) {
  await client.execute({
    sql: `UPDATE participants SET paid=1, paid_at=unixepoch() WHERE paystack_ref=?`,
    args: [paystack_ref],
  });
}

/**
 * Mark paid by participant id rather than reference.
 *
 * Every click on a pay link raises a fresh Paystack reference, so the one that
 * comes back on a webhook is not necessarily the one stored on the row. Keying
 * on the id credits the right person whichever link they used.
 */
async function markParticipantPaidById(id) {
  await client.execute({
    sql: 'UPDATE participants SET paid=1, paid_at=unixepoch() WHERE id=?',
    args: [id],
  });
}

/** Returns { paidCount, totalCollected } for a trip's participants. */
async function getParticipantStats(tripId) {
  const res = await client.execute({
    // Collected counts every payment received, instalments included.
    sql: `SELECT
            (SELECT COUNT(*) FROM participants WHERE trip_id = ? AND paid = 1 AND released_at IS NULL) AS paid_count,
            (SELECT COUNT(*) FROM participants p WHERE p.trip_id = ? AND p.released_at IS NULL
               AND EXISTS (SELECT 1 FROM participant_payments pp WHERE pp.participant_id = p.id))   AS confirmed_count,
            (SELECT COALESCE(SUM(amount), 0) FROM participant_payments WHERE trip_id = ?)          AS total_collected`,
    args: [tripId, tripId, tripId],
  });
  const row = res.rows[0];
  return {
    paidCount:      Number(row?.paid_count ?? 0),
    confirmedCount: Number(row?.confirmed_count ?? 0),
    totalCollected: Number(row?.total_collected ?? 0),
  };
}

// ── Installment payments ───────────────────────────────────────────────────

const INSTALLMENT_INTERVAL_SECONDS = 30 * 24 * 60 * 60;

/** Puts a participant on a monthly installment plan instead of a one-shot
 *  payment. `amount` is the full target (their share, read live off the
 *  trip's plan at subscribe time); the per-month figure is computed by the
 *  caller and charged by whatever route mints the next Paystack link — it is
 *  not stored separately. First installment is due immediately. */
async function subscribeParticipantInstallment({ id, amount, months }) {
  await client.execute({
    sql: `UPDATE participants SET
            payment_plan       = 'installment',
            amount              = ?,
            installment_months  = ?,
            next_due_at         = unixepoch(),
            reminders_sent      = 0,
            last_reminded_at    = NULL
          WHERE id = ?`,
    args: [amount, months, id],
  });
}

/** Total actually received from a participant, across every charge —
 *  one lump sum, or however many installments have landed so far. */
async function getParticipantPaidTotal(id) {
  const res = await client.execute({
    sql: 'SELECT COALESCE(SUM(amount), 0) AS total FROM participant_payments WHERE participant_id = ?',
    args: [id],
  });
  return Number(res.rows[0]?.total ?? 0);
}

/** Every charge on record for a participant, most recent first — the
 *  "breakdown" a subscriber or their agency actually wants to see. */
async function getParticipantPayments(id) {
  const res = await client.execute({
    sql: 'SELECT amount, reference, created_at FROM participant_payments WHERE participant_id = ? ORDER BY created_at DESC',
    args: [id],
  });
  return res.rows;
}

/**
 * Records one successful charge — the full share in one go, or a single
 * monthly installment; the two are indistinguishable to this function. Keyed
 * unique on Paystack's reference, so a replayed webhook event is a no-op
 * (returns `credited: false`). Flips `paid=1` the moment the running total
 * reaches the participant's target, whichever plan got them there; otherwise,
 * for an installment participant, pushes their next due date forward ~30
 * days and resets the reminder-escalation counters for the new cycle.
 */
async function recordParticipantPayment({ id, tripId, amount, reference }) {
  const insert = await client.execute({
    sql: `INSERT OR IGNORE INTO participant_payments (id, participant_id, trip_id, amount, reference, created_at)
          VALUES (?, ?, ?, ?, ?, unixepoch())`,
    args: [randomUUID(), id, tripId, amount, reference],
  });
  if (!insert.rowsAffected) return { credited: false, paid: false, paidTotal: null };
  // Money that lands after a refund or a cancellation (a checkout left open)
  // doesn't bring the place back: it's queued to be refunded too.
  const late = (await client.execute({
    sql: `SELECT p.refunded_at, p.refund_requested_at, t.cancelled_at FROM participants p LEFT JOIN trips t ON t.id = p.trip_id WHERE p.id = ?`,
    args: [id],
  })).rows[0];
  if (late && (late.refunded_at || late.refund_requested_at || late.cancelled_at)) {
    await client.execute({
      sql: 'UPDATE participants SET refunded_at = NULL, refund_requested_at = COALESCE(refund_requested_at, unixepoch()) WHERE id = ?',
      args: [id],
    });
    return { credited: true, paid: false, paidTotal: await getParticipantPaidTotal(id) };
  }
  // Paying always secures the place, even if the reservation had lapsed.
  await client.execute({ sql: 'UPDATE participants SET released_at = NULL WHERE id = ? AND released_at IS NOT NULL', args: [id] });

  const participant = await getParticipantById(id);
  const paidTotal    = await getParticipantPaidTotal(id);
  const target       = Number(participant?.amount ?? 0);
  const fullyPaid     = target > 0 && paidTotal >= target;

  if (fullyPaid) {
    await client.execute({
      sql: 'UPDATE participants SET paid=1, paid_at=unixepoch() WHERE id=?',
      args: [id],
    });
  } else if (participant?.payment_plan === 'installment') {
    await client.execute({
      sql: `UPDATE participants SET
              next_due_at      = unixepoch() + ${INSTALLMENT_INTERVAL_SECONDS},
              reminders_sent   = 0,
              last_reminded_at = NULL
            WHERE id = ?`,
      args: [id],
    });
  }

  return { credited: true, paid: fullyPaid, paidTotal };
}

/** What a freshly-minted Paystack transaction should charge this participant
 *  right now — the full share for a one-shot payer, or the next installment
 *  (or whatever's left, if that's smaller) for someone on a monthly plan.
 *  Also returns the target `amount` that belongs on the participant row —
 *  for a one-shot payer that isn't known until now either, since `amount`
 *  is otherwise only ever set at payment-mint time. Shared by both places
 *  that mint a checkout link (`GET /pay/:id` and `POST .../pay`) so the two
 *  never drift apart on how a charge is sized. */
async function computeParticipantCharge(participant, fallbackFullAmount, { payInFull = false } = {}) {
  if (participant.payment_plan === 'installment') {
    const target     = Number(participant.amount) || 0;
    const months     = Number(participant.installment_months) || 1;
    const paidSoFar  = await getParticipantPaidTotal(participant.id);
    const remaining  = Math.max(0, target - paidSoFar);
    // Someone on a plan can always choose to settle the rest in one go
    // instead of waiting out the remaining months.
    if (payInFull) return { targetAmount: target, chargeAmount: remaining };
    const installment = Math.ceil(target / months);
    return { targetAmount: target, chargeAmount: Math.min(installment, remaining) };
  }
  const target = Number(fallbackFullAmount) || 0;
  return { targetAmount: target, chargeAmount: target };
}

/** Installment participants whose next payment/reminder is due — joined with
 *  enough trip info to compose the reminder copy. Mirrors the status filter
 *  reminders.js already uses for one-time payments. */
async function findDueInstallments() {
  const res = await client.execute(
    `SELECT p.*, t.title, t.destination, t.selected_date, t.agent_id, t.status AS trip_status, t.plan
       FROM participants p
       JOIN trips t ON t.id = p.trip_id
      WHERE p.payment_plan = 'installment'
        AND p.paid = 0
        AND p.next_due_at IS NOT NULL
        AND p.next_due_at <= unixepoch()
        AND t.status IN ('curated', 'custom', 'awaiting_group', 'active')`
  );
  return res.rows;
}

/** Agencies with at least one installment subscriber whose digest is due —
 *  more than ~30 days since the last one, or never sent. */
async function listAgentsDueInstallmentDigest() {
  const res = await client.execute(
    `SELECT DISTINCT a.*
       FROM agents a
       JOIN trips t ON t.agent_id = a.id
       JOIN participants p ON p.trip_id = t.id
      WHERE p.payment_plan = 'installment'
        AND (a.last_installment_digest_at IS NULL
             OR a.last_installment_digest_at <= unixepoch() - ${INSTALLMENT_INTERVAL_SECONDS})`
  );
  return res.rows;
}

/** Every installment subscriber on a given agency's trips, with trip context
 *  — what sendInstallmentDigests() groups per trip for the agency email. */
async function getAgentInstallmentSubscribers(agentId) {
  const res = await client.execute({
    sql: `SELECT p.id, p.name, p.amount, p.installment_months, p.next_due_at,
                 t.id AS trip_id, t.title, t.destination
            FROM participants p
            JOIN trips t ON t.id = p.trip_id
           WHERE t.agent_id = ? AND p.payment_plan = 'installment'
        ORDER BY t.id, p.created_at ASC`,
    args: [agentId],
  });
  return res.rows;
}

async function markInstallmentDigestSent(agentId) {
  await client.execute({
    sql: 'UPDATE agents SET last_installment_digest_at = unixepoch() WHERE id = ?',
    args: [agentId],
  });
}

// ── Experience helpers ─────────────────────────────────────────────────────

/** Parse a raw DB row into a camelCase experience object. */
function parseExpRow(row) {
  if (!row) return null;
  return {
    id:                   row.id,
    name:                 row.name,
    tagline:              row.tagline,
    description:          row.description,
    pricePerPersonPerDay: Number(row.price_per_person_per_day),
    genderPricing:        Boolean(row.gender_pricing) && Number(row.price_male) > 0 && Number(row.price_female) > 0,
    priceMale:            row.price_male != null ? Number(row.price_male) : null,
    priceFemale:          row.price_female != null ? Number(row.price_female) : null,
    kind:                 row.kind === 'event' ? 'event' : 'trip',
    monthlyOff:           Boolean(row.monthly_off),
    maxDays:              Number(row.max_days),
    category:             row.category,
    location:             row.location,
    imageId:              row.image_id,
    colorFallback:        row.color_fallback,
    included:             JSON.parse(row.included            || '[]'),
    schedule:             JSON.parse(row.schedule            || '[]'),
    scheduleOverrides:    JSON.parse(row.schedule_overrides  || '{}'),
    highlights:           JSON.parse(row.highlights          || '[]'),
    groupMin:             Number(row.group_min),
    groupMax:             Number(row.group_max),
    notes:                row.notes || null,
    state:                row.state,
    published:            Boolean(row.published),
    sortOrder:            Number(row.sort_order || 0),
    createdAt:            Number(row.created_at),
    updatedAt:            Number(row.updated_at),
  };
}

/** Save the "Different prices for men and women" fields of a row (experiences, nightlife_venues, events). */
async function saveGenderPricing(table, x) {
  const m = Number(x.priceMale) > 0 ? Math.round(Number(x.priceMale)) : null;
  const f = Number(x.priceFemale) > 0 ? Math.round(Number(x.priceFemale)) : null;
  await client.execute({
    sql: `UPDATE ${table} SET gender_pricing = ?, price_male = ?, price_female = ? WHERE id = ?`,
    args: [x.genderPricing && m && f ? 1 : 0, m, f, x.id],
  });
}

// ── Nightlife venue helpers ─────────────────────────────────────────────────

function parseNightlifeRow(row) {
  if (!row) return null;
  return {
    id:            row.id,
    name:          row.name,
    tagline:       row.tagline,
    vibe:          row.vibe,
    location:      row.location,
    imageId:       row.image_id,
    colorFallback: row.color_fallback,
    feeMin:        Number(row.fee_min),
    feeMax:        Number(row.fee_max),
    feeNote:       row.fee_note || null,
    genderPricing: Boolean(row.gender_pricing) && Number(row.price_male) > 0 && Number(row.price_female) > 0,
    priceMale:     row.price_male != null ? Number(row.price_male) : null,
    priceFemale:   row.price_female != null ? Number(row.price_female) : null,
    weeklyProgram: JSON.parse(row.weekly_program || '[]'),
    state:         row.state,
    published:     Boolean(row.published),
    sortOrder:     Number(row.sort_order || 0),
    createdAt:     Number(row.created_at),
    updatedAt:     Number(row.updated_at),
  };
}

/** List curated nightlife venues. `state: null` spans every state. */
async function getNightlifeVenues({ state = 'Lagos', all = false } = {}) {
  const where = [];
  const args  = [];
  if (state) { where.push('state = ?'); args.push(state); }
  if (!all)    where.push('published = 1');
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const rows = await rawAll(
    `SELECT * FROM nightlife_venues ${clause} ORDER BY sort_order, created_at`,
    args
  );
  return rows.map(parseNightlifeRow);
}

async function upsertNightlifeVenue(v) {
  const existing = await raw('SELECT id FROM nightlife_venues WHERE id = ?', [v.id]);
  if (existing) {
    await client.execute({
      sql: `UPDATE nightlife_venues SET
              name=?, tagline=?, vibe=?, location=?, image_id=?, color_fallback=?,
              fee_min=?, fee_max=?, fee_note=?, weekly_program=?, state=?, published=?, sort_order=?,
              updated_at=unixepoch()
            WHERE id=?`,
      args: [
        v.name, v.tagline || '', v.vibe || 'Bar', v.location || '',
        v.imageId || '', v.colorFallback || '#1A1A1A',
        v.feeMin || 0, v.feeMax || 0, v.feeNote || null,
        JSON.stringify(v.weeklyProgram || []),
        v.state || 'Lagos', v.published !== false ? 1 : 0, v.sortOrder || 0,
        v.id,
      ],
    });
  } else {
    await client.execute({
      sql: `INSERT INTO nightlife_venues
              (id, name, tagline, vibe, location, image_id, color_fallback,
               fee_min, fee_max, fee_note, weekly_program, state, published, sort_order)
            VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      args: [
        v.id, v.name, v.tagline || '', v.vibe || 'Bar', v.location || '',
        v.imageId || '', v.colorFallback || '#1A1A1A',
        v.feeMin || 0, v.feeMax || 0, v.feeNote || null,
        JSON.stringify(v.weeklyProgram || []),
        v.state || 'Lagos', v.published !== false ? 1 : 0, v.sortOrder || 0,
      ],
    });
  }
  await saveGenderPricing('nightlife_venues', v);
  return raw('SELECT * FROM nightlife_venues WHERE id = ?', [v.id]).then(parseNightlifeRow);
}

async function deleteNightlifeVenue(id) {
  await client.execute({ sql: 'DELETE FROM nightlife_venues WHERE id = ?', args: [id] });
}

// ── Event helpers ────────────────────────────────────────────────────────────

function parseEventRow(row) {
  if (!row) return null;
  return {
    id:            row.id,
    name:          row.name,
    tagline:       row.tagline,
    description:   row.description,
    category:      row.category,
    location:      row.location,
    eventDate:     row.event_date || null,
    imageId:       row.image_id,
    colorFallback: row.color_fallback,
    priceMin:      Number(row.price_min),
    priceMax:      Number(row.price_max),
    priceNote:     row.price_note || null,
    genderPricing: Boolean(row.gender_pricing) && Number(row.price_male) > 0 && Number(row.price_female) > 0,
    priceMale:     row.price_male != null ? Number(row.price_male) : null,
    priceFemale:   row.price_female != null ? Number(row.price_female) : null,
    ticketUrl:     row.ticket_url || null,
    state:         row.state,
    published:     Boolean(row.published),
    sortOrder:     Number(row.sort_order || 0),
    createdAt:     Number(row.created_at),
    updatedAt:     Number(row.updated_at),
  };
}

/** List curated events. `state: null` spans every state. */
async function getEvents({ state = 'Lagos', all = false } = {}) {
  const where = [];
  const args  = [];
  if (state) { where.push('state = ?'); args.push(state); }
  if (!all)    where.push('published = 1');
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const rows = await rawAll(
    `SELECT * FROM events ${clause} ORDER BY sort_order, created_at`,
    args
  );
  return rows.map(parseEventRow);
}

/** Single event by id, any state — the standalone event page doesn't know
 *  the state up front, only the id from the URL. */
async function getEventById(id) {
  const row = await raw('SELECT * FROM events WHERE id = ?', [id]);
  return row ? parseEventRow(row) : null;
}

async function upsertEvent(e) {
  const existing = await raw('SELECT id FROM events WHERE id = ?', [e.id]);
  if (existing) {
    await client.execute({
      sql: `UPDATE events SET
              name=?, tagline=?, description=?, category=?, location=?, event_date=?,
              image_id=?, color_fallback=?, price_min=?, price_max=?, price_note=?,
              ticket_url=?, state=?, published=?, sort_order=?, updated_at=unixepoch()
            WHERE id=?`,
      args: [
        e.name, e.tagline || '', e.description || '', e.category || 'other',
        e.location || '', e.eventDate || null,
        e.imageId || '', e.colorFallback || '#2F4A33',
        e.priceMin || 0, e.priceMax || 0, e.priceNote || null, e.ticketUrl || null,
        e.state || 'Lagos', e.published !== false ? 1 : 0, e.sortOrder || 0,
        e.id,
      ],
    });
  } else {
    await client.execute({
      sql: `INSERT INTO events
              (id, name, tagline, description, category, location, event_date,
               image_id, color_fallback, price_min, price_max, price_note, ticket_url,
               state, published, sort_order)
            VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      args: [
        e.id, e.name, e.tagline || '', e.description || '', e.category || 'other',
        e.location || '', e.eventDate || null,
        e.imageId || '', e.colorFallback || '#2F4A33',
        e.priceMin || 0, e.priceMax || 0, e.priceNote || null, e.ticketUrl || null,
        e.state || 'Lagos', e.published !== false ? 1 : 0, e.sortOrder || 0,
      ],
    });
  }
  await saveGenderPricing('events', e);
  return raw('SELECT * FROM events WHERE id = ?', [e.id]).then(parseEventRow);
}

async function deleteEvent(id) {
  await client.execute({ sql: 'DELETE FROM events WHERE id = ?', args: [id] });
}

// ── Trip photo helpers ─────────────────────────────────────────────────────

async function insertTripImage({ id, mime, bytes }) {
  await client.execute({
    sql: 'INSERT INTO trip_images (id, mime, bytes, byte_size) VALUES (?, ?, ?, ?)',
    args: [id, mime, bytes, bytes.byteLength ?? bytes.length],
  });
}

/** Returns { mime, bytes } or null. Only ever called by the image endpoint. */
async function getTripImage(id) {
  const row = await raw('SELECT mime, bytes FROM trip_images WHERE id = ?', [id]);
  return row ? { mime: row.mime, bytes: row.bytes } : null;
}

async function deleteTripImage(id) {
  await client.execute({ sql: 'DELETE FROM trip_images WHERE id = ?', args: [id] });
}

/**
 * List curated trips. `state: null` spans every state — the admin uses that to
 * see the whole catalogue; Explore always passes one state.
 */
async function getExperiences({ state = 'Lagos', all = false } = {}) {
  const where = [];
  const args  = [];
  if (state) { where.push('state = ?'); args.push(state); }
  if (!all)    where.push('published = 1');
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const rows = await rawAll(
    `SELECT * FROM experiences ${clause} ORDER BY sort_order, created_at`,
    args
  );
  return rows.map(parseExpRow);
}

async function upsertExperience(exp) {
  const existing = await raw('SELECT id FROM experiences WHERE id = ?', [exp.id]);
  if (existing) {
    await client.execute({
      sql: `UPDATE experiences SET
              name=?, tagline=?, description=?, price_per_person_per_day=?, max_days=?,
              category=?, location=?, image_id=?, color_fallback=?,
              included=?, schedule=?, schedule_overrides=?, highlights=?,
              group_min=?, group_max=?, notes=?, state=?, published=?, sort_order=?,
              updated_at=unixepoch()
            WHERE id=?`,
      args: [
        exp.name, exp.tagline || '', exp.description || '',
        exp.pricePerPersonPerDay || 0, exp.maxDays || 1,
        exp.category || 'leisure', exp.location || '', exp.imageId || '', exp.colorFallback || '#2F4A33',
        JSON.stringify(exp.included            || []),
        JSON.stringify(exp.schedule            || []),
        JSON.stringify(exp.scheduleOverrides   || {}),
        JSON.stringify(exp.highlights          || []),
        exp.groupMin || 2, exp.groupMax || 40,
        exp.notes || null, exp.state || 'Lagos',
        exp.published !== false ? 1 : 0, exp.sortOrder || 0,
        exp.id,
      ],
    });
  } else {
    await client.execute({
      sql: `INSERT INTO experiences
              (id, name, tagline, description, price_per_person_per_day, max_days, category,
               location, image_id, color_fallback, included, schedule, schedule_overrides,
               highlights, group_min, group_max, notes, state, published, sort_order)
            VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      args: [
        exp.id, exp.name, exp.tagline || '', exp.description || '',
        exp.pricePerPersonPerDay || 0, exp.maxDays || 1,
        exp.category || 'leisure', exp.location || '', exp.imageId || '', exp.colorFallback || '#2F4A33',
        JSON.stringify(exp.included            || []),
        JSON.stringify(exp.schedule            || []),
        JSON.stringify(exp.scheduleOverrides   || {}),
        JSON.stringify(exp.highlights          || []),
        exp.groupMin || 2, exp.groupMax || 40,
        exp.notes || null, exp.state || 'Lagos',
        exp.published !== false ? 1 : 0, exp.sortOrder || 0,
      ],
    });
  }
  await client.execute({ sql: 'UPDATE experiences SET kind = ?, monthly_off = ? WHERE id = ?', args: [exp.kind === 'event' ? 'event' : 'trip', exp.monthlyOff ? 1 : 0, exp.id] });
  const gp = !!exp.genderPricing && Number(exp.priceMale) > 0 && Number(exp.priceFemale) > 0;
  await client.execute({
    sql: 'UPDATE experiences SET gender_pricing = ?, price_male = ?, price_female = ? WHERE id = ?',
    args: [gp ? 1 : 0, Number(exp.priceMale) > 0 ? Math.round(Number(exp.priceMale)) : null, Number(exp.priceFemale) > 0 ? Math.round(Number(exp.priceFemale)) : null, exp.id],
  });
  return raw('SELECT * FROM experiences WHERE id = ?', [exp.id]).then(parseExpRow);
}

// ── AI plan credits ──────────────────────────────────────────────────────────

/** Credits bought minus credits used. */
async function getAiCreditBalance(userId) {
  if (!userId) return 0;
  const r = await client.execute({
    sql: `SELECT
            (SELECT COALESCE(SUM(credits), 0) FROM ai_credit_purchases WHERE user_id = ?) -
            (SELECT COUNT(*) FROM ai_plan_usage WHERE user_id = ? AND kind = 'credit') AS n`,
    args: [userId, userId],
  });
  return Math.max(0, Number(r.rows[0]?.n ?? 0));
}

/** True once this person (by email, or by account) has had their free plan. */
async function hasUsedFreeAiPlan({ userId, email }) {
  const r = await client.execute({
    sql: `SELECT 1 FROM ai_plan_usage
           WHERE kind = 'free' AND ((? IS NOT NULL AND email = ?) OR (? IS NOT NULL AND user_id = ?))
           LIMIT 1`,
    args: [email || null, email || null, userId || null, userId || null],
  });
  return r.rows.length > 0;
}

/** Reserves a plan generation. Returns false if the insert was refused —
 *  i.e. a free plan this email already used. */
async function recordAiPlanUsage({ tripId, userId, email, kind }) {
  try {
    const r = await client.execute({
      sql: `INSERT INTO ai_plan_usage (trip_id, user_id, email, kind, created_at)
            VALUES (?, ?, ?, ?, unixepoch())`,
      args: [tripId, userId || null, email || null, kind],
    });
    return !!r.rowsAffected;
  } catch (err) {
    if (/UNIQUE/i.test(err.message)) return false;
    throw err;
  }
}

/** A generation failed — give back whatever it used. */
async function releaseAiPlanUsage(tripId) {
  await client.execute({ sql: `DELETE FROM ai_plan_usage WHERE trip_id = ?`, args: [tripId] });
}

/** Records a paid pack. Idempotent on reference — webhook and browser
 *  return can both confirm the same payment. */
async function recordAiCreditPurchase({ userId, email, amount, credits, reference }) {
  const r = await client.execute({
    sql: `INSERT OR IGNORE INTO ai_credit_purchases (id, user_id, email, amount, credits, reference, created_at)
          VALUES (?, ?, ?, ?, ?, ?, unixepoch())`,
    args: [randomUUID(), userId, email || null, amount, credits, reference],
  });
  return !!r.rowsAffected;
}

module.exports = {
  ready,
  raw,
  exec,
  rawAll,
  parseExpRow,
  trips:       { insert: insertTrip, get: getTrip, update: updateTrip },
  waitlist:    { insert: insertWaitlist, list: listWaitlist },
  agencyLeads: { insert: insertAgencyLead, list: listAgencyLeads },
  agents:      {
    upsert:        upsertAgent,
    get:           getAgent,
    getById:       getAgentById,
    list:          listAgents,
    linkToUser:    linkAgentToUser,
    getByUser:     getAgentByUser,
    getByEmail:    getAgentByEmail,
    dashboardByUser: getAgentDashboardByUser,
    updateVerification: updateAgentVerification,
    updateSelfVerification: updateAgentSelfVerification,
    updatePayout:       updateAgentPayout,
    creditSubscriptionCharge: creditSubscriptionCharge,
    markSubscriptionFailed:   markSubscriptionFailed,
    dueSubscriptions:         findDueSubscriptions,
    subscriptionCharges:      getSubscriptionCharges,
    setSubscriptionStatus:    setAgentSubscriptionStatus,
  },
  attractions:  {
    byState:     getAttractionsByState,
    stateCounts: getAttractionStateCounts,
    get:         getAttraction,
    upsert:      upsertAttraction,
    enrich:      enrichAttraction,
    remove:      deleteAttraction,
  },
  experiences:  { list: getExperiences, upsert: upsertExperience },
  nightlifeVenues: { list: getNightlifeVenues, upsert: upsertNightlifeVenue, remove: deleteNightlifeVenue },
  events:          { list: getEvents, get: getEventById, upsert: upsertEvent, remove: deleteEvent },
  tripImages:   { insert: insertTripImage, get: getTripImage, remove: deleteTripImage },
  users:        { upsert: upsertUser, get: getUser, plans: getUserPlans, idForEmail: getUserIdByEmail, adoptPlans: adoptUserPlansByEmail },
  participants: {
    insert: insertParticipant,
    get: getParticipants,
    getById: getParticipantById,
    getByRef: getParticipantByRef,
    updatePayment: updateParticipantPayment,
    markPaid: markParticipantPaid,
    markPaidById: markParticipantPaidById,
    stats: getParticipantStats,
    subscribeInstallment: subscribeParticipantInstallment,
    recordPayment: recordParticipantPayment,
    paidTotal: getParticipantPaidTotal,
    payments: getParticipantPayments,
    dueInstallments: findDueInstallments,
    computeCharge: computeParticipantCharge,
  },
  aiCredits: {
    balance:        getAiCreditBalance,
    hasUsedFree:    hasUsedFreeAiPlan,
    recordUsage:    recordAiPlanUsage,
    releaseUsage:   releaseAiPlanUsage,
    recordPurchase: recordAiCreditPurchase,
  },
  installmentDigests: {
    dueAgents:   listAgentsDueInstallmentDigest,
    subscribers: getAgentInstallmentSubscribers,
    markSent:    markInstallmentDigestSent,
  },
};
