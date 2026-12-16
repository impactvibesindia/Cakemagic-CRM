import { Router } from 'express';
import mongoose from 'mongoose';
import { LEAD_SOURCES, LEAD_STAGES, LEAD_STATUSES, OCCASIONS, OPEN_LEAD_STATUSES, ORDER_TYPES, PRIORITIES } from '../constants.js';
import { assignLead } from '../lib/assign.js';
import { addDays, assertId, httpError, searchRegex, startOfDay } from '../lib/http.js';
import { compact, dateValue, idValue, numberValue, oneOf, textValue } from '../lib/input.js';
import { announceRemoved } from '../lib/outbox.js';
import { changed, reachLead, stageForStatus } from '../lib/progress.js';
import { requireAdmin } from '../middleware/auth.js';
import { Customer } from '../models/Customer.js';
import { Lead } from '../models/Lead.js';

const router = Router();

const STATUS_LABEL = {
  new: 'New',
  contacted: 'Contacted',
  tasting: 'Tasting / design',
  quoted: 'Quoted',
  won: 'Won',
  lost: 'Lost',
};

function leadInput(body = {}) {
  const data = compact({
    name: textValue(body.name),
    phone: textValue(body.phone),
    email: textValue(body.email),
    handle: textValue(body.handle)?.replace(/^@/, ''),
    source: oneOf(body.source, LEAD_SOURCES, 'Source'),
    status: oneOf(body.status, LEAD_STATUSES, 'Status'),
    occasion: oneOf(body.occasion, OCCASIONS, 'Occasion'),
    eventDate: dateValue(body.eventDate, 'Event date'),
    budget: numberValue(body.budget, 'Budget', { max: 10000000 }),
    message: textValue(body.message),
    followUpAt: dateValue(body.followUpAt, 'Follow-up date'),
    assignedTo: idValue(body.assignedTo, 'Assigned person'),
    lostReason: textValue(body.lostReason),
    orderType: body.orderType === '' ? undefined : oneOf(body.orderType, Object.keys(ORDER_TYPES), 'Order type'),
    occasionText: textValue(body.occasionText),
    fulfilment: body.fulfilment === '' ? undefined : oneOf(body.fulfilment, ['delivery', 'pickup'], 'Pickup or delivery'),
    store: idValue(body.store, 'Store'),
    dueAt: dateValue(body.dueAt, 'Required date'),
    address: textValue(body.address),
    receiverName: textValue(body.receiverName),
    receiverPhone: textValue(body.receiverPhone),
    cakeMessage: textValue(body.cakeMessage),
    instructions: textValue(body.instructions),
    priority: oneOf(body.priority, PRIORITIES, 'Priority'),
    tags: Array.isArray(body.tags) ? [...new Set(body.tags.map((t) => String(t).trim().slice(0, 40)).filter(Boolean))].slice(0, 20) : undefined,
  });
  if (body.cake && typeof body.cake === 'object') {
    data.cake = compact({
      flavour: textValue(body.cake.flavour),
      weightKg: numberValue(body.cake.weightKg, 'Cake weight', { max: 100 }),
      tiers: numberValue(body.cake.tiers, 'Tiers', { min: 1, max: 6 }),
      eggless: body.cake.eggless === undefined ? undefined : Boolean(body.cake.eggless),
      theme: textValue(body.cake.theme),
    });
  }
  return data;
}

function actor(req) {
  return { by: req.user._id, byName: req.user.name };
}

router.get('/', async (req, res) => {
  const filter = {};
  const rx = searchRegex(req.query.q);
  if (rx) filter.$or = [{ name: rx }, { phone: rx }, { handle: rx }, { email: rx }, { 'cake.flavour': rx }, { enquiryId: rx }, { tags: rx }];

  if (req.query.status) {
    const statuses = String(req.query.status).split(',').filter((s) => LEAD_STATUSES.includes(s));
    if (statuses.length) filter.status = { $in: statuses };
  }
  if (req.query.assignedTo === 'me') filter.assignedTo = req.user._id;
  else if (req.query.assignedTo && mongoose.isValidObjectId(req.query.assignedTo)) {
    filter.assignedTo = new mongoose.Types.ObjectId(String(req.query.assignedTo));
  }
  if (req.query.stage && LEAD_STAGES[req.query.stage]) filter.stage = req.query.stage;
  if (req.query.priority && PRIORITIES.includes(req.query.priority)) filter.priority = req.query.priority;
  if (req.query.waiting === 'yes') filter.stage = 'awaiting_salesperson';
  if (req.query.followUp === 'due') {
    filter.followUpAt = { $lt: addDays(startOfDay(), 1) };
    filter.status = { $in: OPEN_LEAD_STATUSES };
  }

  // Source counts use every filter except the source itself, so the source cakes stay useful.
  const countFilter = { ...filter };
  if (req.query.source && LEAD_SOURCES.includes(req.query.source)) filter.source = req.query.source;

  const [leads, sourceCounts] = await Promise.all([
    Lead.find(filter)
      .sort({ updatedAt: -1 })
      .limit(500)
      .select('-activity -milestones -automation -assignments -websiteToken -openKey')
      .populate('assignedTo', 'name')
      .lean(),
    Lead.aggregate([{ $match: countFilter }, { $group: { _id: '$source', count: { $sum: 1 } } }]),
  ]);

  const bySource = Object.fromEntries(LEAD_SOURCES.map((s) => [s, 0]));
  for (const row of sourceCounts) bySource[row._id] = row.count;
  res.json({ leads, bySource });
});

// Leads per source: all time, last 30 days, and when the latest one arrived.
router.get('/channel-stats', async (req, res) => {
  const since = addDays(startOfDay(), -29);
  const rows = await Lead.aggregate([
    {
      $group: {
        _id: '$source',
        total: { $sum: 1 },
        last30: { $sum: { $cond: [{ $gte: ['$createdAt', since] }, 1, 0] } },
        won: { $sum: { $cond: [{ $eq: ['$status', 'won'] }, 1, 0] } },
        lastAt: { $max: '$createdAt' },
      },
    },
  ]);
  const stats = Object.fromEntries(LEAD_SOURCES.map((s) => [s, { total: 0, last30: 0, won: 0, lastAt: null }]));
  for (const row of rows) if (stats[row._id]) stats[row._id] = { total: row.total, last30: row.last30, won: row.won, lastAt: row.lastAt };
  res.json({ stats });
});

router.get('/:id', async (req, res) => {
  const lead = await Lead.findById(assertId(req.params.id, 'lead'))
    .populate('assignedTo', 'name')
    .populate('customer', 'name phone')
    .populate('order', 'orderNo status stage dueAt total amountPaid')
    .populate('store', 'name')
    .select('-websiteToken -openKey');
  if (!lead) throw httpError(404, 'That lead was not found.');
  res.json({ lead });
});

router.post('/', async (req, res) => {
  const data = leadInput(req.body);
  const lead = new Lead({ ...data, createdBy: req.user._id, assignedTo: data.assignedTo ?? req.user._id });
  lead.activity.push({ kind: 'system', text: 'Lead added', ...actor(req) });
  if (lead.message) lead.activity.push({ kind: 'message', text: lead.message, ...actor(req) });
  await lead.save();
  await changed({ lead, reached: ['lead_created'] });
  res.status(201).json({ lead });
});

router.patch('/:id', async (req, res) => {
  const lead = await Lead.findById(assertId(req.params.id, 'lead'));
  if (!lead) throw httpError(404, 'That lead was not found.');

  const data = leadInput(req.body);
  const previousStatus = lead.status;
  const previousOwner = String(lead.assignedTo || '');
  // A new owner goes through the assignment rules below: history, notification and the workflow.
  const owner = data.assignedTo;
  if (owner && String(owner) !== previousOwner) delete data.assignedTo;
  if (data.cake) {
    lead.cake = { ...(lead.cake?.toObject?.() ?? {}), ...data.cake };
    delete data.cake;
  }
  lead.set(data);
  if (data.status && data.status !== previousStatus) {
    const reason = data.status === 'lost' && lead.lostReason ? ` (${lead.lostReason})` : '';
    lead.activity.push({ kind: 'status', text: `Moved to ${STATUS_LABEL[data.status]}${reason}`, ...actor(req) });
  }
  const moved = data.status && data.status !== previousStatus;
  if (moved) {
    const stage = stageForStatus(lead, data.status);
    if (stage) lead.stage = stage;
    if (data.status === 'lost') lead.openKey = undefined;
  }
  await lead.save();
  if (owner && String(owner) !== previousOwner) await assignLead(lead._id, owner, { how: 'manual', ...actor(req) });
  await reachLead(lead._id, moved && data.status === 'lost' ? ['lead_lost'] : [], { clear: moved && data.status !== 'lost' ? ['lead_lost'] : [] });
  const saved = await Lead.findById(lead._id).populate('assignedTo', 'name').select('-websiteToken -openKey');
  res.json({ lead: saved });
});

router.post('/:id/activity', async (req, res) => {
  const text = textValue(req.body?.text);
  if (!text) throw httpError(400, 'Write a note first.');
  const lead = await Lead.findById(assertId(req.params.id, 'lead'));
  if (!lead) throw httpError(404, 'That lead was not found.');
  lead.activity.push({ kind: 'note', text, ...actor(req) });
  await lead.save();
  await changed({ lead });
  res.status(201).json({ activity: lead.activity });
});

// Turns a lead into a customer (re-using one with the same phone number when it exists).
router.post('/:id/convert', async (req, res) => {
  const lead = await Lead.findById(assertId(req.params.id, 'lead'));
  if (!lead) throw httpError(404, 'That lead was not found.');

  let customer = lead.customer ? await Customer.findById(lead.customer) : null;
  if (!customer && lead.phoneKey) customer = await Customer.findOne({ phoneKey: lead.phoneKey });
  if (!customer) {
    customer = await Customer.create({
      name: lead.name,
      phone: lead.phone,
      email: lead.email,
      source: lead.source,
      eggless: Boolean(lead.cake?.eggless),
      favouriteFlavour: lead.cake?.flavour,
      isDemo: lead.isDemo,
    });
  }

  lead.customer = customer._id;
  if (lead.status !== 'won') {
    lead.status = 'won';
    if (lead.stage) lead.stage = 'converted';
    lead.openKey = undefined;
    lead.activity.push({ kind: 'status', text: `Won - ${customer.name} is now a customer`, ...actor(req) });
  }
  await lead.save();
  await changed({ lead });
  res.json({ lead, customer });
});

router.delete('/:id', requireAdmin, async (req, res) => {
  const lead = await Lead.findByIdAndDelete(assertId(req.params.id, 'lead'));
  if (!lead) throw httpError(404, 'That lead was not found.');
  await announceRemoved(lead);
  res.json({ ok: true });
});

export default router;
