/**
 * Turn a venue's address into a map position.
 *
 * Google's Geocoding API (GOOGLE_API_KEY) when it's set, cached forever in
 * geo_cache so each address is looked up once. Without a key, or when Google
 * can't place it, the neighbourhood named in the address (services/areas.js)
 * or the city centre — the pin is then approximate, and says so.
 */
const axios = require('axios').create({ timeout: 8000 });
const db = require('../db/client');
const areas = require('./areas');
const { cityToState } = require('./attractions');

async function lookup(query) {
  const key = (process.env.GOOGLE_API_KEY || '').trim();
  if (!key || process.env.GEOCODE === 'off') return null;
  const cached = await db.raw('SELECT lat, lng FROM geo_cache WHERE query = ?', [query]);
  if (cached) return cached.lat == null ? null : { lat: Number(cached.lat), lng: Number(cached.lng) };
  try {
    const { data } = await axios.get('https://maps.googleapis.com/maps/api/geocode/json', {
      params: { address: query, region: 'ng', key },
    });
    const loc = data?.results?.[0]?.geometry?.location;
    const hit = loc && Number.isFinite(loc.lat) ? { lat: loc.lat, lng: loc.lng } : null;
    // Cache misses too, so a bad address isn't re-billed on every map load.
    await db.raw('INSERT OR REPLACE INTO geo_cache (query, lat, lng) VALUES (?, ?, ?)', [query, hit?.lat ?? null, hit?.lng ?? null]);
    return hit;
  } catch (err) {
    console.warn('[geo] lookup failed:', err.message);
    return null;
  }
}

/**
 * Where to put `place` (a venue name and/or address) in `city`.
 * Returns { lat, lng, exact } — exact is false for a neighbourhood or city guess.
 */
async function place(placeText, city) {
  const text = String(placeText || '').trim();
  const c = areas.cityOf(city) || 'Lagos';
  if (text) {
    const hit = await lookup(`${text}, ${c}, Nigeria`);
    // Only trust a result that's actually near the city (Google will happily
    // place "Insomnia" in another country).
    const centre = areas.CITIES[c].center;
    if (hit && Math.abs(hit.lat - centre[0]) < 0.6 && Math.abs(hit.lng - centre[1]) < 0.6) {
      return { ...hit, exact: true };
    }
  }
  const rough = areas.roughPosition(c, text);
  return { lat: rough.lat, lng: rough.lng, exact: false };
}

/** place() for many at once, a few at a time (each new address is one Google call). */
async function placeAll(items, city, textOf, batch = 8) {
  const out = new Array(items.length);
  for (let i = 0; i < items.length; i += batch) {
    const part = await Promise.all(items.slice(i, i + batch).map((it) => place(textOf(it), city)));
    part.forEach((p, j) => { out[i + j] = p; });
  }
  return out;
}

// ── Picking a spot for a plan ────────────────────────────────────────────────
// Two lookups for the plan composer: what's at this point (reverse) and where
// is this place (search). Google when GOOGLE_API_KEY is set and working;
// otherwise our own data (neighbourhoods, the venue library, nightlife), so
// the composer works the same with or without a key, only less precisely.

const KEY = () => (process.env.GOOGLE_API_KEY || '').trim();
const provider = () => (KEY() && process.env.GEOCODE !== 'off' ? 'google' : 'local');

// Small in-memory caches: a reverse lookup per ~10 m square, a search per text.
const memo = new Map();
function remember(key, value) {
  if (memo.size > 3000) memo.delete(memo.keys().next().value);
  memo.set(key, value);
  return value;
}

const toRad = (d) => (d * Math.PI) / 180;
function km(a, b) {
  const dLat = toRad(b[0] - a[0]), dLng = toRad(b[1] - a[1]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a[0])) * Math.cos(toRad(b[0])) * Math.sin(dLng / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

/** Is this point in (or near) the city? Plans further out than ~60 km are refused. */
function inCity(city, lat, lng) {
  const c = areas.CITIES[areas.cityOf(city)];
  return !!c && Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat - c.center[0]) < 0.6 && Math.abs(lng - c.center[1]) < 0.6;
}

/** The neighbourhood nearest a point, if one is within 6 km. */
function nearestArea(city, lat, lng) {
  const c = areas.CITIES[areas.cityOf(city)];
  if (!c) return null;
  let best = null, bestKm = 6;
  for (const [name, pt] of Object.entries(c.areas)) {
    const d = km([lat, lng], pt);
    if (d < bestKm) { best = name; bestKm = d; }
  }
  return best;
}

/** A Google address component's neighbourhood, mapped onto one of ours. */
function areaFromComponents(city, comps) {
  for (const comp of comps || []) {
    if (!(comp.types || []).some(t => ['neighborhood', 'sublocality', 'sublocality_level_1', 'locality'].includes(t))) continue;
    const hit = areas.areaOf(city, comp.long_name) || areas.roughPosition(city, comp.long_name).area;
    if (hit) return hit;
  }
  return null;
}

/**
 * What's at this point? → { label, address, area, lat, lng, exact, provider }
 * `label` is a short name for the spot ("Freedom Park" or "Near Yaba");
 * `address` is the street address when we have one.
 */
async function reverse(lat, lng, city) {
  const c = areas.cityOf(city) || 'Lagos';
  const key = `r:${c}:${lat.toFixed(4)},${lng.toFixed(4)}`;
  if (memo.has(key)) return memo.get(key);
  const area = nearestArea(c, lat, lng);
  const local = { label: area ? `Near ${area}` : c, address: '', area, lat, lng, exact: true, provider: 'local' };
  if (provider() !== 'google') return remember(key, local);
  try {
    const { data } = await axios.get('https://maps.googleapis.com/maps/api/geocode/json', {
      params: { latlng: `${lat},${lng}`, region: 'ng', key: KEY() },
    });
    if (data?.status && data.status !== 'OK') {
      if (data.status !== 'ZERO_RESULTS') console.warn('[geo] reverse:', data.status, data.error_message || '');
      return local; // not cached: a key that starts working should be used at once
    }
    const r = data.results[0];
    const named = data.results.find(x => (x.types || []).some(t => ['point_of_interest', 'establishment', 'premise'].includes(t)));
    const street = (r.formatted_address || '').replace(/, Nigeria$/, '');
    const name = named?.address_components?.[0]?.long_name;
    return remember(key, {
      label: name || street.split(',')[0] || local.label,
      address: street,
      area: areaFromComponents(c, r.address_components) || area,
      lat, lng, exact: true, provider: 'google',
    });
  } catch (err) {
    console.warn('[geo] reverse failed:', err.message);
    return local;
  }
}

/** Our own places matching the text: venue library, nightlife and neighbourhoods. */
async function searchLocal(q, city) {
  const t = q.toLowerCase();
  const state = cityToState(city);
  const [attrs, venues] = await Promise.all([
    db.attractions.byState(state).catch(() => []),
    db.nightlifeVenues.list({ state, all: false }).catch(() => []),
  ]);
  const cands = [
    ...attrs.map(a => ({ name: a.name, address: a.address || '' })),
    ...venues.map(v => ({ name: v.name, address: v.location || '' })),
  ].filter(x => x.name && (x.name.toLowerCase().includes(t) || x.address.toLowerCase().includes(t))).slice(0, 6);
  const placed = await placeAll(cands, city, x => [x.name, x.address].filter(Boolean).join(', '));
  const out = cands.map((x, i) => ({
    id: `local:${x.name}`, label: x.name, address: x.address,
    lat: placed[i].lat, lng: placed[i].lng, area: nearestArea(city, placed[i].lat, placed[i].lng), exact: placed[i].exact, provider: 'local',
  }));
  for (const [name, pt] of Object.entries(areas.CITIES[city].areas)) {
    if (out.length >= 8) break;
    if (name.toLowerCase().includes(t)) out.push({ id: `area:${name}`, label: name, address: `${name}, ${city}`, lat: pt[0], lng: pt[1], area: name, exact: false, provider: 'local' });
  }
  return out;
}

/** Places matching typed text, in this city. → [{ id, label, address, lat, lng, area, exact, provider }] */
async function search(text, city) {
  const c = areas.cityOf(city) || 'Lagos';
  const q = String(text || '').trim().slice(0, 120);
  if (q.length < 2) return [];
  const key = `s:${c}:${q.toLowerCase()}`;
  if (memo.has(key)) return memo.get(key);
  if (provider() === 'google') {
    try {
      const centre = areas.CITIES[c].center;
      const { data } = await axios.post('https://places.googleapis.com/v1/places:searchText', {
        textQuery: `${q}, ${c}`, maxResultCount: 8, regionCode: 'NG',
        locationBias: { circle: { center: { latitude: centre[0], longitude: centre[1] }, radius: 40000 } },
      }, { headers: { 'X-Goog-Api-Key': KEY(), 'X-Goog-FieldMask': 'places.id,places.displayName,places.formattedAddress,places.location', 'Content-Type': 'application/json' } });
      const hits = (data.places || [])
        .map(p => ({ id: `g:${p.id}`, label: p.displayName?.text || '', address: (p.formattedAddress || '').replace(/, Nigeria$/, ''),
          lat: p.location?.latitude, lng: p.location?.longitude, exact: true, provider: 'google' }))
        .filter(p => p.label && inCity(c, p.lat, p.lng))
        .map(p => ({ ...p, area: nearestArea(c, p.lat, p.lng) }));
      if (hits.length) return remember(key, hits);
    } catch (err) {
      console.warn('[geo] search failed:', err.response?.data?.error?.message || err.message);
    }
  }
  return searchLocal(q, c); // not cached: the venue library changes
}

module.exports = { place, placeAll, lookup, reverse, search, inCity, nearestArea, provider };
