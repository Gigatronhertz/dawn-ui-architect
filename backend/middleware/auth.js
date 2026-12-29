const jwt = require('../services/jwt');
const db = require('../db/client');

/** True when admin deleted this account after the token was issued. */
async function deletedSince(uid, iat) {
  if (!uid) return false;
  try {
    const row = await db.raw('SELECT deleted_at FROM deleted_accounts WHERE user_id = ?', [uid]);
    return !!row && Number(iat || 0) <= Number(row.deleted_at);
  } catch (_) { return false; }
}

/**
 * Resolve a Bearer token to a normalized user object { uid, email, name, picture }.
 * The token is Karije's own HS256 JWT, issued at sign-in (magic link or
 * email + password). Returns null when no valid token is present.
 */
async function resolveUser(authHeader) {
  if (!authHeader?.startsWith('Bearer ')) return null;
  const raw = authHeader.slice(7);

  const own = jwt.verify(raw);
  if (own && await deletedSince(own.uid, own.iat)) return null;
  if (own) {
    return { uid: own.uid, email: own.email, name: own.name || null, picture: own.picture || null };
  }
  return null;
}

/**
 * Attaches req.user if a valid Bearer token is present.
 * Never rejects — sets req.user = null on failure.
 */
async function optionalAuth(req, _res, next) {
  req.user = await resolveUser(req.headers.authorization);
  next();
}

/**
 * Same as optionalAuth but returns 401 if no valid token is found.
 */
async function requireAuth(req, res, next) {
  req.user = await resolveUser(req.headers.authorization);
  if (!req.user) return res.status(401).json({ error: 'Authentication required.' });
  next();
}

module.exports = { optionalAuth, requireAuth };
