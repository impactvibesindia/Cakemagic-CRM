import { DEPARTMENTS, LEAD_SOURCES, LEAD_STAGES, OCCASIONS, OPEN_LEAD_STATUSES, ORDER_TYPES, PRIORITIES, RATINGS } from '../constants.js';
import { Category } from '../models/Category.js';
import { nextNumber } from '../models/Counter.js';
import { Customer } from '../models/Customer.js';
import { Lead } from '../models/Lead.js';
import { MediaFile, saveMedia } from '../models/MediaFile.js';
import { Offer } from '../models/Offer.js';
import { Order } from '../models/Order.js';
import { Payment } from '../models/Payment.js';
import { Product } from '../models/Product.js';
import { Quotation } from '../models/Quotation.js';
import { ensureSettings } from '../models/Setting.js';
import { Store } from '../models/Store.js';
import { User } from '../models/User.js';
import { audit, SupportTask } from '../models/Work.js';
import { assignLead, nextSalesperson, personForDepartment, queueLead, tellManagers } from './assign.js';
import { httpError, phoneKey } from './http.js';
import { listeners, notify, peopleFor } from './live.js';
import { offerIsLive } from './storefront.js';
import { productionPanel, stageOf } from './orderFlow.js';
import { ensureOrder, gatewayReady, requestPayment } from './payments.js';
import { reachLead, reachOrder, setLeadStage } from './progress.js';
import { acceptQuote, changeQuote, declineQuote, loseLead, markQuoteSent, rupees } from './quotes.js';
import { randomKey } from './security.js';
import { activeStores, checkArea, checkSlot, dateOptions, mapsLink, niceDate, niceTime, parseLocation, timeOptions } from './slots.js';
import { cakeLine, enquirySummary, occasionLabel, orderStatusText, orderVars, snapshot, storeVars } from './snapshot.js';

// Everything the WhatsApp workflow can ask the CRM to do, one function per step. Each returns
//   { outcome, vars, options, lead, order }
// `outcome` picks the step's way out, `vars` are values the next messages can show. A value the CRM
// cannot use comes back as outcome "problem" with a sentence for the customer, never as a crash.

const WHO = 'Vera';
const text = (value, max = 200) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const long = (value, max = 2000) => String(value ?? '').trim().slice(0, max);
const yes = (value) => ['yes', 'true', '1'].includes(String(value ?? '').toLowerCase());
const problem = (message, extra = {}) => ({ outcome: 'problem', vars: { crm_problem: message, ...extra } });
const DAY = 86400000;

// ---------------------------------------------------------------------------
// Finding the right lead and customer
// ---------------------------------------------------------------------------

const customerOf = (ctx) => (ctx.key ? Customer.findOne({ phoneKey: ctx.key }) : null);

async function currentLead(ctx) {
  if (ctx.leadId) {
    const lead = await Lead.findById(ctx.leadId);
    // A lead is only ever opened for the phone number it belongs to.
    if (lead && lead.phoneKey === ctx.key) return lead;
    if (lead) throw httpError(403, 'That lead belongs to another phone number.');
  }
  return null;
}

/** The enquiry being collected for this number: the open one, another channel's new lead, or a fresh one. */
async function openLead(ctx, data = {}) {
  let lead = await currentLead(ctx);
  if (lead && (lead.status === 'won' || lead.status === 'lost' || lead.enquiryId)) lead = null;
  lead ||= await Lead.findOne({ openKey: ctx.key });
  if (!lead) {
    const customer = await customerOf(ctx);
    const source = LEAD_SOURCES.includes(data.source) ? data.source : 'whatsapp';
    const other = await Lead.findOne({ phoneKey: ctx.key, status: { $in: OPEN_LEAD_STATUSES }, enquiryId: { $exists: false }, order: { $exists: false }, isDemo: ctx.test ? true : { $ne: true }, updatedAt: { $gt: new Date(Date.now() - 60 * DAY) } }).sort({ updatedAt: -1 });
    try {
      if (other) {
        lead = await Lead.findByIdAndUpdate(
          other._id,
          { $set: { openKey: ctx.key, stage: other.stage || 'new', customer: other.customer || customer?._id }, $push: { activity: { kind: 'system', text: 'Wrote to us on WhatsApp', byName: WHO } } },
          { returnDocument: 'after' }
        );
      } else {
        lead = await Lead.create({
          name: customer?.name || text(ctx.name, 120) || ctx.phone,
          phone: ctx.phone,
          channelId: `wa:${ctx.phone.replace(/\D/g, '')}`,
          channel: data.campaign ? 'WhatsApp campaign' : 'WhatsApp bot',
          source,
          campaign: text(data.campaign, 120) || undefined,
          status: LEAD_STAGES.new.status,
          stage: 'new',
          openKey: ctx.key,
          occasion: 'other',
          customer: customer?._id,
          isDemo: ctx.test,
          activity: [{ kind: 'system', text: data.campaign ? `New WhatsApp enquiry from the campaign “${text(data.campaign, 120)}”` : 'New WhatsApp enquiry', byName: WHO }],
        });
        void audit('lead.created', { byName: WHO, lead: lead._id });
      }
    } catch (err) {
      // The same customer's other message made it a moment earlier.
      if (err?.code !== 11000) throw err;
      lead = await Lead.findOne({ openKey: ctx.key });
    }
  }
  return lead;
}

/** The lead a running enquiry, quotation or order belongs to, for steps after the enquiry itself. */
async function activeLead(ctx) {
  return (await currentLead(ctx)) || Lead.findOne({ phoneKey: ctx.key, status: { $in: OPEN_LEAD_STATUSES }, isDemo: ctx.test ? true : { $ne: true } }).sort({ lastInteractionAt: -1, updatedAt: -1 });
}

async function needLead(ctx) {
  const lead = await activeLead(ctx);
  if (!lead) throw httpError(409, 'There is no open enquiry for this customer.');
  return lead;
}

async function needOrder(ctx) {
  let order = ctx.orderId ? await Order.findById(ctx.orderId) : null;
  if (!order) {
    const lead = await currentLead(ctx);
    if (lead?.order) order = await Order.findById(lead.order);
  }
  if (!order) throw httpError(409, 'There is no order for this customer yet.');
  if (phoneKey(order.phone) !== ctx.key) throw httpError(403, 'That order belongs to another phone number.');
  return order;
}

// Values for the messages after an enquiry is confirmed: the whole picture, read again.
const full = async (ids, extra = {}) => ({ ...((await snapshot(ids))?.vars || {}), ...extra });

// ---------------------------------------------------------------------------
// Saving what the customer answered
// ---------------------------------------------------------------------------

const OCCASION_IDS = { babyshower: 'baby-shower', baby_shower: 'baby-shower', corporate_event: 'corporate', other_occasion: 'other' };

const clockOf = (value) => {
  const digits = String(value || '').trim();
  return /^\d{4}$/.test(digits) ? `${digits.slice(0, 2)}:${digits.slice(2)}` : digits.padStart(5, '0');
};

// Turns the workflow's answers into lead fields. Only fields that were sent are touched.
async function leadFields(data, lead) {
  const set = {};
  const said = [];
  const put = (key, value, show) => {
    set[key] = value;
    if (show !== undefined) said.push(show);
  };
  if (data.name !== undefined && text(data.name)) {
    const name = text(data.name, 120);
    if (!/\p{L}{2,}/u.test(name) || /https?:/i.test(name)) throw httpError(400, 'Please share your name in letters.');
    put('name', name, `Name: ${name}`);
  }
  if (data.occasion !== undefined && text(data.occasion)) {
    const raw = text(data.occasion, 80).toLowerCase();
    const id = OCCASION_IDS[raw.replace(/[ -]+/g, '_')] || raw.replace(/[ _]+/g, '-');
    const known = OCCASIONS.includes(id) ? id : OCCASIONS.find((o) => o.startsWith(id.split('-')[0]) && id.length > 3) || 'other';
    put('occasion', known);
    const typed = text(data.occasionOther, 80);
    put('occasionText', known === 'other' ? typed || (OCCASIONS.includes(id) ? undefined : text(data.occasion, 80)) : undefined, `Occasion: ${known === 'other' ? typed || text(data.occasion, 80) : text(data.occasion, 80)}`);
  } else if (text(data.occasionOther)) {
    put('occasion', 'other');
    put('occasionText', text(data.occasionOther, 80), `Occasion: ${text(data.occasionOther, 80)}`);
  }
  if (ORDER_TYPES[data.orderType]) put('orderType', data.orderType, `Order type: ${ORDER_TYPES[data.orderType]}`);
  if (data.fulfilment !== undefined && text(data.fulfilment)) {
    const way = /pick/i.test(data.fulfilment) ? 'pickup' : /deliver/i.test(data.fulfilment) ? 'delivery' : null;
    if (way) put('fulfilment', way, way === 'pickup' ? 'Store Pickup' : 'Home Delivery');
  }
  if (text(data.store)) {
    const store = /^[a-f0-9]{24}$/i.test(text(data.store)) ? await Store.findById(text(data.store)).lean() : await Store.findOne({ name: text(data.store), active: true }).lean();
    if (store) put('store', store._id, `Store: ${store.name}`);
  }
  if (text(data.date) && text(data.time)) {
    const dueAt = new Date(`${text(data.date)}T${clockOf(data.time)}:00`);
    if (!Number.isNaN(dueAt.getTime())) {
      put('dueAt', dueAt, `Needed on ${niceDate(dueAt)} at ${niceTime(clockOf(data.time))}`);
      put('eventDate', new Date(Date.UTC(dueAt.getFullYear(), dueAt.getMonth(), dueAt.getDate())));
    }
  }
  if (text(data.address)) put('address', text(data.address, 400), `Address: ${text(data.address, 400)}`);
  const place = data.location ? parseLocation(data.location) : null;
  if (place) put('location', place, place.lat !== undefined ? `Location: ${mapsLink(place)}` : `Location: ${place.text}`);
  if (text(data.receiverName)) put('receiverName', text(data.receiverName, 120), `Receiver: ${text(data.receiverName, 120)}`);
  if (text(data.receiverPhone)) put('receiverPhone', text(data.receiverPhone, 30), `Receiver number: ${text(data.receiverPhone, 30)}`);
  if (data.cakeMessage !== undefined) {
    const none = !text(data.cakeMessage) || /^(no|none|no message|skip)$/i.test(text(data.cakeMessage));
    put('cakeMessage', none ? undefined : text(data.cakeMessage, 200), none ? 'No message on the cake' : `Message on cake: ${text(data.cakeMessage, 200)}`);
  }
  if (data.instructions !== undefined) {
    const none = !text(data.instructions) || /^(no|none|skip)$/i.test(text(data.instructions));
    put('instructions', none ? undefined : long(data.instructions), none ? undefined : `Instructions: ${text(data.instructions, 400)}`);
  }
  if (text(data.interest)) put('interest', text(data.interest, 200), `Looked at: ${text(data.interest, 200)}`);
  if (text(data.campaign)) put('campaign', text(data.campaign, 120));
  if (PRIORITIES.includes(data.priority)) put('priority', data.priority);
  if (Array.isArray(data.tags) || text(data.tags)) {
    const tags = (Array.isArray(data.tags) ? data.tags : String(data.tags).split(',')).map((t) => text(t, 40)).filter(Boolean);
    put('tags', [...new Set([...(lead?.tags || []), ...tags])].slice(0, 20));
  }
  return { set, said: said.filter(Boolean) };
}

async function saveFields(lead, data, note) {
  const { set, said } = await leadFields(data, lead);
  const keep = Object.fromEntries(Object.entries(set).filter(([, value]) => value !== undefined));
  const unset = Object.fromEntries(Object.entries(set).filter(([, value]) => value === undefined).map(([key]) => [key, 1]));
  const before = JSON.stringify(Object.keys(set).map((key) => [key, lead[key] ?? null]));
  const same = before === JSON.stringify(Object.keys(set).map((key) => [key, set[key] ?? null]));
  const saved = await reachLead(lead._id, [], {
    set: { ...keep, lastInteractionAt: new Date() },
    unset,
    activity: !same && (note || said.length) ? [{ kind: 'message', text: (note ? [note, ...said] : said).join('\n').slice(0, 2000), byName: 'WhatsApp' }] : [],
  });
  // The customer record keeps the name they gave us.
  if (keep.name && saved.phoneKey) await Customer.updateOne({ phoneKey: saved.phoneKey, tags: 'WhatsApp contact' }, { $set: { name: keep.name }, $pull: { tags: 'WhatsApp contact' } });
  return saved;
}

const summaryVars = async (lead) => ({ lead_id: String(lead._id), lead_stage: LEAD_STAGES[lead.stage]?.label || lead.status, enquiry_summary: enquirySummary(lead, lead.fulfilment === 'pickup' ? await storeVars(lead.store) : null) });

const MISSING = [
  ['name', 'your name'],
  ['occasion', 'the occasion'],
  ['fulfilment', 'pickup or delivery'],
  ['dueAt', 'the date and time'],
];
function missingFields(lead) {
  const out = MISSING.filter(([key]) => !lead[key]).map(([, label]) => label);
  if (lead.fulfilment === 'delivery') {
    if (!lead.address) out.push('the delivery address');
    if (!lead.receiverName) out.push('the receiver name');
    if (!lead.receiverPhone) out.push('the receiver number');
  }
  return out;
}

// ---------------------------------------------------------------------------
// Payments, as the customer reads them
// ---------------------------------------------------------------------------

async function payText(payment, settings) {
  const amount = rupees(payment.amount, settings.currency);
  if (payment.shortUrl) return `Please pay *${amount}* here:\n${payment.shortUrl}\n\nWe confirm your order as soon as the payment is verified.`;
  const pay = settings.pay || {};
  const lines = [`Please pay *${amount}*.`];
  if (pay.upiId) {
    const link = `upi://pay?pa=${encodeURIComponent(pay.upiId)}&pn=${encodeURIComponent(pay.upiName || settings.bakeryName)}&am=${payment.amount}&cu=INR&tn=${encodeURIComponent(payment.payNo)}`;
    lines.push(`UPI ID: ${pay.upiId}${pay.upiName ? ` (${pay.upiName})` : ''}`, link);
  }
  if (pay.note) lines.push(pay.note);
  if (!pay.upiId && !pay.note && !pay.upiQr) lines.push('Our team will share the payment details with you here.');
  lines.push(`Payment reference: ${payment.payNo}`, '', 'Our team checks every payment before the order is confirmed.');
  return lines.join('\n');
}

async function paymentVars(payment, settings) {
  return {
    payment_id: payment.payNo,
    payment_amount: rupees(payment.amount, settings.currency),
    payment_link: payment.shortUrl || '',
    payment_message: await payText(payment, settings),
    payment_qr: !payment.shortUrl && settings.pay?.upiQr ? String(settings.pay.upiQr) : '',
  };
}

// ---------------------------------------------------------------------------
// Automatic messages: is this one allowed now?
// ---------------------------------------------------------------------------

const KINDS = ['enquiry', 'quotation', 'payment', 'pickup', 'delivery', 'feedback', 'birthday', 'anniversary', 'festival', 'repeat'];

async function eligibility(ctx, kind, max) {
  const lead = await currentLead(ctx);
  const order = ctx.orderId ? await Order.findById(ctx.orderId) : lead?.order ? await Order.findById(lead.order) : null;
  const customer = await customerOf(ctx);
  const done = kind in (lead?.automation || {}) ? lead.automation[kind] : { count: 0 };
  const no = (reason) => ({ ok: false, reason });
  if (!KINDS.includes(kind)) return no('This kind of message is not known.');
  if (['birthday', 'anniversary', 'festival', 'repeat'].includes(kind)) {
    if (!customer?.marketing?.consent) return no('The customer has not agreed to offers.');
    return { ok: true, lead, order };
  }
  if (!lead && !order) return no('There is no open enquiry or order.');
  if (lead?.status === 'lost') return no('The lead is closed.');
  if (order?.status === 'cancelled') return no('The order was cancelled.');
  if ((done.count || 0) >= max) return no(`The limit of ${max} messages is reached.`);
  const last = Math.max(0, ...Object.values(lead?.automation || {}).map((row) => new Date(row?.at || 0).getTime()));
  if (last > Date.now() - (ctx.test ? 0 : 3 * 3600000)) return no('Another automatic message went out a short while ago.');
  if (kind === 'enquiry') {
    if (lead.bot?.paused) return no('A person is talking to this customer.');
    if (lead.enquiryId || !lead.openKey) return no('The enquiry is already complete.');
  }
  if (kind === 'quotation') {
    const quote = lead.quotation && (await Quotation.findById(lead.quotation).lean());
    if (quote?.status !== 'sent') return no('The quotation was answered or changed.');
  }
  if (kind === 'payment' && (lead.status === 'won' || lead.milestones?.payment_verified || lead.stage !== 'awaiting_payment')) return no('The payment is done or no longer needed.');
  if (kind === 'pickup' || kind === 'delivery') {
    if (!order || order.fulfilment !== kind) return no(`This is not a ${kind} order.`);
    if (order.status === 'delivered') return no('The order is already complete.');
  }
  if (kind === 'feedback' && order?.status !== 'delivered') return no('The order is not complete yet.');
  if (kind === 'feedback' && order?.feedback?.rating) return no('The customer already gave feedback.');
  return { ok: true, lead, order };
}

// A store picked earlier does not count once the customer chose home delivery.
const pickupStore = (data) => (/deliver/i.test(text(data.fulfilment)) ? undefined : text(data.store) || undefined);

const FIELD_ROWS = (lead) => [
  { id: 'name', title: 'Name', description: lead.name },
  { id: 'occasion', title: 'Occasion', description: occasionLabel(lead) },
  { id: 'images', title: 'Reference image', description: lead.images?.length ? `${lead.images.length} attached` : 'Not attached' },
  { id: 'fulfilment', title: 'Pickup or delivery', description: lead.fulfilment === 'pickup' ? 'Store Pickup' : 'Home Delivery' },
  { id: 'date', title: 'Date and time', description: lead.dueAt ? `${niceDate(lead.dueAt)}, ${niceTime(`${String(lead.dueAt.getHours()).padStart(2, '0')}:${String(lead.dueAt.getMinutes()).padStart(2, '0')}`)}` : '' },
  ...(lead.fulfilment === 'delivery'
    ? [
        { id: 'address', title: 'Delivery address', description: lead.address },
        { id: 'receiver', title: 'Receiver', description: [lead.receiverName, lead.receiverPhone].filter(Boolean).join(', ') },
      ]
    : []),
  { id: 'message', title: 'Message on cake', description: lead.cakeMessage || 'No Message' },
  { id: 'instructions', title: 'Instructions', description: lead.instructions || 'None' },
];

const activeOrders = (ctx) =>
  Order.find({ phone: { $regex: `${ctx.key.split('').join('\\D*')}\\D*$` }, status: { $nin: ['delivered', 'cancelled'] }, isDemo: ctx.test ? true : { $ne: true } }).sort({ dueAt: 1 }).limit(9).lean();

// ---------------------------------------------------------------------------
// The steps
// ---------------------------------------------------------------------------

export const ACTIONS = {
  // --- Who is writing ---
  async 'customer.identify'(ctx) {
    const customer = await customerOf(ctx);
    return { outcome: customer ? 'yes' : 'no', vars: { customer_known: customer ? 'yes' : 'no' } };
  },
  async 'customer.fetch'(ctx) {
    const customer = await customerOf(ctx);
    if (!customer) return { outcome: 'ok', vars: {} };
    const orders = await Order.find({ customer: customer._id, status: { $ne: 'cancelled' } }).select('orderNo total').sort({ createdAt: -1 }).lean();
    return {
      outcome: 'ok',
      vars: { customer_id: String(customer._id), customer_name: customer.tags?.includes('WhatsApp contact') ? '' : customer.name, customer_orders: orders.length, last_order_id: orders[0]?.orderNo || '', offers_consent: customer.marketing?.consent === undefined ? '' : customer.marketing.consent ? 'yes' : 'no' },
    };
  },
  async 'customer.create'(ctx) {
    let customer = await customerOf(ctx);
    if (!customer) {
      customer = await Customer.create({ name: text(ctx.name, 120) || ctx.phone, phone: ctx.phone, source: LEAD_SOURCES.includes(ctx.data.source) ? ctx.data.source : 'whatsapp', tags: ['WhatsApp contact'], isDemo: ctx.test });
      void audit('customer.created', { byName: WHO, customer: String(customer._id) });
    }
    return { outcome: 'ok', vars: { customer_id: String(customer._id) } };
  },

  // --- The enquiry ---
  async 'lead.upsert'(ctx) {
    const lead = await openLead(ctx, ctx.data);
    const saved = await saveFields(lead, ctx.data);
    return { outcome: 'ok', lead: saved, vars: { lead_id: String(saved._id), lead_stage: LEAD_STAGES[saved.stage]?.label || '' } };
  },
  async 'lead.update'(ctx) {
    const lead = (await currentLead(ctx)) || (await openLead(ctx));
    if (text(ctx.data.address) && ctx.data.checkArea && !/pick/i.test(text(ctx.data.fulfilment))) {
      const area = await checkArea({ address: ctx.data.address, location: parseLocation(ctx.data.location) });
      if (!area.ok) return { ...problem(area.problem, { area_problem: area.problem }), lead };
    }
    const saved = await saveFields(lead, ctx.data);
    return { outcome: 'ok', lead: saved, vars: await summaryVars(saved) };
  },
  async 'lead.images'(ctx) {
    const lead = (await currentLead(ctx)) || (await openLead(ctx));
    const files = await MediaFile.find({ _id: { $in: (Array.isArray(ctx.data.files) ? ctx.data.files : []).filter((id) => /^[a-f0-9]{24}$/i.test(id)).slice(0, 10) } }).select('kind');
    const known = new Set((lead.images || []).map((i) => String(i.file)));
    const pictures = files.filter((f) => f.kind !== 'audio' && !known.has(String(f._id)));
    const room = Math.max(0, 10 - (ctx.data.replace ? 0 : known.size));
    const images = [...(ctx.data.replace ? [] : lead.images || []), ...pictures.slice(0, room).map((f) => ({ file: f._id, at: new Date() }))];
    const saved = await reachLead(lead._id, [], {
      set: { images, lastInteractionAt: new Date() },
      activity: pictures.length ? [{ kind: 'message', text: `Sent ${pictures.length} reference image${pictures.length === 1 ? '' : 's'}`, byName: 'WhatsApp' }] : [],
    });
    return { outcome: 'ok', lead: saved, vars: { ...(await summaryVars(saved)), images_count: saved.images.length } };
  },
  // Photos and voice notes that came with the extra instructions.
  async 'lead.attach'(ctx) {
    const lead = (await currentLead(ctx)) || (await openLead(ctx));
    const files = await MediaFile.find({ _id: { $in: (Array.isArray(ctx.data.files) ? ctx.data.files : []).filter((id) => /^[a-f0-9]{24}$/i.test(id)).slice(0, 10) } }).select('kind');
    const at = new Date();
    const saved = await reachLead(lead._id, [], {
      set: {
        images: [...(lead.images || []), ...files.filter((f) => f.kind !== 'audio').map((f) => ({ file: f._id, at }))].slice(0, 20),
        voiceNotes: [...(lead.voiceNotes || []), ...files.filter((f) => f.kind === 'audio').map((f) => ({ file: f._id, at, byName: 'Customer' }))].slice(0, 20),
      },
      activity: files.length ? [{ kind: 'message', text: `Sent ${files.length} file${files.length === 1 ? '' : 's'} with the instructions`, byName: 'WhatsApp' }] : [],
    });
    return { outcome: 'ok', lead: saved, vars: await summaryVars(saved) };
  },
  async 'lead.stage'(ctx) {
    const lead = (await currentLead(ctx)) || (await needLead(ctx));
    const stage = ctx.data.stage;
    if (!LEAD_STAGES[stage]) return problem('That stage is not known.');
    // A step that arrives late never moves a finished lead back.
    if (['won', 'lost'].includes(lead.status) && !['converted', 'lost'].includes(stage)) return { outcome: 'ok', lead, vars: { lead_stage: LEAD_STAGES[lead.stage]?.label || lead.status } };
    const saved = await setLeadStage(lead._id, stage, { note: ctx.data.note ? text(ctx.data.note, 200) : undefined });
    return { outcome: 'ok', lead: saved, vars: { lead_id: String(saved._id), lead_stage: LEAD_STAGES[stage].label } };
  },
  async 'lead.complete'(ctx) {
    const lead = (await currentLead(ctx)) || (await openLead(ctx));
    const files = Array.isArray(ctx.data.files) ? ctx.data.files : [];
    if (files.length) await ACTIONS['lead.attach'](ctx);
    const saved = await saveFields(lead, ctx.data);
    const missing = missingFields(saved);
    return { outcome: 'ok', lead: saved, vars: { ...(await summaryVars(saved)), missing_details: missing.join(', ') } };
  },
  async 'lead.confirm'(ctx) {
    const lead = (await currentLead(ctx)) || (await needLead(ctx));
    let saved = lead;
    if (!lead.enquiryId) {
      const enquiryId = await nextNumber('enquiry');
      // Only the first confirmation gives a number, also when the customer taps twice.
      const won = await Lead.findOneAndUpdate({ _id: lead._id, enquiryId: { $exists: false } }, { $set: { enquiryId, priority: lead.dueAt && lead.dueAt.getTime() - Date.now() < 2 * DAY ? 'high' : lead.priority || 'normal' }, $unset: { openKey: 1 } }, { returnDocument: 'after' });
      saved = won || (await Lead.findById(lead._id));
      if (won) {
        await reachLead(lead._id, ['enquiry_confirmed'], { alone: true, activity: [{ text: `Enquiry confirmed by the customer: ${enquiryId}`, byName: 'WhatsApp' }] });
        void audit('enquiry.confirmed', { byName: 'Customer', lead: lead._id, enquiryId });
      }
    }
    return { outcome: 'ok', lead: saved, vars: await full({ lead: saved._id }) };
  },
  async 'lead.cancel'(ctx) {
    const lead = await currentLead(ctx);
    if (!lead) return { outcome: 'ok', vars: {} };
    const saved = await reachLead(lead._id, [], { set: { lostReason: text(ctx.data.reason, 200) || 'Cancelled by the customer' }, activity: [{ text: 'The customer cancelled the enquiry', byName: 'WhatsApp' }] });
    return { outcome: 'ok', lead: saved, vars: {} };
  },
  async 'lead.lost'(ctx) {
    const lead = await currentLead(ctx);
    if (!lead) return { outcome: 'ok', vars: {} };
    if (lead.status === 'won') return { outcome: 'ok', lead, vars: {} };
    const saved = lead.status === 'lost' ? lead : await loseLead(lead._id, { byName: WHO, reason: text(ctx.data.reason, 200) || lead.lostReason });
    return { outcome: 'ok', lead: saved, vars: { lead_stage: LEAD_STAGES.lost.label } };
  },

  // --- Choices that come from the CRM ---
  async 'list.fields'(ctx) {
    const lead = await needLead(ctx);
    return { outcome: 'ok', lead, options: FIELD_ROWS(lead).map((row) => ({ ...row, description: text(row.description, 72) })) };
  },
  async 'list.dates'(ctx) {
    return { outcome: 'ok', options: await dateOptions({ store: pickupStore(ctx.data) }) };
  },
  async 'list.times'(ctx) {
    return { outcome: 'ok', options: (await timeOptions({ date: text(ctx.data.date), store: pickupStore(ctx.data) })).slice(0, 9) };
  },
  async 'list.stores'() {
    return { outcome: 'ok', options: (await activeStores()).slice(0, 10).map((s) => ({ id: String(s._id), title: s.name, description: s.address || '' })) };
  },
  async 'list.categories'() {
    const [categories, used] = await Promise.all([Category.find({ showOnWebsite: true }).sort({ sortOrder: 1, name: 1 }).lean(), Product.distinct('category', { active: true, showOnWebsite: true })]);
    return { outcome: 'ok', options: categories.filter((c) => used.includes(c.key)).slice(0, 10).map((c) => ({ id: c.key, title: c.name, description: c.description || '' })) };
  },
  async 'list.orders'(ctx) {
    // An order ID the customer typed, checked by order.verify, also when that order is already complete.
    const typed = /^[a-f0-9]{24}$/i.test(text(ctx.data.order)) ? await Order.findById(text(ctx.data.order)).lean() : null;
    const orders = typed && phoneKey(typed.phone) === ctx.key ? [typed] : ctx.orderId ? [await needOrder(ctx)] : await activeOrders(ctx);
    return { outcome: 'ok', options: orders.map((o) => ({ id: String(o._id), title: o.orderNo, description: `${orderStatusText(o)}, ${niceDate(new Date(o.dueAt))}` })) };
  },

  // --- Pickup, delivery, dates ---
  async 'delivery.check'(ctx) {
    const location = parseLocation(ctx.data.location);
    const area = await checkArea({ address: ctx.data.address, location });
    if (!area.ok) return { outcome: 'no', vars: { area_problem: area.problem } };
    // The address is saved right away, so the lead fills up with every answer.
    const open = ctx.leadId ? await currentLead(ctx) : null;
    if (open && !['won', 'lost'].includes(open.status)) {
      const lead = await saveFields(open, { fulfilment: 'delivery', address: ctx.data.address, location: ctx.data.location, receiverName: ctx.data.receiverName, receiverPhone: ctx.data.receiverPhone });
      return { outcome: 'yes', lead, vars: { area_note: area.note || '' } };
    }
    return { outcome: 'yes', vars: { area_note: area.note || '' } };
  },
  async 'slots.check'(ctx) {
    const slot = await checkSlot({ date: text(ctx.data.date), time: clockOf(ctx.data.time), store: pickupStore(ctx.data) });
    if (!slot.ok) return { outcome: 'no', vars: { slot_available: 'no', slot_problem: slot.problem, slot_alternatives: slot.alternatives } };
    return { outcome: 'yes', vars: { slot_available: 'yes', required_date_text: niceDate(slot.dueAt), required_time_text: niceTime(clockOf(ctx.data.time)), slot_problem: '', slot_alternatives: '' } };
  },
  async 'flavours.list'() {
    const rows = await Product.find({ active: true }).select('flavours').lean();
    const names = [...new Set(rows.flatMap((p) => p.flavours || []).map((f) => text(f, 40)).filter(Boolean))].sort((a, b) => a.localeCompare(b)).slice(0, 40);
    return { outcome: 'ok', vars: { flavours: names.length ? names.map((n) => `• ${n}`).join('\n') : 'Our cake specialist will share today’s flavours with you.' } };
  },

  // --- Salesperson ---
  async 'lead.rules'(ctx) {
    const lead = await needLead(ctx);
    const pick = await nextSalesperson(lead);
    const saved = await reachLead(lead._id, [], { quiet: true, set: { 'automation.pick': pick.user ? { user: String(pick.user._id), rule: pick.rule } : null } });
    return { outcome: 'ok', lead: saved, vars: { salesperson_available: pick.user ? 'yes' : 'no', salesperson_name: pick.user?.name || '', assignment_rule: pick.rule } };
  },
  async 'lead.queue'(ctx) {
    const lead = await needLead(ctx);
    if (lead.assignedTo && lead.milestones?.lead_assigned) return { outcome: 'ok', lead, vars: {} };
    return { outcome: 'ok', lead: await queueLead(lead._id), vars: { lead_stage: LEAD_STAGES.awaiting_salesperson.label } };
  },
  async 'manager.notify'(ctx) {
    const lead = await needLead(ctx);
    return { outcome: 'ok', lead, vars: { managers_told: await tellManagers(lead) } };
  },
  async 'lead.assign'(ctx) {
    const lead = await needLead(ctx);
    let saved = lead;
    if (!(lead.assignedTo && lead.milestones?.lead_assigned)) {
      const pick = lead.automation?.pick;
      const user = lead.assignedTo || pick?.user || (await nextSalesperson(lead)).user?._id;
      if (!user) return { outcome: 'problem', lead, vars: { crm_problem: 'No salesperson is free.' } };
      const done = await assignLead(lead._id, user, { how: lead.assignedTo ? 'already assigned' : pick?.rule || 'round_robin', tell: false });
      if (!done) return { outcome: 'problem', lead, vars: { crm_problem: 'That salesperson is no longer active.' } };
      saved = done.lead;
    }
    return { outcome: 'ok', lead: saved, vars: await full({ lead: saved._id }) };
  },
  // The lead is on the salesperson's own list now; says so with the real count from the database.
  async 'lead.board'(ctx) {
    const lead = await needLead(ctx);
    const open = lead.assignedTo ? await Lead.countDocuments({ assignedTo: lead.assignedTo, status: { $in: OPEN_LEAD_STATUSES } }) : 0;
    return { outcome: 'ok', lead, vars: { salesperson_open_leads: open } };
  },
  async 'lead.notify'(ctx) {
    const lead = await needLead(ctx);
    if (lead.assignedTo && !lead.isDemo && !lead.automation?.notified) {
      await notify(lead.assignedTo, { title: `New enquiry ${lead.enquiryId || ''}: ${lead.name}`.trim(), body: [occasionLabel(lead), lead.dueAt ? `needed ${niceDate(lead.dueAt)}` : ''].filter(Boolean).join(', '), ref: { type: 'lead', id: lead._id } });
      await Lead.updateOne({ _id: lead._id }, { $set: { 'automation.notified': new Date() } });
    }
    return { outcome: 'ok', lead, vars: {} };
  },
  async 'bot.pause'(ctx) {
    const lead = await activeLead(ctx);
    if (lead) await reachLead(lead._id, [], { set: { 'bot.paused': true }, clear: ['chat_resolved', 'chat_not_resolved'], activity: lead.bot?.paused ? [] : [{ text: 'Vera paused: a person continues the chat', byName: WHO }] });
    return { outcome: 'ok', lead, vars: {} };
  },
  async 'bot.resume'(ctx) {
    const lead = await activeLead(ctx);
    if (lead?.bot?.paused) await reachLead(lead._id, [], { set: { 'bot.paused': false }, activity: [{ text: 'Vera answers the chat again', byName: WHO }] });
    return { outcome: 'ok', lead, vars: {} };
  },

  // --- Quotation ---
  async 'quotation.get'(ctx) {
    const lead = await needLead(ctx);
    const quote = lead.quotation && (await Quotation.findById(lead.quotation).lean());
    if (!quote || !['generated', 'sent'].includes(quote.status)) return { outcome: 'problem', lead, vars: { crm_problem: 'The quotation is not ready to send.' } };
    return { outcome: 'ok', lead, vars: await full({ lead: lead._id }) };
  },
  async 'quotation.sent'(ctx) {
    const lead = await needLead(ctx);
    await markQuoteSent(lead._id, WHO);
    return { outcome: 'ok', lead, vars: await full({ lead: lead._id }) };
  },
  async 'quotation.accept'(ctx) {
    const lead = await needLead(ctx);
    if (lead.status === 'won') return { outcome: 'ok', lead, vars: await full({ lead: lead._id }) };
    try {
      await acceptQuote(lead._id, { byName: 'Customer' });
    } catch (err) {
      if (!err.status) throw err;
      return { ...problem(err.message), lead };
    }
    return { outcome: 'ok', lead, vars: await full({ lead: lead._id }) };
  },
  async 'quotation.changes'(ctx) {
    const lead = await needLead(ctx);
    await changeQuote(lead._id, { byName: 'Customer', note: text(ctx.data.note, 300) || undefined });
    if (lead.assignedTo && !lead.isDemo) await notify(lead.assignedTo, { title: `Changes asked: ${lead.name}`, body: text(ctx.data.note, 300) || 'The customer wants to change the quotation.', ref: { type: 'lead', id: lead._id } });
    return { outcome: 'ok', lead, vars: {} };
  },
  async 'quotation.decline'(ctx) {
    const lead = await needLead(ctx);
    await declineQuote(lead._id, { byName: 'Customer', reason: text(ctx.data.reason, 200) || undefined });
    return { outcome: 'ok', lead, vars: {} };
  },
  // The customer did not answer: the bot stops asking and the salesperson decides.
  async 'lead.stop_automation'(ctx) {
    const lead = await needLead(ctx);
    const saved = await reachLead(lead._id, ['automation_stopped'], {
      alone: true,
      clear: ['lead_consulted', 'lead_continue'],
      set: lead.stage === 'awaiting_payment' ? {} : { stage: 'follow_up', status: LEAD_STAGES.follow_up.status },
      activity: [{ text: text(ctx.data.reason, 200) || 'No answer from the customer: automatic messages stopped', byName: WHO }],
    });
    if (lead.assignedTo && !lead.isDemo) await notify(lead.assignedTo, { title: `Your decision: ${lead.name}`, body: 'The customer did not answer. Continue with them or close the lead.', ref: { type: 'lead', id: lead._id } });
    return { outcome: 'ok', lead: saved, vars: {} };
  },

  // --- Payment ---
  async 'payment.details'(ctx) {
    const lead = await needLead(ctx);
    const settings = await ensureSettings({ secrets: true });
    const online = !lead.isDemo && (await gatewayReady(settings));
    const vars = await full({ lead: lead._id });
    return {
      outcome: 'ok',
      lead,
      vars: {
        ...vars,
        payment_text: [`*Quotation ${vars.quotation_id || ''}*`.trim(), `Total: ${vars.quotation_total}`, `Minimum advance (${vars.advance_percent}%): ${vars.required_advance}`, '', online ? 'You will get a secure payment link for the amount you choose.' : 'You will get the payment details for the amount you choose.'].join('\n'),
      },
    };
  },
  async 'payment.create'(ctx) {
    const lead = await needLead(ctx);
    const settings = await ensureSettings();
    let payment;
    try {
      payment = await requestPayment({ leadId: lead._id, purpose: ctx.data.purpose === 'full' ? 'full' : 'advance' });
    } catch (err) {
      if (!err.status) throw err;
      return { ...problem(err.message), lead };
    }
    const saved = await reachLead(lead._id, [], { set: { paymentStatus: 'awaiting' }, clear: ['payment_failed', 'payment_retry'] });
    return { outcome: 'ok', lead: saved, vars: { ...(await full({ lead: lead._id })), ...(await paymentVars(payment, settings)) } };
  },
  // The balance of an order, at the counter or at the door.
  async 'payment.balance_request'(ctx) {
    const order = await needOrder(ctx);
    const settings = await ensureSettings();
    if (order.total - order.amountPaid <= 0) return { outcome: 'ok', order, vars: { ...(await full({ order: order._id })), payment_message: 'Nothing is due on your order.' } };
    const payment = await requestPayment({ orderId: order._id, purpose: 'balance' });
    return { outcome: 'ok', order, vars: { ...(await full({ order: order._id })), ...(await paymentVars(payment, settings)) } };
  },
  // A photo of a payment. It is kept for the team to look at and never counts as paid.
  async 'payment.proof'(ctx) {
    const lead = await activeLead(ctx);
    const order = ctx.orderId ? await needOrder(ctx) : null;
    const payment = await Payment.findOne({ ...(order ? { order: order._id } : { lead: lead?._id }), status: 'pending' }).sort({ createdAt: -1 });
    const files = (Array.isArray(ctx.data.files) ? ctx.data.files : []).filter((id) => /^[a-f0-9]{24}$/i.test(id));
    if (!payment || !files.length) return { outcome: 'ok', lead, order, vars: {} };
    payment.proofs.push(...files.map((file) => ({ file, at: new Date() })));
    await payment.save();
    if (lead) await reachLead(lead._id, [], { set: { paymentStatus: 'pending' }, activity: [{ kind: 'message', text: `Sent a payment screenshot for ${payment.payNo}. Check that the money arrived before you confirm it.`, byName: 'WhatsApp' }] });
    if (!payment.isDemo) await notify([lead?.assignedTo, ...(await peopleFor(['sales-manager', 'orders'])).map((p) => p._id)], { title: `Check payment ${payment.payNo}`, body: `${lead?.name || order?.customerName}: ${rupees(payment.amount)}`, ref: lead ? { type: 'lead', id: lead._id } : { type: 'order', id: order._id } });
    return { outcome: 'ok', lead, order, vars: { payment_id: payment.payNo } };
  },
  async 'payment.pending'(ctx) {
    const lead = await needLead(ctx);
    const failed = Boolean(lead.milestones?.payment_failed);
    const payment = await Payment.findOne({ lead: lead._id }).sort({ createdAt: -1 }).lean();
    const saved = await reachLead(lead._id, [], { set: { paymentStatus: failed ? 'failed' : 'pending' }, activity: [{ text: failed ? `Payment failed${payment?.failReason ? `: ${payment.failReason}` : ''}` : 'Payment not received yet', byName: WHO }] });
    return { outcome: 'ok', lead: saved, vars: { ...(await full({ lead: lead._id })), payment_state: failed ? 'did not go through' : 'has not reached us yet' } };
  },
  async 'payment.retry'(ctx) {
    const lead = await needLead(ctx);
    const settings = await ensureSettings();
    const open = await Payment.findOne({ lead: lead._id, status: { $in: ['pending', 'expired', 'cancelled'] } }).sort({ createdAt: -1 }).lean();
    const payment = await requestPayment({ leadId: lead._id, purpose: open?.purpose === 'full' ? 'full' : 'advance' });
    const saved = await reachLead(lead._id, [], { clear: ['payment_failed'] });
    return { outcome: 'ok', lead: saved, vars: { ...(await full({ lead: lead._id })), ...(await paymentVars(payment, settings)) } };
  },
  async 'payment.record'(ctx) {
    const lead = await currentLead(ctx);
    const filter = lead ? { lead: lead._id } : { order: ctx.orderId };
    const paid = await Payment.find({ ...filter, status: 'paid' }).sort({ paidAt: -1 }).lean();
    const order = ctx.orderId || lead?.order ? await Order.findById(ctx.orderId || lead.order) : null;
    if (!paid.length && !(order && order.status !== 'placed')) return { outcome: 'problem', lead, order, vars: { crm_problem: 'The payment has not been verified yet.' } };
    const currency = (await ensureSettings()).currency;
    return { outcome: 'ok', lead, order, vars: { payment_id: paid[0]?.payNo || '', payment_amount: rupees(paid.reduce((sum, p) => sum + p.amount, 0), currency) } };
  },
  async 'payment.balance'(ctx) {
    const lead = await currentLead(ctx);
    const order = ctx.orderId || lead?.order ? await Order.findById(ctx.orderId || lead.order).lean() : null;
    const currency = (await ensureSettings()).currency;
    if (order) return { outcome: 'ok', lead, order, vars: orderVars(order, currency) };
    const quote = lead?.quotation && (await Quotation.findById(lead.quotation).lean());
    const paid = quote ? (await Payment.find({ quotation: quote._id, status: 'paid' }).lean()).reduce((sum, p) => sum + p.amount, 0) : 0;
    const balance = Math.max(0, (quote?.total || 0) - paid);
    return { outcome: 'ok', lead, vars: { paid_total: rupees(paid, currency), balance, balance_text: balance > 0 ? rupees(balance, currency) : 'Nothing due' } };
  },

  // --- Order ---
  async 'order.create'(ctx) {
    const lead = await currentLead(ctx);
    let order = ctx.orderId ? await needOrder(ctx) : null;
    if (!order) {
      if (!lead) return problem('There is no enquiry to make an order from.');
      try {
        order = await ensureOrder(lead._id);
      } catch (err) {
        if (!err.status) throw err;
        return { ...problem(err.message), lead };
      }
    }
    return { outcome: 'ok', lead, order, vars: await full({ lead: lead?._id, order: order._id }) };
  },
  async 'order.register'(ctx) {
    const order = await needOrder(ctx);
    return { outcome: 'ok', order, vars: { ...(await full({ order: order._id })), order_source: order.source } };
  },
  async 'production.schedule'(ctx) {
    const order = await needOrder(ctx);
    const panel = await productionPanel(order);
    const saved = panel === 'future' ? order : await reachOrder(order._id, ['production_due'], { alone: true });
    return { outcome: panel, order: saved, vars: { production_panel: { today: 'Today', tomorrow: 'Tomorrow morning / night', future: 'Planned' }[panel] } };
  },
  async 'order.panel'(ctx) {
    const order = await needOrder(ctx);
    return { outcome: 'ok', order, vars: { ...(await full({ order: order._id })), order_stage: stageOf(order) || order.status } };
  },
  // What the chef sees: weight, flavour, pictures, the message and the instructions.
  async 'order.ticket'(ctx) {
    const order = await needOrder(ctx);
    const chef = order.chef ? await User.findById(order.chef).select('name').lean() : null;
    return { outcome: 'ok', order, vars: { cake_details: cakeLine(order), kitchen_images: order.images?.length || (order.referenceImage ? 1 : 0), kitchen_voice_notes: order.voiceNotes?.length || 0, kitchen_notes: text(order.designNotes, 400), chef_name: chef?.name || '' } };
  },
  async 'order.sync'(ctx) {
    const order = await needOrder(ctx);
    const saved = await reachOrder(order._id, [], {});
    return { outcome: 'ok', order: saved, vars: await full({ order: order._id }) };
  },
  async 'order.balance'(ctx) {
    const order = await needOrder(ctx);
    return { outcome: order.total - order.amountPaid > 0.009 ? 'yes' : 'no', order, vars: await full({ order: order._id }) };
  },
  async 'order.complete'(ctx) {
    const order = await needOrder(ctx);
    if (order.status !== 'delivered') return { ...problem('The order is not handed over yet.'), order };
    return { outcome: 'ok', order, vars: await full({ order: order._id }) };
  },
  async 'lead.order_status'(ctx) {
    const order = await needOrder(ctx);
    if (!order.lead) return { outcome: 'ok', order, vars: {} };
    const lead = await reachLead(order.lead, [], {
      set: { paymentStatus: order.paymentStatus === 'paid' ? 'paid' : 'partial' },
      activity: [{ text: `Order ${order.orderNo}: ${orderStatusText(order)}`, byName: WHO }],
    });
    return { outcome: 'ok', lead, order, vars: { order_status: orderStatusText(order) } };
  },
  async 'customer.history'(ctx) {
    const order = await needOrder(ctx);
    const [row] = await Order.aggregate([{ $match: { customer: order.customer, status: 'delivered' } }, { $group: { _id: null, orders: { $sum: 1 }, spent: { $sum: '$total' } } }]);
    return { outcome: 'ok', order, vars: { customer_orders: row?.orders || 0, customer_spent: rupees(row?.spent || 0) } };
  },
  async 'customer.occasions'(ctx) {
    const order = await needOrder(ctx);
    const lead = order.lead ? await Lead.findById(order.lead).lean() : null;
    const label = lead ? occasionLabel(lead) : '';
    if (order.occasion && !(await Customer.exists({ _id: order.customer, 'occasions.orderNo': order.orderNo }))) {
      await Customer.updateOne({ _id: order.customer }, { $push: { occasions: { $each: [{ occasion: order.occasion, label, date: order.dueAt, orderNo: order.orderNo }], $slice: -50 } } });
    }
    const customer = await Customer.findById(order.customer).lean();
    const consent = customer?.marketing?.consent;
    return { outcome: consent === undefined ? 'ask' : 'known', order, lead, vars: { offers_consent: consent === undefined ? '' : consent ? 'yes' : 'no' } };
  },

  // --- Track my order ---
  async 'customer.verify'(ctx) {
    return { outcome: 'ok', vars: { customer_phone: ctx.phone } };
  },
  async 'orders.active'(ctx) {
    const orders = await activeOrders(ctx);
    return { outcome: orders.length ? 'yes' : 'no', vars: { active_orders: orders.length, order_ref: '' } };
  },
  async 'order.verify'(ctx) {
    const orderNo = text(ctx.data.orderNo, 20).toUpperCase().replace(/\s+/g, '').replace(/^(CM)?-?(\d+)$/, 'CM-$2');
    const order = /^CM-\d+$/.test(orderNo) ? await Order.findOne({ orderNo }) : null;
    // The order is shown only to the number that placed it. The answer never says which part was wrong.
    if (!order || phoneKey(order.phone) !== ctx.key) return { outcome: 'no', vars: {} };
    return { outcome: 'yes', order, vars: { order_id: order.orderNo, order_ref: String(order._id) }, trackOnly: true };
  },
  async 'order.live'(ctx) {
    const id = text(ctx.data.order);
    const order = /^[a-f0-9]{24}$/i.test(id) ? await Order.findById(id) : await needOrder(ctx);
    if (!order || phoneKey(order.phone) !== ctx.key) return problem('We could not find that order for this phone number.');
    const currency = (await ensureSettings()).currency;
    return { outcome: 'ok', vars: { ...orderVars(order.toObject(), currency), tracked_order: order.orderNo } };
  },

  // --- Stores, catalogue, website ---
  async 'store.details'(ctx) {
    const vars = await storeVars(text(ctx.data.store) || undefined);
    return vars.store_name ? { outcome: 'ok', vars } : problem('Our store details are being updated.');
  },
  async 'catalogue.interest'(ctx) {
    const lead = await openLead(ctx);
    const key = text(ctx.data.category, 60);
    const category = key ? await Category.findOne({ key }).lean() : null;
    const saved = await saveFields(lead, { interest: category?.name || key });
    return { outcome: 'ok', lead: saved, vars: { lead_id: String(saved._id), cake_category: category?.name || '', cake_category_key: key } };
  },
  // The customer's own link: opening it is noted as interest only. An order counts after its payment.
  async 'website.link'(ctx) {
    const settings = await ensureSettings();
    const site = String(settings.bot?.websiteUrl || '').replace(/\/+$/, '');
    if (!site) return problem('The website address is not set in the CRM yet (Settings > WhatsApp bot).');
    const lead = (await currentLead(ctx)) || (await openLead(ctx));
    let token = lead.websiteToken;
    if (!token) token = randomKey(12);
    const saved = await reachLead(lead._id, [], { set: { websiteToken: token, orderType: 'catalogue' }, clear: ['website_opened', 'website_cart', 'website_checkout'] });
    // The website knows a category by its key; the workflow may send the name the customer tapped.
    const picked = text(ctx.data.category, 60);
    const category = picked ? (await Category.findOne({ $or: [{ key: picked }, { name: picked }] }).select('key').lean())?.key || '' : '';
    const query = category ? `?c=${encodeURIComponent(category)}` : '';
    const base = String(settings.bot?.publicUrl || '').replace(/\/+$/, '');
    const link = base ? `${base}/api/public/w/${token}${query}` : `${site}/?wa=${token}${category ? `&c=${encodeURIComponent(category)}` : ''}`;
    return { outcome: 'ok', lead: saved, vars: { website_link: link, website_home: site } };
  },
  async 'website.capture'(ctx) {
    const order = await needOrder(ctx);
    return { outcome: 'ok', order, vars: await full({ order: order._id }) };
  },
  async 'website.sync'(ctx) {
    const order = await needOrder(ctx);
    const lead = order.lead ? await Lead.findById(order.lead) : null;
    const saved = lead && !['won', 'lost'].includes(lead.status) ? await setLeadStage(lead._id, 'awaiting_payment', { note: `Website order ${order.orderNo} received`, set: { name: order.customerName || lead.name, orderType: 'catalogue', fulfilment: order.fulfilment, dueAt: order.dueAt, address: order.address, paymentStatus: 'awaiting' } }) : lead;
    return { outcome: 'ok', lead: saved, order, vars: await full({ order: order._id }) };
  },
  async 'website.payment'(ctx) {
    const order = await needOrder(ctx);
    const settings = await ensureSettings();
    const vars = await full({ order: order._id });
    if (order.paymentStatus === 'paid') return { outcome: 'ok', order, vars: { ...vars, payment_message: 'Your payment is already with us.' } };
    const payment = await requestPayment({ orderId: order._id, purpose: 'website' });
    return { outcome: 'ok', order, vars: { ...vars, ...(await paymentVars(payment, settings)) } };
  },

  // --- Talk to our team ---
  async 'team.assign'(ctx) {
    const key = DEPARTMENTS[ctx.data.department] ? ctx.data.department : 'other';
    const { user, department } = await personForDepartment(key);
    const lead = (await activeLead(ctx)) || (await openLead(ctx));
    // A lead somebody already sells to stays theirs; the team member is told all the same.
    const owner = key === 'sales' && lead.assignedTo ? await User.findById(lead.assignedTo).select('name email phone active').lean() : null;
    const person = owner?.active ? owner : user;
    const saved = await reachLead(lead._id, ['team_assigned'], {
      alone: true,
      clear: ['chat_resolved', 'chat_not_resolved'],
      set: { department: key, ...(lead.assignedTo || !person ? {} : { assignedTo: person._id }), ...(key === 'bulk' && !['high', 'urgent'].includes(lead.priority) ? { priority: 'high' } : {}) },
      activity: [{ text: `Asked for: ${department.label}${person ? `, with ${person.name}` : ', nobody is free yet'}`, byName: 'WhatsApp' }],
    });
    if (!lead.isDemo) {
      const tell = person ? [person._id] : (await peopleFor(['sales-manager', 'store-manager'])).map((p) => p._id);
      await notify(tell, { title: `${department.label}: ${saved.name}`, body: person ? 'The customer waits for you in the WhatsApp inbox.' : 'A customer waits and nobody in this team is available.', ref: { type: 'lead', id: saved._id } });
    }
    return { outcome: person ? 'ok' : 'queue', lead: saved, vars: { department_name: department.label, agent_name: person?.name || 'our team', agent_email: person?.email || '', agent_phone: person?.phone || '' } };
  },

  // --- After the order ---
  async 'feedback.save'(ctx) {
    const rating = String(ctx.data.rating || '').toLowerCase();
    if (!RATINGS[rating]) return problem('That rating is not known.');
    const order = await needOrder(ctx);
    if (!order.feedback?.rating || ctx.data.comment) {
      await reachOrder(order._id, ['feedback_given'], { alone: true, set: { feedback: { rating, comment: long(ctx.data.comment, 1000) || order.feedback?.comment, at: new Date() } } });
      if (!(await Customer.exists({ _id: order.customer, 'feedback.orderNo': order.orderNo }))) await Customer.updateOne({ _id: order.customer }, { $push: { feedback: { $each: [{ rating, orderNo: order.orderNo, at: new Date() }], $slice: -50 } } });
      if (order.lead) await reachLead(order.lead, [], { activity: [{ kind: 'message', text: `Rated order ${order.orderNo}: ${RATINGS[rating]}`, byName: 'WhatsApp' }] });
    }
    return { outcome: 'ok', order, vars: { rating: RATINGS[rating] } };
  },
  async 'support.create'(ctx) {
    const order = await needOrder(ctx);
    const rating = String(ctx.data.rating || '').toLowerCase();
    const key = `order:${order._id}:feedback`;
    let task = await SupportTask.findOne({ key });
    if (!task) {
      const { user } = await personForDepartment('complaints');
      try {
        task = await SupportTask.create({ key, title: `${RATINGS[rating] || 'Low'} rating for order ${order.orderNo}`, detail: long(ctx.data.comment, 1000) || `${order.customerName} was not fully happy. Call or write to them.`, rating, order: order._id, lead: order.lead, customer: order.customer, assignedTo: user?._id });
      } catch (err) {
        if (err?.code !== 11000) throw err;
        task = await SupportTask.findOne({ key });
      }
    }
    return { outcome: 'ok', order, vars: { support_task: task.title } };
  },
  async 'support.notify'(ctx) {
    const order = await needOrder(ctx);
    const task = await SupportTask.findOne({ key: `order:${order._id}:feedback` }).lean();
    if (task && !order.isDemo) await notify(task.assignedTo ? [task.assignedTo] : (await peopleFor(['store-manager'])).map((p) => p._id), { title: task.title, body: 'Please put this right with the customer.', ref: { type: 'task', id: task._id } });
    return { outcome: 'ok', order, vars: {} };
  },
  async 'review.link'() {
    const url = (await ensureSettings()).bot?.reviewUrl || '';
    return { outcome: url ? 'ok' : 'none', vars: { google_review_link: url } };
  },
  async 'consent.save'(ctx) {
    const customer = await customerOf(ctx);
    const agreed = yes(ctx.data.value);
    if (customer) await Customer.updateOne({ _id: customer._id }, { $set: { marketing: { consent: agreed, at: new Date(), how: 'WhatsApp' } } });
    return { outcome: 'ok', vars: { offers_consent: agreed ? 'yes' : 'no' } };
  },
  // Signs the customer up for reminders. The CRM itself starts each one on its day (lib/retention.js).
  async 'retention.enrol'(ctx) {
    const customer = await customerOf(ctx);
    if (customer && yes(ctx.data.consent)) await Customer.updateOne({ _id: customer._id }, { $set: { marketing: { consent: true, at: new Date(), how: 'WhatsApp' } } });
    return { outcome: 'enrolled', vars: { customer_since: customer ? niceDate(customer.createdAt) : '' } };
  },
  async 'offer.current'() {
    const settings = await ensureSettings();
    const offer = (await Offer.find({ active: true, showOnWebsite: true }).sort({ createdAt: -1 }).lean()).find((o) => offerIsLive(o));
    return { outcome: 'ok', vars: { offer_text: settings.bot?.offerText || (offer ? `${offer.title}${offer.code ? ` (code ${offer.code})` : ''}` : '') } };
  },

  // --- Automatic messages ---
  async 'automation.eligible'(ctx) {
    const kind = text(ctx.data.kind, 30);
    const check = await eligibility(ctx, kind, Math.max(1, Math.min(10, Number(ctx.data.max) || 2)));
    const vars = check.ok && (check.lead || check.order) ? await full({ lead: check.lead?._id, order: check.order?._id }) : {};
    return { outcome: check.ok ? 'yes' : 'no', lead: check.lead, order: check.order, vars: { ...vars, automation_reason: check.reason || '' } };
  },
  async 'automation.suppress'(ctx) {
    const lead = await currentLead(ctx);
    void audit('automation.held_back', { byName: WHO, lead: lead?._id, kind: text(ctx.data.kind, 30), reason: text(ctx.data.reason, 200) });
    return { outcome: 'ok', lead, vars: {} };
  },
  async 'activity.record'(ctx) {
    const kind = text(ctx.data.kind, 30);
    const lead = await currentLead(ctx);
    const order = !lead && ctx.orderId ? await Order.findById(ctx.orderId).select('lead').lean() : null;
    const id = lead?._id || order?.lead;
    const words = text(ctx.data.text, 400);
    if (id) {
      const count = (lead?.automation?.[kind]?.count || 0) + 1;
      await reachLead(id, [], {
        set: kind ? { [`automation.${kind}`]: { count, at: new Date() } } : {},
        activity: words || kind ? [{ text: words || `Automatic ${kind} message`, byName: WHO }] : [],
      });
    }
    return { outcome: 'ok', lead, vars: {} };
  },

  // --- What happens in the WhatsApp inbox while a person has the chat ---
  async 'chat.agent_replied'(ctx) {
    const lead = await activeLead(ctx);
    if (!lead) return { outcome: 'ok', vars: {} };
    const waiting = lead.enquiryId && lead.milestones?.lead_assigned && !lead.milestones?.lead_consulted && lead.status !== 'won';
    const saved = waiting
      ? await reachLead(lead._id, ['lead_consulted'], { set: { lastInteractionAt: new Date(), ...(lead.stage === 'awaiting_payment' ? {} : { stage: 'consulting', status: LEAD_STAGES.consulting.status }) }, activity: [{ text: `${text(ctx.data.agent, 80) || 'The team'} wrote to the customer on WhatsApp`, byName: text(ctx.data.agent, 80) || 'WhatsApp' }] })
      : await reachLead(lead._id, [], { set: { lastInteractionAt: new Date() } });
    return { outcome: 'ok', lead: saved, vars: {} };
  },
  async 'chat.resolved'(ctx) {
    const lead = await activeLead(ctx);
    if (!lead) return { outcome: 'ok', vars: {} };
    const solved = ctx.data.solved !== false;
    const saved = await reachLead(lead._id, [solved ? 'chat_resolved' : 'chat_not_resolved'], { alone: true, clear: [solved ? 'chat_not_resolved' : 'chat_resolved'], set: solved ? { 'bot.paused': false } : {}, activity: solved && lead.bot?.paused ? [{ text: 'The chat is settled: Vera answers again', byName: text(ctx.data.agent, 80) || 'WhatsApp' }] : [] });
    return { outcome: 'ok', lead: saved, vars: {} };
  },
  async 'chat.touch'(ctx) {
    const lead = await activeLead(ctx);
    if (lead) await reachLead(lead._id, [], { set: { lastInteractionAt: new Date() } });
    return { outcome: 'ok', lead, vars: {} };
  },
};

/** Saves one file the customer sent and returns its number in the CRM. */
export async function keepFile(data) {
  const file = await saveMedia({ base64: data.base64, mimeType: data.mimeType, fileName: data.fileName, externalId: data.externalId ? `wa:${data.externalId}` : undefined, from: 'customer' });
  return { id: String(file._id), kind: file.kind };
}

/** What really happened in the CRM, for the workflow's live-sync steps. */
export async function receipt(lead, order) {
  const open = listeners();
  const fresh = lead ? await Lead.findById(lead._id).select('name status stage tags assignedTo updatedAt').populate('assignedTo', 'name').lean() : null;
  return {
    saved: Boolean(fresh || order),
    at: new Date().toISOString(),
    lead: fresh ? String(fresh._id) : '',
    order: order ? String(order._id) : '',
    column: fresh?.status || '',
    stage: fresh ? LEAD_STAGES[fresh.stage]?.label || '' : '',
    tags: fresh?.tags || [],
    salesperson: fresh?.assignedTo?.name || '',
    salespersonOnline: Boolean(fresh?.assignedTo && open.has(String(fresh.assignedTo._id))),
    screens: open.screens,
    admins: open.admins,
  };
}

export async function runAction(name, ctx) {
  const action = Object.hasOwn(ACTIONS, name) ? ACTIONS[name] : null;
  if (!action) throw httpError(400, `The CRM does not know the step “${name}”.`);
  ctx.key = phoneKey(ctx.phone);
  if (!ctx.key) throw httpError(400, 'The phone number is missing.');
  const out = await action(ctx);
  const lead = out.lead || null;
  const order = out.trackOnly ? null : out.order || null;
  // Where the chat is now, so the CRM shows the bot's current step and can open the conversation.
  if (lead) await Lead.updateOne({ _id: lead._id }, { $set: { 'bot.linked': !ctx.test, 'bot.chat': ctx.chat, ...(ctx.step ? { 'bot.step': text(ctx.step, 120), 'bot.at': new Date() } : {}) } });
  return {
    outcome: out.outcome || 'ok',
    vars: out.vars || {},
    ...(out.options ? { options: out.options } : {}),
    lead: lead ? String(lead._id) : '',
    order: order ? String(order._id) : '',
    sync: lead || order ? await receipt(lead, order) : null,
  };
}

/** The whole state of a lead or order, for a workflow that waits. */
export async function stateOf({ leadId, orderId, phone }) {
  const shot = await snapshot({ lead: leadId, order: orderId });
  if (!shot) return { found: false, milestones: {}, vars: {} };
  const key = phoneKey(phone);
  if (phoneKey(shot.lead?.phone || shot.order?.phone) !== key) throw httpError(403, 'That record belongs to another phone number.');
  return {
    found: true,
    closed: shot.lead?.status === 'lost' ? 'lost' : shot.order?.status === 'cancelled' ? 'cancelled' : '',
    reason: shot.lead?.lostReason || '',
    milestones: shot.milestones,
    vars: shot.vars,
    lead: shot.lead ? String(shot.lead._id) : '',
    order: shot.order ? String(shot.order._id) : '',
  };
}
