import { kgLabel } from './cakeOptions.js';
import { SHAPES } from './constants.js';

const DAY = 24 * 60 * 60 * 1000;

export function money(value, currency = '₹') {
  const n = Number(value) || 0;
  const text = n.toLocaleString('en-IN', { maximumFractionDigits: n % 1 ? 2 : 0 });
  return `${currency}${text}`;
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

export function daysFromToday(date) {
  return Math.round((startOfDay(date) - startOfDay()) / DAY);
}

export function sameDay(a, b) {
  return startOfDay(a).getTime() === startOfDay(b).getTime();
}

export function formatTime(date) {
  return new Date(date).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
}

export function formatDate(date, { weekday = false, year } = {}) {
  if (!date) return '';
  const d = new Date(date);
  const showYear = year ?? d.getFullYear() !== new Date().getFullYear();
  return d.toLocaleDateString('en-IN', {
    weekday: weekday ? 'short' : undefined,
    day: 'numeric',
    month: 'short',
    year: showYear ? 'numeric' : undefined,
  });
}

// Birthdays, anniversaries, event and follow-up dates are saved as midnight UTC.
export function formatDay(date, options = {}) {
  if (!date) return '';
  const d = new Date(date);
  return formatDate(new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()), options);
}

export function dayFromUtc(date) {
  if (!date) return null;
  const d = new Date(date);
  return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}

export function relativeDay(date) {
  const diff = daysFromToday(date);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Tomorrow';
  if (diff === -1) return 'Yesterday';
  if (diff > 1 && diff < 7) return new Date(date).toLocaleDateString('en-IN', { weekday: 'long' });
  if (diff < 0) return `${-diff} days ago`;
  return formatDate(date);
}

export function dueLabel(date) {
  return `${relativeDay(date)} · ${formatTime(date)}`;
}

export function timeAgo(date) {
  const seconds = Math.round((Date.now() - new Date(date).getTime()) / 1000);
  if (seconds < 60) return 'just now';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} hr ago`;
  const days = Math.round(hours / 24);
  if (days < 30) return `${days} day${days === 1 ? '' : 's'} ago`;
  return formatDate(date);
}

// Value for <input type="date"> from a date-only field (stored at midnight UTC).
export function dateInput(date) {
  if (!date) return '';
  return new Date(date).toISOString().slice(0, 10);
}

// Value for <input type="date"> / <input type="time"> from a real moment in local time.
export function localDateInput(date) {
  if (!date) return '';
  const d = new Date(date);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function localTimeInput(date) {
  if (!date) return '';
  const d = new Date(date);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function combineLocal(dateText, timeText) {
  if (!dateText) return null;
  const [y, m, d] = dateText.split('-').map(Number);
  const [hh, mm] = (timeText || '12:00').split(':').map(Number);
  return new Date(y, m - 1, d, hh || 0, mm || 0);
}

export function initials(name = '') {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}

export function phoneDigits(phone, countryCode = '91') {
  const digits = String(phone || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length === 10) return `${countryCode}${digits}`;
  if (digits.length === 11 && digits.startsWith('0')) return `${countryCode}${digits.slice(1)}`;
  return digits;
}

export function whatsappLink(phone, countryCode, text) {
  const digits = phoneDigits(phone, countryCode);
  if (!digits) return null;
  return `https://wa.me/${digits}${text ? `?text=${encodeURIComponent(text)}` : ''}`;
}

export function telLink(phone) {
  const cleaned = String(phone || '').replace(/[^\d+]/g, '');
  return cleaned ? `tel:${cleaned}` : null;
}

export function itemSummary(item) {
  const bits = [];
  if (item.weightKg) bits.push(kgLabel(item.weightKg));
  // "Butterscotch (500 g)" already says the flavour.
  if (item.flavour && !item.name.toLowerCase().includes(item.flavour.toLowerCase())) bits.push(item.flavour);
  if (item.eggless) bits.push('eggless');
  return `${item.name}${bits.length ? ` (${bits.join(', ')})` : ''}${item.quantity > 1 ? ` × ${item.quantity}` : ''}`;
}

/** Everything that was picked for a cake, as [name, value] pairs: for the order page and the kitchen ticket. */
export function itemSpecs(item) {
  const shape = `${SHAPES[item.shape] || ''}${item.shapeNote ? `: ${item.shapeNote}` : ''}`;
  // Small sweets are saved with the usual round shape too; it says nothing about them.
  const cake = Boolean(item.weightKg || item.flavour || item.cakeType || item.cakeCategory);
  return [
    ['Flavour', item.flavour],
    ['Weight', item.weightKg ? kgLabel(item.weightKg) : ''],
    ['Egg or eggless', item.eggless ? 'Eggless' : cake ? 'With egg' : ''],
    ['Cake type', item.cakeType],
    ['Category', item.cakeCategory],
    ['Shape', cake || item.shape !== 'round' ? shape : ''],
    ['Tiers', item.tiers > 1 ? String(item.tiers) : ''],
  ].filter(([, value]) => value);
}

export function pluralize(count, word, plural = `${word}s`) {
  return `${count} ${count === 1 ? word : plural}`;
}

export function greeting() {
  const h = new Date().getHours();
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
}
