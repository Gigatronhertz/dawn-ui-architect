/**
 * Karije's community side: open plans people can ask to join, a city feed and
 * map, a "who's free" wall, and chat (a room per plan, open area rooms, and
 * direct messages that must be accepted first).
 *
 * Safety rules, enforced here rather than trusted to the app:
 *  - Reading is open; posting, asking to join, setting a status and chatting
 *    need a signed-in account with a community profile (a handle, 18+
 *    confirmed, the community rules accepted).
 *  - Joining a plan needs the host's approval. Direct messages arrive as a
 *    request the other person accepts before any conversation can happen.
 *  - Anyone can report anything; three reports hide it until it's reviewed.
 *    Blocking hides both people from each other everywhere. Banned accounts
 *    can't post and their content disappears.
 *  - Profiles show a first name, handle and photo — never an email, phone
 *    number or a position more precise than a neighbourhood.
 *
 * Mounted at /api/community.
 */
const { Router, raw } = require('express');
const crypto = require('crypto');
const db = require('../db/client');
const { requireAuth, optionalAuth } = require('../middleware/auth');
const { limit } = require('../services/rateLimit');
const areas = require('../services/areas');
const geo = require('../services/geo');
const { isPast, todayLagos } = require('../services/dates');
const { cityToState } = require('../services/attractions');

const router = Router();
const now = () => Math.floor(Date.now() / 1000);
const HIDE_AFTER_REPORTS = 3;
const STATUS_HOURS = 24;
const ONLINE_WINDOW = 10 * 60;

const clean = (v, max) => String(v ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim().slice(0, max);
const firstName = (name) => (String(name || '').trim().split(/\s+/)[0] || '').slice(0, 30) || null;
const imgUrl = (id) => (id ? `/api/trip-image/${id}` : null);

// ── Who's asking ───────────────────────────────────────────────────────────

/** The signed-in user's row, plus presence tracking. Never rejects. */
async function me(req) {
  if (!req.user) return null;
  if (req._me !== undefined) return req._me;
  const u = await db.raw('SELECT * FROM users WHERE id = ?', [req.user.uid]);
  req._me = u || null;
  if (u) {
    const city = areas.cityOf(req.query.city);
    // Cheap: only writes when the last mark is over a minute old.
    db.raw(`UPDATE users SET last_seen_at = ?, last_city = COALESCE(?, last_city)
             WHERE id = ? AND (last_seen_at IS NULL OR last_seen_at < ? OR (? IS NOT NULL AND (last_city IS NULL OR last_city <> ?)))`,
      [now(), city, u.id, now() - 60, city, city]).catch(() => {});
  }
  return req._me;
}

/** Signed in, set up for the community, and not banned — else answer and return null. */
async function member(req, res) {
  const u = await me(req);
  if (!u) { res.status(401).json({ error: 'Sign in first.', code: 'SIGN_IN' }); return null; }
  if (u.banned_at) { res.status(403).json({ error: 'Your account can no longer post in the community.', code: 'BANNED' }); return null; }
  if (!u.public_profile || !u.handle || !u.adult_confirmed_at) {
    res.status(403).json({ error: 'Set up your community profile first.', code: 'PROFILE' });
    return null;
  }
  return u;
}

/** Everyone this user has blocked or been blocked by. */
async function blockedSet(uid) {
  if (!uid) return new Set();
  const rows = await db.rawAll('SELECT blocked_id AS id FROM blocks WHERE user_id = ? UNION SELECT user_id AS id FROM blocks WHERE blocked_id = ?', [uid, uid]);
  return new Set(rows.map(r => r.id));
}

/** Ids of agency owners and people who've paid for a Karije trip: shown with a tick. */
async function verifiedSet(ids) {
  const list = [...new Set(ids.filter(Boolean))];
  if (!list.length) return new Set();
  const q = list.map(() => '?').join(',');
  const rows = await db.rawAll(
    `SELECT user_id AS id FROM agents WHERE user_id IN (${q}) AND verification_status = 'verified'
     UNION
     SELECT DISTINCT p.user_id AS id FROM participants p JOIN participant_payments pp ON pp.participant_id = p.id WHERE p.user_id IN (${q})`,
    [...list, ...list]
  ).catch(() => []);
  return new Set(rows.map(r => r.id));
}

// A Karije person (face and outfit) is a set of small numbers; each key has a fixed number of
// choices (mirrors src/components/city/Face.tsx). Anything else is dropped,
// so a stored face can never carry markup.
const FACE_LIMITS = { skin: 8, shape: 3, hair: 10, hairColor: 7, eyes: 4, brows: 3, mouth: 4, beard: 4, glasses: 4, earrings: 2, top: 10, bg: 6,
  build: 4, outfit: 8, bottom: 4, bottomColor: 7, shoes: 4, shoeColor: 6 };
function cleanFace(f) {
  if (!f || typeof f !== 'object' || Array.isArray(f)) return null;
  const out = {};
  for (const [k, n] of Object.entries(FACE_LIMITS)) {
    const v = Number(f[k]);
    out[k] = Number.isInteger(v) && v >= 0 && v < n ? v : 0;
  }
  return out;
}
function faceOf(u) {
  if (!u?.face) return null;
  try { return cleanFace(JSON.parse(u.face)); } catch { return null; }
}

/** The public face of a user: never email, phone or exact location. */
function card(u, verified) {
  if (!u) return null;
  return {
    id: u.id,
    handle: u.handle || null,
    name: firstName(u.name) || u.handle || 'Someone',
    photo: u.photo_url || null,
    face: faceOf(u),
    verified: verified ? verified.has(u.id) : false,
  };
}

async function usersById(ids) {
  const list = [...new Set(ids.filter(Boolean))];
  if (!list.length) return new Map();
  const rows = await db.rawAll(`SELECT * FROM users WHERE id IN (${list.map(() => '?').join(',')})`, list);
  return new Map(rows.map(r => [r.id, r]));
}

async function notify(userId, { kind, title, body = null, link = null }) {
  try {
    await db.raw('INSERT INTO notifications (user_id, kind, title, body, link) VALUES (?, ?, ?, ?, ?)', [userId, kind, title, body, link]);
  } catch (err) { console.warn('[community] notify failed:', err.message); }
}

/** Hidden by reports (pending review) or removed by an admin. */
async function hiddenSet(kind) {
  const rows = await db.rawAll(
    `SELECT target_id FROM reports WHERE target_kind = ? AND (action = 'removed' OR resolved_at IS NULL)
      GROUP BY target_id HAVING SUM(action = 'removed') > 0 OR COUNT(DISTINCT reporter_id) >= ?`,
    [kind, HIDE_AFTER_REPORTS]
  );
  return new Set(rows.map(r => String(r.target_id)));
}

const cityParam = (req) => areas.cityOf(req.query.city || req.body?.city) || 'Lagos';

// ── Cities and areas ──────────────────────────────────────────────────────

router.get('/areas', (_req, res) => res.json({ cities: areas.list() }));

// ── Your community profile ─────────────────────────────────────────────────

router.get('/me', requireAuth, async (req, res) => {
  const u = await me(req);
  if (!u) return res.json({ profile: null });
  const unread = await db.raw('SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND read_at IS NULL', [u.id]);
  res.json({
    profile: {
      ...card(u, await verifiedSet([u.id])),
      bio: u.bio || '',
      public: !!u.public_profile,
      adultConfirmed: !!u.adult_confirmed_at,
      ready: !!(u.public_profile && u.handle && u.adult_confirmed_at),
      banned: !!u.banned_at,
    },
    unreadNotifications: Number(unread?.n || 0),
  });
});

/** Body: { name?, handle?, bio?, face?: {…} | null, public?, confirmAdult?, acceptRules? } */
router.patch('/me', requireAuth, limit({ name: 'community-profile', max: 30, windowMs: 15 * 60 * 1000 }), async (req, res) => {
  const u = await me(req);
  if (!u) return res.status(404).json({ error: 'Account not found.' });
  if (u.banned_at) return res.status(403).json({ error: 'Your account can no longer post in the community.' });
  const b = req.body || {};
  const sets = [], args = [];
  if (b.handle !== undefined) {
    const h = clean(b.handle, 24).replace(/^@/, '').toLowerCase();
    if (!/^[a-z0-9_.]{3,24}$/.test(h)) return res.status(400).json({ error: 'Handles are 3–24 letters, numbers, dots or underscores.' });
    const taken = await db.raw('SELECT id FROM users WHERE lower(handle) = ? AND id <> ?', [h, u.id]);
    if (taken) return res.status(409).json({ error: 'That handle is taken.' });
    sets.push('handle = ?'); args.push(h);
  }
  if (b.name !== undefined) { sets.push('name = ?'); args.push(clean(b.name, 60) || null); }
  if (b.bio !== undefined) { sets.push('bio = ?'); args.push(clean(b.bio, 160) || null); }
  if (b.face !== undefined) {
    const f = b.face === null ? null : cleanFace(b.face);
    if (b.face !== null && !f) return res.status(400).json({ error: "That face didn't save. Try again." });
    sets.push('face = ?'); args.push(f ? JSON.stringify(f) : null);
  }
  if (b.confirmAdult === true && !u.adult_confirmed_at) { sets.push('adult_confirmed_at = ?'); args.push(now()); }
  if (b.public !== undefined) {
    if (b.public === true) {
      const handle = b.handle !== undefined ? 'set' : u.handle;
      const adult = u.adult_confirmed_at || b.confirmAdult === true;
      if (!handle || !adult || b.acceptRules !== true) {
        return res.status(400).json({ error: 'Pick a handle, confirm you are 18 or over and accept the community rules.' });
      }
    }
    sets.push('public_profile = ?'); args.push(b.public ? 1 : 0);
  }
  if (sets.length) await db.raw(`UPDATE users SET ${sets.join(', ')} WHERE id = ?`, [...args, u.id]);
  req._me = undefined;
  const fresh = await me(req);
  res.json({ profile: { ...card(fresh), bio: fresh.bio || '', public: !!fresh.public_profile, adultConfirmed: !!fresh.adult_confirmed_at,
    ready: !!(fresh.public_profile && fresh.handle && fresh.adult_confirmed_at), banned: !!fresh.banned_at } });
});

// Profile photo. JPEG/PNG/WebP only (an SVG could carry script).
const PHOTO_MIME = ['image/jpeg', 'image/png', 'image/webp'];
router.post('/me/photo', requireAuth, limit({ name: 'community-photo', max: 10, windowMs: 60 * 60 * 1000 }),
  raw({ type: PHOTO_MIME, limit: 2 * 1024 * 1024 }), async (req, res) => {
    const mime = (req.headers['content-type'] || '').split(';')[0].trim();
    if (!PHOTO_MIME.includes(mime)) return res.status(415).json({ error: 'Upload a JPEG, PNG or WebP image.' });
    if (!Buffer.isBuffer(req.body) || !req.body.length) return res.status(400).json({ error: 'No image received.' });
    const id = `avatar_${crypto.randomUUID().replace(/-/g, '')}`;
    await db.tripImages.insert({ id, mime, bytes: req.body });
    await db.raw('UPDATE users SET photo_url = ? WHERE id = ?', [imgUrl(id), req.user.uid]);
    res.json({ photo: imgUrl(id) });
  });

/** A public profile, by handle. Only for people who've made theirs public. */
router.get('/people/:handle', optionalAuth, async (req, res) => {
  const u = await db.raw('SELECT * FROM users WHERE lower(handle) = lower(?) AND public_profile = 1 AND banned_at IS NULL', [req.params.handle]);
  const viewer = await me(req);
  if (!u || (viewer && (await blockedSet(viewer.id)).has(u.id))) return res.status(404).json({ error: 'No one here by that name.' });
  const hosting = (await db.rawAll(`SELECT id, title, city, area, starts_at, spots, image_id FROM posts WHERE user_id = ? AND status = 'open' AND starts_at > ? ORDER BY starts_at LIMIT 12`, [u.id, now() - 3 * 3600]))
    .map(({ image_id, ...h }) => ({ ...h, image: imgUrl(image_id) }));
  // Counts for the profile header: plans hosted and plans gone to (only ones that weren't removed).
  const hosted = await db.raw(`SELECT COUNT(*) AS n FROM posts WHERE user_id = ? AND status <> 'removed'`, [u.id]);
  const went = await db.raw(`SELECT COUNT(*) AS n FROM post_members m JOIN posts p ON p.id = m.post_id WHERE m.user_id = ? AND m.status = 'approved' AND p.status <> 'removed'`, [u.id]);
  const st = await db.raw('SELECT text, area FROM statuses WHERE user_id = ? AND expires_at > ?', [u.id, now()]);
  res.json({ person: { ...card(u, await verifiedSet([u.id])), bio: u.bio || '' }, hosting,
    stats: { hosted: Number(hosted?.n || 0), went: Number(went?.n || 0) }, status: st ? { text: st.text, area: st.area } : null });
});

// ── Open plans ─────────────────────────────────────────────────────────────

async function postView(p, viewer, { users, verified, counts }) {
  const host = users.get(p.user_id);
  const c = counts.get(p.id) || { approved: 0, pending: 0 };
  let myStatus = null;
  if (viewer) {
    if (viewer.id === p.user_id) myStatus = 'host';
    else {
      const m = await db.raw('SELECT status FROM post_members WHERE post_id = ? AND user_id = ?', [p.id, viewer.id]);
      myStatus = m?.status || null;
    }
  }
  return {
    kind: 'plan',
    id: p.id,
    title: p.title,
    body: p.body || '',
    city: p.city,
    area: p.area,
    venue: p.venue,
    startsAt: Number(p.starts_at),
    spots: Number(p.spots),
    spotsLeft: Math.max(0, Number(p.spots) - c.approved),
    going: c.approved,
    cost: Number(p.cost) || 0,
    eventId: p.event_id,
    tripId: p.trip_id,
    image: imgUrl(p.image_id),
    photos: (await db.rawAll('SELECT image_id FROM post_images WHERE post_id = ? ORDER BY position', [p.id])).map(r => imgUrl(r.image_id)),
    lat: p.lat == null ? null : Number(p.lat),
    lng: p.lng == null ? null : Number(p.lng),
    status: p.status,
    host: card(host, verified),
    createdAt: Number(p.created_at),
    myStatus,
    roomId: `plan:${p.id}`,
  };
}

async function postViews(rows, viewer) {
  const users = await usersById(rows.map(r => r.user_id));
  const verified = await verifiedSet(rows.map(r => r.user_id));
  const counts = new Map();
  if (rows.length) {
    const cr = await db.rawAll(
      `SELECT post_id, SUM(status = 'approved') AS approved, SUM(status = 'pending') AS pending
         FROM post_members WHERE post_id IN (${rows.map(() => '?').join(',')}) GROUP BY post_id`, rows.map(r => r.id));
    for (const r of cr) counts.set(r.post_id, { approved: Number(r.approved || 0), pending: Number(r.pending || 0) });
  }
  const out = [];
  for (const r of rows) out.push(await postView(r, viewer, { users, verified, counts }));
  return out;
}

/** Plans other people can see: open, not over, host not banned/blocked, not hidden by reports. */
async function visiblePosts(where, args, viewer) {
  const blocked = await blockedSet(viewer?.id);
  const hidden = await hiddenSet('post');
  const rows = await db.rawAll(
    `SELECT p.* FROM posts p JOIN users u ON u.id = p.user_id
      WHERE u.banned_at IS NULL AND p.status <> 'removed' AND ${where}`, args);
  return rows.filter(r => !blocked.has(r.user_id) && !hidden.has(r.id));
}

// ── Where a plan is, and its photos ─────────────────────────────────────────
// The composer drops a pin or types a place; these say what's there. Google
// when GOOGLE_API_KEY works, our own places otherwise (services/geo.js).
const geoLimit = limit({ name: 'community-geo', max: 240, windowMs: 60 * 60 * 1000, by: (r) => r.user?.uid });
router.get('/geo/reverse', requireAuth, geoLimit, async (req, res) => {
  const city = cityParam(req);
  const lat = Number(req.query.lat), lng = Number(req.query.lng);
  if (!geo.inCity(city, lat, lng)) return res.status(400).json({ error: `That spot isn't in ${city}.` });
  res.json({ place: await geo.reverse(lat, lng, city) });
});
router.get('/geo/search', requireAuth, geoLimit, async (req, res) => {
  const city = cityParam(req);
  res.json({ results: await geo.search(clean(req.query.q, 120), city), provider: geo.provider() });
});

const MAX_PLAN_PHOTOS = 6;
router.post(['/uploads/plan-photo', '/uploads/photo'], requireAuth, limit({ name: 'community-plan-photo', max: 40, windowMs: 60 * 60 * 1000, by: (r) => r.user?.uid }),
  raw({ type: PHOTO_MIME, limit: 4 * 1024 * 1024 }), async (req, res) => {
    const u = await member(req, res); if (!u) return;
    const mime = (req.headers['content-type'] || '').split(';')[0].trim();
    if (!PHOTO_MIME.includes(mime)) return res.status(415).json({ error: 'Upload a JPEG, PNG or WebP image.' });
    if (!Buffer.isBuffer(req.body) || !req.body.length) return res.status(400).json({ error: 'No image received.' });
    const id = `plan_${crypto.randomUUID().replace(/-/g, '')}`;
    await db.tripImages.insert({ id, mime, bytes: req.body });
    await db.raw('INSERT INTO community_uploads (id, user_id) VALUES (?, ?)', [id, u.id]);
    res.json({ id, url: imgUrl(id) });
  });

/** Body: { title, body?, city, area?, venue?, lat?, lng?, photos?: uploadIds[], startsAt (unix), spots, cost?, eventId? } */
router.post('/posts', requireAuth, limit({ name: 'community-post', max: 8, windowMs: 24 * 60 * 60 * 1000, by: (r) => r.user?.uid }), async (req, res) => {
  const u = await member(req, res); if (!u) return;
  const b = req.body || {};
  const title = clean(b.title, 90);
  if (title.length < 4) return res.status(400).json({ error: 'Say what the plan is, e.g. "Karaoke at Insomnia".' });
  const city = areas.cityOf(b.city);
  if (!city) return res.status(400).json({ error: 'Pick a city.' });
  const area = areas.areaOf(city, b.area);
  const startsAt = Math.floor(Number(b.startsAt));
  if (!Number.isFinite(startsAt) || startsAt < now() - 3600 || startsAt > now() + 180 * 86400) {
    return res.status(400).json({ error: 'Pick when it is — from now up to 6 months ahead.' });
  }
  const spots = Math.round(Number(b.spots));
  if (!(spots >= 1 && spots <= 50)) return res.status(400).json({ error: 'Spots must be between 1 and 50.' });
  const cost = Math.max(0, Math.round(Number(b.cost) || 0));
  if (cost > 5_000_000) return res.status(400).json({ error: 'That cost looks too high.' });
  let eventId = null, venue = clean(b.venue, 120) || null;
  if (b.eventId) {
    const ev = await db.events.get(String(b.eventId));
    if (!ev || !ev.published) return res.status(400).json({ error: 'That event is not on Karije.' });
    eventId = ev.id;
    venue = venue || ev.location || null;
  }
  // A spot picked on the map wins over a guess from the venue text.
  const lat = Number(b.lat), lng = Number(b.lng);
  const picked = b.lat != null && b.lng != null;
  if (picked && !geo.inCity(city, lat, lng)) return res.status(400).json({ error: `That spot isn't in ${city}. Move the pin into the city.` });
  const pos = picked ? { lat, lng } : await geo.place(venue || area || '', city);
  const finalArea = area || (picked ? geo.nearestArea(city, lat, lng) : null);
  // Photos: ids this person uploaded and hasn't used on another plan.
  const photoIds = Array.isArray(b.photos) ? [...new Set(b.photos.map(String))].slice(0, MAX_PLAN_PHOTOS) : [];
  if (photoIds.length) {
    const mine = await db.rawAll(
      `SELECT id FROM community_uploads WHERE user_id = ? AND post_id IS NULL AND id IN (${photoIds.map(() => '?').join(',')})`, [u.id, ...photoIds]);
    if (mine.length !== photoIds.length) return res.status(400).json({ error: 'One of those photos is missing. Upload it again.' });
  }
  const id = crypto.randomUUID();
  await db.raw(
    `INSERT INTO posts (id, user_id, city, area, title, body, venue, lat, lng, starts_at, spots, cost, event_id, image_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [id, u.id, city, finalArea, title, clean(b.body, 600) || null, venue, pos.lat, pos.lng, startsAt, spots, cost, eventId, photoIds[0] || null]
  );
  for (const [i, pid] of photoIds.entries()) {
    await db.raw('INSERT OR IGNORE INTO post_images (post_id, image_id, position) VALUES (?, ?, ?)', [id, pid, i]);
    await db.raw('UPDATE community_uploads SET post_id = ? WHERE id = ?', [id, pid]);
  }
  // The plan's own chat, host first.
  await db.raw(`INSERT OR IGNORE INTO rooms (id, kind, post_id, city, area, name) VALUES (?, 'plan', ?, ?, ?, ?)`, [`plan:${id}`, id, city, finalArea, title]);
  await db.raw('INSERT OR IGNORE INTO room_members (room_id, user_id) VALUES (?, ?)', [`plan:${id}`, u.id]);
  const [view] = await postViews([await db.raw('SELECT * FROM posts WHERE id = ?', [id])], u);
  res.json({ post: view });
});

router.get('/posts/:id', optionalAuth, async (req, res) => {
  const viewer = await me(req);
  const [p] = await visiblePosts('p.id = ?', [req.params.id], viewer);
  if (!p) return res.status(404).json({ error: 'This plan is no longer up.' });
  const [view] = await postViews([p], viewer);
  // Who's going (first names and photos); the host also sees who's asking.
  const members = await db.rawAll('SELECT * FROM post_members WHERE post_id = ? ORDER BY created_at', [p.id]);
  const users = await usersById(members.map(m => m.user_id));
  const verified = await verifiedSet(members.map(m => m.user_id));
  const isHost = viewer?.id === p.user_id;
  view.goingPeople = members.filter(m => m.status === 'approved').map(m => card(users.get(m.user_id), verified)).filter(Boolean);
  if (isHost) {
    view.requests = members.filter(m => m.status === 'pending')
      .map(m => ({ person: card(users.get(m.user_id), verified), message: m.message || '', at: Number(m.created_at) }))
      .filter(r => r.person);
  }
  if (p.event_id) {
    const ev = await db.events.get(p.event_id);
    view.event = ev ? { id: ev.id, name: ev.name, date: ev.eventDate, location: ev.location, ticketUrl: ev.ticketUrl, image: ev.imageId || null } : null;
  }
  res.json({ post: view });
});

/** Host edits or closes their plan. Body: { title?, body?, spots?, status?: 'open'|'closed', venue?, lat?, lng?, photos?: ids[] } */
router.patch('/posts/:id', requireAuth, async (req, res) => {
  const u = await member(req, res); if (!u) return;
  const p = await db.raw('SELECT * FROM posts WHERE id = ?', [req.params.id]);
  if (!p || p.user_id !== u.id || p.status === 'removed') return res.status(404).json({ error: 'Plan not found.' });
  const b = req.body || {};
  const sets = [], args = [];
  if (b.title !== undefined) { const t = clean(b.title, 90); if (t.length < 4) return res.status(400).json({ error: 'Title too short.' }); sets.push('title = ?'); args.push(t); }
  if (b.body !== undefined) { sets.push('body = ?'); args.push(clean(b.body, 600) || null); }
  if (b.spots !== undefined) { const s = Math.round(Number(b.spots)); if (!(s >= 1 && s <= 50)) return res.status(400).json({ error: 'Spots must be 1–50.' }); sets.push('spots = ?'); args.push(s); }
  if (b.status === 'open' || b.status === 'closed') { sets.push('status = ?'); args.push(b.status); }
  // Where it is. A new pin must be in the plan's city; its area follows the pin.
  let moved = false;
  if (b.venue !== undefined) {
    const v = clean(b.venue, 120) || null;
    if (v !== p.venue) { sets.push('venue = ?'); args.push(v); moved = true; }
  }
  if (b.lat !== undefined || b.lng !== undefined) {
    const lat = Number(b.lat), lng = Number(b.lng);
    if (!geo.inCity(p.city, lat, lng)) return res.status(400).json({ error: `That spot isn't in ${p.city}. Move the pin into the city.` });
    if (lat !== Number(p.lat) || lng !== Number(p.lng)) {
      sets.push('lat = ?', 'lng = ?', 'area = ?'); args.push(lat, lng, geo.nearestArea(p.city, lat, lng)); moved = true;
    }
  }
  // Photos: the full new list, in order. Each is one already on this plan or
  // a fresh upload of the host's own; anything left out comes off the plan.
  let photoIds = null;
  if (b.photos !== undefined) {
    if (!Array.isArray(b.photos)) return res.status(400).json({ error: 'Photos must be a list.' });
    photoIds = [...new Set(b.photos.map(String))];
    if (photoIds.length > MAX_PLAN_PHOTOS) return res.status(400).json({ error: `Up to ${MAX_PLAN_PHOTOS} photos.` });
    if (photoIds.length) {
      const okRows = await db.rawAll(
        `SELECT id FROM community_uploads WHERE user_id = ? AND (post_id IS NULL OR post_id = ?) AND id IN (${photoIds.map(() => '?').join(',')})`,
        [u.id, p.id, ...photoIds]);
      if (okRows.length !== photoIds.length) return res.status(400).json({ error: 'One of those photos is missing. Upload it again.' });
    }
    sets.push('image_id = ?'); args.push(photoIds[0] || null);
  }
  if (sets.length) await db.raw(`UPDATE posts SET ${sets.join(', ')} WHERE id = ?`, [...args, p.id]);
  if (photoIds) {
    await db.raw('DELETE FROM post_images WHERE post_id = ?', [p.id]);
    // Photos taken off go back to the host's uploads, free to use again.
    await db.raw(`UPDATE community_uploads SET post_id = NULL WHERE post_id = ?`, [p.id]);
    for (const [i, pid] of photoIds.entries()) {
      await db.raw('INSERT INTO post_images (post_id, image_id, position) VALUES (?, ?, ?)', [p.id, pid, i]);
      await db.raw('UPDATE community_uploads SET post_id = ? WHERE id = ?', [p.id, pid]);
    }
  }
  // Tell everyone who's going or asked when the place changes.
  if (moved) {
    const fresh = await db.raw('SELECT venue, area FROM posts WHERE id = ?', [p.id]);
    const where = (fresh.venue && fresh.area && fresh.venue.toLowerCase().includes(fresh.area.toLowerCase()) ? fresh.venue : [fresh.venue, fresh.area].filter(Boolean).join(', ')) || p.city;
    const people = await db.rawAll(`SELECT user_id FROM post_members WHERE post_id = ? AND status IN ('approved', 'pending')`, [p.id]);
    for (const m of people) await notify(m.user_id, { kind: 'plan_moved', title: `"${p.title}" has moved`, body: `Now at ${where}.`, link: `/city/plans/${p.id}` });
  }
  const [view] = await postViews([await db.raw('SELECT * FROM posts WHERE id = ?', [p.id])], u);
  res.json({ post: view });
});

/** Body: { message? } — ask the host to let you in. */
router.post('/posts/:id/ask', requireAuth, limit({ name: 'community-ask', max: 30, windowMs: 60 * 60 * 1000, by: (r) => r.user?.uid }), async (req, res) => {
  const u = await member(req, res); if (!u) return;
  const [p] = await visiblePosts('p.id = ?', [req.params.id], u);
  if (!p) return res.status(404).json({ error: 'This plan is no longer up.' });
  if (p.user_id === u.id) return res.status(400).json({ error: "It's your plan." });
  if (p.status !== 'open' || Number(p.starts_at) < now() - 3600) return res.status(409).json({ error: 'This plan is closed.' });
  const existing = await db.raw('SELECT status FROM post_members WHERE post_id = ? AND user_id = ?', [p.id, u.id]);
  if (existing && existing.status !== 'left') return res.json({ status: existing.status });
  const going = await db.raw(`SELECT COUNT(*) AS n FROM post_members WHERE post_id = ? AND status = 'approved'`, [p.id]);
  if (Number(going?.n || 0) >= Number(p.spots)) return res.status(409).json({ error: 'No spots left.' });
  await db.raw(`INSERT OR REPLACE INTO post_members (post_id, user_id, status, message, created_at) VALUES (?, ?, 'pending', ?, ?)`,
    [p.id, u.id, clean(req.body?.message, 280) || null, now()]);
  await notify(p.user_id, { kind: 'ask', title: `${firstName(u.name) || u.handle} wants to join "${p.title}"`, body: clean(req.body?.message, 140) || null, link: `/city/plans/${p.id}` });
  res.json({ status: 'pending' });
});

/** Host answers. Body: { userId, approve: boolean } */
router.post('/posts/:id/answer', requireAuth, async (req, res) => {
  const u = await member(req, res); if (!u) return;
  const p = await db.raw('SELECT * FROM posts WHERE id = ?', [req.params.id]);
  if (!p || p.user_id !== u.id) return res.status(404).json({ error: 'Plan not found.' });
  const userId = String(req.body?.userId || '');
  const m = await db.raw('SELECT * FROM post_members WHERE post_id = ? AND user_id = ?', [p.id, userId]);
  if (!m || m.status !== 'pending') return res.status(404).json({ error: 'No request from them.' });
  if (req.body?.approve === true) {
    const going = await db.raw(`SELECT COUNT(*) AS n FROM post_members WHERE post_id = ? AND status = 'approved'`, [p.id]);
    if (Number(going?.n || 0) >= Number(p.spots)) return res.status(409).json({ error: 'The plan is full. Add a spot first.' });
    await db.raw(`UPDATE post_members SET status = 'approved', decided_at = ? WHERE post_id = ? AND user_id = ?`, [now(), p.id, userId]);
    await db.raw('INSERT OR IGNORE INTO room_members (room_id, user_id) VALUES (?, ?)', [`plan:${p.id}`, userId]);
    await notify(userId, { kind: 'approved', title: `You're in: "${p.title}"`, body: 'Say hi in the plan chat.', link: `/city/rooms/${encodeURIComponent(`plan:${p.id}`)}` });
  } else {
    await db.raw(`UPDATE post_members SET status = 'declined', decided_at = ? WHERE post_id = ? AND user_id = ?`, [now(), p.id, userId]);
    await notify(userId, { kind: 'declined', title: `"${p.title}" is full or not a fit this time`, link: '/city' });
  }
  res.json({ ok: true });
});

router.post('/posts/:id/leave', requireAuth, async (req, res) => {
  const u = await me(req); if (!u) return res.status(401).json({ error: 'Sign in first.' });
  await db.raw(`UPDATE post_members SET status = 'left', decided_at = ? WHERE post_id = ? AND user_id = ?`, [now(), req.params.id, u.id]);
  await db.raw('DELETE FROM room_members WHERE room_id = ? AND user_id = ?', [`plan:${req.params.id}`, u.id]);
  res.json({ ok: true });
});

/** Plans you're hosting, going to or have asked to join, soonest first. */
router.get('/me/plans', requireAuth, async (req, res) => {
  const u = await me(req);
  if (!u) return res.json({ plans: [] });
  const rows = await db.rawAll(
    `SELECT DISTINCT p.* FROM posts p LEFT JOIN post_members m ON m.post_id = p.id AND m.user_id = ?
      WHERE p.status <> 'removed' AND p.starts_at > ? AND (p.user_id = ? OR m.status IN ('approved', 'pending'))
      ORDER BY p.starts_at`, [u.id, now() - 3 * 3600, u.id]);
  res.json({ plans: await postViews(rows, u) });
});

// ── Feed ───────────────────────────────────────────────────────────────────

/** Upcoming events, open plans and agency trips in a city, soonest first. */
router.get('/feed', optionalAuth, async (req, res) => {
  try {
    const viewer = await me(req);
    const city = cityParam(req);
    const area = areas.areaOf(city, req.query.area);
    const plans = await visiblePosts(`p.city = ? AND p.status = 'open' AND p.starts_at > ? ${area ? 'AND p.area = ?' : ''}`,
      area ? [city, now() - 3 * 3600, area] : [city, now() - 3 * 3600], viewer);
    const planViews = await postViews(plans, viewer);

    const state = cityToState(city) || city;
    const events = (await db.events.list({ state, all: false })).filter(e => !isPast(e.eventDate));
    const plansPerEvent = new Map();
    for (const p of planViews) if (p.eventId) plansPerEvent.set(p.eventId, (plansPerEvent.get(p.eventId) || 0) + 1);

    const trips = await db.rawAll(
      `SELECT t.id, t.title, t.summary, t.destination, t.days, t.selected_date, t.plan, t.cover_image_id, a.agency_name
         FROM trips t JOIN agents a ON a.id = t.agent_id
        WHERE t.listed = 1 AND t.status = 'custom' AND a.verification_status = 'verified'
        ORDER BY t.created_at DESC LIMIT 30`);

    let saved = new Set();
    if (viewer) saved = new Set((await db.rawAll("SELECT kind || ':' || ref_id AS k FROM saves WHERE user_id = ?", [viewer.id])).map(r => r.k));

    const dayTs = (d) => (d && /^\d{4}-\d{2}-\d{2}/.test(d) ? Math.floor(new Date(`${d.slice(0, 10)}T12:00:00+01:00`).getTime() / 1000) : null);
    const items = [
      ...planViews.map(p => ({ ...p, at: p.startsAt, saved: saved.has(`plan:${p.id}`) })),
      ...events.map(e => ({
        kind: 'event', id: e.id, title: e.name, body: e.tagline || '', venue: e.location, date: e.eventDate,
        at: dayTs(e.eventDate), image: e.imageId || null, ticketUrl: e.ticketUrl, priceMin: e.priceMin, priceMax: e.priceMax, genderPricing: !!e.genderPricing, priceMale: e.priceMale ?? null, priceFemale: e.priceFemale ?? null,
        plans: plansPerEvent.get(e.id) || 0, saved: saved.has(`event:${e.id}`),
      })),
      ...trips.filter(t => !isPast(t.selected_date)).map(t => {
        let perPerson = 0; try { perPerson = JSON.parse(t.plan)?.cost_breakdown?.per_person || 0; } catch (_) { /* bad JSON */ }
        return {
          kind: 'trip', id: t.id, title: t.title || t.destination, body: t.summary || '', venue: t.destination, date: t.selected_date,
          at: dayTs(t.selected_date), image: imgUrl(t.cover_image_id), agency: t.agency_name, perPerson, days: Number(t.days) || 1,
          saved: saved.has(`trip:${t.id}`),
        };
      }),
    ];
    items.sort((a, b) => (a.at ?? 9e12) - (b.at ?? 9e12));
    res.json({ city, area, items, today: todayLagos() });
  } catch (err) {
    console.error('[community/feed]', err.message);
    res.status(500).json({ error: 'Could not load the feed.' });
  }
});

// ── Map ────────────────────────────────────────────────────────────────────

/** Spread pins that share a rough position so they don't sit on top of each other. */
function jitter(id, lat, lng, exact) {
  if (exact) return { lat, lng };
  const h = crypto.createHash('md5').update(String(id)).digest();
  return { lat: lat + ((h[0] / 255) - 0.5) * 0.012, lng: lng + ((h[1] / 255) - 0.5) * 0.012 };
}

router.get('/map', optionalAuth, async (req, res) => {
  try {
    const viewer = await me(req);
    const city = cityParam(req);
    const pins = [];
    const planRows = await visiblePosts(`p.city = ? AND p.status = 'open' AND p.starts_at > ?`, [city, now() - 3 * 3600], viewer);
    const plans = await postViews(planRows, viewer);
    plans.forEach((p, i) => {
      const r = planRows[i];
      if (r.lat == null) return;
      // A plan's pin is its venue; plans at the same place fan out a little.
      pins.push({ kind: 'plan', id: p.id, title: p.title, sub: `${p.spotsLeft} spot${p.spotsLeft === 1 ? '' : 's'} left`, image: p.host?.photo, face: p.host?.face || null, cover: p.image, host: p.host?.name || null, going: p.going, area: p.area, ...jitter(p.id, Number(r.lat), Number(r.lng), false), at: p.startsAt });
    });
    const state = cityToState(city) || city;
    const events = (await db.events.list({ state, all: false })).filter(e => !isPast(e.eventDate));
    (await geo.placeAll(events, city, (e) => e.location)).forEach((pos, i) => {
      const e = events[i];
      pins.push({ kind: 'event', id: e.id, title: e.name, sub: e.eventDate || '', image: e.imageId || null, ...jitter(e.id, pos.lat, pos.lng, pos.exact) });
    });
    const venues = await db.nightlifeVenues.list({ state, all: false }).catch(() => []);
    (await geo.placeAll(venues, city, (v) => `${v.name}, ${v.location}`)).forEach((pos, i) => {
      const v = venues[i];
      pins.push({ kind: 'nightlife', id: v.id, title: v.name, sub: v.vibe || v.location, image: v.imageId || null, ...jitter(v.id, pos.lat, pos.lng, pos.exact) });
    });
    // Karije's own trips in this city.
    const exps = (await db.experiences.list().catch(() => [])).filter(x => x.published !== false && (x.state === state || x.state === city));
    (await geo.placeAll(exps, city, (x) => x.location)).forEach((pos, i) => {
      const x = exps[i];
      pins.push({ kind: 'trip', id: x.id, title: x.name, sub: x.pricePerPersonPerDay ? `₦${Number(x.pricePerPersonPerDay).toLocaleString('en-NG')} a day` : (x.location || ''), image: x.imageId || null, ...jitter(x.id, pos.lat, pos.lng, pos.exact) });
    });
    // Agency trips going somewhere in this city.
    const agency = (await db.rawAll(
      `SELECT t.id, t.title, t.destination, t.selected_date, t.cover_image_id, a.agency_name FROM trips t JOIN agents a ON a.id = t.agent_id
        WHERE t.listed = 1 AND t.status = 'custom' AND a.verification_status = 'verified' AND lower(t.destination) = lower(?)`, [city]))
      .filter(t => !isPast(t.selected_date));
    for (const t of agency) {
      const c0 = areas.CITIES[city].center;
      pins.push({ kind: 'agency', id: t.id, title: t.title || t.destination, sub: t.agency_name, image: imgUrl(t.cover_image_id), ...jitter(t.id, c0[0], c0[1], false) });
    }
    // The venue library, for building your own day out on the map.
    if (req.query.places === '1') {
      const rows = await db.attractions.byState(state).catch(() => []);
      (await geo.placeAll(rows, city, (a) => [a.name, a.address].filter(Boolean).join(', '))).forEach((pos, i) => {
        const a = rows[i];
        pins.push({ kind: 'place', id: `attr-${a.id}`, title: a.name, sub: a.fee_note || (a.fee_max > 0 ? `₦${a.fee_min}–₦${a.fee_max}` : 'Free'),
          image: a.image_id ? imgUrl(a.image_id) : null, ...jitter(`attr-${a.id}`, pos.lat, pos.lng, pos.exact) });
      });
    }
    // The wall, by area only: how many people are free there, never where they are.
    const blocked = await blockedSet(viewer?.id);
    const st = await db.rawAll(
      `SELECT s.user_id, s.area, u.photo_url, u.face FROM statuses s JOIN users u ON u.id = s.user_id
        WHERE s.city = ? AND s.expires_at > ? AND u.banned_at IS NULL AND u.public_profile = 1`, [city, now()]);
    const byArea = new Map();
    for (const s of st) {
      if (blocked.has(s.user_id)) continue;
      const key = s.area || '';
      const a = byArea.get(key) || { count: 0, photos: [], who: [] };
      a.count++; if (s.photo_url && a.photos.length < 3) a.photos.push(s.photo_url);
      const f = faceOf(s);
      if ((f || s.photo_url) && a.who.length < 3) a.who.push({ photo: s.photo_url || null, face: f });
      byArea.set(key, a);
    }
    const c = areas.CITIES[city];
    for (const [area, a] of byArea) {
      const pt = area && c.areas[area] ? c.areas[area] : c.center;  // no neighbourhoods: the centre
      pins.push({ kind: 'people', id: `people:${area || 'city'}`, title: `${a.count} free${area ? ` in ${area}` : ''}`, sub: 'On the wall', area: area || null, photos: a.photos, who: a.who, lat: pt[0], lng: pt[1] });
    }
    res.json({ city, center: c.center, pins });
  } catch (err) {
    console.error('[community/map]', err.message);
    res.status(500).json({ error: 'Could not load the map.' });
  }
});

/** How many people are around in a city right now. Hidden when it's too few to mean anything. */
router.get('/online', optionalAuth, async (req, res) => {
  await me(req);
  const city = cityParam(req);
  const r = await db.raw('SELECT COUNT(*) AS n FROM users WHERE last_city = ? AND last_seen_at > ? AND banned_at IS NULL', [city, now() - ONLINE_WINDOW]);
  const n = Number(r?.n || 0);
  res.json({ city, online: n >= 5 ? n : null });
});

// ── The wall ───────────────────────────────────────────────────────────────

router.get('/wall', optionalAuth, async (req, res) => {
  const viewer = await me(req);
  const city = cityParam(req);
  const area = areas.areaOf(city, req.query.area);
  const blocked = await blockedSet(viewer?.id);
  const hidden = await hiddenSet('status');
  const rows = await db.rawAll(
    `SELECT s.*, u.name, u.handle, u.photo_url, u.public_profile FROM statuses s JOIN users u ON u.id = s.user_id
      WHERE s.city = ? ${area ? 'AND s.area = ?' : ''} AND s.expires_at > ? AND u.banned_at IS NULL AND u.public_profile = 1
      ORDER BY s.created_at DESC LIMIT 200`, area ? [city, area, now()] : [city, now()]);
  const verified = await verifiedSet(rows.map(r => r.user_id));
  const visible = rows.filter(r => !blocked.has(r.user_id) && !hidden.has(r.user_id));
  const mine = viewer ? await db.raw('SELECT * FROM statuses WHERE user_id = ? AND expires_at > ?', [viewer.id, now()]) : null;
  res.json({
    city, area,
    statuses: visible.map(r => ({
      person: card({ id: r.user_id, name: r.name, handle: r.handle, photo_url: r.photo_url }, verified),
      text: r.text, area: r.area, at: Number(r.created_at), expiresAt: Number(r.expires_at), mine: viewer?.id === r.user_id,
    })),
    mine: mine ? { text: mine.text, area: mine.area, expiresAt: Number(mine.expires_at) } : null,
  });
});

/** Body: { text, city, area? } — on the wall for 24 hours. */
router.put('/status', requireAuth, limit({ name: 'community-status', max: 20, windowMs: 24 * 60 * 60 * 1000, by: (r) => r.user?.uid }), async (req, res) => {
  const u = await member(req, res); if (!u) return;
  const text = clean(req.body?.text, 80);
  if (text.length < 2) return res.status(400).json({ error: 'Write a few words, e.g. "free now" or "need a +1 for a gig".' });
  const city = areas.cityOf(req.body?.city);
  if (!city) return res.status(400).json({ error: 'Pick a city.' });
  const area = areas.areaOf(city, req.body?.area);
  await db.raw(`INSERT OR REPLACE INTO statuses (user_id, city, area, text, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)`,
    [u.id, city, area, text, now(), now() + STATUS_HOURS * 3600]);
  res.json({ ok: true, expiresAt: now() + STATUS_HOURS * 3600 });
});

router.delete('/status', requireAuth, async (req, res) => {
  await db.raw('DELETE FROM statuses WHERE user_id = ?', [req.user.uid]);
  res.json({ ok: true });
});

// ── Rooms and chat ─────────────────────────────────────────────────────────

const areaRoomId = (city, area) => `area:${city}:${area || 'all'}`;

async function ensureAreaRoom(city, area) {
  const id = areaRoomId(city, area);
  await db.raw(`INSERT OR IGNORE INTO rooms (id, kind, city, area, name) VALUES (?, 'area', ?, ?, ?)`,
    [id, city, area || null, area ? `${area}, ${city}` : `Everyone in ${city}`]);
  return id;
}

/** May this user read/post in this room? Returns the room or answers and returns null. */
// ── Trip chats ────────────────────────────────────────────────────────────
// Everyone on a trip gets its chat in Karije Connect: travellers with a
// place (not released), the organiser, and the agency running it. Nobody
// joins these by hand; membership follows the booking, and a chat closes to
// newcomers two weeks after the trip.
const TRIP_CHAT_STATUSES = ['awaiting_group', 'curated', 'custom', 'completed'];
function tripChatName(t) {
  const plan = parseJsonSafe(t.plan);
  return clean(t.title || plan?.curated?.name || (t.destination ? `Trip to ${t.destination}` : 'Your trip'), 80);
}
function parseJsonSafe(v) { try { return v ? JSON.parse(v) : null; } catch { return null; } }
async function tripsFor(userId, tripId = null) {
  return db.rawAll(
    `SELECT t.id, t.title, t.plan, t.destination FROM trips t
      WHERE t.status IN (${TRIP_CHAT_STATUSES.map(() => '?').join(',')})
        AND (t.selected_date IS NULL OR t.selected_date >= date('now', '-14 day'))
        AND (EXISTS (SELECT 1 FROM participants p WHERE p.trip_id = t.id AND p.user_id = ? AND p.released_at IS NULL)
             OR t.user_id = ?
             OR t.agent_id IN (SELECT id FROM agents WHERE user_id = ?))
        ${tripId ? 'AND t.id = ?' : ''}`,
    [...TRIP_CHAT_STATUSES, userId, userId, userId, ...(tripId ? [tripId] : [])]);
}
/** Make sure this person is in the chat of every trip they're on, and in no other trip chat. */
async function syncTripRooms(userId) {
  const trips = await tripsFor(userId);
  for (const t of trips) {
    const id = `trip:${t.id}`;
    await db.raw(`INSERT OR IGNORE INTO rooms (id, kind, name) VALUES (?, 'trip', ?)`, [id, tripChatName(t)]);
    await db.raw('INSERT OR IGNORE INTO room_members (room_id, user_id) VALUES (?, ?)', [id, userId]);
  }
  const keep = trips.map((t) => `trip:${t.id}`);
  await db.raw(`DELETE FROM room_members WHERE user_id = ? AND room_id LIKE 'trip:%'${keep.length ? ` AND room_id NOT IN (${keep.map(() => '?').join(',')})` : ''}`, [userId, ...keep]);
}

async function roomFor(req, res, u) {
  if (String(req.params.id).startsWith('trip:')) await syncTripRooms(u.id);
  const room = await db.raw('SELECT * FROM rooms WHERE id = ?', [req.params.id]);
  if (!room) { res.status(404).json({ error: 'Room not found.' }); return null; }
  if (room.kind === 'area') return room;   // open to every community member
  const m = await db.raw('SELECT 1 AS ok FROM room_members WHERE room_id = ? AND user_id = ?', [room.id, u.id]);
  if (!m) { res.status(403).json({ error: "You're not in this chat." }); return null; }
  return room;
}

router.get('/rooms', requireAuth, async (req, res) => {
  const u = await me(req);
  if (!u) return res.status(401).json({ error: 'Sign in first.' });
  await syncTripRooms(u.id);
  const city = cityParam(req);
  // Area rooms for this city always exist.
  await ensureAreaRoom(city, null);
  for (const a of Object.keys(areas.CITIES[city].areas)) await ensureAreaRoom(city, a);
  const blocked = await blockedSet(u.id);
  const mine = await db.rawAll(
    `SELECT r.*, rm.last_read_id,
            (SELECT MAX(id) FROM messages m WHERE m.room_id = r.id AND m.removed_at IS NULL) AS last_id,
            (SELECT body FROM messages m WHERE m.room_id = r.id AND m.removed_at IS NULL ORDER BY id DESC LIMIT 1) AS last_body,
            (SELECT created_at FROM messages m WHERE m.room_id = r.id AND m.removed_at IS NULL ORDER BY id DESC LIMIT 1) AS last_at
       FROM room_members rm JOIN rooms r ON r.id = rm.room_id
      WHERE rm.user_id = ? ORDER BY COALESCE(last_at, r.created_at) DESC`, [u.id]);
  // The other person in each DM.
  const dmOthers = new Map();
  for (const r of mine.filter(r => r.kind === 'dm')) {
    const o = await db.raw('SELECT user_id FROM room_members WHERE room_id = ? AND user_id <> ?', [r.id, u.id]);
    if (o) dmOthers.set(r.id, o.user_id);
  }
  const people = await usersById([...dmOthers.values()]);
  const verified = await verifiedSet([...dmOthers.values()]);
  const view = (r) => {
    const other = dmOthers.get(r.id);
    return {
      id: r.id, kind: r.kind, city: r.city, area: r.area, tripId: r.kind === 'trip' ? r.id.slice(5) : null,
      name: r.kind === 'dm' ? (card(people.get(other), verified)?.name || 'Chat') : r.name,
      with: r.kind === 'dm' ? card(people.get(other), verified) : null,
      request: r.kind === 'dm' && !r.dm_accepted ? (r.dm_from === u.id ? 'sent' : 'received') : null,
      lastMessage: r.last_body || null, lastAt: r.last_at ? Number(r.last_at) : null,
      unread: r.last_id && Number(r.last_id) > Number(r.last_read_id || 0),
    };
  };
  const areaRooms = await db.rawAll(
    `SELECT r.*, (SELECT COUNT(*) FROM messages m WHERE m.room_id = r.id AND m.created_at > ?) AS recent
       FROM rooms r WHERE r.kind = 'area' AND r.city = ? ORDER BY r.area IS NOT NULL, r.area`, [now() - 86400, city]);
  res.json({
    mine: mine.filter(r => !(r.kind === 'dm' && blocked.has(dmOthers.get(r.id)))).map(view),
    areas: areaRooms.map(r => ({ id: r.id, name: r.name, area: r.area, city: r.city, recentMessages: Number(r.recent || 0), joined: mine.some(m => m.id === r.id) })),
  });
});

// Face stickers a chat can carry. The sender's own face draws them.
const STICKERS = { omw: 'On my way', omo: 'Omo!', lol: 'LOL', buying: "Who's buying?", letsgo: "Let's go!", love: 'Love it', nowahala: 'No wahala', here: "I'm here" };
function messageView(m, viewerId, from) {
  const kind = m.kind === 'photo' || m.kind === 'sticker' ? m.kind : 'text';
  return {
    id: Number(m.id), kind, body: m.body, at: Number(m.created_at), mine: m.user_id === viewerId, from,
    image: kind === 'photo' && m.image_id ? imgUrl(m.image_id) : null,
    sticker: kind === 'sticker' ? m.sticker : null,
  };
}

router.get('/rooms/:id', requireAuth, async (req, res) => {
  const u = await member(req, res); if (!u) return;
  const room = await roomFor(req, res, u); if (!room) return;
  const after = Math.max(0, Math.floor(Number(req.query.after) || 0));
  const blocked = await blockedSet(u.id);
  const hidden = await hiddenSet('message');
  const rows = after
    ? await db.rawAll('SELECT * FROM messages WHERE room_id = ? AND id > ? AND removed_at IS NULL ORDER BY id LIMIT 200', [room.id, after])
    : (await db.rawAll('SELECT * FROM messages WHERE room_id = ? AND removed_at IS NULL ORDER BY id DESC LIMIT 60', [room.id])).reverse();
  const visible = rows.filter(m => !blocked.has(m.user_id) && !hidden.has(String(m.id)));
  const users = await usersById(visible.map(m => m.user_id));
  const banned = new Set([...users.values()].filter(x => x.banned_at).map(x => x.id));
  const verified = await verifiedSet(visible.map(m => m.user_id));
  const last = rows.length ? rows[rows.length - 1].id : after;
  if (last) await db.raw('UPDATE room_members SET last_read_id = MAX(last_read_id, ?) WHERE room_id = ? AND user_id = ?', [last, room.id, u.id]);
  let other = null;
  if (room.kind === 'dm') {
    const o = await db.raw('SELECT user_id FROM room_members WHERE room_id = ? AND user_id <> ?', [room.id, u.id]);
    other = o ? card(await db.raw('SELECT * FROM users WHERE id = ?', [o.user_id]), await verifiedSet([o.user_id])) : null;
  }
  const joined = !!(await db.raw('SELECT 1 AS ok FROM room_members WHERE room_id = ? AND user_id = ?', [room.id, u.id]));
  res.json({
    room: {
      id: room.id, kind: room.kind, name: room.kind === 'dm' ? (other?.name || 'Chat') : room.name, postId: room.post_id,
      tripId: room.kind === 'trip' ? room.id.slice(5) : null,
      with: other, joined,
      request: room.kind === 'dm' && !room.dm_accepted ? (room.dm_from === u.id ? 'sent' : 'received') : null,
    },
    messages: visible.filter(m => !banned.has(m.user_id)).map(m => messageView(m, u.id, card(users.get(m.user_id), verified))),
    last: Number(last || 0),
    // Direct messages: how far the other person has read, for "Seen".
    seenUpTo: room.kind === 'dm' && other
      ? Number((await db.raw('SELECT last_read_id FROM room_members WHERE room_id = ? AND user_id = ?', [room.id, other.id]))?.last_read_id || 0)
      : null,
  });
});

/** Body: { body } | { sticker } | { photo: uploadId, body? } */
router.post('/rooms/:id/messages', requireAuth, limit({ name: 'community-msg', max: 30, windowMs: 60 * 1000, by: (r) => r.user?.uid }), async (req, res) => {
  const u = await member(req, res); if (!u) return;
  const room = await roomFor(req, res, u); if (!room) return;
  const b = req.body || {};
  const kind = b.photo ? 'photo' : b.sticker ? 'sticker' : 'text';
  let body = clean(b.body, 1000);
  let imageId = null, sticker = null;
  if (kind === 'sticker') {
    sticker = String(b.sticker);
    if (!STICKERS[sticker]) return res.status(400).json({ error: "That sticker doesn't exist." });
    body = STICKERS[sticker];
  } else if (kind === 'photo') {
    // Only a photo you just uploaded and haven't sent anywhere yet.
    const up = await db.raw('SELECT id FROM community_uploads WHERE id = ? AND user_id = ? AND post_id IS NULL', [String(b.photo), u.id]);
    if (!up) return res.status(400).json({ error: 'That photo is missing. Pick it again.' });
    imageId = up.id;
    body = body || 'Photo';
  }
  if (!body) return res.status(400).json({ error: 'Write something first.' });
  // A message request is words only: no photos or stickers from strangers.
  if (room.kind === 'dm' && !room.dm_accepted && kind !== 'text') return res.status(409).json({ error: 'You can send photos once they accept.', code: 'WAITING' });
  if (room.kind === 'dm') {
    const o = await db.raw('SELECT user_id FROM room_members WHERE room_id = ? AND user_id <> ?', [room.id, u.id]);
    if (o && (await blockedSet(u.id)).has(o.user_id)) return res.status(403).json({ error: "You can't message this person." });
    if (!room.dm_accepted) {
      if (room.dm_from !== u.id) return res.status(409).json({ error: 'Accept their request to reply.', code: 'ACCEPT_FIRST' });
      const sent = await db.raw('SELECT COUNT(*) AS n FROM messages WHERE room_id = ?', [room.id]);
      if (Number(sent?.n || 0) >= 1) return res.status(409).json({ error: 'Wait for them to accept your message request.', code: 'WAITING' });
    }
  }
  if (room.kind === 'area') await db.raw('INSERT OR IGNORE INTO room_members (room_id, user_id) VALUES (?, ?)', [room.id, u.id]);
  const r = await db.raw('INSERT INTO messages (room_id, user_id, body, kind, image_id, sticker) VALUES (?, ?, ?, ?, ?, ?) RETURNING id',
    [room.id, u.id, body, kind, imageId, sticker]);
  if (imageId) await db.raw('UPDATE community_uploads SET post_id = ? WHERE id = ?', [`room:${room.id}`, imageId]);
  res.json({ message: messageView({ id: r?.id, kind, body, created_at: now(), user_id: u.id, image_id: imageId, sticker }, u.id, card(u)) });
});

/** Join (or leave) an open area room so it shows in your chats. */
router.post('/rooms/:id/join', requireAuth, async (req, res) => {
  const u = await member(req, res); if (!u) return;
  const room = await db.raw(`SELECT * FROM rooms WHERE id = ? AND kind = 'area'`, [req.params.id]);
  if (!room) return res.status(404).json({ error: 'Room not found.' });
  if (req.body?.leave === true) await db.raw('DELETE FROM room_members WHERE room_id = ? AND user_id = ?', [room.id, u.id]);
  else await db.raw('INSERT OR IGNORE INTO room_members (room_id, user_id) VALUES (?, ?)', [room.id, u.id]);
  res.json({ ok: true });
});

/** Start a direct message: a request the other person must accept. Body: { body } */
router.post('/dm/:userId', requireAuth, limit({ name: 'community-dm', max: 15, windowMs: 24 * 60 * 60 * 1000, by: (r) => r.user?.uid }), async (req, res) => {
  const u = await member(req, res); if (!u) return;
  const other = await db.raw('SELECT * FROM users WHERE id = ? AND public_profile = 1 AND banned_at IS NULL', [req.params.userId]);
  if (!other || other.id === u.id) return res.status(404).json({ error: 'Person not found.' });
  if ((await blockedSet(u.id)).has(other.id)) return res.status(403).json({ error: "You can't message this person." });
  const body = clean(req.body?.body, 500);
  if (!body) return res.status(400).json({ error: 'Write a short hello.' });
  const key = [u.id, other.id].sort().join('|');
  let room = await db.raw('SELECT * FROM rooms WHERE dm_key = ?', [key]);
  if (!room) {
    const id = `dm:${crypto.randomUUID()}`;
    await db.raw(`INSERT INTO rooms (id, kind, dm_key, dm_from) VALUES (?, 'dm', ?, ?)`, [id, key, u.id]);
    await db.raw('INSERT OR IGNORE INTO room_members (room_id, user_id) VALUES (?, ?), (?, ?)', [id, u.id, id, other.id]);
    room = await db.raw('SELECT * FROM rooms WHERE id = ?', [id]);
    await db.raw('INSERT INTO messages (room_id, user_id, body) VALUES (?, ?, ?)', [room.id, u.id, body]);
    await notify(other.id, { kind: 'dm_request', title: `${firstName(u.name) || u.handle} sent you a message request`, body: body.slice(0, 140), link: `/city/rooms/${encodeURIComponent(room.id)}` });
    return res.json({ roomId: room.id, request: 'sent' });
  }
  // Existing conversation: open it (posting follows the normal rules).
  return res.json({ roomId: room.id, request: room.dm_accepted ? null : (room.dm_from === u.id ? 'sent' : 'received') });
});

/** Accept (or decline) a message request. Body: { accept: boolean } */
router.post('/rooms/:id/accept', requireAuth, async (req, res) => {
  const u = await member(req, res); if (!u) return;
  const room = await db.raw(`SELECT * FROM rooms WHERE id = ? AND kind = 'dm'`, [req.params.id]);
  const inRoom = room && await db.raw('SELECT 1 AS ok FROM room_members WHERE room_id = ? AND user_id = ?', [room.id, u.id]);
  if (!room || !inRoom || room.dm_from === u.id) return res.status(404).json({ error: 'No request here.' });
  if (req.body?.accept === true) {
    await db.raw('UPDATE rooms SET dm_accepted = 1 WHERE id = ?', [room.id]);
    await notify(room.dm_from, { kind: 'dm_accepted', title: `${firstName(u.name) || u.handle} accepted your message`, link: `/city/rooms/${encodeURIComponent(room.id)}` });
  } else {
    await db.raw('DELETE FROM room_members WHERE room_id = ?', [room.id]);
    await db.raw('DELETE FROM messages WHERE room_id = ?', [room.id]);
    await db.raw('DELETE FROM rooms WHERE id = ?', [room.id]);
  }
  res.json({ ok: true });
});

// ── Safety ─────────────────────────────────────────────────────────────────

const REPORT_KINDS = ['post', 'message', 'status', 'user'];
const REASONS = ['spam', 'scam', 'harassment', 'inappropriate', 'unsafe', 'underage', 'other'];

/** Body: { kind, id, reason, details? } */
router.post('/report', requireAuth, limit({ name: 'community-report', max: 30, windowMs: 60 * 60 * 1000, by: (r) => r.user?.uid }), async (req, res) => {
  const u = await me(req); if (!u) return res.status(401).json({ error: 'Sign in first.' });
  const kind = String(req.body?.kind || ''), id = String(req.body?.id || ''), reason = String(req.body?.reason || '');
  if (!REPORT_KINDS.includes(kind) || !id) return res.status(400).json({ error: 'What are you reporting?' });
  if (!REASONS.includes(reason)) return res.status(400).json({ error: 'Pick a reason.' });
  let targetUser = null;
  if (kind === 'post') targetUser = (await db.raw('SELECT user_id FROM posts WHERE id = ?', [id]))?.user_id;
  if (kind === 'message') {
    // Only from a chat you can see.
    const m = await db.raw(`SELECT m.user_id, r.kind FROM messages m JOIN rooms r ON r.id = m.room_id
                              LEFT JOIN room_members rm ON rm.room_id = r.id AND rm.user_id = ?
                             WHERE m.id = ? AND (r.kind = 'area' OR rm.user_id IS NOT NULL)`, [u.id, id]);
    targetUser = m?.user_id;
  }
  if (kind === 'status' || kind === 'user') targetUser = (await db.raw('SELECT id FROM users WHERE id = ?', [id]))?.id;
  if (!targetUser) return res.status(404).json({ error: 'Nothing to report there.' });
  const dupe = await db.raw('SELECT 1 AS ok FROM reports WHERE reporter_id = ? AND target_kind = ? AND target_id = ? AND resolved_at IS NULL', [u.id, kind, id]);
  if (!dupe) {
    await db.raw('INSERT INTO reports (id, reporter_id, target_kind, target_id, target_user, reason, details) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [crypto.randomUUID(), u.id, kind, id, targetUser, reason, clean(req.body?.details, 500) || null]);
  }
  res.json({ ok: true });
});

router.post('/block/:userId', requireAuth, async (req, res) => {
  const u = await me(req); if (!u) return res.status(401).json({ error: 'Sign in first.' });
  if (req.params.userId === u.id) return res.status(400).json({ error: "You can't block yourself." });
  if (req.body?.unblock === true) await db.raw('DELETE FROM blocks WHERE user_id = ? AND blocked_id = ?', [u.id, req.params.userId]);
  else {
    await db.raw('INSERT OR IGNORE INTO blocks (user_id, blocked_id) VALUES (?, ?)', [u.id, req.params.userId]);
    // Out of each other's plans.
    await db.raw(`UPDATE post_members SET status = 'declined' WHERE status IN ('pending','approved') AND
                   ((user_id = ? AND post_id IN (SELECT id FROM posts WHERE user_id = ?)) OR (user_id = ? AND post_id IN (SELECT id FROM posts WHERE user_id = ?)))`,
      [req.params.userId, u.id, u.id, req.params.userId]);
  }
  res.json({ ok: true });
});

router.get('/blocked', requireAuth, async (req, res) => {
  const rows = await db.rawAll('SELECT u.* FROM blocks b JOIN users u ON u.id = b.blocked_id WHERE b.user_id = ?', [req.user.uid]);
  res.json({ people: rows.map(r => card(r)) });
});

// ── Saves and notifications ────────────────────────────────────────────────

router.post('/saves', requireAuth, async (req, res) => {
  const kind = String(req.body?.kind || ''), id = String(req.body?.id || '');
  if (!['plan', 'event', 'trip'].includes(kind) || !id) return res.status(400).json({ error: 'Nothing to save.' });
  if (req.body?.remove === true) await db.raw('DELETE FROM saves WHERE user_id = ? AND kind = ? AND ref_id = ?', [req.user.uid, kind, id]);
  else await db.raw('INSERT OR IGNORE INTO saves (user_id, kind, ref_id) VALUES (?, ?, ?)', [req.user.uid, kind, id]);
  res.json({ ok: true });
});

router.get('/notifications', requireAuth, async (req, res) => {
  const rows = await db.rawAll('SELECT * FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT 50', [req.user.uid]);
  res.json({ notifications: rows.map(n => ({ id: Number(n.id), kind: n.kind, title: n.title, body: n.body, link: n.link, at: Number(n.created_at), read: !!n.read_at })) });
});

router.post('/notifications/read', requireAuth, async (req, res) => {
  await db.raw('UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL', [now(), req.user.uid]);
  res.json({ ok: true });
});

module.exports = router;
