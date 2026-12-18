import mongoose from 'mongoose';
import { ORDER_STATUSES } from '../constants.js';
import { searchRegex } from './http.js';
import { compact, dateValue } from './input.js';

// The order list and its overview must count exactly the same search and due-date filters.
export function orderFilters(query = {}) {
  const filter = {};
  const rx = searchRegex(query.q);
  if (rx) filter.$or = ['orderNo', 'customerName', 'phone', 'items.name', 'items.flavour', 'items.cakeType', 'items.cakeCategory', 'items.messageOnCake'].map((key) => ({ [key]: rx }));
  if (query.status) {
    const statuses = String(query.status).split(',').filter((status) => ORDER_STATUSES.includes(status));
    if (statuses.length) filter.status = { $in: statuses };
  }
  if (['unpaid', 'partial', 'paid'].includes(query.payment)) filter.paymentStatus = query.payment;
  if (query.payment === 'pending') {
    filter.$and = [{ status: { $ne: 'cancelled' } }, { $expr: { $gt: [{ $subtract: [{ $ifNull: ['$total', 0] }, { $ifNull: ['$amountPaid', 0] }] }, 0] } }];
  }
  // Aggregations do not cast IDs automatically, unlike Mongoose find().
  if (query.customer && mongoose.isValidObjectId(query.customer)) filter.customer = new mongoose.Types.ObjectId(String(query.customer));
  const from = dateValue(query.from || undefined, 'From');
  const to = dateValue(query.to || undefined, 'To');
  if (from || to) filter.dueAt = compact({ $gte: from || undefined, $lt: to || undefined });
  return filter;
}
