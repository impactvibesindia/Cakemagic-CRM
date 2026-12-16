import mongoose from 'mongoose';
import { httpError } from './http.js';

// Helpers that turn form values into clean database values (or throw a readable 400).

export function dateValue(value, label) {
  if (value === undefined) return undefined;
  if (value === null || value === '') return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) throw httpError(400, `${label} is not a valid date.`);
  return d;
}

export function numberValue(value, label, { min = 0, max = 1e9 } = {}) {
  if (value === undefined) return undefined;
  if (value === null || value === '') return null;
  const n = Number(value);
  if (!Number.isFinite(n) || n < min || n > max) throw httpError(400, `${label} must be a number from ${min} to ${max}.`);
  return n;
}

export function idValue(value, label) {
  if (value === undefined) return undefined;
  if (value === null || value === '') return null;
  if (!mongoose.isValidObjectId(value)) throw httpError(400, `${label} is not valid.`);
  return value;
}

export function textValue(value) {
  if (value === undefined) return undefined;
  if (value === null) return '';
  return String(value).trim();
}

export function oneOf(value, list, label) {
  if (value === undefined) return undefined;
  if (!list.includes(value)) throw httpError(400, `${label} must be one of: ${list.join(', ')}.`);
  return value;
}

// Drop keys whose value is undefined so they are left untouched on update.
export function compact(obj) {
  for (const key of Object.keys(obj)) if (obj[key] === undefined) delete obj[key];
  return obj;
}
