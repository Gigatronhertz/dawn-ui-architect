/**
 * Organiser public profiles: the public slug ("handle") every verified
 * agency gets, and the one shape a listed trip takes wherever the public
 * catalogue shows it (/api/listings, /api/organisers/:handle).
 */
const db = require('../db/client');
const collection = require('./collection');
const premium = require('./premium');

const HANDLE_RE = /^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/;

// Paths the frontend already owns under /o/ or that would read badly as a name.
const RESERVED = new Set(['admin', 'api', 'karije', 'new', 'edit', 'settings', 'pro', 'organisers', 'trips', 'me']);

/** Lowercase a-z0-9 and single hyphens, trimmed to 40. */
function slugify(name) {
  return String(name || '')
    .normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/g, '');
}

/** Null when fine, otherwise the reason a handle can't be used. */
function handleProblem(h) {
  if (typeof h !== 'string' || h.length < 3 || h.length > 40) return 'Your link name is 3 to 40 characters.';
  if (!HANDLE_RE.test(h) || h.includes('--')) return 'Use lowercase letters, numbers and single hyphens, starting and ending with a letter or number.';
  if (RESERVED.has(h)) return 'That link name is reserved. Try another.';
  return null;
}

async function handleTaken(h, exceptAgentId) {
  const row = await db.raw('SELECT id FROM agents WHERE handle = ?', [h]);
  return !!row && row.id !== exceptAgentId;
}

/**
 * The agency's handle, made from its name the first time anything needs it.
 * Clashes get -2, -3 ... appended.
 */
async function ensureHandle(agent) {
  if (agent.handle) return agent.handle;
  let base = slugify(agent.agency_name);
  if (base.length < 3) base = (base ? `${base}-trips` : 'organiser');
  if (RESERVED.has(base)) base = `${base}-trips`;
  for (let n = 1; n < 200; n++) {
    const suffix = n === 1 ? '' : `-${n}`;
    const h = base.slice(0, 40 - suffix.length).replace(/-+$/g, '') + suffix;
    if (await handleTaken(h, agent.id)) continue;
    try {
      // Only fills a handle that is still empty, so two requests racing
      // can't overwrite one another.
      await db.raw('UPDATE agents SET handle = ? WHERE id = ? AND handle IS NULL', [h, agent.id]);
    } catch (_) { continue; } // unique index: someone else took it a moment ago
    const row = await db.raw('SELECT handle FROM agents WHERE id = ?', [agent.id]);
    if (row?.handle) { agent.handle = row.handle; return row.handle; }
  }
  return null;
}

/** Handles for many agencies at once: { agentId: handle }. */
async function handlesFor(agentIds) {
  const ids = [...new Set(agentIds.filter(Boolean))];
  if (!ids.length) return {};
  const rows = await db.rawAll(
    `SELECT id, agency_name, handle FROM agents WHERE id IN (${ids.map(() => '?').join(',')})`, ids);
  const out = {};
  for (const r of rows) out[r.id] = r.handle || await ensureHandle({ ...r });
  return out;
}

/** "@name" or a pasted profile link -> "name", or null. */
function cleanInstagram(v) {
  if (typeof v !== 'string') return null;
  let s = v.trim();
  const m = s.match(/instagram\.com\/([^/?#\s]+)/i);
  if (m) s = m[1];
  s = s.replace(/^@+/, '').replace(/[^A-Za-z0-9._]/g, '').slice(0, 30);
  return s || null;
}

const imageUrl = (id) => (id && !String(id).startsWith('doc_') ? `/api/trip-image/${id}` : null);

/**
 * A listed agency trip as the catalogue shows it. `r` carries the trip's
 * columns plus agency_name, color and logo_image_id from the agents join.
 */
function tripView(r, handle) {
  let perPerson = Number(r.price_per_person) || 0;
  if (!perPerson) { try { perPerson = JSON.parse(r.plan)?.cost_breakdown?.per_person || 0; } catch (_) {} }
  const m = collection.installmentSettings(r);
  return {
    kind:        'agency_trip',
    id:          r.id,
    name:        r.title || r.destination,
    tagline:     r.summary || '',
    location:    r.destination,
    days:        Number(r.days) || 1,
    groupMax:    Number(r.squad_size) || null,
    date:        r.selected_date || null,
    perPerson,
    imageId:     r.cover_image_id && !String(r.cover_image_id).startsWith('doc_') ? r.cover_image_id : null,
    colorFallback: r.color || '#0B0B0B',
    agency:      r.agency_name,
    agentId:     r.agent_id,
    agencyLogo:  imageUrl(r.logo_image_id),
    organiserHandle: handle || null,
    // Whether this trip can be paid off monthly, and over how many months at most.
    monthly:     m.enabled && !premium.LOCKED && m.maxMonths >= 2 ? { maxMonths: m.maxMonths, minMonths: m.minMonths } : null,
    href:        `/plan/${r.id}`,
  };
}

/** The trip columns tripView reads, for a SELECT ... FROM trips t JOIN agents a. */
const TRIP_COLUMNS = `t.id, t.title, t.summary, t.destination, t.days, t.squad_size,
  t.selected_date, t.plan, t.created_at, t.cover_image_id, t.agent_id, t.price_per_person,
  t.installments_enabled, t.installment_min_months, t.installment_max_months, t.installment_min_amount,
  t.pay_by, t.status,
  a.agency_name, a.color, a.logo_image_id`;

module.exports = { slugify, handleProblem, handleTaken, ensureHandle, handlesFor, cleanInstagram, imageUrl, tripView, TRIP_COLUMNS };
