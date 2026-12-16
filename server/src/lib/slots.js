import { Order } from '../models/Order.js';
import { ensureSettings } from '../models/Setting.js';
import { Store } from '../models/Store.js';
import { addDays, startOfDay } from './http.js';

// Stores, days, times and delivery areas: everything Vera offers a customer comes from the CRM's own
// settings and the orders already taken, never from fixed text in the bot.

const pad = (n) => String(n).padStart(2, '0');
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export const dayKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const clock = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
export const niceTime = (text) => {
  const [h, m] = String(text).split(':').map(Number);
  return `${h % 12 || 12}:${pad(m)} ${h < 12 ? 'AM' : 'PM'}`;
};
export const niceDay = (d) => `${DAYS[d.getDay()]}, ${d.getDate()} ${MONTHS[d.getMonth()]}`;
export const niceDate = (d) => `${DAYS[d.getDay()]}, ${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
const at = (day, time) => new Date(`${day}T${time}:00`);
const validDay = (value) => /^\d{4}-\d{2}-\d{2}$/.test(String(value || '')) && !Number.isNaN(at(value, '00:00').getTime());
const validTime = (value) => /^([01]\d|2[0-3]):[0-5]\d$/.test(String(value || ''));

export const activeStores = () => Store.find({ active: true }).sort({ sortOrder: 1, createdAt: 1 }).lean();

export function storeHours(store) {
  const days = [...new Set(store.days?.length ? store.days : [0, 1, 2, 3, 4, 5, 6])].sort();
  const open = `${niceTime(store.opensAt)} to ${niceTime(store.closesAt)}`;
  return days.length === 7 ? `${open}, all days` : `${open}, ${days.map((d) => DAY_NAMES[d]).join(', ')}`;
}

// Deliveries leave from the main store, so its hours apply to them.
async function storeFor(id) {
  if (id) {
    const store = await Store.findOne({ _id: id, active: true }).lean().catch(() => null);
    if (store) return store;
  }
  return (await activeStores())[0] || null;
}

const opensOn = (store, day) => {
  const date = at(day, '12:00');
  return (store.days?.length ? store.days : [0, 1, 2, 3, 4, 5, 6]).includes(date.getDay()) && !(store.closedDates || []).includes(day);
};

async function rules() {
  const s = await ensureSettings();
  return {
    earliest: Date.now() + (s.website?.leadTimeHours ?? 4) * 3600000,
    leadTimeHours: s.website?.leadTimeHours ?? 4,
    slotMinutes: s.bot?.slotMinutes || 120,
    maxPerSlot: s.bot?.maxPerSlot || 0,
    perDay: s.dailyCapacity || 0,
  };
}

// How many orders each day already has, and each time of one day.
async function taken(from, to) {
  const orders = await Order.find({ dueAt: { $gte: from, $lt: to }, status: { $ne: 'cancelled' } }).select('dueAt').lean();
  const days = new Map();
  for (const order of orders) days.set(dayKey(order.dueAt), (days.get(dayKey(order.dueAt)) || 0) + 1);
  return { orders, days };
}

function freeTimes(store, day, rule, orders) {
  if (!store || !opensOn(store, day)) return [];
  const out = [];
  const close = at(day, store.closesAt).getTime();
  for (let t = at(day, store.opensAt).getTime(); t < close; t += rule.slotMinutes * 60000) {
    if (t < rule.earliest) continue;
    const busy = orders.filter((o) => o.dueAt.getTime() >= t && o.dueAt.getTime() < t + rule.slotMinutes * 60000).length;
    if (rule.maxPerSlot && busy >= rule.maxPerSlot) continue;
    out.push(clock(new Date(t)));
  }
  return out;
}

/** The next days a cake can be ready, up to nine (a WhatsApp list holds ten rows). */
export async function dateOptions({ store: storeId } = {}, count = 9) {
  const [store, rule] = await Promise.all([storeFor(storeId), rules()]);
  const today = startOfDay();
  const { orders, days } = await taken(today, addDays(today, 61));
  const out = [];
  for (let i = 0; i <= 60 && out.length < count; i++) {
    const date = addDays(today, i);
    const day = dayKey(date);
    if (rule.perDay && (days.get(day) || 0) >= rule.perDay) continue;
    if (!freeTimes(store, day, rule, orders).length) continue;
    out.push({ id: day, title: i === 0 ? `Today, ${date.getDate()} ${MONTHS[date.getMonth()]}` : i === 1 ? `Tomorrow, ${date.getDate()} ${MONTHS[date.getMonth()]}` : niceDay(date) });
  }
  return out;
}

export async function timeOptions({ date, store: storeId } = {}) {
  if (!validDay(date)) return [];
  const [store, rule] = await Promise.all([storeFor(storeId), rules()]);
  const { orders } = await taken(at(date, '00:00'), addDays(at(date, '00:00'), 1));
  return freeTimes(store, date, rule, orders).map((time) => ({ id: time.replace(':', ''), title: niceTime(time), value: time }));
}

/** Is this day and time possible? { ok, dueAt, problem, alternatives } */
export async function checkSlot({ date, time, store: storeId }) {
  const [store, rule] = await Promise.all([storeFor(storeId), rules()]);
  if (!store) return { ok: false, problem: 'No store is open for orders right now.', alternatives: '' };
  const fail = async (problem) => {
    const options = validDay(date) ? await timeOptions({ date, store: store._id }) : [];
    const days = options.length ? [] : await dateOptions({ store: store._id }, 4);
    return {
      ok: false,
      problem,
      alternatives: options.length ? `Free times on that day: ${options.slice(0, 6).map((o) => o.title).join(', ')}.` : days.length ? `The next free days are ${days.map((d) => d.title).join(', ')}.` : '',
    };
  };
  if (!validDay(date)) return fail('That date is not clear.');
  if (!validTime(time)) return fail('That time is not clear.');
  const dueAt = at(date, time);
  if (dueAt.getTime() < Date.now()) return fail('That time has already passed.');
  if (dueAt.getTime() < rule.earliest) return fail(`We need at least ${rule.leadTimeHours} hours to bake a cake.`);
  if (dueAt.getTime() > addDays(new Date(), 180).getTime()) return fail('We take orders up to 6 months ahead.');
  if (!opensOn(store, date)) return fail(`${store.name} is closed on that day.`);
  if (time < store.opensAt || time > store.closesAt) return fail(`${store.name} is open from ${niceTime(store.opensAt)} to ${niceTime(store.closesAt)}.`);
  const { orders, days } = await taken(at(date, '00:00'), addDays(at(date, '00:00'), 1));
  if (rule.perDay && (days.get(date) || 0) >= rule.perDay) return fail('We are fully booked on that day.');
  if (rule.maxPerSlot) {
    const size = rule.slotMinutes * 60000;
    const start = dueAt.getTime() - ((dueAt.getTime() - at(date, store.opensAt).getTime()) % size);
    if (orders.filter((o) => o.dueAt.getTime() >= start && o.dueAt.getTime() < start + size).length >= rule.maxPerSlot) return fail('That time is fully booked.');
  }
  return { ok: true, dueAt, store };
}

// "17.4401,78.3489", a WhatsApp location, or a Google Maps link that carries the place's position.
export function parseLocation(value) {
  if (value && typeof value === 'object' && Number.isFinite(Number(value.latitude ?? value.lat)) && Number.isFinite(Number(value.longitude ?? value.lng))) {
    return { lat: Number(value.latitude ?? value.lat), lng: Number(value.longitude ?? value.lng), text: String(value.text || '').slice(0, 500) };
  }
  const text = String(value?.text ?? value ?? '').trim();
  if (!text) return null;
  const hit =
    text.match(/!3d(-?\d{1,2}\.\d+)!4d(-?\d{1,3}\.\d+)/) ||
    text.match(/@(-?\d{1,2}\.\d+),(-?\d{1,3}\.\d+)/) ||
    text.match(/[?&](?:q|query|ll|destination)=(-?\d{1,2}\.\d+)(?:,|%2C)\s*(-?\d{1,3}\.\d+)/i) ||
    text.match(/(-?\d{1,2}\.\d{3,}),\s*(-?\d{1,3}\.\d{3,})/);
  return { ...(hit ? { lat: Number(hit[1]), lng: Number(hit[2]) } : {}), text: text.slice(0, 500) };
}

export const mapsLink = (place, address) =>
  place?.lat !== undefined && place?.lng !== undefined
    ? `https://www.google.com/maps/search/?api=1&query=${place.lat},${place.lng}`
    : /^https?:\/\//i.test(place?.text || '')
      ? place.text.split(/\s/)[0]
      : address
        ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`
        : '';

const km = (a, b) => {
  const rad = (d) => (d * Math.PI) / 180;
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
};

/** Do we deliver here? { ok, problem, note }. What the settings cannot decide is left to the salesperson. */
export async function checkArea({ address, location }) {
  const s = await ensureSettings();
  if (s.website?.deliveryEnabled === false) return { ok: false, problem: 'Home delivery is not available right now.' };
  const mode = s.bot?.deliveryMode || 'all';
  if (String(address || '').trim().length < 8) return { ok: false, problem: 'Please share the full address with house number, street and area.' };
  if (mode === 'pincode' && s.bot?.pincodes?.length) {
    const pin = `${address} ${location?.text || ''}`.match(/\b[1-9]\d{2}\s?\d{3}\b/);
    if (!pin) return { ok: false, problem: 'Please include the 6-digit PIN code in the address.' };
    const code = pin[0].replace(/\s/g, '');
    return s.bot.pincodes.includes(code) ? { ok: true, note: `PIN code ${code}` } : { ok: false, problem: `We do not deliver to PIN code ${code} yet.` };
  }
  if (mode === 'radius') {
    const bases = (await activeStores()).filter((store) => Number.isFinite(store.lat) && Number.isFinite(store.lng));
    if (bases.length && location?.lat !== undefined) {
      const distance = Math.min(...bases.map((store) => km(store, location)));
      return distance <= (s.bot.radiusKm || 10)
        ? { ok: true, note: `${distance.toFixed(1)} km from the store` }
        : { ok: false, problem: `That address is ${distance.toFixed(1)} km away. We deliver within ${s.bot.radiusKm} km.` };
    }
    return { ok: true, note: 'Distance not known: check the delivery area before quoting.' };
  }
  return { ok: true, note: '' };
}
