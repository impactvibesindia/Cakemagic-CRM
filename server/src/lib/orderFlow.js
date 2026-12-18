import { ORDER_STAGES } from '../constants.js';
import { Order } from '../models/Order.js';
import { ensureSettings } from '../models/Setting.js';
import { User } from '../models/User.js';
import { audit } from '../models/Work.js';
import { addDays, httpError, phoneKey, startOfDay } from './http.js';
import { notify as tell, peopleFor } from './live.js';
import { reachLead, reachOrder } from './progress.js';
import { rupees } from './quotes.js';

// What staff do to an order from the kitchen to the customer. Each action checks who may do it and
// that the order is at the right point, then records it; the WhatsApp workflow follows along.

const KITCHEN = ['confirmed', 'chef_assigned', 'in_preparation', 'decoration', 'quality_check', 'rework', 'packing'];
export const stageOf = (order) =>
  order.stage || { placed: undefined, accepted: 'confirmed', preparing: 'in_preparation', ready: 'ready', delivered: 'completed' }[order.status];

export const ORDER_ACTIONS = {
  assign_chef: { label: 'Chef assigned', jobs: ['store-manager', 'orders', 'chef'], from: KITCHEN, reach: ['order_chef_assigned'] },
  review_voice: { label: 'Voice instructions heard', jobs: ['chef'], from: KITCHEN, reach: ['production_voice_reviewed'] },
  start_preparing: { label: 'Preparation started', jobs: ['chef'], from: ['confirmed', 'chef_assigned'], stage: 'in_preparation', reach: ['production_preparing'] },
  start_decoration: { label: 'Decoration started', jobs: ['chef'], from: ['in_preparation'], stage: 'decoration', reach: ['production_decoration'] },
  send_quality: { label: 'Sent to quality check', jobs: ['chef'], from: ['in_preparation', 'decoration', 'rework'], stage: 'quality_check', reach: ['production_quality_check'] },
  quality_approve: { label: 'Quality approved', jobs: ['store-manager', 'orders'], from: ['quality_check'], stage: 'packing', reach: ['production_approved'] },
  quality_reject: { label: 'Sent back for correction', jobs: ['store-manager', 'orders'], from: ['quality_check'], stage: 'rework', reach: ['production_rejected'], note: true },
  packed: { label: 'Packed', jobs: ['chef', 'orders', 'store-manager'], from: ['packing'], reach: ['production_packed'] },
  ready: { label: 'Ready', jobs: ['chef', 'orders', 'store-manager'], from: ['packing'], stage: 'ready', reach: ['order_ready'] },
  assign_delivery: { label: 'Delivery person assigned', jobs: ['orders', 'store-manager', 'delivery'], from: [...KITCHEN, 'ready'], reach: ['delivery_assigned'], only: 'delivery' },
  dispatch: { label: 'Out for delivery', jobs: ['delivery', 'orders', 'store-manager'], from: ['ready'], stage: 'out_for_delivery', reach: ['delivery_dispatched'], only: 'delivery' },
  arrived: { label: 'Arrived', jobs: ['delivery', 'orders', 'store-manager'], from: ['ready', 'out_for_delivery'], stage: 'arrived' },
  verify: { label: 'Customer and order checked', jobs: ['orders', 'store-manager'], from: ['ready', 'arrived'], stage: 'arrived', reach: ['pickup_verified'], only: 'pickup' },
  hand_over: { label: 'Handed over', jobs: ['delivery', 'orders', 'store-manager'], from: ['arrived', 'out_for_delivery', 'ready'], stage: 'completed' },
};

/** May this person do it? People without jobs keep the access everyone had before. */
export function mayDo(user, jobs) {
  if (!user || user.role === 'admin' || !user.jobs?.length) return true;
  return user.jobs.some((job) => jobs.includes(job));
}

const CHEF_WORK = ['review_voice', 'start_preparing', 'start_decoration', 'send_quality', 'packed', 'ready'];
const DELIVERY_WORK = ['dispatch', 'arrived', 'hand_over'];
const samePerson = (person, user) => Boolean(person && user?._id && String(person._id || person) === String(user._id));
export function mayWorkOrder(user, order, action) {
  const rule = ORDER_ACTIONS[action];
  return Boolean(rule && (mayDo(user, rule.jobs)
    || CHEF_WORK.includes(action) && samePerson(order.chef, user)
    || order.fulfilment === 'delivery' && DELIVERY_WORK.includes(action) && samePerson(order.deliveryPerson, user)));
}

// Send the same permissions that the action endpoint enforces to the order drawer.
export function availableOrderActions(user, order) {
  if (['placed', 'cancelled'].includes(order.status)) return [];
  return Object.entries(ORDER_ACTIONS).filter(([action, rule]) => mayWorkOrder(user, order, action)
    && rule.from.includes(stageOf(order)) && (!rule.only || order.fulfilment === rule.only)).map(([action]) => action);
}

async function person(id, what) {
  const user = id ? await User.findOne({ _id: id, active: true }).select('name phone jobs').lean().catch(() => null) : null;
  if (!user) throw httpError(400, `Pick the ${what}.`);
  return user;
}

export async function orderAction(id, action, { user, body = {} }) {
  const rule = ORDER_ACTIONS[action];
  if (!rule) throw httpError(400, 'That step is not known.');
  const order = await Order.findById(id);
  if (!order) throw httpError(404, 'That order was not found.');
  if (!mayWorkOrder(user, order, action)) throw httpError(403, 'This step needs the matching Team job or assignment on this order. Ask an admin to check your assignment.');
  if (order.status === 'cancelled') throw httpError(409, 'This order was cancelled.');
  if (order.status === 'placed') throw httpError(409, 'Accept the order first.');
  if (rule.only && order.fulfilment !== rule.only) throw httpError(409, `This is a ${order.fulfilment} order.`);
  const stage = stageOf(order);
  if (!rule.from.includes(stage)) throw httpError(409, `This order is at “${ORDER_STAGES[stage]?.label || order.status}”, so that step does not fit now.`);
  // Test runs do not ring anybody's bell.
  const notify = order.isDemo ? async () => 0 : tell;
  const note = String(body.note || '').trim().slice(0, 500);
  if (rule.note && !note) throw httpError(400, 'Write what has to be corrected.');

  const set = {};
  let reach = [...(rule.reach || [])];
  let clear = [];
  let alone = false;
  let label = rule.label;
  let next = rule.stage;

  if (action === 'assign_chef') {
    const chef = await person(body.user, 'chef');
    set.chef = chef._id;
    label = `Chef: ${chef.name}`;
    if (stage === 'confirmed') next = 'chef_assigned';
    alone = true;
    await notify(chef._id, { title: `Cake to prepare: ${order.orderNo}`, body: order.items.map((i) => [i.name, i.flavour, i.weightKg && `${i.weightKg} kg`, i.eggless && 'eggless', i.cakeType].filter(Boolean).join(', ')).join('; '), ref: { type: 'order', id: order._id } });
  }
  if (action === 'review_voice') alone = true;
  if (action === 'send_quality') {
    clear = ['production_rejected'];
    if (stage === 'rework') reach.push('production_rework_done');
  }
  if (action === 'quality_approve') clear = ['production_rejected', 'production_rework_done'];
  if (action === 'quality_reject') clear = ['production_quality_check', 'production_approved', 'production_rework_done'];
  if (action === 'assign_delivery') {
    const rider = await person(body.user, 'delivery person');
    set.deliveryPerson = rider._id;
    label = `Delivery: ${rider.name}`;
    alone = true;
    await notify(rider._id, { title: `Delivery: ${order.orderNo}`, body: `${order.customerName}, ${order.address || ''}`.slice(0, 300), ref: { type: 'order', id: order._id } });
  }
  if (action === 'dispatch' && !order.deliveryPerson) throw httpError(409, 'Assign a delivery person first.');
  if (action === 'arrived') {
    reach = [order.fulfilment === 'pickup' ? 'pickup_arrived' : 'delivery_arrived'];
    label = order.fulfilment === 'pickup' ? 'Customer arrived at the store' : 'Reached the customer';
    if (order.fulfilment === 'delivery' && stage !== 'out_for_delivery') throw httpError(409, 'Mark the order out for delivery first.');
  }
  if (action === 'verify') {
    const code = String(body.code || '').trim().toUpperCase();
    const digits = code.replace(/\D/g, '');
    if (code !== order.orderNo.toUpperCase() && !(digits.length >= 4 && phoneKey(order.phone)?.endsWith(digits.slice(-10)))) throw httpError(400, 'That order ID or phone number does not match this order.');
  }
  if (action === 'hand_over') {
    const due = Math.round((order.total - order.amountPaid) * 100) / 100;
    if (due > 0) throw httpError(409, `${rupees(due)} is still to be collected. Record the payment first.`);
    if (order.fulfilment === 'pickup' && !order.milestones?.pickup_verified) throw httpError(409, 'Check the customer’s order ID or phone number first.');
    if (order.fulfilment === 'delivery' && stage === 'ready') throw httpError(409, 'Mark the order out for delivery first.');
    reach = [order.fulfilment === 'pickup' ? 'pickup_handed_over' : 'delivery_confirmed', 'order_completed'];
    label = order.fulfilment === 'pickup' ? 'Cake handed over' : 'Delivered';
  }

  const actor = { by: user?._id, byName: user?.name || 'Vera' };
  const push = {};
  if (next && next !== stage) {
    const status = ORDER_STAGES[next].status;
    set.stage = next;
    if (status !== order.status) {
      set.status = status;
      push.statusHistory = { status, ...actor, at: new Date() };
    }
  }
  push.stageHistory = { stage: next || stage, label, note: note || undefined, ...actor, at: new Date() };
  const saved = await reachOrder(order._id, reach, { set, push, clear, alone });
  void audit(`order.${action}`, { ...actor, order: order._id, orderNo: order.orderNo, ...(note ? { note } : {}) });
  if (order.lead && (set.status || action === 'hand_over')) await reachLead(order.lead, [], { quiet: true, activity: [{ text: `Order ${order.orderNo}: ${label}`, ...actor }] });
  if (action === 'send_quality') await notify((await peopleFor(['store-manager'])).map((p) => p._id), { title: `Quality check: ${order.orderNo}`, body: 'A cake is waiting to be checked.', ref: { type: 'order', id: order._id } });
  if (action === 'quality_reject' && order.chef) await notify(order.chef, { title: `Correction: ${order.orderNo}`, body: note, ref: { type: 'order', id: order._id } });
  return saved;
}

const STATUS_REACH = {
  accepted: { stage: 'confirmed', reach: ['order_created', 'order_accepted'] },
  preparing: { stage: 'in_preparation', reach: ['production_preparing'] },
  ready: { stage: 'ready', reach: ['order_ready'] },
  delivered: { stage: 'completed' },
};
const LATER = {
  accepted: ['production_preparing', 'production_decoration', 'production_quality_check', 'production_approved', 'production_rejected', 'production_packed', 'order_ready', 'pickup_arrived', 'pickup_verified', 'pickup_handed_over', 'delivery_dispatched', 'delivery_arrived', 'delivery_confirmed', 'order_completed', 'order_cancelled'],
};
LATER.preparing = LATER.accepted.slice(1);
LATER.ready = LATER.accepted.slice(7);
LATER.delivered = ['order_cancelled'];

/** The board's simple New → Accepted → Preparing → Ready → Delivered control, kept in step with the stages. */
export async function followStatus(order, status, actor) {
  if (status === 'cancelled') {
    if (order.lead) await reachLead(order.lead, ['order_cancelled'], { quiet: true, activity: [{ text: `Order ${order.orderNo} cancelled`, ...actor }] });
    return reachOrder(order._id, ['order_cancelled'], { alone: true, push: { stageHistory: { label: 'Cancelled', ...actor, at: new Date() } } });
  }
  const step = STATUS_REACH[status];
  if (!step) return order;
  const inStep = ORDER_STAGES[order.stage]?.status === status;
  const reach = step.reach || [order.fulfilment === 'pickup' ? 'pickup_handed_over' : 'delivery_confirmed', 'order_completed'];
  if (status === 'accepted' && order.lead) await reachLead(order.lead, ['order_accepted'], { set: { order: order._id } });
  return reachOrder(order._id, reach, {
    clear: LATER[status],
    set: inStep ? {} : { stage: step.stage },
    push: { stageHistory: { stage: step.stage, label: ORDER_STAGES[step.stage].label, ...actor, at: new Date() } },
    ...(status === 'accepted' ? { alone: true } : {}),
  });
}

/**
 * Which production list an order belongs to now. Early orders (due before "morningUntil") are made
 * the evening before, so tomorrow's morning cakes are on tonight's list today.
 */
export async function productionPanel(order, now = new Date()) {
  const bot = (await ensureSettings()).bot || {};
  const today = startOfDay(now);
  const tomorrow = addDays(today, 1);
  const due = new Date(order.dueAt);
  const [h, m] = String(bot.morningUntil || '12:00').split(':').map(Number);
  if (due < tomorrow) return 'today';
  if (due < addDays(tomorrow, 1)) {
    const minutes = due.getHours() * 60 + due.getMinutes();
    if (minutes < h * 60 + m) return 'tomorrow';
    // A cake that takes longer than the time left tomorrow has to start today.
    if (due.getTime() - (bot.prepHours ?? 6) * 3600000 < tomorrow.getTime()) return 'today';
  }
  return 'future';
}

// Planned orders whose day has come. Runs every minute (index.js).
export async function releasePlanned() {
  const soon = await Order.find({ status: 'accepted', 'milestones.production_due': null, 'milestones.order_created': { $ne: null }, dueAt: { $lt: addDays(startOfDay(), 2) } })
    .select('dueAt orderNo')
    .limit(200)
    .lean();
  for (const order of soon) if ((await productionPanel(order)) !== 'future') await reachOrder(order._id, ['production_due'], { alone: true });
}
