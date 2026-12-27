require('./utils/logger'); // must be first — patches console.* before any other require
// Load the backend's own .env explicitly. Plain config() reads from the working
// directory, so starting the server from the repo root silently skipped
// backend/.env entirely — which is why API keys appeared set but never reached
// the process. Values already in the environment still win.
require('dotenv').config({ path: require('path').join(__dirname, '.env') });
require('dotenv').config();
const express = require('express');
const db = require('./db/client');
const webhookRouter    = require('./webhook');
const apiRouter        = require('./routes/api');
const { router: magicRouter }  = require('./routes/magicAuth');
const { router: emailRouter }  = require('./routes/emailAuth');
const { router: adminRouter }  = require('./routes/adminRoutes');
const payments = require('./routes/payments');

if (process.env.NODE_ENV === 'production' && !process.env.JWT_SECRET) {
  console.error('[startup] JWT_SECRET is not set — sign-in is DISABLED until it is. Add it in the host\'s environment settings.');
}

// A key pasted with a stray space, newline or quotes makes Paystack answer
// 401 to everything. Clean it once, here, before anything reads it, and say
// (without printing it) when it doesn't look like a secret key.
if (process.env.PAYSTACK_SECRET_KEY) {
  const key = process.env.PAYSTACK_SECRET_KEY.trim().replace(/^["']|["']$/g, '').trim();
  process.env.PAYSTACK_SECRET_KEY = key;
  if (!/^sk_(live|test)_\w+$/.test(key)) {
    console.error(`[startup] PAYSTACK_SECRET_KEY doesn't look like a Paystack secret key (starts "${key.slice(0, 3)}…", ${key.length} chars). It should start sk_live_ — the public key (pk_) won't work.`);
  } else {
    console.log(`[startup] Paystack: ${key.startsWith('sk_live_') ? 'LIVE' : 'TEST'} secret key loaded`);
  }
}

const app = express();
const PORT = process.env.PORT || 3000;

// Render sits one proxy in front of us; trust it so req.ip is the caller's
// address (used by the rate limits), not the proxy's.
app.set('trust proxy', 1);

// CORS — open to all origins by default (public API); lock down via FRONTEND_ORIGIN if needed
app.use((req, res, next) => {
  const origin = req.headers.origin || '*';
  res.setHeader('Access-Control-Allow-Origin', origin);
  res.setHeader('Vary', 'Origin');
  // PATCH was missing here — the preflight advertised it as disallowed, so
  // the browser silently refused to ever send the real request for any
  // PATCH route (the "Listed on Karije" toggle and the trip-completion
  // toggle both use PATCH /api/pro/trips/:tripId). curl ignores CORS
  // entirely, which is exactly why this tested fine from the command line
  // while failing every time from an actual browser.
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization,X-Admin-Key,X-Owner-Key,X-Participant');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

// Parse JSON bodies — capture raw body on the way through so the Paystack
// webhook handler can verify the HMAC signature against the exact bytes sent.
app.use(express.json({
  verify: (req, _res, buf) => { req.rawBody = buf.toString('utf8'); },
}));

// Request logger
app.use((req, res, next) => {
  console.log(`[${new Date().toISOString()}] ${req.method} ${req.path} — origin: ${req.headers.origin || 'none'}`);
  next();
});

// Health check
app.get('/', (req, res) => res.json({ status: 'ok', service: 'Karije backend' }));

// REST API (web form flow)
// Community: open plans, feed, map, the wall, rooms and chat.
app.use('/api/community', require('./routes/community'));
app.use('/api', require('./routes/tripTools').router);
app.use('/api', require('./routes/organisers'));
app.use('/api', payments.api);
app.use('/api', apiRouter);

// Auth routes — Google OAuth + magic links + email/password
app.use('/auth', magicRouter);
app.use('/auth', emailRouter);

// Admin routes — key-protected CRUD for curated experiences
app.use('/admin', adminRouter);

// Payment routes (Paystack webhook/confirm, the /pay redirect)
app.use('/', webhookRouter);

// Unhandled errors don't crash the process
process.on('uncaughtException', (err) => console.error('[uncaught]', err.message));
process.on('unhandledRejection', (err) => console.error('[unhandled]', err?.message || err));

db.ready.then(() => {
  app.listen(PORT, () => {
    console.log(`\n🚀 Karije backend running on port ${PORT}`);

    // Chase unpaid squad members. Set REMINDERS=off to silence it in a shell
    // where you don't want real messages going out.
    if (process.env.REMINDERS !== 'off') {
      require('./services/reminders').start();
      require('./services/installmentReminders').start();
      // Pro billing is a premium feature — no agency is charged while it's locked.
      // Organisers no longer pay a monthly subscription: Karije keeps a fee
      // from each payout instead (services/fees.js). The monthly charge only
      // runs if someone deliberately turns it back on.
      if (process.env.PRO_SUBSCRIPTION === 'on' && !require('./services/premium').LOCKED) require('./services/subscriptionBilling').start();
      else console.log('[subscriptionBilling] off: organisers pay a fee per payout, not a subscription');
    }
  });
});
