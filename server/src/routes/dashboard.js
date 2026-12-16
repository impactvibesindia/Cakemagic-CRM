import { Router } from 'express';
import { LEAD_SOURCES, LEAD_STAGES, LEAD_STATUSES, OPEN_LEAD_STATUSES, RATINGS } from '../constants.js';
import { addDays, startOfDay } from '../lib/http.js';
import { nextOccasion } from '../lib/occasions.js';
import { Customer } from '../models/Customer.js';
import { Lead } from '../models/Lead.js';
import { Order } from '../models/Order.js';
import { Payment } from '../models/Payment.js';
import { Quotation } from '../models/Quotation.js';
import { ensureSettings } from '../models/Setting.js';
import { User } from '../models/User.js';
import { SupportTask } from '../models/Work.js';

const router = Router();
const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

function dayKey(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

const countsBy = (rows, keys) => {
  const out = Object.fromEntries(keys.map((k) => [k, 0]));
  for (const row of rows) if (row._id in out) out[row._id] = row.count;
  return out;
};

router.get('/', async (req, res) => {
  const today = startOfDay();
  const tomorrow = addDays(today, 1);
  const monthStart = new Date(today.getFullYear(), today.getMonth(), 1);
  const nextMonth = new Date(today.getFullYear(), today.getMonth() + 1, 1);
  const days30 = addDays(today, -29);
  const notCancelled = { status: { $ne: 'cancelled' } };

  const [
    settings,
    dueToday,
    monthAgg,
    balanceAgg,
    sourceRows,
    statusRows,
    newLeads7,
    closedRows,
    weekRows,
    followUps,
    customers,
    topFlavours,
    recentLeads,
  ] = await Promise.all([
    ensureSettings(),
    Order.find({ dueAt: { $gte: today, $lt: tomorrow }, ...notCancelled })
      .sort({ dueAt: 1 })
      .select('orderNo customerName phone dueAt status items fulfilment total amountPaid paymentStatus')
      .lean(),
    Order.aggregate([
      { $match: { dueAt: { $gte: monthStart, $lt: nextMonth }, ...notCancelled } },
      { $group: { _id: null, revenue: { $sum: '$total' }, collected: { $sum: '$amountPaid' }, orders: { $sum: 1 } } },
    ]),
    Order.aggregate([
      { $match: { ...notCancelled, paymentStatus: { $ne: 'paid' } } },
      { $group: { _id: null, amount: { $sum: { $subtract: ['$total', '$amountPaid'] } }, orders: { $sum: 1 } } },
    ]),
    Lead.aggregate([{ $match: { createdAt: { $gte: days30 } } }, { $group: { _id: '$source', count: { $sum: 1 } } }]),
    Lead.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
    Lead.countDocuments({ createdAt: { $gte: addDays(today, -6) } }),
    Lead.aggregate([
      { $match: { updatedAt: { $gte: days30 }, status: { $in: ['won', 'lost'] } } },
      { $group: { _id: '$status', count: { $sum: 1 } } },
    ]),
    Order.aggregate([
      { $match: { dueAt: { $gte: today, $lt: addDays(today, 7) }, ...notCancelled } },
      {
        $group: {
          _id: { $dateToString: { format: '%Y-%m-%d', date: '$dueAt', timezone } },
          count: { $sum: 1 },
          value: { $sum: '$total' },
        },
      },
    ]),
    Lead.find({ status: { $in: OPEN_LEAD_STATUSES }, followUpAt: { $lt: tomorrow } })
      .sort({ followUpAt: 1 })
      .limit(8)
      .select('name phone handle source followUpAt status occasion eventDate')
      .lean(),
    Customer.find({ $or: [{ birthday: { $ne: null } }, { anniversary: { $ne: null } }] })
      .select('name phone birthday anniversary favouriteFlavour')
      .lean(),
    Order.aggregate([
      { $match: { createdAt: { $gte: addDays(today, -89) }, ...notCancelled } },
      { $unwind: '$items' },
      { $match: { 'items.flavour': { $nin: [null, ''] } } },
      { $group: { _id: { $toLower: '$items.flavour' }, label: { $first: '$items.flavour' }, count: { $sum: '$items.quantity' } } },
      { $sort: { count: -1 } },
      { $limit: 5 },
    ]),
    Lead.find().sort({ createdAt: -1 }).limit(6).select('name source status occasion cake createdAt').lean(),
  ]);

  const weekMap = new Map(weekRows.map((r) => [r._id, r]));
  const week = Array.from({ length: 7 }, (_, i) => {
    const date = addDays(today, i);
    const row = weekMap.get(dayKey(date));
    return { date, count: row?.count || 0, value: row?.value || 0 };
  });

  const celebrations = customers
    .map((c) => ({ _id: c._id, name: c.name, phone: c.phone, favouriteFlavour: c.favouriteFlavour, ...nextOccasion(c) }))
    .filter((c) => c.type && c.inDays <= 14)
    .sort((a, b) => a.inDays - b.inDays)
    .slice(0, 8);

  const closed = countsBy(closedRows, ['won', 'lost']);

  res.json({
    capacity: settings.dailyCapacity || 15,
    today: { orders: dueToday, count: dueToday.length },
    month: monthAgg[0] || { revenue: 0, collected: 0, orders: 0 },
    balance: balanceAgg[0] || { amount: 0, orders: 0 },
    leads: {
      bySource: countsBy(sourceRows, LEAD_SOURCES),
      byStatus: countsBy(statusRows, LEAD_STATUSES),
      new7: newLeads7,
      won30: closed.won,
      lost30: closed.lost,
    },
    week,
    followUps,
    celebrations,
    topFlavours: topFlavours.map((f) => ({ flavour: f.label, count: f.count })),
    recentLeads,
  });
});

// Sales and WhatsApp results for the last N days. Every number is counted from the records.
router.get('/sales', async (req, res) => {
  const days = [7, 30, 90, 365].includes(Number(req.query.days)) ? Number(req.query.days) : 30;
  const from = addDays(startOfDay(), 1 - days);
  const real = { isDemo: { $ne: true } };
  const made = { ...real, createdAt: { $gte: from } };
  const owed = { $subtract: ['$total', '$amountPaid'] };

  const [stageRows, enquiries, whatsapp, confirmed, assigned, won, lost, unassigned, quoteRows, dueRows, paidRows, orderRows, ratingRows, openTasks, people, perPerson, quotesPerPerson] = await Promise.all([
    Lead.aggregate([{ $match: { ...real, status: { $in: OPEN_LEAD_STATUSES } } }, { $group: { _id: { $ifNull: ['$stage', '$status'] }, count: { $sum: 1 } } }]),
    Lead.countDocuments(made),
    Lead.countDocuments({ ...made, source: 'whatsapp' }),
    Lead.countDocuments({ ...made, enquiryId: { $exists: true } }),
    Lead.countDocuments({ ...made, assignedTo: { $ne: null } }),
    Lead.countDocuments({ ...made, status: 'won' }),
    Lead.countDocuments({ ...made, status: 'lost' }),
    Lead.countDocuments({ ...real, status: { $in: OPEN_LEAD_STATUSES }, assignedTo: null }),
    Quotation.aggregate([{ $match: { ...made, status: { $in: ['sent', 'accepted', 'changes', 'declined', 'expired'] } } }, { $group: { _id: '$status', count: { $sum: 1 }, value: { $sum: '$total' } } }]),
    Payment.aggregate([{ $match: { ...real, status: 'pending' } }, { $group: { _id: null, count: { $sum: 1 }, amount: { $sum: '$amount' } } }]),
    Order.aggregate([{ $match: { ...real, status: { $ne: 'cancelled' } } }, { $unwind: '$payments' }, { $match: { 'payments.at': { $gte: from } } }, { $group: { _id: null, amount: { $sum: '$payments.amount' } } }]),
    Order.aggregate([{ $match: real }, { $group: { _id: { status: '$status', fulfilment: '$fulfilment', out: { $in: ['$stage', ['out_for_delivery', 'arrived']] } }, count: { $sum: 1 }, balance: { $sum: owed }, recent: { $sum: { $cond: [{ $gte: ['$createdAt', from] }, 1, 0] } } } }]),
    Order.aggregate([{ $match: { ...real, 'feedback.at': { $gte: from } } }, { $group: { _id: '$feedback.rating', count: { $sum: 1 } } }]),
    SupportTask.countDocuments({ status: 'open' }),
    User.find({ active: true }).select('name jobs role').lean(),
    Lead.aggregate([{ $match: { ...made, assignedTo: { $ne: null } } }, { $group: { _id: '$assignedTo', leads: { $sum: 1 }, won: { $sum: { $cond: [{ $eq: ['$status', 'won'] }, 1, 0] } }, lost: { $sum: { $cond: [{ $eq: ['$status', 'lost'] }, 1, 0] } } } }]),
    Order.aggregate([{ $match: { ...made, salesperson: { $ne: null }, status: { $ne: 'cancelled' } } }, { $group: { _id: '$salesperson', orders: { $sum: 1 }, value: { $sum: '$total' } } }]),
  ]);

  const sum = (test) => orderRows.filter((row) => test(row._id)).reduce((total, row) => total + row.count, 0);
  const sales = new Map(quotesPerPerson.map((row) => [String(row._id), row]));
  const names = new Map(people.map((u) => [String(u._id), u]));
  const closed = won + lost;
  // Leads typed in by hand have no bot step: they count under the first step of their column.
  const stageCount = new Map();
  for (const row of stageRows) {
    const id = LEAD_STAGES[row._id] ? row._id : Object.keys(LEAD_STAGES).find((key) => LEAD_STAGES[key].status === row._id);
    if (id) stageCount.set(id, (stageCount.get(id) || 0) + row.count);
  }
  res.json({
    days,
    leads: {
      enquiries,
      whatsapp,
      confirmed,
      assigned,
      unassigned,
      won,
      lost,
      conversion: closed ? Math.round((won / closed) * 100) : null,
      byStage: Object.entries(LEAD_STAGES).filter(([id]) => !['converted', 'lost'].includes(id)).map(([id, stage]) => ({ id, label: stage.label, count: stageCount.get(id) || 0 })),
    },
    quotations: { sent: quoteRows.reduce((total, row) => total + row.count, 0), value: quoteRows.reduce((total, row) => total + row.value, 0), accepted: quoteRows.find((row) => row._id === 'accepted')?.count || 0 },
    payments: { pending: dueRows[0]?.count || 0, pendingAmount: dueRows[0]?.amount || 0, received: paidRows[0]?.amount || 0 },
    orders: {
      made: orderRows.filter((row) => row._id.status !== 'cancelled').reduce((total, row) => total + row.recent, 0),
      confirmed: sum((r) => r.status === 'accepted'),
      production: sum((r) => r.status === 'preparing'),
      readyPickup: sum((r) => r.status === 'ready' && r.fulfilment === 'pickup'),
      pendingDelivery: sum((r) => r.status === 'ready' && r.fulfilment === 'delivery' && !r.out),
      outForDelivery: sum((r) => r.status === 'ready' && r.fulfilment === 'delivery' && r.out),
      completed: orderRows.filter((row) => row._id.status === 'delivered').reduce((total, row) => total + row.recent, 0),
    },
    feedback: Object.entries(RATINGS).map(([id, label]) => ({ id, label, count: ratingRows.find((row) => row._id === id)?.count || 0 })),
    openTasks,
    team: perPerson
      .map((row) => ({ _id: row._id, name: names.get(String(row._id))?.name || 'Removed member', leads: row.leads, won: row.won, lost: row.lost, conversion: row.won + row.lost ? Math.round((row.won / (row.won + row.lost)) * 100) : null, orders: sales.get(String(row._id))?.orders || 0, value: sales.get(String(row._id))?.value || 0 }))
      .sort((a, b) => b.value - a.value || b.won - a.won),
  });
});

export default router;
