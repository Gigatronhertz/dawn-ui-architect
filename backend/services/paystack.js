const axios = require('axios').create({ timeout: 20000 }); // never let a slow Paystack hang a request
// Put Paystack's own reason ("Invalid key", "Invalid Email Address Passed")
// in the error message, so the logs say why a call failed, not just "400".
axios.interceptors.response.use(null, (err) => {
  const why = err.response?.data?.message;
  if (why) err.message = `Paystack ${err.response.status}: ${why}`;
  return Promise.reject(err);
});

// PAYSTACK_BASE_URL is only for the local tests' stand-in.
const BASE = (process.env.PAYSTACK_BASE_URL || 'https://api.paystack.co').replace(/\/$/, '');

/** True when PAYSTACK_SECRET_KEY is configured. Use to gate the /pay endpoint gracefully. */
const available = () => !!process.env.PAYSTACK_SECRET_KEY;

function headers() {
  return { Authorization: `Bearer ${process.env.PAYSTACK_SECRET_KEY}`, 'Content-Type': 'application/json' };
}

// Verify a payment by reference — call this in the Paystack webhook/callback
async function verifyPayment(reference) {
  const res = await axios.get(`${BASE}/transaction/verify/${reference}`, { headers: headers() });
  const { status, amount, currency, metadata, authorization } = res.data.data;
  return {
    success: status === 'success',
    // Everything Karije sells is priced in naira; an amount in any other
    // currency must never be counted as that many naira.
    currency: currency || null,
    amountNGN: amount / 100,
    tripId: metadata?.trip_id,
    phone: metadata?.phone,
    // Web squad payments carry the participant. The reference alone isn't
    // enough to find them — a new one is raised each time they open a pay
    // link, so an older link's reference won't match the row.
    participantId: metadata?.participant_id,
    agentId: metadata?.agent_id,
    userId: metadata?.user_id,
    credits: Number(metadata?.credits) || 0,
    customerEmail: res.data.data.customer?.email || null,
    // Present only when the charge came off a card Paystack has marked
    // reusable — this is what recurring subscription billing charges again
    // later. A bank-transfer/USSD payment never carries one.
    authorizationCode: authorization?.reusable ? authorization.authorization_code : null,
    // What instalment auto-pay keeps: a reusable card, and how to name it to
    // the traveller ("Visa ••••4081").
    authorization: authorization?.reusable ? {
      code:    authorization.authorization_code,
      channel: authorization.channel || null,
      label:   [authorization.brand ? authorization.brand.charAt(0).toUpperCase() + authorization.brand.slice(1) : 'Card',
                authorization.last4 ? `••••${authorization.last4}` : ''].filter(Boolean).join(' '),
    } : null,
  };
}

const fmtNGN = (n) =>
  new Intl.NumberFormat('en-NG', { style: 'currency', currency: 'NGN', maximumFractionDigits: 0 }).format(n);

/**
 * Initialize a payment for a web squad member (participants table).
 * Uses a reference prefixed WEBSQ- so the webhook can identify it.
 */
async function initializeWebPayment({ tripId, participantId, email, name, amountNGN, callbackUrl, channels }) {
  const amountKobo = Math.round(amountNGN * 100);
  const reference  = `WEBSQ-${tripId.slice(0, 8)}-${participantId.slice(0, 8)}-${Date.now()}`;

  const res = await axios.post(
    `${BASE}/transaction/initialize`,
    {
      email,
      amount:       amountKobo,
      reference,
      callback_url: callbackUrl,
      currency:     'NGN',
      // Card only when this payment is meant to set up auto-pay: a transfer or
      // USSD payment leaves nothing to charge next month.
      ...(channels ? { channels } : {}),
      metadata: {
        payment_type:   'web_squad',
        participant_id: participantId,
        trip_id:        tripId,
        name:           name || null,
        custom_fields: [
          { display_name: 'Name',    variable_name: 'name',    value: name || '—' },
          { display_name: 'Trip ID', variable_name: 'trip_id', value: tripId },
        ],
      },
    },
    { headers: headers() }
  );

  return { reference, authorization_url: res.data.data.authorization_url };
}

/**
 * Mints the one-time ₦10k checkout an agency completes to start subscription
 * billing. Card-only (`channels: ['card']`) — the reusable-authorization
 * charging the monthly billing cron depends on only works reliably off a
 * card, not bank transfer/USSD. Reference prefixed PROSUB- so the shared
 * webhook (webhook.js processPayment) can route it separately from a
 * traveller's WEBSQ- trip payment.
 */
async function initializeSubscriptionSetup({ agentId, email, amountNGN, callbackUrl }) {
  const amountKobo = Math.round(amountNGN * 100);
  const reference  = `PROSUB-${agentId.slice(0, 20)}-${Date.now()}`;

  const res = await axios.post(
    `${BASE}/transaction/initialize`,
    {
      email,
      amount:       amountKobo,
      reference,
      callback_url: callbackUrl,
      currency:     'NGN',
      channels:     ['card'],
      metadata: {
        payment_type: 'pro_subscription_setup',
        agent_id:     agentId,
      },
    },
    { headers: headers() }
  );

  return { reference, authorization_url: res.data.data.authorization_url };
}

/**
 * Charges a previously-captured reusable card authorization again — no
 * redirect, no checkout page; the card is already on file. This is the one
 * call the monthly billing cron (services/subscriptionBilling.js) makes.
 */
async function chargeAuthorization({ agentId, authorizationCode, email, amountNGN }) {
  const amountKobo = Math.round(amountNGN * 100);
  const reference  = `PROSUB-${agentId.slice(0, 20)}-${Date.now()}`;

  const res = await axios.post(
    `${BASE}/transaction/charge_authorization`,
    {
      authorization_code: authorizationCode,
      email,
      amount:   amountKobo,
      reference,
      metadata: { payment_type: 'pro_subscription_recurring', agent_id: agentId },
    },
    { headers: headers() }
  );

  const { status, gateway_response } = res.data.data;
  return { success: status === 'success', reference, gatewayResponse: gateway_response };
}

/**
 * Charges a traveller's saved card for their next instalment (auto-pay).
 * WEBSQ- reference, so the webhook and processPayment credit it exactly like
 * a checkout payment; processPayment is idempotent on the reference.
 * Returns the reference and Paystack's status ("success", "failed", or a
 * pending state for an asynchronous debit).
 */
async function chargeInstalment({ tripId, participantId, authorizationCode, email, amountNGN }) {
  const reference = `WEBSQ-${tripId.slice(0, 8)}-${participantId.slice(0, 8)}-AP${Date.now()}`;
  const res = await axios.post(
    `${BASE}/transaction/charge_authorization`,
    {
      authorization_code: authorizationCode,
      email,
      amount:   Math.round(amountNGN * 100),
      reference,
      currency: 'NGN',
      metadata: { payment_type: 'web_squad', participant_id: participantId, trip_id: tripId, autopay: true },
    },
    { headers: headers() }
  );
  const { status, gateway_response } = res.data.data || {};
  return { reference, status: status || 'failed', gatewayResponse: gateway_response || null };
}

/**
 * Checkout for a one-off pack of AI trip plans. Reference prefixed AIPLAN- so
 * the shared webhook can route it.
 */
async function initializeAiCreditsPayment({ userId, email, amountNGN, credits, callbackUrl }) {
  const reference = `AIPLAN-${String(userId).slice(0, 20)}-${Date.now()}`;
  const res = await axios.post(
    `${BASE}/transaction/initialize`,
    {
      email,
      amount:       Math.round(amountNGN * 100),
      reference,
      callback_url: callbackUrl,
      currency:     'NGN',
      metadata: { payment_type: 'ai_credits', user_id: userId, credits },
    },
    { headers: headers() }
  );
  return { reference, authorization_url: res.data.data.authorization_url };
}

// ── Banks ───────────────────────────────────────────────────────────────────
// Paystack's own bank list and account-name lookup, for payout accounts: the
// name shown is the one on the account, never something typed.

let bankCache = { at: 0, banks: [] };

async function listBanks() {
  if (bankCache.banks.length && Date.now() - bankCache.at < 24 * 3600 * 1000) return bankCache.banks;
  const res = await axios.get(`${BASE}/bank`, { headers: headers(), params: { country: 'nigeria', currency: 'NGN', perPage: 200 } });
  const seen = new Set();
  const banks = (res.data?.data || [])
    .filter((b) => b.active !== false && !b.is_deleted && b.code && b.name)
    .map((b) => ({ name: String(b.name).trim(), code: String(b.code).trim() }))
    .filter((b) => !seen.has(b.code) && seen.add(b.code))
    .sort((a, b) => a.name.localeCompare(b.name));
  bankCache = { at: Date.now(), banks };
  return banks;
}

/** The name on a bank account, straight from the bank. Throws if it can't be found. */
async function resolveAccount({ bankCode, accountNumber }) {
  const res = await axios.get(`${BASE}/bank/resolve`, {
    headers: headers(), params: { account_number: accountNumber, bank_code: bankCode },
  });
  const name = res.data?.data?.account_name;
  if (!name) throw new Error('That account could not be found.');
  return { accountName: String(name).trim(), accountNumber: String(res.data.data.account_number || accountNumber) };
}

/**
 * Checkout for a friend-trip organiser's fee (the Reminders option).
 * Reference prefixed TRIPFEE- so the shared webhook can route it.
 */
async function initializeTripFee({ tripId, email, amountNGN, callbackUrl }) {
  const reference = `TRIPFEE-${tripId.slice(0, 8)}-${Date.now()}`;
  const res = await axios.post(
    `${BASE}/transaction/initialize`,
    {
      email,
      amount:       Math.round(amountNGN * 100),
      reference,
      callback_url: callbackUrl,
      currency:     'NGN',
      metadata: { payment_type: 'trip_fee', trip_id: tripId },
    },
    { headers: headers() }
  );
  return { reference, authorization_url: res.data.data.authorization_url };
}

/**
 * Checkout for an instant booking (Book now). The reference is made by the
 * caller and starts with BOOK-, so the shared webhook can route it.
 */
async function initializeBooking({ reference, email, amountNGN, bookingId, callbackUrl }) {
  const res = await axios.post(
    `${BASE}/transaction/initialize`,
    {
      email,
      amount:       Math.round(amountNGN * 100),
      reference,
      callback_url: callbackUrl,
      currency:     'NGN',
      metadata: { payment_type: 'booking', booking_id: bookingId },
    },
    { headers: headers() }
  );
  return { reference, authorization_url: res.data.data.authorization_url };
}

/**
 * Send money back to the card or account a payment came from. amountNGN
 * omitted refunds the whole transaction. Paystack may process it later; a
 * refund it accepted counts as done here.
 */
async function refund({ reference, amountNGN }) {
  const body = { transaction: reference };
  if (amountNGN) body.amount = Math.round(amountNGN * 100);
  const res = await axios.post(`${BASE}/refund`, body, { headers: headers() });
  if (!res.data?.status) throw new Error(res.data?.message || 'Paystack did not accept the refund.');
  return { status: res.data.data?.status || 'pending' };
}

module.exports = {
  refund,
  listBanks, resolveAccount, initializeTripFee, initializeBooking,
  available, initializeAiCreditsPayment, initializeWebPayment, verifyPayment, fmtNGN,
  initializeSubscriptionSetup, chargeAuthorization, chargeInstalment,
};
