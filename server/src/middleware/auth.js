import { config } from '../config.js';
import { httpError } from '../lib/http.js';
import { signToken, verifyToken } from '../lib/security.js';
import { User } from '../models/User.js';

function readCookie(req, name) {
  const header = req.headers.cookie;
  if (!header) return null;
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index === -1) continue;
    if (part.slice(0, index).trim() === name) return decodeURIComponent(part.slice(index + 1).trim());
  }
  return null;
}

function cookieAttributes(maxAgeSeconds) {
  const parts = ['Path=/', 'HttpOnly', 'SameSite=Lax', `Max-Age=${maxAgeSeconds}`];
  if (config.isProd) parts.push('Secure');
  return parts.join('; ');
}

export function setSessionCookie(res, user) {
  const ttl = config.sessionDays * 24 * 60 * 60;
  const token = signToken({ uid: String(user._id), v: user.tokenVersion }, config.authSecret, ttl);
  res.append('Set-Cookie', `${config.cookieName}=${encodeURIComponent(token)}; ${cookieAttributes(ttl)}`);
}

export function clearSessionCookie(res) {
  res.append('Set-Cookie', `${config.cookieName}=; ${cookieAttributes(0)}`);
}

export async function requireAuth(req, res, next) {
  const payload = verifyToken(readCookie(req, config.cookieName), config.authSecret);
  if (!payload) throw httpError(401, 'Please log in again.');
  const user = await User.findById(payload.uid);
  if (!user || !user.active || user.tokenVersion !== payload.v) {
    clearSessionCookie(res);
    throw httpError(401, 'Please log in again.');
  }
  req.user = user;
  next();
}

export function requireAdmin(req, res, next) {
  if (req.user?.role !== 'admin') throw httpError(403, 'Only an admin can do this.');
  next();
}

// Every change from the app carries this header. Browsers will not add it to a request
// another website sends, which blocks cross-site form tricks against the login cookie.
export function requireAppHeader(req, res, next) {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return next();
  if (req.get('X-Requested-With') !== 'CakeMagic') throw httpError(403, 'This request was not sent by the app.');
  next();
}
