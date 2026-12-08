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

module.exports = { place, placeAll, lookup };
