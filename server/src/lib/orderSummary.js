export const EMPTY_ORDER_SUMMARY = {
  orders: 0, placed: 0, accepted: 0, preparing: 0, ready: 0, pending: 0,
  completed: 0, delivered: 0, pickedUp: 0, cancelled: 0, overdue: 0,
  paymentPending: 0, unpaid: 0, partial: 0, paid: 0,
  orderValue: 0, collected: 0, balance: 0,
};

// Count every matching order in MongoDB, independently of the list's 1,000-row limit.
// Sum whole paise per order, and exclude cancelled orders from all payment figures.
export function orderSummaryPipeline(filter, now = new Date()) {
  const isStatus = (status) => ({ $eq: ['$status', status] });
  const active = { $in: ['$status', ['placed', 'accepted', 'preparing', 'ready']] };
  const live = { $ne: ['$status', 'cancelled'] };
  const total = { $round: [{ $multiply: [{ $ifNull: ['$total', 0] }, 100] }, 0] };
  const paid = { $round: [{ $multiply: [{ $ifNull: ['$amountPaid', 0] }, 100] }, 0] };
  const balance = { $max: [0, { $subtract: [total, paid] }] };
  const owing = { $and: [live, { $gt: [balance, 0] }] };
  const count = (condition) => ({ $sum: { $cond: [condition, 1, 0] } });
  const sum = (amount) => ({ $sum: { $cond: [live, amount, 0] } });
  return [
    { $match: filter },
    { $group: {
      _id: null,
      orders: { $sum: 1 },
      ...Object.fromEntries(['placed', 'accepted', 'preparing', 'ready', 'cancelled'].map((status) => [status, count(isStatus(status))])),
      pending: count(active),
      completed: count(isStatus('delivered')),
      delivered: count({ $and: [isStatus('delivered'), { $ne: ['$fulfilment', 'pickup'] }] }),
      pickedUp: count({ $and: [isStatus('delivered'), { $eq: ['$fulfilment', 'pickup'] }] }),
      overdue: count({ $and: [active, { $ne: ['$dueAt', null] }, { $lt: ['$dueAt', now] }] }),
      paymentPending: count(owing),
      unpaid: count({ $and: [owing, { $lte: [paid, 0] }] }),
      partial: count({ $and: [owing, { $gt: [paid, 0] }] }),
      paid: count({ $and: [live, { $lte: [balance, 0] }] }),
      orderValue: sum(total),
      collected: sum(paid),
      balance: sum(balance),
    } },
    { $project: { _id: 0, ...Object.fromEntries(Object.keys(EMPTY_ORDER_SUMMARY).map((key) => [key, ['orderValue', 'collected', 'balance'].includes(key) ? { $divide: ['$' + key, 100] } : 1])) } },
  ];
}
