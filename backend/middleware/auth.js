const jwt = require('../services/jwt');

/**
 * Resolve a Bearer token to a normalized user object { uid, email, name, picture }.
 * The token is Karije's own HS256 JWT, issued at sign-in (magic link or
 * email + password). Returns null when no valid token is present.
 */
async function resolveUser(authHeader) {
  if (!authHeader?.startsWith('Bearer ')) return null;
  const raw = authHeader.slice(7);

  const own = jwt.verify(raw);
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
