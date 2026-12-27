/**
 * Organiser profiles.
 *
 *   Public:  GET /api/organisers, GET /api/organisers/:handle
 *   Pro:     GET/PUT /api/pro/profile, POST/PATCH/DELETE /api/pro/gallery
 *
 * Only verified agencies are public, the same gate as /api/listings: an
 * agency mid-KYC or rejected can still fill in its profile, nobody sees it yet.
 */
const { Router, raw } = require('express');
const { v4: uuid } = require('uuid');
const db = require('../db/client');
const { requireAuth } = require('../middleware/auth');
const { isPast } = require('../services/dates');
const { limit } = require('../services/rateLimit');
const og = require('../services/organisers');

const router = Router();

const GALLERY_MIME  = ['image/jpeg', 'image/png', 'image/webp'];
const GALLERY_LIMIT = 4 * 1024 * 1024;
const GALLERY_MAX   = 60;
const BIO_MAX       = 600;

const clean = (v, n) => (typeof v === 'string' ? v.trim().slice(0, n) : '');
const isDate = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);

async function agentOf(req, res) {
  let agent = await db.agents.getByUser(req.user.uid);
  if (!agent && req.user.email) agent = await db.agents.getByEmail(req.user.email);
  if (!agent) { res.status(403).json({ error: 'Finish setting up your agency first.', needsSetup: true }); return null; }
  return agent;
}

function instagramOf(a) {
  if (a.instagram) return a.instagram;
  try { return og.cleanInstagram(JSON.parse(a.social_links || '{}')?.instagram || ''); } catch (_) { return null; }
}

/** { agentId: { avg, count } } from agency reviews. */
async function ratingsFor(ids) {
  if (!ids.length) return {};
  const rows = await db.rawAll(
    `SELECT target_id, AVG(rating) AS avg, COUNT(*) AS n FROM reviews
      WHERE target_kind = 'agency' AND hidden = 0 AND target_id IN (${ids.map(() => '?').join(',')})
      GROUP BY target_id`, ids);
  return Object.fromEntries(rows.map((r) => [r.target_id, { avg: Math.round(Number(r.avg) * 10) / 10, count: Number(r.n) }]));
}

/** Every listed trip of these agencies, newest first. */
async function listedTrips(agentIds) {
  if (!agentIds.length) return [];
  return db.rawAll(
    `SELECT ${og.TRIP_COLUMNS}
       FROM trips t JOIN agents a ON a.id = t.agent_id
      WHERE t.listed = 1 AND t.status = 'custom'
        AND t.agent_id IN (${agentIds.map(() => '?').join(',')})
      ORDER BY COALESCE(t.selected_date, '') DESC, t.created_at DESC`, agentIds);
}

/**
 * The card a traveller sees for an organiser. `trips` are this agency's
 * listed trips (newest first), `photos` its gallery (newest first).
 */
function cardOf(a, trips, photos, rating) {
  const open = trips.filter((t) => !isPast(t.selected_date));
  // "Most recent trip": the newest listed trip that has a photo, else their newest gallery photo.
  const recentCover = [...trips].sort((x, y) => Number(y.created_at) - Number(x.created_at)).find((t) => og.imageUrl(t.cover_image_id));
  const newestPhoto = photos[0];
  const latest = [...trips].sort((x, y) => Number(y.created_at) - Number(x.created_at))[0];
  return {
    handle:   a.handle,
    name:     a.agency_name,
    tagline:  a.tagline || null,
    logoUrl:  og.imageUrl(a.logo_image_id),
    color:    a.color || null,
    coverUrl: recentCover ? og.imageUrl(recentCover.cover_image_id) : (newestPhoto ? og.imageUrl(newestPhoto.image_id) : null),
    tripCount: open.length,
    rating:   rating || { avg: null, count: 0 },
    latestTripTitle: latest ? (latest.title || latest.destination) : (newestPhoto?.caption || null),
    // Used for sorting: when this organiser last did something worth seeing.
    _recent:  Math.max(latest ? Number(latest.created_at) : 0, newestPhoto ? Number(newestPhoto.created_at) : 0),
  };
}

// ── Public ──────────────────────────────────────────────────────────────────

router.get('/organisers', async (req, res) => {
  try {
    const agents = await db.rawAll(
      `SELECT a.id, a.agency_name, a.handle, a.tagline, a.color, a.logo_image_id
         FROM agents a
        WHERE a.verification_status = 'verified'
          AND (EXISTS (SELECT 1 FROM trips t WHERE t.agent_id = a.id AND t.listed = 1 AND t.status = 'custom')
               OR EXISTS (SELECT 1 FROM agent_gallery g WHERE g.agent_id = a.id))`);
    const ids = agents.map((a) => a.id);
    for (const a of agents) if (!a.handle) a.handle = await og.ensureHandle(a);

    const trips = await listedTrips(ids);
    const photos = ids.length ? await db.rawAll(
      `SELECT agent_id, image_id, caption, created_at FROM agent_gallery
        WHERE agent_id IN (${ids.map(() => '?').join(',')}) ORDER BY created_at DESC`, ids) : [];
    const ratings = await ratingsFor(ids);

    const organisers = agents
      .map((a) => cardOf(a, trips.filter((t) => t.agent_id === a.id), photos.filter((p) => p.agent_id === a.id), ratings[a.id]))
      .filter((c) => c.handle)
      .sort((x, y) => y._recent - x._recent)
      .map(({ _recent, ...c }) => c);

    res.json({ organisers });
  } catch (err) {
    console.error('[api/organisers]', err.message);
    res.status(500).json({ error: 'Could not load organisers.' });
  }
});

router.get('/organisers/:handle', async (req, res) => {
  try {
    const handle = String(req.params.handle || '').toLowerCase().slice(0, 40);
    const a = await db.raw(
      `SELECT id, agency_name, handle, tagline, color, logo_image_id, wa_number, bio, instagram, social_links, created_at
         FROM agents WHERE handle = ? AND verification_status = 'verified'`, [handle]);
    if (!a) return res.status(404).json({ error: 'We could not find that organiser.' });

    const trips = await listedTrips([a.id]);
    const photos = await db.rawAll(
      `SELECT g.id, g.image_id, g.caption, g.taken_on, g.created_at, g.position, t.title AS trip_title, t.destination AS trip_dest
         FROM agent_gallery g LEFT JOIN trips t ON t.id = g.trip_id AND t.agent_id = g.agent_id
        WHERE g.agent_id = ? ORDER BY g.position ASC, g.created_at DESC`, [a.id]);
    const ratings = await ratingsFor([a.id]);
    const newestFirst = [...photos].sort((x, y) => Number(y.created_at) - Number(x.created_at));
    const card = cardOf(a, trips, newestFirst, ratings[a.id]);
    delete card._recent;

    const open = trips.filter((t) => !isPast(t.selected_date))
      // Soonest first: what you can still book, in the order it leaves.
      .sort((x, y) => String(x.selected_date || '9999').localeCompare(String(y.selected_date || '9999')));
    const past = trips.filter((t) => isPast(t.selected_date));

    const reviews = await db.rawAll(
      `SELECT r.rating, r.body, r.created_at, u.name FROM reviews r LEFT JOIN users u ON u.id = r.user_id
        WHERE r.target_kind = 'agency' AND r.target_id = ? AND r.hidden = 0
        ORDER BY r.created_at DESC LIMIT 30`, [a.id]);

    res.json({
      organiser: {
        ...card,
        bio:         a.bio || null,
        instagram:   instagramOf(a),
        waNumber:    a.wa_number || null,
        memberSince: Number(a.created_at) || null,
      },
      openTrips: open.map((t) => og.tripView(t, a.handle)),
      pastTrips: past.map((t) => ({
        id: t.id, title: t.title || t.destination, destination: t.destination, date: t.selected_date || null,
        coverUrl: og.imageUrl(t.cover_image_id),
      })),
      gallery: photos.filter((p) => og.imageUrl(p.image_id)).map((p) => ({
        id: p.id, url: og.imageUrl(p.image_id), caption: p.caption || null,
        tripTitle: p.trip_title || p.trip_dest || null, takenOn: p.taken_on || null,
      })),
      reviews: reviews.map((r) => ({
        rating: Number(r.rating), body: r.body || null, at: Number(r.created_at),
        name: (r.name || 'A traveller').split(' ')[0],
      })),
    });
  } catch (err) {
    console.error('[api/organisers/:handle]', err.message);
    res.status(500).json({ error: 'Could not load this organiser.' });
  }
});

// ── Organiser: their own profile ─────────────────────────────────────────────

async function profileOf(agentId) {
  const a = await db.raw(
    'SELECT id, agency_name, handle, bio, instagram, social_links, verification_status FROM agents WHERE id = ?', [agentId]);
  if (!a.handle) a.handle = await og.ensureHandle(a);
  const photos = await db.rawAll(
    `SELECT g.id, g.image_id, g.caption, g.trip_id, g.taken_on, g.position, g.created_at, t.title AS trip_title
       FROM agent_gallery g LEFT JOIN trips t ON t.id = g.trip_id AND t.agent_id = g.agent_id
      WHERE g.agent_id = ? ORDER BY g.position ASC, g.created_at DESC`, [agentId]);
  const trips = await db.rawAll(
    `SELECT id, title, destination, selected_date FROM trips WHERE agent_id = ? AND status = 'custom'
      ORDER BY COALESCE(selected_date, '') DESC, created_at DESC LIMIT 100`, [agentId]);
  return {
    handle:    a.handle,
    bio:       a.bio || '',
    instagram: instagramOf(a) || '',
    // The page is only public once Karije has verified the agency.
    public:    a.verification_status === 'verified',
    url:       `/o/${a.handle}`,
    gallery:   photos.map((p) => ({
      id: p.id, url: og.imageUrl(p.image_id), caption: p.caption || '', tripId: p.trip_id || null,
      tripTitle: p.trip_title || null, takenOn: p.taken_on || null, position: Number(p.position) || 0,
    })),
    galleryMax: GALLERY_MAX,
    trips: trips.map((t) => ({ id: t.id, title: t.title || t.destination, date: t.selected_date || null })),
  };
}

router.get('/pro/profile', requireAuth, async (req, res) => {
  try {
    const agent = await agentOf(req, res); if (!agent) return;
    res.json({ profile: await profileOf(agent.id) });
  } catch (err) {
    console.error('[api/pro/profile]', err.message);
    res.status(500).json({ error: 'Could not load your profile.' });
  }
});

router.put('/pro/profile', requireAuth, async (req, res) => {
  try {
    const agent = await agentOf(req, res); if (!agent) return;
    const body = req.body || {};
    const sets = [], args = [];

    if (body.bio !== undefined) {
      const bio = typeof body.bio === 'string' ? body.bio.trim() : '';
      if (bio.length > BIO_MAX) return res.status(400).json({ error: `Keep your bio to ${BIO_MAX} characters.` });
      sets.push('bio = ?'); args.push(bio || null);
    }
    if (body.instagram !== undefined) {
      sets.push('instagram = ?'); args.push(og.cleanInstagram(body.instagram));
    }
    if (body.handle !== undefined && body.handle !== agent.handle) {
      const h = String(body.handle || '').trim().toLowerCase();
      const problem = og.handleProblem(h);
      if (problem) return res.status(400).json({ error: problem, code: 'BAD_HANDLE' });
      if (await og.handleTaken(h, agent.id)) return res.status(409).json({ error: 'Another organiser already has that link name.', code: 'HANDLE_TAKEN' });
      sets.push('handle = ?'); args.push(h);
    }
    if (sets.length) {
      try {
        await db.raw(`UPDATE agents SET ${sets.join(', ')} WHERE id = ?`, [...args, agent.id]);
      } catch (e) {
        if (/UNIQUE/i.test(e.message)) return res.status(409).json({ error: 'Another organiser already has that link name.', code: 'HANDLE_TAKEN' });
        throw e;
      }
    }
    res.json({ ok: true, profile: await profileOf(agent.id) });
  } catch (err) {
    console.error('[api/pro/profile:put]', err.message);
    res.status(500).json({ error: 'Could not save your profile.' });
  }
});

// Raw image bytes, one photo per request (the dashboard sends several in turn).
router.post(
  '/pro/gallery',
  requireAuth,
  limit({ name: 'gallery', max: 120, windowMs: 60 * 60 * 1000, by: (r) => r.user?.uid }),
  raw({ type: GALLERY_MIME, limit: GALLERY_LIMIT }),
  async (req, res) => {
    try {
      const agent = await agentOf(req, res); if (!agent) return;
      const mime = (req.headers['content-type'] || '').split(';')[0].trim();
      if (!GALLERY_MIME.includes(mime)) return res.status(415).json({ error: 'Upload a JPEG, PNG or WebP image.' });
      if (!Buffer.isBuffer(req.body) || req.body.length === 0) return res.status(400).json({ error: 'No image data received.' });

      const n = await db.raw('SELECT COUNT(*) AS n FROM agent_gallery WHERE agent_id = ?', [agent.id]);
      if (Number(n?.n || 0) >= GALLERY_MAX) {
        return res.status(409).json({ error: `Your gallery holds ${GALLERY_MAX} photos. Remove one to add another.`, code: 'GALLERY_FULL' });
      }

      const imageId = `gal_${uuid().replace(/-/g, '')}`;
      await db.tripImages.insert({ id: imageId, mime, bytes: req.body });
      const top = await db.raw('SELECT MIN(position) AS p FROM agent_gallery WHERE agent_id = ?', [agent.id]);
      // New photos go to the front of the gallery.
      const position = top?.p === null || top?.p === undefined ? 0 : Number(top.p) - 1;
      const id = `g_${uuid().replace(/-/g, '')}`;
      const caption = clean(req.query.caption, 140) || null;
      await db.raw(
        'INSERT INTO agent_gallery (id, agent_id, image_id, caption, position) VALUES (?, ?, ?, ?, ?)',
        [id, agent.id, imageId, caption, position]);
      res.json({ ok: true, photo: { id, url: og.imageUrl(imageId), caption: caption || '', tripId: null, tripTitle: null, takenOn: null, position } });
    } catch (err) {
      console.error('[api/pro/gallery:post]', err.message);
      res.status(500).json({ error: 'Could not save that photo.' });
    }
  }
);

async function ownPhoto(req, res, agent) {
  const p = await db.raw('SELECT * FROM agent_gallery WHERE id = ?', [req.params.id]);
  if (!p) { res.status(404).json({ error: 'Photo not found.' }); return null; }
  if (p.agent_id !== agent.id) { res.status(403).json({ error: 'This photo belongs to another organiser.' }); return null; }
  return p;
}

router.patch('/pro/gallery/:id', requireAuth, async (req, res) => {
  try {
    const agent = await agentOf(req, res); if (!agent) return;
    const p = await ownPhoto(req, res, agent); if (!p) return;
    const b = req.body || {};
    const sets = [], args = [];
    if (b.caption !== undefined) { sets.push('caption = ?'); args.push(clean(b.caption, 140) || null); }
    if (b.takenOn !== undefined) {
      if (b.takenOn !== null && b.takenOn !== '' && !isDate(b.takenOn)) return res.status(400).json({ error: 'Dates are YYYY-MM-DD.' });
      sets.push('taken_on = ?'); args.push(b.takenOn || null);
    }
    if (b.tripId !== undefined) {
      if (b.tripId) {
        const t = await db.raw('SELECT id FROM trips WHERE id = ? AND agent_id = ?', [String(b.tripId), agent.id]);
        if (!t) return res.status(400).json({ error: 'Link a photo to one of your own trips.' });
      }
      sets.push('trip_id = ?'); args.push(b.tripId ? String(b.tripId) : null);
    }
    if (b.position !== undefined) {
      const pos = Math.round(Number(b.position));
      if (!Number.isFinite(pos)) return res.status(400).json({ error: 'position must be a number.' });
      sets.push('position = ?'); args.push(pos);
    }
    if (sets.length) await db.raw(`UPDATE agent_gallery SET ${sets.join(', ')} WHERE id = ?`, [...args, p.id]);
    res.json({ ok: true, profile: await profileOf(agent.id) });
  } catch (err) {
    console.error('[api/pro/gallery:patch]', err.message);
    res.status(500).json({ error: 'Could not update that photo.' });
  }
});

// Moves a photo one place up or down, renumbering the gallery so positions stay tidy.
router.post('/pro/gallery/:id/move', requireAuth, async (req, res) => {
  try {
    const agent = await agentOf(req, res); if (!agent) return;
    const p = await ownPhoto(req, res, agent); if (!p) return;
    const dir = req.body?.direction === 'up' ? -1 : req.body?.direction === 'down' ? 1 : 0;
    if (!dir) return res.status(400).json({ error: "direction is 'up' or 'down'." });
    const rows = await db.rawAll('SELECT id FROM agent_gallery WHERE agent_id = ? ORDER BY position ASC, created_at DESC', [agent.id]);
    const order = rows.map((r) => r.id);
    const i = order.indexOf(p.id), j = i + dir;
    if (j >= 0 && j < order.length) [order[i], order[j]] = [order[j], order[i]];
    for (let k = 0; k < order.length; k++) await db.raw('UPDATE agent_gallery SET position = ? WHERE id = ?', [k, order[k]]);
    res.json({ ok: true, profile: await profileOf(agent.id) });
  } catch (err) {
    console.error('[api/pro/gallery:move]', err.message);
    res.status(500).json({ error: 'Could not move that photo.' });
  }
});

router.delete('/pro/gallery/:id', requireAuth, async (req, res) => {
  try {
    const agent = await agentOf(req, res); if (!agent) return;
    const p = await ownPhoto(req, res, agent); if (!p) return;
    await db.raw('DELETE FROM agent_gallery WHERE id = ?', [p.id]);
    // The bytes are only ever referenced by this gallery row, so they go too.
    if (String(p.image_id).startsWith('gal_')) await db.tripImages.remove(p.image_id);
    res.json({ ok: true, profile: await profileOf(agent.id) });
  } catch (err) {
    console.error('[api/pro/gallery:delete]', err.message);
    res.status(500).json({ error: 'Could not remove that photo.' });
  }
});

module.exports = router;
