import { Router } from 'express';
import { readOrderAttachments } from '../lib/orderAttachments.js';
import mongoose from 'mongoose';
import { CAKE_SHAPES, LEAD_SOURCES, OCCASIONS, ORDER_STATUSES, PAYMENT_METHODS } from '../constants.js';
import { assertId, httpError, phoneKey } from '../lib/http.js';
import { compact, dateValue, idValue, numberValue, oneOf, textValue } from '../lib/input.js';
import { availableOrderActions, followStatus, orderAction, productionPanel } from '../lib/orderFlow.js';
import { previousOrderStages, returnOrderStage } from '../lib/orderRollback.js';
import { orderFilters } from '../lib/orderFilters.js';
import { EMPTY_ORDER_SUMMARY, orderSummaryPipeline } from '../lib/orderSummary.js';
import { requestPayment } from '../lib/payments.js';
import { checkOrderMessage, orderMessagesOn, tellCustomer } from '../lib/orderMessage.js';
import { reachLead, reachOrder } from '../lib/progress.js';
import { requireAdmin } from '../middleware/auth.js';
import { nextOrderNo } from '../models/Counter.js';
import { Customer } from '../models/Customer.js';
import { Lead } from '../models/Lead.js';
import { Order } from '../models/Order.js';
import { ensureSettings } from '../models/Setting.js';

const router = Router();

function itemsInput(items) {
  if (!Array.isArray(items) || items.length === 0) throw httpError(400, 'Add at least one cake to the order.');
  if (items.length > 50) throw httpError(400, 'An order can have at most 50 items.');
  return items.map((item = {}) =>
    compact({
      product: idValue(item.product, 'Menu item') ?? undefined,
      name: textValue(item.name),
      flavour: textValue(item.flavour),
      weightKg: numberValue(item.weightKg, 'Weight', { max: 100 }) ?? undefined,
      shape: oneOf(item.shape || 'round', CAKE_SHAPES, 'Shape'),
      shapeNote: textValue(item.shapeNote),
      cakeType: textValue(item.cakeType),
      cakeCategory: textValue(item.cakeCategory),
      designNote: textValue(item.designNote),
      tiers: numberValue(item.tiers, 'Tiers', { min: 1, max: 6 }) ?? undefined,
      eggless: Boolean(item.eggless),
      quantity: numberValue(item.quantity ?? 1, 'Quantity', { min: 1, max: 1000 }),
      unitPrice: numberValue(item.unitPrice ?? 0, 'Price', { max: 10000000 }) ?? 0,
      messageOnCake: textValue(item.messageOnCake),
      notes: textValue(item.notes),
    })
  );
}

// A cleared money box means 0; a box that was not sent stays as it is.
const zeroIfBlank = (n) => (n === null ? 0 : n);

function orderInput(body = {}) {
  return compact({
    items: body.items === undefined ? undefined : itemsInput(body.items),
    occasion: oneOf(body.occasion, OCCASIONS, 'Occasion'),
    fulfilment: oneOf(body.fulfilment, ['delivery', 'pickup'], 'Delivery or pickup'),
    dueAt: dateValue(body.dueAt, 'Due date'),
    address: textValue(body.address),
    deliveryCharge: zeroIfBlank(numberValue(body.deliveryCharge, 'Delivery charge', { max: 100000 })),
    discount: zeroIfBlank(numberValue(body.discount, 'Discount', { max: 10000000 })),
    designNotes: textValue(body.designNotes),
    remarks: textValue(body.remarks),
    referenceImage: textValue(body.referenceImage),
    source: oneOf(body.source, [...LEAD_SOURCES, 'other'], 'Source'),
  });
}

const actor = (req) => ({ by: req.user._id, byName: req.user.name });

async function resolveCustomer(body) {
  if (body.customer) {
    const customer = await Customer.findById(idValue(body.customer, 'Customer'));
    if (!customer) throw httpError(400, 'That customer was not found.');
    return customer;
  }
  const fresh = body.newCustomer;
  if (fresh && textValue(fresh.name)) {
    const key = phoneKey(fresh.phone);
    const existing = key ? await Customer.findOne({ phoneKey: key }) : null;
    if (existing) return existing;
    return Customer.create({
      name: textValue(fresh.name),
      phone: textValue(fresh.phone),
      address: textValue(fresh.address),
      source: oneOf(body.source, [...LEAD_SOURCES, 'other'], 'Source') ?? 'other',
    });
  }
  throw httpError(400, 'Pick a customer or add a new one.');
}

// The lists of the central order register. Each one is worked out from the orders themselves.
const VIEWS = {
  today: { status: { $in: ['accepted', 'preparing'] } },
  tomorrow: { status: { $in: ['accepted', 'preparing'] } },
  upcoming: { status: { $in: ['accepted', 'preparing'] } },
  production: { $or: [{ status: 'preparing' }, { status: 'accepted', stage: 'chef_assigned' }] },
  ready_pickup: { status: 'ready', fulfilment: 'pickup' },
  ready_delivery: { status: 'ready', fulfilment: 'delivery', stage: { $nin: ['out_for_delivery', 'arrived'] } },
  out: { status: 'ready', fulfilment: 'delivery', stage: { $in: ['out_for_delivery', 'arrived'] } },
  completed: { status: 'delivered' },
  cancelled: { status: 'cancelled' },
};
const PLANNED = { today: 'today', tomorrow: 'tomorrow', upcoming: 'future' };

router.get('/views', async (req, res) => {
  const counts = {};
  const planned = await Order.find(VIEWS.today).select('dueAt').limit(5000).lean();
  for (const view of Object.keys(PLANNED)) counts[view] = 0;
  for (const order of planned) {
    const panel = await productionPanel(order);
    counts[Object.keys(PLANNED).find((view) => PLANNED[view] === panel)] += 1;
  }
  await Promise.all(Object.keys(VIEWS).filter((view) => !PLANNED[view]).map(async (view) => (counts[view] = await Order.countDocuments(VIEWS[view]))));
  res.json({ counts });
});

router.get('/summary', async (req, res) => {
  const [summary] = await Order.aggregate(orderSummaryPipeline(orderFilters(req.query)));
  res.set('Cache-Control', 'no-store').json({ summary: summary || { ...EMPTY_ORDER_SUMMARY } });
});

router.get('/', async (req, res) => {
  const filter = orderFilters(req.query);

  const view = Object.hasOwn(VIEWS, String(req.query.view || '')) ? String(req.query.view) : '';
  if (view) filter.$and = [...(filter.$and || []), VIEWS[view]];
  if (req.query.mine === 'chef') filter.chef = req.user._id;
  if (req.query.mine === 'delivery') filter.deliveryPerson = req.user._id;

  const sort = req.query.sort === 'recent' || ['completed', 'cancelled'].includes(view) ? { createdAt: -1 } : { dueAt: 1 };
  let orders = await Order.find(filter).sort(sort).limit(1000).select('-statusHistory -stageHistory -milestones').populate('chef', 'name').populate('deliveryPerson', 'name').populate('salesperson', 'name').lean();
  if (PLANNED[view]) {
    const panels = await Promise.all(orders.map((order) => productionPanel(order)));
    orders = orders.filter((order, i) => panels[i] === PLANNED[view]);
  }
  res.json({ orders });
});

router.get('/:id', async (req, res) => {
  const order = await Order.findById(assertId(req.params.id, 'order'))
    .populate('customer', 'name phone email address eggless')
    .populate('lead', 'name source enquiryId')
    .populate('store', 'name')
    .populate('chef', 'name')
    .populate('deliveryPerson', 'name phone')
    .populate('salesperson', 'name phone');
  if (!order) throw httpError(404, 'That order was not found.');
  res.json({ order, orderActions: availableOrderActions(req.user, order), previousStages: req.user.role === 'admin' ? previousOrderStages(order) : [] });
});

router.post('/', async (req, res) => {
  const data = orderInput(req.body);
  data.customerAttachments = await readOrderAttachments(req.body.customerAttachments);
  if (!data.items) throw httpError(400, 'Add at least one cake to the order.');
  if (!data.dueAt) throw httpError(400, 'Pick when the order is due.');

  const customer = await resolveCustomer(req.body);
  const lead = req.body.lead ? await Lead.findById(idValue(req.body.lead, 'Lead')) : null;

  const order = new Order({
    ...data,
    orderNo: await nextOrderNo(),
    customer: customer._id,
    customerName: customer.name,
    phone: customer.phone,
    address: data.address || (data.fulfilment === 'delivery' ? customer.address : undefined),
    source: data.source ?? lead?.source ?? customer.source ?? 'other',
    lead: lead?._id,
    createdBy: req.user._id,
    statusHistory: [{ status: 'accepted', ...actor(req) }],
    stage: 'confirmed',
    stageHistory: [{ stage: 'confirmed', label: 'Order confirmed', ...actor(req) }],
    salesperson: lead?.assignedTo || undefined,
    images: lead?.images,
    voiceNotes: lead?.voiceNotes,
    receiverName: lead?.receiverName,
    receiverPhone: lead?.receiverPhone,
    location: lead?.location?.lat !== undefined || lead?.location?.text ? lead.location : undefined,
    store: lead?.store,
    enquiryId: lead?.enquiryId,
    milestones: { order_created: new Date(), ...(lead?.voiceNotes?.length ? {} : { production_voice_reviewed: new Date() }) },
    isDemo: Boolean(customer.isDemo),
  });

  const advance = numberValue(req.body.advance, 'Advance', { max: 10000000 });
  if (advance > 0) {
    order.payments.push({
      amount: advance,
      method: oneOf(req.body.advanceMethod || 'upi', PAYMENT_METHODS, 'Payment method'),
      note: 'Advance',
      ...actor(req),
    });
  }
  await order.validate();
  if (order.amountPaid > order.total) throw httpError(400, 'The advance is more than the order total.');
  await order.save();

  // Use the same durable confirmation queue as website checkout, after the order is saved.
  if (await tellCustomer(order)) order.whatsapp = { state: 'waiting' };

  if (lead) {
    lead.order = order._id;
    lead.customer = customer._id;
    if (lead.status !== 'won') lead.status = 'won';
    if (lead.stage) lead.stage = 'converted';
    lead.openKey = undefined;
    lead.paymentStatus = order.paymentStatus === 'unpaid' ? lead.paymentStatus : order.paymentStatus;
    lead.activity.push({ kind: 'status', text: `Won - order ${order.orderNo} placed`, ...actor(req) });
    await lead.save();
    await reachLead(lead._id, ['order_created']);
  }
  await reachOrder(order._id, order.paymentStatus === 'paid' ? ['payment_balance_cleared'] : [], { alone: true });
  if (order.fulfilment === 'delivery' && order.address && !customer.address) {
    customer.address = order.address;
    await customer.save();
  }
  res.status(201).json({ order });
});

router.patch('/:id', async (req, res) => {
  const order = await Order.findById(assertId(req.params.id, 'order'));
  if (!order) throw httpError(404, 'That order was not found.');
  const data = orderInput(req.body);
  const attachments = await readOrderAttachments(req.body.customerAttachments, order.customerAttachments);
  if (attachments !== undefined) data.customerAttachments = attachments;
  if (data.dueAt === null) throw httpError(400, 'Pick when the order is due.');

  if (req.body.customer && String(req.body.customer) !== String(order.customer)) {
    const customer = await resolveCustomer({ customer: req.body.customer });
    order.customer = customer._id;
    order.customerName = customer.name;
    order.phone = customer.phone;
  }
  order.set(data);
  await order.validate();
  if (order.amountPaid > order.total) {
    throw httpError(400, 'Payments already taken are more than the new total. Lower the discount or remove a payment.');
  }
  await order.save();
  await reachOrder(order._id, order.paymentStatus === 'paid' ? ['payment_balance_cleared'] : [], { alone: true, clear: order.paymentStatus === 'paid' ? [] : ['payment_balance_cleared'] });
  res.json({ order });
});

router.post('/:id/status', async (req, res) => {
  const status = oneOf(req.body?.status, ORDER_STATUSES, 'Status');
  if (!status) throw httpError(400, 'Pick a status.');
  const order = await Order.findById(assertId(req.params.id, 'order'));
  if (!order) throw httpError(404, 'That order was not found.');
  if (order.status !== status) {
    order.status = status;
    order.statusHistory.push({ status, ...actor(req) });
    await order.save();
    await followStatus(order, status, actor(req));
  }
  res.json({ order: await Order.findById(order._id) });
});

router.post('/:id/payments', async (req, res) => {
  const amount = numberValue(req.body?.amount, 'Amount', { min: 1, max: 10000000 });
  if (!amount) throw httpError(400, 'Enter the amount received.');
  const order = await Order.findById(assertId(req.params.id, 'order'));
  if (!order) throw httpError(404, 'That order was not found.');
  const balance = Math.round((order.total - order.amountPaid) * 100) / 100;
  if (amount > balance + 0.009) throw httpError(400, `That is more than the ${balance} still due on this order.`);
  order.payments.push({
    amount,
    method: oneOf(req.body?.method || 'upi', PAYMENT_METHODS, 'Payment method'),
    note: textValue(req.body?.note),
    ...actor(req),
  });
  await order.save();
  await reachOrder(order._id, order.paymentStatus === 'paid' ? ['payment_balance_cleared'] : [], { alone: true });
  if (order.lead) await reachLead(order.lead, [], { set: { paymentStatus: order.paymentStatus }, activity: [{ text: `Payment recorded on ${order.orderNo}`, ...actor(req) }] });
  res.status(201).json({ order });
});

// Kitchen, counter and delivery steps (lib/orderFlow.js checks who may do which).
router.post('/:id/previous-stage', requireAdmin, async (req, res) => {
  res.json({ order: await returnOrderStage(assertId(req.params.id, 'order'), req.body || {}, req.user) });
});
router.post('/:id/action', async (req, res) => {
  assertId(req.params.id, 'order');
  res.json({ order: await orderAction(req.params.id, String(req.body?.action || ''), { user: req.user, body: req.body || {} }) });
});
// A payment link or the UPI details for what is still due.
// The order details on the customer's WhatsApp: how the message is doing, and sending it (again).
router.get('/:id/whatsapp', async (req, res) => {
  const order = await Order.findById(assertId(req.params.id, 'order')).select('whatsapp').lean();
  if (!order) throw httpError(404, 'That order was not found.');
  res.json({ whatsapp: (await checkOrderMessage(order).catch(() => order.whatsapp)) || null });
});

router.post('/:id/whatsapp', async (req, res) => {
  const order = await Order.findById(assertId(req.params.id, 'order'));
  if (!order) throw httpError(404, 'That order was not found.');
  if (order.status === 'cancelled') throw httpError(409, 'This order was cancelled.');
  if (!order.phone) throw httpError(409, 'This order has no phone number.');
  if (order.whatsapp?.state === 'waiting' && Date.now() - order.whatsapp.at < 60000) throw httpError(409, 'The message is on its way. Give it a minute.');
  if (!orderMessagesOn(await ensureSettings())) throw httpError(409, 'Order messages are off, or WhatsApp is not connected. Look in Settings, WhatsApp bot.');
  if (!(await tellCustomer(order))) throw httpError(502, 'The message could not be sent. Please try again.');
  res.json({ ok: true });
});

router.post('/:id/payment-request', async (req, res) => {
  const order = await Order.findById(assertId(req.params.id, 'order'));
  if (!order) throw httpError(404, 'That order was not found.');
  res.status(201).json({ payment: await requestPayment({ orderId: order._id, purpose: 'balance', ...actor(req) }) });
});

router.delete('/:id/payments/:paymentId', requireAdmin, async (req, res) => {
  const order = await Order.findById(assertId(req.params.id, 'order'));
  if (!order) throw httpError(404, 'That order was not found.');
  const payment = order.payments.id(req.params.paymentId);
  if (!payment) throw httpError(404, 'That payment was not found.');
  payment.deleteOne();
  await order.save();
  await reachOrder(order._id, [], { clear: order.paymentStatus === 'paid' ? [] : ['payment_balance_cleared'] });
  res.json({ order });
});

router.delete('/:id', requireAdmin, async (req, res) => {
  const order = await Order.findByIdAndDelete(assertId(req.params.id, 'order'));
  if (!order) throw httpError(404, 'That order was not found.');
  await Lead.updateMany({ order: order._id }, { $unset: { order: 1 } });
  res.json({ ok: true });
});

export default router;
