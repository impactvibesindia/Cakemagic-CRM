import { OLD_ORDER_STATUSES } from '../constants.js';
import { Order } from '../models/Order.js';

// Orders saved with the old status names (confirmed, baking, decorating, out-for-delivery)
// are moved to the new ones. Safe to run on every start: it does nothing once done.
export async function migrateOrderStatuses() {
  const orders = Order.collection;
  let moved = 0;
  for (const [from, to] of Object.entries(OLD_ORDER_STATUSES)) {
    const a = await orders.updateMany({ status: from }, { $set: { status: to } });
    await orders.updateMany({ 'statusHistory.status': from }, { $set: { 'statusHistory.$[h].status': to } }, { arrayFilters: [{ 'h.status': from }] });
    moved += a.modifiedCount;
  }
  if (moved) console.log(`Moved ${moved} order(s) to the new status names.`);
}
