/**
 * Currencies a squad can plan in. Karije charges in naira (Paystack Nigeria);
 * other currencies are for showing prices and splitting costs, so a squad in
 * Accra or Dakar sees amounts they recognise.
 *
 * Rates are naira per one unit of the currency. They are set by environment
 * (CURRENCY_RATES='{"GHS":105,"XOF":2.6,"USD":1550}') so ops can update them
 * without a deploy of code; the defaults below are rough and only for display.
 */
const DEFAULT_RATES = { NGN: 1, GHS: 105, XOF: 2.6, USD: 1550 };

const INFO = {
  NGN: { symbol: '₦',    name: 'Naira',     where: 'Nigeria' },
  GHS: { symbol: 'GH₵',  name: 'Cedi',      where: 'Ghana' },
  XOF: { symbol: 'CFA ', name: 'CFA franc', where: 'Senegal, Côte d’Ivoire' },
  USD: { symbol: '$',    name: 'US dollar', where: 'Anywhere' },
};

function rates() {
  try {
    const env = process.env.CURRENCY_RATES ? JSON.parse(process.env.CURRENCY_RATES) : {};
    const out = { ...DEFAULT_RATES };
    for (const [k, v] of Object.entries(env)) if (INFO[k] && Number(v) > 0) out[k] = Number(v);
    out.NGN = 1;
    return out;
  } catch {
    return { ...DEFAULT_RATES };
  }
}

const supported = (c) => Object.prototype.hasOwnProperty.call(INFO, c);
const norm = (c) => (supported(String(c || '').toUpperCase()) ? String(c).toUpperCase() : 'NGN');

/** Convert a whole amount between currencies, rounded to whole units. */
function convert(amount, from, to) {
  const r = rates();
  const naira = Number(amount) * r[norm(from)];
  return Math.round(naira / r[norm(to)]);
}

function list() {
  const r = rates();
  return Object.entries(INFO).map(([code, i]) => ({ code, ...i, nairaPerUnit: r[code] }));
}

module.exports = { rates, convert, list, supported, norm, INFO };
