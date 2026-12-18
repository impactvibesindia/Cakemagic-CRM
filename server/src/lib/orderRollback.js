import { ORDER_STAGES } from '../constants.js';
import { Outbox } from '../models/BotLink.js';
import { Order } from '../models/Order.js';
import { audit } from '../models/Work.js';
import { httpError } from './http.js';
import { stageOf } from './orderFlow.js';
import { changed } from './progress.js';

function stagePath(order) {
  return ['confirmed', ...(order.chef || stageOf(order) === 'chef_assigned' ? ['chef_assigned'] : []), 'in_preparation', 'decoration', 'quality_check', 'packing', 'ready', ...(order.fulfilment === 'delivery' ? ['out_for_delivery'] : []), 'arrived', 'completed'];
}

export function previousOrderStages(order) {
  if (['placed', 'cancelled'].includes(order.status)) return [];
  const path = stagePath(order), stage = stageOf(order);
  const end = stage === 'rework' ? path.indexOf('quality_check') + 1 : path.indexOf(stage);
  return path.slice(0, Math.max(0, end)).map((key) => ({ key, label: ORDER_STAGES[key].label }));
}

const PROGRESS = {
  production_preparing: 'in_preparation', production_decoration: 'decoration', production_quality_check: 'quality_check',
  production_approved: 'packing', production_packed: 'ready', order_ready: 'ready',
  delivery_dispatched: 'out_for_delivery', delivery_arrived: 'arrived', pickup_arrived: 'arrived',
  pickup_verified: 'completed', pickup_handed_over: 'completed', delivery_confirmed: 'completed', order_completed: 'completed',
};

export async function returnOrderStage(id, body, user) {
  if (user?.role !== 'admin') throw httpError(403, 'Only an admin can return an order to an earlier stage.');
  const order = await Order.findById(id);
  if (!order) throw httpError(404, 'That order was not found.');
  const from = stageOf(order), to = String(body.stage || '');
  if (body.expectedStage !== from) throw httpError(409, 'The order changed. Refresh it before returning to an earlier stage.');
  if (!previousOrderStages(order).some((stage) => stage.key === to)) throw httpError(409, 'Choose an earlier stage of this order.');
  const path = stagePath(order), rank = path.indexOf(to);
  const clear = [...Object.entries(PROGRESS).filter(([, stage]) => path.indexOf(stage) < 0 || path.indexOf(stage) > rank).map(([name]) => name), 'production_rejected', 'production_rework_done'];
  const status = ORDER_STAGES[to].status, actor = { by: user._id, byName: user.name }, at = new Date();
  const push = { stageHistory: { stage: to, label: `Returned to ${ORDER_STAGES[to].label}`, note: `From ${ORDER_STAGES[from]?.label || from}`, ...actor, at } };
  if (status !== order.status) push.statusHistory = { status, ...actor, at };
  // Compare the version read above: do not overwrite a newer stage change or payment.
  const saved = await Order.findOneAndUpdate({ _id: order._id, status: order.status, stage: order.stage ?? null, updatedAt: order.updatedAt }, {
    $set: { stage: to, status }, $unset: Object.fromEntries(clear.map((name) => [`milestones.${name}`, 1])), $push: push,
  }, { returnDocument: 'after' });
  if (!saved) throw httpError(409, 'The order changed. Refresh it before returning to an earlier stage.');
  // A queued notification must not claim that a now-reverted step is still complete.
  await Outbox.updateMany({ order: saved._id, event: 'crm.changed', status: 'pending' }, { $pull: { reached: { $in: clear } } });
  await audit('order.return_stage', { ...actor, order: saved._id, orderNo: saved.orderNo, from, to });
  await changed({ lead: saved.lead, order: saved, data: { returnedStage: { from, to } } });
  return saved;
}
