import { Customer } from '../models/Customer.js';
import { Order } from '../models/Order.js';
import { ensureSettings } from '../models/Setting.js';
import { addDays, startOfDay } from './http.js';
import { startFlow } from './outbox.js';

// Birthday, anniversary and "order again" reminders. Only customers who said yes on WhatsApp are
// looked at, each reminder goes out once, and the workflow decides how it may be sent.

const DAY = 86400000;

// The next time this day of the year comes round.
function daysUntil(date, today, utc) {
  if (!date) return null;
  const d = new Date(date);
  if (Number.isNaN(d.getTime())) return null;
  const [month, day] = utc ? [d.getUTCMonth(), d.getUTCDate()] : [d.getMonth(), d.getDate()];
  let next = new Date(today.getFullYear(), month, day);
  if (next < today) next = new Date(today.getFullYear() + 1, month, day);
  return { days: Math.round((next - today) / DAY), year: next.getFullYear() };
}

// A birthday saved on the customer, or the day of a birthday cake they ordered before.
function occasionDay(customer, kind, today) {
  const own = daysUntil(customer[kind], today, true);
  if (own) return own;
  const past = [...(customer.occasions || [])].reverse().find((o) => o.occasion === kind && o.date && new Date(o.date) < today);
  return past ? daysUntil(past.date, today, false) : null;
}

export async function remindCustomers(now = new Date()) {
  // Between ten in the morning and seven in the evening, the shop's time.
  if (now.getHours() < 10 || now.getHours() >= 19) return 0;
  const { bot = {} } = await ensureSettings();
  if (!bot.callbackUrl || !bot.connectedAt) return 0;
  const today = startOfDay(now);
  const before = bot.reminderDaysBefore ?? 7;
  let sent = 0;
  const customers = await Customer.find({ 'marketing.consent': true, phoneKey: { $ne: null }, isDemo: { $ne: true } }).lean();
  for (const customer of customers) {
    for (const kind of ['birthday', 'anniversary']) {
      const next = occasionDay(customer, kind, today);
      if (!next || next.days > before || customer.reminded?.[kind] === next.year) continue;
      const mine = await Customer.updateOne({ _id: customer._id, [`reminded.${kind}`]: { $ne: next.year } }, { $set: { [`reminded.${kind}`]: next.year } });
      if (!mine.modifiedCount) continue;
      await startFlow(kind, { phone: customer.phone, data: { customer_name: customer.name, occasion_in_days: next.days } });
      sent += 1;
    }
    if (bot.repeatAfterDays > 0) {
      const last = await Order.findOne({ customer: customer._id, status: 'delivered' }).sort({ dueAt: -1 }).select('dueAt').lean();
      if (last && last.dueAt < addDays(today, -bot.repeatAfterDays) && String(customer.reminded?.repeat || '') !== String(last._id)) {
        const mine = await Customer.updateOne({ _id: customer._id, 'reminded.repeat': { $ne: String(last._id) } }, { $set: { 'reminded.repeat': String(last._id) } });
        if (mine.modifiedCount) {
          await startFlow('repeat', { phone: customer.phone, data: { customer_name: customer.name } });
          sent += 1;
        }
      }
    }
  }
  return sent;
}

/** A festival message, started by an admin for everybody who agreed to offers. */
export async function startFestival(text) {
  const customers = await Customer.find({ 'marketing.consent': true, phoneKey: { $ne: null }, isDemo: { $ne: true } }).select('name phone').lean();
  for (const customer of customers) await startFlow('festival', { phone: customer.phone, data: { customer_name: customer.name, offer_text: text } });
  return customers.length;
}
