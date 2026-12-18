import crypto from 'node:crypto';
import { config } from '../config.js';
import { Lead } from '../models/Lead.js';
import { Outbox } from '../models/BotLink.js';
import { Order } from '../models/Order.js';
import { ensureSettings, Setting } from '../models/Setting.js';
import { fullPhone } from './http.js';
import { broadcast } from './live.js';

// Every request between the CRM and the WhatsApp platform is signed with the shared key:
// HMAC-SHA256 over "<time>.<METHOD>.<path>.<body>", and refused when it is older than 5 minutes.
export const signature = (key, time, method, path, body) =>
  `sha256=${crypto.createHmac('sha256', key).update(`${time}.${method}.${path}.${body}`).digest('hex')}`;

const local = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/;
export function assertAddress(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error('The address is not a full link.');
  }
  if (url.protocol !== 'https:' && !(local.test(value) && !config.isProd)) throw new Error('The address must start with https://');
  if (url.username || url.password) throw new Error('The address must not carry a user name or password.');
  return url;
}

export async function sendSigned(target, { key, method = 'POST', body, timeoutMs = 12000 }) {
  const url = assertAddress(target);
  const text = body === undefined ? '' : JSON.stringify(body);
  const time = String(Date.now());
  const res = await fetch(url, {
    method,
    redirect: 'error',
    headers: {
      'Content-Type': 'application/json',
      'X-CakeMagic-Time': time,
      'X-CakeMagic-Signature': signature(key, time, method, url.pathname + url.search, text),
    },
    body: method === 'GET' ? undefined : text,
    signal: AbortSignal.timeout(timeoutMs),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.message || data?.error || `The WhatsApp platform answered ${res.status}.`);
  return data;
}

/** Queues "this changed" for the WhatsApp workflow. Only leads that came through the bot have one. */
export async function queueUpdate({ lead, order, reached = [], data }) {
  const id = lead?._id || lead;
  const found = id ? await Lead.findById(id).select('bot phone').lean() : null;
  const phone = found?.phone || order?.phone;
  const start = data?.start;
  if (!found?.bot?.linked && !start) return;
  if (start) {
    await Outbox.create({ lead: id, order: order?._id || order, phone, reached, data });
  } else {
    // Several changes in the same moment go out as one message.
    await Outbox.updateOne(
      { event: 'crm.changed', lead: id || null, order: order?._id || order || null, status: 'pending', attempts: 0 },
      { $addToSet: { reached: { $each: reached } }, $setOnInsert: { phone, nextAt: new Date() }, ...(data ? { $set: { data } } : {}) },
      { upsert: true }
    );
  }
  setTimeout(() => void deliver(), 40);
}

/** Asks the WhatsApp platform to begin the workflow at a marked step, for example a birthday reminder. */
export async function startFlow(start, { phone, lead, order, data = {} }) {
  if (!phone) return;
  await Outbox.create({ lead, order, phone, reached: [], data: { ...data, start } });
  setTimeout(() => void deliver(), 40);
}

/** Sends an order to its customer (lib/orderMessage.js has the words). */
export async function queueOrderMessage(order, data) {
  // Sent again while an earlier one still waits: only the new one goes.
  await Outbox.deleteMany({ order: order._id, event: 'order.placed', status: 'pending' });
  await Order.updateOne({ _id: order._id }, { $set: { whatsapp: { state: 'waiting', at: new Date() } } });
  await Outbox.create({ order: order._id, lead: order.lead, phone: order.phone, event: 'order.placed', reached: [], data });
  setTimeout(() => void deliver(), 40);
}

/** Keeps how that message went on the order, where the team sees it. */
export async function noteOrderMessage(id, { state, note, message, mediaNote } = {}) {
  const whatsapp = { state, at: new Date(), ...(note ? { note: String(note).slice(0, 300) } : {}), ...(message ? { message: String(message).slice(0, 40) } : {}) };
  if (mediaNote) whatsapp.mediaNote = String(mediaNote).slice(0, 300);
  await Order.updateOne({ _id: id }, { $set: { whatsapp } });
  broadcast('order', { id: String(id), reached: [] });
}
const ORDER_MESSAGE_HOURS = 6; // later than this the message would only confuse

/** A deleted lead: its workflow has to stop. */
export async function announceRemoved(lead) {
  if (lead.bot?.linked) await Outbox.create({ lead: lead._id, phone: lead.phone, reached: ['lead_removed'] });
  setTimeout(() => void deliver(), 40);
}

let running = false;
let again = false;

/** Sends what is waiting. A failed message is tried again: 5 s, 20 s, 1 min, 5 min, then every 15 min. */
export async function deliver() {
  if (running) {
    again = true;
    return;
  }
  running = true;
  try {
    const settings = await ensureSettings({ secrets: true });
    const target = settings.bot?.callbackUrl;
    if (!target || !settings.bot?.connectedAt) return;
    for (let round = 0; round < 50; round++) {
      const item = await Outbox.findOneAndUpdate(
        { status: 'pending', nextAt: { $lte: new Date() } },
        { $inc: { attempts: 1 }, $set: { nextAt: new Date(Date.now() + 60000) } },
        { sort: { createdAt: 1 }, returnDocument: 'after' }
      );
      if (!item) break;
      const placed = item.event === 'order.placed';
      if (placed && Date.now() - item.createdAt > ORDER_MESSAGE_HOURS * 3600000) {
        await Outbox.updateOne({ _id: item._id }, { $set: { status: 'failed' } });
        await noteOrderMessage(item.order, { state: 'not_sent', note: 'WhatsApp could not be reached.' });
        continue;
      }
      try {
        const answer = await sendSigned(target, {
          key: settings.botKey,
          // This one waits until WhatsApp has taken the message.
          ...(placed ? { timeoutMs: 25000 } : {}),
          body: {
            id: String(item._id),
            event: item.event,
            lead: item.lead ? String(item.lead) : '',
            order: item.order ? String(item.order) : '',
            phone: fullPhone(item.phone, settings.countryCode),
            reached: item.reached,
            data: item.data || {},
          },
        });
        item.status = 'sent';
        item.sentAt = new Date();
        item.lastError = undefined;
        if (placed) {
          await noteOrderMessage(item.order, answer?.notice || { state: 'not_sent', note: 'The WhatsApp app has to be updated before it can send orders.' });
          if (answer?.notice && answer.notice.ready !== settings.bot.orderMessagesReady) await Setting.updateOne({ _id: 'bakery' }, { $set: { 'bot.orderMessagesReady': Boolean(answer.notice.ready) } });
        }
        if (settings.bot.lastError) await Setting.updateOne({ _id: 'bakery' }, { $unset: { 'bot.lastError': 1 } });
      } catch (err) {
        const waits = [5, 20, 60, 300];
        item.lastError = String(err.message || err).slice(0, 300);
        if (item.attempts >= 100) item.status = 'failed';
        item.nextAt = new Date(Date.now() + (waits[item.attempts - 1] || 900) * 1000);
        await Setting.updateOne({ _id: 'bakery' }, { $set: { 'bot.lastError': item.lastError } });
      }
      await item.save();
    }
  } catch (err) {
    console.error(`[whatsapp] updates could not be sent: ${err.message}`);
  } finally {
    running = false;
    if (again) {
      again = false;
      setTimeout(() => void deliver(), 40);
    }
  }
}
