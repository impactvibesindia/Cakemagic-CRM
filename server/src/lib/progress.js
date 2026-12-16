import { LEAD_STAGES, ORDER_STAGES } from '../constants.js';
import { Lead } from '../models/Lead.js';
import { Order } from '../models/Order.js';
import { ensureSettings } from '../models/Setting.js';
import { broadcast } from './live.js';
import { queueUpdate } from './outbox.js';

// What has happened on an enquiry and its order, as named milestones with the time they happened.
// The WhatsApp workflow waits for these. Because it asks "has this happened?" instead of listening
// for a single message, nothing is lost when a message is missed, a server restarts, or staff jump
// ahead: reaching a later step fills in the steps before it.

const LEAD_CHAIN = [
  'lead_assigned',
  'lead_reviewed',
  'lead_consulted',
  'lead_feasible',
  'quotation_weight',
  'quotation_flavour',
  'quotation_price',
  'quotation_extras',
  'quotation_generated',
  'quotation_sent',
  'quotation_accepted',
  'payment_verified',
  'order_created',
];
const KITCHEN = [
  'order_chef_assigned',
  'production_voice_reviewed',
  'production_preparing',
  'production_decoration',
  'production_quality_check',
  'production_approved',
  'production_packed',
  'order_ready',
];
const ORDER_CHAIN = {
  pickup: [...KITCHEN, 'pickup_arrived', 'pickup_verified', 'payment_balance_cleared', 'pickup_handed_over', 'order_completed'],
  delivery: [...KITCHEN, 'delivery_assigned', 'delivery_dispatched', 'delivery_arrived', 'payment_balance_cleared', 'delivery_confirmed', 'order_completed'],
};

const fill = (chain, names) => {
  const last = Math.max(...names.map((name) => chain.indexOf(name)));
  return [...new Set([...(last > 0 ? chain.slice(0, last) : []), ...names])];
};

function patchFor(current, names, clear) {
  const now = new Date();
  const $set = {};
  const $unset = {};
  for (const name of names) if (!current?.[name] && !clear.includes(name)) $set[`milestones.${name}`] = now;
  for (const name of clear) if (current?.[name]) $unset[`milestones.${name}`] = 1;
  return { $set, $unset };
}

const compact = (update) => {
  for (const key of Object.keys(update)) if (!Object.keys(update[key] || {}).length) delete update[key];
  return update;
};

/** Tells open screens and the WhatsApp workflow that this lead or order changed. */
export async function changed({ lead, order, reached = [], data }) {
  if (lead) broadcast('lead', { id: String(lead._id || lead), reached });
  if (order) broadcast('order', { id: String(order._id || order), reached });
  await queueUpdate({ lead, order, reached, data });
}

/**
 * Records milestones on a lead. `alone` skips filling in the steps before them, `clear` forgets
 * steps that have to happen again (a new quotation round). `set` and `activity` are saved with it.
 */
export async function reachLead(id, names = [], { clear = [], set = {}, unset = {}, activity = [], alone = false, quiet = false } = {}) {
  const lead = await Lead.findById(id).select('milestones').lean();
  if (!lead) return null;
  const all = alone || !names.some((name) => LEAD_CHAIN.includes(name)) ? names : fill(LEAD_CHAIN, names.filter((name) => LEAD_CHAIN.includes(name))).concat(names);
  const patch = patchFor(lead.milestones, [...new Set(all)], clear);
  const update = compact({
    $set: { ...patch.$set, ...set },
    $unset: { ...patch.$unset, ...unset },
    $push: activity.length ? { activity: { $each: activity.map((a) => ({ kind: 'system', ...a })) } } : {},
  });
  const saved = Object.keys(update).length ? await Lead.findByIdAndUpdate(id, update, { returnDocument: 'after' }) : await Lead.findById(id);
  if (!quiet) await changed({ lead: saved, reached: names });
  return saved;
}

export async function reachOrder(id, names = [], { clear = [], set = {}, push = {}, alone = false, quiet = false } = {}) {
  const order = await Order.findById(id).select('milestones fulfilment total amountPaid').lean();
  if (!order) return null;
  const chain = ORDER_CHAIN[order.fulfilment] || ORDER_CHAIN.pickup;
  let all = alone || !names.some((name) => chain.includes(name)) ? names : fill(chain, names.filter((name) => chain.includes(name))).concat(names);
  // The balance counts as cleared only when the money is really in.
  const owed = (order.total || 0) - (order.amountPaid || 0) > 0.009;
  if (owed && !names.includes('payment_balance_cleared')) all = all.filter((name) => name !== 'payment_balance_cleared');
  const patch = patchFor(order.milestones, [...new Set(all)], clear);
  const update = compact({ $set: { ...patch.$set, ...set }, $unset: patch.$unset, $push: push });
  const saved = Object.keys(update).length ? await Order.findByIdAndUpdate(id, update, { returnDocument: 'after' }) : await Order.findById(id);
  if (!quiet) await changed({ lead: saved.lead, order: saved, reached: names });
  return saved;
}

// The pipeline column a bot step uses: the admin's choice, or the CRM's own.
export async function statusForStage(stage) {
  const settings = await ensureSettings();
  return settings.bot?.stageStatus?.[stage] || LEAD_STAGES[stage]?.status;
}

/** Moves a lead to a bot step and its pipeline column, with a line in the timeline. */
export async function setLeadStage(id, stage, { byName = 'Vera', by, note, reach = [], set = {}, ...options } = {}) {
  const info = LEAD_STAGES[stage];
  const lead = await Lead.findById(id).select('stage status').lean();
  if (!lead || !info) return null;
  const status = (await statusForStage(stage)) || lead.status;
  const fresh = lead.stage !== stage;
  return reachLead(id, reach, {
    ...options,
    set: { stage, status, ...set },
    activity: fresh || note ? [{ kind: 'status', text: note || info.label, byName, by }] : [],
  });
}

// A person dragged the lead on the board: the bot's step follows the column they chose.
export function stageForStatus(lead, status) {
  if (lead.stage && LEAD_STAGES[lead.stage]?.status === status) return lead.stage;
  if (!lead.stage && !lead.enquiryId) return undefined;
  return { new: 'new', contacted: 'in_progress', tasting: 'consulting', quoted: 'quotation_sent', won: 'converted', lost: 'lost' }[status];
}

export const orderStageStatus = (stage) => ORDER_STAGES[stage]?.status;
