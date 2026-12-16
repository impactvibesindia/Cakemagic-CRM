import { config } from '../config.js';
import { httpError } from './http.js';
import { signToken, verifyToken } from './security.js';
import { WebAccount } from '../models/WebAccount.js';

// Website customers log in with a bearer token, not the CRM cookie, so the website can live on
// another domain. A separate secret means a customer token can never pass as a staff session.
const SECRET = `${config.authSecret}:website-customer`;
const TTL_SECONDS = 60 * 24 * 60 * 60; // 60 days

export function customerToken(account) {
  return signToken({ aid: String(account._id), v: account.tokenVersion || 0 }, SECRET, TTL_SECONDS);
}

function bearer(req) {
  const header = req.get('Authorization') || '';
  return header.startsWith('Bearer ') ? header.slice(7).trim() : null;
}

// The logged-in account, or null when there is no valid token.
export async function optionalAccount(req) {
  const payload = verifyToken(bearer(req), SECRET);
  if (!payload?.aid) return null;
  const account = await WebAccount.findById(payload.aid);
  if (!account || !account.active || (account.tokenVersion || 0) !== payload.v) return null;
  return account;
}

export async function requireAccount(req, res, next) {
  const account = await optionalAccount(req);
  if (!account) throw httpError(401, 'Please log in again.');
  req.account = account;
  next();
}

export function accountView(account) {
  return {
    id: String(account._id),
    name: account.name,
    phone: account.phone,
    email: account.email || '',
    addresses: (account.addresses || []).map((a) => ({ id: String(a._id), label: a.label || 'Home', line: a.line })),
    createdAt: account.createdAt,
  };
}
