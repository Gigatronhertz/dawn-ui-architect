/**
 * The cities and neighbourhoods the community side of Karije knows about,
 * with a rough centre for each. Used for the area picker, area chat rooms,
 * and as the map position for anything we can't place more precisely.
 *
 * Positions are neighbourhood centres, never anyone's actual location: a
 * person's status only ever says which area they're in.
 */
const CITIES = {
  Lagos: {
    center: [6.5244, 3.3792],
    areas: {
      'Ikeja':          [6.6018, 3.3515],
      'Yaba':           [6.5095, 3.3711],
      'Surulere':       [6.4969, 3.3481],
      'Gbagada':        [6.5540, 3.3880],
      'Maryland':       [6.5711, 3.3650],
      'Magodo':         [6.6200, 3.3850],
      'Ikorodu':        [6.6194, 3.5105],
      'Festac':         [6.4667, 3.2833],
      'Lagos Island':   [6.4541, 3.3947],
      'Ikoyi':          [6.4500, 3.4333],
      'Victoria Island':[6.4281, 3.4219],
      'Lekki':          [6.4474, 3.4723],
      'Ajah':           [6.4698, 3.5852],
      'Oniru':          [6.4373, 3.4497],
    },
  },
  Abuja: {
    center: [9.0765, 7.3986],
    areas: {
      'Wuse':      [9.0800, 7.4700],
      'Maitama':   [9.0882, 7.4934],
      'Garki':     [9.0300, 7.4900],
      'Asokoro':   [9.0400, 7.5300],
      'Jabi':      [9.0700, 7.4200],
      'Gwarinpa':  [9.1100, 7.4000],
      'Utako':     [9.0650, 7.4400],
    },
  },
  'Port Harcourt': {
    center: [4.8156, 7.0498],
    areas: {
      'GRA':           [4.8240, 7.0000],
      'Trans-Amadi':   [4.8100, 7.0400],
      'Rumuola':       [4.8400, 7.0000],
      'Old GRA':       [4.7800, 7.0100],
    },
  },
  // Every other city Explore covers: a centre, no neighbourhoods yet.
  'Ibadan':     { center: [7.3775, 3.9470],  areas: {} },
  'Enugu':      { center: [6.4584, 7.5464],  areas: {} },
  'Calabar':    { center: [4.9757, 8.3417],  areas: {} },
  'Benin City': { center: [6.3350, 5.6037],  areas: {} },
  'Kano':       { center: [12.0022, 8.5920], areas: {} },
  'Kaduna':     { center: [10.5105, 7.4165], areas: {} },
  'Jos':        { center: [9.8965, 8.8583],  areas: {} },
  'Abeokuta':   { center: [7.1475, 3.3619],  areas: {} },
  'Ilorin':     { center: [8.4966, 4.5426],  areas: {} },
  'Akure':      { center: [7.2571, 5.2058],  areas: {} },
  'Owerri':     { center: [5.4836, 7.0333],  areas: {} },
  'Warri':      { center: [5.5544, 5.7932],  areas: {} },
};

const cityNames = () => Object.keys(CITIES);

/** Our spelling of a city name, or null for one we don't cover. */
function cityOf(name) {
  if (!name) return null;
  const n = String(name).trim().toLowerCase();
  return cityNames().find(c => c.toLowerCase() === n) || null;
}

/** Our spelling of an area in that city, or null. */
function areaOf(city, name) {
  const c = CITIES[cityOf(city)];
  if (!c || !name) return null;
  const n = String(name).trim().toLowerCase();
  return Object.keys(c.areas).find(a => a.toLowerCase() === n) || null;
}

/** Best rough position for a place: a named area in its text, else the city centre. */
function roughPosition(city, text) {
  const c = CITIES[cityOf(city)] || CITIES.Lagos;
  const t = String(text || '').toLowerCase();
  // Longest names first, so "Lagos Island" wins over "Lagos" and "Old GRA" over "GRA".
  const hit = Object.keys(c.areas).sort((a, b) => b.length - a.length).find(a => t.includes(a.toLowerCase()))
    || (t.includes(' vi') || t.startsWith('vi ') ? 'Victoria Island' : null);
  return hit && c.areas[hit] ? { lat: c.areas[hit][0], lng: c.areas[hit][1], area: hit, exact: false }
                             : { lat: c.center[0], lng: c.center[1], area: null, exact: false };
}

function list() {
  return cityNames().map(city => ({
    city,
    center: CITIES[city].center,
    areas: Object.entries(CITIES[city].areas).map(([name, [lat, lng]]) => ({ name, lat, lng })),
  }));
}

module.exports = { CITIES, cityOf, areaOf, roughPosition, list, cityNames };
