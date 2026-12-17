import mongoose from 'mongoose';

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export const httpError = (status, message) => new HttpError(status, message);

// Copy only the listed keys that were actually sent.
export function pick(source, keys) {
  const out = {};
  if (!source || typeof source !== 'object') return out;
  for (const key of keys) {
    if (Object.prototype.hasOwnProperty.call(source, key)) out[key] = source[key];
  }
  return out;
}

export function escapeRegex(text) {
  return String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function searchRegex(q) {
  const text = String(q || '').trim().slice(0, 80);
  return text ? new RegExp(escapeRegex(text), 'i') : null;
}

export function assertId(id, what = 'record') {
  if (!mongoose.isValidObjectId(id)) throw httpError(404, `That ${what} was not found.`);
  return id;
}

// A date without a time: midday of that day, so it stays on the same day.
export function noonOf(value) {
  const d = value ? new Date(value) : null;
  return d && !Number.isNaN(d.getTime()) ? new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 12) : null;
}

// Last 10 digits of a phone number, used to match the same person across leads and customers.
export function phoneKey(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  return digits.length >= 6 ? digits.slice(-10) : undefined;
}

// The number with its country code, as WhatsApp needs it: 98765 43210 and 098765 43210 are 919876543210.
export function fullPhone(phone, countryCode = '91') {
  const said = String(phone || '').trim();
  const digits = said.replace(/\D/g, '').replace(/^0+/, '');
  return said.startsWith('+') || digits.length > 10 || digits.length < 6 ? digits : `${countryCode}${digits}`;
}

export function toDate(value) {
  if (value === null || value === '') return null;
  if (value === undefined) return undefined;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? undefined : d;
}

export function startOfDay(date = new Date()) {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  return d;
}

export function addDays(date, days) {
  const d = new Date(date);
  d.setDate(d.getDate() + days);
  return d;
}

export function errorHandler(err, req, res, _next) {
  if (err instanceof HttpError) {
    return res.status(err.status).json({ error: err.message, ...(err.existingId ? { existingId: err.existingId } : {}) });
  }
  if (err?.type === 'entity.parse.failed') return res.status(400).json({ error: 'The request body is not valid JSON.' });
  if (err?.type === 'entity.too.large') return res.status(413).json({ error: 'That request is too large.' });
  if (err instanceof mongoose.Error.ValidationError) {
    const first = Object.values(err.errors)[0];
    return res.status(400).json({ error: first?.message || 'Some fields are not valid.' });
  }
  if (err instanceof mongoose.Error.CastError) {
    return res.status(400).json({ error: `"${err.path}" has a value that is not valid.` });
  }
  if (err?.code === 11000) {
    const field = Object.keys(err.keyPattern || {})[0] || 'value';
    return res.status(409).json({ error: `That ${field} is already in use.` });
  }
  console.error(err);
  res.status(500).json({ error: 'Something went wrong on the server. Please try again.' });
}
